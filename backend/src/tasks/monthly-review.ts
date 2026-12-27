import type { Task } from './entities/task.entity';
import { splitOverduePrefix } from './overdue-title';

export type ReviewTask = Pick<Task, 'id' | 'title' | 'periodStart' | 'startTime' | 'status' | 'originalDate' | 'postponeCount'>;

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

// tasks 是最初定在这个月、没有取消的日级任务。没打勾的等原定的日子过了才算，不然月中看时，后半个月的任务会把百分比压低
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

export function shiftMonth(month: string, by: 1 | -1): string {
  const [year, mon] = month.split('-').map(Number);
  const index = year * 12 + mon - 1 + by;
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`;
}
