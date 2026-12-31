import { describe, expect, it } from 'vitest';
import { toMinutes } from '../../common/clock.util';
import { validateChatCard } from '../plugin-output';
import { dailyHours, layOut } from './plan-schedule';
import type { PlanDays, PlanWindow } from './plan-schedule';
import { changedLines, planCard, planSay, doneSay } from './plan-summary';
import type { PlanOutline } from './plan-summary';
import type { PracticePlan } from './practice-plan';

const stages = (times: number[]) => times.map((n, i) => ({
  name: ['打基础', '上强度', '冲目标'][i], weeks: 4, outcome: '', links: [],
  practices: [{ code: `s${i}`, title: ['跪姿俯卧撑', '标准俯卧撑', '递增组'][i], minutes: 20, timesPerWeek: n, howTo: '' }],
}));
const planOf = (...times: number[]): PracticePlan => ({ id: 'u-pushups1', language: 'zh', name: '俯卧撑', stages: stages(times) });
const hours = dailyHours({ sleepStartTime: '23:00', sleepEndTime: '07:00', workStartTime: '09:00', workEndTime: '18:00' });
const at = (from: string, to: string) => ({ start: toMinutes(from)!, end: toMinutes(to)! });

// 2026-12-30 星期三，白天说的
function outline(over: Partial<PlanOutline> = {}, busy: PlanWindow['busy'] = new Map(), agreed: PlanDays = { days: [1, 3, 5], byUser: false, time: '19:30' }): PlanOutline {
  const plan = over.plan ?? planOf(3, 3, 3), today = over.today ?? '2026-12-30';
  const layout = layOut(plan, over.startStage ?? 1, agreed, over.kind === 'change' || over.kind === 'again' ? '2026-12-30' : null,
    { from: today, to: '2027-01-28', today, clock: toMinutes('14:00')!, busy, hours });
  return { plan, startStage: 1, agreed, layout, today, kind: 'start', ...over };
}
const lines = (o: PlanOutline, language: 'zh' | 'en' = 'zh') =>
  validateChatCard(planCard(o, language)).blocks.map((b) => (b.type === 'text' || b.type === 'notice' ? b.text : b.type));

