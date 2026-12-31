import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { collectLogs } from '../../testing/logs';
import { createTestDataSource, destroyTestDataSource } from '../../testing/test-db';
import { createPluginsApp, PLUGINS_ENTITIES, resetPluginsDb } from '../testing/plugins-http-fixture';
import { PLUGIN_TOKEN_CRYPTO, TokenCrypto } from '../token-crypto';
import { MCP_CLIENT, McpAuthError, McpUnavailableError } from './contracts';
import { fakeModel } from './delegate.spec';
import { FakeMcp } from './fake-mcp';
import { tool } from './remote-package.spec';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource(PLUGINS_ENTITIES);
afterAll(async () => { await destroyTestDataSource(ds); });

const crypto = new TokenCrypto({ '1': Buffer.alloc(32, 7).toString('base64') }, '1');
const DRAFT = { name: '我的笔记', glyph: '记', color: '#2563EB', url: 'https://notes.example.com/mcp', auth: { type: 'bearer' }, tools: ['search_notes'] };

describe.skipIf(!ds)('/api/plugins/remote', () => {
  let ctx: Awaited<ReturnType<typeof createPluginsApp>>;
  let mcp: FakeMcp;
  let userA: string;
  let userB: string;
  const http = () => request(ctx.baseUrl);
  const auth = (userId: string) => ({ Authorization: `Bearer ${ctx.tokenFor(userId)}` });

  beforeEach(async () => {
    await ds!.query(readFileSync(join(__dirname, '../../../migrations/2027-01-03-remote-plugins.sql'), 'utf8'));
    await ds!.query('TRUNCATE remote_plugins, remote_plugin_disabled');
    [userA, userB] = await resetPluginsDb(ds!);
    mcp = new FakeMcp();
    mcp.tools = [tool(), tool({ name: 'create_note', readOnly: false })];
    ctx = await createPluginsApp(ds!, [], [
      { provide: MCP_CLIENT, useValue: mcp },
      { provide: PLUGIN_TOKEN_CRYPTO, useValue: crypto },
    ], { remoteUserIds: [userA], model: fakeModel('找到了').model as never });
  });
  afterEach(async () => { await ctx.app.close(); });

  const create = (over: object = {}, userId = userA) => http().post('/api/plugins/remote').set(auth(userId)).send({ draft: { ...DRAFT, ...over }, key: 'sk-secret' });

  it('名单为空（默认）：谁都看不到入口，接口调不到，已有的插件也不出现', async () => {
    const id = (await create()).body.id as string;
    await ctx.app.close();
    ctx = await createPluginsApp(ds!, [], [
      { provide: MCP_CLIENT, useValue: mcp },
      { provide: PLUGIN_TOKEN_CRYPTO, useValue: crypto },
    ]);
    const spy = vi.spyOn(mcp, 'listTools');
    for (const user of [userA, userB]) {
      expect((await http().get('/api/plugins/builder').set(auth(user))).body.canRemote).toBe(false);
      expect((await http().post('/api/plugins/remote/tools').set(auth(user)).send({ url: DRAFT.url, auth: DRAFT.auth, key: 'k' })).status).toBe(403);
      expect((await http().post('/api/plugins/remote/try').set(auth(user)).send({ draft: DRAFT, key: 'k', message: 'x' })).status).toBe(403);
      expect((await create({}, user)).status).toBe(403);
    }
    expect((await http().get('/api/plugins').set(auth(userA))).body.map((p: { id: string }) => p.id)).not.toContain(id);
    expect((await http().get(`/api/plugins/${id}/page`).set(auth(userA))).status).toBe(404);
    expect(spy).not.toHaveBeenCalled();
    // 删除不看名单
    expect((await http().delete(`/api/plugins/remote/${id}`).set(auth(userA))).status).toBe(204);
  });

  it('网址参数密钥：加密存，插件包、接口和日志里都没有', async () => {
    const logs = collectLogs();
    const res = await create({ auth: { type: 'query', param: 'ak' } });
    expect(res.status).toBe(201);
    const [row] = await ds!.query('SELECT package FROM remote_plugins');
    const page = await http().get(`/api/plugins/${res.body.id}/page`).set(auth(userA));
    expect(JSON.stringify([row, page.body, logs])).not.toContain('sk-secret');
    expect(row.package.url).toBe(DRAFT.url);
  });

  it.each([
    ['https://mcp.amap.com/mcp?key=abc', '密钥框'],
    ['https://a.example.com/s/550e8400-e29b-41d4-a716-446655440000/mcp', '像密钥'],
  ])('%s：说清楚为什么不行', async (url, hint) => {
    const res = await create({ url });
    expect(res.status).toBe(400);
    expect(res.body.message).toContain(hint);
  });

  it('用详情页的「填密钥」接口换密钥', async () => {
    const id = (await create()).body.id as string;
    const detail = await http().get(`/api/plugins/${id}`).set(auth(userA));
    expect(detail.body.keyGuide).toMatchObject({ url: 'https://notes.example.com' });
    const saved = await http().post(`/api/plugins/${id}/connection/key`).set(auth(userA)).send({ key: 'sk-new-key' });
    expect([saved.status, saved.body]).toEqual([200, { connected: true }]);
    const [conn] = await ds!.query('SELECT access_token_enc FROM plugin_connections WHERE plugin_id = $1', [id]);
    expect(crypto.decrypt(conn.access_token_enc)).toBe('sk-new-key');
    mcp.fail = new McpAuthError();
    expect((await http().post(`/api/plugins/${id}/connection/key`).set(auth(userA)).send({ key: 'bad-key-12' })).status).toBe(400);
  });

  it('不在名单：403，并且不访问那个地址', async () => {
    const spy = vi.spyOn(mcp, 'listTools');
    const res = await http().post('/api/plugins/remote/tools').set(auth(userB)).send({ url: DRAFT.url, auth: DRAFT.auth, key: 'k' });
    expect(res.status).toBe(403);
    expect((await create({}, userB)).status).toBe(403);
    expect(spy).not.toHaveBeenCalled();
  });

  it('列出对方的功能', async () => {
    const res = await http().post('/api/plugins/remote/tools').set(auth(userA)).send({ url: DRAFT.url, auth: DRAFT.auth, key: 'k' });
    expect(res.status).toBe(200);
    expect(res.body.tools.map((t: { name: string; readOnly: boolean }) => [t.name, t.readOnly])).toEqual([['search_notes', true], ['create_note', false]]);
  });

  it.each([
    ['密钥不对', new McpAuthError(), 400, 'REMOTE_KEY'],
    ['连不上', new McpUnavailableError('http'), 502, 'REMOTE_UNREACHABLE'],
  ])('%s和另一种分得清', async (_why, failure, status, code) => {
    mcp.fail = failure;
    const res = await http().post('/api/plugins/remote/tools').set(auth(userA)).send({ url: DRAFT.url, auth: DRAFT.auth, key: 'k' });
    expect([res.status, res.body.code]).toEqual([status, code]);
  });

  it.each(['http://example.com/mcp', 'https://169.254.169.254/latest', 'https://10.0.0.1/mcp'])('不接受 %s', async (url) => {
    const spy = vi.spyOn(mcp, 'listTools');
    const res = await http().post('/api/plugins/remote/tools').set(auth(userA)).send({ url, auth: { type: 'none' } });
    expect(res.status).toBe(400);
    expect(spy).not.toHaveBeenCalled();
  });

  it('保存：出现在列表里且已装，密钥加密保存、不进插件内容、接口和日志', async () => {
    const logs = collectLogs();
    const res = await create();
    expect(res.status).toBe(201);
    const id = res.body.id as string;
    expect(id).toMatch(/^r-[a-z0-9]{8}$/);
    const list = await http().get('/api/plugins').set(auth(userA));
    expect(list.body.find((p: { id: string }) => p.id === id)).toMatchObject({ name: '我的笔记', installed: true, mine: true, needsAccount: true, connection: 'connected' });
    const [row] = await ds!.query('SELECT package FROM remote_plugins WHERE id = $1', [id]);
    const [conn] = await ds!.query('SELECT access_token_enc FROM plugin_connections WHERE plugin_id = $1', [id]);
    expect(row.package.tools.map((t: { name: string }) => t.name)).toEqual(['search_notes']);
    expect(crypto.decrypt(conn.access_token_enc)).toBe('sk-secret');
    const page = await http().get(`/api/plugins/${id}/page`).set(auth(userA));
    expect(page.status).toBe(200);
    expect(JSON.stringify([row, list.body, page.body, logs])).not.toContain('sk-secret');
    expect((await http().get(`/api/plugins/${id}`).set(auth(userB))).status).toBe(404);
  });

  it('卸载：停用记录和密钥一起删，插件内容还在', async () => {
    const id = (await create()).body.id as string;
    await ds!.query('INSERT INTO remote_plugin_disabled (user_id, plugin_id, tool) VALUES ($1, $2, $3), ($4, $2, $3)', [userA, id, 'search_notes', userB]);
    expect((await http().delete(`/api/plugins/${id}/installation`).set(auth(userA))).status).toBe(200);
    expect(await ds!.query('SELECT user_id::text FROM remote_plugin_disabled')).toEqual([{ user_id: userB }]);
    expect(await ds!.query('SELECT 1 FROM plugin_connections')).toEqual([]);
    expect(await ds!.query('SELECT 1 FROM remote_plugins')).toHaveLength(1);
  });

  it('选了对方没有的功能：拒绝', async () => {
    expect((await create({ tools: ['nope'] })).status).toBe(400);
  });

  it('试一次：给卡片，什么都不保存', async () => {
    const res = await http().post('/api/plugins/remote/try').set(auth(userA)).send({ draft: DRAFT, key: 'sk-secret', message: '找周会纪要' });
    expect(res.status).toBe(200);
    expect(res.body.card.blocks.length).toBeGreaterThan(0);
    expect(await ds!.query('SELECT 1 FROM remote_plugins')).toEqual([]);
  });

  it.each(['/api/plugins/remote/', '/api/plugins/mine/'])('删除（%s）：内容、停用记录、安装记录和密钥一起删', async (path) => {
    const id = (await create()).body.id as string;
    await ds!.query('INSERT INTO remote_plugin_disabled (user_id, plugin_id, tool) VALUES ($1, $2, $3)', [userA, id, 'search_notes']);
    expect((await http().delete(path + id).set(auth(userB))).status).toBe(404);
    expect((await http().delete(path + id).set(auth(userA))).status).toBe(204);
    for (const table of ['remote_plugins', 'remote_plugin_disabled', 'plugin_installations', 'plugin_connections']) {
      expect(await ds!.query(`SELECT 1 FROM ${table}`), table).toEqual([]);
    }
  });

  it('builder 告诉客户端能不能接外部服务', async () => {
    expect((await http().get('/api/plugins/builder').set(auth(userA))).body.canRemote).toBe(true);
    expect((await http().get('/api/plugins/builder').set(auth(userB))).body.canRemote).toBe(false);
  });
});
