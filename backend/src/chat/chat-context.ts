import { IsIn, Matches, ValidateIf, ValidationOptions, registerDecorator } from 'class-validator';
import { EVENTS } from '../analytics/event-manifest';
import type { PluginQuestion } from '../plugins/plugin-chat.bridge';
import type { ReviewGoal } from '../tasks/monthly-review';
import type { PageContextRequest, ResolvedPageContext } from '../tasks/page-context';
import { parsePeriod } from '../tasks/review-period';

/** 聊天请求里 entry 的取值：聊天页、日历内嵌框、任务详情内嵌框、复盘页内嵌框、回答插件的提问 */
export const CHAT_ENTRIES = EVENTS.message_sent.fields.entry.values;

// 'YYYY-MM-DD' 且是真实存在的日期（2026-02-30 这类不算）
export function isRealDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function IsRealDate(options?: ValidationOptions) {
  return (target: object, propertyName: string) => {
    registerDecorator({
      name: 'isRealDate',
      target: target.constructor,
      propertyName,
      options,
      validator: {
        validate: (value: unknown) => isRealDate(value),
        defaultMessage: () => 'date must be a real calendar date in YYYY-MM-DD format',
      },
    });
  };
}

function IsPeriodKey(options?: ValidationOptions) {
  return (target: object, propertyName: string) => {
    registerDecorator({
      name: 'isPeriodKey',
      target: target.constructor,
      propertyName,
      options,
      validator: {
        validate: (value: unknown) => typeof value === 'string' && parsePeriod(value) !== null,
        defaultMessage: () => 'period must be a valid period key (YYYY, YYYY-MM, YYYY-Qn, YYYYWnn)',
      },
    });
  };
}

/** 聊天请求带来的上下文：用户正在看哪一天、哪条任务、哪一期的复盘，或者在回答哪个插件到点问的那句话 */
export type ChatContextRequest = PageContextRequest | { type: 'plugin'; pluginId?: string } | { type: 'review'; period?: string };

/** 用户在复盘页看的这一期：到期的目标（最多 20 个，omitted 是没列出的个数）和存着的建议 */
export interface ReviewPageContext {
  kind: 'review';
  period: string;
  goals: ReviewGoal[];
  omitted: number;
  advice: string | null;
}

/** 服务端按当前用户查出来、只给这一轮用的内容 */
export type ChatPageContext = ResolvedPageContext | PluginQuestion | ReviewPageContext;

// 用户此刻正在看什么：日历页带选中的日期，任务详情页带任务编号，复盘页带月份，点开插件提醒来回答的带插件编号。全局校验管道开了 whitelist，
// 所以每个字段都必须有装饰器，否则会被静默丢掉；客户端夹带的其他字段（标题、时间、目标、问的话）会被剥掉
export class ChatContextDto {
  @IsIn(['calendar', 'task', 'plugin', 'review'])
  type: 'calendar' | 'task' | 'plugin' | 'review';

  @ValidateIf((o: ChatContextDto) => o.type === 'calendar')
  @IsRealDate()
  date?: string;

  @ValidateIf((o: ChatContextDto) => o.type === 'task')
  @Matches(/^\d{1,18}$/)
  taskId?: string;

  @ValidateIf((o: ChatContextDto) => o.type === 'plugin')
  @Matches(/^[a-z0-9-]{1,40}$/)
  pluginId?: string;

  @ValidateIf((o: ChatContextDto) => o.type === 'review')
  @IsPeriodKey()
  period?: string;
}
