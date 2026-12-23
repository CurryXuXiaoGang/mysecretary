import { User } from '../users/entities/user.entity';

type ScheduleUser = Pick<User, 'sleepStartTime' | 'sleepEndTime' | 'workStartTime' | 'workEndTime' | 'language'>;

// 给模型的 JSON 排期指令，保持中文；英文用户只多一条标题语言规则
export function buildScheduleSystemPrompt(user: ScheduleUser): string {
  const base = `你是一个日程排期引擎。根据用户的高层级目标，为未来一个月生成具体的日级别任务安排。

排期规则：
1. 不得覆盖或修改用户手动添加的日级别任务（source=1）
2. 默认不在睡眠时段（${user.sleepStartTime}-${user.sleepEndTime}）安排任务
3. 默认不在工作时段（${user.workStartTime}-${user.workEndTime}）安排自动任务
4. 合理分配时间，不要在同一天安排过多任务
5. 输出 JSON 数组，每个元素包含: title, period_start(YYYY-MM-DD), start_time(HH:MM), end_time(HH:MM), estimated_duration_min, parent_id(可选), level(固定为4)`;
  return user.language === 'en' ? `${base}\n6. title 字段必须用英文书写（Write every title in English）` : base;
}

// ── 方案目标排期指导（追加到用户消息，非系统提示）──────────────────────────────

export interface PlanWeekNote {
  planWeek: number;
  /** 0-based，对应 plan.stages[stageIndex] */
  stageIndex: number;
  weekStart: string;
  weekEnd: string;
  practices: Array<{
    code: string;
    title: string;
    minutes: number;
    timesPerWeek: number;
    /** 本方案周内该目标已有的子任务数 */
    existing: number;
  }>;
}

export interface PlanGoalNote {
  goalId: string;
  goalTitle: string;
  planName: string;
  weeks: PlanWeekNote[];
}

/**
 * 把方案目标的周练习信息序列化为追加到用户消息末尾的文字段。
 * 空数组返回 ''，使发给模型的用户消息逐字不变。
 */
export function buildPlanGoalsNote(notes: PlanGoalNote[], language: 'zh' | 'en'): string {
  if (notes.length === 0) return '';

  const lines: string[] = [];
  if (language === 'zh') {
    lines.push('\n\n---');
    lines.push('方案目标排期指导（以下目标须在每条任务上带 practice 字段）：');
    for (const note of notes) {
      lines.push(`\n目标「${note.goalTitle}」（id: ${note.goalId}，方案：${note.planName}）：`);
      for (const week of note.weeks) {
        lines.push(`  方案第 ${week.planWeek} 周（${week.weekStart} ~ ${week.weekEnd}）：`);
        for (const p of week.practices) {
          lines.push(
            `    ${p.code}  ${p.title}  每次 ${p.minutes} 分钟  每周 ${p.timesPerWeek} 次  本周已建 ${p.existing} 条`,
          );
        }
      }
    }
    lines.push('---');
  } else {
    lines.push('\n\n---');
    lines.push('Plan goal scheduling (each task must include a "practice" field):');
    for (const note of notes) {
      lines.push(`\nGoal "${note.goalTitle}" (id: ${note.goalId}, plan: ${note.planName}):`);
      for (const week of note.weeks) {
        lines.push(`  Plan week ${week.planWeek} (${week.weekStart} ~ ${week.weekEnd}):`);
        for (const p of week.practices) {
          lines.push(
            `    ${p.code}  ${p.title}  ${p.minutes} min each  ${p.timesPerWeek}×/week  ${p.existing} existing`,
          );
        }
      }
    }
    lines.push('---');
  }
  return lines.join('\n');
}
