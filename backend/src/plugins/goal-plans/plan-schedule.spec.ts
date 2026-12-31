import { describe, expect, it } from 'vitest';
import { addDays, clockText, overlaps, toMinutes, weekdayOf } from '../../common/clock.util';
import type { Slot } from '../../common/clock.util';
import { dailyHours, daysFor, defaultDays, endByUser, layOut, pickTime, planEndDate, planWeeks, rotate } from './plan-schedule';
import type { PlanDays, PlanWindow } from './plan-schedule';
import type { GoalPlanPractice, GoalPlanStage } from './plan-file';
import type { PracticePlan } from './practice-plan';

const practice = (title: string, timesPerWeek: number, minutes = 20): GoalPlanPractice =>
  ({ code: title, title, minutes, timesPerWeek, howTo: '' });
const stage = (name: string, weeks: number, ...practices: GoalPlanPractice[]): GoalPlanStage =>
  ({ name, weeks, outcome: '', practices, links: [] });
const planOf = (...stages: GoalPlanStage[]): PracticePlan => ({ id: 'u-pushups1', language: 'zh', name: '俯卧撑', stages });

const PUSHUPS = planOf(
  stage('打基础', 4, practice('跪姿俯卧撑', 3)), stage('上强度', 4, practice('标准俯卧撑', 3)), stage('冲目标', 4, practice('递增组', 3)),
);
// 第二段每周多一次
const MORE = planOf(PUSHUPS.stages[0], stage('上强度', 4, practice('标准俯卧撑', 4)), PUSHUPS.stages[2]);

const HOURS = { sleepStartTime: '23:00:00', sleepEndTime: '07:00:00', workStartTime: '09:00:00', workEndTime: '18:00:00' };
const at = (from: string, to: string): Slot => ({ start: toMinutes(from)!, end: toMinutes(to)! });
// 2026-12-30 是星期三
const windowOf = (over: Partial<PlanWindow> = {}): PlanWindow => ({
  from: '2026-12-30', to: '2027-01-28', today: '2026-12-30', clock: toMinutes('14:00'), busy: new Map(), hours: dailyHours(HOURS), ...over,
});
const dinner = (...dates: string[]) => new Map(dates.map((d) => [d, [at('19:00', '20:30')]]));

/** 没说日子、时间的：先定时间，再排 */
function start(over: Partial<PlanWindow> = {}, said: { days?: number[]; time?: string } = {}, plan = PUSHUPS) {
  const w = windowOf(over);
  const days = said.days ?? defaultDays(plan.stages[0]), byUser = said.days !== undefined;
  const time = said.time ?? pickTime(plan.stages, { days, byUser }, w);
  return time === null ? null : { time, ...layOut(plan, 1, { days, byUser, time }, null, w) };
}
const weekdays = (sessions: Array<{ date: string }>) => [...new Set(sessions.map((s) => weekdayOf(s.date)))].sort().join('');
const MWF: PlanDays = { days: [1, 3, 5], byUser: false, time: '19:30' };

describe('没说日子和时间', () => {
  it('周一、三、五 19:30，先排 13 次，第一次就是今天', () => {
    const r = start()!;
    expect(r.time).toBe('19:30');
    expect(r.day1).toBe('2026-12-30');
    expect(planEndDate('2026-12-30', planWeeks(PUSHUPS, 1))).toBe('2027-03-23');
    expect(r.sessions).toHaveLength(13);
    expect(r.sessions[0]).toMatchObject({ date: '2026-12-30', start: at('19:30', '19:50').start, end: at('19:30', '19:50').end, stageIndex: 0 });
    expect(weekdays(r.sessions)).toBe('135');
    expect(r.moved).toEqual([]);
  });

  it('今天的钟点已经过了：从下一个说好的日子开始', () => {
    expect(start({ clock: toMinutes('21:00') })!.day1).toBe('2027-01-01');
  });

  it('偶尔一晚有事不换钟点，只有那一次往后挪', () => {
    const r = start({ busy: dinner('2027-01-06') })!;
    expect(r.time).toBe('19:30');
    expect(r.moved).toEqual([{ date: '2027-01-06', to: toMinutes('20:30') }]);
  });

  it('四分之一以上的晚上都有事：整个换到没事的钟点', () => {
    expect(start({ busy: dinner('2026-12-30', '2027-01-01', '2027-01-04', '2027-01-06') })!.time).toBe('20:30');
  });

  it('第二份计划避开第一份', () => {
    const busy = new Map(start()!.sessions.map((s) => [s.date, [{ start: s.start, end: s.end }]]));
    expect(start({ busy })!.time).toBe('20:00');
  });

  it.each([
    ['上夜班的人', { sleepStartTime: '08:00', sleepEndTime: '16:00', workStartTime: '22:00', workEndTime: '06:00' }, '07:30'],
    ['下班就要睡的人', { ...HOURS, sleepStartTime: '19:00', sleepEndTime: '05:00' }, '05:00'],
    ['零点以后才睡的人', { ...HOURS, sleepStartTime: '01:00', sleepEndTime: '08:00' }, '19:30'],
  ])('%s', (_, hours, time) => {
    expect(start({ hours: dailyHours(hours) })!.time).toBe(time);
  });

  it('后面的段更长：按最长的那次挑钟点，不会练到睡觉时间去', () => {
    const longer = planOf(stage('打基础', 4, practice('短的', 3, 20)), stage('上强度', 4, practice('长的', 3, 40)));
    expect(start({ hours: dailyHours({ ...HOURS, workEndTime: '21:00' }) }, {}, longer)!.time).toBe('07:00');
    expect(start({ hours: dailyHours({ sleepStartTime: '01:00', sleepEndTime: '09:00', workStartTime: '14:00', workEndTime: '22:00' }) }, {}, longer)!.time).toBe('09:00');
  });

  it('不上班的人把开始和结束设成同一个时间：当作不上班', () => {
    expect(start({ hours: dailyHours({ ...HOURS, workStartTime: '09:00', workEndTime: '09:00' }) })!.time).toBe('10:30');
  });

  it('一个合适的钟点都没有：不硬排，交给秘书去问', () => {
    expect(start({ hours: dailyHours({ ...HOURS, workStartTime: '07:00', workEndTime: '23:00' }) })).toBeNull();
  });
});

