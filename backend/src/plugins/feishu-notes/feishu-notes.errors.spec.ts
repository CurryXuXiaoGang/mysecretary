import { describe, it, expect, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { FeishuClient } from './feishu.client';
import type { FeishuNotesTargets } from './feishu-notes.targets';
import type { FeishuConfig } from './feishu.config';
import type { AccessHandle, PluginUserContext } from '../plugin.types';
import { validatePage, validateActionResult } from '../plugin-output';
import {
  FeishuAuthError,
  FeishuRateLimitError,
  FeishuTableMissingError,
  FeishuUnavailableError,
} from './feishu.errors';
import { ReauthRequiredError } from '../plugin-errors';
import { FeishuNotesProvider } from './feishu-notes.provider';

// ── helpers ───────────────────────────────────────────────────────────────────

function makeCtx(opts: {
  language?: 'zh' | 'en';
  status?: 'none' | 'connected' | 'needs_reauth';
  accessMock?: AccessHandle;
}): PluginUserContext {
  const access = opts.accessMock ?? {
    token: vi.fn().mockResolvedValue('tok-test'),
    invalidate: vi.fn().mockResolvedValue(undefined),
  };
  return {
    userId: 'u1',
    timezone: 'Asia/Shanghai',
    language: opts.language ?? 'zh',
    now: new Date('2026-12-21T02:00:00Z'),
    account: { status: opts.status ?? 'connected', access },
  } as PluginUserContext;
}

const TARGET = { appToken: 'app1', tableId: 'tbl1', tableUrl: 'https://base.feishu.cn/app1' };

function makeClient(overrides: Partial<FeishuClient> = {}): FeishuClient {
  return {
    recentNotes: vi.fn().mockResolvedValue([]),
    addNote: vi.fn().mockResolvedValue({ recordId: 'r1' }),
    searchNotes: vi.fn().mockResolvedValue([]),
    authorizeUrl: vi.fn(),
    exchangeCode: vi.fn(),
    refresh: vi.fn(),
    createNotesBase: vi.fn().mockResolvedValue({
      appToken: 'app-new',
      tableId: 'tbl-new',
      url: 'https://base.feishu.cn/app-new',
    }),
    ...overrides,
  } as unknown as FeishuClient;
}

function makeTargets(
  target: typeof TARGET | null = TARGET,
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

// ── getPage error handling ────────────────────────────────────────────────────

describe('FeishuNotesProvider.getPage — 出错路径', () => {
  let provider: FeishuNotesProvider;

  it('recentNotes 抛 FeishuTableMissingError → 页面含「笔记表找不到了…」通知，含 input 积木', async () => {
    const client = makeClient({
      recentNotes: vi.fn().mockRejectedValue(new FeishuTableMissingError('missing')),
    });
    provider = new FeishuNotesProvider(client, makeTargets(), CFG);
    const ctx = makeCtx({});
    const page = await provider.getPage(ctx, 'home');
    expect(() => validatePage(page)).not.toThrow();
    const json = JSON.stringify(page);
    expect(json).toContain('笔记表找不到了，记下一条新笔记时会自动新建');
    expect(json).toContain('"type":"input"');
  });

  it('en: recentNotes 抛 FeishuTableMissingError → 英文提示', async () => {
    const client = makeClient({
      recentNotes: vi.fn().mockRejectedValue(new FeishuTableMissingError('missing')),
    });
    provider = new FeishuNotesProvider(client, makeTargets(), CFG);
    const ctx = makeCtx({ language: 'en' });
    const page = await provider.getPage(ctx, 'home');
    expect(JSON.stringify(page)).toContain('The notes table is missing');
  });

  it('recentNotes 抛 FeishuRateLimitError → 页面含「飞书暂时不可用」通知，含 input 积木', async () => {
    const client = makeClient({
      recentNotes: vi.fn().mockRejectedValue(new FeishuRateLimitError('rate limit')),
    });
    provider = new FeishuNotesProvider(client, makeTargets(), CFG);
    const page = await provider.getPage(makeCtx({}), 'home');
    expect(() => validatePage(page)).not.toThrow();
    const json = JSON.stringify(page);
    expect(json).toContain('飞书暂时不可用，请稍后再试');
    expect(json).toContain('"type":"input"');
  });

  it('recentNotes 抛 FeishuUnavailableError → 页面含「飞书暂时不可用」通知', async () => {
    const client = makeClient({
      recentNotes: vi.fn().mockRejectedValue(new FeishuUnavailableError('unavailable')),
    });
    provider = new FeishuNotesProvider(client, makeTargets(), CFG);
    const page = await provider.getPage(makeCtx({}), 'home');
    expect(JSON.stringify(page)).toContain('飞书暂时不可用，请稍后再试');
  });

  it('recentNotes 抛 FeishuAuthError → 页面为需要重连页，含「飞书连接已失效」', async () => {
    const client = makeClient({
      recentNotes: vi.fn().mockRejectedValue(new FeishuAuthError('auth error')),
    });
    provider = new FeishuNotesProvider(client, makeTargets(), CFG);
    const page = await provider.getPage(makeCtx({}), 'home');
    expect(() => validatePage(page)).not.toThrow();
    expect(JSON.stringify(page)).toContain('飞书连接已失效，请重新连接');
  });

  it('access.token() 抛 ReauthRequiredError → 页面为需要重连页，不调用 recentNotes', async () => {
    const access: AccessHandle = { token: vi.fn().mockRejectedValue(new ReauthRequiredError()), invalidate: vi.fn().mockResolvedValue(undefined) };
    const client = makeClient();
    provider = new FeishuNotesProvider(client, makeTargets(), CFG);
    const page = await provider.getPage(makeCtx({ accessMock: access }), 'home');
    expect(() => validatePage(page)).not.toThrow();
    expect(JSON.stringify(page)).toContain('飞书连接已失效，请重新连接');
    expect(client.recentNotes).not.toHaveBeenCalled();
  });
});

// ── handleAction add_note error handling ─────────────────────────────────────

describe('FeishuNotesProvider.handleAction(add_note) — 出错路径', () => {
  it('addNote 抛 FeishuTableMissingError → createNotesBase 被调用，targets.save 被调用，addNote 共调用 2 次，toast 含「原来的笔记表找不到了，已经新建了一张」', async () => {
    const addNote = vi.fn()
      .mockRejectedValueOnce(new FeishuTableMissingError('missing'))
      .mockResolvedValueOnce({ recordId: 'r2' });
    const client = makeClient({ addNote });
    const targets = makeTargets();
    const provider = new FeishuNotesProvider(client, targets, CFG);
    const ctx = makeCtx({});

    const result = await provider.handleAction(ctx, { action: 'add_note', text: '买牛奶' });

    expect(() => validateActionResult(result)).not.toThrow();
    expect(client.addNote).toHaveBeenCalledTimes(2);
    expect(client.createNotesBase).toHaveBeenCalledOnce();
    expect(targets.save).toHaveBeenCalledWith('u1', {
      appToken: 'app-new',
      tableId: 'tbl-new',
      tableUrl: 'https://base.feishu.cn/app-new',
    });
    expect((result as any).toast).toBe('原来的笔记表找不到了，已经新建了一张');
    expect(() => validatePage((result as any).page)).not.toThrow();
  });

  it('en: FeishuTableMissingError → toast 为英文「The original notes table was missing…」', async () => {
    const addNote = vi.fn()
      .mockRejectedValueOnce(new FeishuTableMissingError('missing'))
      .mockResolvedValueOnce({ recordId: 'r2' });
    const provider = new FeishuNotesProvider(makeClient({ addNote }), makeTargets(), CFG);
    const result = await provider.handleAction(makeCtx({ language: 'en' }), { action: 'add_note', text: 'buy milk' });
    expect((result as any).toast).toContain('original notes table was missing');
  });

  it('addNote 抛 FeishuRateLimitError → addNote 只调用一次，toast=「飞书暂时不可用，请稍后再试」，无 page', async () => {
    const addNote = vi.fn().mockRejectedValue(new FeishuRateLimitError('rate limit'));
    const provider = new FeishuNotesProvider(makeClient({ addNote }), makeTargets(), CFG);
    const ctx = makeCtx({});

    const result = await provider.handleAction(ctx, { action: 'add_note', text: '测试' });

    expect(() => validateActionResult(result)).not.toThrow();
    expect(addNote).toHaveBeenCalledTimes(1);
    expect((result as any).toast).toBe('飞书暂时不可用，请稍后再试');
    expect((result as any).page).toBeUndefined();
  });

  it('addNote 抛 FeishuUnavailableError → addNote 只调用一次，toast=「飞书暂时不可用，请稍后再试」', async () => {
    const addNote = vi.fn().mockRejectedValue(new FeishuUnavailableError('unavailable'));
    const provider = new FeishuNotesProvider(makeClient({ addNote }), makeTargets(), CFG);

    const result = await provider.handleAction(makeCtx({}), { action: 'add_note', text: '测试' });

    expect(addNote).toHaveBeenCalledTimes(1);
    expect((result as any).toast).toBe('飞书暂时不可用，请稍后再试');
  });

  it('addNote 抛 FeishuAuthError → result.page 为需要重连页，含「飞书连接已失效」；连接标为需要重连，详情页才会给出重新连接', async () => {
    const addNote = vi.fn().mockRejectedValue(new FeishuAuthError('auth error'));
    const provider = new FeishuNotesProvider(makeClient({ addNote }), makeTargets(), CFG);
    const ctx = makeCtx({});

    const result = await provider.handleAction(ctx, { action: 'add_note', text: '测试' });

    expect(() => validateActionResult(result)).not.toThrow();
    expect(JSON.stringify((result as any).page)).toContain('飞书连接已失效，请重新连接');
    expect(ctx.account!.access.invalidate).toHaveBeenCalledOnce();
  });

  it('access.token() 抛 ReauthRequiredError → result.page 为需要重连页，addNote 不被调用', async () => {
    const access: AccessHandle = { token: vi.fn().mockRejectedValue(new ReauthRequiredError()), invalidate: vi.fn().mockResolvedValue(undefined) };
    const addNote = vi.fn();
    const provider = new FeishuNotesProvider(makeClient({ addNote }), makeTargets(), CFG);

    const result = await provider.handleAction(makeCtx({ accessMock: access }), { action: 'add_note', text: '测试' });

    expect(() => validateActionResult(result)).not.toThrow();
    expect(JSON.stringify((result as any).page)).toContain('飞书连接已失效，请重新连接');
    expect(addNote).not.toHaveBeenCalled();
  });

  it.each([
    new FeishuRateLimitError(), new FeishuUnavailableError(), new FeishuTableMissingError(), new FeishuAuthError(),
  ])('addNote 成功后 recentNotes 抛 $name → 仍是保存成功的 toast，page 有输入框，写明已经存好、不说飞书不可用', async (err) => {
    const recentNotes = vi.fn().mockRejectedValue(err);
    const provider = new FeishuNotesProvider(makeClient({ recentNotes }), makeTargets(), CFG);

    const { page, toast } = validateActionResult(
      await provider.handleAction(makeCtx({}), { action: 'add_note', text: '测试' }),
    );

    expect(toast).toBe('已记到飞书');
    expect(page?.blocks.map((b) => b.type)).toEqual(['input', 'notice']);
    expect(JSON.stringify(page)).toContain('已经记到飞书了');
    expect(JSON.stringify(page)).not.toContain('飞书暂时不可用');
  });

  it('addNote 成功后 recentNotes 抛错 → 记一条警告，只有错误的名字和原因，没有凭证和笔记内容', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    try {
      const recentNotes = vi.fn().mockRejectedValue(new FeishuRateLimitError());
      const provider = new FeishuNotesProvider(makeClient({ recentNotes }), makeTargets(), CFG);
      await provider.handleAction(makeCtx({}), { action: 'add_note', text: '银行卡密码 1234' });
      expect(warn.mock.calls).toEqual([['笔记已存，取最近笔记失败：FeishuRateLimitError: 飞书请求频率过高']]);
    } finally {
      warn.mockRestore();
    }
  });

  it('飞书返回的 JSON 坏了，解析错误的说明里引用了笔记内容 → 警告只写错误的名字', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    try {
      const fetchImpl = vi.fn()
        .mockResolvedValueOnce(new Response('{"code":0,"data":{"record":{"record_id":"r1"}}}'))
        .mockResolvedValueOnce(new Response('{"code":0,"data":{"items":[{"fields":{"内容":银行卡密码1234}}]}}'));
      const provider = new FeishuNotesProvider(new FeishuClient(CFG, fetchImpl), makeTargets(), CFG);
      const { toast } = validateActionResult(
        await provider.handleAction(makeCtx({}), { action: 'add_note', text: '银行卡密码1234' }),
      );
      expect(toast).toBe('已记到飞书');
      expect(warn.mock.calls).toEqual([['笔记已存，取最近笔记失败：SyntaxError']]);
    } finally {
      warn.mockRestore();
    }
  });

  it('建了新表、写进去了、取列表失败 → toast 仍说明新建了一张，page 有输入框', async () => {
    const recentNotes = vi.fn().mockRejectedValue(new FeishuUnavailableError());
    const provider = new FeishuNotesProvider(makeClient({ recentNotes }), makeTargets(null), CFG);

    const { page, toast } = validateActionResult(
      await provider.handleAction(makeCtx({}), { action: 'add_note', text: '测试' }),
    );

    expect(toast).toBe('原来的笔记表找不到了，已经新建了一张');
    expect(page?.blocks[0]).toMatchObject({ type: 'input', action: { id: 'add_note' } });
  });

  it('FeishuTableMissingError 恢复分支中 createNotesBase 抛 FeishuRateLimitError → toast=「飞书暂时不可用」，无 page', async () => {
    const addNote = vi.fn().mockRejectedValue(new FeishuTableMissingError('missing'));
    const createNotesBase = vi.fn().mockRejectedValue(new FeishuRateLimitError('rate limit'));
    const provider = new FeishuNotesProvider(makeClient({ addNote, createNotesBase }), makeTargets(), CFG);

    const result = await provider.handleAction(makeCtx({}), { action: 'add_note', text: '测试' });

    expect(() => validateActionResult(result)).not.toThrow();
    expect((result as any).toast).toBe('飞书暂时不可用，请稍后再试');
    expect((result as any).page).toBeUndefined();
  });
});

