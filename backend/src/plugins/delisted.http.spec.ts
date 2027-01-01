// 移出名单以后：看得到那一行、用不了、能断开、能卸载，存的密钥删得掉。四种插件走真的接口、真的库
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { FeishuNotesProvider } from './feishu-notes/feishu-notes.provider';
import { FeishuNotesTargets } from './feishu-notes/feishu-notes.targets';
import { PluginDirectory } from './plugin-directory';
import { MCP_CLIENT } from './remote/contracts';
import { FakeMcp } from './remote/fake-mcp';
import { tool } from './remote/remote-package.spec';
import { createPluginsApp, PLUGINS_ENTITIES, resetPluginsDb } from './testing/plugins-http-fixture';
import { PLUGIN_TOKEN_CRYPTO, TokenCrypto } from './token-crypto';
import { youdaoNotesProvider } from './youdao-notes/youdao.plugin';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource(PLUGINS_ENTITIES);
afterAll(async () => { await destroyTestDataSource(ds); });

const crypto = new TokenCrypto({ '1': Buffer.alloc(32, 7).toString('base64') }, '1');
const DRAFT = { name: '我的笔记', glyph: '记', color: '#2563EB', url: 'https://notes.example.com/mcp', auth: { type: 'bearer' }, tools: ['search_notes'] };