describe('第一次开始', () => {
  it('那句话和卡片，和规格里的例子一样', () => {
    expect(planSay(outline(), 'zh')).toBe('从"打基础"开始：跪姿俯卧撑，周一、周三、周五 19:30，每次 20 分钟。先排 30 天，共 13 次。这样排可以吗？');
    expect(lines(outline())).toEqual([
      '周一、周三、周五 19:30，每次 20 分钟', '从第 1 段"打基础"开始', '先排 30 天：13 次，第一次是今天', '一共 12 周，到 2027年3月23日',
    ]);
  });

  it('英文', () => {
    expect(planSay(outline(), 'en')).toBe('Start with "打基础": 跪姿俯卧撑, on Mon, Wed and Fri at 19:30, 20 min each. 13 in the first 30 days. Does this work?');
    expect(lines(outline(), 'en')).toEqual([
      'Practice on Mon, Wed and Fri at 19:30, 20 min each', 'Starts with part 1, "打基础"', 'First 30 days: 13, starting today', 'Weeks in all: 12, until Mar 23, 2027',
    ]);
    expect(lines(outline({}, new Map([['2027-01-06', [at('19:00', '20:30')]]])), 'en')[4]).toBe('Moved: Jan 6, now at 20:30 because of other plans');
  });

  it('改了时间的、排不下的逐条写；多于 5 条写总数', () => {
    const one = outline({}, new Map([['2027-01-06', [at('19:00', '20:30')]], ['2027-01-08', [at('19:00', '23:00')]]]));
    expect(lines(one).slice(4)).toEqual(['1月6日那次改到 20:30，那天已有安排\n1月8日排不下，这次不排']);
    const busy = new Map(['01-01', '01-04', '01-06', '01-08', '01-11', '01-13', '01-15'].map((d) => [`2027-${d}`, [at('19:00', '20:30')]]));
    const many = lines(outline({}, busy)).slice(4)[0].split('\n');
    expect(many).toHaveLength(6);
    expect(many[5]).toBe('还有 2 次也改了时间或排不下');
  });

  it('后面一段的日子不一样：写从第几周起是哪几天', () => {
    expect(lines(outline({ plan: planOf(3, 4, 3) }))).toContain('第 5 周起是周一、周三、周五、周六\n第 9 周起是周一、周三、周五');
  });

  it('每天、工作日写成一个词', () => {
    expect(planSay(outline({ plan: planOf(7, 7, 7) }, new Map(), { days: [1, 2, 3, 4, 5, 6, 7], byUser: false, time: '19:30' }), 'zh')).toContain('跪姿俯卧撑，每天 19:30，');
    expect(lines(outline({ plan: planOf(5, 5, 5) }, new Map(), { days: [1, 2, 3, 4, 5], byUser: false, time: '19:30' }))[0]).toBe('工作日 19:30，每次 20 分钟');
  });

  it('用户说的天数比计划多：写明从里面挑了哪几天', () => {
    const o = outline({}, new Map(), { days: [1, 2, 3, 4, 5], byUser: true, time: '07:00' });
    expect(lines(o)).toContain('这份计划每周 3 次，从你说的里面挑了周一、周三、周五');
    expect(lines(o, 'en')).toContain('The plan asks for 3 a week. From the days you gave, practice is on Mon, Wed and Fri');
  });

  it('只有后面的段次数更多：写明从第几周起', () => {
    const o = outline({ plan: planOf(3, 4, 5) }, new Map(), { days: [1, 3, 5], byUser: true, time: '19:30' });
    expect(lines(o)).toContain('第 5 周起计划每周 4–5 次，按你说的还是排 3 次');
  });

  it('只剩一天、有的练习排不上：只说真的会排的', () => {
    const plan = planOf(3, 3, 3);
    plan.stages[0].practices = [{ ...plan.stages[0].practices[0], title: '模拟', timesPerWeek: 2, minutes: 25 }, { ...plan.stages[0].practices[0], title: '回顾', timesPerWeek: 1, minutes: 40 }];
    const o = outline({ plan }, new Map(), { days: [6], byUser: true, time: '09:00' });
    expect(planSay(o, 'zh')).toContain('：模拟，周六 09:00，每次 25 分钟。');
  });

  it('用户只有两天有空：写明计划每周几次、按几次排', () => {
    const o = outline({}, new Map(), { days: [2, 4], byUser: true, time: '19:30' });
    expect(lines(o)).toContain('这份计划每周 3 次，按你说的排 2 次');
  });
});

describe('改时间、重新排', () => {
  it('只改时间', () => {
    const o = outline({ kind: 'change', today: '2027-01-08' }, new Map(), { days: [1, 3, 5], byUser: false, time: '07:00' });
    expect(planSay(o, 'zh')).toBe('改成周一、周三、周五 07:00，下一次是1月11日。这样改可以吗？');
    expect(lines(o)[1]).toBe('现在是第 1 段"打基础"');
    expect(lines(o)[2]).toBe('接下来排好 8 次，下一次是1月11日');
  });

  it('用户自己定过最后一天：卡片写那一天，那天以后才开始的段不提', () => {
    const o = outline({ kind: 'change', today: '2027-01-08', end: '2027-02-10', plan: planOf(3, 4, 3) });
    expect(lines(o)[3]).toBe('到你定的 2月10日 为止');
    expect(lines(o)[4]).toBe('第 5 周起是周一、周三、周五、周六');
  });

  it('英文改时间', () => {
    const o = outline({ kind: 'change', today: '2027-01-08' }, new Map(), { days: [1, 3, 5], byUser: false, time: '07:00' });
    expect(planSay(o, 'en')).toBe('Practice on Mon, Wed and Fri at 07:00 instead. The next one is Jan 11. Does this work?');
  });

  it('已经在练，又说开始或者重新排', () => {
    expect(planSay(outline({ kind: 'again', today: '2027-01-08' }), 'zh')).toBe('已经在练了，现在是第 1 段"打基础"，周一、周三、周五 19:30，下一次是今天。要按现在的计划重新排一遍吗？');
  });
});

