import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, LessThan } from 'typeorm';
import { ChatMessage } from './entities/chat-message.entity';
import { LlmService } from './llm.service';
import { QuotaService } from './quota.service';
import { errorParts } from '../common/error.util';
import { User } from '../users/entities/user.entity';
import { MAX_PLUGIN_CARDS_PER_MESSAGE, PluginChatBridge } from '../plugins/plugin-chat.bridge';
import type { PluginCardRecord } from '../plugins/plugin-output';
import { currentLanguage } from '../i18n/language-context';
import { TasksService } from '../tasks/tasks.service';
import type { ChatContextRequest, ChatPageContext } from './chat-context';

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);

  constructor(
    @InjectRepository(ChatMessage)
    private readonly msgRepo: Repository<ChatMessage>,
    private readonly llmService: LlmService,
    private readonly quotaService: QuotaService,
    private readonly tasksService: TasksService,
    @Optional() private readonly pluginBridge?: PluginChatBridge,
  ) {}

  async *handleMessage(
    user: User,
    content: string,
    inputType: number,
    context?: ChatContextRequest,
  ): AsyncGenerator<string> {
    // 发送前检查余额（余额不足抛 402）
    await this.quotaService.preCheck(user.id, user.timezone);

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

    // 取最近一个月的聊天历史作为上下文
    const oneMonthAgo = new Date();
    oneMonthAgo.setMonth(oneMonthAgo.getMonth() - 1);
    const history = await this.msgRepo.find({
      where: { userId: user.id, createdAt: LessThan(new Date()) },
      order: { createdAt: 'DESC' },
      take: 40,
    });
    const historyFormatted = history
      .reverse()
      .filter((m) => m.id !== userMsg.id)
      .map((m) => ({ role: m.role === 1 ? 'user' as const : 'assistant' as const, content: m.content }));

    // 收集完整的 AI 响应；pluginCards 由引用传入 streamChat，能力工具调用时填充
    let assistantContent = '';
    const taskIds: string[] = [];
    let outputTokens = 0;
    const pluginCards: PluginCardRecord[] = [];

    for await (const chunk of this.llmService.streamChat(user, content, historyFormatted, userMsg.id, currentLanguage(), pageContext, pluginCards)) {
      // 解析 SSE chunk 以收集 assistant 内容和 token 数
      if (chunk.startsWith('data: ')) {
        try {
          const data = JSON.parse(chunk.slice(6));
          if (data.type === 'text') assistantContent += data.content;
          if (data.type === 'tool_result') {
            try {
              const result = JSON.parse(data.result);
              if (result.taskId) taskIds.push(result.taskId);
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
            yield chunk;
            return;
          }
        } catch { /* ignore */ }
      }
      yield chunk;
    }
  }

  /** 插件没了、不再提醒时，当作没带上下文 */
  private async resolveContext(user: User, context?: ChatContextRequest): Promise<ChatPageContext | undefined> {
    if (!context) return undefined;
    if (context.type === 'plugin') return (await this.pluginBridge?.questionOf(user, context.pluginId)) ?? undefined;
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
