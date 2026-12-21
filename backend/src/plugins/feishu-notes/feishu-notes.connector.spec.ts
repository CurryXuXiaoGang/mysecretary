import { describe, it, expect, vi } from 'vitest';
import type { TokenSet, AccessHandle, PluginUserContext } from '../plugin.types';
import type { FeishuClient } from './feishu.client';
import type { FeishuNotesTargets } from './feishu-notes.targets';
import { FeishuNotesConnector } from './feishu-notes.connector';

// ── helpers ──────────────────────────────────────────────────────────────────

function makeCtx(userId: string): PluginUserContext {
  return { userId, timezone: 'Asia/Shanghai', language: 'zh', now: new Date() };
}

function makeAccess(token = 'test-access-token'): AccessHandle {
  return { token: vi.fn().mockResolvedValue(token), invalidate: vi.fn().mockResolvedValue(undefined) };
}

function makeTokenSet(): TokenSet {
  return {
    accessToken: 'at',
    refreshToken: 'rt',
    accessExpiresAt: new Date(Date.now() + 7_200_000),
    refreshExpiresAt: new Date(Date.now() + 86_400_000),
    scopes: 'offline_access bitable:app',
  };
}

/** Minimal stub of FeishuClient — only the methods FeishuNotesConnector calls */
function makeFakeClient(
  overrides: Partial<{
    createNotesBase: (token: string) => Promise<{ appToken: string; tableId: string; url: string }>;
  }> = {},
): FeishuClient {
  return {
    authorizeUrl: vi
      .fn()
      .mockReturnValue(
        'https://open.feishu.cn/open-apis/authen/v1/authorize?client_id=X&response_type=code',
      ),
    exchangeCode: vi.fn().mockResolvedValue(makeTokenSet()),
    refresh: vi.fn().mockResolvedValue(makeTokenSet()),
    createNotesBase: vi
      .fn()
      .mockResolvedValue({ appToken: 'app-t', tableId: 'tbl-t', url: 'https://feishu.cn/base/app-t' }),
    addNote: vi.fn(),
    searchNotes: vi.fn(),
    recentNotes: vi.fn(),
    ...overrides,
  } as unknown as FeishuClient;
}

/** Stub FeishuNotesTargets — returns plain object with vi.fn() methods; cast to FeishuNotesTargets at call site */
function makeFakeTargets(
  initial: { appToken: string; tableId: string; tableUrl: string } | null = null,
) {
  return {
    get: vi.fn().mockResolvedValue(initial),
    save: vi.fn().mockResolvedValue(undefined),
    deleteFor: vi.fn().mockResolvedValue(undefined),
  };
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe('FeishuNotesConnector', () => {
  describe('delegation — authorizeUrl / exchangeCode / refresh', () => {
    it('authorizeUrl 把参数原封不动传给 client 并返回结果', () => {
      const client = makeFakeClient();
      const connector = new FeishuNotesConnector(client, makeFakeTargets() as unknown as FeishuNotesTargets);
      const p = { state: 's1', codeChallenge: 'cc', redirectUri: 'https://example.com/cb' };
      const result = connector.authorizeUrl(p);
      expect(client.authorizeUrl).toHaveBeenCalledWith(p);
      expect(result).toBe(
        'https://open.feishu.cn/open-apis/authen/v1/authorize?client_id=X&response_type=code',
      );
    });

    it('exchangeCode 把参数原封不动传给 client', async () => {
      const client = makeFakeClient();
      const connector = new FeishuNotesConnector(client, makeFakeTargets() as unknown as FeishuNotesTargets);
      const p = { code: 'c1', codeVerifier: 'cv', redirectUri: 'https://example.com/cb' };
      await connector.exchangeCode(p);
      expect(client.exchangeCode).toHaveBeenCalledWith(p);
    });

    it('refresh 把 refreshToken 原封不动传给 client', async () => {
      const client = makeFakeClient();
      const connector = new FeishuNotesConnector(client, makeFakeTargets() as unknown as FeishuNotesTargets);
      await connector.refresh('my-refresh-token');
      expect(client.refresh).toHaveBeenCalledWith('my-refresh-token');
    });
  });

  describe('onConnected', () => {
    it('首次连接（targets.get 返回 null）：用 access.token() 调用 createNotesBase，把结果 save 进 targets', async () => {
      const client = makeFakeClient(); // createNotesBase → { appToken: 'app-t', tableId: 'tbl-t', url: '...' }
      const fakeTargets = makeFakeTargets(null);
      const connector = new FeishuNotesConnector(client, fakeTargets as unknown as FeishuNotesTargets);
      const access = makeAccess('tok-abc');

      await connector.onConnected(makeCtx('user-1'), access);

      expect(access.token).toHaveBeenCalled();
      expect(client.createNotesBase).toHaveBeenCalledWith('tok-abc');
      expect(fakeTargets.save).toHaveBeenCalledWith('user-1', {
        appToken: 'app-t',
        tableId: 'tbl-t',
        tableUrl: 'https://feishu.cn/base/app-t',
      });
    });

    it('已有表位置（targets.get 返回非 null）：不调用 createNotesBase，不调用 save', async () => {
      const existing = {
        appToken: 'existing-app',
        tableId: 'existing-tbl',
        tableUrl: 'https://existing.feishu.cn',
      };
      const client = makeFakeClient();
      const fakeTargets = makeFakeTargets(existing);
      const connector = new FeishuNotesConnector(client, fakeTargets as unknown as FeishuNotesTargets);
      const access = makeAccess();

      await connector.onConnected(makeCtx('user-1'), access);

      expect(client.createNotesBase).not.toHaveBeenCalled();
      expect(fakeTargets.save).not.toHaveBeenCalled();
    });

    it('断开后重连：不同调用之间 targets.get 语义由外部决定（connector 只观察 get 结果）', async () => {
      // 断开后 targets 表里的记录已被 PluginConnectionService.disconnect 保留
      // （contract §2.5：断开保留 plugin_feishu_notes_targets）。
      // 重连时 get 仍返回之前的记录，connector 应复用，不新建。
      const existing = { appToken: 'old-app', tableId: 'old-tbl', tableUrl: 'https://old.feishu.cn' };
      const client = makeFakeClient();
      const fakeTargets = makeFakeTargets(existing);
      const connector = new FeishuNotesConnector(client, fakeTargets as unknown as FeishuNotesTargets);

      await connector.onConnected(makeCtx('user-1'), makeAccess());

      expect(client.createNotesBase).not.toHaveBeenCalled();
    });
  });
});
