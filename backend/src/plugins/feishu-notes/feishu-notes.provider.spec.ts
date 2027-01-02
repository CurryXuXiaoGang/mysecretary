// backend/src/plugins/feishu-notes/feishu-notes.provider.spec.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PluginRegistry } from '../plugin-registry';
import { validateChatCard } from '../plugin-output';
import { FeishuNotesProvider } from './feishu-notes.provider';
import type { FeishuClient, FeishuNote } from './feishu.client';
import type { FeishuNotesTargets } from './feishu-notes.targets';
import type { FeishuConfig } from './feishu.config';
import type { PluginUserContext } from '../plugin.types';

// ── fixtures ──────────────────────────────────────────────────────────────

const fakeTarget = {
  appToken: 'app001',
  tableId:  'tbl001',
  tableUrl: 'https://feishu.cn/base/app001?table=tbl001',
};

const NOW = new Date('2026-12-21T10:00:00Z');

// A note recorded 2 days before NOW — always inside a 7-day window
const fakeNote: FeishuNote = {
  recordId:   'rec001',
  title:      '下周三和客户A过合同',
  content:    '下周三下午三点在客户A办公室过合同，记得带身份证和印章，另外确认一下合同金额。',
  tags:       ['合同', '客户A'],
  recordedAt: new Date(NOW.getTime() - 2 * 24 * 60 * 60 * 1000),
  source:     '聊天',
};

function makeClient(): FeishuClient {
  return {
    addNote:         vi.fn().mockResolvedValue({ recordId: 'rec-new-001' }),
    searchNotes:     vi.fn().mockResolvedValue([fakeNote]),
    recentNotes:     vi.fn().mockResolvedValue([fakeNote]),
    authorizeUrl:    vi.fn().mockReturnValue('https://open.feishu.cn/authorize'),
    exchangeCode:    vi.fn().mockResolvedValue({}),
    refresh:         vi.fn().mockResolvedValue({}),
    createNotesBase: vi.fn().mockResolvedValue({ appToken: 'app001', tableId: 'tbl001', url: fakeTarget.tableUrl }),
  } as unknown as FeishuClient;
}

function makeTargets(): FeishuNotesTargets {
  return {
    get:       vi.fn().mockResolvedValue(fakeTarget),
    save:      vi.fn().mockResolvedValue(undefined),
    deleteFor: vi.fn().mockResolvedValue(undefined),
  } as unknown as FeishuNotesTargets;
}

const allowedCfg: FeishuConfig = {
  appId:          'test_app_id',
  appSecret:      'test_app_secret',
  baseUrl:        'https://open.feishu.cn',
  scopes:         'offline_access bitable:app',
  allowedUserIds: ['u-allowed-1'],
};

const FAKE_TOKEN = 'fake-access-token';

function makeCtx(overrides: Partial<PluginUserContext> = {}): PluginUserContext {
  return {
    userId:   'u-allowed-1',
    timezone: 'Asia/Shanghai',
    language: 'zh',
    now:      NOW,
    account:  {
      status: 'connected' as const,
      access: { token: vi.fn().mockResolvedValue(FAKE_TOKEN), invalidate: vi.fn().mockResolvedValue(undefined) },
    },
    ...overrides,
  };
}

// ── registry ──────────────────────────────────────────────────────────────

describe('FeishuNotesProvider: PluginRegistry accepts it', () => {
  it('new PluginRegistry([provider]) does not throw', () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    expect(() => new PluginRegistry([provider])).not.toThrow();
  });
});

// ── manifest ──────────────────────────────────────────────────────────────