describe('哪几天', () => {
  it.each([[1, '6'], [2, '36'], [3, '135'], [4, '1356'], [5, '12345'], [6, '123456'], [7, '1234567']])('没说哪几天，每周 %i 次', (times, days) => {
    expect(defaultDays(stage('x', 1, practice('甲', times))).join('')).toBe(days);
  });

  it('次数变了：尽量隔开地加、挑；用户自己说的日子不往外加', () => {
    expect(daysFor([1, 3, 5], 4, false)).toEqual([1, 3, 5, 6]);
    expect(daysFor([2, 4, 6], 4, false)).toEqual([1, 2, 4, 6]);
    expect(daysFor([1, 2, 3, 4, 5], 3, false)).toEqual([1, 3, 5]);
    expect(daysFor([1, 3, 5, 6], 3, true)).toEqual([1, 3, 5]);
    expect(daysFor([1, 3, 5], 4, true)).toEqual([1, 3, 5]);
  });

  it('用户只有周二、周四有空', () => {
    expect(weekdays(start({}, { days: [2, 4] })!.sessions)).toBe('24');
  });

  it('用户说了日子和时间', () => {
    const r = start({}, { days: [2, 4, 6], time: '07:00' })!;
    expect(weekdays(r.sessions)).toBe('246');
    expect(clockText(r.sessions[0].start)).toBe('07:00');
  });

  it('第二段多一次：系统定的日子加上周六，用户说的还是那几天', () => {
    const week5 = windowOf({ from: '2027-01-27', to: '2027-02-02' });
    expect(weekdays(layOut(MORE, 1, MWF, '2026-12-30', week5).sessions)).toBe('1356');
    expect(weekdays(layOut(MORE, 1, { ...MWF, byUser: true }, '2026-12-30', week5).sessions)).toBe('135');
  });
});

describe('几项练习轮着来', () => {
  const titles = (list: GoalPlanPractice[], slots: number) => rotate(list, slots).map((p) => p.title).join('');

  it('同一项尽量不挨着；日子不够先少次数最多的', () => {
    expect(titles([practice('模', 2), practice('回', 1)], 3)).toBe('模回模');
    expect(titles([practice('甲', 4), practice('乙', 2), practice('丙', 1)], 7)).toBe('甲乙甲乙甲丙甲');
    expect([...titles([practice('甲', 4), practice('乙', 2), practice('丙', 1)], 3)].sort().join('')).toBe('丙乙甲');
    expect(titles([practice('甲', 3)], 3)).toBe('甲甲甲');
    // 一样多时少靠后的：只剩一天，留下次数更多的那项
    expect(titles([practice('模', 2), practice('回', 1)], 1)).toBe('模');
    expect(titles([practice('甲', 1), practice('乙', 1), practice('丙', 1)], 2)).toBe('甲乙');
  });
});

describe('那天的钟点有事', () => {
  const only = (day: string, slot: Slot, time: string, over: Partial<PlanWindow> = {}) =>
    layOut(PUSHUPS, 1, { ...MWF, days: [weekdayOf(day)], time }, '2026-12-30', windowOf({ from: day, to: day, busy: new Map([[day, [slot]]]), ...over }));

  it('早上有事不挪到上班时间，周末不用避开', () => {
    expect(clockText(only('2027-01-06', at('07:00', '09:00'), '07:00').sessions[0].start)).toBe('18:00');
    expect(clockText(only('2027-01-09', at('07:00', '09:00'), '07:00').sessions[0].start)).toBe('09:00');
  });

  it('说好的钟点本来就在上班时间：可以挪到上班时间里别的空', () => {
    expect(clockText(only('2027-01-06', at('12:00', '13:00'), '12:30').sessions[0].start)).toBe('13:00');
  });

  it('晚上排满了：不压睡觉时间，这一次不排', () => {
    const r = only('2027-01-06', at('19:00', '23:00'), '19:30');
    expect(r.sessions).toEqual([]);
    expect(r.moved).toEqual([{ date: '2027-01-06', to: null }]);
  });

  it('首尾相接不算有事', () => {
    expect(only('2027-01-06', at('19:00', '19:30'), '19:30').moved).toEqual([]);
  });

  it('练到零点以后的不排', () => {
    expect(only('2027-01-06', at('01:00', '02:00'), '23:50').sessions).toEqual([]);
  });

  it('当天已经有这份计划的练习：不再排一次', () => {
    const r = layOut(PUSHUPS, 1, MWF, '2026-12-30', windowOf({ from: '2027-01-06', to: '2027-01-08', taken: new Set(['2027-01-06']) }));
    expect(r.sessions.map((s) => s.date)).toEqual(['2027-01-08']);
  });
});

