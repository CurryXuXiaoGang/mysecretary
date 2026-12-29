import { describe, expect, it, vi } from 'vitest';
import { validatePage, validateChatCard, validateActionResult } from '../plugin-output';
import { AiNewsProvider } from './ai-news.provider';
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
      expect(json).toContain('生成一次按输出 token 扣点，通常约 1 点');
      expect(json).toContain('生成今日新闻');
    });

    it.each([
      ['generating', '正在为你挑今天的 AI 新闻，稍后打开插件查看'],
      ['insufficient', '点数不足，充值后可以看今日 AI 新闻'],
      ['empty', '今天还没有新的 AI 新闻'],
      ['failed', '今天的 AI 新闻暂时没取到，稍后再试'],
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
      expect(JSON.stringify(result)).toContain('点数不足，充值后可以看今日 AI 新闻');
      expect(result).toMatchObject({ failed: true });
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
      expect((card as any).title).toBe('今日 AI 新闻');
      expect(JSON.stringify(card)).toContain('card_list');
    });

    it.each([
      ['generating', '正在为你挑今天的 AI 新闻，稍后打开插件查看'],
      ['insufficient', '点数不足，充值后可以看今日 AI 新闻'],
      ['empty', '今天还没有新的 AI 新闻'],
      ['failed', '今天的 AI 新闻暂时没取到，稍后再试'],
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

describe('AiNewsProvider 按 ctx.language 给出固定文字', () => {
  const enCtx: PluginUserContext = { userId, timezone: 'Asia/Shanghai', language: 'en', now: new Date() };
  const items = [{ title: 'Model X ships', why: 'It matters', source: 'Example', link: 'https://example.com/a' }];
  const generatedAt = new Date('2026-12-21T01:30:00Z'); // 北京时间 09:30

  it('英文：每日卡片标题为 Today\'s AI News', async () => {
    const provider = new AiNewsProvider({ ensure: async () => ({ status: 'ready', items, generatedAt }) } as never, {} as never);
    const card = (await provider.dailyCard(enCtx)) as { title: string };
    expect(card.title).toBe("Today's AI News");
  });

  it.each([
    ['generating', "Picking today's AI news for you. Open the plugin again in a moment."],
    ['insufficient', "Not enough points. Top up to see today's AI news."],
    ['empty', 'No new AI news yet today.'],
    ['failed', "Couldn't get today's AI news. Please try again later."],
  ])('英文：%s 时每日卡片的提示为英文', async (status, text) => {
    const provider = new AiNewsProvider({ ensure: async () => ({ status }) } as never, {} as never);
    const json = JSON.stringify(await provider.dailyCard(enCtx));
    expect(json).toContain(text);
    expect(json).not.toMatch(/[一-鿿]/);
  });

  it('英文：未生成时首页的说明和按钮为英文', async () => {
    const provider = new AiNewsProvider({ peek: async () => ({ status: 'missing' }) } as never, {} as never);
    const json = JSON.stringify(await provider.getPage(enCtx, 'home'));
    expect(json).toContain('Each generation is charged by output tokens, usually about 1 point.');
    expect(json).toContain("Get today's news");
    expect(json).not.toMatch(/[一-鿿]/);
  });

  it('生成时间按用户时区显示：中文「生成于 09:30」，英文「Generated at 09:30」', async () => {
    const provider = new AiNewsProvider({ peek: async () => ({ status: 'ready', items, generatedAt }) } as never, {} as never);
    const zhCtx: PluginUserContext = { ...enCtx, language: 'zh' };
    expect(JSON.stringify(await provider.getPage(zhCtx, 'home'))).toContain('生成于 09:30');
    expect(JSON.stringify(await provider.getPage(enCtx, 'home'))).toContain('Generated at 09:30');
  });

  it('英文：不存在的页面提示为 Page not found', async () => {
    const provider = new AiNewsProvider({} as never, {} as never);
    expect(JSON.stringify(await provider.getPage(enCtx, 'nope'))).toContain('Page not found');
  });
});