describe('FeishuNotesProvider: manifest', () => {
  let provider: FeishuNotesProvider;
  beforeEach(() => { provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg); });

  it('id = "feishu-notes"', () => {
    expect(provider.manifest.id).toBe('feishu-notes');
  });

  it('name zh = "飞书笔记", en = "Feishu Notes"', () => {
    expect(provider.manifest.name.zh).toBe('飞书笔记');
    expect(provider.manifest.name.en).toBe('Feishu Notes');
  });

  it('icon glyph zh = "笔", en = "FN", color = "#3370FF"', () => {
    expect(provider.manifest.icon.glyph.zh).toBe('笔');
    expect(provider.manifest.icon.glyph.en).toBe('FN');
    expect(provider.manifest.icon.color).toBe('#3370FF');
  });

  it('intro exact text zh + en', () => {
    expect(provider.manifest.intro.zh).toBe('说一句就记下，存进你的飞书');
    expect(provider.manifest.intro.en).toBe('Say it once and it is saved to your Feishu');
  });

  it('description exact text', () => {
    expect(provider.manifest.description.zh).toBe(
      '对秘书说"记一下……"，笔记就存进你自己飞书里的多维表格，在 App 里也能翻看。',
    );
    expect(provider.manifest.description.en).toBe(
      'Tell your assistant "note this…" and it is saved to a Base in your own Feishu, which you can also browse in the app.',
    );
  });

  it('dataLocation exact text', () => {
    expect(provider.manifest.dataLocation.zh).toBe('笔记存在你自己飞书里的「我的秘书笔记」多维表格');
    expect(provider.manifest.dataLocation.en).toBe('Notes are stored in the "My Secretary Notes" Base in your own Feishu');
  });

  it('willDo has 3 items with exact text', () => {
    expect(provider.manifest.willDo).toHaveLength(3);
    expect(provider.manifest.willDo[2]).toEqual({ zh: '在你的飞书里建一个只给你用的应用', en: 'Create an app in your Feishu that is just for you' });
    expect(provider.manifest.willDo[0].zh).toBe('把你让它记的内容写进这张表');
    expect(provider.manifest.willDo[0].en).toBe('Write what you ask it to note into that Base');
    expect(provider.manifest.willDo[1].zh).toBe('读这张表里的笔记，用来列出和搜索');
    expect(provider.manifest.willDo[1].en).toBe('Read notes from that Base to list and search them');
  });

  it('cannotDo has 2 items with exact text', () => {
    expect(provider.manifest.cannotDo).toHaveLength(2);
    expect(provider.manifest.cannotDo[0].zh).toBe('你的日程、聊天记录和其他插件的数据');
    expect(provider.manifest.cannotDo[0].en).toBe("Your schedule, chat history, or other plugins' data");
    expect(provider.manifest.cannotDo[1].zh).toBe('你飞书里多维表格以外的文档、消息和日历');
    expect(provider.manifest.cannotDo[1].en).toBe('Documents other than Bases, messages and calendars in your Feishu');
  });

  it('needsAccount = true, hasDailyCard = false', () => {
    expect(provider.manifest.needsAccount).toBe(true);
    expect(provider.manifest.hasDailyCard).toBe(false);
  });
});

// ── account ───────────────────────────────────────────────────────────────

describe('FeishuNotesProvider: account', () => {
  it('account.serviceName zh = "飞书", en = "Feishu"', () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    expect(provider.account.serviceName.zh).toBe('飞书');
    expect(provider.account.serviceName.en).toBe('Feishu');
  });

  it('account.connector is defined', () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    expect(provider.account.connector).toBeDefined();
  });
});

// ── allowlist ─────────────────────────────────────────────────────────────

describe('FeishuNotesProvider: isAvailableTo', () => {
  it('user in allowedUserIds → true', () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    expect(provider.isAvailableTo({ userId: 'u-allowed-1', language: 'zh' })).toBe(true);
  });

  it('user NOT in allowedUserIds → false', () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    expect(provider.isAvailableTo({ userId: 'u-other-99', language: 'zh' })).toBe(false);
  });

  it('empty allowedUserIds → false for any user', () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), {
      ...allowedCfg, allowedUserIds: [],
    });
    expect(provider.isAvailableTo({ userId: 'u-allowed-1', language: 'zh' })).toBe(false);
  });

  it('allowedUserIds with number-converted strings → matches', () => {
    // readFeishuConfig converts numbers to strings; test that string compare works
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), {
      ...allowedCfg, allowedUserIds: ['42'],
    });
    expect(provider.isAvailableTo({ userId: '42', language: 'zh' })).toBe(true);
    expect(provider.isAvailableTo({ userId: 42 as unknown as string, language: 'zh' })).toBe(false); // number !== string
  });
});

// ── capabilities shape ────────────────────────────────────────────────────

describe('FeishuNotesProvider: capabilities shape', () => {
  it('has exactly 3 capabilities named add_note / search_notes / recent_notes', () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    expect(provider.capabilities).toHaveLength(3);
    expect(provider.capabilities.map(c => c.name)).toEqual(['add_note', 'search_notes', 'recent_notes']);
  });

  it('add_note changesData = true; search_notes + recent_notes changesData = false', () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    expect(provider.capabilities[0].changesData).toBe(true);
    expect(provider.capabilities[1].changesData).toBe(false);
    expect(provider.capabilities[2].changesData).toBe(false);
  });

  // 记笔记和建任务的分界写在说明里（spec「记一条笔记」）：按关键短语断言，不逐字
  it('add_note description zh 写明四条分界和直接排日程照旧，不超过 200 字', () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    const zh = provider.capabilities[0].description.zh;
    expect(zh).toContain('要记住的信息');
    expect(zh).toContain('要去做的事建任务');
    expect(zh).toContain('先问哪天做');
    expect(zh).toContain('时长照旧自己估');
    expect(zh).toContain('记到飞书');
    expect(zh).toContain('有时间也一样');
    expect(zh).toContain('先问放笔记还是日历');
    expect(zh).toContain('照旧自己排');
    expect(zh.length).toBeLessThanOrEqual(200);
  });

  it('add_note description en 写明同样的分界，不超过 200 字', () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    const en = provider.capabilities[0].description.en;
    expect(en).toContain('info to remember');
    expect(en).toContain('To-dos are tasks');
    expect(en).toContain('create_task');
    expect(en).toContain('ask when');
    expect(en).toContain('even if dated');
    expect(en).toContain('note or calendar');
    expect(en.length).toBeLessThanOrEqual(200);
  });

  it('search_notes description zh = "搜笔记", en = "Search notes"', () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    expect(provider.capabilities[1].description.zh).toBe('搜笔记');
    expect(provider.capabilities[1].description.en).toBe('Search notes');
  });

  it('recent_notes description zh = "看最近的笔记", en = "Recent notes"', () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    expect(provider.capabilities[2].description.zh).toBe('看最近的笔记');
    expect(provider.capabilities[2].description.en).toBe('Recent notes');
  });
});