// ── 点「记下」时才发现授权失效：换了页面输入框就没了，写的字要带回去 ──────────

describe.each([
  {
    path: '没有账号信息',
    client: () => ({}),
    account: () => undefined,
  },
  {
    path: '拿凭证时发现要重新授权',
    client: () => ({}),
    account: () => ({
      status: 'connected' as const,
      access: { token: vi.fn().mockRejectedValue(new ReauthRequiredError()), invalidate: vi.fn() },
    }),
  },
  {
    path: '写入时飞书说凭证失效',
    client: () => ({ addNote: vi.fn().mockRejectedValue(new FeishuAuthError()) }),
    account: () => makeCtx({}).account,
  },
])('FeishuNotesProvider.handleAction(add_note) — 授权失效时写好的笔记不丢：$path', ({ client: overrides, account }) => {
  async function submit(text: string, language: 'zh' | 'en' = 'zh') {
    const client = makeClient(overrides());
    const provider = new FeishuNotesProvider(client, makeTargets(), CFG);
    const result = await provider.handleAction({ ...makeCtx({ language }), account: account() }, { action: 'add_note', text });
    // 飞书里没有多出这条：没有一次写入成功，也没有另建一张表
    expect(client.addNote).not.toHaveResolved();
    expect(client.createNotesBase).not.toHaveBeenCalled();
    return validateActionResult(result);
  }

  it('页面说明要重新连接、这条还没记下，带上全文和一直显示的「复制」', async () => {
    expect(await submit('周末给爸妈打电话')).toEqual({
      page: {
        title: '飞书笔记',
        blocks: [
          { type: 'notice', tone: 'warning', text: '飞书连接已失效，请重新连接' },
          { type: 'text', text: '这条笔记还没记下。先复制下面的文字，重新连接飞书后再粘贴进来' },
          { type: 'text', text: '周末给爸妈打电话', copyable: true },
          { type: 'buttons', buttons: [{ label: '连接飞书', style: 'primary', action: { id: 'app:open_detail' } }] },
        ],
      },
    });
  });

  it('英文界面', async () => {
    expect((await submit('Call mom', 'en')).page?.blocks).toEqual([
      { type: 'notice', tone: 'warning', text: 'Your Feishu connection has expired. Please reconnect.' },
      { type: 'text', text: "This note wasn't saved. Copy the text below, reconnect Feishu, then paste it in again." },
      { type: 'text', text: 'Call mom', copyable: true },
      { type: 'buttons', buttons: [{ label: 'Connect Feishu', style: 'primary', action: { id: 'app:open_detail' } }] },
    ]);
  });

  it('写满 2000 字又带 emoji：一个字不少', async () => {
    const text = `${'字'.repeat(100)}${'💧'.repeat(10)}${'字'.repeat(1886)}结尾四字`;
    expect([...text]).toHaveLength(2000);
    expect((await submit(text)).page?.blocks[2]).toEqual({ type: 'text', text, copyable: true });
  });
});

