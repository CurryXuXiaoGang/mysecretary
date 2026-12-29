import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { User } from '../users/entities/user.entity';
import { Task } from './entities/task.entity';
import { TaskUndoBatch } from './entities/task-undo-batch.entity';
import { TaskUndoOperation } from './entities/task-undo-operation.entity';
import { TaskUndoService } from './task-undo.service';
import { TasksService } from './tasks.service';
import { seedUser } from './testing/task-seeds';
import { testAnalytics } from '../analytics/testing/analytics-stub';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([User, Task, TaskUndoBatch, TaskUndoOperation]);

describe.skipIf(!ds)('按用户消息统计这一轮改了什么（服务层）', () => {
  let tasks: TasksService;

  beforeEach(async () => {
    await ds!.query('TRUNCATE task_undo_operations, task_undo_batches, tasks, users RESTART IDENTITY CASCADE');
    tasks = new TasksService(ds!.getRepository(Task), ds!, new TaskUndoService(ds!), testAnalytics());
  });
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  const create = (userId: string, change: { userId: string; batchKey: string; sourceMessageId: string }) =>
    tasks.createTask({ userId, level: 4, title: '任务', periodStart: '2026-12-28', periodEnd: '2026-12-28', source: 1, status: 1 }, change);

  it('新建、修改（不含本批新建的）、删除分别计数，撤销过的标记出来', async () => {
    const a = await seedUser(ds!);
    const change = (batchKey: string, sourceMessageId: string) => ({ userId: a, batchKey, sourceMessageId });

    const old = await create(a, change('k0', '100'));
    const gone = await create(a, change('k0', '100'));

    const c1 = change('k1', '101');
    const fresh = await create(a, c1);
    await create(a, c1);
    await tasks.updateTask(String(fresh.id), a, { status: 2 }, c1);
    await tasks.updateTask(String(old.id), a, { title: '改一次' }, c1);
    await tasks.updateTask(String(old.id), a, { title: '改两次' }, c1);
    await tasks.deleteTask(String(gone.id), a, c1);

    const found = await tasks.summarizeChanges(a, ['100', '101', '102']);
    expect([...found.entries()].sort()).toEqual([
      ['100', { created: 2, updated: 0, deleted: 0, undone: false }],
      ['101', { created: 2, updated: 1, deleted: 1, undone: false }],
    ]);

    await tasks.undoLastChange(a);
    expect((await tasks.summarizeChanges(a, ['101'])).get('101')).toEqual({ created: 2, updated: 1, deleted: 1, undone: true });
  });

  it('只统计自己的；空列表返回空', async () => {
    const a = await seedUser(ds!);
    const b = await seedUser(ds!, 'b@example.com');
    await create(b, { userId: b, batchKey: 'k', sourceMessageId: '100' });

    expect((await tasks.summarizeChanges(a, ['100'])).size).toBe(0);
    expect((await tasks.summarizeChanges(a, [])).size).toBe(0);
  });
});
