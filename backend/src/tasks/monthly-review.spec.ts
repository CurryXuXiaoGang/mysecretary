import { describe, it, expect } from 'vitest';
import { buildMonthlyReview, buildReviewGoals } from './monthly-review';
import type { ReviewGoalTask, ReviewTask } from './monthly-review';

const TODAY = '2026-12-27';
let nextId = 1;
const task = (over: Partial<ReviewTask> = {}): ReviewTask => ({
  id: String(nextId++),
  title: '任务',
  periodStart: '2026-12-20',
  startTime: '09:00:00',
  status: 1,
  originalDate: null,
  postponeCount: 0,
  ...over,
});
const many = (n: number, over: Partial<ReviewTask>) => Array.from({ length: n }, () => task(over));

describe('buildMonthlyReview：总数和各时段', () => {
  it('没做完、被挪到今天的任务：计入安排，不计入打勾', () => {
    const moved = task({ periodStart: TODAY, originalDate: '2026-12-26', postponeCount: 1 });

    expect(buildMonthlyReview([moved], TODAY)).toMatchObject({ planned: 1, done: 0, percent: 0 });
  });

  it('今天的任务打了勾才算，到了明天全部计入', () => {
    const tasks = [task({ periodStart: TODAY, status: 2 }), ...many(2, { periodStart: TODAY })];

    expect(buildMonthlyReview(tasks, TODAY)).toMatchObject({ planned: 1, done: 1 });
    expect(buildMonthlyReview(tasks, '2026-12-28')).toMatchObject({ planned: 3, done: 1 });
  });

  it('提前做完的任务计入', () => {
    expect(buildMonthlyReview([task({ periodStart: '2026-12-29', status: 2 })], TODAY)).toMatchObject({ planned: 1, done: 1, percent: 100 });
  });

  it('时段以 12 点和 18 点为界，没有任务的时段不出现', () => {
    const tasks = ['11:59:00', '12:00:00', '17:59:00', '18:00:00', null].map((startTime) => task({ startTime }));

    expect(buildMonthlyReview(tasks, TODAY).periods).toEqual([
      { period: 'morning', planned: 1, done: 0, percent: 0 },
      { period: 'afternoon', planned: 2, done: 0, percent: 0 },
      { period: 'evening', planned: 1, done: 0, percent: 0 },
      { period: 'untimed', planned: 1, done: 0, percent: 0 },
    ]);
    expect(buildMonthlyReview([task({ startTime: null, status: 2 })], TODAY).periods).toEqual([
      { period: 'untimed', planned: 1, done: 1, percent: 100 },
    ]);
  });

  it('没有全部打勾就不是 100%', () => {
    expect(buildMonthlyReview([...many(199, { status: 2 }), task()], TODAY)).toMatchObject({ planned: 200, done: 199, percent: 99 });
  });

  it('没有计入的任务：数字为 0，百分比为空，两个列表为空', () => {
    expect(buildMonthlyReview([task({ periodStart: '2026-12-30' })], TODAY)).toEqual({
      planned: 0,
      done: 0,
      percent: null,
      periods: [],
      postponed: [],
    });
  });
});

describe('buildMonthlyReview：延期最多的任务', () => {
  const postponed = (tasks: ReviewTask[]) => buildMonthlyReview(tasks, TODAY).postponed;

  it('最多 5 条，次数多的在前，次数相同时日期早的在前', () => {
    const tasks = [
      ['a', 1, '2026-12-21'],
      ['b', 3, '2026-12-22'],
      ['c', 1, '2026-12-20'],
      ['d', 2, '2026-12-23'],
      ['e', 1, '2026-12-24'],
      ['f', 3, '2026-12-21'],
      ['g', 1, '2026-12-25'],
    ].map(([title, postponeCount, originalDate]) => task({ title, postponeCount, originalDate } as Partial<ReviewTask>));

    expect(postponed(tasks).map((p) => p.title)).toEqual(['f', 'b', 'd', 'c', 'a']);
  });

  it('标题去掉前缀，给出编号、日期、次数和是否已打勾', () => {
    const run = task({ title: '[2026-12-25未完成]跑步', periodStart: TODAY, originalDate: '2026-12-25', postponeCount: 2, status: 2 });

    expect(postponed([run])).toEqual([{ id: run.id, title: '跑步', date: '2026-12-25', postponeCount: 2, done: true }]);
  });

  it.each([
    ['前缀里的日期更早（开始记延期之前就被挪过）', '[2026-12-24未完成]跑步', '2026-12-25', '2026-12-24'],
    ['前缀里的日期更晚（先在聊天里推后，再被夜间挪走）', '[2026-12-22未完成]跑步', '2026-12-20', '2026-12-20'],
  ])('%s：取早的那个', (_name, title, originalDate, date) => {
    expect(postponed([task({ title, originalDate, postponeCount: 1 })])[0].date).toBe(date);
  });

  it('没延期过的不列，哪怕不足 5 条', () => {
    expect(postponed([task(), task({ status: 2 })])).toEqual([]);
  });

  it('原定的日子还没到、也没打勾的不列', () => {
    expect(postponed([task({ periodStart: '2026-12-31', originalDate: '2026-12-30', postponeCount: 1 })])).toEqual([]);
  });
});