describe.skipIf(!ds)('移出名单以后', () => {
  let ctx: Awaited<ReturnType<typeof createPluginsApp>>;
  let userA: string;
  let boss: string;
  // 三张名单都是同一个数组，清空就是移出
  let listed: { youdao: string[]; feishu: string[]; remote: string[] };
  const marketUsers: string[] = [];

  const http = () => request(ctx.baseUrl);
  const auth = (userId = userA) => ({ Authorization: `Bearer ${ctx.tokenFor(userId)}` });
  const count = async (table: string, user = userA) =>
    (await ds!.query(`SELECT count(*)::int AS n FROM ${table} WHERE user_id = $1`, [user]))[0].n as number;
  const row = async (id: string, language = 'zh') =>
    ((await http().get('/api/plugins').set(auth()).set('Accept-Language', language)).body as any[]).find((p) => p.id === id);
  const install = (id: string) => http().post(`/api/plugins/${id}/installation`).set(auth());
  const key = (id: string) => http().post(`/api/plugins/${id}/connection/key`).set(auth()).send({ key: 'sk-user-key' });
  const delist = () => { for (const list of Object.values(listed)) list.splice(0); };

  beforeEach(async () => {
    await ds!.query(readFileSync(join(__dirname, '../../migrations/2027-01-03-remote-plugins.sql'), 'utf8'));
    await ds!.query('TRUNCATE remote_plugins, remote_plugin_disabled');
    [userA] = await resetPluginsDb(ds!);
    boss = String((await ds!.query('INSERT INTO users (nickname) VALUES (NULL) RETURNING id'))[0].id);
    listed = { youdao: [userA], feishu: [userA], remote: [userA] };
    marketUsers.splice(0, marketUsers.length, userA);
    const mcp = new FakeMcp();
    mcp.tools = [tool()];
    const youdao = youdaoNotesProvider({ verify: async () => {} } as never, listed.youdao, { get: async () => null, set: async () => {}, clear: async () => {} });
    const feishu = new FeishuNotesProvider({} as never, new FeishuNotesTargets(ds!), { allowedUserIds: listed.feishu } as never);
    ctx = await createPluginsApp(ds!, [youdao, feishu], [
      { provide: MCP_CLIENT, useValue: mcp },
      { provide: PLUGIN_TOKEN_CRYPTO, useValue: crypto },
    ], { remoteUserIds: listed.remote, marketUsers, reviewers: [boss] });
  });
  afterEach(async () => { await ctx.app.close(); });

  const ownRemote = async () =>
    (await http().post('/api/plugins/remote').set(auth()).send({ draft: DRAFT, key: 'sk-user-key' })).body.id as string;

  /** 别人（审核账户）建好上架，userA 装上并填自己的密钥 */
  async function marketRemote(): Promise<string> {
    listed.remote.push(boss);
    const source = (await http().post('/api/plugins/remote').set(auth(boss)).send({ draft: DRAFT, key: 'sk-author-key' })).body.id;
    expect((await http().put(`/api/plugins/market/mine/${source}/submission`).set(auth(boss)).send({ authorName: '老王' })).status).toBe(204);
    const [{ id }] = await ds!.query('SELECT id FROM market_plugins WHERE source_id = $1', [source]);
    const act = (action: string, payload: object) => http().post('/api/plugins/market-review/actions').set(auth(boss)).send({ action, payload });
    const open = await act('open', { id });
    const approve = (open.body.page.blocks as any[]).flatMap((b) => b.buttons ?? []).find((b) => b.action.id === 'approve');
    expect((await act('approve', approve.action.payload)).status).toBe(200);
    expect((await install(id)).status).toBe(200);
    expect((await key(id)).status).toBe(200);
    return id;
  }

  const KINDS: Array<[string, () => Promise<string>]> = [
    ['市场装的外部服务', marketRemote],
    ['自己接入的外部服务', ownRemote],
    ['飞书笔记', async () => {
      expect((await install('feishu-notes')).status).toBe(200);
      await ds!.query(`INSERT INTO plugin_connections (user_id, plugin_id, status, access_token_enc, consented_at) VALUES ($1, 'feishu-notes', 'connected', $2, now())`, [userA, crypto.encrypt('t')]);
      await ds!.query(`INSERT INTO plugin_feishu_notes_targets (user_id, app_token, table_id, table_url) VALUES ($1, 'a', 't', 'https://x.example.com')`, [userA]);
      return 'feishu-notes';
    }],
    ['有道笔记', async () => {
      expect((await install('youdao-notes')).status).toBe(200);
      expect((await key('youdao-notes')).status).toBe(200);
      return 'youdao-notes';
    }],
  ];

  describe.each(KINDS)('%s', (_name, setup) => {
    it('看得到那一行、用不了；能断开、能卸载，密钥删掉了', async () => {
      const id = await setup();
      delist();

      expect(await row(id)).toMatchObject({ unavailable: true, installed: true, connection: 'connected', intro: '暂时不能用', reminder: null, hasDailyCard: false });
      expect((await row(id, 'en')).intro).toBe('Unavailable for now');
      const detail = await http().get(`/api/plugins/${id}`).set(auth());
      expect(detail.body).toMatchObject({ unavailable: true, keyGuide: null, willDo: [], planStart: null });

      for (const res of [
        await install(id), await key(id),
        await http().post(`/api/plugins/${id}/connection/start`).set(auth()),
        await http().post(`/api/plugins/${id}/actions`).set(auth()).send({ action: 'check' }),
      ]) expect(res.status).toBe(404);
      // 聊天里以前留下的卡片点进去：说明暂时不能用，给一个去详情页的按钮
      const page = await http().get(`/api/plugins/${id}/page`).set(auth());
      expect(page.status).toBe(200);
      expect(page.body.blocks).toEqual([
        { type: 'notice', tone: 'warning', text: expect.stringContaining('现在不能用'), copyable: false },
        { type: 'buttons', buttons: [{ label: '去插件详情', style: 'primary', action: { id: 'app:open_detail' } }] },
      ]);
      const chat = await ctx.moduleRef.get(PluginDirectory).available({ userId: userA, language: 'zh' });
      expect(chat.map((p) => p.manifest.id)).not.toContain(id);

      expect((await http().delete(`/api/plugins/${id}/connection`).set(auth())).status).toBe(200);
      expect(await count('plugin_connections')).toBe(0);
      expect((await http().delete(`/api/plugins/${id}/installation`).set(auth())).status).toBe(200);
      expect([await count('plugin_installations'), await count('plugin_feishu_notes_targets')]).toEqual([0, 0]);
    });

    it('不断开直接卸载，密钥和插件自己的数据也删掉', async () => {
      const id = await setup();
      await ds!.query(`INSERT INTO remote_plugin_disabled (user_id, plugin_id, tool) VALUES ($1, $2, 'x')`, [userA, id]);
      delist();
      expect((await http().delete(`/api/plugins/${id}/installation`).set(auth())).status).toBe(200);
      expect([await count('plugin_connections'), await count('plugin_installations'), await count('plugin_feishu_notes_targets')]).toEqual([0, 0, 0]);
      if (/^[rm]-/.test(id)) expect(await count('remote_plugin_disabled')).toBe(0);
    });
  });

  it('自己接入的：卸载以后还列着（内容还在），删除以后没有了；插件包读不出来也删得掉', async () => {
    const id = await ownRemote();
    delist();
    await http().delete(`/api/plugins/${id}/installation`).set(auth());
    expect(await row(id)).toMatchObject({ unavailable: true, installed: false, mine: true });
    await ds!.query(`UPDATE remote_plugins SET package = '{"name":"旧的"}' WHERE id = $1`, [id]);
    expect(await row(id)).toMatchObject({ unavailable: true, name: '旧的' });
    expect((await http().delete(`/api/plugins/mine/${id}`).set(auth())).status).toBe(204);
    expect(await row(id)).toBeUndefined();
  });

  it('还在名单里，但插件包读不出来了：照样列一行，能断开、卸载、删除，密钥删得掉', async () => {
    const id = await ownRemote();
    await ds!.query(`UPDATE remote_plugins SET package = jsonb_set(package, '{url}', '"https://10.0.0.1/mcp"') WHERE id = $1`, [id]);
    expect(await row(id)).toMatchObject({ unavailable: true, name: '我的笔记', installed: true, connection: 'connected', intro: '暂时不能用', mine: true });
    expect((await http().get(`/api/plugins/${id}`).set(auth())).status).toBe(200);
    expect((await http().get(`/api/plugins/${id}/page`).set(auth())).body.blocks[0].text).toContain('现在不能用');
    expect((await http().delete(`/api/plugins/${id}/connection`).set(auth())).status).toBe(200);
    expect(await count('plugin_connections')).toBe(0);
    expect((await http().delete(`/api/plugins/${id}/installation`).set(auth())).status).toBe(200);
    expect(await count('plugin_installations')).toBe(0);
    expect((await http().delete(`/api/plugins/mine/${id}`).set(auth())).status).toBe(204);
    expect(await row(id)).toBeUndefined();
  });

  it('名单从来就是空的：什么都看不到，也删不着别人的', async () => {
    delist();
    const all = (await http().get('/api/plugins').set(auth())).body as any[];
    expect(all).toEqual([]);
    for (const id of ['feishu-notes', 'youdao-notes', 'r-abcd1234', 'm-abcd1234']) {
      expect((await http().get(`/api/plugins/${id}`).set(auth())).status).toBe(404);
      expect((await http().delete(`/api/plugins/${id}/installation`).set(auth())).status).toBe(404);
      expect((await http().delete(`/api/plugins/${id}/connection`).set(auth())).status).toBe(404);
      expect((await http().get(`/api/plugins/${id}/page`).set(auth())).status).toBe(404);
    }
  });
});
