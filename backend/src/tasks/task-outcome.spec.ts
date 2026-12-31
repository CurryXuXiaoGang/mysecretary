import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { User } from '../users/entities/user.entity';
import { Task } from './entities/task.entity';
import { TaskUndoBatch } from './entities/task-undo-batch.entity';
import { TaskUndoOperation } from './entities/task-undo-operation.entity';
import { TaskUpdateError } from './task-errors';
import { TaskUndoService } from './task-undo.service';
import { TasksService } from './tasks.service';
import { seedTask, seedUser, taskRow } from './testing/task-seeds';
import { testAnalytics } from '../analytics/testing/analytics-stub';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([User, Task, TaskUndoBatch, TaskUndoOperation]);

describe.skipIf(!ds)('目标记成没做到和原因', () => {
  let tasks: TasksService;
  let user: string;
  let turn = 0;

  beforeEach(async () => {
    await ds!.query('TRUNCATE task_undo_operations, task_undo_batches, tasks, users RESTART IDENTITY CASCADE');
    tasks = new TasksService(ds!.getRepository(Task), ds!, new TaskUndoService(ds!), testAnalytics());
    user = await seedUser(ds!);
  });
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  const seedGoal = async (over: Record<string, unknown> = {}) =>
    String((await seedTask(ds!, user, {
      level: 2, title: '跑步目标', period_start: '2026-12-01', period_end: '2026-12-31', start_time: null, end_time: null, ...over,
    })).id);
  const update = (id: string, fields: Partial<Task>) => tasks.updateTask(id, user, fields);
  // 每次算聊天里单独的一轮，可以撤销
  const chat = (id: string, fields: Partial<Task>) => tasks.updateTask(id, user, fields, { userId: user, batchKey: `turn-${++turn}` });
  const batches = async () => (await ds!.query('SELECT count(*)::int AS n FROM task_undo_batches'))[0].n;

  it('月目标记成没做到并带原因：没有完成时间', async () => {
    const id = await seedGoal();

    expect(await update(id, { status: 4, outcomeNote: '加班太多' }))
      .toMatchObject({ status: 4, outcomeNote: '加班太多', completedAt: null });
  });

  it('改成已完成：原因清空，记下完成时间', async () => {
    const id = await seedGoal();
    await update(id, { status: 4, outcomeNote: '加班太多' });

    const task = await update(id, { status: 2 });

    expect(task).toMatchObject({ status: 2, outcomeNote: null });
    expect(task!.completedAt).not.toBeNull();
  });

  it.each([1, 3])('改成状态 %i：原因清空，即使同时又传了原因', async (status) => {
    const id = await seedGoal();
    await update(id, { status: 4, outcomeNote: '加班太多' });

    expect(await update(id, { status, outcomeNote: '不该留下' })).toMatchObject({ status, outcomeNote: null });
  });

  it('已经没做到，只补原因：写进去', async () => {
    const id = await seedGoal();
    await update(id, { status: 4 });

    expect(await update(id, { outcomeNote: '出差太多' })).toMatchObject({ status: 4, outcomeNote: '出差太多' });
  });

  it('已经没做到，聊天里只补原因：算改动，能撤销', async () => {
    const id = await seedGoal();
    await update(id, { status: 4, outcomeNote: '加班太多' });
    await chat(id, { outcomeNote: '出差太多' });

    await tasks.undoLastChange(user);

    expect(await taskRow(ds!, id)).toMatchObject({ status: 4, outcome_note: '加班太多' });
  });

  // 秘书说办好了就必须真的改了数据：写不进去的要报错，不能当成功
  const rejected = async (id: string, fields: Partial<Task>, key: string) => {
    const before = await taskRow(ds!, id);
    const error = await chat(id, fields).then(() => null, (e: unknown) => e);
    expect(error).toBeInstanceOf(TaskUpdateError);
    expect((error as TaskUpdateError).key).toBe(key);
    expect(await taskRow(ds!, id)).toEqual(before);
    expect(await batches()).toBe(0);
  };

  it.each([
    ['还没说结果的目标', { status: 1 }],
    ['已完成的目标', { status: 2 }],
    ['已取消的目标', { status: 3 }],
    ['日级任务', { level: 4 }],
  ])('%s只传原因：报错，什么都不写', async (_name, over) => {
    await rejected(await seedGoal(over), { outcomeNote: '出差太多' }, 'task.noteNeedsMissed');
  });

  it('只传原因不传状态、同时还改标题：整次不写', async () => {
    await rejected(await seedGoal(), { title: '改名', outcomeNote: '出差太多' }, 'task.noteNeedsMissed');
  });

  it.each<[string, Partial<Task>]>([
    ['什么都没传', {}],
    ['只传了空白的原因', { outcomeNote: '   ' }],
  ])('%s：报错，什么都不写', async (_name, fields) => {
    await rejected(await seedGoal({ status: 4 }), fields, 'task.nothingToChange');
  });

  it('再记一次没做到、这次没带原因：原来的原因还在', async () => {
    const id = await seedGoal();
    await update(id, { status: 4, outcomeNote: '加班太多' });

    expect(await update(id, { status: 4 })).toMatchObject({ outcomeNote: '加班太多' });
    expect(await update(id, { status: 4, outcomeNote: '  ' })).toMatchObject({ outcomeNote: '加班太多' });
  });

  it('原因前后空白去掉，超过 200 个字符截断，不把 emoji 切成两半', async () => {
    const id = await seedGoal();

    expect((await update(id, { status: 4, outcomeNote: '  出差  ' }))!.outcomeNote).toBe('出差');
    expect((await update(id, { status: 4, outcomeNote: '忙'.repeat(201) }))!.outcomeNote).toBe('忙'.repeat(200));
    expect((await update(id, { outcomeNote: `${'忙'.repeat(199)}💧` }))!.outcomeNote).toBe('忙'.repeat(199));
  });

  it.each([{ status: 4 }, {}])('原因里有单引号和反斜杠：原样写进去（%o）', async (status) => {
    const id = await seedGoal({ status: 4 });
    const note = "老板说'下次' \\ 再说'; DROP TABLE tasks; --";

    expect(await update(id, { ...status, outcomeNote: note })).toMatchObject({ outcomeNote: note });
  });

  it('日级任务不能记成没做到：一个字不改，也不留撤销记录', async () => {
    const id = String((await seedTask(ds!, user)).id);

    await rejected(id, { status: 4, title: '改名', outcomeNote: '没空' }, 'task.onlyGoalMissed');
  });

  it('撤销：记成没做到以后撤销，回到未完成、原因为空', async () => {
    const id = await seedGoal();
    await chat(id, { status: 4, outcomeNote: '加班太多' });

    await tasks.undoLastChange(user);

    expect(await taskRow(ds!, id)).toMatchObject({ status: 1, outcome_note: null });
  });

  it('撤销：没做到改成已完成以后撤销，回到没做到、原因还在', async () => {
    const id = await seedGoal();
    await chat(id, { status: 4, outcomeNote: '加班太多' });
    await chat(id, { status: 2 });

    const undo = await tasks.undoLastChange(user);

    expect(await taskRow(ds!, id)).toMatchObject({ status: 4, outcome_note: '加班太多', completed_at: null });
    expect(undo.restoredTasks).toMatchObject([{ id, status: '没做到' }]);
  });

  it('加原因这一列之前记下的快照照样能撤，原因为空', async () => {
    const id = await seedGoal();
    await chat(id, { status: 4, outcomeNote: '加班太多' });
    await ds!.query(`UPDATE task_undo_operations SET before_state = before_state - 'outcome_note'`);

    expect((await tasks.undoLastChange(user)).done).toBe(true);

    expect(await taskRow(ds!, id)).toMatchObject({ status: 1, outcome_note: null });
  });

  it('删掉没做到的目标：打过勾的下级留着，没打勾的一起删；撤销后原因还在', async () => {
    const id = await seedGoal();
    await update(id, { status: 4, outcomeNote: '加班太多' });
    const done = await seedTask(ds!, user, { parent_id: id, status: 2 });
    const open = await seedTask(ds!, user, { parent_id: id });

    await tasks.deleteTask(id, user, { userId: user, batchKey: 'delete' });

    expect(await taskRow(ds!, id)).toBeUndefined();
    expect(await taskRow(ds!, open.id)).toBeUndefined();
    expect((await taskRow(ds!, done.id)).parent_id).toBeNull();

    await tasks.undoLastChange(user);

    expect(await taskRow(ds!, id)).toMatchObject({ status: 4, outcome_note: '加班太多' });
    expect(await taskRow(ds!, open.id)).toBeDefined();
    expect((await taskRow(ds!, done.id)).parent_id).toBe(id);
  });
});
