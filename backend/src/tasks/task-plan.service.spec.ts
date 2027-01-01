import { describe, it, expect, afterAll, afterEach, beforeEach, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { RecordedAnalytics } from '../analytics/testing/analytics-stub';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { User } from '../users/entities/user.entity';
import { Task } from './entities/task.entity';
import type { TaskPlanSchedule } from './entities/task.entity';
import { TaskUndoBatch } from './entities/task-undo-batch.entity';
import { TaskUndoOperation } from './entities/task-undo-operation.entity';
import { TaskPlanService } from './task-plan.service';
import type { DateRange, PlanDay, PlanWrite, PracticeRow } from './task-plan.service';
import { TaskUndoService } from './task-undo.service';
import { TasksService } from './tasks.service';
import { seedUser } from './testing/task-seeds';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([User, Task, TaskUndoBatch, TaskUndoOperation]);

const PLAN = 'u-pushups';
// 2027-01-08 是星期五，现在上午 10 点
const TODAY = '2027-01-08';
const RANGE: DateRange = { from: TODAY, to: '2027-02-06', today: TODAY, clock: 600 };
// 第二天夜里：上次排到 2027-02-06，接着排两天
const NIGHT: DateRange = { from: '2027-02-07', to: '2027-02-08', today: '2027-01-09', clock: 120 };
const AGREED: TaskPlanSchedule = { days: [1, 3, 5], byUser: false, time: '19:30', through: '2027-02-06', weeks: 12, preview: '101' };

const practice = (date: string, startTime = '19:30', endTime = '19:50'): PracticeRow => ({
  date, startTime, endTime, title: '跪姿俯卧撑', minutes: 20, description: '胸口贴近地面再撑起来\n来源：《俯卧撑》· 打基础', practice: 's1p1',
});
const tooLong: PracticeRow = { ...practice('2027-02-08'), title: '练'.repeat(256) };
const write = (rows: PracticeRow[], agreed: Partial<TaskPlanSchedule> = {}): PlanWrite => ({
  goal: {
    title: '俯卧撑', periodStart: TODAY, periodEnd: '2027-04-01', planStartStage: 1, planStartedOn: TODAY, planSchedule: { ...AGREED, ...agreed },
  },
  rows,
});
// 只记下读到了什么，不写
const peek = (seen: PlanDay[]) => (day: PlanDay): null => { seen.push(day); return null; };

describe.skipIf(!ds)('照计划排练习（建、换、夜里接着排）', () => {
  let plans: TaskPlanService;
  let undo: TaskUndoService;
  let tasks: TasksService;
  let analytics: RecordedAnalytics;
  let user: string;
  let turns = 0;

  beforeEach(async () => {
    await ds!.query('TRUNCATE task_undo_operations, task_undo_batches, tasks, users RESTART IDENTITY CASCADE');
    undo = new TaskUndoService(ds!);
    analytics = new RecordedAnalytics();
    plans = new TaskPlanService(ds!, undo, analytics.asService());
    tasks = new TasksService(ds!.getRepository(Task), ds!, undo, analytics.asService());
    user = await seedUser(ds!);
  });
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  // 每次算聊天里单独的一轮
  const turn = () => ({ userId: user, batchKey: `turn-${++turns}` });
  const schedule = (decide: (day: PlanDay) => PlanWrite | null) => plans.schedule(user, PLAN, RANGE, decide, turn());
  const all = () => ds!.getRepository(Task).find({ order: { id: 'ASC' } });

  const seed = (fields: Partial<Task>): Promise<Task> =>
    ds!.getRepository(Task).save({ userId: user, level: 4, title: '别的事', periodStart: TODAY, periodEnd: TODAY, source: 1, status: 1, ...fields });
  const seedOn = (date: string, startTime: string | null, endTime: string | null, over: Partial<Task> = {}) =>
    seed({ periodStart: date, periodEnd: date, startTime, endTime, ...over });
  const seedGoal = (over: Partial<Task> = {}) =>
    seed({
      level: 2, title: '俯卧撑', periodStart: '2026-12-30', periodEnd: '2027-03-23',
      planId: PLAN, planStartStage: 1, planStartedOn: '2026-12-30', planSchedule: AGREED, ...over,
    });
  const seedPractice = (goal: Task, date: string, over: Partial<Task> = {}) =>
    seedOn(date, '19:30', '19:50', { userId: goal.userId, parentId: goal.id, title: '跪姿俯卧撑', planPractice: 's1p1', ...over });

  // 等到有 n 个连接真的卡在锁上
  const stuck = (n: number) =>
    vi.waitFor(async () => {
      expect(await ds!.query(`SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`)).toHaveLength(n);
    }, 10_000);
  // 先用一句 SQL 占住，再一个一个开始，每个都等到真的卡住，最后一起放开。不这样头一个早写完了，碰不上
  const whileHeld = async (sql: string, params: unknown[], ...runs: Array<() => Promise<unknown>>): Promise<unknown[]> => {
    const running: Array<Promise<unknown>> = [];
    await ds!.transaction(async (gate) => {
      await gate.query(sql, params);
      for (const run of runs) {
        running.push(run());
        await stuck(running.length);
      }
    });
    return Promise.all(running);
  };
  // 谁都写不进去，读和锁行照常
  const NO_WRITES = 'LOCK TABLE tasks IN SHARE MODE';

  it('没有目标：建一个月级目标和全部练习，来源是 1，练习挂在目标下面', async () => {
    const result = await schedule(() => write([practice(TODAY), practice('2027-01-11', '20:30', '20:50')]));

    const [goal, first, second] = await all();
    expect(goal).toMatchObject({
      userId: user, parentId: null, level: 2, source: 1, status: 1, title: '俯卧撑', periodStart: TODAY, periodEnd: '2027-04-01',
      planId: PLAN, planStartStage: 1, planStartedOn: TODAY, planSchedule: AGREED, planPractice: null,
    });
    expect(first).toMatchObject({
      userId: user, parentId: goal.id, level: 4, source: 1, status: 1, title: '跪姿俯卧撑', description: '胸口贴近地面再撑起来\n来源：《俯卧撑》· 打基础',
      periodStart: TODAY, periodEnd: TODAY, startTime: '19:30:00', endTime: '19:50:00', estimatedDurationMin: 20,
      planPractice: 's1p1', planId: null, planSchedule: null,
    });
    expect(second).toMatchObject({ parentId: goal.id, periodStart: '2027-01-11', startTime: '20:30:00', endTime: '20:50:00' });
    expect(result).toMatchObject({ goal: { id: goal.id }, tasks: [{ id: first.id }, { id: second.id }], replaced: 0 });
  });

  it('已经有目标：没做的换成新的；做完的、取消的、今天已经过了钟点的都留着，编号不变', async () => {
    const goal = await seedGoal();
    await seedPractice(goal, '2027-01-04');
    await seedPractice(goal, '2027-01-06', { status: 2 });
    await seedPractice(goal, TODAY, { startTime: '10:00', endTime: '10:20' });
    await seedPractice(goal, '2027-01-11', { status: 3 });
    const kept = (await all()).slice(1);
    await seedPractice(goal, TODAY, { startTime: '10:01', endTime: '10:21' });
    await seedPractice(goal, '2027-01-13');
    // 用户自己挪到后面去的，不在要排的日子里，也一起换掉
    await seedPractice(goal, '2027-02-20');

    const result = await schedule(() => write([practice('2027-01-13', '07:00', '07:20')], { time: '07:00', preview: '102' }));

    const [changed, ...rest] = await all();
    expect(changed).toMatchObject({ id: goal.id, planId: PLAN, periodEnd: '2027-04-01', planStartedOn: TODAY, planSchedule: { ...AGREED, time: '07:00', preview: '102' } });
    expect(rest).toEqual([...kept, expect.objectContaining({ parentId: goal.id, periodStart: '2027-01-13', startTime: '07:00:00' })]);
    expect(result).toMatchObject({ goal: { id: goal.id, planSchedule: { time: '07:00' } }, tasks: [{ id: rest[4].id }], replaced: 3 });
  });

  it('正要换掉的不算占用，留着的日子在 taken 里', async () => {
    const goal = await seedGoal();
    await seedPractice(goal, TODAY, { startTime: '10:00', endTime: '10:20' });
    await seedPractice(goal, '2027-01-11', { status: 2 });
    await seedPractice(goal, '2027-01-13', { status: 3 });
    await seedPractice(goal, '2027-01-15');
    // 挂在目标下面、不是练习的：不换，那天也照样要练
    await seedOn('2027-01-18', '12:00', '12:30', { parentId: goal.id });

    const seen: PlanDay[] = [];
    await schedule(peek(seen));

    expect(seen).toEqual([{
      goal: expect.objectContaining({ id: goal.id }),
      taken: new Set([TODAY, '2027-01-11', '2027-01-13']),
      busy: new Map([[TODAY, [{ start: 600, end: 620 }]], ['2027-01-11', [{ start: 1170, end: 1190 }]], ['2027-01-18', [{ start: 720, end: 750 }]]]),
    }]);
  });

  it('占用不分来源，别的计划的练习也算；取消的、没有钟点的、不在这几天的不算', async () => {
    const other = await seedGoal({ planId: 'u-running' });
    await seedPractice(other, '2027-01-11');
    await seedOn('2027-01-12', '08:00', '09:00', { source: 3, status: 2 });
    await seedOn('2027-02-06', '08:00', '09:00');
    await seedOn('2027-01-13', '08:00', '09:00', { status: 3 });
    await seedOn('2027-01-14', null, null);
    await seedOn('2027-01-15', '23:30', '00:30');
    await seedOn('2027-01-07', '08:00', '09:00');
    await seedOn('2027-02-07', '08:00', '09:00');

    const { busy, taken } = await plans.look(user, PLAN, RANGE);

    expect(busy).toEqual(new Map([
      ['2027-01-11', [{ start: 1170, end: 1190 }]], ['2027-01-12', [{ start: 480, end: 540 }]], ['2027-02-06', [{ start: 480, end: 540 }]],
    ]));
    expect(taken).toEqual(new Set());
  });

  it('给看的时候读到的和排的时候一样', async () => {
    const goal = await seedGoal();
    await seedPractice(goal, '2027-01-11', { status: 2 });
    await seedPractice(goal, '2027-01-13');
    await seedOn('2027-01-13', '19:00', '20:30');

    const seen = [await plans.look(user, PLAN, RANGE)];
    await schedule(peek(seen));

    expect(seen[0].taken).toEqual(new Set(['2027-01-11']));
    expect(seen[0]).toEqual(seen[1]);
  });

  it('decide 返回 null：什么都没写', async () => {
    const goal = await seedGoal();
    await seedPractice(goal, '2027-01-11');
    const before = await all();

    expect(await schedule(() => null)).toBeNull();
    expect(await plans.extend(user, goal.id, NIGHT, () => null)).toBe(0);

    expect(await all()).toEqual(before);
    expect(await undo.undoLastChange(user)).toEqual({ error: '没有可以撤销的修改' });
    expect(analytics.list()).toEqual([]);
  });

  it('写到一半出错：目标和练习一条都没有', async () => {
    await expect(schedule(() => write([practice(TODAY), tooLong]))).rejects.toThrow('too long');

    expect(await all()).toEqual([]);
    expect(await undo.undoLastChange(user)).toEqual({ error: '没有可以撤销的修改' });
    expect(analytics.list()).toEqual([]);
  });

  it('两个请求同时到：只有一个目标', async () => {
    const once = () => schedule((day) => (day.goal ? null : write([practice(TODAY)])));

    const results = await whileHeld(NO_WRITES, [], once, once);

    expect(results.filter((r) => r === null)).toHaveLength(1);
    expect((await all()).map((t) => t.level)).toEqual([2, 4]);
  });

  it('正在换的时候用户打了勾：算做完的，留着', async () => {
    const { id } = await seedPractice(await seedGoal(), '2027-01-11');
    const seen: PlanDay[] = [];

    await whileHeld('UPDATE tasks SET status = 2 WHERE id = $1', [id], () =>
      schedule((day) => { seen.push(day); return write([practice('2027-01-13')]); }));

    expect(seen[0].taken).toEqual(new Set(['2027-01-11']));
    expect((await all()).slice(1)).toMatchObject([{ id, status: 2 }, { periodStart: '2027-01-13', status: 1 }]);
  });

  it('撤销第一次排的：目标和练习都没了', async () => {
    await schedule(() => write([practice(TODAY), practice('2027-01-11')]));

    expect(await undo.undoLastChange(user)).toMatchObject({ done: true, reverted: { created: 3, updated: 0, deleted: 0 } });

    expect(await all()).toEqual([]);
  });

  it('撤销改时间：换掉的练习按原来的编号、时间回来，新的没了，目标上说好的日子也回去', async () => {
    await schedule(() => write([practice(TODAY), practice('2027-01-11')]));
    const before = await all();
    await schedule(() => write([practice('2027-01-11', '07:00', '07:20')], { time: '07:00', byUser: true, preview: '102' }));

    expect(await undo.undoLastChange(user)).toMatchObject({ done: true, reverted: { created: 1, updated: 1, deleted: 2 } });

    expect(await all()).toEqual(before);
  });

  describe('同时来的改动一个一个来', () => {
    const everyTime = (time: string, end: string) => () => schedule(() => write([practice('2027-01-11', time, end), practice('2027-01-13', time, end)], { time }));
    const toEight = everyTime('08:00', '08:20');
    let evening: Task[];
    let seven: Task[];

    // 原来是 19:30，改成过 7 点
    beforeEach(async () => {
      await everyTime('19:30', '19:50')();
      evening = await all();
      await everyTime('07:00', '07:20')();
      seven = await all();
    });
    // 目标上记着几点，日历里哪天几点
    const clocks = async () => {
      const [goal, ...practices] = await all();
      return [goal.planSchedule!.time, ...practices.map((t) => `${t.periodStart} ${t.startTime!.slice(0, 5)}`)];
    };

    it('重排写到一半时来撤销：等它写完，撤掉的是刚重排的这一次', async () => {
      await whileHeld(NO_WRITES, [], toEight, () => undo.undoLastChange(user));

      expect(await all()).toEqual(seven);
      await undo.undoLastChange(user);
      expect(await all()).toEqual(evening);
    });

    it('撤销做到一半时来重排：等它撤完再排，撤掉重排的回到 19:30', async () => {
      // 撤销从最后建的往前删，占住前一条，它正好删到一半
      await whileHeld('SELECT 1 FROM tasks WHERE id = $1 FOR UPDATE', [seven[1].id], () => undo.undoLastChange(user), toEight);

      expect(await clocks()).toEqual(['08:00', '2027-01-11 08:00', '2027-01-13 08:00']);
      await undo.undoLastChange(user);
      expect(await all()).toEqual(evening);
    });

    it('重排写到一半时改目标的最后一天：等它写完再改，撤销只撤掉最后一天，钟点和日历还对得上', async () => {
      await whileHeld(NO_WRITES, [], toEight, () => tasks.updateTask(seven[0].id, user, { periodEnd: '2027-02-28' }, turn()));
      expect((await all())[0].periodEnd).toBe('2027-02-28');

      await undo.undoLastChange(user);

      expect((await all())[0].periodEnd).toBe('2027-04-01');
      expect(await clocks()).toEqual(['08:00', '2027-01-11 08:00', '2027-01-13 08:00']);
    });

    it('页面上删一次练习写到一半时来撤销：等它删完，撤回来的就是这次删除', async () => {
      await whileHeld(NO_WRITES, [], () => tasks.deleteDailyTask(seven[1].id, user), () => undo.undoLastChange(user));

      expect(await clocks()).toEqual(['07:00', '2027-01-11 07:00', '2027-01-13 07:00']);
      await undo.undoLastChange(user);
      expect(await clocks()).toEqual(['19:30', '2027-01-11 19:30', '2027-01-13 19:30']);
    });

    it('重排写到一半时说不练了：等它写完再删，目标和没做的都没了，做完的留着', async () => {
      const done = seven[1].id;
      await tasks.setDailyTaskCompletion(done, user, true);

      const [, deleted] = await whileHeld(NO_WRITES, [], toEight, () => tasks.deleteTask(seven[0].id, user, turn()));

      expect(deleted).toBe(true);
      expect(await all()).toMatchObject([{ id: done, status: 2, parentId: null }]);
    });
  });

  it('要换掉的练习下面没做完的小任务会跟着删掉，不算占用；做完的留下，照样算', async () => {
    const old = await seedPractice(await seedGoal(), '2027-01-11');
    const first = await seedOn('2027-01-11', '19:30', '19:40', { parentId: old.id });
    await seedOn('2027-01-11', '19:30', '19:35', { parentId: first.id });
    await seedOn('2027-01-11', '19:40', '19:50', { parentId: old.id, status: 2 });
    // 改过一次，库里的先后就和编号不一样了
    await tasks.updateTask(first.id, user, { title: '第一组' });

    const { busy } = await plans.look(user, PLAN, RANGE);
    expect(busy).toEqual(new Map([['2027-01-11', [{ start: 1180, end: 1190 }]]]));

    // 真的换掉以后还在的，也正好是这些
    await schedule(() => write([]));
    expect((await plans.look(user, PLAN, RANGE)).busy).toEqual(busy);
  });

  it('做完的小任务下面没做完的也会跟着删掉，同样不算占用', async () => {
    const old = await seedPractice(await seedGoal(), '2027-01-11');
    const done = await seedOn('2027-01-11', '19:40', '19:50', { parentId: old.id, status: 2 });
    await seedOn('2027-01-11', '19:30', '19:35', { parentId: done.id });

    const { busy } = await plans.look(user, PLAN, RANGE);
    expect(busy).toEqual(new Map([['2027-01-11', [{ start: 1180, end: 1190 }]]]));

    await schedule(() => write([]));
    expect((await plans.look(user, PLAN, RANGE)).busy).toEqual(busy);
  });

  it('换掉的练习下面拆过小任务：没做的一起换掉，做完的留着，撤销后都挂回去', async () => {
    const old = await seedPractice(await seedGoal(), '2027-01-11');
    await seed({ parentId: old.id, title: '第一组' });
    await seed({ parentId: old.id, title: '第二组', status: 2 });
    const before = await all();

    await schedule(() => write([practice('2027-01-13')]));
    expect((await all()).map((t) => t.title)).toEqual(['俯卧撑', '第二组', '跪姿俯卧撑']);
    await undo.undoLastChange(user);

    expect(await all()).toEqual(before);
  });

  it('只动自己的：别人的目标、别人的任务不受影响，也不算占用', async () => {
    const other = await seedUser(ds!);
    const theirs = await seedGoal({ userId: other });
    await seedPractice(theirs, '2027-01-11');
    await seedOn('2027-01-13', '08:00', '09:00', { userId: other });
    const before = await all();

    const seen: PlanDay[] = [];
    await schedule((day) => { seen.push(day); return write([practice('2027-01-11')]); });
    expect(await plans.extend(user, theirs.id, NIGHT, () => write([practice('2027-02-08')]))).toBe(0);

    expect(seen).toEqual([{ goal: null, busy: new Map(), taken: new Set() }]);
    expect((await all()).filter((t) => t.userId === other)).toEqual(before);
  });

  it('夜里接着排：从这个目标去掉的任务那天仍算已有；聊天里重排不算', async () => {
    const goal = await seedGoal();
    await seedOn('2027-02-07', null, null, { droppedGoalIds: [goal.id] });

    const night: PlanDay[] = [];
    await plans.extend(user, goal.id, NIGHT, peek(night));

    expect(night[0].taken).toEqual(new Set(['2027-02-07']));
    const chat = await plans.look(user, PLAN, { ...NIGHT, today: TODAY });
    expect(chat.taken).toEqual(new Set());
  });

  it('夜里接着排：来源是 3，撤销不会撤掉它，目标上记到哪天', async () => {
    const goal = await seedGoal();

    expect(await plans.extend(user, goal.id, NIGHT, () => write([practice('2027-02-08')], { through: '2027-02-08' }))).toBe(1);

    const after = await all();
    expect(after).toMatchObject([
      { id: goal.id, planSchedule: { ...AGREED, through: '2027-02-08' } },
      { parentId: goal.id, level: 4, source: 3, status: 1, periodStart: '2027-02-08', startTime: '19:30:00', planPractice: 's1p1' },
    ]);
    expect(await undo.undoLastChange(user)).toEqual({ error: '没有可以撤销的修改' });
    expect(await all()).toEqual(after);
  });

  it('夜里接着排只改排到哪天和最后一天：用户改过的目标名、开始日子都不动', async () => {
    const goal = await seedGoal({ title: '练出胸肌', planStartStage: 2 });

    await plans.extend(user, goal.id, NIGHT, () => write([practice('2027-02-08')], { through: '2027-02-08' }));

    expect((await all())[0]).toMatchObject({
      title: '练出胸肌', periodStart: '2026-12-30', planStartStage: 2, planStartedOn: '2026-12-30',
      periodEnd: '2027-04-01', planSchedule: { ...AGREED, through: '2027-02-08' },
    });
  });

  it('夜里接着排：这个目标当天已经有任务的都在 taken 里，没做的练习也算占用', async () => {
    const goal = await seedGoal();
    await seedPractice(goal, '2027-02-07');
    await seedOn('2027-02-08', null, null, { parentId: goal.id });

    const seen: PlanDay[] = [];
    await plans.extend(user, goal.id, NIGHT, peek(seen));

    expect(seen).toEqual([{
      goal: expect.objectContaining({ id: goal.id }),
      taken: new Set(['2027-02-07', '2027-02-08']),
      busy: new Map([['2027-02-07', [{ start: 1170, end: 1190 }]]]),
    }]);
  });

  it('夜里正要接着排时用户改了最后一天：读到的是改过的', async () => {
    const { id } = await seedGoal();
    const seen: PlanDay[] = [];

    await whileHeld(`UPDATE tasks SET period_end = '2027-02-28' WHERE id = $1`, [id], () => plans.extend(user, id, NIGHT, peek(seen)));

    expect(seen[0].goal).toMatchObject({ id, periodEnd: '2027-02-28' });
  });

  it('夜里写到一半出错：一条都没有，排到哪天也没变', async () => {
    const goal = await seedGoal();
    const before = await all();

    await expect(plans.extend(user, goal.id, NIGHT, () => write([practice('2027-02-07'), tooLong], { through: '2027-02-08' }))).rejects.toThrow('too long');

    expect(await all()).toEqual(before);
    expect(analytics.list()).toEqual([]);
  });

  it('夜里轮到它时目标已经删了、完成了、过了最后一天：什么都不写', async () => {
    const done = await seedGoal({ status: 2 });
    const over = await seedGoal({ periodEnd: TODAY });
    const before = await all();

    for (const id of [done.id, over.id, '999']) {
      expect(await plans.extend(user, id, NIGHT, () => write([practice('2027-02-08')]))).toBe(0);
    }

    expect(await all()).toEqual(before);
  });

  it('没练完的目标：取消的、最后一天已经过了的、没有说好日子的都不算', async () => {
    await seedGoal({ status: 2 });
    await seedGoal({ status: 3 });
    await seedGoal({ status: 4 });
    await seedGoal({ periodEnd: '2027-01-07' });
    await seedGoal({ planSchedule: null });
    expect(await plans.activeGoal(user, PLAN, TODAY)).toBeNull();

    const active = await seedGoal({ periodEnd: TODAY });
    expect(await plans.activeGoal(user, PLAN, TODAY)).toMatchObject({ id: active.id, planSchedule: AGREED });
    expect(await plans.activeGoal(user, 'u-running', TODAY)).toBeNull();
  });

  it('照哪条消息排过：回那个目标现在的状态；撤销掉的、换成照别的排的、同一条消息里别的计划的、别人的都是没有', async () => {
    const used = (preview: string) => plans.used(user, PLAN, preview);
    await schedule(() => write([practice(TODAY)]));
    expect(await used('101')).toBe(1);
    for (const status of [2, 3, 4]) {
      await ds!.query('UPDATE tasks SET status = $1 WHERE level = 2', [status]);
      expect(await used('101')).toBe(status);
    }
    expect(await plans.used(user, 'u-running', '101')).toBeNull();
    expect(await plans.used(await seedUser(ds!), PLAN, '101')).toBeNull();

    await ds!.query('UPDATE tasks SET status = 1 WHERE level = 2');
    await schedule(() => write([practice(TODAY)], { preview: '102' }));
    expect([await used('101'), await used('102')]).toEqual([null, 1]);

    await undo.undoLastChange(user);
    expect([await used('101'), await used('102')]).toEqual([1, null]);
  });

  it('把练完的又改回未完成、有了两个：认后建的那个', async () => {
    await seedGoal();
    const later = await seedGoal();

    expect(await plans.activeGoal(user, PLAN, TODAY)).toMatchObject({ id: later.id });
  });

  describe('在聊天里改了目标，排好的练习跟着走', () => {
    // 现在是 2027-01-08 上午 10 点
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${TODAY}T10:00:00+08:00`) });
    });
    afterEach(() => {
      vi.useRealTimers();
    });
    const update = (goal: Task, fields: Partial<Task>) => tasks.updateTask(goal.id, user, fields, turn(), 'Asia/Shanghai');
    const left = async () => (await all()).slice(1);

    it('最后一天往前改：那天以后没做的一起删掉，排到哪天退到那天；当天的、做完的、取消的留着；撤销一起回来', async () => {
      const goal = await seedGoal();
      await seedPractice(goal, '2027-01-27');
      await seedPractice(goal, '2027-02-01', { status: 2 });
      await seedPractice(goal, '2027-02-03', { status: 3 });
      const kept = await left();
      const late = await seedPractice(goal, '2027-01-29');
      await seedPractice(goal, '2027-02-05');
      await seed({ parentId: late.id, title: '第一组' });
      const before = await all();

      const updated = await update(goal, { periodEnd: '2027-01-27' });

      expect(updated).toMatchObject({ periodEnd: '2027-01-27', planSchedule: { ...AGREED, through: '2027-01-27' }, practicesRemoved: 2 });
      expect((await all())[0]).toMatchObject({ periodEnd: '2027-01-27', planSchedule: { ...AGREED, through: '2027-01-27' } });
      expect(await left()).toEqual(kept);
      expect(await undo.undoLastChange(user)).toMatchObject({ reverted: { created: 0, updated: 1, deleted: 2 } });
      expect(await all()).toEqual(before);
    });

    it('新的最后一天少写了 0 也认', async () => {
      const goal = await seedGoal();
      await seedPractice(goal, '2027-01-29');

      expect(await update(goal, { periodEnd: '2027-1-27' })).toMatchObject({ planSchedule: { through: '2027-01-27' }, practicesRemoved: 1 });
    });

    it.each([['往前改，但还没排到那天', '2027-02-28'], ['往后改', '2027-04-30']])('最后一天%s：一次都不删，排到哪天不变', async (_, periodEnd) => {
      const goal = await seedGoal();
      await seedPractice(goal, '2027-02-05');

      const updated = await update(goal, { periodEnd });

      expect(updated).toMatchObject({ periodEnd, planSchedule: AGREED });
      expect(updated).not.toHaveProperty('practicesRemoved');
      expect(await left()).toHaveLength(1);
    });

    it.each([['取消', 3], ['没做到', 4]])('改成%s：还没到钟点的一起删掉，排到哪天退到昨天；过了钟点的、做完的、不是练习的留着；撤销一起回来', async (_, status) => {
      const goal = await seedGoal();
      await seedPractice(goal, '2027-01-06');
      await seedPractice(goal, TODAY, { startTime: '10:00', endTime: '10:20' });
      await seedPractice(goal, '2027-01-11', { status: 2 });
      await seedOn('2027-01-12', '12:00', '12:30', { parentId: goal.id });
      const kept = await left();
      await seedPractice(goal, TODAY);
      await seedPractice(goal, '2027-01-13');
      const before = await all();

      expect(await update(goal, { status })).toMatchObject({ status, planSchedule: { ...AGREED, through: '2027-01-07' }, practicesRemoved: 2 });

      expect(await left()).toEqual(kept);
      await undo.undoLastChange(user);
      expect(await all()).toEqual(before);
    });

    it('取消的同时把最后一天改到更早：排到哪天退到更早的那天', async () => {
      expect(await update(await seedGoal(), { status: 3, periodEnd: '2027-01-05' })).toMatchObject({ planSchedule: { through: '2027-01-05' } });
    });

    it('改成已完成、改名字：一次都不删，排到哪天不变', async () => {
      const goal = await seedGoal();
      await seedPractice(goal, '2027-01-13');

      for (const fields of [{ title: '每天动一动' }, { status: 2 }]) {
        const updated = await update(goal, fields);
        expect(updated).toMatchObject({ ...fields, planSchedule: AGREED });
        expect(updated).not.toHaveProperty('practicesRemoved');
      }
      expect(await left()).toHaveLength(1);
    });

    it('不记撤销的调用：照样删', async () => {
      const goal = await seedGoal();
      await seedPractice(goal, '2027-01-13');

      expect(await tasks.updateTask(goal.id, user, { status: 3 })).toMatchObject({ practicesRemoved: 1 });

      expect(await left()).toEqual([]);
      expect(await undo.undoLastChange(user)).toEqual({ error: '没有可以撤销的修改' });
    });

    it('正在取消的时候用户打了勾：算做完的，留着', async () => {
      const goal = await seedGoal();
      const { id } = await seedPractice(goal, '2027-01-11');
      await seedPractice(goal, '2027-01-13');

      const [updated] = await whileHeld('UPDATE tasks SET status = 2 WHERE id = $1', [id], () => update(goal, { status: 3 }));

      expect(updated).toMatchObject({ practicesRemoved: 1 });
      expect(await left()).toMatchObject([{ id, status: 2 }]);
    });

    it('不是照计划排的目标：下面的一条都不动，结果也和以前一样', async () => {
      const goal = await seedGoal({ planSchedule: null });
      await seedPractice(goal, '2027-02-05');

      for (const fields of [{ periodEnd: '2027-01-27' }, { status: 3 }]) {
        const updated = await update(goal, fields);
        expect(updated).toMatchObject({ ...fields, planSchedule: null });
        expect(updated).not.toHaveProperty('practicesRemoved');
      }
      expect(await left()).toHaveLength(1);
    });
  });

  it('使用统计：第一次排，目标和每条练习各记一条，算插件带来的', async () => {
    await schedule(() => write([practice(TODAY), practice('2027-01-11')]));

    expect(analytics.list()).toEqual([
      ['task_created', { level: 2, via: 'plugin' }], ['task_created', { level: 4, via: 'plugin' }], ['task_created', { level: 4, via: 'plugin' }],
    ]);
  });

  it('使用统计：换掉旧的另记一条改期；夜里接着排的记成 nightly', async () => {
    const goal = await seedGoal();
    await seedPractice(goal, '2027-01-11');
    await seedPractice(goal, '2027-01-13');

    await schedule(() => write([practice('2027-01-11', '07:00', '07:20')]));
    expect(analytics.list()).toEqual([['task_created', { level: 4, via: 'plugin' }], ['task_changed', { level: 4, change: 'rescheduled', via: 'chat' }]]);

    analytics.events = [];
    await plans.extend(user, goal.id, NIGHT, () => write([practice('2027-02-08')]));
    expect(analytics.list()).toEqual([['task_created', { level: 4, via: 'nightly' }]]);
  });
});