// ── add_note ──────────────────────────────────────────────────────────────

describe('FeishuNotesProvider: add_note', () => {
  it('calls client.addNote with token, target, source="聊天", and returns {saved:true,title,tags}', async () => {
    const client = makeClient();
    const targets = makeTargets();
    const provider = new FeishuNotesProvider(client, targets, allowedCfg);
    const ctx = makeCtx();
    const { result } = await provider.capabilities[0].invoke(ctx, {
      content: '明天早上九点开会',
      title:   '开会提醒',
      tags:    ['工作'],
    });
    expect(client.addNote).toHaveBeenCalledWith(
      FAKE_TOKEN,
      expect.objectContaining({ appToken: 'app001', tableId: 'tbl001' }),
      expect.objectContaining({ title: '开会提醒', content: '明天早上九点开会', tags: ['工作'], source: '聊天' }),
    );
    expect(result).toMatchObject({ saved: true, title: '开会提醒', tags: ['工作'] });
  });

  it('without title: uses first 20 chars of content as title', async () => {
    const client = makeClient();
    const provider = new FeishuNotesProvider(client, makeTargets(), allowedCfg);
    const ctx = makeCtx();
    const longContent = '这是一段很长的笔记内容，超过了二十个字，测试截断行为';
    await provider.capabilities[0].invoke(ctx, { content: longContent });
    expect(client.addNote).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(Object),
      expect.objectContaining({ title: longContent.slice(0, 20) }),
    );
  });

  it('content exactly 20 chars → title = full content', async () => {
    const client = makeClient();
    const provider = new FeishuNotesProvider(client, makeTargets(), allowedCfg);
    const ctx = makeCtx();
    const content = '这是恰好二十个字的内容嗯嗯嗯嗯嗯嗯';  // exactly 20 CJK chars
    await provider.capabilities[0].invoke(ctx, { content });
    expect(client.addNote).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(Object),
      expect.objectContaining({ title: content }),
    );
  });

  it('card passes validateChatCard', async () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    const ctx = makeCtx();
    const { card } = await provider.capabilities[0].invoke(ctx, {
      content: '买牛奶',
      tags:    ['购物'],
    });
    expect(() => validateChatCard(card)).not.toThrow();
  });

  it('card body is content truncated to 100 chars', async () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    const ctx = makeCtx();
    const longContent = '字'.repeat(200);
    const { card } = await provider.capabilities[0].invoke(ctx, { content: longContent });
    const blocks = (card as { blocks: Array<{ type: string; items?: Array<{ body?: string }> }> }).blocks;
    const items = blocks.flatMap((b) => (b.type === 'card_list' ? b.items! : []));
    expect(items[0].body).toBe('字'.repeat(100));
  });

  it('card link url = tableUrl, label = "在飞书打开" (zh)', async () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    const ctx = makeCtx();
    const { card } = await provider.capabilities[0].invoke(ctx, { content: '测试' });
    const json = JSON.stringify(card);
    expect(json).toContain(fakeTarget.tableUrl);
    expect(json).toContain('在飞书打开');
  });

  it('card link label = "Open in Feishu" for English context', async () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    const ctx = makeCtx({ language: 'en' });
    const { card } = await provider.capabilities[0].invoke(ctx, { content: 'test' });
    expect(JSON.stringify(card)).toContain('Open in Feishu');
    expect(JSON.stringify(card)).not.toMatch(/[一-鿿]/);
  });

  it('recordedAt passed to client.addNote equals ctx.now', async () => {
    const client = makeClient();
    const provider = new FeishuNotesProvider(client, makeTargets(), allowedCfg);
    const ctx = makeCtx();
    await provider.capabilities[0].invoke(ctx, { content: '时间测试' });
    expect(client.addNote).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(Object),
      expect.objectContaining({ recordedAt: NOW }),
    );
  });
});

// ── search_notes ──────────────────────────────────────────────────────────