it('授权失效时，提交收得下、页面放不下的笔记（❤️ 提交时算 1 个字，页面算 2 个）：截到放得下，页面仍合格', async () => {
  const provider = new FeishuNotesProvider(makeClient({ addNote: vi.fn().mockRejectedValue(new FeishuAuthError()) }), makeTargets(), CFG);
  const { page } = validateActionResult(
    await provider.handleAction(makeCtx({}), { action: 'add_note', text: `${'❤️'.repeat(5)}${'字'.repeat(1995)}` }),
  );
  expect(page?.blocks[2]).toEqual({ type: 'text', text: `${'❤️'.repeat(5)}${'字'.repeat(1990)}`, copyable: true });
});

// ── F2：能力 invoke 出错路径 ──────────────────────────────────────────────────

describe('FeishuNotesProvider.capabilities — add_note invoke 出错路径', () => {
  function findCap(provider: FeishuNotesProvider, name: string) {
    const cap = provider.capabilities.find(c => c.name === name);
    if (!cap) throw new Error(`capability ${name} not found`);
    return cap;
  }

  it('ctx.account 缺失 → { result: { error: 需要重连文案 } }，不调用 addNote', async () => {
    const addNote = vi.fn();
    const provider = new FeishuNotesProvider(makeClient({ addNote }), makeTargets(), CFG);
    // ctx 没有 account
    const ctx = { userId: 'u1', timezone: 'Asia/Shanghai', language: 'zh' as const, now: new Date() };
    const result = await findCap(provider, 'add_note').invoke(ctx, { content: '测试' });
    expect((result.result as any).error).toContain('飞书连接已失效，请重新连接');
    expect(addNote).not.toHaveBeenCalled();
  });

  it('en: ctx.account 缺失 → 英文错误文案', async () => {
    const provider = new FeishuNotesProvider(makeClient(), makeTargets(), CFG);
    const ctx = { userId: 'u1', timezone: 'Asia/Shanghai', language: 'en' as const, now: new Date() };
    const result = await findCap(provider, 'add_note').invoke(ctx, { content: 'test' });
    expect((result.result as any).error).toContain('Feishu connection has expired');
  });

  it('token() 抛 ReauthRequiredError → { result: { error: 需要重连文案 } }，不调用 addNote', async () => {
    const addNote = vi.fn();
    const provider = new FeishuNotesProvider(makeClient({ addNote }), makeTargets(), CFG);
    const access: AccessHandle = { token: vi.fn().mockRejectedValue(new ReauthRequiredError()), invalidate: vi.fn().mockResolvedValue(undefined) };
    const ctx = makeCtx({ accessMock: access });
    const result = await findCap(provider, 'add_note').invoke(ctx, { content: '测试' });
    expect((result.result as any).error).toContain('飞书连接已失效，请重新连接');
    expect(addNote).not.toHaveBeenCalled();
  });

  it('targets.get 返回 null → 建表再写：createNotesBase 调用 1 次，addNote 调用 1 次，result.notice 含重建说明', async () => {
    const addNote = vi.fn().mockResolvedValue({ recordId: 'r1' });
    const provider = new FeishuNotesProvider(makeClient({ addNote }), makeTargets(null), CFG);
    const ctx = makeCtx({});
    const result = await findCap(provider, 'add_note').invoke(ctx, { content: '测试' });
    expect((result.result as any).error).toBeUndefined();
    expect((result.result as any).notice).toContain('原来的笔记表找不到了，已经新建了一张');
    expect(addNote).toHaveBeenCalledTimes(1);
  });

  it('addNote 抛 FeishuTableMissingError → 建表再写，result.notice 含重建说明，addNote 共调用 2 次', async () => {
    const addNote = vi.fn()
      .mockRejectedValueOnce(new FeishuTableMissingError('missing'))
      .mockResolvedValueOnce({ recordId: 'r1' });
    const provider = new FeishuNotesProvider(makeClient({ addNote }), makeTargets(), CFG);
    const ctx = makeCtx({});
    const result = await findCap(provider, 'add_note').invoke(ctx, { content: '测试' });
    expect((result.result as any).error).toBeUndefined();
    expect((result.result as any).notice).toContain('原来的笔记表找不到了，已经新建了一张');
    expect(addNote).toHaveBeenCalledTimes(2);
  });

  it('addNote 抛 FeishuAuthError → invalidate 被调用，{ result: { error: 需要重连 } }，addNote 仅调用 1 次', async () => {
    const addNote = vi.fn().mockRejectedValue(new FeishuAuthError('auth'));
    const invalidate = vi.fn().mockResolvedValue(undefined);
    const provider = new FeishuNotesProvider(makeClient({ addNote }), makeTargets(), CFG);
    const ctx = makeCtx({ accessMock: { token: vi.fn().mockResolvedValue('tok'), invalidate } });
    const result = await findCap(provider, 'add_note').invoke(ctx, { content: '测试' });
    expect((result.result as any).error).toContain('飞书连接已失效');
    expect(invalidate).toHaveBeenCalledOnce();
    expect(addNote).toHaveBeenCalledTimes(1);
  });

  it('addNote 抛 FeishuRateLimitError → { result: { error: unavailable } }，addNote 仅调用 1 次', async () => {
    const addNote = vi.fn().mockRejectedValue(new FeishuRateLimitError('rate'));
    const provider = new FeishuNotesProvider(makeClient({ addNote }), makeTargets(), CFG);
    const ctx = makeCtx({});
    const result = await findCap(provider, 'add_note').invoke(ctx, { content: '测试' });
    expect((result.result as any).error).toContain('飞书暂时不可用');
    expect(addNote).toHaveBeenCalledTimes(1);
  });

  it('addNote 抛 FeishuUnavailableError → { result: { error: unavailable } }，addNote 仅调用 1 次', async () => {
    const addNote = vi.fn().mockRejectedValue(new FeishuUnavailableError('unavail'));
    const provider = new FeishuNotesProvider(makeClient({ addNote }), makeTargets(), CFG);
    const ctx = makeCtx({});
    const result = await findCap(provider, 'add_note').invoke(ctx, { content: '测试' });
    expect((result.result as any).error).toContain('飞书暂时不可用');
    expect(addNote).toHaveBeenCalledTimes(1);
  });

  it('建表后第二次 addNote 仍抛 FeishuUnavailableError → { result: { error: unavailable } }，createNotesBase 被调用', async () => {
    const addNote = vi.fn()
      .mockRejectedValueOnce(new FeishuTableMissingError('missing'))
      .mockRejectedValueOnce(new FeishuUnavailableError('unavail'));
    const provider = new FeishuNotesProvider(makeClient({ addNote }), makeTargets(), CFG);
    const ctx = makeCtx({});
    const result = await findCap(provider, 'add_note').invoke(ctx, { content: '测试' });
    expect((result.result as any).error).toContain('飞书暂时不可用');
    expect(addNote).toHaveBeenCalledTimes(2);
  });
});

