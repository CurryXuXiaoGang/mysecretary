import type { Task } from './entities/task.entity';
import { isSplit } from './goal-levels';
import { splitOverduePrefix } from './overdue-title';

export type ReviewTask = Pick<Task, 'id' | 'title' | 'periodStart' | 'startTime' | 'status' | 'originalDate' | 'postponeCount'>;

export type ReviewGoalTask = Pick<Task, 'id' | 'title' | 'level' | 'periodStart' | 'periodEnd' | 'status' | 'outcomeNote' | 'autoSplit'>;

export type GoalOutcome = 'achieved' | 'missed' | 'unconfirmed' | 'ongoing';

export interface ReviewGoal {
  id: string;
  title: string;
  level: number;
  periodStart: string;
  periodEnd: string;
  outcome: GoalOutcome;
  note: string | null;
  split: boolean;
  /** 照计划排的目标记成没做到会一起删掉几次练习；别的目标是 0 */
  practices: number;
}

export interface ReviewGoals {
  goals: ReviewGoal[];
  goalCounts: { total: number; achieved: number; unconfirmed: number };
}

type Period = 'morning' | 'afternoon' | 'evening' | 'untimed';

interface Count {
  planned: number;
  done: number;
  percent: number | null;
}

interface PostponedTask {
  id: string;
  title: string;
  date: string;
  postponeCount: number;
  done: boolean;
}

export interface MonthlyReview extends Count {
  periods: Array<{ period: Period } & Count>;
  postponed: PostponedTask[];
}

const PERIODS: Period[] = ['morning', 'afternoon', 'evening', 'untimed'];
const MAX_POSTPONED = 5;
export const MAX_GOALS = 20;

const isDone = (task: ReviewTask) => task.status === 2;
const firstDate = (task: ReviewTask) => task.originalDate ?? task.periodStart;

function periodOf(startTime: string | null): Period {
  if (!startTime) return 'untimed';
  if (startTime < '12:00') return 'morning';
  return startTime < '18:00' ? 'afternoon' : 'evening';
}

// 百分比向下取整：没有全部打勾就不会显示 100%
function count(tasks: ReviewTask[]): Count {
  const done = tasks.filter(isDone).length;
  return { planned: tasks.length, done, percent: tasks.length ? Math.floor((done * 100) / tasks.length) : null };
}

// 2026-12-25 才开始记初定日期，更早挪过的任务只有标题前缀里留着最初的日期，所以取早的那个
function toPostponed(task: ReviewTask): PostponedTask {
  const { date, title } = splitOverduePrefix(task.title);
  const first = firstDate(task);
  return { id: task.id, title, date: date && date < first ? date : first, postponeCount: task.postponeCount, done: isDone(task) };
}

// tasks 是最初定在这一期、没有取消的日级任务。没打勾的等原定的日子过了才算，不然这一期过到一半时，后面的任务会把百分比压低
export function buildMonthlyReview(tasks: ReviewTask[], today: string): MonthlyReview {
  const counted = tasks.filter((task) => isDone(task) || firstDate(task) < today);
  return {
    ...count(counted),
    periods: PERIODS.map((period) => ({
      period,
      ...count(counted.filter((task) => periodOf(task.startTime) === period)),
    })).filter((group) => group.planned > 0),
    postponed: counted
      .filter((task) => task.postponeCount > 0)
      .map(toPostponed)
      .sort((a, b) => b.postponeCount - a.postponeCount || a.date.localeCompare(b.date))
      .slice(0, MAX_POSTPONED),
  };
}

// 用户没说过结果的不猜：过了到期日是还没确认，不算没做到
function outcomeOf(goal: ReviewGoalTask, today: string): GoalOutcome {
  if (goal.status === 2) return 'achieved';
  if (goal.status === 4) return 'missed';
  return goal.periodEnd < today ? 'unconfirmed' : 'ongoing';
}

export function toReviewGoal(goal: ReviewGoalTask, today: string, practices: number): ReviewGoal {
  const { id, title, level, periodStart, periodEnd } = goal;
  const outcome = outcomeOf(goal, today);
  const note = outcome === 'missed' ? goal.outcomeNote : null;
  return { id, title, level, periodStart, periodEnd, outcome, note, split: isSplit(goal), practices };
}

// goals 是这一期到期、没有取消的目标，顺序已经排好；practices 按目标编号给。计数在截断之前算，包括没列出的
export function buildReviewGoals(goals: ReviewGoalTask[], today: string, practices = new Map<string, number>()): ReviewGoals {
  const all = goals.map((goal) => toReviewGoal(goal, today, practices.get(goal.id) ?? 0));
  const countOf = (outcome: GoalOutcome) => all.filter((goal) => goal.outcome === outcome).length;
  return {
    goals: all.slice(0, MAX_GOALS),
    goalCounts: { total: all.length, achieved: countOf('achieved'), unconfirmed: countOf('unconfirmed') },
  };
}
