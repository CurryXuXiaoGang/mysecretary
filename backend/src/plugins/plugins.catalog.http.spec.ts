import { describe, it, expect, afterAll, beforeAll, beforeEach } from 'vitest';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';
import { FakePluginProvider } from './testing/fake-plugin';
import { createPluginsApp, PLUGINS_ENTITIES, resetPluginsDb } from './testing/plugins-http-fixture';

vi.setConfig({ testTimeout: 30_000 });

const FAKE_PROVIDER = new FakePluginProvider({ id: 'test-plugin', name: '测试插件', intro: '简介' });

const ds: DataSource | null = await createTestDataSource(PLUGINS_ENTITIES);

describe.skipIf(!ds)('GET/POST/DELETE /api/plugins（插件目录与安装接口）', () => {
  let ctx: Awaited<ReturnType<typeof createPluginsApp>>;
  let userA: string;
  let userB: string;

  beforeAll(async () => {
    ctx = await createPluginsApp(ds!, [FAKE_PROVIDER]);
  });
  afterAll(async () => {
    await ctx?.app.close();
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    [userA, userB] = await resetPluginsDb(ds!);
  });

  const auth = (id: string) => ({ Authorization: `Bearer ${ctx.tokenFor(id)}` });

  // ── GET /api/plugins ──────────────────────────────────────────────

  it('列表：未安装用户拿到 installed=false', async () => {
    const res = await request(ctx.baseUrl).get('/api/plugins').set(auth(userA));
    expect(res.status).toBe(200);
    expect(res.body).toBeInstanceOf(Array);
    const item = res.body.find((p: { id: string }) => p.id === 'test-plugin');
    expect(item).toMatchObject({ id: 'test-plugin', name: '测试插件', installed: false });
  });

  it('列表：安装后该插件 installed=true', async () => {
    await request(ctx.baseUrl).post('/api/plugins/test-plugin/installation').set(auth(userA));
    const res = await request(ctx.baseUrl).get('/api/plugins').set(auth(userA));
    const item = res.body.find((p: { id: string }) => p.id === 'test-plugin');
    expect(item.installed).toBe(true);
  });

  it('列表：未登录返回 401', async () => {
    const res = await request(ctx.baseUrl).get('/api/plugins');
    expect(res.status).toBe(401);
  });

  // ── GET /api/plugins/:id ─────────────────────────────────────────

  it('详情：返回完整登记表，包含 description / dataLocation / willDo / cannotDo', async () => {
    const res = await request(ctx.baseUrl).get('/api/plugins/test-plugin').set(auth(userA));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: 'test-plugin', name: '测试插件', installed: false,
      description: expect.any(String), dataLocation: expect.any(String),
      willDo: expect.any(Array), cannotDo: expect.any(Array),
    });
  });

  it('详情：不存在的插件返回 404，message 为「插件不存在」', async () => {
    const res = await request(ctx.baseUrl).get('/api/plugins/no-such-plugin').set(auth(userA));
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('插件不存在');
  });

  it('详情：未登录返回 401', async () => {
    const res = await request(ctx.baseUrl).get('/api/plugins/test-plugin');
    expect(res.status).toBe(401);
  });

  // ── POST /api/plugins/:id/installation ───────────────────────────

  it('安装：成功返回 { installed: true }，库里有安装记录', async () => {
    const res = await request(ctx.baseUrl).post('/api/plugins/test-plugin/installation').set(auth(userA));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ installed: true });

    const rows = await ds!.query('SELECT * FROM plugin_installations WHERE user_id = $1', [userA]);
    expect(rows).toHaveLength(1);
    expect(rows[0].plugin_id).toBe('test-plugin');
  });

  it('重复安装：成功且安装记录只有一条', async () => {
    await request(ctx.baseUrl).post('/api/plugins/test-plugin/installation').set(auth(userA));
    const res = await request(ctx.baseUrl).post('/api/plugins/test-plugin/installation').set(auth(userA));
    expect(res.status).toBe(200);

    const rows = await ds!.query('SELECT * FROM plugin_installations WHERE user_id = $1', [userA]);
    expect(rows).toHaveLength(1);
  });

  it('安装不存在的插件：404，message 为「插件不存在」', async () => {
    const res = await request(ctx.baseUrl).post('/api/plugins/no-such/installation').set(auth(userA));
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('插件不存在');
  });

  it('安装：未登录返回 401', async () => {
    const res = await request(ctx.baseUrl).post('/api/plugins/test-plugin/installation');
    expect(res.status).toBe(401);
  });

  // ── DELETE /api/plugins/:id/installation ─────────────────────────

  it('卸载：成功返回 { installed: false }，安装记录消失', async () => {
    await request(ctx.baseUrl).post('/api/plugins/test-plugin/installation').set(auth(userA));
    const res = await request(ctx.baseUrl).delete('/api/plugins/test-plugin/installation').set(auth(userA));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ installed: false });

    const rows = await ds!.query('SELECT * FROM plugin_installations WHERE user_id = $1', [userA]);
    expect(rows).toHaveLength(0);
  });

  it('卸载未安装的插件：成功（幂等）', async () => {
    const res = await request(ctx.baseUrl).delete('/api/plugins/test-plugin/installation').set(auth(userA));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ installed: false });
  });

  it('A 卸载不影响 B 的安装记录', async () => {
    await request(ctx.baseUrl).post('/api/plugins/test-plugin/installation').set(auth(userA));
    await request(ctx.baseUrl).post('/api/plugins/test-plugin/installation').set(auth(userB));

    await request(ctx.baseUrl).delete('/api/plugins/test-plugin/installation').set(auth(userA));

    const rowsA = await ds!.query('SELECT 1 FROM plugin_installations WHERE user_id = $1', [userA]);
    const rowsB = await ds!.query('SELECT 1 FROM plugin_installations WHERE user_id = $1', [userB]);
    expect(rowsA).toHaveLength(0);
    expect(rowsB).toHaveLength(1);
  });

  it('卸载后 onUninstall 钩子被调用（插件数据被删除）', async () => {
    let hookCalled = false;
    // 用带回调的 FakePluginProvider 重建 app
    const provider = new FakePluginProvider({ id: 'hook-test', onUninstallFn: async () => { hookCalled = true; } });
    const hookCtx = await createPluginsApp(ds!, [provider]);
    try {
      const [aId] = await resetPluginsDb(ds!);
      await request(hookCtx.baseUrl).post('/api/plugins/hook-test/installation').set({ Authorization: `Bearer ${hookCtx.tokenFor(aId)}` });
      await request(hookCtx.baseUrl).delete('/api/plugins/hook-test/installation').set({ Authorization: `Bearer ${hookCtx.tokenFor(aId)}` });
      expect(hookCalled).toBe(true);
    } finally {
      await hookCtx.app.close();
    }
  });

  it('卸载不存在的插件：404，message 为「插件不存在」', async () => {
    const res = await request(ctx.baseUrl).delete('/api/plugins/no-such/installation').set(auth(userA));
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('插件不存在');
  });
});
