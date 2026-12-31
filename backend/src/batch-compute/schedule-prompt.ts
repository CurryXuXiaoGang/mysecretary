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
