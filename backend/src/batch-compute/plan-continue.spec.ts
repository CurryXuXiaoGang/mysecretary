import { describe, it, expect, afterAll, afterEach, beforeEach, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { testAnalytics } from '../analytics/testing/analytics-stub';
import type { PracticePlan } from '../plugins/goal-plans/practice-plan';
import { Task } from '../tasks/entities/task.entity';
import type { TaskPlanSchedule } from '../tasks/entities/task.entity';
import { TaskPlanService } from '../tasks/task-plan.service';
import { TaskUndoService } from '../tasks/task-undo.service';
import { TasksService } from '../tasks/tasks.service';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { User } from '../users/entities/user.entity';
import { BatchComputeService } from './batch-compute.service';
import { BatchComputeLog } from './entities/batch-compute-log.entity';
import { planStateOf } from './plan-continue';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([User, Task, BatchComputeLog]);

const stage = (n: number, name: string, weeks: number, title: string, howTo: string, minutes = 20): PracticePlan['stages'][number] =>
  ({ name, weeks, outcome: '', links: [], practices: [{ code: `s${n}p1`, title, minutes, timesPerWeek: 3, howTo }] });
const BASE = stage(1, '打基础', 4, '跪姿俯卧撑', '膝盖着地，胸口贴近地面再撑起来');
const HARDER = stage(2, '上强度', 4, '标准俯卧撑', '身体成一条直线');
const PUSHUPS: PracticePlan = {
  id: 'u-pushups1', language: 'zh', name: '俯卧撑', start: '开始练俯卧撑',
  stages: [BASE, HARDER, stage(3, '冲目标', 4, '递增组', '一组比一组多两个')],
};
const RUNNING: PracticePlan = { id: 'u-running1', language: 'zh', name: '跑步', start: '开始跑步', stages: [stage(1, '跑起来', 12, '慢跑', '能说话的速度', 30)] };
const withStages = (...stages: PracticePlan['stages']): PracticePlan => ({ ...PUSHUPS, stages });
/** 第二段从 4 周改成 6 周，内容也换了；一共 14 周 */
const LONGER = withStages(BASE, stage(2, '上强度', 6, '击掌俯卧撑', '推起来拍一下手', 30), PUSHUPS.stages[2]);

/** 用户自建的插件：provider 是 null 表示读不出来 */
type Mine = { id: string; provider: { practicePlan?: PracticePlan } | null };
const own = (plan: PracticePlan): Mine => ({ id: plan.id, provider: { practicePlan: plan } });

describe('planStateOf（目标记着的那份计划现在怎么样）', () => {
  const OFFICIAL: PracticePlan = { ...PUSHUPS, id: 'plan-pushups' };
  const official = [{ manifest: { id: 'daily-news' } }, { manifest: { id: OFFICIAL.id }, practicePlan: OFFICIAL }];
  const unreadable: Mine = { id: PUSHUPS.id, provider: null };
  const withoutPlan: Mine = { id: PUSHUPS.id, provider: {} };

  it.each<[string, string, string[], Mine[], object]>([
    ['我们写的方案，装着', OFFICIAL.id, [OFFICIAL.id], [], { kind: 'ready', plan: OFFICIAL }],
    ['我们写的方案，卸载了', OFFICIAL.id, [], [], { kind: 'notInstalled' }],
    ['我们写的方案，下架了', 'plan-retired', ['plan-retired'], [], { kind: 'notInstalled' }],
    ['自建的，装着', PUSHUPS.id, [PUSHUPS.id], [own(RUNNING), own(PUSHUPS)], { kind: 'ready', plan: PUSHUPS }],
    ['自建的，卸载了、没删', PUSHUPS.id, [], [own(PUSHUPS)], { kind: 'notInstalled' }],
    ['自建的，删掉了', PUSHUPS.id, [RUNNING.id], [own(RUNNING)], { kind: 'gone' }],
    ['自建的，里面没有计划了', PUSHUPS.id, [PUSHUPS.id], [withoutPlan], { kind: 'gone' }],
    ['自建的，没有计划了，又卸载了', PUSHUPS.id, [], [withoutPlan], { kind: 'gone' }],
    ['自建的，读不出来', PUSHUPS.id, [PUSHUPS.id], [unreadable], { kind: 'broken' }],
    // 卸载时说过"之后按普通目标继续排"，用不着读它
    ['自建的，读不出来，但已经卸载了', PUSHUPS.id, [], [unreadable], { kind: 'notInstalled' }],
  ])('%s', (_, planId, installed, mine, expected) => {
    expect(planStateOf(planId, new Set(installed), official as never, mine as never)).toEqual(expected);
  });

  const M: PracticePlan = { ...PUSHUPS, id: 'm-pushups1' };
  const market = (practicePlan?: PracticePlan) => [{ manifest: { id: M.id }, practicePlan }];
  it.each<[string, string[], Array<object>, object]>([
    ['市场的，装着', [M.id], market(M), { kind: 'ready', plan: M }],
    ['市场的，卸载了', [], market(M), { kind: 'notInstalled' }],
    // 审核下架、作者注销、新版去掉了计划：不接着排，也不能交给模型去拆
    ['市场的，停用了', [M.id], market(undefined), { kind: 'gone' }],
    ['市场的，停用了又卸载了', [], market(undefined), { kind: 'gone' }],
    ['市场的，整行没了', [M.id], [], { kind: 'gone' }],
  ])('%s', (_, installed, providers, expected) => {
    expect(planStateOf(M.id, new Set(installed), official as never, [], providers as never)).toEqual(expected);
  });
});

// 2026-12-30（星期三）说好周一三五 19:30，排到了 2027-01-28；一共 12 周，到 2027-03-23。每晚北京时间 02:00 跑，窗口到第 30 天
const AGREED: TaskPlanSchedule = { days: [1, 3, 5], byUser: false, time: '19:30', through: '2027-01-28', weeks: 12, preview: '101' };

describe.skipIf(!ds)('夜里照说好的日子接着排练习', () => {
  let installed: Set<string>;
  let mine: Mine[];
  let official: Array<{ manifest: { id: string }; practicePlan: PracticePlan }>;
  let invoke: ReturnType<typeof vi.fn>;
  let plans: TaskPlanService;
  let service: BatchComputeService;
  let logged: string[];

  beforeEach(async () => {
    vi.restoreAllMocks();
    logged = [];
    for (const level of ['log', 'warn', 'error', 'debug', 'verbose', 'fatal'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation((...parts: unknown[]) => void logged.push(parts.join(' ')));
    }
    await ds!.query('TRUNCATE batch_compute_logs, tasks, users RESTART IDENTITY CASCADE');
    await ds!.getRepository(User).insert({ id: '1' });
    installed = new Set([PUSHUPS.id, RUNNING.id]);
    mine = [own(PUSHUPS), own(RUNNING)];
    official = [];
    invoke = vi.fn(async () => ({ content: '[]' }));
    plans = new TaskPlanService(ds!, new TaskUndoService(ds!), testAnalytics());
    service = new BatchComputeService(
      ds!.getRepository(User), ds!.getRepository(Task), ds!.getRepository(BatchComputeLog), { llm: { invoke } } as never, testAnalytics(),
      { all: () => official } as never, { listMine: async () => mine } as never, { installedIds: async () => installed } as never, plans,
    );
    vi.useFakeTimers({ toFake: ['Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  const night = async (date: string) => {
    vi.setSystemTime(new Date(`${date}T02:00:00+08:00`));
    await service.runForUser(await ds!.getRepository(User).findOneByOrFail({ id: '1' }));
  };
  const modelWrites = (...tasks: Array<Record<string, unknown>>) => invoke.mockResolvedValue({ content: JSON.stringify(tasks) });

  const seed = (fields: Partial<Task>): Promise<Task> =>
    ds!.getRepository(Task).save({ userId: '1', level: 4, title: '别的事', source: 1, status: 1, ...fields });
  const seedOn = (date: string, startTime: string, endTime: string, over: Partial<Task> = {}) =>
    seed({ periodStart: date, periodEnd: date, startTime, endTime, ...over });
  const seedGoal = (over: Partial<Task> = {}, agreed: Partial<TaskPlanSchedule> = {}) =>
    seed({
      level: 2, title: '俯卧撑', periodStart: '2026-12-30', periodEnd: '2027-03-23',
      planId: PUSHUPS.id, planStartStage: 1, planStartedOn: '2026-12-30', planSchedule: { ...AGREED, ...agreed }, ...over,
    });
  const seedReading = () => seed({ level: 2, title: '读完两本书', periodStart: '2026-12-01', periodEnd: '2027-01-31' });
  const seedPractice = (goal: Task, date: string, over: Partial<Task> = {}) =>
    seedOn(date, '19:30', '19:50', { parentId: goal.id, title: '跪姿俯卧撑', planPractice: 's1p1', ...over });

  const all = () => ds!.getRepository(Task).find({ order: { id: 'ASC' } });
  const reread = ({ id }: Task) => ds!.getRepository(Task).findOneByOrFail({ id });
  /** 夜里给这个目标排的：哪天、几点到几点、练什么 */
  const added = async (goal: Task) =>
    (await ds!.getRepository(Task).find({ where: { parentId: goal.id, source: 3 }, order: { periodStart: 'ASC', startTime: 'ASC' } }))
      .map((t) => `${t.periodStart} ${t.startTime!.slice(0, 5)}-${t.endTime!.slice(0, 5)} ${t.title}`);
  const addedDates = async (goal: Task) => (await added(goal)).map((line) => line.slice(0, 10));
  const lastLog = async () => {
    const [{ status, tasksCreated, errorMessage }] = await ds!.getRepository(BatchComputeLog).find({ order: { id: 'DESC' }, take: 1 });
    return { status, tasksCreated, errorMessage };
  };
  /** 交给模型的：有哪几个目标、已有日程里有什么 */
  const handed = () => {
    const text = String(invoke.mock.lastCall![0][1].content);
    const [goals, existing] = [...text.matchAll(/^\[(?:\]|\n[\s\S]*?\n\])/gm)].map(([list]) => JSON.parse(list) as Array<Record<string, string>>);
    return { goals: goals.map((g) => g.title), existing: existing.map((t) => `${t.date} ${t.title}`) };
  };

  describe('排哪几天', () => {
    it('第二天夜里：只多 2027-01-29 星期五 19:30 这一条，记下排到了 2027-01-30，不调模型', async () => {
      const goal = await seedGoal();

      await night('2026-12-31');

      expect(await added(goal)).toEqual(['2027-01-29 19:30-19:50 标准俯卧撑']);
      expect(await reread(goal)).toMatchObject({ title: '俯卧撑', periodEnd: '2027-03-23', status: 1, planSchedule: { ...AGREED, through: '2027-01-30' } });
      expect(invoke).not.toHaveBeenCalled();
      expect(await lastLog()).toEqual({ status: 1, tasksCreated: 1, errorMessage: null });
    });

    it('跨进第二段：2027-01-29 是第 5 周，标题、时长、备注照第二段的原文填，来源是 3', async () => {
      const goal = await seedGoal();

      await night('2026-12-31');

      expect((await all())[1]).toMatchObject({
        parentId: goal.id, level: 4, source: 3, status: 1, title: '标准俯卧撑', estimatedDurationMin: 20, planPractice: 's2p1',
        description: '身体成一条直线\n来源：《俯卧撑》· 上强度',
      });
    });

    it('我们写的方案也一样；用户界面是英文，标题和备注还是方案的原文', async () => {
      await ds!.query(`UPDATE users SET language = 'en'`);
      const plan: PracticePlan = { ...PUSHUPS, id: 'plan-pushups', stages: [BASE, { ...HARDER, links: [{ label: '示范', url: 'https://example.com/pushup' }] }] };
      official = [{ manifest: { id: plan.id }, practicePlan: plan }];
      installed = new Set([plan.id]);
      const goal = await seedGoal({ planId: plan.id, periodEnd: '2027-02-23' }, { weeks: 8 });

      await night('2026-12-31');

      expect(await added(goal)).toEqual(['2027-01-29 19:30-19:50 标准俯卧撑']);
      expect((await all())[1].description).toBe('身体成一条直线\n示范 https://example.com/pushup\n来源：《俯卧撑》· 上强度');
    });

    it('删掉的、挪走的、取消的都不会再冒出来，别的练习也不动', async () => {
      const goal = await seedGoal({}, { through: '2027-02-18' });
      await seedPractice(goal, '2027-01-18');
      // 2027-01-20 的删掉了；22 日的挪到了 23 日
      await seedPractice(goal, '2027-01-23');
      await seedPractice(goal, '2027-01-25', { status: 3 });
      const before = (await all()).slice(1);

      await night('2027-01-20');

      expect((await all()).slice(1, -1)).toEqual(before);
      expect(await addedDates(goal)).toEqual(['2027-02-19']);
    });

    it('同一晚跑两遍：第二遍什么都不多，目标上记的也不变', async () => {
      await seedGoal();
      await night('2026-12-31');
      const before = await all();

      await night('2026-12-31');

      expect(await all()).toEqual(before.map((task) => ({ ...task, updatedAt: expect.any(Date) })));
      expect(await lastLog()).toEqual({ status: 1, tasksCreated: 0, errorMessage: null });
    });

    it('停过几晚：从今天接着排，过去的日子不补', async () => {
      const goal = await seedGoal();

      await night('2027-02-20');

      expect(await addedDates(goal)).toEqual([
        '2027-02-22', '2027-02-24', '2027-02-26', '2027-03-01', '2027-03-03', '2027-03-05', '2027-03-08', '2027-03-10', '2027-03-12', '2027-03-15',
        '2027-03-17', '2027-03-19', '2027-03-22',
      ]);
    });

    // 纽约比北京晚 13 小时：北京 2027-01-08 02:00，那边还是 2027-01-07（星期四）13:00
    it.each([
      ['已经过了钟点的今天不排', '12:00', ['2027-01-14', '2027-01-21', '2027-01-28', '2027-02-04']],
      ['还没到钟点的今天照样排', '19:30', ['2027-01-07', '2027-01-14', '2027-01-21', '2027-01-28', '2027-02-04']],
    ])('今天和现在几点按用户的时区算：%s', async (_, time, dates) => {
      await ds!.query(`UPDATE users SET timezone = 'America/New_York'`);
      const goal = await seedGoal({}, { days: [4], byUser: true, time, through: '2027-01-06' });

      await night('2027-01-08');

      expect(await addedDates(goal)).toEqual(dates);
    });

    it('约好晚点重新开始的，已经排到窗口以外：不排，排到哪天不变，最后一天当晚就跟着计划变；删掉的也不会再冒出来', async () => {
      const goal = await seedGoal({ planStartedOn: '2027-01-20', periodEnd: '2027-04-13' }, { through: '2027-02-18' });
      await seedPractice(goal, '2027-01-20');
      mine = [own(LONGER)];

      // 窗口先到 2027-01-30，再到正好排到的 2027-02-18
      for (const date of ['2026-12-31', '2027-01-19']) {
        await night(date);
        expect(await added(goal)).toEqual([]);
        expect(await reread(goal)).toMatchObject({ periodEnd: '2027-04-27', planSchedule: { ...AGREED, through: '2027-02-18', weeks: 14 } });
      }

      await night('2027-01-20');
      expect(await addedDates(goal)).toEqual(['2027-02-19']);
    });

    it('纽约的用户那边还是最后一天：照样接着排', async () => {
      await ds!.query(`UPDATE users SET timezone = 'America/New_York'`);
      mine = [own(withStages(BASE))];
      const goal = await seedGoal({ periodEnd: '2027-01-26' }, { days: [2], byUser: true, through: '2027-01-25', weeks: 4 });

      await night('2027-01-27');

      expect(await added(goal)).toEqual(['2027-01-26 19:30-19:50 跪姿俯卧撑']);
    });
  });

  describe('避开已有安排', () => {
    // 2027-01-02 夜里跑，窗口的最后一天是 2027-02-01（星期一）
    const lastDay = () => seedGoal({}, { through: '2027-01-31' });

    it('窗口最后一天 19:00 到 20:00 有会：这一次排在 20:00 到 20:20', async () => {
      const goal = await lastDay();
      await seedOn('2027-02-01', '19:00', '20:00');

      await night('2027-01-02');

      expect(await added(goal)).toEqual(['2027-02-01 20:00-20:20 标准俯卧撑']);
    });

    it('晚上排满了：这一次不排，那天后来空出来也不补', async () => {
      const goal = await lastDay();
      const busy = await seedOn('2027-02-01', '19:00', '23:00');

      await night('2027-01-02');
      await ds!.getRepository(Task).delete(busy.id);
      await night('2027-01-03');

      expect(await added(goal)).toEqual([]);
      expect((await reread(goal)).planSchedule).toEqual({ ...AGREED, through: '2027-02-02' });
    });

    it('这个目标当天已经有任务：不管是不是练习、做没做，都不再排一次', async () => {
      const goal = await seedGoal();
      // 用户把前几天的挪过来的
      await seedPractice(goal, '2027-01-29', { status: 2 });
      await seedOn('2027-02-01', '08:00', '08:30', { parentId: goal.id });

      await night('2027-01-02');

      expect(await added(goal)).toEqual([]);
    });

    it('两份计划说好同一个钟点：后建的那份往后挪，每晚都是它', async () => {
      const pushups = await seedGoal();
      const running = await seedGoal({ title: '跑步', planId: RUNNING.id });

      await night('2026-12-31');
      // 用户改过第一份的最后一天：那一行在库里会挪到第二份后面
      await ds!.getRepository(Task).update(pushups.id, { periodEnd: '2027-04-15' });
      await night('2027-01-02');

      expect(await added(pushups)).toEqual(['2027-01-29 19:30-19:50 标准俯卧撑', '2027-02-01 19:30-19:50 标准俯卧撑']);
      expect(await added(running)).toEqual(['2027-01-29 19:50-20:20 慢跑', '2027-02-01 19:50-20:20 慢跑']);
    });
  });

  describe('计划或者最后一天变了', () => {
    it('改过计划：新排的用新的内容，一共几周变了，最后一天跟着变', async () => {
      const goal = await seedGoal();
      mine = [own(LONGER)];

      await night('2026-12-31');

      expect(await added(goal)).toEqual(['2027-01-29 19:30-20:00 击掌俯卧撑']);
      expect(await reread(goal)).toMatchObject({ periodEnd: '2027-04-06', planSchedule: { weeks: 14, through: '2027-01-30' } });
    });

    it.each([
      ['计划没变', PUSHUPS],
      ['计划后来加长了', LONGER],
    ])('用户说只练到二月底：只排到那天，最后一天不改回去（%s）', async (_, plan) => {
      const goal = await seedGoal({ periodEnd: '2027-02-28' }, { through: '2027-02-21' });
      mine = [own(plan)];

      await night('2027-02-05');

      expect(await addedDates(goal)).toEqual(['2027-02-22', '2027-02-24', '2027-02-26']);
      expect(await reread(goal)).toMatchObject({ periodEnd: '2027-02-28', planSchedule: { ...AGREED, through: '2027-02-28' } });
    });

    it('轮到这个目标时用户刚改过最后一天：以加锁以后读到的为准', async () => {
      const goal = await seedGoal();
      const extend = plans.extend.bind(plans);
      vi.spyOn(plans, 'extend').mockImplementation(async (...args) => {
        await ds!.getRepository(Task).update(goal.id, { periodEnd: '2027-01-28' });
        return extend(...args);
      });

      await night('2026-12-31');

      expect(await added(goal)).toEqual([]);
      expect((await reread(goal)).periodEnd).toBe('2027-01-28');
    });

    it('计划改得正好和用户说的同一天练完：还算用户说的，计划再加长也不跟着变', async () => {
      // 第 9 周的最后一天
      const goal = await seedGoal({ periodEnd: '2027-03-02' }, { through: '2027-02-28' });
      mine = [own(withStages(BASE, HARDER, stage(3, '冲目标', 1, '递增组', '')))];
      await night('2027-02-05');

      mine = [own(PUSHUPS)];
      await night('2027-02-06');

      expect(await addedDates(goal)).toEqual(['2027-03-01']);
      expect((await reread(goal)).periodEnd).toBe('2027-03-02');
    });

    it('用户后来又把最后一天往后推：从原来的最后一天接着排，中间不空', async () => {
      const goal = await seedGoal({ periodEnd: '2027-02-14' }, { through: '2027-02-09' });
      await night('2027-01-20');
      expect(await addedDates(goal)).toEqual(['2027-02-10', '2027-02-12']);

      await ds!.getRepository(Task).update(goal.id, { periodEnd: '2027-02-28' });
      await night('2027-01-21');

      expect(await addedDates(goal)).toEqual(['2027-02-10', '2027-02-12', '2027-02-15', '2027-02-17', '2027-02-19']);
    });

    // 白天在聊天里改目标，练习会跟着删掉（见 TasksService.updateTask），以后又接着练
    describe('练习跟着目标删掉以后又接着练', () => {
      const chat = async (time: string, goal: Task, fields: Partial<Task>) => {
        vi.setSystemTime(new Date(`${time}:00+08:00`));
        await new TasksService(ds!.getRepository(Task), ds!, new TaskUndoService(ds!), testAnalytics()).updateTask(goal.id, '1', fields, undefined, 'Asia/Shanghai');
      };
      const dates = async (goal: Task) =>
        (await ds!.getRepository(Task).find({ where: { parentId: goal.id }, order: { periodStart: 'ASC' } })).map((t) => t.periodStart);

      it('最后一天往前改过又改回去：从改短的那天往后接着排，中间不空，也不重', async () => {
        const goal = await seedGoal();
        for (const date of ['2027-01-13', '2027-01-15', '2027-01-18', '2027-01-20']) await seedPractice(goal, date);
        await chat('2027-01-11T10:00', goal, { periodEnd: '2027-01-15' });
        await night('2027-01-12');
        expect(await dates(goal)).toEqual(['2027-01-13', '2027-01-15']);

        await chat('2027-01-12T10:00', goal, { periodEnd: '2027-03-23' });
        await night('2027-01-13');

        expect(await dates(goal)).toEqual([
          '2027-01-13', '2027-01-15', '2027-01-18', '2027-01-20', '2027-01-22', '2027-01-25', '2027-01-27', '2027-01-29',
          '2027-02-01', '2027-02-03', '2027-02-05', '2027-02-08', '2027-02-10', '2027-02-12',
        ]);
      });

      it('取消以后又说继续：从那天夜里接着排，停的那几天不补', async () => {
        const goal = await seedGoal();
        for (const date of ['2027-01-13', '2027-01-15']) await seedPractice(goal, date);
        await chat('2027-01-11T10:00', goal, { status: 3 });
        expect(await dates(goal)).toEqual([]);

        await chat('2027-01-20T10:00', goal, { status: 1 });
        await night('2027-01-21');

        expect((await dates(goal)).slice(0, 3)).toEqual(['2027-01-22', '2027-01-25', '2027-01-27']);
      });
    });

    it.each([
      ['最后一天是按计划算的，跟着变', '2027-01-26', '2027-02-23', 8],
      ['最后一天是用户说的，比计划还晚，不变', '2027-02-28', '2027-02-28', 4],
    ])('快练完时给计划加了一段：从原来练完的那天接着排，中间不空（%s）', async (_, periodEnd, after, weeks) => {
      mine = [own(withStages(BASE))];
      const goal = await seedGoal({ periodEnd }, { through: '2027-01-24', weeks: 4 });
      await night('2027-01-10');
      expect(await added(goal)).toEqual(['2027-01-25 19:30-19:50 跪姿俯卧撑']);

      mine = [own(withStages(BASE, HARDER))];
      await night('2027-01-11');

      expect((await added(goal)).slice(1)).toEqual([
        '2027-01-27 19:30-19:50 标准俯卧撑', '2027-01-29 19:30-19:50 标准俯卧撑', '2027-02-01 19:30-19:50 标准俯卧撑', '2027-02-03 19:30-19:50 标准俯卧撑',
        '2027-02-05 19:30-19:50 标准俯卧撑', '2027-02-08 19:30-19:50 标准俯卧撑', '2027-02-10 19:30-19:50 标准俯卧撑',
      ]);
      expect(await reread(goal)).toMatchObject({ periodEnd: after, planSchedule: { weeks, through: '2027-02-10' } });
    });

    it('练到一半把计划改得很短，照新的算已经练完：不排，最后一天不变，还算没练完；改回来以后接着排，中间不空', async () => {
      const goal = await seedGoal({}, { through: '2027-03-07' });
      const before = await all();

      mine = [own(withStages(BASE))];
      await night('2027-02-06');
      expect(await all()).toEqual(before);
      expect(await plans.activeGoal('1', PUSHUPS.id, '2027-02-06')).toMatchObject({ id: goal.id, periodEnd: '2027-03-23' });
      expect(invoke).not.toHaveBeenCalled();

      mine = [own(PUSHUPS)];
      await night('2027-02-07');
      expect(await addedDates(goal)).toEqual(['2027-03-08']);
    });

    it.each([
      ['已经开始练', '2026-12-30', '2027-01-26'],
      ['第 1 天还没到', '2027-01-20', '2027-02-16'],
    ])('起步的那一段已经没有了（%s）：不排，目标不动，也不交给模型', async (_, planStartedOn, periodEnd) => {
      await seedGoal({ planStartStage: 3, planStartedOn, periodEnd }, { through: '2027-01-10', weeks: 4 });
      mine = [own(withStages(BASE, HARDER))];
      const before = await all();

      await night('2026-12-31');

      expect(await all()).toEqual(before);
      expect(invoke).not.toHaveBeenCalled();
      expect(await lastLog()).toEqual({ status: 1, tasksCreated: 0, errorMessage: null });
    });

    it.each([
      ['还装着', true],
      ['已经卸载', false],
    ])('练完以后（%s）：不再排，也不交给模型', async (_, kept) => {
      await seedGoal({}, { through: '2027-03-23' });
      if (!kept) installed.clear();
      const before = await all();

      await night('2027-03-24');

      expect(await all()).toEqual(before);
      expect(invoke).not.toHaveBeenCalled();
    });
  });

  describe('计划不在了', () => {
    it('卸载了、按上海日期已经过期的：用户那边还是最后一天也不交给模型', async () => {
      await ds!.query(`UPDATE users SET timezone = 'America/New_York'`);
      await seedGoal({ periodEnd: '2026-12-30' });
      installed.clear();

      await night('2026-12-31');

      expect(invoke).not.toHaveBeenCalled();
    });

    it('卸载以后：按普通目标交给模型，生成的任务不带计划的来源', async () => {
      const goal = await seedGoal();
      installed.clear();
      modelWrites({ title: '做俯卧撑', period_start: '2027-01-29', start_time: '20:00', end_time: '20:30', parent_id: goal.id, practice: 's2p1' });

      await night('2026-12-31');

      expect(handed().goals).toEqual(['俯卧撑']);
      expect((await all())[1]).toMatchObject({ parentId: goal.id, source: 3, title: '做俯卧撑', planPractice: null, description: null });
      expect((await reread(goal)).planSchedule).toEqual(AGREED);
    });

    it('重新装回来：从还没排到的日子接着排，这期间模型给它排过的那天不再排', async () => {
      const goal = await seedGoal();
      await seedOn('2027-01-29', '20:00', '20:30', { parentId: goal.id, title: '做俯卧撑', source: 3 });

      await night('2027-01-04');

      expect(await added(goal)).toEqual(['2027-01-29 20:00-20:30 做俯卧撑', '2027-02-01 19:30-19:50 标准俯卧撑', '2027-02-03 19:30-19:50 标准俯卧撑']);
    });

    it.each<[string, Mine[]]>([
      ['插件删掉了', []],
      ['插件里的计划去掉了', [{ id: PUSHUPS.id, provider: {} }]],
    ])('%s：已经排好的练习都还在，不再排，也不交给模型，不算出错', async (_, left) => {
      await seedPractice(await seedGoal(), '2027-01-27');
      await seedReading();
      mine = left;
      const before = await all();

      await night('2026-12-31');

      expect(await all()).toEqual(before);
      expect(handed().goals).toEqual(['读完两本书']);
      expect(await lastLog()).toEqual({ status: 1, tasksCreated: 0, errorMessage: null });
    });

    it('以前建的、没记说好哪几天几点的目标：装着计划也按普通目标交给模型', async () => {
      await seedGoal({ planSchedule: null });

      await night('2026-12-31');

      expect(handed().goals).toEqual(['俯卧撑']);
    });
  });

  describe('和当晚后面的排期', () => {
    it('还有别的目标：只把别的交给模型，已有日程里带上练习，今晚刚排的也在；两边的条数合在一起', async () => {
      const goal = await seedGoal();
      await seedPractice(goal, '2027-01-27', { source: 3 });
      const reading = await seedReading();
      modelWrites({ title: '读第一章', period_start: '2027-01-29', start_time: '20:00', end_time: '20:30', parent_id: reading.id });

      await night('2026-12-31');

      expect(handed()).toEqual({ goals: ['读完两本书'], existing: ['2027-01-27 跪姿俯卧撑', '2027-01-29 标准俯卧撑'] });
      expect(await added(reading)).toEqual(['2027-01-29 20:00-20:30 读第一章']);
      expect(await lastLog()).toEqual({ status: 1, tasksCreated: 2, errorMessage: null });
    });

    it('模型出错：练习照常排好，运行日志记下模型的错误', async () => {
      const goal = await seedGoal();
      await seedReading();
      invoke.mockRejectedValue(new Error('模型超时'));

      await night('2026-12-31');

      expect(await addedDates(goal)).toEqual(['2027-01-29']);
      expect(await lastLog()).toEqual({ status: 2, tasksCreated: 1, errorMessage: 'LLM 调用失败: 模型超时' });
    });

    it('模型写回来的不是 JSON：只记种类，不把它写的内容带进运行日志', async () => {
      await seedGoal();
      await seedReading();
      invoke.mockResolvedValue({ content: '[{"title": 标准俯卧撑}]' });

      await night('2026-12-31');

      expect(await lastLog()).toEqual({ status: 2, tasksCreated: 1, errorMessage: 'LLM 调用失败: 写回来的不是 JSON' });
    });
  });

  describe('模型写坏了一条', () => {
    it.each([
      ['钟点不像样', { start_time: '标准俯卧撑以后' }, 'QueryFailedError 22007'],
      ['日期不像样', { period_start: '标准俯卧撑那天' }, 'QueryFailedError 22007'],
      // 下面几种轮不到写库，整理、检查的时候就出错
      ['标题写成了对象', { title: { 名字: '标准俯卧撑' } }, 'TypeError'],
      ['标题写成了变不成文字的对象', { title: { toString: '标准俯卧撑' } }, 'TypeError'],
      ['日期写成了对象', { period_start: { 哪天: '标准俯卧撑那天' } }, 'TypeError'],
      ['钟点写成了变不成文字的对象', { start_time: { toString: '标准俯卧撑' } }, 'TypeError'],
      ['上级写成了变不成文字的对象', { parent_id: { toString: '标准俯卧撑' } }, 'TypeError'],
      ['整条是 null', null, 'TypeError'],
    ])('%s：三条里只丢这一条，前后两条照写，练习和逾期重排照常；运行日志和日志里都没有它写的字', async (_, bad, kind) => {
      const goal = await seedGoal();
      const reading = await seedReading();
      const overdue = await seedOn('2026-12-30', '08:00', '08:30', { title: '买菜' });
      const chapter = (title: string, start_time: string, end_time: string) => ({ title, period_start: '2027-01-28', start_time, end_time, parent_id: reading.id });
      modelWrites(chapter('读第一章', '20:00', '20:30'), bad && { ...chapter('读第二章', '20:30', '21:00'), ...bad }, chapter('读第三章', '21:00', '21:30'));

      await night('2026-12-31');

      expect(await added(goal)).toEqual(['2027-01-29 19:30-19:50 标准俯卧撑']);
      expect(await added(reading)).toEqual(['2027-01-28 20:00-20:30 读第一章', '2027-01-28 21:00-21:30 读第三章']);
      expect((await reread(overdue)).periodStart).toBe('2026-12-31');
      expect(await lastLog()).toEqual({ status: 2, tasksCreated: 3, errorMessage: `写不进去 1 条：${kind}` });
      expect(logged).toContain(`用户 1：写不进去 1 条：${kind}`);
      expect(logged.join()).not.toContain('标准俯卧撑');
    });

    it('坏了四条、同一晚还有计划读不出来：原因都在，一样的只写一次，条数照实记', async () => {
      await seedGoal();
      await seedGoal({ title: '跑步', planId: RUNNING.id });
      await seedReading();
      mine = [{ id: PUSHUPS.id, provider: null }, own(RUNNING)];
      const chapter = { title: '读第一章', period_start: '2027-01-28', start_time: '20:00', end_time: '20:30' };
      modelWrites({ ...chapter, start_time: '标准俯卧撑以后' }, { ...chapter, title: '读'.repeat(256) }, { ...chapter, title: ['读第一章'] }, { ...chapter, end_time: '标准俯卧撑以后' });

      await night('2026-12-31');

      expect(await lastLog()).toEqual({ status: 2, tasksCreated: 1, errorMessage: '目标 1 的计划 u-pushups1 读不出来；写不进去 4 条：QueryFailedError 22007、QueryFailedError 22001、TypeError' });
    });
  });

  it('这一晚整个出错：运行日志和 ERROR 日志都只记错误的种类', async () => {
    vi.spyOn(ds!.getRepository(Task), 'createQueryBuilder').mockImplementation(() => { throw new RangeError('标准俯卧撑'); });

    await service.runBatchCompute();

    expect(await lastLog()).toEqual({ status: 2, tasksCreated: null, errorMessage: 'RangeError' });
    expect(logged).toEqual(['开始每晚批量计算...', '用户 1 批量计算失败: RangeError', '每晚批量计算完成']);
  });

  describe('一个目标出错', () => {
    it('读不出来的：这一晚不排，也不交给模型，运行日志记一句；另一个照常。修好以后从没排的那天接着来', async () => {
      const pushups = await seedGoal();
      const running = await seedGoal({ title: '跑步', planId: RUNNING.id });
      mine = [{ id: PUSHUPS.id, provider: null }, own(RUNNING)];

      await night('2026-12-31');

      expect(await added(pushups)).toEqual([]);
      expect(await added(running)).toEqual(['2027-01-29 19:30-20:00 慢跑']);
      expect(invoke).not.toHaveBeenCalled();
      expect(await lastLog()).toEqual({ status: 2, tasksCreated: 1, errorMessage: '目标 1 的计划 u-pushups1 读不出来' });

      mine = [own(PUSHUPS), own(RUNNING)];
      await night('2027-01-01');
      expect(await addedDates(pushups)).toEqual(['2027-01-29']);
    });

    it('写到一半出错：它一条都没有、排到哪天也没变；另一个和模型那步照常；下一晚从没排好的那天接着来', async () => {
      const pushups = await seedGoal({}, { through: '2027-01-24' });
      const running = await seedGoal({ title: '跑步', planId: RUNNING.id });
      const reading = await seedReading();
      const before = await reread(pushups);
      // 2027-01-25 那次没问题，后两次的标题太长
      mine = [own(withStages(BASE, { ...HARDER, practices: [{ ...HARDER.practices[0], title: '练'.repeat(256) }] })), own(RUNNING)];
      modelWrites({ title: '读第一章', period_start: '2027-01-28', start_time: '20:00', end_time: '20:30', parent_id: reading.id });

      await night('2026-12-31');

      expect(await added(pushups)).toEqual([]);
      expect(await reread(pushups)).toEqual(before);
      expect(await addedDates(running)).toEqual(['2027-01-29']);
      expect(await addedDates(reading)).toEqual(['2027-01-28']);
      expect(await lastLog()).toEqual({ status: 2, tasksCreated: 2, errorMessage: '目标 1 照计划 u-pushups1 接着排出错：QueryFailedError 22001' });

      mine = [own(PUSHUPS), own(RUNNING)];
      await night('2027-01-01');
      expect(await addedDates(pushups)).toEqual(['2027-01-25', '2027-01-27', '2027-01-29']);
    });

    it('几个都出错：原因用；连起来，只有编号和错误的种类，错误的原话和计划的内容都不记', async () => {
      await seedGoal();
      await seedGoal({ title: '跑步', planId: RUNNING.id });
      await seedReading();
      vi.spyOn(plans, 'extend').mockRejectedValue(new RangeError('标准俯卧撑 身体成一条直线'));
      invoke.mockRejectedValue(new Error('模型超时'));

      await night('2026-12-31');

      const reasons = ['目标 1 照计划 u-pushups1 接着排出错：RangeError', '目标 2 照计划 u-running1 接着排出错：RangeError'];
      expect((await lastLog()).errorMessage).toBe([...reasons, 'LLM 调用失败: 模型超时'].join('；'));
      expect(logged).toEqual(reasons.map((reason) => `用户 1：${reason}`));
    });
  });
});