describe('排好以后', () => {
  it.each([
    ['2026-12-30', '19:30', '排好了，第一次是今晚 19:30。'], ['2026-12-30', '15:00', '排好了，第一次是今天 15:00。'], ['2027-01-04', '19:30', '排好了，第一次是1月4日 19:30。'],
  ])('%s %s', (date, time, text) => {
    expect(doneSay({ date, start: toMinutes(time)! }, '2026-12-30', false, 'zh')).toBe(text);
  });

  it('和给他看的不一样的才说：新改的、改到别的钟点的、又不用改了的；多于 5 条写总数', () => {
    const { layout } = outline({}, new Map([
      ['2027-01-01', [at('19:00', '20:30')]], ['2027-01-04', [at('19:00', '21:00')]], ['2027-01-06', [at('19:00', '23:00')]], ['2027-01-08', [at('19:00', '23:00')]],
    ]));
    const start = { kind: 'start' as const, first: '2026-12-30' };
    const shown = { ...start, moved: [{ date: '2027-01-01', to: 1230 }, { date: '2027-01-04', to: 1230 }, { date: '2027-01-06', to: null }, { date: '2027-01-11', to: 1230 }] };
    expect(changedLines(shown, layout, '2026-12-30', 'zh')).toEqual(['1月4日那次改到 21:00，那天已有安排', '1月8日排不下，这次不排', '1月11日那次不用改了，还是 19:30']);
    expect(changedLines(shown, layout, '2026-12-30', 'en')[2]).toBe('Back to the usual time: Jan 11, 19:30');
    expect(changedLines({ ...start, moved: layout.moved }, layout, '2026-12-30', 'zh')).toEqual([]);

    const busy = new Map(['01-01', '01-04', '01-06', '01-08', '01-11', '01-13', '01-15'].map((d) => [`2027-${d}`, [at('19:00', '20:30')]]));
    expect(changedLines({ ...start, moved: [] }, outline({}, busy).layout, '2026-12-30', 'zh')[5]).toBe('还有 2 次也改了时间或排不下');
  });

  it('两次以上不用改了：合成一句写有几次，不一行一行列', () => {
    const { layout } = outline({}, new Map(), { days: [1, 3, 5], byUser: false, time: '07:00' });
    const shown = (...dates: string[]) => ({ kind: 'start' as const, first: '2027-01-01', moved: dates.map((date) => ({ date, to: 1080 })) });
    expect(changedLines(shown(...layout.sessions.map((s) => s.date)), layout, '2026-12-30', 'zh')).toEqual(['有 12 次不用改了，还是 07:00']);
    expect(changedLines(shown('2027-01-04', '2027-01-06'), layout, '2026-12-30', 'en')).toEqual(['2 are back to the usual time, 07:00']);
  });

  it('第一次换了一天的写在最前面；改时间的说成下一次；那天写过排不下的，不重复说', () => {
    const { layout } = outline({ today: '2026-12-31' });
    expect(changedLines({ kind: 'start', first: '2026-12-30', moved: [] }, layout, '2026-12-31', 'zh')).toEqual(['第一次从12月30日换到1月1日']);
    expect(changedLines({ kind: 'start', first: '2026-12-31', moved: [] }, layout, '2026-12-31', 'en')).toEqual(['The first one moved from today to Jan 1']);
    expect(changedLines({ kind: 'change', first: '2026-12-31', moved: [] }, layout, '2026-12-31', 'zh')).toEqual(['下一次从今天换到1月1日']);
    expect(changedLines({ kind: 'again', first: '2026-12-31', moved: [] }, layout, '2026-12-31', 'en')).toEqual(['The next one moved from today to Jan 1']);

    const full = outline({ kind: 'change' }, new Map([['2026-12-30', [at('19:00', '23:00')]]])).layout;
    expect(changedLines({ kind: 'change', first: '2026-12-30', moved: [] }, full, '2026-12-30', 'zh')).toEqual(['今天排不下，这次不排']);
  });

  it('英文和改时间', () => {
    expect(doneSay({ date: '2026-12-30', start: 1170 }, '2026-12-30', false, 'en')).toBe("You're all set. The first one is tonight at 19:30.");
    expect(doneSay({ date: '2027-01-11', start: 420 }, '2027-01-08', true, 'zh')).toBe('改好了，下一次是1月11日 07:00。');
  });
});
