// 练习排在哪几天、几点（规格 plugin/goal-plans「哪几天几点由系统算」）。都是纯函数，聊天、夜间排期和新建插件的样子用同一份
import { addDays, clockText, daysBetween, overlaps, toMinutes, weekdayOf } from '../../common/clock.util';
import type { Slot } from '../../common/clock.util';
import type { User } from '../../users/entities/user.entity';
import type { GoalPlanPractice, GoalPlanStage } from './plan-file';
import type { PracticePlan } from './practice-plan';

/** 说好的日子和时间。days 从小到大，1 是周一；byUser：是用户自己说的，后面的段次数再多也不往外加；time 是 HH:MM */
export interface PlanDays { days: number[]; byUser: boolean; time: string }

/** 一天里睡觉、上班的时段，跨零点的拆成两截；bedEnd、workEnd 是几点起床、几点下班 */
export interface DailyHours { sleep: Slot[]; work: Slot[]; bedEnd: number; workEnd: number }

export interface PlanWindow {
  /** 要排的日子，都含 */
  from: string;
  to: string;
  /** 用户时区的今天和现在几点：今天已经过了的钟点不排 */
  today: string;
  clock: number;
  busy: ReadonlyMap<string, readonly Slot[]>;
  hours: DailyHours;
  /** 这些日子已经有这份计划的练习，不再排 */
  taken?: ReadonlySet<string>;
}

export interface Session { date: string; start: number; end: number; stageIndex: number; practice: GoalPlanPractice }

/** moved 里 to 是改到几点，null 是那天排不下 */
export interface Layout { day1: string | null; sessions: Session[]; moved: Array<{ date: string; to: number | null }> }

const DAY_END = 1440;
const STEP = 30;
/** 没说几点时，从下班后这么久开始找 */
const AFTER_WORK = 90;
const DEFAULT_DAYS: Record<number, number[]> = {
  1: [6], 2: [3, 6], 3: [1, 3, 5], 4: [1, 3, 5, 6], 5: [1, 2, 3, 4, 5], 6: [1, 2, 3, 4, 5, 6], 7: [1, 2, 3, 4, 5, 6, 7],
};

export const timesPerWeek = (stage: GoalPlanStage): number => stage.practices.reduce((n, p) => n + p.timesPerWeek, 0);
export const planWeeks = (plan: PracticePlan, startStage: number): number =>
  plan.stages.slice(startStage - 1).reduce((n, s) => n + s.weeks, 0);
export const planEndDate = (day1: string, weeks: number): string => addDays(day1, weeks * 7 - 1);
export const defaultDays = (stage: GoalPlanStage): number[] => DEFAULT_DAYS[timesPerWeek(stage)];
/** 目标的最后一天和按计划算出来的不一样，就是用户自己改过的；没改过是 null */
export const endByUser = (goal: { periodEnd: string; planStartedOn: string; planSchedule: { weeks: number } }): string | null =>
  (goal.periodEnd === planEndDate(goal.planStartedOn, goal.planSchedule.weeks) ? null : goal.periodEnd);

export function dailyHours(user: Pick<User, 'sleepStartTime' | 'sleepEndTime' | 'workStartTime' | 'workEndTime'>): DailyHours {
  const spans = (from: string, to: string): Slot[] => {
    const start = toMinutes(from) ?? 0, end = toMinutes(to) ?? 0;
    // 开始和结束一样的，是没有这一段（不上班的人会这样设）
    if (start === end) return [];
    return (start < end ? [{ start, end }] : [{ start, end: DAY_END }, { start: 0, end }]).filter((s) => s.start < s.end);
  };
  return {
    sleep: spans(user.sleepStartTime, user.sleepEndTime), work: spans(user.workStartTime, user.workEndTime),
    bedEnd: toMinutes(user.sleepEndTime) ?? 0, workEnd: toMinutes(user.workEndTime) ?? 0,
  };
}

const pickN = (pool: number[], n: number): number[][] =>
  (n === 0 ? [[]] : pool.flatMap((x, i) => pickN(pool.slice(i + 1), n - 1).map((rest) => [x, ...rest])));
// 一周里相邻两次隔几天，从小到大：先比最挤的那个，隔得越开越好
const gaps = (days: number[]) => days.map((d, i) => (i ? d - days[i - 1] : d + 7 - days[days.length - 1])).sort((a, b) => a - b);

/** 一周 times 次时用哪几天：说好的日子少了就加、多了就挑，都尽量隔开；用户自己说的日子不往外加 */
export function daysFor(agreed: number[], times: number, byUser: boolean): number[] {
  if (times === agreed.length || (byUser && times > agreed.length)) return agreed;
  const rest = [1, 2, 3, 4, 5, 6, 7].filter((d) => !agreed.includes(d));
  const choices = times < agreed.length ? pickN(agreed, times) : pickN(rest, times - agreed.length).map((more) => [...agreed, ...more].sort());
  return choices.reduce((best, days) => {
    const a = gaps(days), b = gaps(best), i = a.findIndex((gap, k) => gap !== b[k]);
    return i >= 0 && a[i] > b[i] ? days : best;
  });
}

