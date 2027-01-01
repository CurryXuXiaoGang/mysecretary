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
import { TaskPlanService } from './task-plan.service';
import { TaskUndoService } from './task-undo.service';
import { TasksService } from './tasks.service';
import { seedTask, seedUser, taskRow } from './testing/task-seeds';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([User, Task, TaskUndoBatch, TaskUndoOperation]);

const ZONE = 'Asia/Shanghai';
const today = () => dateToCN(new Date(), ZONE);
const dayOf = (offset: number) => ({ period_start: addDays(today(), offset), period_end: addDays(today(), offset) });
const monthGoal = { level: 2, period_start: '2026-12-01', period_end: '2026-12-31', start_time: null, end_time: null };

describe.skipIf(!ds)('目标可以不拆任务（服务层）', () => {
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
  const goal = async (autoSplit: boolean | null = false, over: Record<string, unknown> = {}) => {
    const row = await seedTask(ds!, user, { ...monthGoal, title: '减重 2 公斤', ...over });
    await set(row.id, 'auto_split', autoSplit);
    return String(row.id);
  };
  const daily = async (over: Record<string, unknown> = {}) => String((await seedTask(ds!, user, over)).id);
  const row = (id: string) => taskRow(ds!, id);
  const all = () => ds!.query('SELECT * FROM tasks ORDER BY id');
  const newDaily = (fields: Partial<Task>) =>
    tasks.createTask({ userId: user, level: 4, title: '周六爬山', periodStart: '2026-12-19', periodEnd: '2026-12-19', source: 1, status: 1, ...fields }, change());
  const update = (id: string, fields: Partial<Task>) => tasks.updateTask(id, user, fields, change(), ZONE);

  describe('改成不拆', () => {
    // 一个拆过的月目标：3 条打勾的、今天起 10 条没打勾的、1 条昨天没打勾的
    async function splitGoal() {
      const id = await goal(null);
      const done = [];
      for (let i = 0; i < 3; i++) done.push(await daily({ parent_id: id, status: 2, ...dayOf(i) }));
      const future = [];
      for (let i = 0; i < 10; i++) future.push(await daily({ parent_id: id, ...dayOf(i) }));
      const past = await daily({ parent_id: id, ...dayOf(-1) });
      const linked = await daily(dayOf(2));
      await set(linked, 'goal_id', id);
      return { id, done, future, past, linked };
    }

    it('删掉今天及以后没打勾的，保留打勾的、以前的和归过来的', async () => {
      const g = await splitGoal();

      const result = await update(g.id, { autoSplit: false });

      expect(result).toMatchObject({ autoSplit: false, splitRemoved: 10 });
      for (const id of g.future) expect(await row(id)).toBeUndefined();
      for (const id of [...g.done, g.past]) expect(await row(id)).toMatchObject({ parent_id: g.id });
      expect(await row(g.linked)).toMatchObject({ goal_id: g.id });
      expect((await row(g.id)).auto_split).toBe(false);
    });

    it('撤销：任务回来，目标回到拆', async () => {
      const g = await splitGoal();
      const before = await all();
      await update(g.id, { autoSplit: false });

      expect((await tasks.undoLastChange(user)).done).toBe(true);

      expect(await all()).toEqual(before);
    });

    it('没有可删的也带上 0', async () => {
      expect(await update(await goal(true), { autoSplit: false })).toMatchObject({ splitRemoved: 0 });
    });

    it('改回拆：记下 true，不带条数', async () => {
      const id = await goal(false);

      const result = await update(id, { autoSplit: true });

      expect((await row(id)).auto_split).toBe(true);
      expect(result).not.toHaveProperty('splitRemoved');
    });

    it('照计划排的：报错，什么都不改', async () => {
      const id = await goal(true);
      await set(id, 'plan_schedule', { days: [1], byUser: false, time: '19:30', through: today(), weeks: 12, preview: '1' });
      await daily({ parent_id: id, ...dayOf(1) });
      const before = await all();

      await expect(update(id, { autoSplit: false })).rejects.toMatchObject({ key: 'task.planAlwaysSplit' });

      expect(await all()).toEqual(before);
    });

    it('日级任务没有拆不拆', async () => {
      const id = await daily();

      await expect(update(id, { autoSplit: false })).rejects.toMatchObject({ key: 'task.onlyGoalSplit' });
      expect((await row(id)).auto_split).toBeNull();
    });
  });

  describe('归属', () => {
    it('建日级任务时上级是不拆的目标：改记成归属', async () => {
      const id = await goal(false);

      const task = await newDaily({ parentId: id });

      expect(await row(task.id)).toMatchObject({ parent_id: null, goal_id: id });
    });

    it('上级是拆的、或以前就有的目标：还是上级', async () => {
      for (const autoSplit of [true, null]) {
        const id = await goal(autoSplit);
        expect(await row((await newDaily({ parentId: id })).id)).toMatchObject({ parent_id: id, goal_id: null });
      }
    });

    it('上级是取消了的不拆目标：和直接给归属一样报错，什么都不建', async () => {
      const id = await goal(false, { status: 3 });
      const before = await all();

      await expect(newDaily({ parentId: id })).rejects.toMatchObject({ key: 'task.badGoal' });

      expect(await all()).toEqual(before);
    });

    it('直接给归属；日级带的拆不拆不记', async () => {
      const id = await goal(true);

      const task = await newDaily({ goalId: id, autoSplit: false });

      expect(await row(task.id)).toMatchObject({ parent_id: null, goal_id: id, auto_split: null });
    });

    it('目标上记下拆不拆', async () => {
      const task = await tasks.createTask({ userId: user, level: 2, title: '读书', periodStart: '2026-12-01', periodEnd: '2026-12-31', source: 1, autoSplit: false });

      expect((await row(task.id)).auto_split).toBe(false);
    });

    it('别人的目标、不是目标、取消了的、编号乱写：报错，什么都不建不改', async () => {
      const other = await seedUser(ds!, 'b@example.com');
      const theirs = String((await seedTask(ds!, other, monthGoal)).id);
      const notGoal = await daily();
      const cancelled = await goal(false, { status: 3 });
      const mine = await daily();
      const before = await all();

      for (const goalId of [theirs, notGoal, cancelled, '999999', 'abc']) {
        await expect(newDaily({ goalId })).rejects.toMatchObject({ key: 'task.badGoal' });
        await expect(update(mine, { goalId })).rejects.toMatchObject({ key: 'task.badGoal' });
      }

      expect(await all()).toEqual(before);
    });

    it('归属和上级一起给、目标带归属：报错', async () => {
      const id = await goal(true);

      await expect(newDaily({ goalId: id, parentId: id })).rejects.toMatchObject({ key: 'task.badGoal' });
      await expect(
        tasks.createTask({ userId: user, level: 3, title: '周目标', periodStart: '2026-12-14', periodEnd: '2026-12-20', source: 1, goalId: id }),
      ).rejects.toMatchObject({ key: 'task.badGoal' });
    });

    it('归上、改期归属不变、清掉；拆不拆、日期时间不变', async () => {
      const id = await goal(false);
      const task = await daily();
      const before = await row(task);

      await update(task, { goalId: id });
      expect(await row(task)).toMatchObject({ goal_id: id, period_start: before.period_start, start_time: before.start_time });
      expect((await row(id)).auto_split).toBe(false);

      await update(task, { periodStart: '2027-01-05', periodEnd: '2027-01-05' });
      expect((await row(task)).goal_id).toBe(id);

      await update(task, { goalId: null });
      expect((await row(task)).goal_id).toBeNull();
    });

    it('goalId 传空而任务本来没有归属：当没传，别的照改（拆出来的任务、目标也一样）', async () => {
      const from = await goal(true);
      for (const id of [await daily({ parent_id: from }), await daily(), from]) {
        await update(id, { title: '新标题', goalId: null });
        expect(await row(id)).toMatchObject({ title: '新标题', goal_id: null });
      }
    });

    it('上级是别人的任务或不存在：报错，什么都不建（日级和目标都查）', async () => {
      const other = await seedUser(ds!);
      const theirs = String((await seedTask(ds!, other, { ...monthGoal, title: '别人的' })).id);
      const before = await all();

      for (const parentId of [theirs, '999999', 'abc']) {
        await expect(newDaily({ parentId })).rejects.toMatchObject({ key: 'task.badParent' });
        await expect(
          tasks.createTask({ userId: user, level: 3, title: '周目标', periodStart: '2026-12-14', periodEnd: '2026-12-20', source: 1, parentId }, change()),
        ).rejects.toMatchObject({ key: 'task.badParent' });
      }

      expect(await all()).toEqual(before);
    });

    it('归属能撤销', async () => {
      const task = await daily();
      await update(task, { goalId: await goal(false) });

      await tasks.undoLastChange(user);

      expect((await row(task)).goal_id).toBeNull();
    });

    it('拆出来的任务不能改归别处，也不能清；错误带上是从哪个目标拆的', async () => {
      const from = await goal(true);
      const task = await daily({ parent_id: from });
      const before = await all();
      const other = await goal(false);

      for (const goalId of [other, null]) {
        await expect(update(task, { goalId })).rejects.toMatchObject({ key: 'task.goalSplitFrom' });
      }
      expect((await all()).slice(0, 2)).toEqual(before);
    });

    it('目标不能归到目标', async () => {
      await expect(update(await goal(true), { goalId: await goal(false) })).rejects.toMatchObject({ key: 'task.goalNotLinkable' });
    });

    it('删目标：任务留着；撤销后归属回来', async () => {
      const id = await goal(false);
      const task = await daily();
      await set(task, 'goal_id', id);

      await tasks.deleteTask(id, user, change());

      expect(await row(id)).toBeUndefined();
      expect(await row(task)).toBeDefined();
      await tasks.undoLastChange(user);
      // 编号不复用，原样写回就又连上了
      expect((await row((await row(task)).goal_id)).title).toBe('减重 2 公斤');
    });

    it('取消目标：归属保留', async () => {
      const id = await goal(false);
      const task = await daily();
      await set(task, 'goal_id', id);

      await update(id, { status: 3 });

      expect((await row(task)).goal_id).toBe(id);
      // 已经归着的取消目标，原样再给一次不算错
      await update(task, { goalId: id });
    });

    it('加这两列之前记下的快照照样能撤，两列为空', async () => {
      const task = await daily({ title: '旧标题' });
      await update(task, { title: '新标题' });
      await ds!.query(`UPDATE task_undo_operations SET before_state = before_state - ARRAY['auto_split', 'goal_id']`);

      expect((await tasks.undoLastChange(user)).done).toBe(true);
      expect(await row(task)).toMatchObject({ title: '旧标题', auto_split: null, goal_id: null });
    });
  });

  describe('同时打勾', () => {
    // 另一个连接打了勾、还没提交时开始跑 work；等它卡在那一行上再提交。打勾不走每个用户那把锁
    async function whileTicking<T>(id: string, work: () => Promise<T>): Promise<T> {
      const other = ds!.createQueryRunner();
      await other.connect();
      await other.startTransaction();
      try {
        await other.query('UPDATE tasks SET status = 2 WHERE id = $1', [id]);
        const running = work();
        await vi.waitFor(async () => {
          expect(await ds!.query(`SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`)).toHaveLength(1);
        }, 10_000);
        await other.commitTransaction();
        return await running;
      } finally {
        if (other.isTransactionActive) await other.rollbackTransaction();
        await other.release();
      }
    }

    it('改成不拆时刚打的勾：那条留下，不算进删掉的条数', async () => {
      const id = await goal(true);
      const ticked = await daily({ parent_id: id, ...dayOf(1) });
      const open = await daily({ parent_id: id, ...dayOf(2) });

      const result = await whileTicking(ticked, () => update(id, { autoSplit: false }));

      expect(result).toMatchObject({ splitRemoved: 1 });
      expect(await row(ticked)).toMatchObject({ status: 2, parent_id: id });
      expect(await row(open)).toBeUndefined();
    });

    it('删目标时刚打的勾：那条留下；撤销后挂回去，勾还在', async () => {
      const id = await goal(true);
      const ticked = await daily({ parent_id: id });

      await whileTicking(ticked, () => tasks.deleteTask(id, user, change()));

      expect(await row(ticked)).toMatchObject({ status: 2, parent_id: null });
      await tasks.undoLastChange(user);
      expect(await row(ticked)).toMatchObject({ status: 2, parent_id: id });
    });

    it('删日级任务时刚打的勾：撤销后勾还在', async () => {
      const id = await daily();

      await whileTicking(id, () => tasks.deleteTask(id, user, change()));

      expect(await row(id)).toBeUndefined();
      await tasks.undoLastChange(user);
      expect(await row(id)).toMatchObject({ status: 2 });
    });

    it('改标题时刚打的勾：撤销改名后勾还在', async () => {
      const id = await daily({ title: '旧标题' });

      await whileTicking(id, () => update(id, { title: '新标题' }));

      await tasks.undoLastChange(user);
      expect(await row(id)).toMatchObject({ title: '旧标题', status: 2 });
    });

    it('撤销新建目标时刚给它下面打的勾：那条留下', async () => {
      const created = await tasks.createTask({ userId: user, level: 2, title: '读书', periodStart: '2026-12-01', periodEnd: '2026-12-31', source: 1 }, change());
      const ticked = await daily({ parent_id: created.id });

      await whileTicking(ticked, () => tasks.undoLastChange(user));

      expect(await row(created.id)).toBeUndefined();
      expect(await row(ticked)).toMatchObject({ status: 2, parent_id: null });
    });
  });

  describe('级联删除保留已完成后代', () => {
    it('未完成子任务随父任务一起删除', async () => {
      const id = await goal(true);
      const children = [await daily({ parent_id: id }), await daily({ parent_id: id })];

      await tasks.deleteTask(id, user, change());

      expect(await all()).toEqual([]);
      await tasks.undoLastChange(user);
      expect((await all()).map((t: { id: string }) => t.id)).toEqual([id, ...children]);
    });

    it('已完成子任务保留并解挂', async () => {
      const id = await goal(true);
      const child = await daily({ parent_id: id, status: 2 });

      await tasks.deleteTask(id, user, change());

      expect(await row(id)).toBeUndefined();
      expect(await row(child)).toMatchObject({ parent_id: null });
    });

    it('已完成目标名下没打勾的任务也删掉；撤销后三条回到原位', async () => {
      const year = await goal(true, { level: 1, period_start: '2026-01-01' });
      const month = await goal(true, { parent_id: year, status: 2 });
      const open = await daily({ parent_id: month });
      const done = await daily({ parent_id: month, status: 2 });
      const before = await all();

      await tasks.deleteTask(year, user, change());

      expect(await row(year)).toBeUndefined();
      expect(await row(open)).toBeUndefined();
      expect(await row(month)).toMatchObject({ parent_id: null });
      expect(await row(done)).toMatchObject({ parent_id: null });
      await tasks.undoLastChange(user);
      expect(await all()).toEqual(before);
    });
  });

  describe('季排在年和月之间', () => {
    // 故意按 周、月、季、年 的顺序建，编号和大小对不上
    async function fourGoals() {
      const span = { period_start: '2026-12-01', period_end: '2026-12-31' };
      const week = await goal(null, { ...span, level: 3, title: '周' });
      const month = await goal(null, { ...span, level: 2, title: '月', parent_id: null });
      const quarter = await goal(null, { ...span, level: 5, title: '季' });
      const year = await goal(null, { ...span, level: 1, title: '年' });
      await set(month, 'parent_id', quarter);
      await set(quarter, 'parent_id', year);
      await set(week, 'parent_id', month);
      return { week, month, quarter, year };
    }
    const titles = (list: Array<{ title: string }>) => list.map((g) => g.title);

    it('复盘的目标、层级查询、按月查', async () => {
      await fourGoals();
      await daily({ title: '日' });

      expect(titles((await tasks.getReviewGoals(user, '2026', '2026-12-20')).goals)).toEqual(['年', '季', '月', '周']);
      expect(titles(await tasks.getHierarchy(user, 2026))).toEqual(['年', '季', '月', '周']);
      expect(titles(await tasks.getMonthTasks(user, '2026-12-01', '2026-12-31'))).toEqual(['年', '季', '月', '周', '日']);
    });

    it('祖先链不带别人的任务', async () => {
      const other = await seedUser(ds!);
      const theirs = String((await seedTask(ds!, other, { ...monthGoal, title: '别人的' })).id);
      const mine = await daily({ title: '我的', parent_id: theirs });

      expect(titles(await tasks.getAncestorChain(user, mine))).toEqual(['我的']);
      expect(await tasks.getAncestorChain(user, theirs)).toEqual([]);
    });

    it('祖先链', async () => {
      const g = await fourGoals();

      expect(titles(await tasks.getAncestorChain(user, g.week))).toEqual(['年', '季', '月', '周']);
    });
  });

  it('照计划排建的目标记成拆', async () => {
    const plans = new TaskPlanService(ds!, new TaskUndoService(ds!), testAnalytics());
    const range = { from: today(), to: today(), today: today(), clock: 0 };

    const written = await plans.schedule(
      user,
      'plan',
      range,
      () => ({
        goal: { title: '练习', periodStart: today(), periodEnd: today(), planStartStage: 1, planStartedOn: today(), planSchedule: { days: [1], byUser: false, time: '19:30', through: today(), weeks: 1, preview: '1' } },
        rows: [],
      }),
      change(),
    );

    expect((await row(written!.goal.id)).auto_split).toBe(true);
  });
});