describe('FeishuNotesProvider: search_notes', () => {
  it('calls client.searchNotes(token, target, keyword, 10)', async () => {
    const client = makeClient();
    const provider = new FeishuNotesProvider(client, makeTargets(), allowedCfg);
    const ctx = makeCtx();
    await provider.capabilities[1].invoke(ctx, { keyword: '合同' });
    expect(client.searchNotes).toHaveBeenCalledWith(
      FAKE_TOKEN,
      expect.objectContaining({ appToken: 'app001', tableId: 'tbl001' }),
      '合同',
      10,
    );
  });

  it('result.notes has title/content(200)/tags/recordedAt ISO', async () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    const ctx = makeCtx();
    const { result } = await provider.capabilities[1].invoke(ctx, { keyword: '合同' });
    const notes = (result as any).notes as Array<Record<string, unknown>>;
    expect(notes).toHaveLength(1);
    expect(notes[0].title).toBe(fakeNote.title);
    expect(notes[0].content).toBe(fakeNote.content.slice(0, 200));
    expect(notes[0].tags).toEqual(fakeNote.tags);
    expect(notes[0].recordedAt).toBe(fakeNote.recordedAt!.toISOString());
  });

  it('card passes validateChatCard with card_list block', async () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    const ctx = makeCtx();
    const { card } = await provider.capabilities[1].invoke(ctx, { keyword: '合同' });
    expect(() => validateChatCard(card)).not.toThrow();
    expect(JSON.stringify(card)).toContain('card_list');
  });

  it('no results → result.notes=[], honest message zh, card text block passes validateChatCard', async () => {
    const client = makeClient();
    (client.searchNotes as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    const provider = new FeishuNotesProvider(client, makeTargets(), allowedCfg);
    const ctx = makeCtx();
    const { result, card } = await provider.capabilities[1].invoke(ctx, { keyword: '不存在的关键词' });
    expect((result as any).notes).toHaveLength(0);
    expect(() => validateChatCard(card)).not.toThrow();
    expect(JSON.stringify(card)).toContain('没有找到相关的笔记');
  });

  it('no results English → English message, no CJK in card', async () => {
    const client = makeClient();
    (client.searchNotes as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    const provider = new FeishuNotesProvider(client, makeTargets(), allowedCfg);
    const ctx = makeCtx({ language: 'en' });
    const { card } = await provider.capabilities[1].invoke(ctx, { keyword: 'nonexistent' });
    expect(JSON.stringify(card)).toContain('No matching notes found.');
    expect(JSON.stringify(card)).not.toMatch(/[一-鿿]/);
  });

  it('content truncated to 200 chars in card', async () => {
    const client = makeClient();
    const longNote: FeishuNote = { ...fakeNote, content: '字'.repeat(300) };
    (client.searchNotes as ReturnType<typeof vi.fn>).mockResolvedValue([longNote]);
    const provider = new FeishuNotesProvider(client, makeTargets(), allowedCfg);
    const ctx = makeCtx();
    const { card } = await provider.capabilities[1].invoke(ctx, { keyword: '字' });
    const blocks = (card as { blocks: Array<{ type: string; items?: Array<{ body?: string }> }> }).blocks;
    const items = blocks.flatMap((b) => (b.type === 'card_list' ? b.items! : []));
    expect(items[0].body).toBe('字'.repeat(200));
  });
});

// ── recent_notes ──────────────────────────────────────────────────────────

