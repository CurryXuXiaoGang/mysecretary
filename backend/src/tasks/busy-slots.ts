import { toMinutes } from '../common/clock.util';
import type { Slot } from '../common/clock.util';
import type { Task } from './entities/task.entity';

/** 哪天哪些时间被任务占着。取消的、没有起止时间的、结束不晚于开始的不算；做完的仍算 */
export function busySlots(tasks: Array<Pick<Task, 'status' | 'periodStart' | 'startTime' | 'endTime'>>): Map<string, Slot[]> {
  const busy = new Map<string, Slot[]>();
  for (const task of tasks) {
    const start = toMinutes(task.startTime), end = toMinutes(task.endTime);
    if (task.status === 3 || start === null || end === null || end <= start) continue;
    busy.set(task.periodStart, [...(busy.get(task.periodStart) ?? []), { start, end }]);
  }
  return busy;
}
