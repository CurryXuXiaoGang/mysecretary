import { escapeLiteral } from 'pg';
import type { QueryDeepPartialEntity } from 'typeorm';
import type { Task } from './entities/task.entity';

// 改任务的字段之外，补上随之变化的初定日期、延期次数和完成时间（规则见规格 task/hierarchy）。
// 写成 SQL 表达式，按数据库里更新前的那一行算：先读出来再算的话，会盖掉同时发生的勾选
export function withTaskHistory(fields: Partial<Task>): QueryDeepPartialEntity<Task> {
  const set: QueryDeepPartialEntity<Task> = { ...fields };
  if (fields.status !== undefined) {
    set.completedAt = fields.status === 2 ? () => 'CASE WHEN status = 2 THEN completed_at ELSE now() END' : null;
  }
  if (fields.periodStart !== undefined) {
    // repo.update 不能给表达式另外绑定参数，日期又可能来自模型，所以转义后再拼
    const postponed = `level = 4 AND period_start < ${escapeLiteral(fields.periodStart)}::date`;
    set.postponeCount = () => `CASE WHEN ${postponed} THEN postpone_count + 1 ELSE postpone_count END`;
    set.originalDate = () => `CASE WHEN ${postponed} THEN COALESCE(original_date, period_start) ELSE original_date END`;
  }
  return set;
}