describe('FeishuNotesProvider: recent_notes', () => {
  it('calls client.recentNotes(token, target, 50)', async () => {
    const client = makeClient();
    const provider = new FeishuNotesProvider(client, makeTargets(), allowedCfg);
    const ctx = makeCtx();
    await provider.capabilities[2].invoke(ctx, { days: 7 });
    expect(client.recentNotes).toHaveBeenCalledWith(
      FAKE_TOKEN,
      expect.objectContaining({ appToken: 'app001', tableId: 'tbl001' }),
      50,
    );
  });

  it('default days=7: note 2 days ago is included', async () => {
    // fakeNote.recordedAt = NOW - 2 days → inside 7-day window
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    const ctx = makeCtx();
    const { result } = await provider.capabilities[2].invoke(ctx, {});  // no days arg → default 7
    expect((result as any).notes).toHaveLength(1);
  });

  it('note older than days window is excluded', async () => {
    const client = makeClient();
    const oldNote: FeishuNote = {
      ...fakeNote,
      recordedAt: new Date(NOW.getTime() - 10 * 24 * 60 * 60 * 1000), // 10 days ago
    };
    (client.recentNotes as ReturnType<typeof vi.fn>).mockResolvedValue([oldNote]);
    const provider = new FeishuNotesProvider(client, makeTargets(), allowedCfg);
    const ctx = makeCtx();
    const { result } = await provider.capabilities[2].invoke(ctx, {});  // default 7 days
    expect((result as any).notes).toHaveLength(0);
  });

  it('days=30: note 10 days ago is included', async () => {
    const client = makeClient();
    const tenDayNote: FeishuNote = {
      ...fakeNote,
      recordedAt: new Date(NOW.getTime() - 10 * 24 * 60 * 60 * 1000),
    };
    (client.recentNotes as ReturnType<typeof vi.fn>).mockResolvedValue([tenDayNote]);
    const provider = new FeishuNotesProvider(client, makeTargets(), allowedCfg);
    const ctx = makeCtx();
    const { result } = await provider.capabilities[2].invoke(ctx, { days: 30 });
    expect((result as any).notes).toHaveLength(1);
  });

  it('sliced to max 20 even if 50 notes are within window', async () => {
    const client = makeClient();
    const lotsOfNotes = Array.from({ length: 50 }, (_, i): FeishuNote => ({
      ...fakeNote,
      recordId:   `rec${i}`,
      recordedAt: new Date(NOW.getTime() - i * 60 * 60 * 1000),  // each 1 hour apart
    }));
    (client.recentNotes as ReturnType<typeof vi.fn>).mockResolvedValue(lotsOfNotes);
    const provider = new FeishuNotesProvider(client, makeTargets(), allowedCfg);
    const ctx = makeCtx();
    const { result } = await provider.capabilities[2].invoke(ctx, { days: 7 });
    expect((result as any).notes).toHaveLength(20);
  });

  it('result notes have title/content(200)/tags/recordedAt ISO', async () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    const ctx = makeCtx();
    const { result } = await provider.capabilities[2].invoke(ctx, { days: 7 });
    const notes = (result as any).notes as Array<Record<string, unknown>>;
    expect(notes[0].title).toBe(fakeNote.title);
    expect(notes[0].content).toBe(fakeNote.content.slice(0, 200));
    expect(notes[0].tags).toEqual(fakeNote.tags);
    expect(notes[0].recordedAt).toBe(fakeNote.recordedAt!.toISOString());
  });

  it('card passes validateChatCard', async () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    const ctx = makeCtx();
    const { card } = await provider.capabilities[2].invoke(ctx, { days: 7 });
    expect(() => validateChatCard(card)).not.toThrow();
  });

  it('no notes in window → empty result, honest message zh includes {days}', async () => {
    const client = makeClient();
    (client.recentNotes as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    const provider = new FeishuNotesProvider(client, makeTargets(), allowedCfg);
    const ctx = makeCtx();
    const { result, card } = await provider.capabilities[2].invoke(ctx, { days: 14 });
    expect((result as any).notes).toHaveLength(0);
    expect(() => validateChatCard(card)).not.toThrow();
    expect(JSON.stringify(card)).toContain('14');  // days param in message
    expect(JSON.stringify(card)).toContain('没有笔记');
  });

  it('no notes English → English message, no CJK', async () => {
    const client = makeClient();
    (client.recentNotes as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    const provider = new FeishuNotesProvider(client, makeTargets(), allowedCfg);
    const ctx = makeCtx({ language: 'en' });
    const { card } = await provider.capabilities[2].invoke(ctx, {});
    expect(JSON.stringify(card)).toContain('No notes in the past 7 days.');
    expect(JSON.stringify(card)).not.toMatch(/[一-鿿]/);
  });

  it('note with null recordedAt is excluded from results', async () => {
    const client = makeClient();
    const nullDateNote: FeishuNote = { ...fakeNote, recordedAt: null };
    (client.recentNotes as ReturnType<typeof vi.fn>).mockResolvedValue([nullDateNote]);
    const provider = new FeishuNotesProvider(client, makeTargets(), allowedCfg);
    const ctx = makeCtx();
    const { result } = await provider.capabilities[2].invoke(ctx, {});
    expect((result as any).notes).toHaveLength(0);
  });
});

// ── onUninstall ───────────────────────────────────────────────────────────

describe('FeishuNotesProvider: onUninstall', () => {
  it('calls targets.deleteFor(userId, manager)', async () => {
    const targets = makeTargets();
    const provider = new FeishuNotesProvider(makeClient(), targets, allowedCfg);
    const fakeManager = {} as any;
    await provider.onUninstall('u-allowed-1', fakeManager);
    expect(targets.deleteFor).toHaveBeenCalledWith('u-allowed-1', fakeManager);
  });
});

// ── 聊天卡片最多 3 条（2026-12-22：核对时整串笔记撑满聊天框）────────────────

describe('FeishuNotesProvider: 聊天卡片里的笔记列表最多 3 条', () => {
  const twelveNotes = Array.from({ length: 12 }, (_, i): FeishuNote => ({
    ...fakeNote,
    recordId:   `rec${i}`,
    title:      `笔记${i}`,
    recordedAt: new Date(NOW.getTime() - i * 60 * 60 * 1000),
  }));

  function cardItems(card: unknown): Array<{ title: string }> {
    const blocks = (card as { blocks: Array<{ type: string; items?: Array<{ title: string }> }> }).blocks;
    return blocks.find(b => b.type === 'card_list')?.items ?? [];
  }

  it('看最近的笔记：12 条时卡片只列最新 3 条，并写还有 9 条；结果里 12 条都在', async () => {
    const client = makeClient();
    (client.recentNotes as ReturnType<typeof vi.fn>).mockResolvedValue(twelveNotes);
    const provider = new FeishuNotesProvider(client, makeTargets(), allowedCfg);
    const { result, card } = await provider.capabilities[2].invoke(makeCtx(), { days: 7 });
    expect((result as any).notes).toHaveLength(12);
    expect(cardItems(card).map(i => i.title)).toEqual(['笔记0', '笔记1', '笔记2']);
    expect(JSON.stringify(card)).toContain('还有 9 条，点「打开插件」看全部');
    expect(() => validateChatCard(card)).not.toThrow();
  });

  it('搜笔记：同样最多 3 条', async () => {
    const client = makeClient();
    (client.searchNotes as ReturnType<typeof vi.fn>).mockResolvedValue(twelveNotes.slice(0, 10));
    const provider = new FeishuNotesProvider(client, makeTargets(), allowedCfg);
    const { result, card } = await provider.capabilities[1].invoke(makeCtx(), { keyword: '笔记' });
    expect((result as any).notes).toHaveLength(10);
    expect(cardItems(card)).toHaveLength(3);
    expect(JSON.stringify(card)).toContain('还有 7 条，点「打开插件」看全部');
  });

  it('3 条及以下：全部列出，没有「还有」这句', async () => {
    const client = makeClient();
    (client.recentNotes as ReturnType<typeof vi.fn>).mockResolvedValue(twelveNotes.slice(0, 3));
    const provider = new FeishuNotesProvider(client, makeTargets(), allowedCfg);
    const { card } = await provider.capabilities[2].invoke(makeCtx(), { days: 7 });
    expect(cardItems(card)).toHaveLength(3);
    expect(JSON.stringify(card)).not.toContain('还有');
  });

  it('英文：写 N more，没有汉字', async () => {
    const client = makeClient();
    const enNotes = twelveNotes.map((n, i) => ({ ...n, title: `Note ${i}`, content: 'Call the client', tags: [] }));
    (client.recentNotes as ReturnType<typeof vi.fn>).mockResolvedValue(enNotes);
    const provider = new FeishuNotesProvider(client, makeTargets(), allowedCfg);
    const { card } = await provider.capabilities[2].invoke(makeCtx({ language: 'en' }), { days: 7 });
    expect(JSON.stringify(card)).toContain('9 more — tap “Open plugin” to see all.');
    expect(JSON.stringify(card)).not.toMatch(/[一-鿿]/);
  });
});

