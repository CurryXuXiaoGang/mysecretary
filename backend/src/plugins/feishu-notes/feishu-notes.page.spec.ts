import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Language } from '../../i18n/language';
import type { FeishuNote } from './feishu.client';
import type { FeishuClient } from './feishu.client';
import type { FeishuNotesTargets } from './feishu-notes.targets';
import type { FeishuConfig } from './feishu.config';
import type { AccessHandle, PluginUserContext } from '../plugin.types';
import { validatePage, validateActionResult, type PluginPage } from '../plugin-output';
import {
  buildNotConnectedPage,
  buildNeedsReauthPage,
  buildHomePage,
  buildUnavailablePage,
} from './feishu-notes.page';
import { FeishuNotesProvider } from './feishu-notes.provider';

// ── helpers ───────────────────────────────────────────────────────────────────

function makeCtx(opts: {
  language?: Language;
  timezone?: string;
  userId?: string;
  status: 'none' | 'connected' | 'needs_reauth';
  accessMock?: AccessHandle;
}): PluginUserContext {
  const access = opts.accessMock ?? { token: vi.fn().mockResolvedValue('tok-test'), invalidate: vi.fn().mockResolvedValue(undefined) };
  const ctx: PluginUserContext = {
    userId: opts.userId ?? 'u1',
    timezone: opts.timezone ?? 'Asia/Shanghai',
    language: opts.language ?? 'zh',
    now: new Date('2026-12-21T02:00:00Z'), // 10:00 Asia/Shanghai
  };
  if (opts.status !== 'none') {
    Object.assign(ctx, { account: { status: opts.status, access } });
  } else {
    Object.assign(ctx, { account: { status: 'none', access } });
  }
  return ctx;
}

// Dec 21 2026 09:30 Asia/Shanghai (UTC+8)
const NOTE_1: FeishuNote = {
  recordId: 'r1',
  title: '笔记标题一',
  content: '内容内容内容内容内容内容内容内容内容内容内容内容内容内容内容内容内容内容内容内容内容内容内容内容内容内容内容内容内容内容',
  tags: ['工作', '重要'],
  recordedAt: new Date('2026-12-21T01:30:00Z'),
  source: '聊天',
};
// Dec 20 2026 18:00 Asia/Shanghai (UTC+8)
const NOTE_2: FeishuNote = {
  recordId: 'r2',
  title: '笔记标题二',
  content: '另一条内容',
  tags: [],
  recordedAt: new Date('2026-12-20T10:00:00Z'),
  source: '插件页',
};

const TABLE_URL = 'https://base.feishu.cn/feiyi/app-test';

function makeClient(notes: FeishuNote[] = [NOTE_1, NOTE_2]): FeishuClient {
  return {
    recentNotes: vi.fn().mockResolvedValue(notes),
    addNote: vi.fn().mockResolvedValue({ recordId: 'r-new' }),
    searchNotes: vi.fn().mockResolvedValue([]),
    authorizeUrl: vi.fn().mockReturnValue('https://open.feishu.cn/authorize'),
    exchangeCode: vi.fn(),
    refresh: vi.fn(),
    createNotesBase: vi.fn(),
  } as unknown as FeishuClient;
}

function makeTargets(
  target: { appToken: string; tableId: string; tableUrl: string } | null = {
    appToken: 'app1',
    tableId: 'tbl1',
    tableUrl: TABLE_URL,
  },
): FeishuNotesTargets {
  return {
    get: vi.fn().mockResolvedValue(target),
    save: vi.fn().mockResolvedValue(undefined),
    deleteFor: vi.fn().mockResolvedValue(undefined),
  } as unknown as FeishuNotesTargets;
}

const CFG: FeishuConfig = {
  appId: 'id',
  appSecret: 'sec',
  baseUrl: 'https://open.feishu.cn',
  scopes: 'offline_access bitable:app',
  allowedUserIds: ['u1'],
};

function cardsOf(page: ReturnType<typeof buildHomePage>): Array<Record<string, unknown>> {
  return page.blocks.flatMap((b) => (b.type === 'card_list' ? (b.items as Array<Record<string, unknown>>) : []));
}

