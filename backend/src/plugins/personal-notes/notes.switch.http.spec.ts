// 笔记插件什么时候看得到：有道云笔记默认开放、有一个总开关；印象笔记仍按名单，空名单对任何人都不存在。
// 这里用 PluginsModule 里真实的工厂函数（读配置、登记插件），走真的 HTTP 接口。
import { describe, it, expect, afterAll, beforeAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { DataSource } from 'typeorm';
import type { ConfigService } from '@nestjs/config';
import { createTestDataSource, destroyTestDataSource } from '../../testing/test-db';
import { createPluginsApp, PLUGINS_ENTITIES, resetPluginsDb } from '../testing/plugins-http-fixture';
import { RecordedAnalytics } from '../../analytics/testing/analytics-stub';
import { User } from '../../users/entities/user.entity';
import { TestAccountOwners } from '../../test-account/test-account-owners';
import { AiNewsProvider } from '../ai-news/ai-news.provider';
import { SdkMcpClient } from '../mcp/mcp-client';
import { PluginChatBridge } from '../plugin-chat.bridge';
import { PLUGIN_PROVIDERS, type PluginProvider } from '../plugin.types';
import { PluginsModule } from '../plugins.module';
import { PLUGIN_TOKEN_CRYPTO, TokenCrypto } from '../token-crypto';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource(PLUGINS_ENTITIES);
const crypto = new TokenCrypto({ '1': Buffer.alloc(32, 7).toString('base64') }, '1');

type Factory = { provide?: unknown; useFactory?: (...deps: unknown[]) => unknown };
const factory = (match: (provide: unknown) => boolean) =>
  (Reflect.getMetadata('providers', PluginsModule) as Factory[]).find(p => match(p.provide))!.useFactory!;

/** 按模块的接线造出登记处的插件；values 是配置文件里读到的东西 */
function moduleProviders(values: Record<string, unknown>): PluginProvider[] {
  const config = { get: (key: string) => values[key] } as unknown as ConfigService;
  const youdao = factory(p => String(p) === 'Symbol(YOUDAO_NOTES)')(crypto, config, ds);
  const yinxiang = factory(p => String(p) === 'Symbol(YINXIANG_NOTES)')(crypto, config, ds);
  return factory(p => p === PLUGIN_PROVIDERS)(new AiNewsProvider({} as never, {} as never), null, youdao, yinxiang) as PluginProvider[];
}

async function start(id: 'youdao-notes' | 'yinxiang-notes', values: Record<string, unknown>) {
  const [normal, testAccount] = await resetPluginsDb(ds!);
  await ds!.query('UPDATE users SET is_test = true WHERE id = $1', [testAccount]);
  // 以前装过、连过的账户也一样：留着这两行
  for (const user of [normal, testAccount]) {
    await ds!.query('INSERT INTO plugin_installations (user_id, plugin_id) VALUES ($1, $2)', [user, id]);
    await ds!.query(
      `INSERT INTO plugin_connections (user_id, plugin_id, status, access_token_enc, consented_at) VALUES ($1, $2, 'connected', $3, now())`,
      [user, id, crypto.encrypt('a-stale-note-key')],
    );
  }
  const analytics = new RecordedAnalytics();
  const owners = new TestAccountOwners({ get: () => [normal] } as unknown as ConfigService);
  const ctx = await createPluginsApp(ds!, moduleProviders(values), [
    { provide: PLUGIN_TOKEN_CRYPTO, useValue: crypto },
    { provide: TestAccountOwners, useValue: owners },
  ], { analytics: analytics.asService() });
  return { ctx, analytics, users: [normal, testAccount] };
}

/** 关掉时的样子：只剩「暂时不能用」，装、连、用全是 404，聊天和统计里没有它，存着的密钥还能断开 */
async function expectOff(
  { ctx, analytics, users }: Awaited<ReturnType<typeof start>>,
  plugin: { id: string; tool: string; name: string },
) {
  for (const id of users) {
    const auth = { Authorization: `Bearer ${ctx.tokenFor(id)}` };
    const list = await request(ctx.baseUrl).get('/api/plugins').set(auth).expect(200);
    expect(list.body.length).toBeGreaterThan(0);
    expect(list.body.find((p: { id: string }) => p.id === plugin.id)).toMatchObject({ unavailable: true, intro: '暂时不能用' });

    const base = `/api/plugins/${plugin.id}`;
    await request(ctx.baseUrl).get(base).set(auth).expect(200);
    await request(ctx.baseUrl).post(`${base}/installation`).set(auth).expect(404);
    await request(ctx.baseUrl).post(`${base}/connection/key`).set(auth).send({ key: 'some-note-key-000' }).expect(404);
    const page = await request(ctx.baseUrl).get(`${base}/page`).set(auth).expect(200);
    expect(page.body.blocks[0].text).toContain('现在不能用');
    await request(ctx.baseUrl).post(`${base}/actions`).set(auth).send({ action: 'add_note', text: '记一条' }).expect(404);

    const user = await ds!.getRepository(User).findOneByOrFail({ id });
    expect(user.isTest).toBe(id === users[1]);
    const bridge = ctx.moduleRef.get(PluginChatBridge);
    const installed = await bridge.installedFor(user);
    expect(bridge.buildTools(user, installed, []).map(t => t.name).join()).not.toContain(plugin.tool);
    expect(bridge.promptSection(installed)).not.toContain(plugin.name);

    await request(ctx.baseUrl).delete(`${base}/connection`).set(auth).expect(200);
    expect(await ds!.query('SELECT 1 FROM plugin_connections WHERE user_id = $1', [id])).toEqual([]);
  }
  expect(JSON.stringify(analytics.events)).not.toContain(plugin.tool);
}

/** 打开时的样子：第二个账户（和跟着它的测试账户）看得到、能装、能连，秘书有能力 */
async function expectOn({ ctx, users }: Awaited<ReturnType<typeof start>>) {
  const id = await ds!.query(`INSERT INTO users (nickname) VALUES (NULL) RETURNING id`).then(r => String(r[0].id));
  const auth = { Authorization: `Bearer ${ctx.tokenFor(id)}` };
  const listed = async () => (await request(ctx.baseUrl).get('/api/plugins').set(auth).expect(200))
    .body.find((p: { id: string }) => p.id === 'youdao-notes');
  expect(await listed()).toMatchObject({ installed: false, connection: 'none' });
  await request(ctx.baseUrl).post('/api/plugins/youdao-notes/installation').set(auth).expect(200);
  // 假的有道连不上：走到核对密钥这一步（502）就说明没有被挡在门外
  await request(ctx.baseUrl).post('/api/plugins/youdao-notes/connection/key').set(auth).send({ key: 'some-note-key-000' }).expect(502);
  for (const user of await ds!.getRepository(User).find()) {
    if (!users.includes(user.id) && user.id !== id) continue;
    const bridge = ctx.moduleRef.get(PluginChatBridge);
    const tools = bridge.buildTools(user, await bridge.installedFor(user), []);
    expect(tools.map(t => t.name)).toContain('plugin_youdao_notes__add_note');
  }
}

const YOUDAO = { id: 'youdao-notes', tool: 'youdao', name: '有道' };
const YINXIANG = { id: 'yinxiang-notes', tool: 'yinxiang', name: '印象' };

describe.skipIf(!ds)('笔记插件什么时候看得到', () => {
  // 跟有道的往来都经过 withSession，跟印象笔记的都经过 fetch（测试自己发请求走 supertest，不经过它）
  const session = vi.spyOn(SdkMcpClient.prototype, 'withSession');
  const outward = vi.fn<typeof fetch>();

  // 任何情况下都不许真的连出去
  beforeAll(() => {
    session.mockRejectedValue(new Error('测试里不许调有道'));
    outward.mockRejectedValue(new Error('测试里不许调印象笔记'));
    vi.stubGlobal('fetch', outward);
  });
  beforeEach(() => { session.mockClear(); outward.mockClear(); });
  afterAll(async () => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    await destroyTestDataSource(ds);
  });

  const using = async (id: 'youdao-notes' | 'yinxiang-notes', values: Record<string, unknown>, check: (app: Awaited<ReturnType<typeof start>>) => Promise<void>) => {
    const app = await start(id, values);
    try {
      await check(app);
    } finally {
      await app.ctx.app.close();
    }
  };

  it.each([
    ['什么都没写', {}],
    ['写了键没写值', { 'youdao_notes.enabled': null }],
    ['enabled: true', { 'youdao_notes.enabled': true }],
    ['旧名单只写了别人', { 'youdao_notes.allowed_user_ids': [999] }],
    ['旧名单是空的', { 'youdao_notes.allowed_user_ids': [] }],
  ])('有道云笔记，%s：别的账户看得到、能装、能连', async (_label, values) => {
    await using('youdao-notes', values, expectOn);
  });

  it.each([[false], ['false'], ['yes'], [0], [1]])('有道云笔记，enabled 写成 %j 算关：和没开一样，存着的密钥能断开', async (enabled) => {
    await using('youdao-notes', { 'youdao_notes.enabled': enabled }, async (app) => {
      await expectOff(app, YOUDAO);
      expect(session).not.toHaveBeenCalled();
    });
  });

  it.each([
    ['没配', {}],
    ['空列表', { 'yinxiang_notes.allowed_user_ids': [] }],
    ['写了键没写值', { 'yinxiang_notes.allowed_user_ids': null }],
    ['只开了有道的开关', { 'youdao_notes.enabled': true }],
  ])('印象笔记名单%s：谁都看不到，不调对方', async (_label, values) => {
    await using('yinxiang-notes', values, async (app) => {
      await expectOff(app, YINXIANG);
      expect(outward).not.toHaveBeenCalled();
    });
  });

  // 对照：同一套接线，名单里有人时是看得到的，上面的 404 不是因为接错了
  it('对照：印象笔记名单里的账户和测试账户看得到、有能力、调得到打桩的那一层', async () => {
    await using('yinxiang-notes', { 'yinxiang_notes.allowed_user_ids': [1] }, async ({ ctx, users }) => {
      for (const id of users) {
        const auth = { Authorization: `Bearer ${ctx.tokenFor(id)}` };
        await request(ctx.baseUrl).get('/api/plugins/yinxiang-notes').set(auth).expect(200);
        const user = await ds!.getRepository(User).findOneByOrFail({ id });
        const bridge = ctx.moduleRef.get(PluginChatBridge);
        const tools = bridge.buildTools(user, await bridge.installedFor(user), []);
        expect(tools.map(t => t.name)).toContain('plugin_yinxiang_notes__add_note');
        await request(ctx.baseUrl).get('/api/plugins/yinxiang-notes/page').set(auth).expect(200);
      }
      // 证明上面"一次都没调"不是因为桩打错了地方
      expect(outward).toHaveBeenCalled();

      // 名单外的第三个账户照旧看不到
      const [{ id: other }] = await ds!.query('INSERT INTO users (nickname) VALUES (NULL) RETURNING id');
      const auth = { Authorization: `Bearer ${ctx.tokenFor(String(other))}` };
      const list = await request(ctx.baseUrl).get('/api/plugins').set(auth).expect(200);
      expect(list.body.map((p: { id: string }) => p.id)).not.toContain('yinxiang-notes');
      await request(ctx.baseUrl).get('/api/plugins/yinxiang-notes').set(auth).expect(404);
      await request(ctx.baseUrl).post('/api/plugins/yinxiang-notes/installation').set(auth).expect(404);
    });
  });
});