// ── 聊天卡片带专供复制的全文 ───────────────────────────────────────────────

describe('FeishuNotesProvider: 聊天笔记卡片的 copy_text', () => {
  function noteOf(len: number, i = 0): FeishuNote {
    return { ...fakeNote, recordId: `rec-${i}`, title: `标题${i}`, content: '字'.repeat(len) };
  }

  function cardItems(card: unknown): Array<Record<string, unknown>> {
    const blocks = (card as { blocks: Array<{ type: string; items?: Array<Record<string, unknown>> }> }).blocks;
    return blocks.flatMap((b) => (b.type === 'card_list' ? b.items! : []));
  }

  function providerWith(notes: FeishuNote[]): FeishuNotesProvider {
    const client = makeClient();
    (client.searchNotes as ReturnType<typeof vi.fn>).mockResolvedValue(notes);
    (client.recentNotes as ReturnType<typeof vi.fn>).mockResolvedValue(notes);
    return new FeishuNotesProvider(client, makeTargets(), allowedCfg);
  }

  it('搜笔记：500 字的笔记带 500 字全文，卡片正文仍只有前 200 字', async () => {
    const provider = providerWith([noteOf(500)]);
    const { card } = await provider.capabilities[1].invoke(makeCtx(), { keyword: '合同' });
    const [item] = cardItems(card);
    expect(item.copy_text).toBe('字'.repeat(500));
    expect(item.body).toBe('字'.repeat(200));
  });

  it('搜笔记：不超过 200 字的笔记不带全文（100 字和恰好 200 字）', async () => {
    const provider = providerWith([noteOf(100, 1), noteOf(200, 2)]);
    const { card } = await provider.capabilities[1].invoke(makeCtx(), { keyword: '合同' });
    const items = cardItems(card);
    expect(items).toHaveLength(2);
    for (const item of items) expect(item).not.toHaveProperty('copy_text');
  });

  it('看最近的笔记：长笔记同样带全文', async () => {
    const provider = providerWith([noteOf(500)]);
    const { card } = await provider.capabilities[2].invoke(makeCtx(), {});
    expect(cardItems(card)[0].copy_text).toBe('字'.repeat(500));
  });

  it('3 张各 2000 字的卡片：全文都带上，整张卡片过 validateChatCard', async () => {
    const provider = providerWith([noteOf(2000, 1), noteOf(2000, 2), noteOf(2000, 3), noteOf(2000, 4)]);
    const { card } = await provider.capabilities[1].invoke(makeCtx(), { keyword: '合同' });
    const items = cardItems(card);
    expect(items).toHaveLength(3);
    for (const item of items) expect((item.copy_text as string).length).toBe(2000);
    expect(() => validateChatCard(card)).not.toThrow();
  });

  it('飞书里被改到超过 2000 字的笔记：全文只取前 2000 字，卡片仍合格', async () => {
    const provider = providerWith([noteOf(2600)]);
    const { card } = await provider.capabilities[1].invoke(makeCtx(), { keyword: '合同' });
    expect((cardItems(card)[0].copy_text as string).length).toBe(2000);
    expect(() => validateChatCard(card)).not.toThrow();
  });

  it('交给模型的结果不带全文字段', async () => {
    const provider = providerWith([noteOf(500)]);
    const { result } = await provider.capabilities[1].invoke(makeCtx(), { keyword: '合同' });
    const notes = (result as { notes: Array<Record<string, unknown>> }).notes;
    expect(notes[0]).not.toHaveProperty('copy_text');
    expect(JSON.stringify(result)).not.toContain('copy_text');
  });
});

