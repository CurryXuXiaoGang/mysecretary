import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { User } from '../users/entities/user.entity';
import { Task } from './entities/task.entity';
import { TaskUndoBatch } from './entities/task-undo-batch.entity';
import { TaskUndoOperation } from './entities/task-undo-operation.entity';
import { TaskUndoService } from './task-undo.service';
import { TasksService } from './tasks.service';
import { testAnalytics } from '../analytics/testing/analytics-stub';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([User, Task, TaskUndoBatch, TaskUndoOperation]);

describe.skipIf(!ds)('任务撤销（一次对话整批回退）', () => {
  let undo: TaskUndoService;
  let tasks: TasksService;

  beforeEach(async () => {
    vi.restoreAllMocks();
    await ds!.query('TRUNCATE task_undo_operations, task_undo_batches, tasks, users RESTART IDENTITY CASCADE');
    undo = new TaskUndoService(ds!);
    tasks = new TasksService(ds!.getRepository(Task), ds!, undo, testAnalytics());
  });
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  async function seedUser(email = 'a@example.com'): Promise<string> {
    const rows = await ds!.query('INSERT INTO users (nickname) VALUES (NULL) RETURNING id');
    return String(rows[0].id);
  }

  async function seedTask(userId: string, overrides: Record<string, unknown> = {}): Promise<Record<string, any>> {
    const t = {
      level: 4,
      title: '任务',
      period_start: '2026-12-20',
      period_end: '2026-12-20',
      start_time: '09:00',
      end_time: '10:00',
      status: 1,
      source: 1,
      ...overrides,
    };
    const rows = await ds!.query(
      `INSERT INTO tasks (user_id, parent_id, level, title, description, period_start, period_end, start_time, end_time, estimated_duration_min, status, source)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING *`,
      [
        userId,
        t.parent_id ?? null,
        t.level,
        t.title,
        t.description ?? null,
        t.period_start,
        t.period_end,
        t.start_time,
        t.end_time,
        t.estimated_duration_min ?? null,
        t.status,
        t.source,
      ],
    );
    return rows[0];
  }

  const taskRow = async (id: string) =>
    (await ds!.query('SELECT *, plan_started_on::text AS plan_started_on FROM tasks WHERE id = $1', [id]))[0];

  it('一轮对话里的多条新建、修改、删除和级联删除，一次撤销全部还原', async () => {
    const user = await seedUser();
    const other = await seedUser('b@example.com');
    const otherTask = await seedTask(other, { title: '别人的任务' });

    const target = await seedTask(user, {
      title: '旧标题',
      description: '旧描述',
      period_start: '2026-12-20',
      period_end: '2026-12-20',
      start_time: '09:00',
      end_time: '10:00',
      estimated_duration_min: 30,
      status: 1,
    });
    const parent = await seedTask(user, {
      level: 2,
      title: '旧月目标',
      period_start: '2026-12-01',
      period_end: '2026-12-31',
      start_time: null,
      end_time: null,
    });
    const unfinishedChild = await seedTask(user, { parent_id: parent.id, title: '未完成子任务', status: 1, period_start: '2026-12-05', period_end: '2026-12-05' });
    const doneChild = await seedTask(user, { parent_id: parent.id, title: '已完成子任务', status: 2, period_start: '2026-12-03', period_end: '2026-12-03' });
    const grandChild = await seedTask(user, { parent_id: unfinishedChild.id, title: '孙任务', status: 1, period_start: '2026-12-06', period_end: '2026-12-06' });

    const change = { userId: user, batchKey: 'batch-1', sourceMessageId: '77' };
    const createdA = await tasks.createTask(
      { userId: user, level: 4, title: '新建A', periodStart: '2026-12-21', periodEnd: '2026-12-21', startTime: '08:00', endTime: '09:00', source: 1, status: 1 },
      change,
    );
    const createdB = await tasks.createTask(
      { userId: user, level: 4, title: '新建B', periodStart: '2026-12-22', periodEnd: '2026-12-22', startTime: '08:00', endTime: '09:00', source: 1, status: 1 },
      change,
    );
    await tasks.updateTask(
      target.id,
      user,
      { title: '新标题', description: '新描述', startTime: '11:00', endTime: '12:00', estimatedDurationMin: 45, status: 2 },
      change,
    );
    await tasks.deleteTask(parent.id, user, change);

    expect(await taskRow(createdA.id)).toBeTruthy();
    expect((await taskRow(target.id)).title).toBe('新标题');
    expect(await taskRow(parent.id)).toBeUndefined();
    expect(await taskRow(unfinishedChild.id)).toBeUndefined();
    expect(await taskRow(grandChild.id)).toBeUndefined();
    expect((await taskRow(doneChild.id)).parent_id).toBeNull();

    const result = await tasks.undoLastChange(user);

    expect(result.done).toBe(true);
    expect(result.reverted).toEqual({ created: 2, updated: 1, deleted: 1 });
    expect(result.removedTasks?.map((t) => t.title).sort()).toEqual(['新建A', '新建B']);
    expect(result.restoredTasks?.map((t) => t.title)).toEqual(
      expect.arrayContaining(['旧标题', '旧月目标', '未完成子任务', '已完成子任务', '孙任务']),
    );

    expect(await taskRow(createdA.id)).toBeUndefined();
    expect(await taskRow(createdB.id)).toBeUndefined();
    const restoredTarget = await taskRow(target.id);
    expect(restoredTarget).toMatchObject({
      title: '旧标题',
      description: '旧描述',
      start_time: '09:00:00',
      end_time: '10:00:00',
      estimated_duration_min: 30,
      status: 1,
    });
    expect(await taskRow(parent.id)).toMatchObject({ id: parent.id, title: '旧月目标', level: 2 });
    expect(await taskRow(unfinishedChild.id)).toMatchObject({ parent_id: parent.id, status: 1 });
    expect(await taskRow(grandChild.id)).toMatchObject({ parent_id: unfinishedChild.id, status: 1 });
    expect((await taskRow(doneChild.id)).parent_id).toBe(parent.id);
    expect((await taskRow(otherTask.id)).title).toBe('别人的任务');

    const batch = (await ds!.query('SELECT source_message_id::text AS source_message_id, undone_at FROM task_undo_batches WHERE user_id = $1', [user]))[0];
    expect(batch.source_message_id).toBe('77');
    expect(batch.undone_at).not.toBeNull();

    // 已经撤销过，再撤销没有东西可做
    expect(await tasks.undoLastChange(user)).toEqual({ error: '没有可以撤销的修改' });
  });

  it('多次修改逐批撤销：每次只回退最近一批', async () => {
    const user = await seedUser();
    const existing = await seedTask(user, { title: '原任务' });

    await tasks.createTask(
      { userId: user, level: 4, title: '第一批建的', periodStart: '2026-12-21', periodEnd: '2026-12-21', source: 1, status: 1 },
      { userId: user, batchKey: 'b1' },
    );
    await tasks.updateTask(existing.id, user, { title: '第二批改的' }, { userId: user, batchKey: 'b2' });

    const firstUndo = await tasks.undoLastChange(user);
    expect(firstUndo.done).toBe(true);
    expect(firstUndo.reverted).toEqual({ created: 0, updated: 1, deleted: 0 });
    expect((await taskRow(existing.id)).title).toBe('原任务');
    expect((await ds!.query('SELECT count(*)::int AS n FROM tasks WHERE title = $1', ['第一批建的']))[0].n).toBe(1);

    const secondUndo = await tasks.undoLastChange(user);
    expect(secondUndo.done).toBe(true);
    expect(secondUndo.reverted).toEqual({ created: 1, updated: 0, deleted: 0 });
    expect((await ds!.query('SELECT count(*)::int AS n FROM tasks WHERE title = $1', ['第一批建的']))[0].n).toBe(0);
    expect((await taskRow(existing.id)).title).toBe('原任务');

    expect(await tasks.undoLastChange(user)).toEqual({ error: '没有可以撤销的修改' });
  });

  it('同一批里先新建后删除、或先建子任务再删父任务，撤销后回到这一批开始前的状态', async () => {
    const user = await seedUser();
    const parent = await seedTask(user, { level: 2, title: '原有目标', period_start: '2026-12-01', period_end: '2026-12-31', start_time: null, end_time: null });
    const change = { userId: user, batchKey: 'b1' };

    const createdThenDeleted = await tasks.createTask(
      { userId: user, level: 4, title: '建了又删', periodStart: '2026-12-21', periodEnd: '2026-12-21', source: 1, status: 1 },
      change,
    );
    await tasks.updateTask(createdThenDeleted.id, user, { title: '改过又删' }, change);
    await tasks.deleteTask(createdThenDeleted.id, user, change);

    const newChild = await tasks.createTask(
      { userId: user, level: 4, title: '新子任务', periodStart: '2026-12-22', periodEnd: '2026-12-22', parentId: parent.id, source: 1, status: 1 },
      change,
    );
    await tasks.deleteTask(parent.id, user, change);

    const result = await tasks.undoLastChange(user);
    expect(result.done).toBe(true);

    expect(await taskRow(createdThenDeleted.id)).toBeUndefined();
    expect(await taskRow(newChild.id)).toBeUndefined();
    expect(await taskRow(parent.id)).toMatchObject({ title: '原有目标' });
    expect((await ds!.query('SELECT count(*)::int AS n FROM tasks WHERE user_id = $1', [user]))[0].n).toBe(1);
  });

  it('新建的任务之后被外部路径挂上子任务，撤销新建按删除规则处理子树，不会卡住更早批次的撤销', async () => {
    const user = await seedUser();
    const older = await tasks.createTask(
      { userId: user, level: 4, title: '更早批次建的', periodStart: '2026-12-19', periodEnd: '2026-12-19', source: 1, status: 1 },
      { userId: user, batchKey: 'b0' },
    );
    const created = await tasks.createTask(
      { userId: user, level: 2, title: '新建目标', periodStart: '2026-12-01', periodEnd: '2026-12-31', source: 1, status: 1 },
      { userId: user, batchKey: 'b1' },
    );
    // 模拟夜间排期在聊天新建的目标下生成、但不进入撤销记录的子任务
    const externalUnfinished = await seedTask(user, {
      parent_id: created.id,
      title: '排期生成的未完成子任务',
      period_start: '2026-12-21',
      period_end: '2026-12-21',
      status: 1,
      source: 3,
    });
    const externalDone = await seedTask(user, {
      parent_id: created.id,
      title: '已完成的子任务',
      period_start: '2026-12-20',
      period_end: '2026-12-20',
      status: 2,
      source: 3,
    });

    const first = await tasks.undoLastChange(user);

    expect(first.done).toBe(true);
    expect(first.reverted).toEqual({ created: 1, updated: 0, deleted: 0 });
    expect(typeof first.batchCreatedAt).toBe('string');
    expect(await taskRow(created.id)).toBeUndefined();
    expect(await taskRow(externalUnfinished.id)).toBeUndefined();
    expect(await taskRow(externalDone.id)).toMatchObject({ parent_id: null, status: 2, source: 3 });
    expect(await taskRow(older.id)).toBeTruthy();

    // 没有被外键卡死，更早一批还能继续撤销
    const second = await tasks.undoLastChange(user);
    expect(second).toMatchObject({ done: true, reverted: { created: 1, updated: 0, deleted: 0 } });
    expect(await taskRow(older.id)).toBeUndefined();
    expect(await taskRow(externalDone.id)).toMatchObject({ parent_id: null, status: 2 });
  });

  it('撤销只作用于当前用户，并排除当前这一轮正在记录的批次', async () => {
    const userA = await seedUser('a@example.com');
    const userB = await seedUser('b@example.com');
    await tasks.createTask(
      { userId: userA, level: 4, title: 'A 的任务', periodStart: '2026-12-21', periodEnd: '2026-12-21', source: 1, status: 1 },
      { userId: userA, batchKey: 'a1' },
    );
    await tasks.createTask(
      { userId: userB, level: 4, title: 'B 的任务', periodStart: '2026-12-21', periodEnd: '2026-12-21', source: 1, status: 1 },
      { userId: userB, batchKey: 'b1' },
    );

    // 当前轮次自己的批次不能被自己撤销
    expect(await tasks.undoLastChange(userA, 'a1')).toEqual({ error: '没有可以撤销的修改' });
    const countA = async () => (await ds!.query('SELECT count(*)::int AS n FROM tasks WHERE user_id = $1', [userA]))[0].n;
    expect(await countA()).toBe(1);

    await tasks.undoLastChange(userA);
    expect(await countA()).toBe(0);
    expect((await ds!.query('SELECT count(*)::int AS n FROM tasks WHERE user_id = $1', [userB]))[0].n).toBe(1);
    expect(await tasks.undoLastChange(userB)).toMatchObject({ done: true, reverted: { created: 1, updated: 0, deleted: 0 } });
  });

  it('撤销把初定日期、延期次数和完成时间还原到那一批改动之前', async () => {
    const user = await seedUser();
    const id = String((await seedTask(user)).id);
    const original = await taskRow(id);
    await tasks.updateTask(id, user, { periodStart: '2026-12-21', periodEnd: '2026-12-21', status: 2 }, { userId: user, batchKey: 'b1' });
    const afterFirst = await taskRow(id);
    expect(afterFirst).toMatchObject({ postpone_count: 1, completed_at: expect.any(Date) });
    await tasks.updateTask(id, user, { periodStart: '2026-12-22', periodEnd: '2026-12-22', status: 1 }, { userId: user, batchKey: 'b2' });

    await tasks.undoLastChange(user);
    expect(await taskRow(id)).toEqual(afterFirst);
    await tasks.undoLastChange(user);
    expect(await taskRow(id)).toEqual(original);
  });

  it('加这三项之前记下的快照里没有它们，照样能撤销，延期次数按 0 处理', async () => {
    const user = await seedUser();
    const id = String((await seedTask(user, { title: '旧标题' })).id);
    await tasks.updateTask(id, user, { title: '新标题' }, { userId: user, batchKey: 'b1' });
    await ds!.query(
      `UPDATE task_undo_operations SET before_state = before_state - ARRAY['original_date', 'postpone_count', 'completed_at']`,
    );

    expect((await tasks.undoLastChange(user)).done).toBe(true);
    expect(await taskRow(id)).toMatchObject({ title: '旧标题', original_date: null, postpone_count: 0, completed_at: null });
  });

  it('加说好的日子这一列之前记下的快照照样能撤，这一列为空', async () => {
    const user = await seedUser();
    const id = String((await seedTask(user, { title: '旧标题' })).id);
    await tasks.updateTask(id, user, { title: '新标题' }, { userId: user, batchKey: 'b1' });
    await ds!.query(`UPDATE task_undo_operations SET before_state = before_state - 'plan_schedule'`);

    expect((await tasks.undoLastChange(user)).done).toBe(true);
    expect(await taskRow(id)).toMatchObject({ title: '旧标题', plan_schedule: null });
  });

  it('修改或删除不存在的任务不产生撤销记录', async () => {
    const user = await seedUser();
    const change = { userId: user, batchKey: 'b1' };

    expect(await tasks.updateTask('999999', user, { title: '不存在' }, change)).toBeNull();
    await tasks.deleteTask('999999', user, change);

    expect((await ds!.query('SELECT count(*)::int AS n FROM task_undo_batches'))[0].n).toBe(0);
    expect(await tasks.undoLastChange(user)).toEqual({ error: '没有可以撤销的修改' });
  });

  it('改过方案字段的目标撤销后四列恢复原值', async () => {
    const user = await seedUser();

    // 直接插入带方案字段的任务（模拟 Task 5.1 一步建好之后的状态）
    const [inserted] = await ds!.query(
      `INSERT INTO tasks (user_id, level, title, period_start, period_end, status, source,
                          plan_id, plan_start_stage, plan_started_on, plan_practice)
       VALUES ($1, 2, '表达力目标', '2026-12-01', '2027-03-28', 1, 1,
               'plan-expression-12w', 1, '2026-12-23', null)
       RETURNING id`,
      [user],
    );
    const taskId = String(inserted.id);

    // 取快照作为 before_state（Task 1.2 修复前：快照里没有四列）
    const before = await undo.snapshotTask(ds!.createEntityManager(), taskId, user);
    expect(before).not.toBeNull();

    // RED 阶段在这里失败：taskSelect() 不含 plan_id，before['plan_id'] 是 undefined
    expect(before!['plan_id']).toBe('plan-expression-12w');
    expect(before!['plan_start_stage']).toBe(1);
    expect(String(before!['plan_started_on'])).toMatch(/^2026-12-23/);
    expect(before!['plan_practice']).toBeNull();

    // 修改 plan_practice 和 title（模拟未来 Task 5.2 decompose 时的写入）
    await ds!.query(
      'UPDATE tasks SET title = $1, plan_practice = $2 WHERE id = $3',
      ['改后的标题', 's1-read', taskId],
    );
    const after = await undo.snapshotTask(ds!.createEntityManager(), taskId, user);

    // 记录 update 操作
    const change = { userId: user, batchKey: 'plan-update-batch' };
    await undo.recordOperation(ds!.createEntityManager(), change, {
      kind: 'update',
      taskId,
      before: before!,
      after: after ?? undefined,
    });

    // 撤销
    const result = await tasks.undoLastChange(user);
    expect(result.done).toBe(true);
    expect(result.reverted).toEqual({ created: 0, updated: 1, deleted: 0 });

    // 四列恢复原值
    const restored = await taskRow(taskId);
    expect(restored.plan_id).toBe('plan-expression-12w');
    expect(Number(restored.plan_start_stage)).toBe(1);
    expect(String(restored.plan_started_on)).toMatch(/^2026-12-23/);
    expect(restored.plan_practice).toBeNull();
    // 普通字段也一并还原
    expect(restored.title).toBe('表达力目标');
  });

  it('撤销建目标那一批后目标和它的方案记录都不在', async () => {
    const user = await seedUser();

    // 直接插入带 plan_id 的目标（模拟 Task 5.1 建目标时一并写入方案字段）
    const [goalRow] = await ds!.query(
      `INSERT INTO tasks (user_id, level, title, period_start, period_end, status, source,
                          plan_id, plan_start_stage, plan_started_on)
       VALUES ($1, 2, '表达力目标', '2026-12-01', '2027-03-28', 1, 1,
               'plan-expression-12w', 1, '2026-12-23')
       RETURNING id`,
      [user],
    );
    const goalId = String(goalRow.id);

    // 取快照作为 after_state（RED 阶段：快照不含 plan_id，断言在此失败）
    const goalAfter = await undo.snapshotTask(ds!.createEntityManager(), goalId, user);
    expect(goalAfter).not.toBeNull();
    expect(goalAfter!['plan_id']).toBe('plan-expression-12w');

    const change = { userId: user, batchKey: 'create-plan-goal' };
    await undo.recordOperation(ds!.createEntityManager(), change, {
      kind: 'create',
      taskId: goalId,
      after: goalAfter ?? undefined,
    });

    // 在目标下建方案子任务（带 plan_practice）
    const [subRow] = await ds!.query(
      `INSERT INTO tasks (user_id, parent_id, level, title,
                          period_start, period_end, status, source, plan_practice)
       VALUES ($1, $2, 4, '朗读训练',
               '2026-12-02', '2026-12-02', 1, 2, 's1-read')
       RETURNING id`,
      [user, goalId],
    );
    const subId = String(subRow.id);
    const subAfter = await undo.snapshotTask(ds!.createEntityManager(), subId, user);
    expect(subAfter!['plan_practice']).toBe('s1-read');

    await undo.recordOperation(ds!.createEntityManager(), change, {
      kind: 'create',
      taskId: subId,
      after: subAfter ?? undefined,
    });

    // 撤销这一批
    const result = await tasks.undoLastChange(user);
    expect(result.done).toBe(true);
    expect(result.reverted).toMatchObject({ created: 2 });

    // 目标和子任务都已删除
    expect(await taskRow(goalId)).toBeUndefined();
    expect(await taskRow(subId)).toBeUndefined();

    // 没有任何残余的方案关联行
    const [{ n }] = await ds!.query(
      `SELECT count(*)::int AS n FROM tasks
       WHERE user_id = $1 AND (plan_id IS NOT NULL OR plan_practice IS NOT NULL)`,
      [user],
    );
    expect(n).toBe(0);
  });

  it('删上级目标：下级目标不管结果都留下、改记成算在里面；撤销后都回到原样，没做到的连原因一起', async () => {
    const user = await seedUser();
    const goal = { level: 2, period_start: '2026-12-01', period_end: '2026-12-31', start_time: null, end_time: null };
    const year = await seedTask(user, { ...goal, level: 1, title: '读完 12 本书', period_start: '2026-01-01' });
    const [achieved, missed, unfinished, cancelled] = await Promise.all(
      ([['达成的', 2], ['没做到的', 4], ['未完成的', 1], ['已取消的', 3]] as const).map(([title, status]) =>
        seedTask(user, { ...goal, parent_id: year.id, title, status }),
      ),
    );
    await ds!.query(`UPDATE tasks SET outcome_note = '加班太多' WHERE id = $1`, [missed.id]);
    const all = [achieved, missed, unfinished, cancelled];
    const state = async () =>
      Promise.all(all.map(async ({ id }) => {
        const row = await taskRow(id);
        return row && { parent: row.parent_id, status: row.status, note: row.outcome_note };
      }));
    const before = await state();

    await tasks.deleteTask(String(year.id), user, { userId: user, batchKey: 'chat-1' });

    expect(await taskRow(year.id)).toBeUndefined();
    expect(await state()).toEqual([
      { parent: null, status: 2, note: null },
      { parent: null, status: 4, note: '加班太多' },
      { parent: null, status: 1, note: null },
      { parent: null, status: 3, note: null },
    ]);

    expect((await tasks.undoLastChange(user)).done).toBe(true);

    // 挂法改记到 goal_ids 上了，撤销回来的也是新写法；结果和原因照原样
    expect(await state()).toEqual(before.map((row) => ({ ...row, parent: null })));
    for (const { id } of all) expect((await taskRow(id)).goal_ids).toEqual([year.id]);
  });
});
