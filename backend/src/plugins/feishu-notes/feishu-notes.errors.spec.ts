import { describe, it, expect, vi } from 'vitest';
import type { FeishuClient } from './feishu.client';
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

  it('addNote 抛 FeishuAuthError → result.page 为需要重连页，含「飞书连接已失效」', async () => {
    const addNote = vi.fn().mockRejectedValue(new FeishuAuthError('auth error'));
    const provider = new FeishuNotesProvider(makeClient({ addNote }), makeTargets(), CFG);

    const result = await provider.handleAction(makeCtx({}), { action: 'add_note', text: '测试' });

    expect(() => validateActionResult(result)).not.toThrow();
    expect(JSON.stringify((result as any).page)).toContain('飞书连接已失效，请重新连接');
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

  it('addNote 成功后 recentNotes 抛 FeishuRateLimitError → 仍返回保存成功 toast，无 page', async () => {
    const recentNotes = vi.fn().mockRejectedValue(new FeishuRateLimitError('rate limit'));
    const provider = new FeishuNotesProvider(makeClient({ recentNotes }), makeTargets(), CFG);

    const result = await provider.handleAction(makeCtx({}), { action: 'add_note', text: '测试' });

    expect(() => validateActionResult(result)).not.toThrow();
    expect((result as any).toast).toBeTruthy();
    expect((result as any).page).toBeUndefined();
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