// ── 在飞书里直接改过、超过允许长度的笔记 ─────────────────────────────────

describe.each([
  { name: 'search_notes', args: { keyword: '合同' } },
  { name: 'recent_notes', args: {} },
])('FeishuNotesProvider: $name 遇到超过允许长度的笔记', ({ name, args }) => {
  async function invokeWith(over: Partial<FeishuNote>) {
    const notes = [{ ...fakeNote, ...over }, fakeNote];
    const client = makeClient();
    vi.mocked(client.searchNotes).mockResolvedValue(notes);
    vi.mocked(client.recentNotes).mockResolvedValue(notes);
    const provider = new FeishuNotesProvider(client, makeTargets(), allowedCfg);
    const { result, card } = await provider.capabilities.find((c) => c.name === name)!.invoke(makeCtx(), args);
    const list = validateChatCard(card).blocks.find((b) => b.type === 'card_list');
    return { items: list?.type === 'card_list' ? list.items : [], results: (result as { notes: Array<Record<string, unknown>> }).notes };
  }

  it('标题 100 字、8 个标签、标签 25 字：卡片合格，只在卡片上截短；交给模型的结果是原样', async () => {
    const title = '一二三四五六七八九十'.repeat(10);
    const tags = ['标'.repeat(25), '二', '三', '四', '五', '六', '七', '八'];
    const { items, results } = await invokeWith({ title, tags });
    expect(items[0]).toMatchObject({ title: title.slice(0, 80), tags: ['标'.repeat(20), '二', '三', '四', '五'] });
    expect(items[1]).toMatchObject({ title: fakeNote.title, tags: fakeNote.tags });
    expect(results[0]).toMatchObject({ title, tags });
  });

  // 半个 emoji 存不进 jsonb，带着卡片的那条聊天消息会存失败
  it('截到的地方正好是一个 emoji：整个不要，不留半个', async () => {
    const { items } = await invokeWith({ title: `${'题'.repeat(79)}💧`, tags: [`${'标'.repeat(19)}💧`], content: `${'字'.repeat(199)}💧` });
    expect(items[0]).toMatchObject({ title: '题'.repeat(79), tags: ['标'.repeat(19)], body: '字'.repeat(199) });
    const { items: [long] } = await invokeWith({ content: `${'字'.repeat(1999)}💧` });
    expect(long.copy_text).toBe('字'.repeat(1999));
  });
});

// ── 聊天卡片上的记录时间 ─────────────────────────────────────────────────

describe.each([
  { name: 'search_notes', args: { keyword: '合同' } },
  { name: 'recent_notes', args: {} },
])('FeishuNotesProvider: $name 的卡片写用户时区的记录时间', ({ name, args }) => {
  it.each([
    { language: 'zh', timezone: 'Asia/Shanghai', utc: '2026-12-20T01:30:00.000Z', meta: '12月20日 09:30' },
    { language: 'en', timezone: 'Asia/Shanghai', utc: '2026-12-20T01:30:00.000Z', meta: 'Dec 20 09:30' },
    // UTC 还是 19 日，上海已经是 20 日凌晨
    { language: 'zh', timezone: 'Asia/Shanghai', utc: '2026-12-19T16:30:00.000Z', meta: '12月20日 00:30' },
    { language: 'en', timezone: 'Asia/Shanghai', utc: '2026-12-19T16:30:00.000Z', meta: 'Dec 20 00:30' },
    // UTC 已经是 20 日，纽约还是 19 日晚上
    { language: 'zh', timezone: 'America/New_York', utc: '2026-12-20T02:05:00.000Z', meta: '12月19日 21:05' },
    { language: 'en', timezone: 'America/New_York', utc: '2026-12-20T02:05:00.000Z', meta: 'Dec 19 21:05' },
  ] as const)('$timezone $language：$utc → $meta，交给模型的仍是 UTC 时间', async ({ language, timezone, utc, meta }) => {
    const notes = [{ ...fakeNote, recordedAt: new Date(utc) }];
    const client = makeClient();
    vi.mocked(client.searchNotes).mockResolvedValue(notes);
    vi.mocked(client.recentNotes).mockResolvedValue(notes);
    const provider = new FeishuNotesProvider(client, makeTargets(), allowedCfg);
    const { result, card } = await provider.capabilities.find((c) => c.name === name)!.invoke(makeCtx({ language, timezone }), args);
    expect(validateChatCard(card).blocks[0]).toMatchObject({ type: 'card_list', items: [{ meta }] });
    expect(result).toMatchObject({ notes: [{ recordedAt: utc }] });
  });
});

