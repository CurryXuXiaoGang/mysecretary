import type { EntityManager } from 'typeorm';
import { z } from 'zod';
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

export const AI_NEWS_TEXT = {
  cardTitle: '今日 AI 新闻',
  generating: '正在为你挑今天的 AI 新闻，稍后打开插件查看',
  insufficient: '点数不足，充值后可以看今日 AI 新闻',
  empty: '今天还没有新的 AI 新闻',
  failed: '今天的 AI 新闻暂时没取到，稍后再试',
  unconfigured: '新闻来源未配置',
  costHint: '生成一次按输出 token 扣点，通常约 1 点',
  generateButton: '生成今日新闻',
} as const;

function noticeText(outcome: AiNewsOutcome): string {
  switch (outcome.status) {
    case 'generating':
      return AI_NEWS_TEXT.generating;
    case 'insufficient':
      return AI_NEWS_TEXT.insufficient;
    case 'empty':
      return AI_NEWS_TEXT.empty;
    case 'unconfigured':
      return AI_NEWS_TEXT.unconfigured;
    default:
      return AI_NEWS_TEXT.failed;
  }
}

function newsPage(items: AiNewsItem[], generatedAt: Date): unknown {
  const time = generatedAt.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
  return {
    title: AI_NEWS_TEXT.cardTitle,
    blocks: [
      {
        type: 'card_list',
        items: items.map((item) => ({
          title: item.title,
          body: item.why,
          meta: item.source,
          link: { url: item.link },
        })),
      },
      { type: 'text', text: `生成于 ${time}` },
    ],
  };
}

function noticePage(text: string): unknown {
  return {
    title: AI_NEWS_TEXT.cardTitle,
    blocks: [{ type: 'notice', tone: 'info', text }],
  };
}

function missingPage(): unknown {
  return {
    title: AI_NEWS_TEXT.cardTitle,
    blocks: [
      { type: 'notice', tone: 'info', text: AI_NEWS_TEXT.costHint },
      {
        type: 'buttons',
        buttons: [{ label: AI_NEWS_TEXT.generateButton, style: 'primary', action: { id: 'generate' } }],
      },
    ],
  };
}

function newsCard(items: AiNewsItem[]): unknown {
  return {
    title: AI_NEWS_TEXT.cardTitle,
    blocks: [
      {
        type: 'card_list',
        items: items.map((item) => ({
          title: item.title,
          body: item.why,
          meta: item.source,
          link: { url: item.link },
        })),
      },
    ],
  };
}

function noticeCard(text: string): unknown {
  return {
    title: AI_NEWS_TEXT.cardTitle,
    blocks: [{ type: 'notice', tone: 'info', text }],
  };
}

export class AiNewsProvider implements PluginProvider {
  readonly manifest: PluginManifest = {
    id: 'ai-news',
    name: '每日AI新闻',
    icon: { glyph: '📰', color: '#3B82F6' },
    intro: '每天为你挑几条最值得关注的 AI 新闻，按输出 token 扣点',
    description: '从 ai-daily 的抓取结果里，每天为你挑选最值得关注的 AI 新闻。生成一次按输出 token 扣点，每个用户单独生成并按时区换日。',
    dataLocation: '生成的新闻摘要存在我们自己的数据库里，每人只保留最近一天的那一份',
    willDo: ['为你从候选里挑选每日 AI 新闻', '按输出 token 扣点生成'],
    cannotDo: ['读取你的任务、聊天记录或其他插件的数据'],
    needsAccount: false,
    hasDailyCard: true,
  };

  readonly capabilities: PluginCapability[] = [
    {
      name: 'today',
      description: '查看今日 AI 新闻',
      schema: z.object({}),
      invoke: async (ctx: PluginUserContext): Promise<CapabilityResult> => {
        const outcome = await this.generator.ensure(ctx);
        if (outcome.status === 'ready') {
          return {
            result: { items: outcome.items },
            card: newsCard(outcome.items),
          };
        }
        const text = noticeText(outcome);
        return {
          result: { status: outcome.status, message: text },
          card: noticeCard(text),
        };
      },
    },
  ];

  constructor(
    private readonly generator: AiNewsGenerator,
    private readonly store: AiNewsDigestStore,
  ) {}

  async getPage(ctx: PluginUserContext, name: string): Promise<unknown> {
    if (name !== 'home') {
      return { title: AI_NEWS_TEXT.cardTitle, blocks: [{ type: 'empty', title: '找不到这个页面' }] };
    }
    const outcome = await this.generator.peek(ctx);
    if (outcome.status === 'ready') return newsPage(outcome.items, outcome.generatedAt);
    if (outcome.status === 'missing') return missingPage();
    return noticePage(noticeText(outcome));
  }

  async handleAction(ctx: PluginUserContext, req: PluginActionRequest): Promise<unknown> {
    if (req.action === 'generate') {
      const outcome = await this.generator.ensure(ctx);
      if (outcome.status === 'ready') return { page: newsPage(outcome.items, outcome.generatedAt) };
      return { page: noticePage(noticeText(outcome)) };
    }
    return {};
  }

  async dailyCard(ctx: PluginUserContext): Promise<unknown> {
    const outcome = await this.generator.ensure(ctx);
    if (outcome.status === 'ready') return newsCard(outcome.items);
    return noticeCard(noticeText(outcome));
  }

  async onUninstall(userId: string, manager: EntityManager): Promise<void> {
    await this.store.deleteFor(userId, manager);
  }
}
