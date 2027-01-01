import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { User } from '../users/entities/user.entity';
import { Task } from './entities/task.entity';
import { TaskUndoBatch } from './entities/task-undo-batch.entity';
import { TaskUndoOperation } from './entities/task-undo-operation.entity';
import { TaskUndoService } from './task-undo.service';
import { TasksService } from './tasks.service';
import { seedTask, seedUser } from './testing/task-seeds';
import { testAnalytics } from '../analytics/testing/analytics-stub';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([User, Task, TaskUndoBatch, TaskUndoOperation]);

describe.skipIf(!ds)('解析聊天请求附带的页面上下文', () => {
  let tasks: TasksService;
  const day = '2026-12-22';
  const onDay = { period_start: day, period_end: day };

  beforeEach(async () => {
    await ds!.query('TRUNCATE task_undo_operations, task_undo_batches, tasks, users RESTART IDENTITY CASCADE');
    tasks = new TasksService(ds!.getRepository(Task), ds!, new TaskUndoService(ds!), testAnalytics());
  });
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  describe('日历上下文', () => {
    it('列出当天全部日级任务：按开始时间升序，没有时间的在后，时间只留到分钟，带编号和状态', async () => {
      const user = await seedUser(ds!);
      const late = await seedTask(ds!, user, { ...onDay, title: '健身', start_time: '19:00', end_time: '20:00', status: 2 });
      const noTime = await seedTask(ds!, user, { ...onDay, title: '买菜', start_time: null, end_time: null });
      const early = await seedTask(ds!, user, { ...onDay, title: '开会', start_time: '15:00', end_time: '16:00' });

      const result = await tasks.resolvePageContext(user, { type: 'calendar', date: day });

      expect(result).toEqual({
        kind: 'calendar',
        date: day,
        omitted: 0,
        tasks: [
          { id: String(early.id), title: '开会', startTime: '15:00', endTime: '16:00', estimatedDurationMin: null, status: 1 },
          { id: String(late.id), title: '健身', startTime: '19:00', endTime: '20:00', estimatedDurationMin: null, status: 2 },
          { id: String(noTime.id), title: '买菜', startTime: null, endTime: null, estimatedDurationMin: null, status: 1 },
        ],
      });
    });

    it('已取消的任务也在清单里，状态标为 3', async () => {
      const user = await seedUser(ds!);
      await seedTask(ds!, user, { ...onDay, title: '取消的', status: 3 });

      const result = await tasks.resolvePageContext(user, { type: 'calendar', date: day });

      expect(result).toMatchObject({ kind: 'calendar', tasks: [{ title: '取消的', status: 3 }] });
    });

    it('只含自己的任务，也不含别的日期和别的层级', async () => {
      const me = await seedUser(ds!);
      const other = await seedUser(ds!, 'b@example.com');
      await seedTask(ds!, me, { ...onDay, title: '我的' });
      await seedTask(ds!, other, { ...onDay, title: '别人的' });
      await seedTask(ds!, me, { period_start: '2026-12-23', period_end: '2026-12-23', title: '第二天' });
      await seedTask(ds!, me, { level: 3, ...onDay, title: '周目标', start_time: null, end_time: null });

      const result = await tasks.resolvePageContext(me, { type: 'calendar', date: day });

      expect(result).toMatchObject({ kind: 'calendar', tasks: [{ title: '我的' }], omitted: 0 });
    });

    it('当天没有任务：清单为空，不是缺失', async () => {
      const user = await seedUser(ds!);

      const result = await tasks.resolvePageContext(user, { type: 'calendar', date: day });

      expect(result).toEqual({ kind: 'calendar', date: day, tasks: [], omitted: 0 });
    });

    it('当天 60 条：只列前 50 条，并记下有 10 条没有列出', async () => {
      const user = await seedUser(ds!);
      for (let i = 0; i < 60; i++) {
        const minutes = String(i).padStart(2, '0');
        await seedTask(ds!, user, { ...onDay, title: `任务${i}`, start_time: `10:${minutes}`, end_time: `10:${minutes}` });
      }

      const result = await tasks.resolvePageContext(user, { type: 'calendar', date: day });

      expect(result.kind).toBe('calendar');
      if (result.kind !== 'calendar') return;
      expect(result.tasks).toHaveLength(50);
      expect(result.omitted).toBe(10);
      expect(result.tasks[0].title).toBe('任务0');
      expect(result.tasks[49].title).toBe('任务49');
    });
  });

  describe('任务上下文', () => {
    it('返回这条任务的字段和各级上级的层级与标题（不含上级编号）', async () => {
      const user = await seedUser(ds!);
      const month = await seedTask(ds!, user, { level: 2, title: '健身 12 次', period_start: '2026-12-01', period_end: '2026-12-31', start_time: null, end_time: null });
      const week = await seedTask(ds!, user, { level: 3, parent_id: month.id, title: '12 月第四周', period_start: '2026-12-21', period_end: '2026-12-27', start_time: null, end_time: null });
      const target = await seedTask(ds!, user, { parent_id: week.id, title: '健身', ...onDay, start_time: '19:00', end_time: '20:00' });
      await ds!.query('UPDATE tasks SET description = $1, estimated_duration_min = 60 WHERE id = $2', ['练腿', target.id]);

      const result = await tasks.resolvePageContext(user, { type: 'task', taskId: String(target.id) });

      expect(result).toEqual({
        kind: 'task',
        task: {
          id: String(target.id),
          level: 4,
          title: '健身',
          periodStart: day,
          periodEnd: day,
          startTime: '19:00',
          endTime: '20:00',
          estimatedDurationMin: 60,
          status: 1,
          description: '练腿',
          descriptionTruncated: false,
          goalTitles: ['12 月第四周'],
        },
        ancestors: [
          { level: 2, title: '健身 12 次' },
          { level: 3, title: '12 月第四周' },
        ],
      });
    });

    it('超过 500 个字符的描述被截断，并标出已截断', async () => {
      const user = await seedUser(ds!);
      const target = await seedTask(ds!, user, onDay);
      await ds!.query('UPDATE tasks SET description = $1 WHERE id = $2', ['长'.repeat(800), target.id]);

      const result = await tasks.resolvePageContext(user, { type: 'task', taskId: String(target.id) });

      expect(result.kind).toBe('task');
      if (result.kind !== 'task') return;
      expect(result.task.description).toBe('长'.repeat(500));
      expect(result.task.descriptionTruncated).toBe(true);
    });

    it('没有描述：description 是 null，没有截断', async () => {
      const user = await seedUser(ds!);
      const target = await seedTask(ds!, user, onDay);

      const result = await tasks.resolvePageContext(user, { type: 'task', taskId: String(target.id) });

      expect(result).toMatchObject({ kind: 'task', task: { description: null, descriptionTruncated: false }, ancestors: [] });
    });

    it('他人的任务和已被删除的任务得到完全相同的「不存在」结果', async () => {
      const me = await seedUser(ds!);
      const other = await seedUser(ds!, 'b@example.com');
      const theirs = await seedTask(ds!, other, { title: '别人的秘密任务' });

      const notMine = await tasks.resolvePageContext(me, { type: 'task', taskId: String(theirs.id) });
      const nonexistent = await tasks.resolvePageContext(me, { type: 'task', taskId: '999999' });

      expect(notMine).toEqual({ kind: 'task-missing' });
      expect(nonexistent).toEqual(notMine);
      expect(JSON.stringify(notMine)).not.toContain('别人的秘密任务');
    });
  });
});
