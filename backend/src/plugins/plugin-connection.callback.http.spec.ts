import { describe, it, expect, afterAll, beforeAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { APP_GUARD } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerModule } from '@nestjs/throttler';
import { ConfigService } from '@nestjs/config';
import { getRepositoryToken } from '@nestjs/typeorm';
import type { EntityManager } from 'typeorm';
import { setupApp } from '../app.setup';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';
import { User } from '../users/entities/user.entity';
import { PluginInstallation } from './entities/plugin-installation.entity';
import { PluginConnection } from './entities/plugin-connection.entity';
import { PluginOAuthState } from './entities/plugin-oauth-state.entity';
import { AiNewsDigest } from './ai-news/entities/ai-news-digest.entity';
import { FeishuNotesTarget } from './feishu-notes/entities/feishu-notes-target.entity';
import {
  PLUGIN_PROVIDERS,
  type PluginProvider, type PluginManifest, type PluginCapability,
  type PluginUserContext, type PluginAccount,
  type AccessHandle, type TokenSet, type PluginAudience,
} from './plugin.types';
import { PluginRegistry } from './plugin-registry';
import { PluginDirectory } from './plugin-directory';
import { UserPluginsService } from './recipes/user-plugins.service';
import { PluginInstallationsService } from './plugin-installations.service';
import { PluginConnectionService } from './plugin-connection.service';
import { PluginOAuthController } from './plugin-oauth.controller';
import { TokenCrypto, PLUGIN_TOKEN_CRYPTO } from './token-crypto';
import { ReauthRequiredError } from './plugin-errors';

vi.setConfig({ testTimeout: 30_000 });

// 32-byte key for AES-256-GCM
const TEST_KEY = Buffer.alloc(32).fill(0x42).toString('base64');
const TEST_CRYPTO = new TokenCrypto({ '1': TEST_KEY }, '1');

const FAKE_TOKEN_SET: TokenSet = {
  accessToken: 'at-plaintext-secret',
  refreshToken: 'rt-plaintext-secret',
  accessExpiresAt: new Date(Date.now() + 7_200_000),
  refreshExpiresAt: new Date(Date.now() + 86_400_000),
  scopes: 'offline_access bitable:app',
};

class FakeConnector {
  exchangeCodeSpy = vi.fn().mockResolvedValue(FAKE_TOKEN_SET);
  onConnectedSpy = vi.fn().mockResolvedValue(undefined);

  authorizeUrl(p: { state: string; codeChallenge: string; redirectUri: string }): string {
    return `https://example.feishu.cn/auth?state=${p.state}`;
  }

  async exchangeCode(p: { code: string; codeVerifier: string; redirectUri: string }): Promise<TokenSet> {
    return this.exchangeCodeSpy(p);
  }

  async refresh(): Promise<TokenSet> {
    throw new ReauthRequiredError();
  }

  async onConnected(ctx: PluginUserContext, access: AccessHandle): Promise<void> {
    return this.onConnectedSpy(ctx, access);
  }
}

class FakeAccountPlugin implements PluginProvider {
  constructor(private readonly fakeConnector: FakeConnector) {}

  readonly manifest: PluginManifest = {
    id: 'test-account-plugin',
    name: { zh: '测试账号插件', en: 'Test Account Plugin' },
    icon: { glyph: { zh: '测', en: 'TA' }, color: '#000000' },
    intro: { zh: '测试用的账号插件', en: 'Account plugin for tests' },
    description: { zh: '描述内容', en: 'Description content' },
    dataLocation: { zh: '测试位置', en: 'Test location' },
    willDo: [{ zh: '做测试', en: 'Do testing' }],
    cannotDo: [{ zh: '不做其他', en: 'Nothing else' }],
    needsAccount: true,
    hasDailyCard: false,
  };

  get account(): PluginAccount {
    return {
      serviceName: { zh: '测试服务', en: 'Test Service' },
      connector: this.fakeConnector,
    };
  }

  readonly capabilities: PluginCapability[] = [];
  isAvailableTo(_audience: PluginAudience): boolean { return true; }
  async getPage(): Promise<unknown> { return { title: '页面', blocks: [{ type: 'text', text: '内容' }] }; }
  async handleAction(): Promise<unknown> { return {}; }
  async onUninstall(_userId: string, _manager: EntityManager): Promise<void> {}
}

