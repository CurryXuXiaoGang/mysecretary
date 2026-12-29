import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { User } from '../users/entities/user.entity';
import { Task } from './entities/task.entity';
import { TaskUndoBatch } from './entities/task-undo-batch.entity';
import { TaskUndoOperation } from './entities/task-undo-operation.entity';
import { TaskUndoService } from './task-undo.service';
import { TasksService } from './tasks.service';
import { seedTask, seedUser, taskRow } from './testing/task-seeds';
import { testAnalytics } from '../analytics/testing/analytics-stub';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([User, Task, TaskUndoBatch, TaskUndoOperation]);

describe.skipIf(!ds)('直接删除日级任务（服务层）', () => {
  let tasks: TasksService;

  beforeEach(async () => {
    await ds!.query('TRUNCATE task_undo_operations, task_undo_batches, tasks, users RESTART IDENTITY CASCADE');
    tasks = new TasksService(ds!.getRepository(Task), ds!, new TaskUndoService(ds!), testAnalytics());
  });
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  const batches = () => ds!.query('SELECT id, user_id, source_message_id, undone_at FROM task_undo_batches ORDER BY id');
  const operations = () => ds!.query('SELECT batch_id, kind, task_id FROM task_undo_operations ORDER BY id');

  it('删除未完成的日级任务：记录消失，记成单独的一批，来源消息为空', async () => {
    const user = await seedUser(ds!);
    const task = await seedTask(ds!, user, { title: '晨跑' });

    await tasks.deleteDailyTask(String(task.id), user);

    expect(await taskRow(ds!, task.id)).toBeUndefined();
    const b = await batches();
    expect(b).toHaveLength(1);
    expect(b[0].source_message_id).toBeNull();
    expect(b[0].undone_at).toBeNull();
    expect(await operations()).toEqual([{ batch_id: b[0].id, kind: 'delete', task_id: String(task.id) }]);
  });

  it('已完成和已取消的日级任务也能删，各自一批', async () => {
    const user = await seedUser(ds!);
    const done = await seedTask(ds!, user, { status: 2 });
    const cancelled = await seedTask(ds!, user, { status: 3 });

    await tasks.deleteDailyTask(String(done.id), user);
    await tasks.deleteDailyTask(String(cancelled.id), user);

    expect(await taskRow(ds!, done.id)).toBeUndefined();
    expect(await taskRow(ds!, cancelled.id)).toBeUndefined();
    expect(await batches()).toHaveLength(2);
  });

  it('月任务被拒绝：400，月任务和它的日级子任务都不变，不记批次', async () => {
    const user = await seedUser(ds!);
    const month = await seedTask(ds!, user, { level: 2, title: '健身月', start_time: null, end_time: null });
    const child1 = await seedTask(ds!, user, { parent_id: month.id, title: '周一' });
    const child2 = await seedTask(ds!, user, { parent_id: month.id, title: '周二' });

    await expect(tasks.deleteDailyTask(String(month.id), user)).rejects.toThrow(BadRequestException);
    await expect(tasks.deleteDailyTask(String(month.id), user)).rejects.toThrow('只有日级任务可以在这里删除');

    for (const row of [month, child1, child2]) expect(await taskRow(ds!, row.id)).toBeDefined();
    expect(await batches()).toHaveLength(0);
  });

  it('别人的任务：404 且带 task_not_found，对方任务不变', async () => {
    const a = await seedUser(ds!);
    const b = await seedUser(ds!, 'b@example.com');
    const bTask = await seedTask(ds!, b);

    const error = await tasks.deleteDailyTask(String(bTask.id), a).catch((e) => e);

    expect(error).toBeInstanceOf(NotFoundException);
    expect(error.getResponse()).toMatchObject({ statusCode: 404, message: '任务不存在', code: 'task_not_found' });
    expect(await taskRow(ds!, bTask.id)).toBeDefined();
    expect(await batches()).toHaveLength(0);
  });

  it('不存在的任务和重复删除：404 且带 task_not_found，第二次不多记批次', async () => {
    const user = await seedUser(ds!);
    const task = await seedTask(ds!, user);

    await tasks.deleteDailyTask(String(task.id), user);
    const error = await tasks.deleteDailyTask(String(task.id), user).catch((e) => e);

    expect(error).toBeInstanceOf(NotFoundException);
    expect(error.getResponse()).toMatchObject({ code: 'task_not_found' });
    expect(await batches()).toHaveLength(1);
    await expect(tasks.deleteDailyTask('999999', user)).rejects.toThrow(NotFoundException);
  });

  it('同一条任务并发删除两次：只有一次成功，只记一批', async () => {
    const user = await seedUser(ds!);
    const task = await seedTask(ds!, user);

    const results = await Promise.allSettled([
      tasks.deleteDailyTask(String(task.id), user),
      tasks.deleteDailyTask(String(task.id), user),
    ]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(NotFoundException);
    expect(await batches()).toHaveLength(1);
  });

  it('不影响父任务和同一天的其他任务', async () => {
    const user = await seedUser(ds!);
    const week = await seedTask(ds!, user, {
      level: 3,
      title: '周目标',
      period_start: '2026-12-14',
      period_end: '2026-12-20',
      start_time: null,
      end_time: null,
    });
    const target = await seedTask(ds!, user, { parent_id: week.id, title: '要删的' });
    const sibling1 = await seedTask(ds!, user, { parent_id: week.id, title: '同一天 A' });
    const sibling2 = await seedTask(ds!, user, { title: '同一天 B', start_time: '14:00', end_time: '15:00' });

    await tasks.deleteDailyTask(String(target.id), user);

    expect(await taskRow(ds!, target.id)).toBeUndefined();
    for (const row of [week, sibling1, sibling2]) expect(await taskRow(ds!, row.id)).toBeDefined();
  });
});