describe('接着排', () => {
  const night = (from: string, to: string, over: Partial<PlanWindow> = {}) =>
    layOut(PUSHUPS, 1, MWF, '2026-12-30', windowOf({ today: '2026-12-31', clock: 0, from, to, ...over })).sessions;

  it('第二天夜里多出的那天，已经跨进第二段', () => {
    expect(night('2027-01-29', '2027-01-30').map((s) => [s.date, clockText(s.start), s.practice.title, s.stageIndex]))
      .toEqual([['2027-01-29', '19:30', '标准俯卧撑', 1]]);
  });

  it('全部周数排完就停', () => {
    expect(night('2027-03-20', '2027-04-20').map((s) => s.date)).toEqual(['2027-03-22']);
  });

  it('第 1 天还没到就改日子：第 1 天之前不排', () => {
    const r = layOut(PUSHUPS, 1, { days: [2, 4, 6], byUser: true, time: '19:30' }, '2027-01-01', windowOf({ from: '2026-12-31', today: '2026-12-31' }));
    expect(r.sessions[0].date).toBe('2027-01-02');
    expect(r.day1).toBe('2027-01-01');
  });

  it('用户自己改过的最后一天认得出来', () => {
    const goal = (periodEnd: string) => ({ periodEnd, planStartedOn: '2026-12-30', planSchedule: { weeks: 12 } });
    expect(endByUser(goal('2027-03-23'))).toBeNull();
    expect(endByUser(goal('2027-02-28'))).toBe('2027-02-28');
  });

  it('从第二段重新开始：那天是新的第 1 天', () => {
    const r = layOut(PUSHUPS, 2, MWF, null, windowOf({ from: '2027-01-20', to: '2027-02-18', today: '2027-01-20', clock: 720 }));
    expect(r.day1).toBe('2027-01-20');
    expect(r.sessions[0].stageIndex).toBe(1);
    expect(planEndDate(r.day1!, planWeeks(PUSHUPS, 2))).toBe('2027-03-16');
  });
});

// 随机的计划、作息和安排各来一遍，查几条不管怎样都要成立的
it('随便什么日程：不压已有安排和睡觉时间，一天最多一次，一周不超过计划的次数', () => {
  let seed = 7;
  const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  for (let round = 0; round < 400; round++) {
    const stages = Array.from({ length: 1 + rnd(3) }, (_, i) => {
      const first = 1 + rnd(5), second = rnd(8 - first);
      return stage(`第${i}段`, 1 + rnd(5), practice(`甲${i}`, first, 5 + rnd(24) * 5), ...(second > 0 ? [practice(`乙${i}`, second, 5 + rnd(24) * 5)] : []));
    });
    const plan = planOf(...stages);
    const hours = dailyHours({
      sleepStartTime: clockText(rnd(48) * 30), sleepEndTime: clockText(rnd(48) * 30), workStartTime: clockText(rnd(48) * 30), workEndTime: clockText(rnd(48) * 30),
    });
    const busy = new Map(Array.from({ length: 30 }, (_, i) => [
      addDays('2026-12-30', i), Array.from({ length: rnd(4) }, () => { const s = rnd(46) * 30; return { start: s, end: Math.min(1440, s + 30 + rnd(6) * 30) }; }),
    ]));
    const w = windowOf({ busy, hours });
    const days = daysFor([1, 3, 5], Math.min(7, stages[0].practices.reduce((n, p) => n + p.timesPerWeek, 0)), false);
    const time = pickTime(stages, { days, byUser: false }, w);
    if (time === null) continue;
    const { sessions, day1 } = layOut(plan, 1, { days, byUser: false, time }, null, w);
    const perWeek = new Map<string, number>();
    for (const s of sessions) {
      expect(overlaps(busy.get(s.date) ?? [], s.start, s.end)).toBe(false);
      expect(s.end).toBeLessThanOrEqual(1440);
      expect(overlaps(hours.sleep, s.start, s.end)).toBe(false);
      const week = `${Math.floor((Date.parse(s.date) - Date.parse(day1!)) / 86_400_000 / 7)}/${s.practice.title}`;
      perWeek.set(week, (perWeek.get(week) ?? 0) + 1);
      expect(perWeek.get(week)).toBeLessThanOrEqual(s.practice.timesPerWeek);
    }
    expect(new Set(sessions.map((s) => s.date)).size).toBe(sessions.length);
  }
});
