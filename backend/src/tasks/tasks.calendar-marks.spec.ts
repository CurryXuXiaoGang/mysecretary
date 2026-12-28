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

describe.skipIf(!ds)('月历打点：键必须是 YYYY-MM-DD', () => {
  let tasks: TasksService;

  beforeEach(async () => {
    await ds!.query('TRUNCATE task_undo_operations, task_undo_batches, tasks, users RESTART IDENTITY CASCADE');
    tasks = new TasksService(ds!.getRepository(Task), ds!, new TaskUndoService(ds!), testAnalytics());
  });
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  it('同一天的任务合并计数，已取消的不计，别的月份和别人的任务不出现', async () => {
    const me = await seedUser(ds!);
    const other = await seedUser(ds!, 'b@example.com');
    const day = (d: string) => ({ period_start: d, period_end: d });
    await seedTask(ds!, me, day('2026-12-21'));
    await seedTask(ds!, me, { ...day('2026-12-21'), start_time: '11:00', end_time: '12:00' });
    await seedTask(ds!, me, { ...day('2026-12-21'), status: 3 });
    await seedTask(ds!, me, day('2026-12-22'));
    await seedTask(ds!, me, day('2027-01-05'));
    await seedTask(ds!, other, day('2026-12-21'));

    const marks = await tasks.getCalendarMarks(me, '2026-12');

    expect(marks).toEqual({ '2026-12-21': 2, '2026-12-22': 1 });
  });

  it('当天最后一条任务被删除后，那一天不再出现', async () => {
    const me = await seedUser(ds!);
    const only = await seedTask(ds!, me, { period_start: '2026-12-21', period_end: '2026-12-21' });
    expect(await tasks.getCalendarMarks(me, '2026-12')).toEqual({ '2026-12-21': 1 });

    await tasks.deleteDailyTask(String(only.id), me);

    expect(await tasks.getCalendarMarks(me, '2026-12')).toEqual({});
  });
});
