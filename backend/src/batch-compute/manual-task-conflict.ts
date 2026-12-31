import { overlaps, toMinutes } from '../common/clock.util';
import type { Slot } from '../common/clock.util';
import { busySlots } from '../tasks/busy-slots';
import { Task } from '../tasks/entities/task.entity';

// 模型不能动、也不能压着的安排：用户的手动任务（source=1），和照计划排的练习（不论来源）
export const isFixed = (t: Pick<Task, 'source' | 'planPractice'>): boolean => t.source === 1 || !!t.planPractice;

// 这些安排占着哪些时间
export function buildManualSlots(tasks: Array<Pick<Task, 'source' | 'planPractice' | 'status' | 'periodStart' | 'startTime' | 'endTime'>>): Map<string, Slot[]> {
  return busySlots(tasks.filter(isFixed));
}

// 生成任务与同一天的手动任务、练习是否在时间上重叠（开区间，首尾相接不算）。无法判断时按不重叠处理。
export function overlapsManual(slots: Map<string, Slot[]>, date: string, startTime: string | null | undefined, endTime: string | null | undefined): boolean {
  const start = toMinutes(startTime);
  const end = toMinutes(endTime);
  if (start === null || end === null || end <= start) return false;
  return overlaps(slots.get(date) ?? [], start, end);
}
