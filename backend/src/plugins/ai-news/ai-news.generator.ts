import { Logger } from '@nestjs/common';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { dateToCN } from '../../common/date.util';
import type { CreditService } from '../../billing/credit.service';
import type { PluginUserContext } from '../plugin.types';
import type { AiNewsCandidates } from './ai-news.source';
import type { AiNewsDigestStore, AiNewsItem } from './ai-news.digest';

export const AI_NEWS_CHAT_MODEL = Symbol('AI_NEWS_CHAT_MODEL');

export type AiNewsOutcome =
  | { status: 'ready'; items: AiNewsItem[]; generatedAt: Date }
  | { status: 'missing' }
  | { status: 'generating' }
  | { status: 'insufficient' }
  | { status: 'empty' }
  | { status: 'failed' }
  | { status: 'unconfigured' };

export class AiNewsGenerator {
  private readonly logger = new Logger(AiNewsGenerator.name);

  constructor(
    private readonly model: Pick<BaseChatModel, 'invoke'>,
    private readonly candidates: AiNewsCandidates | null,
    private readonly store: AiNewsDigestStore,
    private readonly credits: Pick<CreditService, 'hasBalance' | 'consume'>,
    private readonly count: number,
  ) {}

  async peek(ctx: PluginUserContext): Promise<AiNewsOutcome> {
    const digestDate = dateToCN(ctx.now, ctx.timezone);
    const row = await this.store.get(ctx.userId);
    if (row?.digestDate === digestDate && row.status === 'ready')
      return { status: 'ready', items: row.items!, generatedAt: row.generatedAt! };
    if (row?.digestDate === digestDate && row.status === 'generating')
      return { status: 'generating' };
    return { status: 'missing' };
  }

  async ensure(ctx: PluginUserContext): Promise<AiNewsOutcome> {
    const digestDate = dateToCN(ctx.now, ctx.timezone);

    if (!this.candidates) return { status: 'unconfigured' };

    const existing = await this.store.get(ctx.userId);
    if (existing?.digestDate === digestDate && existing.status === 'ready')
      return { status: 'ready', items: existing.items!, generatedAt: existing.generatedAt! };
    if (
      existing?.digestDate === digestDate &&
      existing.status === 'generating' &&
      ctx.now.getTime() - existing.claimedAt.getTime() < 2 * 60 * 1000
    ) {
      return { status: 'generating' };
    }

    const cands = await this.candidates.candidates(ctx.now);
    if (cands.length === 0) return { status: 'empty' };

    const ok = await this.credits.hasBalance(ctx.userId);
    if (!ok) return { status: 'insufficient' };

    const claimed = await this.store.claim(ctx.userId, digestDate);
    if (!claimed) {
      const row = await this.store.get(ctx.userId);
      if (row?.status === 'ready') return { status: 'ready', items: row.items!, generatedAt: row.generatedAt! };
      if (row?.status === 'generating') return { status: 'generating' };
      return { status: 'failed' };
    }

    try {
      const links = new Set(cands.map((c) => c.link));
      const list = cands
        .map(
          (c, i) =>
            `${i + 1}. 标题：${c.title}，摘要：${c.summary}，来源：${c.source}，链接：${c.link}`,
        )
        .join('\n');
      const systemPrompt =
        `你是 AI 新闻编辑助手。从以下 ${cands.length} 条候选里挑出最多 ${this.count} 条最值得关注的 AI 新闻，` +
        `将报道同一事件的条目合并成一条。只输出 JSON 数组，不要有任何其他内容。` +
        `格式：[{"title":"不超过30字的标题","why":"不超过60字的说明","source":"来源名","link":"原样复制候选链接"}]。` +
        `link 必须原样取自候选列表，不能编造。`;
      const humanPrompt = `今天的日期：${digestDate}\n\n候选条目：\n${list}`;

      const response = await this.model.invoke([
        new SystemMessage(systemPrompt),
        new HumanMessage(humanPrompt),
      ]);

      const text =
        typeof response.content === 'string'
          ? response.content
          : JSON.stringify(response.content);
      const outputTokens =
        (response as { usage_metadata?: { output_tokens?: number } }).usage_metadata
          ?.output_tokens ?? Math.ceil(text.length / 2);

      const stripped = text
        .replace(/^```(?:json)?\n?/, '')
        .replace(/\n?```$/, '')
        .trim();
      let raw: unknown;
      try {
        raw = JSON.parse(stripped);
      } catch {
        throw new Error(`模型返回了无法解析的 JSON: ${stripped.slice(0, 200)}`);
      }
      if (!Array.isArray(raw)) throw new Error('模型返回的不是数组');

      const items: AiNewsItem[] = (raw as Record<string, unknown>[])
        .filter((item) => typeof item.link === 'string' && links.has(item.link as string))
        .map((item) => ({
          title: String(item.title ?? '').slice(0, 30),
          why: String(item.why ?? '').slice(0, 60),
          source: String(item.source ?? ''),
          link: String(item.link),
        }))
        .slice(0, this.count);

      if (items.length === 0) throw new Error('过滤后无有效条目');

      const generatedAt = new Date();
      await this.store.markReady(ctx.userId, digestDate, items, outputTokens);

      try {
        await this.credits.consume(ctx.userId, outputTokens);
      } catch (e) {
        this.logger.error(`扣点失败，忽略: ${e}`);
      }

      return { status: 'ready', items, generatedAt };
    } catch (e) {
      this.logger.error(`生成失败: ${e}`);
      await this.store.markFailed(ctx.userId, digestDate);
      return { status: 'failed' };
    }
  }
}
