import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { User } from '../users/entities/user.entity';
import { PluginInstallation } from './entities/plugin-installation.entity';
import { PluginConnection } from './entities/plugin-connection.entity';
import { TokenCrypto } from './token-crypto';
import { ReauthRequiredError } from './plugin-errors';
import { PluginConnectionService } from './plugin-connection.service';
import { PluginInstallationsService } from './plugin-installations.service';
import { officialDirectory } from './testing/official-directory';
import { PluginRuntime } from './plugin-runtime';
import { PluginChatBridge } from './plugin-chat.bridge';
import { FakePluginProvider, makeFakeCapability, FAKE_CHAT_CARD } from './testing/fake-plugin';
import { PluginCardRecord } from './plugin-output';
import type { AccountConnector, PluginProvider, PluginAccount, TokenSet, Localized } from './plugin.types';
import { testAnalytics } from '../analytics/testing/analytics-stub';

vi.setConfig({ testTimeout: 30_000 });

// 32 字节 ASCII key，base64 编码
const TEST_KEY_B64 = Buffer.from('test-key-for-access-spec-32byte!').toString('base64');
// { "1": key } で版本 "1" に対応
const crypto = new TokenCrypto({ '1': TEST_KEY_B64 }, '1');

// 假配置：accessFor 只用 ds 和 crypto，config 不被调用
const fakeConfig = { get: (_k: string, fb?: unknown) => fb } as never;

const ACCESS_TEST_ENTITIES = [User, PluginInstallation, PluginConnection];
const ds: DataSource | null = await createTestDataSource(ACCESS_TEST_ENTITIES);

// ───── 辅助函数 ─────────────────────────────────────────────────────────────

function makeAccountProvider(
  id: string,
  connector: AccountConnector,
  capabilities = makeFakeCapability('cap', { result: { ok: true }, card: FAKE_CHAT_CARD }),
): PluginProvider & { account: PluginAccount } {
  const inner = new FakePluginProvider({
    id,
    capabilities: [capabilities],
    manifest: { needsAccount: true },
  });
  return Object.assign(inner, {
    account: {
      serviceName: { zh: '飞书', en: 'Feishu' } as Localized,
      connector,
    },
  });
}

function makeUser(userId: string): User {
  const u = new User();
  u.id = userId;
  u.timezone = 'Asia/Shanghai';
  return u;
}

function neverConnector(): AccountConnector {
  return {
    authorizeUrl: () => '',
    exchangeCode: async () => { throw new Error('never'); },
    refresh: async () => { throw new Error('never'); },
    onConnected: async () => {},
  };
}

// 插入一条 plugin_connections 行（status=connected，访问令牌在 N 毫秒后到期）
async function insertConnectedRow(
  dataSource: DataSource,
  userId: string,
  pluginId: string,
  accessExpiresInMs: number,
  refreshExpiresInMs = 24 * 3600 * 1000,
): Promise<void> {
  const accessExpiry = new Date(Date.now() + accessExpiresInMs);
  const refreshExpiry = new Date(Date.now() + refreshExpiresInMs);
  await dataSource.query(
    `INSERT INTO plugin_connections
      (user_id, plugin_id, status, access_token_enc, refresh_token_enc,
       access_expires_at, refresh_expires_at, consented_at)
     VALUES ($1, $2, 'connected', $3, $4, $5, $6, now())`,
    [userId, pluginId, crypto.encrypt('old-access'), crypto.encrypt('old-refresh'), accessExpiry, refreshExpiry],
  );
}

// ─────────────────────────────────────────────────────────────────────────────

