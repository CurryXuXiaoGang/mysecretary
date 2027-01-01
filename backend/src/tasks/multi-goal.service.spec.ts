import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { testAnalytics } from '../analytics/testing/analytics-stub';
import { addDays } from '../common/clock.util';
import { dateToCN } from '../common/date.util';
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
const today = () => dateToCN(new Date(), ZONE);
const dayOf = (offset: number) => ({ period_start: addDays(today(), offset), period_end: addDays(today(), offset) });
const monthGoal = { level: 2, period_start: '2026-12-01', period_end: '2026-12-31', start_time: null, end_time: null };
const SCHEDULE = { days: [1], byUser: false, time: '19:30', through: '2099-01-01', weeks: 12, preview: '1' };

describe.skipIf(!ds)('一条任务算在几个目标里（服务层）', () => {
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
  const set = (id: string, column: string, value: unknown) => ds!.query(`UPDATE tasks SET ${column} = $1 WHERE id = $2`, [value, id]);
  const goal = async (title: string, over: Record<string, unknown> = {}, owner = user) =>
    String((await seedTask(ds!, owner, { ...monthGoal, title, ...over })).id);
  const daily = async (over: Record<string, unknown> = {}, owner = user) => String((await seedTask(ds!, owner, over)).id);
  const row = (id: string) => taskRow(ds!, id);
  const all = () => ds!.query('SELECT * FROM tasks ORDER BY id');
  const update = (id: string, fields: TaskFields) => tasks.updateTask(id, user, fields, change(), ZONE);
  const add = (id: string, ...goals: string[]) => update(id, { addGoalIds: goals });
  const remove = (id: string, ...goals: string[]) => update(id, { removeGoalIds: goals });
  // 详情里算在哪些目标里
  const counted = async (id: string) =>
    ((await tasks.getTaskDetail(user, id, ZONE))!.goals ?? []).map((g) => [g.title, g.from]);
  const del = (id: string) => {
    let kept = 0;
    return tasks.deleteTask(id, user, change(), { onKept: (n) => { kept = n; } }).then(() => kept);
  };

  describe('加和去掉', () => {
    it('加几个、去掉一个；goal_id 跟着记第一个', async () => {
      const [a, b] = [await goal('甲'), await goal('乙')];
      const task = await daily();

      expect((await add(task, a, b))!.goals).toEqual(['甲', '乙']);
      expect(await row(task)).toMatchObject({ goal_id: a, goal_ids: [a, b] });

      expect((await remove(task, a))!.goals).toEqual(['乙']);
      expect(await row(task)).toMatchObject({ goal_id: b, goal_ids: [b], dropped_goal_ids: [] });
      expect(await counted(task)).toEqual([['乙', 'link']]);
    });

    it('换：加和去掉一起传；两边都有的当加', async () => {
      const [a, b] = [await goal('甲'), await goal('乙')];
      const task = await daily();
      await add(task, a);

      await update(task, { addGoalIds: [b], removeGoalIds: [a, b] });

      expect((await row(task)).goal_ids).toEqual([b]);
    });

    it('已经算着的再加、没算着的去掉：成功，什么都不写', async () => {
      const [a, b] = [await goal('甲'), await goal('乙')];
      const task = await daily();
      await add(task, a);
      const before = await all();

      expect((await add(task, a))!.goals).toEqual(['甲']);
      expect((await remove(task, b))!.goals).toEqual(['甲']);

      expect(await all()).toEqual(before);
      expect(await ds!.query('SELECT 1 FROM task_undo_batches')).toHaveLength(1);
    });

    it('拆出来的任务：能再算到别处、能去掉原目标；去掉的记下，重新加上再去掉也不丢', async () => {
      const [a, b] = [await goal('每周跑步'), await goal('减重')];
      const task = await daily({ parent_id: a });

      await add(task, b, a);
      expect(await row(task)).toMatchObject({ parent_id: a, goal_ids: [b] });
      expect(await counted(task)).toEqual([['每周跑步', 'split'], ['减重', 'link']]);

      await remove(task, a);
      expect(await row(task)).toMatchObject({ parent_id: null, goal_ids: [b], dropped_goal_ids: [a] });
      expect(await counted(task)).toEqual([['减重', 'link']]);

      await add(task, a);
      await remove(task, a);
      expect(await row(task)).toMatchObject({ goal_ids: [b], dropped_goal_ids: [a] });
    });

    it('挂在别的任务下面的也能选；隔一层的原目标去掉时摘下来', async () => {
      const [a, b] = [await goal('甲'), await goal('乙')];
      const under = await daily({ parent_id: await daily({ parent_id: a }) });

      await add(under, b);
      expect(await counted(under)).toEqual([['甲', 'split'], ['乙', 'link']]);

      await remove(under, a);
      expect(await row(under)).toMatchObject({ parent_id: null, dropped_goal_ids: [a] });
    });

    it('照计划排的练习：能算到别处，不能去掉排它的目标', async () => {
      const [a, b] = [await goal('练琴'), await goal('乙')];
      const task = await daily({ parent_id: a });
      await set(task, 'plan_practice', 's1p1');
      await add(task, b);
      const before = await all();

      await expect(remove(task, a)).rejects.toMatchObject({ key: 'task.goalPlanLocked', params: { title: '练琴' } });
      await expect(update(task, { title: '新', removeGoalIds: [a] })).rejects.toMatchObject({ key: 'task.goalPlanLocked' });

      expect(await all()).toEqual(before);
      expect((await tasks.getTaskDetail(user, task, ZONE))!.goals).toMatchObject([{ from: 'split', locked: true }, { from: 'link' }]);
    });

    it('取消了的目标不能新加，原来算着的保留', async () => {
      const a = await goal('甲');
      const task = await daily();
      await add(task, a);
      await set(a, 'status', 3);

      expect((await add(task, a))!.goals).toEqual(['甲']);
      await expect(add(await daily(), a)).rejects.toMatchObject({ key: 'task.badGoal' });
    });

    it('超过 10 个：报错，什么都不改（拆出来的那个也算一个）', async () => {
      const source = await goal('原');
      const others = [];
      for (let i = 0; i < 10; i++) others.push(await goal(`目标${i}`));
      const task = await daily({ parent_id: source });
      await add(task, ...others.slice(0, 9));
      const before = await all();

      await expect(add(task, others[9])).rejects.toMatchObject({ key: 'task.tooManyGoals' });
      expect(await all()).toEqual(before);
      // 换一个不超
      await update(task, { addGoalIds: [others[9]], removeGoalIds: [others[0]] });
      await expect(
        tasks.createTask({ userId: user, level: 4, title: 'x', periodStart: '2026-12-20', periodEnd: '2026-12-20', source: 1, goalIds: [source, ...others] }),
      ).rejects.toMatchObject({ key: 'task.tooManyGoals' });
    });

    it('别人的目标、不是目标、编号乱写：加和去掉都报错，什么都不改', async () => {
      const other = await seedUser(ds!);
      const theirs = await goal('别人的', {}, other);
      const mine = await daily();
      const before = await all();

      for (const id of [theirs, mine, '999999', 'abc']) {
        await expect(add(mine, id)).rejects.toMatchObject({ key: 'task.badGoal' });
        await expect(remove(mine, id)).rejects.toMatchObject({ key: 'task.badGoal' });
      }
      expect(await all()).toEqual(before);
      expect(await tasks.updateTask(await daily({}, other), user, { addGoalIds: [await goal('甲')] }, change(), ZONE)).toBeNull();
    });

    it('库里混进别人的目标编号、别人的上级，详情和列表都带不出来', async () => {
      const other = await seedUser(ds!);
      const theirs = await goal('别人的', {}, other);
      const task = await daily({ parent_id: theirs });
      await set(task, 'goal_ids', [theirs]);

      const detail = await tasks.getTaskDetail(user, task, ZONE);

      expect(detail!.goals).toEqual([]);
      expect(detail!.goalOptions!.map((g) => g.title)).not.toContain('别人的');
      expect((await tasks.goalsOfTasks(user, await tasks.getTasksByIds(user, [task]))).get(task)).toEqual([]);
    });

    it('目标只能算进级别更大的目标', async () => {
      await expect(add(await goal('甲'), await goal('乙'))).rejects.toMatchObject({ key: 'task.badUpperGoal' });
    });

    it('两处同时加：两个都在', async () => {
      const [a, b] = [await goal('甲'), await goal('乙')];
      const task = await daily();
      // 别的连接先占着那把锁，两个都排上队了再放
      const other = ds!.createQueryRunner();
      await other.connect();
      await other.startTransaction();
      try {
        await other.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`plan:${user}`]);
        const running = Promise.all([add(task, a), add(task, b)]);
        await vi.waitFor(async () => {
          expect(await ds!.query(`SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`)).toHaveLength(2);
        }, 10_000);
        await other.commitTransaction();
        await running;
      } finally {
        if (other.isTransactionActive) await other.rollbackTransaction();
        await other.release();
      }

      expect((await row(task)).goal_ids.sort()).toEqual([a, b].sort());
    });

    it('建任务时说几个；上级是不拆的目标并进来，上级是拆的目标不重复记', async () => {
      const [a, b] = [await goal('甲'), await goal('乙')];
      await set(a, 'auto_split', false);
      const create = (fields: Partial<Task>) =>
        tasks.createTask({ userId: user, level: 4, title: 'x', periodStart: '2026-12-20', periodEnd: '2026-12-20', source: 1, ...fields }, change());

      expect(await row((await create({ goalIds: [a, b] })).id)).toMatchObject({ goal_id: a, goal_ids: [a, b] });
      expect(await row((await create({ parentId: a, goalIds: [b] })).id)).toMatchObject({ parent_id: null, goal_ids: [a, b] });
      expect(await row((await create({ parentId: b, goalIds: [a, b] })).id)).toMatchObject({ parent_id: b, goal_ids: [a] });
    });
  });

  describe('撤销', () => {
    it('加、换、去掉原目标都撤得回', async () => {
      const [a, b, c] = [await goal('甲'), await goal('乙'), await goal('丙')];
      const task = await daily({ parent_id: a });
      const states = [await row(task)];
      await add(task, b);
      states.push(await row(task));
      await update(task, { addGoalIds: [c], removeGoalIds: [b] });
      states.push(await row(task));
      await remove(task, a);

      for (const state of states.reverse()) {
        await tasks.undoLastChange(user);
        expect(await row(task)).toEqual(state);
      }
    });

    it('发版前记下的快照只有 goal_id：撤得回', async () => {
      const [a, b] = [await goal('甲'), await goal('乙')];
      const task = await daily();
      await set(task, 'goal_id', a);
      await add(task, b);
      await ds!.query(`UPDATE task_undo_operations SET before_state = before_state - ARRAY['goal_ids', 'dropped_goal_ids']`);

      expect((await tasks.undoLastChange(user)).done).toBe(true);

      expect(await row(task)).toMatchObject({ goal_id: a, goal_ids: [], dropped_goal_ids: [] });
      expect(await counted(task)).toEqual([['甲', 'link']]);
    });
  });

  describe('删目标、取消、改成不拆', () => {
    // 从 A 拆出来的：一条还算在 B 里，一条只算在 A 里
    async function setup(goalOver: Record<string, unknown> = {}) {
      const a = await goal('甲', goalOver);
      const b = await goal('乙');
      const both = await daily({ parent_id: a, ...dayOf(1) });
      const only = await daily({ parent_id: a, ...dayOf(2) });
      await set(both, 'goal_ids', [b]);
      await set(both, 'goal_id', b);
      return { a, b, both, only };
    }

    it('删 A：还算在别处的留下只去掉 A，只算在 A 的照删；撤销后回到 A 下面且仍算在 B', async () => {
      const s = await setup();
      const before = await all();

      expect(await del(s.a)).toBe(1);

      expect(await row(s.a)).toBeUndefined();
      expect(await row(s.only)).toBeUndefined();
      expect(await row(s.both)).toMatchObject({ parent_id: null, goal_ids: [s.b], dropped_goal_ids: [s.a] });
      expect((await tasks.undoLastChange(user)).done).toBe(true);
      expect(await all()).toEqual(before);
    });

    it('删归过去的目标：任务上的关系跟着没有，撤销后回来', async () => {
      const s = await setup();

      expect(await del(s.b)).toBe(0);
      expect(await counted(s.both)).toEqual([['甲', 'split']]);

      await tasks.undoLastChange(user);
      expect(await counted(s.both)).toEqual([['甲', 'split'], ['乙', 'link']]);
    });

    it('别处只剩取消了的目标、删掉了的目标、别人的目标：照删', async () => {
      const s = await setup();
      const cancelled = await goal('取消的', { status: 3 });
      const theirs = await goal('别人的', {}, await seedUser(ds!));
      await set(s.both, 'goal_ids', [cancelled, theirs, '999999']);
      await set(s.both, 'goal_id', null);

      expect(await del(s.a)).toBe(0);

      expect(await row(s.both)).toBeUndefined();
    });

    it('删带下级目标的：下级目标和它名下的任务留下', async () => {
      const a = await goal('月');
      const week = await goal('周', { level: 3, parent_id: a });
      const b = await goal('乙');
      const kept = await daily({ parent_id: week });
      const gone = await daily({ parent_id: a });
      await set(kept, 'goal_ids', [b]);
      await set(gone, 'goal_ids', [week]);

      expect(await del(a)).toBe(1);

      // 周目标留下了：它名下的不动，从月目标拆出来又算在它里面的也留下
      expect(await row(week)).toMatchObject({ parent_id: null });
      expect(await row(kept)).toMatchObject({ parent_id: week });
      expect(await row(gone)).toMatchObject({ parent_id: null, dropped_goal_ids: [a] });
    });

    it('删照计划排的目标：还没到钟点的练习照删，不管还算在哪', async () => {
      const s = await setup();
      await set(s.a, 'plan_schedule', SCHEDULE);
      await set(s.both, 'plan_practice', 's1p1');

      expect(await del(s.a)).toBe(0);

      expect(await row(s.both)).toBeUndefined();
    });

    it('删照计划排的目标：过了钟点没做的练习和改动前一样删掉，算没算在别处都一样；不是练习的照留', async () => {
      const s = await setup();
      await set(s.a, 'plan_schedule', SCHEDULE);
      for (const id of [s.both, s.only]) {
        await set(id, 'plan_practice', 's1p1');
        await set(id, 'period_start', addDays(today(), -3));
      }
      const own = await daily({ parent_id: s.a, ...dayOf(-3) });
      await set(own, 'goal_ids', [s.b]);

      expect(await del(s.a)).toBe(1);

      expect(await row(s.both)).toBeUndefined();
      expect(await row(s.only)).toBeUndefined();
      expect(await row(own)).toMatchObject({ parent_id: null });
    });

    it('删 Y 时已达成的子目标 M 会留下：只算在 M 里的不算没地方去', async () => {
      const year = await goal('年', { level: 1 });
      const month = await goal('月', { parent_id: year, status: 2 });
      const task = await daily({ parent_id: year });
      await set(task, 'goal_ids', [month]);

      expect(await del(year)).toBe(1);

      expect(await row(month)).toMatchObject({ parent_id: null });
      expect(await row(task)).toMatchObject({ parent_id: null, goal_ids: [month], dropped_goal_ids: [year] });
    });

    // 练习下面挂着两个小任务（不是练习），一个还算在 B 里
    it.each([
      ['取消', (id: string) => update(id, { status: 3 })],
      ['记成没做到', (id: string) => update(id, { status: 4 })],
      ['删掉', async (id: string) => ({ tasksKept: await del(id) })],
    ])('%s计划目标：练习下面还算在别处的小任务留下并计数；撤销', async (_name, act) => {
      const a = await goal('练琴', { period_end: addDays(today(), 60) });
      const b = await goal('乙');
      await set(a, 'plan_schedule', SCHEDULE);
      const practice = await daily({ parent_id: a, ...dayOf(1) });
      await set(practice, 'plan_practice', 's1p1');
      const both = await daily({ parent_id: practice, ...dayOf(1) });
      const only = await daily({ parent_id: practice, ...dayOf(1) });
      await set(both, 'goal_ids', [b]);
      const before = await all();

      expect(await act(a)).toMatchObject({ tasksKept: 1 });

      expect(await row(practice)).toBeUndefined();
      expect(await row(only)).toBeUndefined();
      expect(await row(both)).toMatchObject({ parent_id: null, goal_ids: [b], dropped_goal_ids: [a] });
      await tasks.undoLastChange(user);
      expect(await all()).toEqual(before);
    });

    it('取消 A：没打勾又算在别处的只算在 B；其余不动；撤销', async () => {
      const s = await setup();
      const done = await daily({ parent_id: s.a, status: 2 });
      await set(done, 'goal_ids', [s.b]);
      const before = await all();

      const result = await update(s.a, { status: 3 });

      expect(result).toMatchObject({ tasksKept: 1 });
      expect(await row(s.both)).toMatchObject({ parent_id: null, goal_ids: [s.b], dropped_goal_ids: [s.a] });
      expect(await row(s.only)).toMatchObject({ parent_id: s.a });
      expect(await row(done)).toMatchObject({ parent_id: s.a });
      expect((await tasks.undoLastChange(user)).done).toBe(true);
      expect(await all()).toEqual(before);
    });

    it('计划提前结束：后面的练习照删，不管它还算在哪', async () => {
      const s = await setup({ period_end: addDays(today(), 60) });
      await set(s.a, 'plan_schedule', SCHEDULE);
      await set(s.both, 'plan_practice', 's1p1');

      const result = await update(s.a, { status: 3 });

      expect(result).toMatchObject({ practicesRemoved: 1 });
      expect(result).not.toHaveProperty('tasksKept');
      expect(await row(s.both)).toBeUndefined();
    });

    it('改成不拆：10 条里 2 条还算在别处，删 8 留 2；撤销', async () => {
      const a = await goal('甲');
      const b = await goal('乙');
      const future = [];
      for (let i = 0; i < 10; i++) future.push(await daily({ parent_id: a, ...dayOf(i) }));
      for (const id of future.slice(0, 2)) await set(id, 'goal_ids', [b]);
      const before = await all();

      const result = await update(a, { autoSplit: false });

      expect(result).toMatchObject({ splitRemoved: 8, tasksKept: 2 });
      for (const id of future.slice(0, 2)) expect(await row(id)).toMatchObject({ parent_id: null, goal_ids: [b], dropped_goal_ids: [a] });
      for (const id of future.slice(2)) expect(await row(id)).toBeUndefined();
      expect((await tasks.undoLastChange(user)).done).toBe(true);
      expect(await all()).toEqual(before);
    });

    it('改成不拆：要删的任务下面还算在别处的小任务也留下', async () => {
      const a = await goal('甲');
      const b = await goal('乙');
      const top = await daily({ parent_id: a, ...dayOf(1) });
      const child = await daily({ parent_id: top, ...dayOf(1) });
      await set(child, 'goal_ids', [b]);

      expect(await update(a, { autoSplit: false })).toMatchObject({ splitRemoved: 1, tasksKept: 1 });

      expect(await row(child)).toMatchObject({ parent_id: null });
    });
  });

  it('目标页：拆出来的、隔一层的、归过来的（含只有 goal_id 的）都列，一条算一次', async () => {
    const a = await goal('甲');
    const split = await daily({ parent_id: a, status: 2 });
    const under = await daily({ parent_id: split });
    const linked = await daily();
    const old = await daily();
    await set(linked, 'goal_ids', [await goal('乙'), a]);
    await set(old, 'goal_id', a);
    await set(split, 'goal_ids', [a]);

    const detail = await tasks.getTaskDetail(user, a, ZONE);

    expect(detail!.linked).toMatchObject({ total: 4, done: 1 });
    expect(detail!.linked!.tasks.map((t) => t.id).sort()).toEqual([split, under, linked, old].sort());
  });
});
