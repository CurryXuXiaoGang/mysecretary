import type { Task } from '../tasks/entities/task.entity';
import { toMinutes } from './manual-task-conflict';
import type { Slot } from './manual-task-conflict';
import { t } from '../i18n/messages';
import type { Language } from '../i18n/language';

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

export type Occupancy = Map<string, Slot[]>;

// 不分来源、不分完成与否：落点不能叠在任何有钟点的任务上；已取消的、没有合法起止时间的不占用
export function buildOccupancy(tasks: Array<Pick<Task, 'status' | 'periodStart' | 'startTime' | 'endTime'>>): Occupancy {
  const occupancy: Occupancy = new Map();
  for (const task of tasks) {
    if (task.status === 3) continue;
    const start = toMinutes(task.startTime);
    const end = toMinutes(task.endTime);
    if (start === null || end === null || end <= start) continue;
    occupancy.set(task.periodStart, [...(occupancy.get(task.periodStart) ?? []), { start, end }]);
  }
  return occupancy;
}

export interface OverdueMove {
  taskId: string;
  fromDate: string;
  toDate: string;
  startTime: string | null;
  endTime: string | null;
}

// overdue 要已经按挪动顺序排好（selectOverdue 的输出）；每放好一条就占住它的钟点，后面的避开它
export function planMoves(
  overdue: Array<Pick<Task, 'id' | 'periodStart' | 'startTime' | 'endTime'>>,
  today: string,
  occupancy: Occupancy,
): OverdueMove[] {
  const taken: Occupancy = new Map([...occupancy].map(([date, slots]) => [date, [...slots]]));
  return overdue.map((task) => {
    const asTodayWithoutTime: OverdueMove = { taskId: task.id, fromDate: task.periodStart, toDate: today, startTime: null, endTime: null };
    const start = toMinutes(task.startTime);
    const end = toMinutes(task.endTime);
    if (start === null || end === null || end <= start) return asTodayWithoutTime;

    for (let i = 0; i < OVERDUE_CANDIDATE_DAYS; i++) {
      const date = addDays(today, i);
      const slots = taken.get(date) ?? [];
      if (slots.some((s) => start < s.end && s.start < end)) continue;
      taken.set(date, [...slots, { start, end }]);
      return { taskId: task.id, fromDate: task.periodStart, toDate: date, startTime: task.startTime, endTime: task.endTime };
    }
    return asTodayWithoutTime;
  });
}

const TITLE_MAX_CHARS = 255;
// 中英文两种前缀都认，用户中途换语言也不叠前缀；改了 batch.overdueTitlePrefix 的文案要同步这里（单元测试会拦）
const PREFIX_PATTERN = /^\[\d{4}-\d{2}-\d{2}(?:未完成| not done)\]/;

export function hasOverduePrefix(title: string): boolean {
  return PREFIX_PATTERN.test(title);
}

export function withOverduePrefix(title: string, fromDate: string, language: Language): string {
  if (hasOverduePrefix(title)) return title;
  const prefix = t('batch.overdueTitlePrefix', { date: fromDate }, language);
  const room = TITLE_MAX_CHARS - Array.from(prefix).length;
  const chars = Array.from(title);
  return prefix + (chars.length > room ? chars.slice(0, room).join('') : title);
}