// ── pure function tests ───────────────────────────────────────────────────────

describe('buildNotConnectedPage', () => {
  it('zh: validatePage 通过，含未连接提示，含 app:open_detail 按钮', () => {
    const page = buildNotConnectedPage('zh');
    expect(() => validatePage(page)).not.toThrow();
    const json = JSON.stringify(page);
    expect(json).toContain('还没有连接飞书');
    expect(json).toContain('连接飞书');
    expect(json).toContain('app:open_detail');
    expect(json).toContain('"style":"primary"');
  });

  it('en: validatePage 通过，含英文提示，含 Connect Feishu 按钮', () => {
    const page = buildNotConnectedPage('en');
    expect(() => validatePage(page)).not.toThrow();
    const json = JSON.stringify(page);
    expect(json).toContain("You haven't connected Feishu yet");
    expect(json).toContain('Connect Feishu');
    expect(json).toContain('app:open_detail');
  });

  it('页面标题为「飞书笔记」/ "Feishu Notes"', () => {
    expect(buildNotConnectedPage('zh').title).toBe('飞书笔记');
    expect(buildNotConnectedPage('en').title).toBe('Feishu Notes');
  });
});

describe('buildNeedsReauthPage', () => {
  it('zh: validatePage 通过，含失效提示，含 app:open_detail 按钮', () => {
    const page = buildNeedsReauthPage('zh');
    expect(() => validatePage(page)).not.toThrow();
    const json = JSON.stringify(page);
    expect(json).toContain('飞书连接已失效，请重新连接');
    expect(json).toContain('app:open_detail');
  });

  it('en: validatePage 通过，含英文失效提示', () => {
    const page = buildNeedsReauthPage('en');
    expect(() => validatePage(page)).not.toThrow();
    expect(JSON.stringify(page)).toContain('Your Feishu connection has expired');
  });
});

describe('buildHomePage', () => {
  it('空笔记列表：validatePage 通过，含 input 积木和 empty 积木，不含 card_list', () => {
    const ctx = makeCtx({ status: 'connected' });
    const page = buildHomePage(ctx, []);
    expect(() => validatePage(page)).not.toThrow();
    const json = JSON.stringify(page);
    expect(json).toContain('"type":"input"');
    expect(json).toContain('写一条笔记');
    expect(json).toContain('"action":{"id":"add_note"}');
    expect(json).toContain('"type":"empty"');
    expect(json).not.toContain('card_list');
  });

  it('zh + 有笔记：含 section 和 card_list，分两个日期组（12月21日 和 12月20日）', () => {
    const ctx = makeCtx({ status: 'connected', timezone: 'Asia/Shanghai', language: 'zh' });
    const page = buildHomePage(ctx, [NOTE_1, NOTE_2], TABLE_URL);
    expect(() => validatePage(page)).not.toThrow();
    const json = JSON.stringify(page);
    expect(json).toContain('"type":"section"');
    expect(json).toContain('"type":"card_list"');
    expect(json).toContain('12月21日');
    expect(json).toContain('12月20日');
  });

  it('en + 有笔记：section 标题格式为 "Dec 21"', () => {
    const ctx = makeCtx({ status: 'connected', timezone: 'America/New_York', language: 'en' });
    // NOTE_1: 2026-12-21T01:30:00Z = Dec 20 in New York (UTC-5) → "Dec 20"
    const page = buildHomePage(ctx, [NOTE_1], TABLE_URL);
    expect(() => validatePage(page)).not.toThrow();
    expect(JSON.stringify(page)).toContain('Dec 20');
  });

  it('卡片 body 截断至 100 字', () => {
    const ctx = makeCtx({ status: 'connected' });
    const page = buildHomePage(ctx, [NOTE_1], TABLE_URL);
    const json = JSON.stringify(page);
    // NOTE_1.content is 90 chars × zh chars; body should be first 100 chars
    const parsed = JSON.parse(json);
    const cardList = parsed.blocks.find((b: any) => b.type === 'card_list');
    expect(cardList.items[0].body.length).toBeLessThanOrEqual(100);
  });

  it('tableUrl 存在时卡片含 link.url 和「在飞书打开」label', () => {
    const ctx = makeCtx({ status: 'connected' });
    const page = buildHomePage(ctx, [NOTE_1], TABLE_URL);
    const json = JSON.stringify(page);
    expect(json).toContain(TABLE_URL);
    expect(json).toContain('在飞书打开');
  });

  it('tableUrl 不存在时卡片不含 link', () => {
    const ctx = makeCtx({ status: 'connected' });
    const page = buildHomePage(ctx, [NOTE_1]);
    expect(JSON.stringify(page)).not.toContain('在飞书打开');
  });

  it('空状态文案 zh / en 逐字一致', () => {
    const ctxZh = makeCtx({ status: 'connected', language: 'zh' });
    const ctxEn = makeCtx({ status: 'connected', language: 'en' });
    expect(JSON.stringify(buildHomePage(ctxZh, []))).toContain('还没有笔记，对秘书说「记一下……」试试');
    expect(JSON.stringify(buildHomePage(ctxEn, []))).toContain('No notes yet. Try telling your assistant “note this…”');
  });
});

