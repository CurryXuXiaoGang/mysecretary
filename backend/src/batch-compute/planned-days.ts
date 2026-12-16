import { Task } from '../tasks/entities/task.entity';

// 已经有系统任务（source=3 夜间排期，以及历史上的 source=2 拆解生成；任何状态）的日期。source=1 的日子不算，夜间排期仍要补。
export function buildPlannedDays(tasks: Array<Pick<Task, 'source' | 'periodStart'>>): Set<string> {
  const days = new Set<string>();
  for (const t of tasks) {
    if (t.source === 2 || t.source === 3) days.add(t.periodStart);
  }
  return days;
}
