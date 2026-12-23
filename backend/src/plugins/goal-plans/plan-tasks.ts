import type { GoalPlan, GoalPlanStage, GoalPlanPractice } from './plan-file';

export interface PracticeRef {
  stageIndex: number; // 0-based
  stage: GoalPlanStage;
  practice: GoalPlanPractice;
}

export function findPractice(plan: GoalPlan, code: string): PracticeRef | null {
  for (let i = 0; i < plan.stages.length; i++) {
    const stage = plan.stages[i];
    for (const practice of stage.practices) {
      if (practice.code === code) return { stageIndex: i, stage, practice };
    }
  }
  return null;
}

export interface PracticeTaskFields {
  title: string;
  estimatedDurationMin: number;
  description: string;
  planPractice: string;
}

export function practiceTaskFields(plan: GoalPlan, code: string): PracticeTaskFields | null {
  const ref = findPractice(plan, code);
  if (!ref) return null;
  const { stage, practice } = ref;

  const sourceRow =
    plan.language === 'zh'
      ? `来源：《${plan.name}》· ${stage.name}`
      : `Source: ${plan.name} · ${stage.name}`;

  let description: string;
  if (stage.links.length > 0) {
    const linkLines = stage.links.map(l => `${l.label} ${l.url}`).join('\n');
    description = `${practice.howTo}\n${linkLines}\n${sourceRow}`;
  } else {
    description = `${practice.howTo}\n${sourceRow}`;
  }

  return {
    title: practice.title,
    estimatedDurationMin: practice.minutes,
    description,
    planPractice: practice.code,
  };
}

export type PlanDayPosition =
  | { kind: 'before' }
  | { kind: 'ended' }
  | { kind: 'active'; planWeek: number; stageIndex: number; weekStart: string; weekEnd: string };

/** YYYY-MM-DD → UTC 午夜的毫秒数 */
function toMs(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

/** UTC 毫秒 → YYYY-MM-DD */
function toDate(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function totalPlanWeeks(plan: GoalPlan, startStage: number): number {
  return plan.stages.slice(startStage - 1).reduce((s, st) => s + st.weeks, 0);
}

export function planEndDate(plan: GoalPlan, startStage: number, startedOn: string): string {
  const totalWeeks = totalPlanWeeks(plan, startStage);
  const startMs = toMs(startedOn);
  const endMs = startMs + totalWeeks * 7 * 24 * 60 * 60 * 1000 - 24 * 60 * 60 * 1000;
  return toDate(endMs);
}

export function planDayPosition(
  plan: GoalPlan, startStage: number, startedOn: string, date: string,
): PlanDayPosition {
  const startMs = toMs(startedOn);
  const dateMs = toMs(date);

  if (dateMs < startMs) return { kind: 'before' };

  const diffDays = Math.round((dateMs - startMs) / (24 * 60 * 60 * 1000));
  const planWeek = Math.floor(diffDays / 7) + 1;
  const totalWeeks = totalPlanWeeks(plan, startStage);

  if (planWeek > totalWeeks) return { kind: 'ended' };

  // 找出当前方案周属于哪个阶段（只计算从 startStage 起的阶段）
  let cumulativeWeeks = 0;
  for (let i = startStage - 1; i < plan.stages.length; i++) {
    cumulativeWeeks += plan.stages[i].weeks;
    if (planWeek <= cumulativeWeeks) {
      const weekStartMs = startMs + (planWeek - 1) * 7 * 24 * 60 * 60 * 1000;
      const weekEndMs = startMs + planWeek * 7 * 24 * 60 * 60 * 1000 - 24 * 60 * 60 * 1000;
      return {
        kind: 'active',
        planWeek,
        stageIndex: i,
        weekStart: toDate(weekStartMs),
        weekEnd: toDate(weekEndMs),
      };
    }
  }

  return { kind: 'ended' };
}
