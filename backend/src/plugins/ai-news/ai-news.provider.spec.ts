import { describe, expect, it, vi } from 'vitest';
import { validatePage, validateChatCard, validateActionResult } from '../plugin-output';
import { AiNewsProvider, AI_NEWS_TEXT } from './ai-news.provider';
import type { AiNewsGenerator, AiNewsOutcome } from './ai-news.generator';
import type { AiNewsDigestStore } from './ai-news.digest';
import type { PluginUserContext } from '../plugin.types';

const userId = 'u-prov-1';
const ctx: PluginUserContext = { userId, timezone: 'Asia/Shanghai', language: 'zh', now: new Date() };

const fakeItems = [
  { title: 'AI发布新模型', why: '重要里程碑，推理能力提升', source: '科技日报', link: 'https://example.com/1' },
];

function makeGenerator(peekOutcome: AiNewsOutcome, ensureOutcome: AiNewsOutcome): AiNewsGenerator {
  return { peek: async () => peekOutcome, ensure: async () => ensureOutcome } as unknown as AiNewsGenerator;
}

function makeStore(): AiNewsDigestStore {
  return { deleteFor: vi.fn().mockResolvedValue(undefined) } as unknown as AiNewsDigestStore;
}

describe('AiNewsProvider', () => {
  describe('manifest', () => {
    it('id="ai-news", name="每日AI新闻", hasDailyCard=true, needsAccount=false', () => {
      const p = new AiNewsProvider(makeGenerator({ status: 'missing' }, { status: 'missing' }), makeStore());
      expect(p.manifest.id).toBe('ai-news');
      expect(p.manifest.name.zh).toBe('每日AI新闻');
      expect(p.manifest.hasDailyCard).toBe(true);
      expect(p.manifest.needsAccount).toBe(false);
    });
  });

  describe('capabilities', () => {
    it('只有一项能力，description 包含"查看今日 AI 新闻"', () => {
      const p = new AiNewsProvider(makeGenerator({ status: 'missing' }, { status: 'missing' }), makeStore());
      expect(p.capabilities).toHaveLength(1);
      expect(p.capabilities[0].description.zh).toContain('查看今日 AI 新闻');
    });
  });

  describe('getPage("home")', () => {
    it('peek=ready → 页面通过 validatePage，含 card_list 积木', async () => {
      const p = new AiNewsProvider(
        makeGenerator({ status: 'ready', items: fakeItems, generatedAt: new Date() }, { status: 'missing' }),
        makeStore(),
      );
      const page = await p.getPage(ctx, 'home');
      expect(() => validatePage(page)).not.toThrow();
      expect(JSON.stringify(page)).toContain('card_list');
      expect(JSON.stringify(page)).toContain(fakeItems[0].link);
    });

    it('peek=missing → 含 costHint 和 generateButton 文案，通过 validatePage', async () => {
      const p = new AiNewsProvider(makeGenerator({ status: 'missing' }, { status: 'missing' }), makeStore());
      const page = await p.getPage(ctx, 'home');
      expect(() => validatePage(page)).not.toThrow();
      const json = JSON.stringify(page);
      expect(json).toContain(AI_NEWS_TEXT.costHint);
      expect(json).toContain(AI_NEWS_TEXT.generateButton);
    });

    it.each([
      ['generating', AI_NEWS_TEXT.generating],
      ['insufficient', AI_NEWS_TEXT.insufficient],
      ['empty', AI_NEWS_TEXT.empty],
      ['failed', AI_NEWS_TEXT.failed],
    ] as const)('peek=%s → 含逐字提示，通过 validatePage', async (s, expected) => {
      const p = new AiNewsProvider(
        makeGenerator({ status: s } as AiNewsOutcome, { status: 'missing' }),
        makeStore(),
      );
      const page = await p.getPage(ctx, 'home');
      expect(() => validatePage(page)).not.toThrow();
      expect(JSON.stringify(page)).toContain(expected);
    });
  });

  describe('handleAction("generate")', () => {
    it('ensure=ready → 返回 { page }，page 通过 validatePage', async () => {
      const p = new AiNewsProvider(
        makeGenerator({ status: 'missing' }, { status: 'ready', items: fakeItems, generatedAt: new Date() }),
        makeStore(),
      );
      const result = await p.handleAction(ctx, { action: 'generate' });
      expect(result).toHaveProperty('page');
      expect(() => validatePage((result as any).page)).not.toThrow();
      // 也通过 validateActionResult
      expect(() => validateActionResult(result)).not.toThrow();
    });

    it('ensure=insufficient → 返回带提示的 { page }，通过 validatePage', async () => {
      const p = new AiNewsProvider(
        makeGenerator({ status: 'missing' }, { status: 'insufficient' }),
        makeStore(),
      );
      const result = await p.handleAction(ctx, { action: 'generate' });
      expect(() => validatePage((result as any).page)).not.toThrow();
      expect(JSON.stringify(result)).toContain(AI_NEWS_TEXT.insufficient);
    });
  });

  describe('dailyCard', () => {
    it('ensure=ready → 卡片通过 validateChatCard，title="今日 AI 新闻"，含 card_list', async () => {
      const p = new AiNewsProvider(
        makeGenerator({ status: 'missing' }, { status: 'ready', items: fakeItems, generatedAt: new Date() }),
        makeStore(),
      );
      const card = await p.dailyCard(ctx);
      expect(() => validateChatCard(card)).not.toThrow();
      expect((card as any).title).toBe(AI_NEWS_TEXT.cardTitle);
      expect(JSON.stringify(card)).toContain('card_list');
    });

    it.each([
      ['generating', AI_NEWS_TEXT.generating],
      ['insufficient', AI_NEWS_TEXT.insufficient],
      ['empty', AI_NEWS_TEXT.empty],
      ['failed', AI_NEWS_TEXT.failed],
    ] as const)('ensure=%s → 卡片通过 validateChatCard，含逐字提示', async (s, expected) => {
      const p = new AiNewsProvider(
        makeGenerator({ status: 'missing' }, { status: s } as AiNewsOutcome),
        makeStore(),
      );
      const card = await p.dailyCard(ctx);
      expect(() => validateChatCard(card)).not.toThrow();
      expect(JSON.stringify(card)).toContain(expected);
    });
  });

  describe('capability:today', () => {
    it('invoke(ctx, {}) → result.items 存在，card 通过 validateChatCard', async () => {
      const p = new AiNewsProvider(
        makeGenerator({ status: 'missing' }, { status: 'ready', items: fakeItems, generatedAt: new Date() }),
        makeStore(),
      );
      const result = await p.capabilities[0].invoke(ctx, {});
      expect(result.result).toHaveProperty('items');
      if (result.card != null) expect(() => validateChatCard(result.card)).not.toThrow();
    });

    it('invoke 失败时 result 含 status，card 通过 validateChatCard', async () => {
      const p = new AiNewsProvider(
        makeGenerator({ status: 'missing' }, { status: 'failed' }),
        makeStore(),
      );
      const result = await p.capabilities[0].invoke(ctx, {});
      expect(result.result).toHaveProperty('status', 'failed');
      if (result.card != null) expect(() => validateChatCard(result.card)).not.toThrow();
    });
  });

  describe('onUninstall', () => {
    it('调用 store.deleteFor(userId, manager)', async () => {
      const store = makeStore();
      const p = new AiNewsProvider(makeGenerator({ status: 'missing' }, { status: 'missing' }), store);
      const fakeManager = {} as any;
      await p.onUninstall(userId, fakeManager);
      expect(store.deleteFor).toHaveBeenCalledWith(userId, fakeManager);
    });
  });
});