describe('buildHomePage – 专供复制的全文 copy_text', () => {
  const ctx = makeCtx({ status: 'connected' });

  function note(i: number, len: number, over: Partial<FeishuNote> = {}): FeishuNote {
    return {
      recordId: `r${i}`,
      title: `标题${i}`,
      content: '字'.repeat(len),
      tags: [],
      recordedAt: new Date(Date.UTC(2026, 11, 21, 1, 30) - i * 60_000),
      source: '插件页',
      ...over,
    };
  }

  const byteLen = (s: string) => Buffer.byteLength(s, 'utf8');

  it('比 100 字长的笔记带全文，内容是正文全部，不含标题、标签和时间', () => {
    const n = note(1, 150, { tags: ['工作'] });
    const [card] = cardsOf(buildHomePage(ctx, [n], TABLE_URL));
    expect(card.copy_text).toBe(n.content);
    expect(card.body).toBe(n.content.slice(0, 100));
  });

  it('不超过 100 字的笔记不带全文（恰好 100 字也不带）', () => {
    const cards = cardsOf(buildHomePage(ctx, [note(1, 60), note(2, 100)], TABLE_URL));
    expect(cards).toHaveLength(2);
    for (const card of cards) expect(card).not.toHaveProperty('copy_text');
  });

  it('30 条各 2000 字：只有最靠前的若干条带全文，合计不超过 24 KB，整页仍合格', () => {
    const notes = Array.from({ length: 30 }, (_, i) => note(i, 2000));
    const page = buildHomePage(ctx, notes, TABLE_URL);
    expect(() => validatePage(page)).not.toThrow();
    const cards = cardsOf(page);
    const withFull = cards.filter((c) => typeof c.copy_text === 'string');
    const total = withFull.reduce((sum, c) => sum + byteLen(c.copy_text as string), 0);
    expect(total).toBeLessThanOrEqual(24 * 1024);
    expect(withFull.length).toBeGreaterThan(0);
    expect(withFull.length).toBeLessThan(30);
    // 带全文的必须是列表最靠前（最新）的那几条
    const firstWithout = cards.findIndex((c) => !('copy_text' in c));
    expect(cards.slice(0, firstWithout).every((c) => 'copy_text' in c)).toBe(true);
    expect(cards.slice(firstWithout).every((c) => !('copy_text' in c))).toBe(true);
  });

  it('前面的长笔记放不下时，后面较短的笔记仍可以带全文，合计不超过 24 KB', () => {
    const notes = [note(0, 2000), note(1, 2000), note(2, 2000), note(3, 2000), note(4, 2000), note(5, 150)];
    const cards = cardsOf(buildHomePage(ctx, notes, TABLE_URL));
    expect(cards.map((c) => 'copy_text' in c)).toEqual([true, true, true, true, false, true]);
  });

  it('没有日期的长笔记排在最后，取回来时在最前面也不占前面的额度：最新的 4 条长笔记都带全文', () => {
    // 24 KB 正好够 4 条 2000 字的
    const undated = note(99, 2000, { recordedAt: null });
    const dated = Array.from({ length: 29 }, (_, i) =>
      note(i, i < 4 ? 2000 : 60, { recordedAt: new Date(Date.UTC(2026, 11, 21 - i, 1)) }));
    const shown = [...dated, undated];
    const cards = cardsOf(validatePage(buildHomePage(ctx, [undated, ...dated], TABLE_URL)));
    expect(cards.map((c) => c.title)).toEqual(shown.map((n) => n.title));
    expect(cards.map((c) => 'copy_text' in c)).toEqual(shown.map((_, i) => i < 4));
  });

  it('最坏情况：30 条笔记，标题 80 字、5 个 20 字的标签、很长的链接、2000 字正文，整页仍不超过 64 KB', () => {
    const longUrl = `https://base.feishu.cn/${'a'.repeat(180)}`;
    const notes = Array.from({ length: 30 }, (_, i) =>
      note(i, 2000, {
        title: '题'.repeat(80),
        tags: Array.from({ length: 5 }, () => '标'.repeat(20)),
        recordedAt: new Date(Date.UTC(2026, 11, 21 - Math.floor(i / 2), 1, 30)),
      }),
    );
    expect(() => validatePage(buildHomePage(ctx, notes, longUrl))).not.toThrow();
  });

  it('飞书里被改到超过 2000 字的笔记，全文只取前 2000 字，整页仍合格', () => {
    const n = note(1, 2500);
    const page = buildHomePage(ctx, [n], TABLE_URL);
    expect(() => validatePage(page)).not.toThrow();
    expect((cardsOf(page)[0].copy_text as string).length).toBe(2000);
  });
});