describe('FeishuNotesProvider.capabilities — search_notes invoke 出错路径', () => {
  function findCap(provider: FeishuNotesProvider, name: string) {
    return provider.capabilities.find(c => c.name === name)!;
  }

  it('ctx.account 缺失 → { result: { error: 需要重连 } }，不调用 searchNotes', async () => {
    const searchNotes = vi.fn();
    const provider = new FeishuNotesProvider(makeClient({ searchNotes }), makeTargets(), CFG);
    const ctx = { userId: 'u1', timezone: 'Asia/Shanghai', language: 'zh' as const, now: new Date() };
    const result = await findCap(provider, 'search_notes').invoke(ctx, { keyword: '测试' });
    expect((result.result as any).error).toContain('飞书连接已失效');
    expect(searchNotes).not.toHaveBeenCalled();
  });

  it('targets.get 返回 null → { result: { notes: [], message: tableMissing } }，不建表', async () => {
    const createNotesBase = vi.fn();
    const provider = new FeishuNotesProvider(makeClient({ createNotesBase }), makeTargets(null), CFG);
    const ctx = makeCtx({});
    const result = await findCap(provider, 'search_notes').invoke(ctx, { keyword: '测试' });
    expect((result.result as any).notes).toEqual([]);
    expect((result.result as any).message).toContain('笔记表找不到了');
    expect(createNotesBase).not.toHaveBeenCalled();
  });

  it('searchNotes 抛 FeishuTableMissingError → { result: { notes: [], message: tableMissing } }，不建表', async () => {
    const searchNotes = vi.fn().mockRejectedValue(new FeishuTableMissingError('missing'));
    const createNotesBase = vi.fn();
    const provider = new FeishuNotesProvider(makeClient({ searchNotes, createNotesBase }), makeTargets(), CFG);
    const ctx = makeCtx({});
    const result = await findCap(provider, 'search_notes').invoke(ctx, { keyword: '测试' });
    expect((result.result as any).notes).toEqual([]);
    expect((result.result as any).message).toContain('笔记表找不到了');
    expect(createNotesBase).not.toHaveBeenCalled();
    expect(searchNotes).toHaveBeenCalledTimes(1);
  });

  it('searchNotes 抛 FeishuAuthError → invalidate 被调用，{ result: { error: 需要重连 } }', async () => {
    const searchNotes = vi.fn().mockRejectedValue(new FeishuAuthError('auth'));
    const invalidate = vi.fn().mockResolvedValue(undefined);
    const provider = new FeishuNotesProvider(makeClient({ searchNotes }), makeTargets(), CFG);
    const ctx = makeCtx({ accessMock: { token: vi.fn().mockResolvedValue('tok'), invalidate } });
    const result = await findCap(provider, 'search_notes').invoke(ctx, { keyword: '测试' });
    expect((result.result as any).error).toContain('飞书连接已失效');
    expect(invalidate).toHaveBeenCalledOnce();
  });

  it('searchNotes 抛 FeishuRateLimitError → { result: { error: unavailable } }', async () => {
    const searchNotes = vi.fn().mockRejectedValue(new FeishuRateLimitError('rate'));
    const provider = new FeishuNotesProvider(makeClient({ searchNotes }), makeTargets(), CFG);
    const ctx = makeCtx({});
    const result = await findCap(provider, 'search_notes').invoke(ctx, { keyword: '测试' });
    expect((result.result as any).error).toContain('飞书暂时不可用');
  });
});