describe('FeishuNotesProvider: 聊天卡片上的记录时间', () => {
  // 看最近的笔记不会列出没有时间的，只有搜索会
  it('搜到没有记录时间的笔记：卡片没有 meta，交给模型的是 null', async () => {
    const client = makeClient();
    vi.mocked(client.searchNotes).mockResolvedValue([{ ...fakeNote, recordedAt: null }]);
    const provider = new FeishuNotesProvider(client, makeTargets(), allowedCfg);
    const { result, card } = await provider.capabilities[1].invoke(makeCtx(), { keyword: '合同' });
    const [list] = validateChatCard(card).blocks;
    expect(list.type === 'card_list' && list.items[0]).not.toHaveProperty('meta');
    expect(result).toMatchObject({ notes: [{ recordedAt: null }] });
  });

  it.each(['zh', 'en'] as const)('哪张聊天卡片里都没有 2026-12-20T01:30 这样的时间（%s）', async (language) => {
    const args: Record<string, Record<string, unknown>> = {
      add_note: { content: '买牛奶' }, search_notes: { keyword: '合同' }, recent_notes: {},
    };
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    for (const capability of provider.capabilities) {
      const { card } = await capability.invoke(makeCtx({ language }), args[capability.name]);
      expect(JSON.stringify(validateChatCard(card)), capability.name).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:/);
    }
  });
});

// ── 记一条之后的确认卡片带全文 ───────────────────────────────────────────

describe('FeishuNotesProvider: add_note 确认卡片的 copy_text', () => {
  function addNoteCard(card: unknown): Record<string, unknown> {
    const blocks = (card as { blocks: Array<{ type: string; items?: Array<Record<string, unknown>> }> }).blocks;
    return blocks.flatMap((b) => (b.type === 'card_list' ? b.items! : []))[0];
  }

  async function invokeAddNote(args: Record<string, unknown>) {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), allowedCfg);
    return provider.capabilities[0].invoke(makeCtx(), args);
  }

  it('300 字的笔记：卡片 body 仍是前 100 字，copy_text 是 300 字全文且不含标题', async () => {
    const content = '字'.repeat(300);
    const { card } = await invokeAddNote({ content, title: '会议纪要' });
    const item = addNoteCard(card);
    expect(item.body).toBe('字'.repeat(100));
    expect(item.copy_text).toBe(content);
    expect(item.copy_text as string).not.toContain('会议纪要');
  });

  it('不超过 100 字的笔记（60 字和恰好 100 字）：没有 copy_text', async () => {
    for (const len of [60, 100]) {
      const { card } = await invokeAddNote({ content: '字'.repeat(len) });
      expect(addNoteCard(card)).not.toHaveProperty('copy_text');
    }
  });

  it('2000 字的笔记：整张卡片过 validateChatCard，全文是 2000 字', async () => {
    const { card } = await invokeAddNote({ content: '字'.repeat(2000) });
    expect(() => validateChatCard(card)).not.toThrow();
    expect((addNoteCard(card).copy_text as string).length).toBe(2000);
  });

  it('交给模型的返回结果里没有全文字段', async () => {
    const { result } = await invokeAddNote({ content: '字'.repeat(300) });
    expect(JSON.stringify(result)).not.toContain('copy_text');
  });
});

describe('FeishuNotesProvider: add_note 截短的位置正好是一个 emoji，整个不要，不留半个', () => {
  async function invokeAddNote(args: Record<string, unknown>, ctx: Partial<PluginUserContext> = {}) {
    const client = makeClient();
    const provider = new FeishuNotesProvider(client, makeTargets(), allowedCfg);
    const { result, card } = await provider.capabilities[0].invoke(makeCtx(ctx), args);
    // 半个 emoji 在 JSON 里是 \ud83d 这样的转义，jsonb 不收：带着卡片的那条回复就存不进聊天记录
    expect(JSON.stringify({ result, card })).not.toMatch(/\\ud[89a-f]/i);
    const { title: cardTitle, blocks } = validateChatCard(card);
    const [item] = blocks.flatMap((b) => (b.type === 'card_list' ? b.items : []));
    return { written: vi.mocked(client.addNote).mock.calls[0][2], result, cardTitle, item };
  }

  it('正文第 100 个字的位置：卡片正文到第 99 个字，写进飞书的和供复制的都是全文', async () => {
    const content = `${'字'.repeat(99)}💧后面还有字`;
    const { written, item } = await invokeAddNote({ content, title: '标题' });
    expect(item.body).toBe('字'.repeat(99));
    expect(item.copy_text).toBe(content);
    expect(written.content).toBe(content);
  });

  it.each([
    { isTestAccount: false, prefix: '' },
    { isTestAccount: true, prefix: '【测试账户添加】' },
  ])('没给标题，内容第 20 个字的位置：飞书、结果和卡片里的标题都是前 19 个字，前缀照旧（测试账户：$isTestAccount）', async ({ isTestAccount, prefix }) => {
    const { written, result, cardTitle, item } = await invokeAddNote({ content: `${'字'.repeat(19)}💧后面还有字` }, { isTestAccount });
    const title = `${prefix}${'字'.repeat(19)}`;
    expect([written.title, result.title, cardTitle, item.title]).toEqual([title, title, title, title]);
  });

  it('标题第 80 个字的位置：卡片上到第 79 个字，写进飞书的是原样', async () => {
    const title = `${'题'.repeat(79)}💧`;
    const { written, cardTitle, item } = await invokeAddNote({ content: '内容', title });
    expect([cardTitle, item.title]).toEqual(['题'.repeat(79), '题'.repeat(79)]);
    expect(written.title).toBe(title);
  });
});