describe('buildHomePage – 在飞书里直接改过、超过允许长度的笔记', () => {
  const ctx = makeCtx({ status: 'connected' });
  const home = (over: Partial<FeishuNote>) => validatePage(buildHomePage(ctx, [{ ...NOTE_1, ...over }, NOTE_2], TABLE_URL));

  it('标题 100 字：页面合格，显示前 80 个字，其余笔记照常', () => {
    const title = '一二三四五六七八九十'.repeat(10);
    const cards = cardsOf(home({ title }));
    expect(cards.map((c) => c.title)).toEqual([title.slice(0, 80), NOTE_2.title]);
  });

  it('8 个标签：页面合格，显示前 5 个；超过 20 字的标签显示前 20 个字', () => {
    const tags = ['标'.repeat(25), '二', '三', '四', '五', '六', '七', '八'];
    expect(cardsOf(home({ tags }))[0].tags).toEqual(['标'.repeat(20), '二', '三', '四', '五']);
  });

  it('截到的地方正好是一个 emoji：整个不要，不留半个', () => {
    const [card] = cardsOf(home({ title: `${'题'.repeat(79)}💧`, tags: [`${'标'.repeat(19)}💧`], content: `${'字'.repeat(99)}💧` }));
    expect(card).toMatchObject({ title: '题'.repeat(79), tags: ['标'.repeat(19)], body: '字'.repeat(99) });
    const [long] = cardsOf(home({ content: `${'字'.repeat(1999)}💧` }));
    expect(long.copy_text).toBe('字'.repeat(1999));
  });
});

describe('buildUnavailablePage', () => {
  it('zh: validatePage 通过，含「飞书暂时不可用」', () => {
    const page = buildUnavailablePage('zh');
    expect(() => validatePage(page)).not.toThrow();
    expect(JSON.stringify(page)).toContain('飞书暂时不可用');
  });

  it('en: validatePage 通过，含英文不可用提示', () => {
    const page = buildUnavailablePage('en');
    expect(() => validatePage(page)).not.toThrow();
    expect(JSON.stringify(page)).toContain('temporarily unavailable');
  });

  it('页面标题为「飞书笔记」/ "Feishu Notes"', () => {
    expect(buildUnavailablePage('zh').title).toBe('飞书笔记');
    expect(buildUnavailablePage('en').title).toBe('Feishu Notes');
  });
});

