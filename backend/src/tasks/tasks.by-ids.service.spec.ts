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

describe.skipIf(!ds)('按编号取任务、删除任务的返回值（服务层）', () => {
  let tasks: TasksService;

  beforeEach(async () => {
    await ds!.query('TRUNCATE task_undo_operations, task_undo_batches, tasks, users RESTART IDENTITY CASCADE');
    tasks = new TasksService(ds!.getRepository(Task), ds!, new TaskUndoService(ds!), testAnalytics());
  });
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  it('getTasksByIds 只返回自己的、还存在的任务；空列表返回空', async () => {
    const a = await seedUser(ds!);
    const b = await seedUser(ds!, 'b@example.com');
    const mine = await seedTask(ds!, a, { title: '我的' });
    const theirs = await seedTask(ds!, b);

    const found = await tasks.getTasksByIds(a, [String(mine.id), String(theirs.id), '999999']);

    expect(found.map((t) => [String(t.id), t.title, t.periodStart])).toEqual([[String(mine.id), '我的', '2026-12-20']]);
    expect(await tasks.getTasksByIds(a, [])).toEqual([]);
  });

  it('deleteTask：删掉返回 true；不存在或别人的返回 false 且不动', async () => {
    const a = await seedUser(ds!);
    const b = await seedUser(ds!, 'b@example.com');
    const mine = await seedTask(ds!, a);
    const theirs = await seedTask(ds!, b);

    expect(await tasks.deleteTask(String(theirs.id), a)).toBe(false);
    expect(await tasks.deleteTask('999999', a)).toBe(false);
    expect(await taskRow(ds!, theirs.id)).toBeDefined();
    expect(await tasks.deleteTask(String(mine.id), a)).toBe(true);
    expect(await taskRow(ds!, mine.id)).toBeUndefined();
  });
});
