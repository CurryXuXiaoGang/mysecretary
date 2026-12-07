import { Task } from '../tasks/entities/task.entity';

export interface Slot {
  start: number;
  end: number;
}

// "10:00" 或 "10:00:00" -> 从 0 点起的分钟数；解析不了返回 null
export function toMinutes(time: string | null | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(time ?? '');
  if (!m) return null;
  const hours = Number(m[1]);
  const minutes = Number(m[2]);
  if (hours > 24 || minutes > 59 || (hours === 24 && minutes > 0)) return null;
  return hours * 60 + minutes;
}

// 按日期整理用户手动任务（source=1）占用的时间段。已取消的、没有起止时间的、时间有问题的不算占用；已完成的仍算。
export function buildManualSlots(tasks: Array<Pick<Task, 'source' | 'status' | 'periodStart' | 'startTime' | 'endTime'>>): Map<string, Slot[]> {
  const slots = new Map<string, Slot[]>();
  for (const t of tasks) {
    if (t.source !== 1 || t.status === 3) continue;
    const start = toMinutes(t.startTime);
    const end = toMinutes(t.endTime);
    if (start === null || end === null || end <= start) continue;
    const list = slots.get(t.periodStart) ?? [];
    list.push({ start, end });
    slots.set(t.periodStart, list);
  }
  return slots;
}

// 生成任务与同一天的手动任务是否在时间上重叠（开区间，首尾相接不算）。无法判断时按不重叠处理。
export function overlapsManual(slots: Map<string, Slot[]>, date: string, startTime: string | null | undefined, endTime: string | null | undefined): boolean {
  const start = toMinutes(startTime);
  const end = toMinutes(endTime);
  if (start === null || end === null || end <= start) return false;
  return (slots.get(date) ?? []).some((s) => start < s.end && s.start < end);
}