// ── provider tests ───────────────────────────────────────────────────────────

describe('FeishuNotesProvider.getPage', () => {
  let client: FeishuClient;
  let targets: FeishuNotesTargets;
  let provider: FeishuNotesProvider;

  beforeEach(() => {
    client = makeClient();
    targets = makeTargets();
    provider = new FeishuNotesProvider(client, targets, CFG);
  });

  it('status=none → 返回未连接页，validatePage 通过，不调用 client', async () => {
    const ctx = makeCtx({ status: 'none' });
    const page = await provider.getPage(ctx, 'home');
    expect(() => validatePage(page)).not.toThrow();
    expect(JSON.stringify(page)).toContain('还没有连接飞书');
    expect(client.recentNotes).not.toHaveBeenCalled();
  });

  it('status=needs_reauth → 返回需要重连页，validatePage 通过，不调用 client', async () => {
    const ctx = makeCtx({ status: 'needs_reauth' });
    const page = await provider.getPage(ctx, 'home');
    expect(() => validatePage(page)).not.toThrow();
    expect(JSON.stringify(page)).toContain('飞书连接已失效，请重新连接');
    expect(client.recentNotes).not.toHaveBeenCalled();
  });

  it('status=connected, no target → buildHomePage(ctx, []) — 空状态页', async () => {
    targets = makeTargets(null);
    provider = new FeishuNotesProvider(client, targets, CFG);
    const ctx = makeCtx({ status: 'connected' });
    const page = await provider.getPage(ctx, 'home');
    expect(() => validatePage(page)).not.toThrow();
    expect(JSON.stringify(page)).toContain('"type":"empty"');
    expect(client.recentNotes).not.toHaveBeenCalled();
  });

  it('status=connected, 有笔记 → recentNotes(token, target, 30) 被调用，返回首页', async () => {
    const access: AccessHandle = { token: vi.fn().mockResolvedValue('tok-abc'), invalidate: vi.fn().mockResolvedValue(undefined) };
    const ctx = makeCtx({ status: 'connected', accessMock: access });
    const page = await provider.getPage(ctx, 'home');
    expect(() => validatePage(page)).not.toThrow();
    expect(access.token).toHaveBeenCalledOnce();
    expect(client.recentNotes).toHaveBeenCalledWith(
      'tok-abc',
      expect.objectContaining({ appToken: 'app1', tableId: 'tbl1' }),
      30,
    );
    expect(JSON.stringify(page)).toContain('card_list');
  });

  it('页面名称不是 home 时也返回合格页面（不抛错）', async () => {
    const ctx = makeCtx({ status: 'none' });
    const page = await provider.getPage(ctx, 'other');
    expect(() => validatePage(page)).not.toThrow();
  });

  it('recentNotes 抛错 → 返回飞书暂时不可用页，validatePage 通过，不抛', async () => {
    const failingClient = {
      recentNotes: vi.fn().mockRejectedValue(new Error('rate limit')),
      addNote: vi.fn().mockResolvedValue({ recordId: 'r-new' }),
      searchNotes: vi.fn().mockResolvedValue([]),
      authorizeUrl: vi.fn().mockReturnValue('https://open.feishu.cn/authorize'),
      exchangeCode: vi.fn(),
      refresh: vi.fn(),
      createNotesBase: vi.fn(),
    } as unknown as FeishuClient;
    const failingProvider = new FeishuNotesProvider(failingClient, targets, CFG);
    const ctx = makeCtx({ status: 'connected' });
    const page = await failingProvider.getPage(ctx, 'home');
    expect(() => validatePage(page)).not.toThrow();
    expect(JSON.stringify(page)).toContain('飞书暂时不可用');
  });
});

