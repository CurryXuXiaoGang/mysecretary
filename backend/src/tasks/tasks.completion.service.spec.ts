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

describe.skipIf(!ds)('设置日级任务完成状态（服务层）', () => {
  let tasks: TasksService;

  beforeEach(async () => {
    await ds!.query('TRUNCATE task_undo_operations, task_undo_batches, tasks, users RESTART IDENTITY CASCADE');
    tasks = new TasksService(ds!.getRepository(Task), ds!, new TaskUndoService(ds!), testAnalytics());
  });
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  // 除 status、completed_at 和 updated_at 之外的所有列
  const withoutStatus = ({ status: _s, completed_at: _c, updated_at: _u, ...rest }: Record<string, any>) => rest;

  it('勾选完成：status 置 2，其他字段不变，返回更新后的任务', async () => {
    const user = await seedUser(ds!);
    const before = await seedTask(ds!, user, { title: '晨跑' });

    const result = await tasks.setDailyTaskCompletion(String(before.id), user, true);

    expect(result.status).toBe(2);
    expect(result.title).toBe('晨跑');
    const after = await taskRow(ds!, before.id);
    expect(after.status).toBe(2);
    expect(withoutStatus(after)).toEqual(withoutStatus(before));
  });

  it('取消勾选：status 回到 1', async () => {
    const user = await seedUser(ds!);
    const before = await seedTask(ds!, user, { status: 2 });

    const result = await tasks.setDailyTaskCompletion(String(before.id), user, false);

    expect(result.status).toBe(1);
    expect((await taskRow(ds!, before.id)).status).toBe(1);
  });

  it('重复提交相同的目标状态：成功返回，状态不变', async () => {
    const user = await seedUser(ds!);
    const before = await seedTask(ds!, user, { status: 2 });

    const result = await tasks.setDailyTaskCompletion(String(before.id), user, true);

    expect(result.status).toBe(2);
    expect(withoutStatus(await taskRow(ds!, before.id))).toEqual(withoutStatus(before));
  });

  it('完成时间：勾选时记下，重复勾选不变，取消勾选清空', async () => {
    const user = await seedUser(ds!);
    const id = String((await seedTask(ds!, user)).id);
    const completedAt = async (completed: boolean) => (await tasks.setDailyTaskCompletion(id, user, completed)).completedAt;

    const first = await completedAt(true);
    expect(Math.abs(Date.now() - first!.getTime())).toBeLessThan(60_000);
    expect(await completedAt(true)).toEqual(first);
    expect(await completedAt(false)).toBeNull();
  });

  it('月任务被拒绝：400，status 不变', async () => {
    const user = await seedUser(ds!);
    const month = await seedTask(ds!, user, { level: 2, title: '健身月', start_time: null, end_time: null });

    await expect(tasks.setDailyTaskCompletion(String(month.id), user, true)).rejects.toThrow(BadRequestException);
    await expect(tasks.setDailyTaskCompletion(String(month.id), user, true)).rejects.toThrow('只有日级任务可以勾选完成');
    expect((await taskRow(ds!, month.id)).status).toBe(1);
  });

  it('已取消的任务被拒绝（两个方向）：400，status 保持 3', async () => {
    const user = await seedUser(ds!);
    const cancelled = await seedTask(ds!, user, { status: 3 });

    await expect(tasks.setDailyTaskCompletion(String(cancelled.id), user, true)).rejects.toThrow('已取消的任务不能勾选完成');
    await expect(tasks.setDailyTaskCompletion(String(cancelled.id), user, false)).rejects.toThrow(BadRequestException);
    expect(await taskRow(ds!, cancelled.id)).toEqual(cancelled);
  });

  it('别人的任务：404，对方任务不变', async () => {
    const a = await seedUser(ds!);
    const b = await seedUser(ds!, 'b@example.com');
    const bTask = await seedTask(ds!, b);

    await expect(tasks.setDailyTaskCompletion(String(bTask.id), a, true)).rejects.toThrow(NotFoundException);
    await expect(tasks.setDailyTaskCompletion(String(bTask.id), a, true)).rejects.toThrow('任务不存在');
    expect((await taskRow(ds!, bTask.id)).status).toBe(1);
  });

  it('不存在的任务：404', async () => {
    const user = await seedUser(ds!);
    await expect(tasks.setDailyTaskCompletion('999999', user, true)).rejects.toThrow(NotFoundException);
  });

  it('不影响上下级：只有被勾选的这一条变化', async () => {
    const user = await seedUser(ds!);
    const week = await seedTask(ds!, user, {
      level: 3,
      title: '周目标',
      period_start: '2026-12-14',
      period_end: '2026-12-20',
      start_time: null,
      end_time: null,
    });
    const target = await seedTask(ds!, user, { parent_id: week.id, title: '周一' });
    const sibling = await seedTask(ds!, user, { parent_id: week.id, title: '周二' });

    await tasks.setDailyTaskCompletion(String(target.id), user, true);

    expect((await taskRow(ds!, target.id)).status).toBe(2);
    expect((await taskRow(ds!, week.id)).status).toBe(1);
    expect((await taskRow(ds!, sibling.id)).status).toBe(1);
  });
});