describe('buildReviewGoals：这个月到期的目标', () => {
  const goal = (over: Partial<ReviewGoalTask> = {}): ReviewGoalTask => ({
    id: String(nextId++),
    title: '目标',
    level: 2,
    periodStart: '2026-12-01',
    periodEnd: '2026-12-31',
    status: 1,
    outcomeNote: null,
    autoSplit: null,
    ...over,
  });

  it('四种结果：达成、没做到、到期没说结果的还没确认、今天和以后到期的进行中', () => {
    const goals = [
      goal({ status: 2 }),
      goal({ status: 4 }),
      goal({ periodEnd: '2026-12-26' }),
      goal({ periodEnd: TODAY }),
      goal({ periodEnd: '2026-12-31' }),
    ];

    const result = buildReviewGoals(goals, TODAY);

    expect(result.goals.map((g) => g.outcome)).toEqual(['achieved', 'missed', 'unconfirmed', 'ongoing', 'ongoing']);
    expect(result.goalCounts).toEqual({ total: 5, achieved: 1, unconfirmed: 1 });
  });

  it('给出编号、标题、层级、起止日期；只有没做到的带原因', () => {
    const missed = goal({ title: '跑步', level: 3, periodStart: '2026-12-07', periodEnd: '2026-12-13', status: 4, outcomeNote: '加班太多' });
    const done = goal({ status: 2, outcomeNote: '不该带出来' });

    expect(buildReviewGoals([missed, done], TODAY).goals).toEqual([
      { id: missed.id, title: '跑步', level: 3, periodStart: '2026-12-07', periodEnd: '2026-12-13', outcome: 'missed', note: '加班太多', split: true, practices: 0 },
      { id: done.id, title: '目标', level: 2, periodStart: '2026-12-01', periodEnd: '2026-12-31', outcome: 'achieved', note: null, split: true, practices: 0 },
    ]);
  });

  it('超过 20 个只列前 20 个，计数包括没列出的', () => {
    const goals = [
      ...Array.from({ length: 7 }, () => goal({ status: 2 })),
      ...Array.from({ length: 13 }, () => goal()),
      ...Array.from({ length: 2 }, () => goal({ status: 2 })),
      ...Array.from({ length: 3 }, () => goal({ periodEnd: '2026-12-20' })),
    ];

    const result = buildReviewGoals(goals, TODAY);

    expect(result.goals.map((g) => g.id)).toEqual(goals.slice(0, 20).map((g) => g.id));
    expect(result.goalCounts).toEqual({ total: 25, achieved: 9, unconfirmed: 3 });
  });

  it('不拆的目标写明；照计划排的带上记没做到会删掉几次练习', () => {
    const plain = goal({ autoSplit: false });
    const planned = goal({ autoSplit: true });

    const { goals } = buildReviewGoals([plain, planned], TODAY, new Map([[planned.id, 3]]));

    expect(goals.map((g) => [g.split, g.practices])).toEqual([[false, 0], [true, 3]]);
  });

  it('没有目标：列表为空，三个数都是 0', () => {
    expect(buildReviewGoals([], TODAY)).toEqual({ goals: [], goalCounts: { total: 0, achieved: 0, unconfirmed: 0 } });
  });
});