describe('FeishuNotesProvider.handleAction', () => {
  let client: FeishuClient;
  let targets: FeishuNotesTargets;
  let provider: FeishuNotesProvider;

  beforeEach(() => {
    client = makeClient([]);
    targets = makeTargets();
    provider = new FeishuNotesProvider(client, targets, CFG);
  });

  it('action=add_note, zh → addNote 以 source 插件页 调用，result.toast=「已记到飞书」，result.page validatePage 通过', async () => {
    const access: AccessHandle = { token: vi.fn().mockResolvedValue('tok-x'), invalidate: vi.fn().mockResolvedValue(undefined) };
    const ctx = makeCtx({ status: 'connected', accessMock: access });
    const result = await provider.handleAction(ctx, { action: 'add_note', text: '周末给爸妈打电话' });
    expect(() => validateActionResult(result)).not.toThrow();
    expect((result as any).toast).toBe('已记到飞书');
    expect(() => validatePage((result as any).page)).not.toThrow();
    expect(client.addNote).toHaveBeenCalledWith(
      'tok-x',
      expect.objectContaining({ appToken: 'app1', tableId: 'tbl1' }),
      expect.objectContaining({ content: '周末给爸妈打电话', source: '插件页' }),
    );
  });

  it('action=add_note, en → toast="Saved to Feishu"', async () => {
    const ctx = makeCtx({ status: 'connected', language: 'en' });
    const result = await provider.handleAction(ctx, { action: 'add_note', text: 'Buy groceries' });
    expect((result as any).toast).toBe('Saved to Feishu');
  });

  it('action=add_note, text 长于 20 字 → addNote 的 title 为前 20 字', async () => {
    const ctx = makeCtx({ status: 'connected' });
    const longText = '12345678901234567890超出二十字了';
    await provider.handleAction(ctx, { action: 'add_note', text: longText });
    expect(client.addNote).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(Object),
      expect.objectContaining({ title: longText.slice(0, 20) }),
    );
  });

  it.each([
    { isTestAccount: false, prefix: '' },
    { isTestAccount: true, prefix: '【测试账户添加】' },
  ])('action=add_note, 第 20 个字的位置正好是 emoji → 标题是前 19 个字，不留半个，前缀照旧（测试账户：$isTestAccount）', async ({ isTestAccount, prefix }) => {
    const text = `${'字'.repeat(19)}💧后面还有字`;
    await provider.handleAction({ ...makeCtx({ status: 'connected' }), isTestAccount }, { action: 'add_note', text });
    expect(client.addNote).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(Object),
      expect.objectContaining({ title: `${prefix}${'字'.repeat(19)}`, content: text }),
    );
  });

  it('action=other → 返回 {}，validateActionResult 通过，不调用 addNote', async () => {
    const ctx = makeCtx({ status: 'connected' });
    const result = await provider.handleAction(ctx, { action: 'other' });
    expect(() => validateActionResult(result)).not.toThrow();
    expect(result).toEqual({});
    expect(client.addNote).not.toHaveBeenCalled();
  });

  it('写进去了、取列表失败 → 给带输入框和警告的新页面（两端收到新页面才清空输入框），toast 仍是「已记到飞书」，只写入一次', async () => {
    vi.mocked(client.recentNotes).mockRejectedValue(new Error('timeout'));
    const ctx = makeCtx({ status: 'connected' });
    const { page, toast } = validateActionResult(
      await provider.handleAction(ctx, { action: 'add_note', text: '周末给爸妈打电话' }),
    );
    expect(toast).toBe('已记到飞书');
    expect(page?.blocks).toEqual([
      { type: 'input', placeholder: '写一条笔记', multiline: true, submitLabel: '记下', action: { id: 'add_note' } },
      { type: 'notice', tone: 'warning', text: '已经记到飞书了，只是最近的笔记没取到，稍后再打开看' },
    ]);
    expect(client.addNote).toHaveBeenCalledOnce();
  });

  it('写进去了、取列表失败：标题和输入框与首页相同；英文界面没有汉字', async () => {
    vi.mocked(client.recentNotes).mockRejectedValue(new Error('timeout'));
    for (const language of ['zh', 'en'] as const) {
      const ctx = makeCtx({ status: 'connected', language });
      const { page, toast } = validateActionResult(
        await provider.handleAction(ctx, { action: 'add_note', text: 'Buy milk' }),
      );
      const home = buildHomePage(ctx, []);
      expect(page?.title).toBe(home.title);
      expect(page?.blocks[0]).toEqual(home.blocks[0]);
      if (language === 'en') {
        expect(page?.blocks[1]).toMatchObject({ text: "Saved to Feishu. Your recent notes couldn't be loaded, so check back later." });
        expect(JSON.stringify({ page, toast })).not.toMatch(/[一-鿿]/);
      }
    }
  });

  it('addNote 抛错 → toast 含「飞书暂时不可用」，没有 page（写的字要留着），addNote 只调用一次（不重复写入）', async () => {
    const failingClient = {
      recentNotes: vi.fn().mockResolvedValue([]),
      addNote: vi.fn().mockRejectedValue(new Error('timeout')),
      searchNotes: vi.fn().mockResolvedValue([]),
      authorizeUrl: vi.fn().mockReturnValue('https://open.feishu.cn/authorize'),
      exchangeCode: vi.fn(),
      refresh: vi.fn(),
      createNotesBase: vi.fn(),
    } as unknown as FeishuClient;
    const failingProvider = new FeishuNotesProvider(failingClient, targets, CFG);
    const ctx = makeCtx({ status: 'connected' });
    const result = await failingProvider.handleAction(ctx, { action: 'add_note', text: '测试内容' });
    expect(() => validateActionResult(result)).not.toThrow();
    expect((result as any).toast).toContain('飞书暂时不可用');
    expect(result).not.toHaveProperty('page');
    expect(result).toMatchObject({ failed: true });
    expect((failingClient as any).addNote).toHaveBeenCalledOnce();
  });
});

