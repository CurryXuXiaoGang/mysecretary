// 复盘页按层级列目标：本级目标带着算在它里面的下一级，跳级的收着，下一级里没出现过的单列
import type { Task } from './entities/task.entity';
import { bySize, GOAL_LEVELS, goalRank } from './goal-levels';
import { type GoalOutcome, MAX_GOALS, type ReviewGoal, type ReviewGoalTask, toReviewGoal } from './monthly-review';
import { type Period, periodOfDate, type ReviewView, VIEW_RANK } from './review-period';

export type TreeSource = ReviewGoalTask & Pick<Task, 'parentId' | 'goalIds'>;

export interface GoalChild {
  id: string;
  title: string;
  level: number;
  outcome: GoalOutcome;
  /** 点它跳到哪一期 */
  period: string;
  periodEnd: string;
}

export type TreeGoal = ReviewGoal & { upper: { id: string; title: string } | null; children: GoalChild[]; skipped: GoalChild[] };

export interface GoalTree {
  level: number;
  goals: TreeGoal[];
  total: number;
  achieved: number;
  unconfirmed: number;
  standalone: TreeGoal[];
  standaloneTotal: number;
}

const VIEW_OF_RANK: Record<number, ReviewView> = { 1: 'week', 2: 'month', 3: 'quarter', 4: 'year' };

/** 算在哪个更大的目标里；goals 只放没取消的目标。以前用 parent_id 挂的也认。级别得更大，所以绕不成圈 */
export function upperIdOf(goal: Pick<TreeSource, 'level' | 'parentId' | 'goalIds'>, goals: Map<string, Pick<TreeSource, 'level'>>): string | null {
  const id = [...(goal.goalIds ?? []), goal.parentId].find((candidate) => {
    const upper = candidate ? goals.get(String(candidate)) : undefined;
    return upper !== undefined && goalRank(upper.level) > goalRank(goal.level);
  });
  return id ? String(id) : null;
}

const byDue = (a: TreeSource, b: TreeSource) => bySize(a, b) || a.periodEnd.localeCompare(b.periodEnd) || Number(a.id) - Number(b.id);

// 超过上限时，点过来的那个换掉最后一个
function shown(goals: TreeSource[], focus?: string): TreeSource[] {
  const first = goals.slice(0, MAX_GOALS);
  const wanted = goals.find((goal) => goal.id === focus);
  return wanted && !first.includes(wanted) ? [...first.slice(0, -1), wanted] : first;
}

/** all 是这个用户的目标，取消了的这里滤掉；practices 按目标编号给 */
export function buildGoalTree(all: TreeSource[], period: Period, today: string, practices: Map<string, number>, focus?: string): GoalTree {
  const rank = VIEW_RANK[period.view];
  const sorted = all.filter((goal) => goal.status !== 3).sort(byDue);
  const goals = new Map(sorted.map((goal) => [String(goal.id), goal]));
  const uppers = new Map(sorted.map((goal) => [goal, upperIdOf(goal, goals)]));
  const due = (size: number) => sorted.filter((goal) => goalRank(goal.level) === size && goal.periodEnd >= period.start && goal.periodEnd <= period.end);
  const review = (goal: TreeSource) => toReviewGoal(goal, today, practices.get(goal.id) ?? 0);

  const child = (goal: TreeSource): GoalChild => {
    const { id, title, level, outcome, periodEnd } = review(goal);
    return { id, title, level, outcome, period: periodOfDate(VIEW_OF_RANK[goalRank(level)], goal.periodEnd).key, periodEnd };
  };
  const card = (goal: TreeSource, withBox: boolean): TreeGoal => {
    const upper = goals.get(uppers.get(goal) as string);
    const inside = withBox ? sorted.filter((other) => uppers.get(other) === String(goal.id)) : [];
    // 里面的按到期先后排
    inside.sort((a, b) => a.periodEnd.localeCompare(b.periodEnd) || Number(a.id) - Number(b.id));
    return {
      ...review(goal),
      upper: upper ? { id: String(upper.id), title: upper.title } : null,
      children: inside.filter((other) => goalRank(other.level) === goalRank(goal.level) - 1).map(child),
      skipped: inside.filter((other) => goalRank(other.level) < goalRank(goal.level) - 1).sort(byDue).map(child),
    };
  };

  const own = due(rank);
  const cards = shown(own, focus).map((goal) => card(goal, true));
  const inCards = new Set(cards.flatMap((goal) => [...goal.children, ...goal.skipped]).map((row) => row.id));
  const lone = due(rank - 1).filter((goal) => !inCards.has(String(goal.id)));
  const outcomes = own.map((goal) => review(goal).outcome);
  return {
    level: GOAL_LEVELS[GOAL_LEVELS.length - rank],
    goals: cards,
    total: own.length,
    achieved: outcomes.filter((outcome) => outcome === 'achieved').length,
    unconfirmed: outcomes.filter((outcome) => outcome === 'unconfirmed').length,
    standalone: shown(lone, focus).map((goal) => card(goal, false)),
    standaloneTotal: lone.length,
  };
}
