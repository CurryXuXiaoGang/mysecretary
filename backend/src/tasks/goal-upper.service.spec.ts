import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { testAnalytics } from '../analytics/testing/analytics-stub';
import { User } from '../users/entities/user.entity';
import { Task } from './entities/task.entity';
import { TaskUndoBatch } from './entities/task-undo-batch.entity';
import { TaskUndoOperation } from './entities/task-undo-operation.entity';
import { TaskUndoService } from './task-undo.service';
import { TasksService, type TaskFields } from './tasks.service';
import { seedTask, seedUser, taskRow } from './testing/task-seeds';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([User, Task, TaskUndoBatch, TaskUndoOperation]);
const ZONE = 'Asia/Shanghai';
const MIGRATION = readFileSync(join(__dirname, '../../migrations/2027-01-05-goal-levels.sql'), 'utf8');

describe.skipIf(!ds)('目标算在一个更大的目标里（服务层）', () => {
  let tasks: TasksService;
  let user: string;
  let batch = 0;

  beforeEach(async () => {
    await ds!.query('TRUNCATE task_undo_operations, task_undo_batches, tasks, users RESTART IDENTITY CASCADE');
    tasks = new TasksService(ds!.getRepository(Task), ds!, new TaskUndoService(ds!), testAnalytics());
    user = await seedUser(ds!);
  });
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  const change = () => ({ userId: user, batchKey: `b${++batch}` });
  const goal = async (level: number, start: string, end: string, over: Record<string, unknown> = {}, owner = user) =>
    String((await seedTask(ds!, owner, { level, period_start: start, period_end: end, start_time: null, end_time: null, title: `目标${++batch}`, ...over })).id);
  const year = (over = {}, owner = user) => goal(1, '2027-01-01', '2027-12-31', over, owner);
  const quarter = (over = {}) => goal(5, '2027-01-01', '2027-03-31', over);
  const month = (over = {}) => goal(2, '2027-01-01', '2027-01-31', over);
  const row = (id: string) => taskRow(ds!, id);
  const update = (id: string, fields: TaskFields) => tasks.updateTask(id, user, fields, change(), ZONE);
  const rejected = async (run: Promise<unknown>, key: string) => {
    await expect(run).rejects.toMatchObject({ key });
  };

  it('挂上、换、去掉；只记在 goal_ids 上', async () => {
    const [y, q, m] = [await year({ title: '身体变好' }), await quarter(), await month()];

    expect((await update(m, { addGoalIds: [y] }))!.goals).toEqual(['身体变好']);
    await update(m, { addGoalIds: [q] });
    expect(await row(m)).toMatchObject({ goal_ids: [q], parent_id: null });

    await update(m, { removeGoalIds: [q] });
    expect((await row(m)).goal_ids).toEqual([]);
  });

  it('级别一样或更小、不是目标、别人的、取消的、日期不包含到期那天：都不行，什么都不改', async () => {
    const q = await quarter();
    const other = await seedUser(ds!);
    const bad = [
      await quarter(),
      await month(),
      await goal(3, '2027-03-29', '2027-04-04'),
      String((await seedTask(ds!, user)).id),
      await year({}, other),
      await year({ status: 3 }),
      await goal(1, '2026-01-01', '2026-12-31'),
    ];
    for (const id of bad) await rejected(update(q, { addGoalIds: [id] }), 'task.badUpperGoal');
    await rejected(update(q, { addGoalIds: [await year(), await year()] }), 'task.oneUpperGoal');
    expect((await row(q)).goal_ids).toEqual([]);
  });

  it('标过结果的也能选；改了日期对不上，关系留着', async () => {
    const y = await year({ status: 2 });
    const m = await month();
    await update(m, { addGoalIds: [y] });

    await update(m, { periodStart: '2028-01-01', periodEnd: '2028-01-31' });

    expect((await row(m)).goal_ids).toEqual([y]);
  });

  it('删上级：下级都留下，撤销后关系回来', async () => {
    const y = await year();
    const m = await month();
    await update(m, { addGoalIds: [y] });

    await tasks.deleteTask(y, user, change(), { timezone: ZONE });
    expect(await row(m)).toMatchObject({ goal_ids: [y] });
    expect((await tasks.getTaskDetail(user, m, ZONE))!.upperGoal).toBeNull();

    await tasks.undoLastChange(user);
    expect((await tasks.getTaskDetail(user, m, ZONE))!.upperGoal).toMatchObject({ id: y });
  });

  it('还用 parent_id 挂着的下级目标（撤销写回的、发版窗口里建的）：删上级时它和它的事都留下', async () => {
    const y = await year();
    const m = await month({ parent_id: y });
    const day = String((await seedTask(ds!, user, { parent_id: m })).id);

    await tasks.deleteTask(y, user, change(), { timezone: ZONE });

    expect(await row(m)).toMatchObject({ goal_ids: [y], parent_id: null });
    expect(await row(day)).toMatchObject({ parent_id: m });

    await tasks.undoLastChange(user);
    expect((await tasks.getTaskDetail(user, m, ZONE))!.upperGoal).toMatchObject({ id: y });
  });

  it('查任务、详情页的聊天都带得出目标算在哪', async () => {
    const y = await year({ title: '身体变好' });
    const m = await month();
    await update(m, { addGoalIds: [y] });

    const found = await tasks.goalsOfTasks(user, await tasks.getTasksByIds(user, [m, y]));
    expect(found.get(m)).toEqual([{ id: y, title: '身体变好' }]);
    expect(found.get(y)).toEqual([]);

    const context = await tasks.resolvePageContext(user, { type: 'task', taskId: m } as never);
    expect(context).toMatchObject({ ancestors: [{ level: 1, title: '身体变好' }] });
  });

  it('建目标时能一起挂；用 parent_id 指着更大目标的改记成同一种关系', async () => {
    const y = await year();
    const base = { userId: user, level: 2, periodStart: '2027-01-01', periodEnd: '2027-01-31', source: 1 };
    const a = await tasks.createTask({ ...base, title: '甲', goalIds: [y] }, change());
    const b = await tasks.createTask({ ...base, title: '乙', parentId: y }, change());
    for (const task of [a, b]) expect(await row(String(task.id))).toMatchObject({ goal_ids: [y], parent_id: null });
    await expect(tasks.createTask({ ...base, level: 1, title: '丙', goalIds: [y] }, change())).rejects.toMatchObject({ key: 'task.badUpperGoal' });
  });

  it('详情给出现在的上级和可选的', async () => {
    const y = await year({ title: '身体变好' });
    const q = await quarter({ title: '减重' });
    const m = await month();
    await month();
    await update(m, { addGoalIds: [q] });

    const detail = (await tasks.getTaskDetail(user, m, ZONE))!;

    expect(detail.upperGoal).toMatchObject({ id: q, title: '减重', level: 5 });
    expect(detail.upperOptions!.map((g) => g.id)).toEqual([y, q]);
  });

  it('迁移：parent_id 指着更大目标的改成 goal_ids，别的不动，重复执行不变', async () => {
    const y = await year();
    const m = await month({ parent_id: y });
    const same = await month({ parent_id: m });
    const split = String((await seedTask(ds!, user, { parent_id: m })).id);

    await ds!.query(MIGRATION);
    await ds!.query(MIGRATION);

    expect(await row(m)).toMatchObject({ goal_ids: [y], parent_id: null });
    expect(await row(same)).toMatchObject({ goal_ids: [], parent_id: m });
    expect(await row(split)).toMatchObject({ parent_id: m });
  });

  describe('来源链路', () => {
    const named = (rows: Array<{ title: string }> | undefined) => rows!.map((t) => t.title);
    const chain = async (id: string) => named((await tasks.getTaskDetail(user, id, ZONE))!.ancestors);
    const week = (over = {}) => goal(3, '2027-01-04', '2027-01-10', over);
    const under = async (parent: string, over: Record<string, unknown> = {}) =>
      String((await seedTask(ds!, user, { parent_id: parent, title: '这件事', period_start: '2027-01-05', period_end: '2027-01-05', ...over })).id);
    const hang = (lower: string, upper: string) => ds!.query('UPDATE tasks SET goal_ids = ARRAY[$1::bigint] WHERE id = $2', [upper, lower]);

    async function fourLevels() {
      const [y, q, m, w] = [await year({ title: '年' }), await quarter({ title: '季' }), await month({ title: '月' }), await week({ title: '周' })];
      await hang(q, y);
      await hang(m, q);
      await hang(w, m);
      return { y, q, m, w, day: await under(w) };
    }

    it('从拆出它的目标一直往上，大的在前；目标自己的详情列出上面的', async () => {
      const g = await fourLevels();

      expect(await chain(g.day)).toEqual(['年', '季', '月', '周', '这件事']);
      expect(await chain(g.m)).toEqual(['年', '季', '月']);
      // 和原来一样是整行任务（下划线列名），手机和网页照着列
      expect((await tasks.getTaskDetail(user, g.day, ZONE))!.ancestors![0]).toMatchObject({ id: g.y, level: 1, period_start: expect.anything() });
    });

    it('勾选归过去的目标不进这一串', async () => {
      const g = await fourLevels();
      const other = await month({ title: '归过去的' });
      await update(g.day, { addGoalIds: [other] });
      const loose = String((await seedTask(ds!, user, { title: '散事' })).id);
      await hang(loose, other);

      expect(await chain(g.day)).toEqual(['年', '季', '月', '周', '这件事']);
      expect(await chain(loose)).toEqual(['散事']);
    });

    it('取消了的上级到那里为止；拆出它的那个取消了仍列着', async () => {
      const g = await fourLevels();
      await ds!.query('UPDATE tasks SET status = 3 WHERE id = ANY($1::bigint[])', [[g.q, g.w]]);

      expect(await chain(g.day)).toEqual(['月', '周', '这件事']);
      expect(await chain(g.m)).toEqual(['月']);
    });

    it('别人的目标、级别不够大的不往上带，绕不成圈', async () => {
      const theirs = await year({ title: '别人的' }, await seedUser(ds!, 'b@example.com'));
      const [a, b] = [await month({ title: '甲' }), await month({ title: '乙' })];
      const q = await quarter({ title: '季' });
      await hang(a, b);
      await hang(b, a);
      await hang(q, theirs);

      expect(await chain(a)).toEqual(['甲']);
      expect(await chain(q)).toEqual(['季']);
    });

    it('聊天里任务详情页用同一串，归属目标那一行不再重复串里的', async () => {
      const g = await fourLevels();
      const other = await month({ title: '归过去的' });
      await update(g.day, { addGoalIds: [other] });
      const context = (id: string) => tasks.resolvePageContext(user, { type: 'task', taskId: id });
      const of = (level: number, title: string) => ({ level, title });

      expect(await context(g.day)).toMatchObject({
        task: { goalTitles: ['归过去的'] },
        ancestors: [of(1, '年'), of(5, '季'), of(2, '月'), of(3, '周')],
      });
      const goalPage = await context(g.m);
      expect(goalPage).toMatchObject({ ancestors: [of(1, '年'), of(5, '季')] });
      expect(goalPage).not.toHaveProperty('task.goalTitles');
    });
  });
});
