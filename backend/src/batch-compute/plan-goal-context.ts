import type { GoalPlan } from '../plugins/goal-plans/plan-file';
import { planDayPosition } from '../plugins/goal-plans/plan-tasks';

export interface PlanDay {
  date: string;
  planWeek: number;
  stageIndex: number;
  weekStart: string;
  weekEnd: string;
}

export interface PlanGoalContext {
  goalId: string;
  plan: GoalPlan;
  startStage: number;
  startedOn: string;
  /** 窗口里 kind==='active' 的每一天，按日期升序 */
  days: PlanDay[];
  /** 窗口起点已在方案结束之后 */
  ended: boolean;
  /** 这个目标已有的、记着练习代号的日级子任务（不论来源和状态），日期从 days[0].weekStart 到窗口结束 */
  existingPractices: Array<{ date: string; practice: string }>;
}

function datesInRange(start: string, end: string): string[] {
  const startMs = Date.UTC(+start.slice(0, 4), +start.slice(5, 7) - 1, +start.slice(8, 10));
  const endMs = Date.UTC(+end.slice(0, 4), +end.slice(5, 7) - 1, +end.slice(8, 10));
  const result: string[] = [];
  for (let ms = startMs; ms <= endMs; ms += 86400000) {
    result.push(new Date(ms).toISOString().slice(0, 10));
  }
  return result;
}

/** 窗口 [windowStart, windowEnd] 里方案处于 active 的每一天，以及窗口起点是否已在方案结束之后。日期只用 Date.UTC 按 YYYY-MM-DD 计算。 */
export function planWindow(
  plan: GoalPlan,
  startStage: number,
  startedOn: string,
  windowStart: string,
  windowEnd: string,
): { days: PlanDay[]; ended: boolean } {
  const ended = planDayPosition(plan, startStage, startedOn, windowStart).kind === 'ended';
  const days: PlanDay[] = datesInRange(windowStart, windowEnd).flatMap((date) => {
    const pos = planDayPosition(plan, startStage, startedOn, date);
    if (pos.kind !== 'active') return [];
    return [{ date, planWeek: pos.planWeek, stageIndex: pos.stageIndex, weekStart: pos.weekStart, weekEnd: pos.weekEnd }];
  });
  return { days, ended };
}

/** existingPractices 里练习代号为 practice、日期在 [weekStart, weekEnd]（含两端）的条数 */
export function practiceCountInWeek(
  ctx: Pick<PlanGoalContext, 'existingPractices'>,
  practice: string,
  weekStart: string,
  weekEnd: string,
): number {
  return ctx.existingPractices.filter(
    (ep) => ep.practice === practice && ep.date >= weekStart && ep.date <= weekEnd,
  ).length;
}
