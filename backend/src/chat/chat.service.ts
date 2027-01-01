import { HttpException, Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, LessThan, MoreThan, Not, Repository } from 'typeorm';
import { ChatMessage } from './entities/chat-message.entity';
import { LlmService, TurnStats } from './llm.service';
import { QuotaService } from './quota.service';
import { dateText, dateToCN, todayCN } from '../common/date.util';
import { errorParts } from '../common/error.util';
import { AnalyticsService } from '../analytics/analytics.service';
import { User } from '../users/entities/user.entity';
import { MAX_PLUGIN_CARDS_PER_MESSAGE, PluginChatBridge } from '../plugins/plugin-chat.bridge';
import type { PlanPreview, PluginCardRecord } from '../plugins/plugin-output';
import { currentLanguage } from '../i18n/language-context';
import type { Language } from '../i18n/language';
import { ReviewAdviceService } from '../review-advice/review-advice.service';
import { TasksService, TurnChanges } from '../tasks/tasks.service';
import type { ChatContextRequest, ChatPageContext } from './chat-context';

// 结果里带任务编号、要记进 relatedTaskIds 的工具
const TASK_ID_TOOLS = new Set(['create_task', 'update_task', 'decompose_task', 'schedule_plan']);

// 给用户看过怎么排，他在这么久以内说行都算数
const PREVIEW_VALID_MS = 24 * 3_600_000;

// 使用统计只记长度的档次。上限 500 字由请求校验管
function lengthBucket(content: string): string {
  const n = Array.from(content).length;
  return n <= 20 ? '1_20' : n <= 100 ? '21_100' : '101_500';
}

// 写法和 task-cards.ts 删掉的「系统记录」一致，模型照抄也到不了用户那里
function turnRecord(changes: TurnChanges | undefined, language: Language): string {
  if (!changes) {
    return language === 'en'
      ? '(System record: this turn did not create, update or delete any tasks; undo and plugin operations are not counted)'
      : '（系统记录：这一轮没有新建、修改或删除任何任务；撤销、插件里的操作不计在内）';
  }
  const { created, updated, deleted, undone } = changes;
  return language === 'en'
    ? `(System record: this turn actually created ${created}, updated ${updated} and deleted ${deleted} tasks${undone ? ', later undone' : ''}; undo and plugin operations are not counted)`
    : `（系统记录：这一轮实际新建 ${created} 条、修改 ${updated} 条、删除 ${deleted} 条任务${undone ? '，后来已撤销' : ''}；撤销、插件里的操作不计在内）`;
}

