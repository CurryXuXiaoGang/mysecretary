// 填密钥的账号连接：POST /api/plugins/:id/connection/key
import { describe, it, expect, afterAll, beforeAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { createPluginsApp, PLUGINS_ENTITIES, resetPluginsDb } from './testing/plugins-http-fixture';
import { FakePluginProvider } from './testing/fake-plugin';
import { PLUGIN_TOKEN_CRYPTO, TokenCrypto } from './token-crypto';
import { PluginConnectionService } from './plugin-connection.service';
import { ReauthRequiredError } from './plugin-errors';
import type { KeyConnector, PluginUserContext } from './plugin.types';

vi.setConfig({ testTimeout: 30_000 });

const KEY = 'the-good-key-0123456789';
const seenKeys: string[] = [];

const CONNECTOR: KeyConnector = {
  kind: 'key',
  guide: {
    url: 'https://example.com/keys',
    steps: [{ zh: '打开页面', en: 'Open the page' }, { zh: '复制密钥', en: 'Copy the key' }],
    label: { zh: '密钥', en: 'API key' },
  },
  async verify(ctx: PluginUserContext, key: string) {
    seenKeys.push(await ctx.account!.access.token());
    if (key === 'wrong-key-0123456789') throw new ReauthRequiredError();
    if (key === 'down-key-01234567890') throw new Error(`连不上，带着原文 ${key}`);
  },
};

const PLUGIN = new FakePluginProvider({
  id: 'key-plugin',
  connector: CONNECTOR,
  serviceNameLocalized: { zh: '测试笔记', en: 'Test Notes' },
});

const ds: DataSource | null = await createTestDataSource(PLUGINS_ENTITIES);
const crypto = new TokenCrypto({ '1': Buffer.alloc(32, 7).toString('base64') }, '1');

describe.skipIf(!ds)('POST /api/plugins/:id/connection/key', () => {
  let ctx: Awaited<ReturnType<typeof createPluginsApp>>;
  let userA: string;
  let userB: string;
  const logged: string[] = [];

  beforeAll(async () => {
    for (const level of ['log', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation((...args: unknown[]) => { logged.push(JSON.stringify(args)); });
    }
    ctx = await createPluginsApp(ds!, [PLUGIN], [{ provide: PLUGIN_TOKEN_CRYPTO, useValue: crypto }]);
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await ctx?.app.close();
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    [userA, userB] = await resetPluginsDb(ds!);
    seenKeys.length = 0;
    logged.length = 0;
    await install(userA);
  });

  const auth = (id: string) => ({ Authorization: `Bearer ${ctx.tokenFor(id)}` });
  const install = (id: string) => request(ctx.baseUrl).post('/api/plugins/key-plugin/installation').set(auth(id));
  const connect = (id: string, key: unknown) =>
    request(ctx.baseUrl).post('/api/plugins/key-plugin/connection/key').set(auth(id)).send({ key });
  const rows = () => ds!.query('SELECT * FROM plugin_connections');
  const handle = (userId: string) => ctx.moduleRef.get(PluginConnectionService).accessFor(userId, PLUGIN);

  it('密钥对：加密存下，返回里没有密钥', async () => {
    const res = await connect(userA, `  ${KEY}\n`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ connected: true });
    expect(seenKeys).toEqual([KEY]);
    const [row] = await rows();
    expect(row.status).toBe('connected');
    expect(row.access_token_enc).not.toContain(KEY);
    expect(row.refresh_token_enc).toBeNull();
    expect(row.access_expires_at).toBeNull();
    expect(row.consented_at).toBeInstanceOf(Date);
    await expect(handle(userA).token()).resolves.toBe(KEY);
  });

  it('详情里有填密钥要照着画的东西和连接状态，没有密钥', async () => {
    await connect(userA, KEY);
    const res = await request(ctx.baseUrl).get('/api/plugins/key-plugin').set(auth(userA));
    expect(res.body.connection).toBe('connected');
    expect(res.body.keyGuide).toEqual({ url: 'https://example.com/keys', steps: ['打开页面', '复制密钥'], label: '密钥' });
    expect(JSON.stringify(res.body)).not.toContain(KEY);
    const list = await request(ctx.baseUrl).get('/api/plugins').set(auth(userA));
    expect(JSON.stringify(list.body)).not.toContain(KEY);
  });

  it('密钥不对：400，说清是密钥的问题，什么都不存', async () => {
    const res = await connect(userA, 'wrong-key-0123456789');
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('密钥不对：测试笔记不认这串密钥。请检查有没有复制完整，或者重新生成一串。');
    expect(await rows()).toHaveLength(0);
  });

  it('对方连不上：502，说清不是密钥的问题，日志里没有密钥', async () => {
    const res = await connect(userA, 'down-key-01234567890');
    expect(res.status).toBe(502);
    expect(res.body.message).toBe('暂时连不上测试笔记，没法核对密钥。密钥没有保存，请稍后再试。');
    expect(await rows()).toHaveLength(0);
    expect(logged.join('')).not.toContain('down-key');
  });

  it('换一串密钥重新填，覆盖旧的；换错了保留原来的连接', async () => {
    await connect(userA, KEY);
    await connect(userA, 'another-good-key-000000');
    await expect(handle(userA).token()).resolves.toBe('another-good-key-000000');
    await connect(userA, 'wrong-key-0123456789');
    await expect(handle(userA).token()).resolves.toBe('another-good-key-000000');
  });

  it('对方后来不认了：标成需要重新连接，密文清掉', async () => {
    await connect(userA, KEY);
    await handle(userA).invalidate();
    const [row] = await rows();
    expect(row.status).toBe('needs_reauth');
    expect(row.access_token_enc).toBeNull();
    await expect(handle(userA).token()).rejects.toBeInstanceOf(ReauthRequiredError);
  });

  it('断开和卸载都删掉', async () => {
    await connect(userA, KEY);
    await request(ctx.baseUrl).delete('/api/plugins/key-plugin/connection').set(auth(userA));
    expect(await rows()).toHaveLength(0);
    await connect(userA, KEY);
    await request(ctx.baseUrl).delete('/api/plugins/key-plugin/installation').set(auth(userA));
    expect(await rows()).toHaveLength(0);
  });

  it('各人各的：B 拿不到 A 的；没装不能填', async () => {
    await connect(userA, KEY);
    await expect(handle(userB).token()).rejects.toBeInstanceOf(ReauthRequiredError);
    expect((await connect(userB, KEY)).status).toBe(403);
  });

  it.each([
    ['空', ''], ['只有空白', '   '], ['太短', 'short'], ['不是字符串', 123456789012],
    ['太长', 'x'.repeat(5000)], ['有中文', '有中文的密钥有中文的密钥'],
  ])(
    '格式不对的密钥 400，不回显内容：%s',
    async (_label, bad) => {
      const res = await connect(userA, bad);
      expect(res.status).toBe(400);
      expect(seenKeys).toEqual([]);
      if (typeof bad === 'string' && bad.trim()) expect(JSON.stringify(res.body)).not.toContain(bad);
    },
  );

  it('授权跳转那条路对填密钥的插件是 404', async () => {
    const res = await request(ctx.baseUrl).post('/api/plugins/key-plugin/connection/start').set(auth(userA)).send({});
    expect(res.status).toBe(404);
  });
});
