import { escapeLiteral } from 'pg';
import type { QueryDeepPartialEntity } from 'typeorm';
import { cutText } from '../common/text.util';
import type { Task } from './entities/task.entity';

// 没做到的原因最多留这么长，和 tasks.outcome_note 的列宽一致
const OUTCOME_NOTE_MAX = 200;

/** 原因存进去的样子；没写字是空串 */
export const cleanNote = (note: string | null | undefined): string => cutText(note?.trim() ?? '', OUTCOME_NOTE_MAX);

// 改任务的字段之外，补上随之变化的初定日期、延期次数、完成时间和没做到的原因（规则见规格 task/hierarchy、task/goal-outcome）。
// 写成 SQL 表达式，按数据库里更新前的那一行算：先读出来再算的话，会盖掉同时发生的勾选
export function withTaskHistory(fields: Partial<Task>): QueryDeepPartialEntity<Task> {
  const set: QueryDeepPartialEntity<Task> = { ...fields };
  if (fields.status !== undefined) {
    set.completedAt = fields.status === 2 ? () => 'CASE WHEN status = 2 THEN completed_at ELSE now() END' : null;
  }
  // 原因只跟着「没做到」：改成别的状态就清空；只补原因、没说状态的，现在就是没做到才写
  const note = cleanNote(fields.outcomeNote);
  // 记成没做到时明说 null 是清掉原因（页面上把原因删空了）；只是没写字的保留原来的
  if (fields.status !== undefined && (fields.status !== 4 || fields.outcomeNote === null)) set.outcomeNote = null;
  else if (!note) delete set.outcomeNote;
  else set.outcomeNote = fields.status === 4 ? note : () => `CASE WHEN status = 4 THEN ${escapeLiteral(note)} END`;
  if (fields.periodStart !== undefined) {
    // repo.update 不能给表达式另外绑定参数，日期又可能来自模型，所以转义后再拼
    const postponed = `level = 4 AND period_start < ${escapeLiteral(fields.periodStart)}::date`;
    set.postponeCount = () => `CASE WHEN ${postponed} THEN postpone_count + 1 ELSE postpone_count END`;
    set.originalDate = () => `CASE WHEN ${postponed} THEN COALESCE(original_date, period_start) ELSE original_date END`;
  }
  return set;
}
