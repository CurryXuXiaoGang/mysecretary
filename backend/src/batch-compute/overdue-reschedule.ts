import type { Task } from '../tasks/entities/task.entity';
import { toMinutes } from './manual-task-conflict';

// 回看：日期早于今天、但不早于今天往前数这么多天的未完成任务才重排
export const OVERDUE_LOOKBACK_DAYS = 7;
// 落点：从今天起连续这么多天（含今天）里找位置
export const OVERDUE_CANDIDATE_DAYS = 7;

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

type Overdueable = Pick<Task, 'status' | 'periodStart' | 'startTime' | 'planPractice'>;

const NO_START = Number.MAX_SAFE_INTEGER;

// 方案练习按方案周计数，挪过周界会干扰下一周的配额，所以不在这里选
export function selectOverdue<T extends Overdueable>(tasks: T[], today: string): T[] {
  const earliest = addDays(today, -OVERDUE_LOOKBACK_DAYS);
  const startOf = (task: T) => toMinutes(task.startTime) ?? NO_START;
  return tasks
    .filter((task) => task.status === 1 && !task.planPractice && task.periodStart < today && task.periodStart >= earliest)
    .sort((a, b) => (a.periodStart === b.periodStart ? startOf(a) - startOf(b) : a.periodStart < b.periodStart ? -1 : 1));
}