// 不是今天发的消息标上日期，只拼给模型：不然模型会把昨天那句「今天记好了」当成今天的事。按用户时区分天
function sentMark(sentAt: Date | undefined, timezone: string | undefined, language: Language): string {
  if (!sentAt) return '';
  const today = todayCN(timezone || undefined);
  const day = dateToCN(sentAt, timezone || undefined);
  if (day === today) return '';
  const text = dateText(day, today, language);
  return language === 'en' ? `(sent ${text}) ` : `（发于${text}）`;
}

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);

  constructor(
    @InjectRepository(ChatMessage)
    private readonly msgRepo: Repository<ChatMessage>,
    private readonly llmService: LlmService,
    private readonly quotaService: QuotaService,
    private readonly tasksService: TasksService,
    private readonly analytics: AnalyticsService,
    @Optional() private readonly pluginBridge?: PluginChatBridge,
    @Optional() private readonly reviewAdvice?: ReviewAdviceService,
  ) {}

  async *handleMessage(
    user: User,
    content: string,
    inputType: number,
    context?: ChatContextRequest,
    entry = 'chat',
  ): AsyncGenerator<string> {
    const startedAt = Date.now();
    // 发送前检查余额（余额不足抛 402）
    try {
      await this.quotaService.preCheck(user.id, user.timezone);
    } catch (e) {
      if (e instanceof HttpException && e.getStatus() === 402) void this.analytics.record(user.id, 'reply_blocked', { reason: 'insufficient_credits' });
      throw e;
    }

    // 页面上下文只用于这一轮的提示词，不进聊天记录；放在保存用户消息之前，解析出错时不会留下没有回复的用户消息
    const pageContext = await this.resolveContext(user, context);

    // 在回答插件到点问的那句：先把问的存成秘书的话。和用户的话分两次存，先后才分得开
    if (pageContext?.kind === 'plugin-question') {
      await this.msgRepo.save(
        this.msgRepo.create({ userId: user.id, role: 2, content: pageContext.text, inputType: 1, countedInQuota: false }),
      );
    }

    // 保存用户消息
    const userMsg = await this.msgRepo.save(
      this.msgRepo.create({
        userId: user.id,
        role: 1,
        content,
        inputType,
        countedInQuota: true,
      }),
    );
    void this.analytics.record(user.id, 'message_sent', { entry, input: inputType === 2 ? 'voice' : 'text', length_bucket: lengthBucket(content) });

    const stats: TurnStats = { toolCalls: 0 };
    const finished = (ok: boolean, outputTokens: number) =>
      void this.analytics.record(user.id, 'reply_finished', { ok, duration_ms: Date.now() - startedAt, tool_count: stats.toolCalls, output_tokens: outputTokens });
    try {
      yield* this.reply(user, content, userMsg, pageContext, stats, (outputTokens) => finished(true, outputTokens));
    } catch (e) {
      finished(false, 0);
      throw e;
    }
  }

  /** 回复一条已经存好的用户消息；onDone 在回复存好、扣完点之后、发 done 之前调用 */
  private async *reply(
    user: User,
    content: string,
    userMsg: ChatMessage,
    pageContext: ChatPageContext | undefined,
    stats: TurnStats,
    onDone: (outputTokens: number) => void,
  ): AsyncGenerator<string> {

    // 取最近一个月的聊天历史作为上下文
    const oneMonthAgo = new Date();
    oneMonthAgo.setMonth(oneMonthAgo.getMonth() - 1);
    const history = await this.msgRepo.find({
      where: { userId: user.id, createdAt: LessThan(new Date()) },
      order: { createdAt: 'DESC' },
      take: 40,
    });
    const past = history.reverse().filter((m) => m.id !== userMsg.id);
    const records = await this.changeRecords(user.id, past);
    const historyFormatted = past.map((m) => ({
      role: m.role === 1 ? 'user' as const : 'assistant' as const,
      content: sentMark(m.createdAt, user.timezone, currentLanguage()) + m.content + (records.get(m.id) ?? ''),
    }));

    // 收集完整的 AI 响应；pluginCards 由引用传入 streamChat，能力工具调用时填充
    let assistantContent = '';
    const taskIds: string[] = [];
    let outputTokens = 0;
    const pluginCards: PluginCardRecord[] = [];

    for await (const chunk of this.llmService.streamChat(user, content, historyFormatted, userMsg.id, currentLanguage(), pageContext, pluginCards, stats, (userId, planId) => this.lastPreview(userId, planId, userMsg.id))) {
      // 解析 SSE chunk 以收集 assistant 内容和 token 数
      if (chunk.startsWith('data: ')) {
        try {
          const data = JSON.parse(chunk.slice(6));
          if (data.type === 'text') assistantContent += data.content;
          if (data.type === 'tool_result' && TASK_ID_TOOLS.has(data.tool)) {
            try {
              const result = JSON.parse(data.result);
              for (const id of result.ids ?? [result.id]) {
                if (id !== undefined && !taskIds.includes(String(id))) taskIds.push(String(id));
              }
            } catch { /* ignore */ }
          }
          if (data.type === 'done') {
            outputTokens = data.outputTokens ?? 0;
            // 先存库，再发 done — 确保前端收到 done 后刷新历史时消息已在 DB 中
            const tokensToCharge = outputTokens > 0
              ? outputTokens
              : Math.ceil(assistantContent.length / 2);
            try {
              await this.quotaService.consumeAfterReply(user.id, tokensToCharge);
            } catch (e) {
              const { message, stack } = errorParts(e);
              this.logger.error(`扣点失败 user=${user.id}：${message}`, stack);
            }
            try {
              // 最多保存 MAX_PLUGIN_CARDS_PER_MESSAGE 张卡片（PluginChatBridge 已在更早阶段限制，这里是最后防线）
              const cardsToSave = pluginCards.slice(0, MAX_PLUGIN_CARDS_PER_MESSAGE);
              await this.msgRepo.save(
                this.msgRepo.create({
                  userId: user.id,
                  role: 2,
                  content: assistantContent,
                  inputType: 1,
                  countedInQuota: false,
                  relatedTaskIds: taskIds.length > 0 ? taskIds : null,
                  pluginCards: cardsToSave.length > 0 ? cardsToSave : null,
                  sourceMessageId: userMsg.id,
                } as Partial<ChatMessage> & { sourceMessageId?: string }),
              );
            } catch (e) {
              const { message, stack } = errorParts(e);
              this.logger.error(`保存回复失败 user=${user.id}：${message}`, stack);
            }
            onDone(outputTokens);
            yield chunk;
            return;
          }
        } catch { /* ignore */ }
      }
      yield chunk;
    }
  }

  // 最近 24 小时里、用户说这句话（before）之前，最后一张给看过这份计划怎么排的卡片。
  // 之后才存下的不算：手机上看着 19:30 说行时，网页那一轮可能刚存好七点的那份
  private async lastPreview(userId: string, planId: string, before: string): Promise<{ messageId: string; plan: PlanPreview } | null> {
    const replies = await this.msgRepo.find({
      where: { id: LessThan(before), userId, role: 2, pluginCards: Not(IsNull()), createdAt: MoreThan(new Date(Date.now() - PREVIEW_VALID_MS)) },
      order: { createdAt: 'DESC' },
    });
    for (const { id, pluginCards } of replies) {
      const card = pluginCards.filter((c) => c.plan && c.pluginId === planId).pop();
      if (card) return { messageId: id, plan: card.plan };
    }
    return null;
  }

  // 给每条用户消息之后的第一条回复配上那一轮实际改了什么，只拼给模型，不入库不下发；键是回复的消息编号
  private async changeRecords(userId: string, past: ChatMessage[]): Promise<Map<string, string>> {
    const replies: Array<[replyId: string, userMessageId: string]> = [];
    let pending: string | null = null;
    for (const m of past) {
      if (m.role === 1) pending = m.id;
      else if (pending && !m.isProactiveGreeting) {
        replies.push([m.id, pending]);
        pending = null;
      }
    }
    if (replies.length === 0) return new Map();
    try {
      const changes = await this.tasksService.summarizeChanges(userId, replies.map(([, id]) => id));
      const language = currentLanguage();
      return new Map(replies.map(([replyId, id]) => [replyId, `\n${turnRecord(changes.get(id), language)}`]));
    } catch (e) {
      const { message, stack } = errorParts(e);
      this.logger.error(`取历史改动记录失败 user=${userId}：${message}`, stack);
      return new Map();
    }
  }

  /** 插件没了、不再提醒时，当作没带上下文 */
  private async resolveContext(user: User, context?: ChatContextRequest): Promise<ChatPageContext | undefined> {
    if (!context) return undefined;
    if (context.type === 'plugin') return (await this.pluginBridge?.questionOf(user, context.pluginId)) ?? undefined;
    if (context.type === 'review') {
      const period = context.period!;
      const [{ goals, goalCounts }, advice] = await Promise.all([
        this.tasksService.getReviewGoals(user.id, period, todayCN(user.timezone)),
        this.reviewAdvice?.textOf(user.id, period) ?? null,
      ]);
      return { kind: 'review', period, goals, omitted: goalCounts.total - goals.length, advice };
    }
    return this.tasksService.resolvePageContext(user.id, context);
  }

  async getHistory(userId: string, beforeId: string, limit: number) {
    const query = this.msgRepo.createQueryBuilder('m')
      .where('m.user_id = :userId', { userId })
      .orderBy('m.created_at', 'DESC')
      .take(limit);

    if (beforeId) {
      const pivot = await this.msgRepo.findOne({ where: { id: beforeId, userId } });
      if (pivot) {
        query.andWhere('m.created_at < :pivotTime', { pivotTime: pivot.createdAt });
      }
    }

    const messages = await query.getMany();
    return messages.reverse();
  }

  async saveProactiveGreeting(userId: string, content: string): Promise<ChatMessage> {
    return this.msgRepo.save(
      this.msgRepo.create({
        userId,
        role: 2,
        content,
        inputType: 1,
        isProactiveGreeting: true,
        countedInQuota: false,
      }),
    );
  }
}
