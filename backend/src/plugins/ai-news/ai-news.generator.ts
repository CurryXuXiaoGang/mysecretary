import { Logger } from '@nestjs/common';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { dateToCN } from '../../common/date.util';
import type { CreditService } from '../../billing/credit.service';
import type { Language } from '../../i18n/language';
import type { PluginUserContext } from '../plugin.types';
import type { AiNewsCandidate, AiNewsCandidates } from './ai-news.source';
import type { AiNewsDigestStore, AiNewsItem } from './ai-news.digest';

export const AI_NEWS_CHAT_MODEL = Symbol('AI_NEWS_CHAT_MODEL');

// 标题和说明的长度上限按语言（规格 plugin/ai-news「生成的内容」）
const LIMITS: Record<Language, { title: number; why: number }> = {
  zh: { title: 30, why: 60 },
  en: { title: 80, why: 160 },
};

function candidateLine(c: AiNewsCandidate, i: number, language: Language): string {
  return language === 'en'
    ? `${i + 1}. Title: ${c.title}, Summary: ${c.summary}, Source: ${c.source}, Link: ${c.link}`
    : `${i + 1}. 标题：${c.title}，摘要：${c.summary}，来源：${c.source}，链接：${c.link}`;
}

function systemPromptFor(total: number, count: number, language: Language): string {
  if (language === 'en') {
    return (
      `You are an AI news editor. From the ${total} candidates below, pick at most ${count} of the most noteworthy AI news items, ` +
      `merging items that report the same event into one. Write in English. Output only a JSON array and nothing else. ` +
      `Format: [{"title":"title in English, at most 80 characters","why":"one sentence in English on why it matters, at most 160 characters","link":"copied exactly from a candidate"}]. ` +
      `link must be copied exactly from the candidate list — never make one up.`
    );
  }
  return (
    `你是 AI 新闻编辑助手。从以下 ${total} 条候选里挑出最多 ${count} 条最值得关注的 AI 新闻，` +
    `将报道同一事件的条目合并成一条。用中文写。只输出 JSON 数组，不要有任何其他内容。` +
    `格式：[{"title":"不超过30字的标题","why":"不超过60字的说明","link":"原样复制候选链接"}]。` +
    `link 必须原样取自候选列表，不能编造。`
  );
}

function humanPromptFor(digestDate: string, list: string, language: Language): string {
  return language === 'en'
    ? `Today's date: ${digestDate}\n\nCandidates:\n${list}`
    : `今天的日期：${digestDate}\n\n候选条目：\n${list}`;
}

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
      const language = ctx.language;
      const byLink = new Map(cands.map((c) => [c.link, c]));
      const list = cands.map((c, i) => candidateLine(c, i, language)).join('\n');
      const response = await this.model.invoke([
        new SystemMessage(systemPromptFor(cands.length, this.count, language)),
        new HumanMessage(humanPromptFor(digestDate, list, language)),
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

      const limits = LIMITS[language];
      const items: AiNewsItem[] = (raw as Record<string, unknown>[])
        .filter((item) => typeof item.link === 'string' && byLink.has(item.link as string))
        .map((item) => {
          const cand = byLink.get(item.link as string)!;
          return {
            title: String(item.title ?? '').slice(0, limits.title),
            why: String(item.why ?? '').slice(0, limits.why),
            source: cand.source,
            link: cand.link,
          };
        })
        .slice(0, this.count);

      if (items.length === 0) throw new Error('过滤后无有效条目');

      const generatedAt = new Date();
      await this.store.markReady(ctx.userId, digestDate, items, outputTokens);

      try {
        await this.credits.consume(ctx.userId, outputTokens, 'plugin');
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
