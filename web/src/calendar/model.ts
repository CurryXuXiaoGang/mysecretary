import { Task } from '../types';

const pad = (n: number) => String(n).padStart(2, '0');
export const dateKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayKey = () => dateKey(new Date());
// 数据库的 time 列带秒
export const hm = (time: string) => time.slice(0, 5);

export function monthCells(year: number, month: number): (number | null)[] {
  const lead = new Date(year, month, 1).getDay();
  const days = new Date(year, month + 1, 0).getDate();
  return [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
}

// 详情接口的 ancestors 来自原生 SQL，字段是下划线名
export function normalize(raw: Record<string, unknown>): Task {
  const camel = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k.replace(/_(\w)/g, (_, c) => c.toUpperCase()), v]));
  return camel as Task;
}

// 没打勾时该是哪一种：过了点、正在做、还没开始。刚取消勾选、还没重取到新数据时，记录里仍写着已完成
export const openKind = (task: Task) => statusKind({ ...task, status: 1 }, new Date());

export function statusKind(task: Pick<Task, 'status' | 'periodStart' | 'periodEnd' | 'startTime' | 'endTime'>, now: Date) {
  if (task.status === 2) return 'done' as const;
  if (task.status === 3) return 'cancelled' as const;
  if (task.status === 4) return 'missed' as const; // 只有年、月、周目标才有
  if (task.startTime && task.endTime) {
    const at = (time: string) => new Date(`${task.periodStart}T${hm(time)}:00`);
    if (now < at(task.startTime)) return 'notStarted' as const;
    return now < at(task.endTime) ? ('inProgress' as const) : ('unconfirmed' as const);
  }
  const today = dateKey(now);
  if (task.periodStart > today) return 'notStarted' as const;
  return task.periodEnd < today ? ('unconfirmed' as const) : ('inProgress' as const);
}
