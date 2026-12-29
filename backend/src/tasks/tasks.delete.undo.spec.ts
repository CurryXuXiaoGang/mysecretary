import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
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

describe.skipIf(!ds)('页面上的删除可以被「撤销上一次修改」恢复', () => {
  let tasks: TasksService;

  beforeEach(async () => {
    await ds!.query('TRUNCATE task_undo_operations, task_undo_batches, tasks, users RESTART IDENTITY CASCADE');
    tasks = new TasksService(ds!.getRepository(Task), ds!, new TaskUndoService(ds!), testAnalytics());
  });
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  it('删除后撤销：任务以原编号、原字段、原父任务恢复', async () => {
    const user = await seedUser(ds!);
    const week = await seedTask(ds!, user, { level: 3, title: '周目标', start_time: null, end_time: null });
    const target = await seedTask(ds!, user, { parent_id: week.id, title: '晨跑', start_time: '07:00', end_time: '08:00', status: 2 });
    const before = await taskRow(ds!, target.id);
    const weekBefore = await taskRow(ds!, week.id);

    await tasks.deleteDailyTask(String(target.id), user);
    expect(await taskRow(ds!, target.id)).toBeUndefined();

    const undo = await tasks.undoLastChange(user);

    expect(undo.done).toBe(true);
    expect(await taskRow(ds!, target.id)).toEqual(before);
    // 撤销只恢复被删的子任务，不改动父任务行
    expect(await taskRow(ds!, week.id)).toEqual(weekBefore);
  });

  it('先在页面上删除 A，再由对话改动 B，连续撤销两次：第一次只回退 B，第二次才恢复 A', async () => {
    const user = await seedUser(ds!);
    const a = await seedTask(ds!, user, { title: 'A' });
    const b = await seedTask(ds!, user, { title: 'B', start_time: '14:00', end_time: '15:00' });

    await tasks.deleteDailyTask(String(a.id), user);
    await tasks.updateTask(String(b.id), user, { title: 'B2' }, { userId: user, batchKey: 'chat-1' });

    const first = await tasks.undoLastChange(user);
    expect(first.done).toBe(true);
    expect((await taskRow(ds!, b.id)).title).toBe('B');
    expect(await taskRow(ds!, a.id)).toBeUndefined();

    const second = await tasks.undoLastChange(user);
    expect(second.done).toBe(true);
    expect((await taskRow(ds!, a.id)).title).toBe('A');
  });

  it('先后删除 A、B 各算一批：撤销一次只恢复后删的 B', async () => {
    const user = await seedUser(ds!);
    const a = await seedTask(ds!, user, { title: 'A' });
    const b = await seedTask(ds!, user, { title: 'B', start_time: '14:00', end_time: '15:00' });

    await tasks.deleteDailyTask(String(a.id), user);
    await tasks.deleteDailyTask(String(b.id), user);
    await tasks.undoLastChange(user);

    expect(await taskRow(ds!, b.id)).toBeDefined();
    expect(await taskRow(ds!, a.id)).toBeUndefined();
  });

  it('撤销只作用于自己的数据：别人删除的任务不会被我的撤销恢复', async () => {
    const me = await seedUser(ds!);
    const other = await seedUser(ds!, 'b@example.com');
    const mine = await seedTask(ds!, me, { title: '我的' });
    const theirs = await seedTask(ds!, other, { title: '别人的' });
    await tasks.deleteDailyTask(String(mine.id), me);
    await tasks.deleteDailyTask(String(theirs.id), other);

    await tasks.undoLastChange(me);

    expect(await taskRow(ds!, mine.id)).toBeDefined();
    expect(await taskRow(ds!, theirs.id)).toBeUndefined();
  });
});