const CALLBACK_ENTITIES = [User, PluginInstallation, AiNewsDigest, PluginConnection, PluginOAuthState, FeishuNotesTarget];

async function createCallbackApp(ds: DataSource, fakePlugin: FakeAccountPlugin) {
  const moduleRef = await Test.createTestingModule({
    imports: [
      JwtModule.register({}),
      ThrottlerModule.forRoot({ throttlers: [{ name: 'default', ttl: 60_000, limit: 1_000 }] }),
    ],
    controllers: [PluginOAuthController],
    providers: [
      PluginRegistry,
      PluginDirectory,
      // 这里只测官方账号插件的授权回调，没有自建插件
      { provide: UserPluginsService, useValue: { listMine: async () => [], providersFor: async () => [], providerFor: async () => null } },
      PluginInstallationsService,
      PluginConnectionService,
      { provide: PLUGIN_PROVIDERS, useFactory: () => [fakePlugin] },
      { provide: PLUGIN_TOKEN_CRYPTO, useValue: TEST_CRYPTO },
      {
        provide: ConfigService,
        useValue: {
          get: (key: string, fallback?: unknown) =>
            key === 'plugins.oauth_redirect_url'
              ? 'https://localhost/api/plugins/oauth/callback'
              : fallback,
        },
      },
      { provide: DataSource, useValue: ds },
      { provide: getRepositoryToken(User), useValue: ds.getRepository(User) },
      { provide: APP_GUARD, useClass: JwtAuthGuard },
    ],
  }).compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>();
  setupApp(app);
  await app.listen(0);

  const jwt = moduleRef.get(JwtService);
  return {
    app,
    baseUrl: await app.getUrl(),
    tokenFor: (userId: string) => jwt.sign({ sub: userId }, { secret: 'default-secret' }),
  };
}

async function resetCallbackDb(ds: DataSource): Promise<{ zhUserId: string; enUserId: string }> {
  await ds.query(
    'TRUNCATE plugin_connections, plugin_oauth_states, plugin_installations, users RESTART IDENTITY CASCADE',
  );
  const [zhRow] = await ds.query(
    `INSERT INTO users (email, password_hash) VALUES ('zh@example.com', 'x') RETURNING id`,
  );
  const [enRow] = await ds.query(
    `INSERT INTO users (email, password_hash, language) VALUES ('en@example.com', 'x', 'en') RETURNING id`,
  );
  return { zhUserId: String(zhRow.id), enUserId: String(enRow.id) };
}

async function insertState(
  ds: DataSource,
  userId: string,
  options?: { state?: string; pluginId?: string; expiresOffset?: number },
): Promise<string> {
  const state = options?.state ?? 'test-state-' + Math.random().toString(36).slice(2);
  const pluginId = options?.pluginId ?? 'test-account-plugin';
  const expiresAt = new Date(Date.now() + (options?.expiresOffset ?? 600_000));
  await ds.query(
    `INSERT INTO plugin_oauth_states (state, user_id, plugin_id, code_verifier, consented_at, expires_at)
     VALUES ($1, $2, $3, $4, now(), $5)`,
    [state, userId, pluginId, 'code-verifier-43-chars-long-aaaaaaaaaaaaaaaa', expiresAt],
  );
  return state;
}

const ds: DataSource | null = await createTestDataSource(CALLBACK_ENTITIES);

