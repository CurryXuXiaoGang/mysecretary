import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { User } from '../users/entities/user.entity';
import { Task } from './entities/task.entity';
import { TaskUndoBatch } from './entities/task-undo-batch.entity';
import { TaskUndoOperation } from './entities/task-undo-operation.entity';
import { withTaskHistory } from './task-history';
import { TaskUndoService } from './task-undo.service';
import { TasksService } from './tasks.service';
import { seedTask, seedUser } from './testing/task-seeds';
import { testAnalytics } from '../analytics/testing/analytics-stub';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([User, Task, TaskUndoBatch, TaskUndoOperation]);

describe.skipIf(!ds)('聊天修改任务时记下初定日期、延期次数和完成时间', () => {
  let tasks: TasksService;
  let user: string;

  beforeEach(async () => {
    await ds!.query('TRUNCATE task_undo_operations, task_undo_batches, tasks, users RESTART IDENTITY CASCADE');
    tasks = new TasksService(ds!.getRepository(Task), ds!, new TaskUndoService(ds!), testAnalytics());
    user = await seedUser(ds!);
  });
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  const seedDay = async () =>
    String((await seedTask(ds!, user, { period_start: '2026-12-26', period_end: '2026-12-26' })).id);
  const seedMonth = async () =>
    String((await seedTask(ds!, user, { level: 2, period_start: '2026-12-01', period_end: '2026-12-31', start_time: null, end_time: null })).id);
  const moveTo = (id: string, date: string) => tasks.updateTask(id, user, { periodStart: date, periodEnd: date });

  it('推后记一次延期并记下初定日期；再推后次数加 1，初定日期不变', async () => {
    const id = await seedDay();

    expect(await moveTo(id, '2026-12-27')).toMatchObject({ periodStart: '2026-12-27', originalDate: '2026-12-26', postponeCount: 1 });
    expect(await moveTo(id, '2026-12-29')).toMatchObject({ periodStart: '2026-12-29', originalDate: '2026-12-26', postponeCount: 2 });
  });

  it('延期过的任务再提前：延期次数和初定日期都保留', async () => {
    const id = await seedDay();
    await moveTo(id, '2026-12-29');

    expect(await moveTo(id, '2026-12-28')).toMatchObject({ periodStart: '2026-12-28', originalDate: '2026-12-26', postponeCount: 1 });
  });

  it('提前、日期不变、只改钟点都不计数', async () => {
    const id = await seedDay();

    await moveTo(id, '2026-12-25');
    await moveTo(id, '2026-12-25');
    const task = await tasks.updateTask(id, user, { startTime: '15:00', endTime: '16:00' });

    expect(task).toMatchObject({ periodStart: '2026-12-25', originalDate: null, postponeCount: 0 });
  });

  it('月任务改到更晚的日期不记延期', async () => {
    const id = await seedMonth();

    const task = await tasks.updateTask(id, user, { periodStart: '2027-01-01', periodEnd: '2027-01-31' });

    expect(task).toMatchObject({ periodStart: '2027-01-01', originalDate: null, postponeCount: 0 });
  });

  it('标记完成记下时刻，重复标记保留原时刻，改回未完成或取消时清空', async () => {
    const id = await seedMonth();
    const setStatus = async (status: number) => (await tasks.updateTask(id, user, { status })).completedAt;

    const first = await setStatus(2);
    expect(Math.abs(Date.now() - first!.getTime())).toBeLessThan(60_000);
    expect(await setStatus(2)).toEqual(first);
    expect(await setStatus(1)).toBeNull();

    expect(await setStatus(2)).not.toBeNull();
    expect(await setStatus(3)).toBeNull();
  });

  it('修改还没写入时用户先勾了完成：保留勾选记下的完成时间', async () => {
    const id = await seedDay();
    const checkedAt = new Date('2026-12-26T13:10:00.000Z');
    let pending: Promise<Task>;

    await ds!.transaction(async (checkbox) => {
      await checkbox.query('UPDATE tasks SET status = 2, completed_at = $1 WHERE id = $2', [checkedAt, id]);
      pending = tasks.updateTask(id, user, { status: 2 });
      // 等到这次修改真的卡在行锁上，再让勾选先提交
      await vi.waitFor(async () => {
        const waiting = await ds!.query(
          `SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`,
        );
        expect(waiting).toHaveLength(1);
      }, 10_000);
    });

    expect((await pending!).completedAt).toEqual(checkedAt);
  });
});

describe('withTaskHistory', () => {
  it('日期可能来自模型，转义后才拼进 SQL', () => {
    const { postponeCount } = withTaskHistory({ periodStart: "2026-12-27' OR true --" });

    expect((postponeCount as () => string)()).toContain("< '2026-12-27'' OR true --'::date");
  });
});
