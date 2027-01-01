// 功能以"名单为空"的状态合入主线：没配名单时，有道云笔记对任何人都不存在。
// 这里用 PluginsModule 里真实的两个工厂函数（读名单、登记插件），走真的 HTTP 接口。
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
  return factory(p => p === PLUGIN_PROVIDERS)(new AiNewsProvider({} as never, {} as never), null, youdao) as PluginProvider[];
}

describe.skipIf(!ds)('有道云笔记：名单为空或没配', () => {
  // 所有跟有道的往来都经过 withSession
  const session = vi.spyOn(SdkMcpClient.prototype, 'withSession');

  // 任何情况下都不许真的连出去
  beforeAll(() => { session.mockRejectedValue(new Error('测试里不许调有道')); });
  beforeEach(() => { session.mockClear(); });
  afterAll(async () => {
    vi.restoreAllMocks();
    await destroyTestDataSource(ds);
  });

  async function start(values: Record<string, unknown>) {
    const [normal, testAccount] = await resetPluginsDb(ds!);
    await ds!.query('UPDATE users SET is_test = true WHERE id = $1', [testAccount]);
    // 以前装过、连过的账户也一样：留着这两行
    for (const id of [normal, testAccount]) {
      await ds!.query(`INSERT INTO plugin_installations (user_id, plugin_id) VALUES ($1, 'youdao-notes')`, [id]);
      await ds!.query(
        `INSERT INTO plugin_connections (user_id, plugin_id, status, access_token_enc, consented_at) VALUES ($1, 'youdao-notes', 'connected', $2, now())`,
        [id, crypto.encrypt('a-stale-youdao-key')],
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

  it.each([
    ['没配', {}],
    ['空列表', { 'youdao_notes.allowed_user_ids': [] }],
    ['写了键没写值', { 'youdao_notes.allowed_user_ids': null }],
  ])('%s：以前装过连过的只剩一行「暂时不能用」，装、连、用全是 404，不调有道，聊天里没有能力，统计里没有它', async (_label, values) => {
    const { ctx, analytics, users } = await start(values);
    try {
      for (const id of users) {
        const auth = { Authorization: `Bearer ${ctx.tokenFor(id)}` };
        const list = await request(ctx.baseUrl).get('/api/plugins').set(auth).expect(200);
        expect(list.body.length).toBeGreaterThan(0);
        expect(list.body.find((p: { id: string }) => p.id === 'youdao-notes')).toMatchObject({ unavailable: true, intro: '暂时不能用' });

        const base = '/api/plugins/youdao-notes';
        await request(ctx.baseUrl).get(base).set(auth).expect(200);
        await request(ctx.baseUrl).post(`${base}/installation`).set(auth).expect(404);
        await request(ctx.baseUrl).post(`${base}/connection/key`).set(auth).send({ key: 'some-youdao-key-000' }).expect(404);
        const page = await request(ctx.baseUrl).get(`${base}/page`).set(auth).expect(200);
        expect(page.body.blocks[0].text).toContain('现在不能用');
        await request(ctx.baseUrl).post(`${base}/actions`).set(auth).send({ action: 'add_note', text: '记一条' }).expect(404);

        const user = await ds!.getRepository(User).findOneByOrFail({ id });
        expect(user.isTest).toBe(id === users[1]);
        const bridge = ctx.moduleRef.get(PluginChatBridge);
        const installed = await bridge.installedFor(user);
        expect(bridge.buildTools(user, installed, []).map(t => t.name).join()).not.toContain('youdao');
        expect(bridge.promptSection(installed)).not.toContain('有道');
      }
      expect(session).not.toHaveBeenCalled();
      expect(JSON.stringify(analytics.events)).not.toContain('youdao');
    } finally {
      await ctx.app.close();
    }
  });

  // 对照：同一套接线，名单里有人时是看得到的，上面的 404 不是因为接错了
  it('对照：名单里的账户和测试账户看得到、有能力、调得到打桩的那一层', async () => {
    const { ctx, users } = await start({ 'youdao_notes.allowed_user_ids': [1] });
    try {
      for (const id of users) {
        const auth = { Authorization: `Bearer ${ctx.tokenFor(id)}` };
        await request(ctx.baseUrl).get('/api/plugins/youdao-notes').set(auth).expect(200);
        const user = await ds!.getRepository(User).findOneByOrFail({ id });
        const bridge = ctx.moduleRef.get(PluginChatBridge);
        const tools = bridge.buildTools(user, await bridge.installedFor(user), []);
        expect(tools.map(t => t.name)).toContain('plugin_youdao_notes__add_note');
        await request(ctx.baseUrl).get('/api/plugins/youdao-notes/page').set(auth).expect(200);
      }
      // 证明上面"一次都没调"不是因为桩打错了地方
      expect(session).toHaveBeenCalled();
    } finally {
      await ctx.app.close();
    }
  });
});
