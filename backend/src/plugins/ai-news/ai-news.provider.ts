import type { EntityManager } from 'typeorm';
import { z } from 'zod';
import { t, type MessageKey } from '../../i18n/messages';
import type { Language } from '../../i18n/language';
import type {
  PluginProvider,
  PluginCapability,
  PluginManifest,
  PluginUserContext,
  CapabilityResult,
  PluginActionRequest,
} from '../plugin.types';
import type { AiNewsGenerator, AiNewsOutcome } from './ai-news.generator';
import type { AiNewsDigestStore, AiNewsItem } from './ai-news.digest';

type AiNewsTextKey =
  | 'cardTitle' | 'generating' | 'insufficient' | 'empty' | 'failed'
  | 'unconfigured' | 'costHint' | 'generateButton' | 'pageNotFound';

function text(key: AiNewsTextKey, language: Language): string {
  return t(`plugin.aiNews.${key}` as MessageKey, undefined, language);
}

function noticeText(outcome: AiNewsOutcome, language: Language): string {
  switch (outcome.status) {
    case 'generating':
      return text('generating', language);
    case 'insufficient':
      return text('insufficient', language);
    case 'empty':
      return text('empty', language);
    case 'unconfigured':
      return text('unconfigured', language);
    default:
      return text('failed', language);
  }
}

// 生成时间按用户时区显示：中文 09:30，英文 24 小时制 09:30
function formatClock(at: Date, timezone: string, language: Language): string {
  return at.toLocaleTimeString(language === 'en' ? 'en-US' : 'zh-CN', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    ...(language === 'en' ? { hourCycle: 'h23' as const } : { hour12: false }),
  });
}

function cardList(items: AiNewsItem[]) {
  return {
    type: 'card_list',
    items: items.map((item) => ({ title: item.title, body: item.why, meta: item.source, link: { url: item.link } })),
  };
}

function newsPage(items: AiNewsItem[], generatedAt: Date, ctx: PluginUserContext): unknown {
  const time = formatClock(generatedAt, ctx.timezone, ctx.language);
  return {
    title: text('cardTitle', ctx.language),
    blocks: [cardList(items), { type: 'text', text: t('plugin.aiNews.generatedAt', { time }, ctx.language) }],
  };
}

function noticeCard(message: string, language: Language): unknown {
  return { title: text('cardTitle', language), blocks: [{ type: 'notice', tone: 'info', text: message }] };
}

function missingPage(language: Language): unknown {
  return {
    title: text('cardTitle', language),
    blocks: [
      { type: 'notice', tone: 'info', text: text('costHint', language) },
      {
        type: 'buttons',
        buttons: [{ label: text('generateButton', language), style: 'primary', action: { id: 'generate' } }],
      },
    ],
  };
}

function newsCard(items: AiNewsItem[], language: Language): unknown {
  return { title: text('cardTitle', language), blocks: [cardList(items)] };
}

export class AiNewsProvider implements PluginProvider {
  readonly manifest: PluginManifest = {
    id: 'ai-news',
    name: { zh: '每日AI新闻', en: 'Daily AI News' },
    icon: { glyph: { zh: '智', en: 'AI' }, color: '#3B82F6' },
    intro: {
      zh: '每天挑几条最值得关注的 AI 新闻，按输出 token 扣点',
      en: 'A few must-read AI stories every day, charged by output tokens',
    },
    description: {
      zh: '从 ai-daily 的抓取结果里，每天为你挑选最值得关注的 AI 新闻。生成一次按输出 token 扣点，每个用户单独生成并按时区换日。',
      en: "Every day we pick the most noteworthy AI news for you from ai-daily's feed. Each generation is charged by output tokens; news is generated separately for each user and rolls over at midnight in your time zone.",
    },
    dataLocation: {
      zh: '生成的新闻摘要存在我们自己的数据库里，每人只保留最近一天的那一份',
      en: 'The generated news summary is stored in our own database, and we keep only your most recent day.',
    },
    willDo: [
      { zh: '为你从候选里挑选每日 AI 新闻', en: "Pick today's AI news for you from the candidates" },
      { zh: '按输出 token 扣点生成', en: 'Charge points by output tokens for each generation' },
    ],
    cannotDo: [
      { zh: '读取你的任务、聊天记录或其他插件的数据', en: "Read your tasks, chat history, or other plugins' data" },
    ],
    needsAccount: false,
    hasDailyCard: true,
  };

  readonly capabilities: PluginCapability[] = [
    {
      name: 'today',
      description: { zh: '查看今日 AI 新闻', en: "Get today's AI news" },
      changesData: false,
      schema: z.object({}),
      invoke: async (ctx: PluginUserContext): Promise<CapabilityResult> => {
        const outcome = await this.generator.ensure(ctx);
        if (outcome.status === 'ready') {
          return { result: { items: outcome.items }, card: newsCard(outcome.items, ctx.language) };
        }
        const message = noticeText(outcome, ctx.language);
        return { result: { status: outcome.status, message }, card: noticeCard(message, ctx.language) };
      },
    },
  ];

  constructor(
    private readonly generator: AiNewsGenerator,
    private readonly store: AiNewsDigestStore,
  ) {}

  async getPage(ctx: PluginUserContext, name: string): Promise<unknown> {
    if (name !== 'home') {
      return { title: text('cardTitle', ctx.language), blocks: [{ type: 'empty', title: text('pageNotFound', ctx.language) }] };
    }
    const outcome = await this.generator.peek(ctx);
    if (outcome.status === 'ready') return newsPage(outcome.items, outcome.generatedAt, ctx);
    if (outcome.status === 'missing') return missingPage(ctx.language);
    return noticeCard(noticeText(outcome, ctx.language), ctx.language);
  }

  async handleAction(ctx: PluginUserContext, req: PluginActionRequest): Promise<unknown> {
    if (req.action === 'generate') {
      const outcome = await this.generator.ensure(ctx);
      if (outcome.status === 'ready') return { page: newsPage(outcome.items, outcome.generatedAt, ctx) };
      return { page: noticeCard(noticeText(outcome, ctx.language), ctx.language), failed: outcome.status !== 'generating' };
    }
    return {};
  }

  async dailyCard(ctx: PluginUserContext): Promise<unknown> {
    const outcome = await this.generator.ensure(ctx);
    if (outcome.status === 'ready') return newsCard(outcome.items, ctx.language);
    return noticeCard(noticeText(outcome, ctx.language), ctx.language);
  }

  async onUninstall(userId: string, manager: EntityManager): Promise<void> {
    await this.store.deleteFor(userId, manager);
  }
}