describe('buildHomePage – 分组封顶（一页最多 60 个积木，最多 29 组）', () => {
  // 第 i 条笔记记在 12 月 25 日往前数 daysAgo 天（上海时间上午 11 点前后）；daysAgo 为 null 表示记录时间未知
  function noteAt(i: number, daysAgo: number | null, over: Partial<FeishuNote> = {}): FeishuNote {
    return {
      recordId: `r${i}`,
      title: `笔记${i}`,
      content: `内容${i}`,
      tags: [],
      recordedAt: daysAgo === null ? null : new Date(Date.UTC(2026, 11, 25 - daysAgo, 3, 0, 0) - i * 60_000),
      source: '聊天',
      ...over,
    };
  }

  const sectionTitles = (page: PluginPage) =>
    page.blocks.filter((b) => b.type === 'section').map((b) => (b as { title: string }).title);
  const listTitles = (page: PluginPage) =>
    page.blocks
      .filter((b) => b.type === 'card_list')
      .map((b) => (b as { items: Array<{ title: string }> }).items.map((c) => c.title));

  it('最近 30 条笔记落在 30 个不同的日期：页面合格，28 个日期组加 1 个「更早」，30 条笔记一条不少', () => {
    const ctx = makeCtx({ status: 'connected' });
    const notes = Array.from({ length: 30 }, (_, i) => noteAt(i, i));
    const page = buildHomePage(ctx, notes, TABLE_URL);

    expect(() => validatePage(page)).not.toThrow();
    expect(page.blocks.length).toBe(1 + 29 * 2);
    const titles = sectionTitles(page);
    expect(titles).toHaveLength(29);
    expect(titles[0]).toBe('12月25日');
    expect(titles[27]).toBe('11月28日');
    expect(titles[28]).toBe('更早');
    expect(titles).not.toContain('未知日期');

    const lists = listTitles(page);
    expect(lists[28]).toEqual(['笔记28', '笔记29']); // 最早的 2 条，最新在前
    expect(lists.flat().sort()).toEqual(notes.map((n) => n.title).sort());
  });

  it('最近 30 条笔记落在 29 个不同的日期（有一天记了两条）：29 组，没有「更早」', () => {
    const ctx = makeCtx({ status: 'connected' });
    const offsets = [0, 0, ...Array.from({ length: 28 }, (_, k) => k + 1)];
    const notes = offsets.map((d, i) => noteAt(i, d));
    const page = buildHomePage(ctx, notes, TABLE_URL);

    expect(() => validatePage(page)).not.toThrow();
    expect(page.blocks.length).toBe(59);
    const titles = sectionTitles(page);
    expect(titles).toHaveLength(29);
    expect(titles).not.toContain('更早');
    expect(listTitles(page)[0]).toEqual(['笔记0', '笔记1']);
  });

  it('29 个日期再加 1 条记录时间未知的笔记：28 个日期组加「更早」，未知的并进「更早」，不再单独出现「未知日期」', () => {
    const ctx = makeCtx({ status: 'connected' });
    const notes = [...Array.from({ length: 29 }, (_, i) => noteAt(i, i)), noteAt(29, null)];
    const page = buildHomePage(ctx, notes, TABLE_URL);

    expect(() => validatePage(page)).not.toThrow();
    const titles = sectionTitles(page);
    expect(titles).toHaveLength(29);
    expect(titles[28]).toBe('更早');
    expect(titles).not.toContain('未知日期');
    expect(listTitles(page)[28]).toEqual(['笔记28', '笔记29']);
  });

  it('不到上限时，记录时间未知的笔记仍然单独一组「未知日期」，和以前一样', () => {
    const ctx = makeCtx({ status: 'connected' });
    const page = buildHomePage(ctx, [noteAt(0, 0), noteAt(1, null)], TABLE_URL);
    expect(sectionTitles(page)).toEqual(['12月25日', '未知日期']);
  });

  it('英文界面：合并出来的那一组标题是 Earlier，整页没有汉字', () => {
    const ctx = makeCtx({ status: 'connected', language: 'en' });
    const notes = Array.from({ length: 30 }, (_, i) =>
      noteAt(i, i, { title: `note ${i}`, content: `text ${i}` }),
    );
    const page = buildHomePage(ctx, notes);

    expect(() => validatePage(page)).not.toThrow();
    expect(sectionTitles(page)[28]).toBe('Earlier');
    expect(JSON.stringify(page)).not.toMatch(/[一-鿿]/);
  });

  it('最坏情况：30 条笔记各在不同日期，标题 80 字、5 个 20 字的标签、很长的链接、2000 字正文，整页仍合格且全文合计不超过 24 KB', () => {
    const ctx = makeCtx({ status: 'connected' });
    const notes = Array.from({ length: 30 }, (_, i) =>
      noteAt(i, i, { title: '题'.repeat(80), content: '字'.repeat(2000), tags: Array.from({ length: 5 }, () => '标'.repeat(20)) }),
    );
    const page = buildHomePage(ctx, notes, `https://base.feishu.cn/${'a'.repeat(180)}`);

    expect(() => validatePage(page)).not.toThrow();
    const cards = page.blocks.flatMap((b) => (b.type === 'card_list' ? (b.items as Array<Record<string, unknown>>) : []));
    expect(cards).toHaveLength(30);
    const fullBytes = cards.reduce((sum, c) => sum + (typeof c.copy_text === 'string' ? Buffer.byteLength(c.copy_text, 'utf8') : 0), 0);
    expect(fullBytes).toBeLessThanOrEqual(24 * 1024);
  });
});

describe('FeishuNotesProvider.handleAction – 30 个不同日期时「写一条」之后的页面', () => {
  it('add_note 之后刷新出来的页面合格，toast 仍是「已记到飞书」，页面里有「更早」', async () => {
    const notes = Array.from({ length: 30 }, (_, i): FeishuNote => ({
      recordId: `r${i}`,
      title: `笔记${i}`,
      content: `内容${i}`,
      tags: [],
      recordedAt: new Date(Date.UTC(2026, 11, 25 - i, 3, 0, 0)),
      source: '聊天',
    }));
    const provider = new FeishuNotesProvider(makeClient(notes), makeTargets(), CFG);
    const result = await provider.handleAction(makeCtx({ status: 'connected' }), { action: 'add_note', text: '周末给爸妈打电话' });

    expect(() => validateActionResult(result)).not.toThrow();
    expect((result as { toast?: string }).toast).toBe('已记到飞书');
    expect(JSON.stringify((result as { page?: unknown }).page)).toContain('更早');
  });
});