describe.skipIf(!ds)('GET /api/plugins/oauth/callback', () => {
  let connector: FakeConnector;
  let fakePlugin: FakeAccountPlugin;
  let ctx: Awaited<ReturnType<typeof createCallbackApp>>;
  let zhUserId: string;
  let enUserId: string;

  beforeAll(async () => {
    connector = new FakeConnector();
    fakePlugin = new FakeAccountPlugin(connector);
    ctx = await createCallbackApp(ds!, fakePlugin);
  });

  afterAll(async () => {
    await ctx?.app.close();
    await destroyTestDataSource(ds);
  });

  beforeEach(async () => {
    ({ zhUserId, enUserId } = await resetCallbackDb(ds!));
    connector.exchangeCodeSpy = vi.fn().mockResolvedValue(FAKE_TOKEN_SET);
    connector.onConnectedSpy = vi.fn().mockResolvedValue(undefined);
  });

  // ── 成功路径 ──────────────────────────────────────────────────────────

  it('成功：token 以密文存库，密文 ≠ 明文，解密后等于明文', async () => {
    const state = await insertState(ds!, zhUserId);

    const res = await request(ctx.baseUrl).get(
      `/api/plugins/oauth/callback?code=test-code&state=${state}`,
    );

    expect(res.status).toBe(200);

    const rows: { access_token_enc: string; refresh_token_enc: string; status: string }[] =
      await ds!.query(
        `SELECT access_token_enc, refresh_token_enc, status FROM plugin_connections WHERE user_id = $1`,
        [zhUserId],
      );
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('connected');

    // 密文不等于明文
    expect(rows[0].access_token_enc).not.toBe('at-plaintext-secret');
    expect(rows[0].refresh_token_enc).not.toBe('rt-plaintext-secret');

    // 解密等于明文
    expect(TEST_CRYPTO.decrypt(rows[0].access_token_enc)).toBe('at-plaintext-secret');
    expect(TEST_CRYPTO.decrypt(rows[0].refresh_token_enc)).toBe('rt-plaintext-secret');
  });

  it('成功：onConnected 被调用一次', async () => {
    const state = await insertState(ds!, zhUserId);
    await request(ctx.baseUrl).get(
      `/api/plugins/oauth/callback?code=test-code&state=${state}`,
    );
    expect(connector.onConnectedSpy).toHaveBeenCalledTimes(1);
  });

  it('成功：响应头含 CSP 和 Cache-Control: no-store', async () => {
    const state = await insertState(ds!, zhUserId);
    const res = await request(ctx.baseUrl).get(
      `/api/plugins/oauth/callback?code=test-code&state=${state}`,
    );

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.headers['content-security-policy']).toBe(
      "default-src 'none'; style-src 'unsafe-inline'",
    );
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('成功：HTML 和 URL 中不含任何 token 明文', async () => {
    const state = await insertState(ds!, zhUserId);
    const res = await request(ctx.baseUrl).get(
      `/api/plugins/oauth/callback?code=test-code&state=${state}`,
    );

    expect(res.text).not.toContain('at-plaintext-secret');
    expect(res.text).not.toContain('rt-plaintext-secret');
    expect(res.text).not.toContain('test-code');
  });

  // ── state 只能用一次 ──────────────────────────────────────────────────

  it('同一 state 第二次访问：返回 linkExpired，exchangeCode 只调用一次', async () => {
    const state = await insertState(ds!, zhUserId);

    await request(ctx.baseUrl).get(
      `/api/plugins/oauth/callback?code=first-code&state=${state}`,
    );

    const res = await request(ctx.baseUrl).get(
      `/api/plugins/oauth/callback?code=second-code&state=${state}`,
    );

    expect(res.status).toBe(200);
    expect(res.text).toContain('链接已失效');
    expect(connector.exchangeCodeSpy).toHaveBeenCalledTimes(1);
  });

  // ── 过期的 state ──────────────────────────────────────────────────────

  it('过期 state：返回 linkExpired，不创建连接', async () => {
    const state = await insertState(ds!, zhUserId, { expiresOffset: -60_000 });

    const res = await request(ctx.baseUrl).get(
      `/api/plugins/oauth/callback?code=test-code&state=${state}`,
    );

    expect(res.status).toBe(200);
    expect(res.text).toContain('链接已失效');

    const rows = await ds!.query(
      `SELECT 1 FROM plugin_connections WHERE user_id = $1`,
      [zhUserId],
    );
    expect(rows).toHaveLength(0);
  });

  // ── 用户拒绝授权 ──────────────────────────────────────────────────────

  it('error=access_denied：返回 denied，不创建连接，不调用 exchangeCode', async () => {
    const state = await insertState(ds!, zhUserId);

    const res = await request(ctx.baseUrl).get(
      `/api/plugins/oauth/callback?state=${state}&error=access_denied`,
    );

    expect(res.status).toBe(200);
    expect(res.text).toContain('取消了授权');

    const rows = await ds!.query(
      `SELECT 1 FROM plugin_connections WHERE user_id = $1`,
      [zhUserId],
    );
    expect(rows).toHaveLength(0);
    expect(connector.exchangeCodeSpy).not.toHaveBeenCalled();
  });

  // ── onConnected 抛错 ──────────────────────────────────────────────────

  it('onConnected 抛错：返回 setupFailed，不保留连接行', async () => {
    connector.onConnectedSpy = vi.fn().mockRejectedValue(new Error('build table failed'));
    const state = await insertState(ds!, zhUserId);

    const res = await request(ctx.baseUrl).get(
      `/api/plugins/oauth/callback?code=test-code&state=${state}`,
    );

    expect(res.status).toBe(200);
    expect(res.text).toContain('建笔记表失败');

    const rows = await ds!.query(
      `SELECT 1 FROM plugin_connections WHERE user_id = $1`,
      [zhUserId],
    );
    expect(rows).toHaveLength(0);
  });

  // ── 语言 ──────────────────────────────────────────────────────────────

  it('用户 language=en：页面使用英文成功文案', async () => {
    const state = await insertState(ds!, enUserId);

    const res = await request(ctx.baseUrl).get(
      `/api/plugins/oauth/callback?code=test-code&state=${state}`,
    );

    expect(res.status).toBe(200);
    // English connected message contains the English service name
    expect(res.text).toContain('Test Service connected');
    expect(res.text).not.toContain('已连接');
  });

  // ── F7：HTML <title> 不含字面量 {service} ──────────────────────────────────

  it('F7：成功回调页面 <title> 包含服务名"测试服务"，不含字面量 {service}', async () => {
    const state = await insertState(ds!, zhUserId);
    const res = await request(ctx.baseUrl).get(
      `/api/plugins/oauth/callback?code=test-code&state=${state}`,
    );
    expect(res.status).toBe(200);
    expect(res.text).toContain('<title>连接测试服务</title>');
    expect(res.text).not.toContain('{service}');
  });

  it('F7：失败回调页面同样不含字面量 {service}', async () => {
    // 过期 state 触发 linkExpired（catch 分支）
    const state = await insertState(ds!, zhUserId, { expiresOffset: -60_000 });
    const res = await request(ctx.baseUrl).get(
      `/api/plugins/oauth/callback?code=test-code&state=${state}`,
    );
    expect(res.status).toBe(200);
    expect(res.text).not.toContain('{service}');
  });

  // ── F1：重连时 onConnected 失败不破坏原有连接行 ──────────────────────────────

  it('重连时 onConnected 抛错，原有的 needs_reauth 行保持不变（不被删除）', async () => {
    // 预先插入一行 needs_reauth（模拟之前连接过、后续续期失败的状态）
    await ds!.query(
      `INSERT INTO plugin_connections
         (user_id, plugin_id, status, access_token_enc, refresh_token_enc, access_expires_at, consented_at)
       VALUES ($1, 'test-account-plugin', 'needs_reauth', NULL, NULL, now(), now())`,
      [zhUserId],
    );

    connector.onConnectedSpy = vi.fn().mockRejectedValue(new Error('rebuild failed'));
    const state = await insertState(ds!, zhUserId);

    const res = await request(ctx.baseUrl).get(
      `/api/plugins/oauth/callback?code=test-code&state=${state}`,
    );

    expect(res.status).toBe(200);
    expect(res.text).toContain('建笔记表失败');

    // 原来那行应该还在，状态仍为 needs_reauth
    const rows: { status: string }[] = await ds!.query(
      `SELECT status FROM plugin_connections WHERE user_id = $1`,
      [zhUserId],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('needs_reauth');
  });

  it('onConnected 收到的 token() 等于换取的 accessToken，且此时 plugin_connections 里还没有这行', async () => {
    let capturedToken: string | null = null;
    let rowsInDbDuringOnConnected = -1;

    connector.onConnectedSpy = vi.fn().mockImplementation(
      async (_ctx: unknown, access: AccessHandle) => {
        capturedToken = await access.token();
        const rows = await ds!.query(
          `SELECT 1 FROM plugin_connections WHERE user_id = $1`,
          [zhUserId],
        );
        rowsInDbDuringOnConnected = rows.length;
      },
    );

    const state = await insertState(ds!, zhUserId);
    await request(ctx.baseUrl).get(
      `/api/plugins/oauth/callback?code=test-code&state=${state}`,
    );

    expect(capturedToken).toBe(FAKE_TOKEN_SET.accessToken);
    expect(rowsInDbDuringOnConnected).toBe(0);
  });

  // ── 基础设施异常兜底 ────────────────────────────────────────────────────

  it('handleCallback 抛出未捕获异常：仍返回 200 HTML（不返回 JSON 500）', async () => {
    const spy = vi.spyOn(PluginConnectionService.prototype, 'handleCallback')
      .mockRejectedValue(new Error('simulated DB crash'));

    try {
      const res = await request(ctx.baseUrl).get(
        '/api/plugins/oauth/callback?code=test-code&state=any-state',
      );
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/text\/html/);
      expect(res.text).toContain('</html>');
    } finally {
      spy.mockRestore();
    }
  });

  const open = (query: string) => request(ctx.baseUrl).get(`/api/plugins/oauth/callback?${query}`);
  const connections = () =>
    ds!.query<{ status: string }[]>('SELECT status FROM plugin_connections WHERE user_id = $1', [zhUserId]);

  // ── 手机发起（标识没有前缀）：仍是原来的页面，不跳转 ─────────────────────

  describe('手机发起的授权：仍是「回到 App」的页面', () => {
    function expectAppPage(res: request.Response, href: string) {
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe('text/html; charset=utf-8');
      expect(res.headers).not.toHaveProperty('location');
      expect(res.text).toContain(`<a href="${href}">`);
    }

    it('成功', async () => {
      const state = await insertState(ds!, zhUserId);
      expectAppPage(await open(`code=test-code&state=${state}`), 'mysecretary://plugins/test-account-plugin/connected');
    });

    it('拒绝', async () => {
      const state = await insertState(ds!, zhUserId);
      expectAppPage(
        await open(`state=${state}&error=access_denied`),
        'mysecretary://plugins/test-account-plugin/connect-failed?reason=plugin.connect.denied',
      );
    });

    it('链接失效', async () => {
      const state = await insertState(ds!, zhUserId, { expiresOffset: -60_000 });
      expectAppPage(
        await open(`code=test-code&state=${state}`),
        'mysecretary://connect-failed?reason=plugin.connect.linkExpired',
      );
    });
  });

  // ── 网页发起（标识以 w. 开头）：跳回网页 ─────────────────────────────────

  describe('网页发起的授权：跳回网页', () => {
    const webState = (expiresOffset?: number) =>
      insertState(ds!, zhUserId, { state: `w.${Math.random().toString(36).slice(2)}`, expiresOffset });

    function expectBackToWeb(res: request.Response, location: string) {
      expect(res.status).toBe(302);
      expect(res.headers.location).toBe(location);
      expect(res.headers['cache-control']).toBe('no-store');
    }

    it('成功：回到这个插件的详情页，连接已存库', async () => {
      const res = await open(`code=test-code&state=${await webState()}`);
      expectBackToWeb(res, '/plugins/test-account-plugin?connect=ok');
      expect(await connections()).toEqual([{ status: 'connected' }]);
    });

    it('成功：响应头和正文里没有凭证、授权码、标识', async () => {
      const state = await webState();
      const res = await open(`code=test-code&state=${state}`);
      expect(res.status).toBe(302);
      const whole = JSON.stringify(res.headers) + res.text;
      for (const secret of ['at-plaintext-secret', 'rt-plaintext-secret', 'test-code', state]) {
        expect(whole).not.toContain(secret);
      }
    });

    it('用户拒绝：denied，不换取凭证，不创建连接', async () => {
      const res = await open(`state=${await webState()}&error=access_denied`);
      expectBackToWeb(res, '/plugins/test-account-plugin?connect=denied');
      expect(connector.exchangeCodeSpy).not.toHaveBeenCalled();
      expect(await connections()).toEqual([]);
    });

    it('换取凭证失败：unavailable，不创建连接', async () => {
      connector.exchangeCodeSpy = vi.fn().mockRejectedValue(new Error('feishu down'));
      const res = await open(`code=test-code&state=${await webState()}`);
      expectBackToWeb(res, '/plugins/test-account-plugin?connect=unavailable');
      expect(await connections()).toEqual([]);
    });

    it('onConnected 抛错：setupFailed，不创建连接', async () => {
      connector.onConnectedSpy = vi.fn().mockRejectedValue(new Error('build table failed'));
      const res = await open(`code=test-code&state=${await webState()}`);
      expectBackToWeb(res, '/plugins/test-account-plugin?connect=setupFailed');
      expect(await connections()).toEqual([]);
    });

    it('过期：回到插件列表，linkExpired，不换取凭证，不创建连接', async () => {
      const res = await open(`code=test-code&state=${await webState(-60_000)}`);
      expectBackToWeb(res, '/plugins?connect=linkExpired');
      expect(connector.exchangeCodeSpy).not.toHaveBeenCalled();
      expect(await connections()).toEqual([]);
    });

    it('第二次打开：linkExpired，只换取过一次，第一次连上的还在', async () => {
      const state = await webState();
      await open(`code=first-code&state=${state}`);
      const res = await open(`code=second-code&state=${state}`);
      expectBackToWeb(res, '/plugins?connect=linkExpired');
      expect(connector.exchangeCodeSpy).toHaveBeenCalledTimes(1);
      expect(await connections()).toEqual([{ status: 'connected' }]);
    });

    it('查不到的标识：linkExpired', async () => {
      expectBackToWeb(await open('code=test-code&state=w.no-such-state'), '/plugins?connect=linkExpired');
    });

    it('服务抛异常：unavailable', async () => {
      const spy = vi.spyOn(PluginConnectionService.prototype, 'handleCallback')
        .mockRejectedValue(new Error('simulated DB crash'));
      try {
        expectBackToWeb(await open('code=test-code&state=w.any'), '/plugins?connect=unavailable');
      } finally {
        spy.mockRestore();
      }
    });

    it('数据库真的报错（标识里带空字节）：unavailable，日志里没有标识和授权码', async () => {
      const lines: string[] = [];
      const capture = (chunk: unknown) => { lines.push(String(chunk)); return true; };
      const out = vi.spyOn(process.stdout, 'write').mockImplementation(capture);
      const err = vi.spyOn(process.stderr, 'write').mockImplementation(capture);
      let res: request.Response;
      try {
        res = await open('code=secret-code&state=w.secret-state%00');
      } finally {
        out.mockRestore();
        err.mockRestore();
      }
      expectBackToWeb(res, '/plugins?connect=unavailable');
      const log = lines.join('');
      expect(log).toContain('OAuth callback unexpected error');
      expect(log).not.toContain('secret-code');
      expect(log).not.toContain('secret-state');
    });

    // ── 请求里不管写什么，都不进跳转地址 ─────────────────────────────────

    const EVIL = encodeURIComponent('https://evil.example/');

    it.each([
      ['外部网址', `w.${EVIL}`],
      ['双斜杠', 'w.//evil.example'],
      ['反斜杠', 'w.%5C%5Cevil.example'],
      ['上级目录', 'w./../../evil'],
      ['换行，想多塞一个响应头', 'w.%0D%0ALocation:%20https://evil.example'],
    ])('标识里写%s：只跳 /plugins', async (_name, state) => {
      expectBackToWeb(await open(`code=c&state=${state}`), '/plugins?connect=linkExpired');
    });

    it.each(['pluginId', 'plugin_id', 'connect', 'redirect_uri', 'next', 'returnTo'])(
      '标识有效，另带 %s=外部网址：只跳这个插件的详情页',
      async (name) => {
        const res = await open(`code=c&state=${await webState()}&${name}=${EVIL}`);
        expectBackToWeb(res, '/plugins/test-account-plugin?connect=ok');
      },
    );

    it('error 里写外部网址：当作拒绝，不进地址', async () => {
      const res = await open(`state=${await webState()}&error=${EVIL}`);
      expectBackToWeb(res, '/plugins/test-account-plugin?connect=denied');
    });
  });

  // ── 标识不是一个字符串 ───────────────────────────────────────────────────

  it('标识传了两个（数组）：不当成网页发起的，按链接失效处理', async () => {
    const res = await open('code=c&state=w.a&state=w.b');
    expect(res.status).toBe(200);
    expect(res.text).toContain('链接已失效');
  });

  it.each(['state[x]=w.a', 'state[toString]=w.a', 'state[]=w.a'])(
    '标识是对象或数组（%s）：按链接失效处理，不报 500',
    async (query) => {
      // 现在用的 simple 解析不出对象；换成 extended 也不能出错
      ctx.app.set('query parser', 'extended');
      try {
        const res = await open(`code=c&${query}`);
        expect(res.status).toBe(200);
        expect(res.text).toContain('链接已失效');
      } finally {
        ctx.app.set('query parser', 'simple');
      }
    },
  );
});