/** 一段里几项练习轮着来，同一项尽量不挨着；日子不够时先少次数最多的那项 */
export function rotate(practices: GoalPlanPractice[], slots: number): GoalPlanPractice[] {
  const left = practices.map((p) => p.timesPerWeek);
  // 剩得最多的那项，一样多取靠前的；skip 之外都没剩时是 -1
  const most = (skip: number) => left.reduce((best, n, i) => (i !== skip && n > 0 && (best < 0 || n > left[best]) ? i : best), -1);
  // 一样多时少靠后的，留下排在前面的
  for (let extra = left.reduce((a, b) => a + b, 0) - slots; extra > 0; extra--) left[left.lastIndexOf(Math.max(...left))]--;
  const order: GoalPlanPractice[] = [];
  let last = -1;
  while (order.length < slots) {
    const next = most(last);
    if (next >= 0) last = next;
    left[last]--;
    order.push(practices[last]);
  }
  return order;
}

/**
 * 没说几点：从下班后一个半小时起，每半小时看一个，取撞上已有安排不到四分之一的最早一个；都撞得更多就取撞得最少的。没有合适的是 null。
 * stages 从起步那一段开始：日子看第一段，时长看最长的那次，后面的段才不会练到睡觉时间去
 */
export function pickTime(stages: GoalPlanStage[], agreed: Omit<PlanDays, 'time'>, w: PlanWindow): string | null {
  const { sleep, work, bedEnd, workEnd } = w.hours;
  const length = Math.max(...stages.flatMap((s) => s.practices.map((p) => p.minutes)));
  const days = daysFor(agreed.days, timesPerWeek(stages[0]), agreed.byUser);
  const dates: string[] = [];
  for (let d = w.from; d <= w.to; d = addDays(d, 1)) if (days.includes(weekdayOf(d))) dates.push(d);
  const from = (first: number) => {
    const list: number[] = [];
    for (let m = first; m + length <= DAY_END; m += STEP) if (!overlaps(sleep, m, m + length) && !overlaps(work, m, m + length)) list.push(m);
    return list;
  };
  const evening = from(workEnd + AFTER_WORK);
  const options = evening.length > 0 ? evening : from(bedEnd);
  if (options.length === 0) return null;
  const clashes = options.map((m) => dates.filter((d) => overlaps(w.busy.get(d) ?? [], m, m + length)).length);
  const fine = clashes.findIndex((n) => n * 4 < dates.length);
  return clockText(options[fine >= 0 ? fine : clashes.indexOf(Math.min(...clashes))]);
}

/** 当天放在几点：说好的钟点没事就用它；有事往后找第一个放得下的空，不压睡觉、周一到周五不进上班时间。放不下是 null */
function placeOn(date: string, start: number, length: number, w: PlanWindow): number | null {
  const busy = w.busy.get(date) ?? [];
  const fits = (m: number) => m + length <= DAY_END && !overlaps(busy, m, m + length);
  if (fits(start)) return start;
  // 说好的钟点本来就在上班时间里的，往后挪也可以在上班时间里
  const avoidWork = weekdayOf(date) <= 5 && !overlaps(w.hours.work, start, start + length);
  const off = [...w.hours.sleep, ...(avoidWork ? w.hours.work : [])];
  return [...busy, ...off].map((s) => s.end).filter((m) => m > start).sort((a, b) => a - b)
    .find((m) => fits(m) && !overlaps(off, m, m + length)) ?? null;
}

/** 从 w.from 排到 w.to。day1 是 null 时，第一个还没过钟点、又放得下的说好的日子就是第 1 天；之前放不下的那几天不算改动 */
export function layOut(plan: PracticePlan, startStage: number, agreed: PlanDays, day1: string | null, w: PlanWindow): Layout {
  const start = toMinutes(agreed.time)!;
  const sessions: Session[] = [], moved: Layout['moved'] = [];
  // 第 1 天还没到：在它之前不排
  for (let date = day1 !== null && day1 > w.from ? day1 : w.from; date <= w.to; date = addDays(date, 1)) {
    let week = day1 === null ? 0 : Math.floor(daysBetween(day1, date) / 7);
    const stageIndex = plan.stages.findIndex((s, i) => i >= startStage - 1 && (week -= s.weeks) < 0);
    if (stageIndex < 0) break;
    const stage = plan.stages[stageIndex];
    const days = daysFor(agreed.days, timesPerWeek(stage), agreed.byUser);
    const turn = days.indexOf(weekdayOf(date));
    if (turn < 0 || w.taken?.has(date) || (date === w.today && start <= w.clock)) continue;
    const practice = rotate(stage.practices, days.length)[turn];
    const at = placeOn(date, start, practice.minutes, w);
    if (at === null) {
      if (day1 !== null) moved.push({ date, to: null });
      continue;
    }
    if (at !== start) moved.push({ date, to: at });
    day1 ??= date;
    sessions.push({ date, start: at, end: at + practice.minutes, stageIndex, practice });
  }
  return { day1, sessions, moved };
}