describe('FeishuNotesProvider.capabilities — recent_notes invoke 出错路径', () => {
  function findCap(provider: FeishuNotesProvider, name: string) {
    return provider.capabilities.find(c => c.name === name)!;
  }

  it('ctx.account 缺失 → { result: { error: 需要重连 } }，不调用 recentNotes', async () => {
    const recentNotes = vi.fn();
    const provider = new FeishuNotesProvider(makeClient({ recentNotes }), makeTargets(), CFG);
    const ctx = { userId: 'u1', timezone: 'Asia/Shanghai', language: 'zh' as const, now: new Date() };
    const result = await findCap(provider, 'recent_notes').invoke(ctx, { days: 7 });
    expect((result.result as any).error).toContain('飞书连接已失效');
    expect(recentNotes).not.toHaveBeenCalled();
  });

  it('targets.get 返回 null → { result: { notes: [], message: tableMissing } }，不建表', async () => {
    const createNotesBase = vi.fn();
    const provider = new FeishuNotesProvider(makeClient({ createNotesBase }), makeTargets(null), CFG);
    const ctx = makeCtx({});
    const result = await findCap(provider, 'recent_notes').invoke(ctx, { days: 7 });
    expect((result.result as any).notes).toEqual([]);
    expect((result.result as any).message).toContain('笔记表找不到了');
    expect(createNotesBase).not.toHaveBeenCalled();
  });

  it('recentNotes 抛 FeishuAuthError → invalidate 被调用，{ result: { error: 需要重连 } }', async () => {
    const recentNotes = vi.fn().mockRejectedValue(new FeishuAuthError('auth'));
    const invalidate = vi.fn().mockResolvedValue(undefined);
    const provider = new FeishuNotesProvider(makeClient({ recentNotes }), makeTargets(), CFG);
    const ctx = makeCtx({ accessMock: { token: vi.fn().mockResolvedValue('tok'), invalidate } });
    const result = await findCap(provider, 'recent_notes').invoke(ctx, { days: 7 });
    expect((result.result as any).error).toContain('飞书连接已失效');
    expect(invalidate).toHaveBeenCalledOnce();
  });

  it('en: recentNotes 抛 FeishuRateLimitError → 英文 unavailable 文案', async () => {
    const recentNotes = vi.fn().mockRejectedValue(new FeishuRateLimitError('rate'));
    const provider = new FeishuNotesProvider(makeClient({ recentNotes }), makeTargets(), CFG);
    const ctx = makeCtx({ language: 'en' });
    const result = await findCap(provider, 'recent_notes').invoke(ctx, { days: 7 });
    expect((result.result as any).error).toContain('temporarily unavailable');
  });
});