describe.skipIf(!ds)('PluginConnectionService.accessFor — AccessHandle.token()', () => {
  let userId: string;

  beforeEach(async () => {
    await ds!.query('TRUNCATE plugin_connections, plugin_installations, users RESTART IDENTITY CASCADE');
    const rows = await ds!.query(
      `INSERT INTO users (nickname) VALUES (NULL) RETURNING id`,
    );
    userId = String(rows[0].id);
  });
  afterAll(async () => { await destroyTestDataSource(ds); });

  // ── Test 1: 两个并发 token() 只续期一次 ─────────────────────────────────

  it('两个并发 token() 在令牌近期过期时只调用 connector.refresh 一次，两者都拿到新令牌', async () => {
    const PLUGIN_ID = 'feishu-notes';
    // 访问令牌 2 分钟后过期（< 5 分钟阈值），触发续期路径
    await insertConnectedRow(ds!, userId, PLUGIN_ID, 2 * 60 * 1000);

    let refreshCallCount = 0;
    const newTokenSet: TokenSet = {
      accessToken: 'new-access-token',
      refreshToken: 'new-refresh-token',
      accessExpiresAt: new Date(Date.now() + 2 * 3600 * 1000),
      refreshExpiresAt: new Date(Date.now() + 24 * 3600 * 1000),
      scopes: null,
    };

    const connector: AccountConnector = {
      authorizeUrl: () => '',
      exchangeCode: async () => { throw new Error('never'); },
      refresh: async (_rt: string): Promise<TokenSet> => {
        refreshCallCount++;
        // 短暂 sleep，让第二个并发调用有机会进入事务等待锁
        await new Promise(r => setTimeout(r, 10));
        return newTokenSet;
      },
      onConnected: async () => {},
    };

    const provider = makeAccountProvider(PLUGIN_ID, connector);
    const directory = officialDirectory([provider]);
    const installations = new PluginInstallationsService(ds!, testAnalytics());
    const svc = new PluginConnectionService(ds!, directory, installations, fakeConfig, crypto, testAnalytics());

    const handle = svc.accessFor(userId, provider);

    const [token1, token2] = await Promise.all([handle.token(), handle.token()]);

    expect(refreshCallCount).toBe(1);
    expect(token1).toBe('new-access-token');
    expect(token2).toBe('new-access-token');

    // DB 里的密文可以解密为新令牌
    const rows: { access_token_enc: string }[] = await ds!.query(
      'SELECT access_token_enc FROM plugin_connections WHERE user_id = $1 AND plugin_id = $2',
      [userId, PLUGIN_ID],
    );
    expect(crypto.decrypt(rows[0].access_token_enc)).toBe('new-access-token');
  });

  // ── Test 2: 续期失败 → needs_reauth，密文清空 ───────────────────────────

  it('connector.refresh 抛 ReauthRequiredError → 状态变为 needs_reauth，access/refresh 密文为 null', async () => {
    const PLUGIN_ID = 'feishu-notes-fail';
    await insertConnectedRow(ds!, userId, PLUGIN_ID, 2 * 60 * 1000);

    const connector: AccountConnector = {
      authorizeUrl: () => '',
      exchangeCode: async () => { throw new Error('never'); },
      refresh: async (): Promise<TokenSet> => { throw new ReauthRequiredError(); },
      onConnected: async () => {},
    };

    const provider = makeAccountProvider(PLUGIN_ID, connector);
    const directory = officialDirectory([provider]);
    const svc = new PluginConnectionService(ds!, directory, new PluginInstallationsService(ds!, testAnalytics()), fakeConfig, crypto, testAnalytics());

    const handle = svc.accessFor(userId, provider);
    await expect(handle.token()).rejects.toBeInstanceOf(ReauthRequiredError);

    const rows: { status: string; access_token_enc: string | null; refresh_token_enc: string | null }[] =
      await ds!.query(
        'SELECT status, access_token_enc, refresh_token_enc FROM plugin_connections WHERE user_id = $1 AND plugin_id = $2',
        [userId, PLUGIN_ID],
      );
    expect(rows[0].status).toBe('needs_reauth');
    expect(rows[0].access_token_enc).toBeNull();
    expect(rows[0].refresh_token_enc).toBeNull();
  });

  // ── Test 3: 未连接 → 能力不被调用，工具结果带 error ────────────────────

  it('plugin_connections 无行时插件方能力不被调用，工具结果包含 error 字段', async () => {
    const PLUGIN_ID = 'feishu-notes-nc';
    // 不插入 plugin_connections 行 → statusFor 返回 'none'

    let capInvoked = false;
    const cap = makeFakeCapability('cap', {
      result: { ok: true },
    });
    // 包装能力以检测是否被调用
    const wrappedCap = {
      ...cap,
      invoke: async (ctx: Parameters<typeof cap.invoke>[0], args: Parameters<typeof cap.invoke>[1]) => {
        capInvoked = true;
        return cap.invoke(ctx, args);
      },
    };

    const provider = makeAccountProvider(PLUGIN_ID, neverConnector(), wrappedCap);
    const directory = officialDirectory([provider]);
    const installations = new PluginInstallationsService(ds!, testAnalytics());
    const svc = new PluginConnectionService(ds!, directory, installations, fakeConfig, crypto, testAnalytics());
    const runtime = new PluginRuntime(directory, installations, testAnalytics(), 1000, svc);
    const bridge = new PluginChatBridge(runtime);

    const user = makeUser(userId);
    const cards: PluginCardRecord[] = [];
    const tools = bridge.buildTools(user, [provider], cards, 'zh');
    expect(tools).toHaveLength(1);

    // 直接调用工具底层函数（schema 是 z.object({})，传空对象即可）
    const rawResult = await (tools[0] as unknown as { func: (args: Record<string, unknown>) => Promise<string> })
      .func({});
    const parsed: unknown = JSON.parse(rawResult);

    expect(parsed).toHaveProperty('error');
    expect((parsed as { error: string }).error).toContain('飞书');
    expect((parsed as { error: string }).error).toContain('这次没有办成');
    expect(capInvoked).toBe(false);
  });

  // ── Test 4: 令牌 > 5 分钟有效 → 直接解密返回，不续期 ──────────────────

  it('令牌距到期仍有 10 分钟时直接返回，不调用 connector.refresh', async () => {
    const PLUGIN_ID = 'feishu-notes-fresh';
    await insertConnectedRow(ds!, userId, PLUGIN_ID, 10 * 60 * 1000); // 10 分钟后到期

    let refreshCallCount = 0;
    const connector: AccountConnector = {
      ...neverConnector(),
      refresh: async () => { refreshCallCount++; return {} as never; },
    };

    const provider = makeAccountProvider(PLUGIN_ID, connector);
    const svc = new PluginConnectionService(ds!, officialDirectory([provider]), new PluginInstallationsService(ds!, testAnalytics()), fakeConfig, crypto, testAnalytics());

    const token = await svc.accessFor(userId, provider).token();
    expect(token).toBe('old-access');
    expect(refreshCallCount).toBe(0);
  });

  // ── Test 5: 无 refresh_token 且访问令牌即将过期 → needs_reauth ──────────

  it('refresh_token_enc 为 null 且访问令牌近期过期 → 标 needs_reauth，抛 ReauthRequiredError', async () => {
    const PLUGIN_ID = 'feishu-notes-nort';
    // 插入一行，refresh_token_enc 为 null（无法续期）
    const accessExpiry = new Date(Date.now() + 2 * 60 * 1000); // 2 分钟
    await ds!.query(
      `INSERT INTO plugin_connections
        (user_id, plugin_id, status, access_token_enc, refresh_token_enc, access_expires_at, consented_at)
       VALUES ($1, $2, 'connected', $3, NULL, $4, now())`,
      [userId, PLUGIN_ID, crypto.encrypt('old-access'), accessExpiry],
    );

    const provider = makeAccountProvider(PLUGIN_ID, neverConnector());
    const svc = new PluginConnectionService(ds!, officialDirectory([provider]), new PluginInstallationsService(ds!, testAnalytics()), fakeConfig, crypto, testAnalytics());

    await expect(svc.accessFor(userId, provider).token()).rejects.toBeInstanceOf(ReauthRequiredError);

    const rows: { status: string }[] = await ds!.query(
      'SELECT status FROM plugin_connections WHERE user_id = $1 AND plugin_id = $2',
      [userId, PLUGIN_ID],
    );
    expect(rows[0].status).toBe('needs_reauth');
  });

  // ── Test 6: F3 — invalidate ──────────────────────────────────────────────

  it('invalidate 后 status 变为 needs_reauth、两份密文为 NULL', async () => {
    const PLUGIN_ID = 'feishu-notes-invalidate';
    // 插入 connected 行，10 分钟后到期（快路径有效，不会触发续期）
    await insertConnectedRow(ds!, userId, PLUGIN_ID, 10 * 60 * 1000);

    const provider = makeAccountProvider(PLUGIN_ID, neverConnector());
    const svc = new PluginConnectionService(
      ds!, officialDirectory([provider]), new PluginInstallationsService(ds!, testAnalytics()), fakeConfig, crypto, testAnalytics(),
    );

    const handle = svc.accessFor(userId, provider);
    await handle.invalidate();

    const rows: { status: string; access_token_enc: string | null; refresh_token_enc: string | null }[] =
      await ds!.query(
        'SELECT status, access_token_enc, refresh_token_enc FROM plugin_connections WHERE user_id = $1 AND plugin_id = $2',
        [userId, PLUGIN_ID],
      );
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('needs_reauth');
    expect(rows[0].access_token_enc).toBeNull();
    expect(rows[0].refresh_token_enc).toBeNull();
  });

  // ── Test 7: F4 — empty refreshToken in renewal → NULL in DB ─────────────

  it('续期返回 refreshToken 为空字符串时 refresh_token_enc 为 NULL', async () => {
    const PLUGIN_ID = 'feishu-notes-emptyrt';
    // 访问令牌 2 分钟后到期，触发续期路径
    await insertConnectedRow(ds!, userId, PLUGIN_ID, 2 * 60 * 1000);

    const connector: AccountConnector = {
      authorizeUrl: () => '',
      exchangeCode: async () => { throw new Error('never'); },
      refresh: async (): Promise<TokenSet> => ({
        accessToken: 'new-access-emptyrt',
        refreshToken: '',   // ← 空字符串，应该存 NULL 而不是加密空串
        accessExpiresAt: new Date(Date.now() + 2 * 3600 * 1000),
        refreshExpiresAt: null,
        scopes: null,
      }),
      onConnected: async () => {},
    };

    const provider = makeAccountProvider(PLUGIN_ID, connector);
    const svc = new PluginConnectionService(
      ds!, officialDirectory([provider]), new PluginInstallationsService(ds!, testAnalytics()), fakeConfig, crypto, testAnalytics(),
    );

    await svc.accessFor(userId, provider).token();

    const rows: { refresh_token_enc: string | null }[] = await ds!.query(
      'SELECT refresh_token_enc FROM plugin_connections WHERE user_id = $1 AND plugin_id = $2',
      [userId, PLUGIN_ID],
    );
    expect(rows[0].refresh_token_enc).toBeNull();
  });
});
