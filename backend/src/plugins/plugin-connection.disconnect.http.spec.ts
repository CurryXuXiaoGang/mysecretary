import { describe, it, expect, afterAll, beforeAll, beforeEach } from 'vitest';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';
import { FakePluginProvider } from './testing/fake-plugin';
import { createPluginsApp, PLUGINS_ENTITIES, resetPluginsDb } from './testing/plugins-http-fixture';

vi.setConfig({ testTimeout: 30_000 });

// 普通插件（needsAccount: false）足够测试断开和卸载清理
const FAKE = new FakePluginProvider({ id: 'fp' });
const FAKE_B = new FakePluginProvider({ id: 'fp-b' });

const ds: DataSource | null = await createTestDataSource(PLUGINS_ENTITIES);

describe.skipIf(!ds)('DELETE /api/plugins/:id/connection（断开连接）', () => {
  let ctx: Awaited<ReturnType<typeof createPluginsApp>>;
  let userA: string;
  let userB: string;

  beforeAll(async () => {
    ctx = await createPluginsApp(ds!, [FAKE, FAKE_B]);
  });
  afterAll(async () => {
    await ctx?.app.close();
  });
  beforeEach(async () => {
    [userA, userB] = await resetPluginsDb(ds!);
  });

  const auth = (id: string) => ({ Authorization: `Bearer ${ctx.tokenFor(id)}` });

  it('断开后返回 { connected: false }，plugin_connections 行消失，安装记录仍在', async () => {
    // 先安装
    await request(ctx.baseUrl).post('/api/plugins/fp/installation').set(auth(userA)).expect(200);
    // 直接插一条已连接的记录
    await ds!.query(
      `INSERT INTO plugin_connections (user_id, plugin_id, status, consented_at)
       VALUES ($1, 'fp', 'connected', now())`,
      [userA],
    );

    const res = await request(ctx.baseUrl).delete('/api/plugins/fp/connection').set(auth(userA));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ connected: false });

    const conns = await ds!.query('SELECT 1 FROM plugin_connections WHERE user_id = $1', [userA]);
    expect(conns).toHaveLength(0);

    const installs = await ds!.query('SELECT 1 FROM plugin_installations WHERE user_id = $1', [userA]);
    expect(installs).toHaveLength(1);
  });

  it('重复断开（幂等）：第二次也返回 200 { connected: false }', async () => {
    await request(ctx.baseUrl).post('/api/plugins/fp/installation').set(auth(userA)).expect(200);

    // 先断开一次（无连接记录也 OK）
    const res1 = await request(ctx.baseUrl).delete('/api/plugins/fp/connection').set(auth(userA));
    expect(res1.status).toBe(200);
    expect(res1.body).toEqual({ connected: false });

    const res2 = await request(ctx.baseUrl).delete('/api/plugins/fp/connection').set(auth(userA));
    expect(res2.status).toBe(200);
    expect(res2.body).toEqual({ connected: false });
  });

  it('断开不删除 plugin_feishu_notes_targets', async () => {
    await request(ctx.baseUrl).post('/api/plugins/fp/installation').set(auth(userA)).expect(200);
    await ds!.query(
      `INSERT INTO plugin_connections (user_id, plugin_id, status, consented_at)
       VALUES ($1, 'fp', 'connected', now())`,
      [userA],
    );
    await ds!.query(
      `INSERT INTO plugin_feishu_notes_targets (user_id, app_token, table_id, table_url)
       VALUES ($1, 'tok', 'tid', 'https://example.com')`,
      [userA],
    );

    await request(ctx.baseUrl).delete('/api/plugins/fp/connection').set(auth(userA)).expect(200);

    const targets = await ds!.query('SELECT 1 FROM plugin_feishu_notes_targets WHERE user_id = $1', [userA]);
    expect(targets).toHaveLength(1);
  });

  it('A 断开不影响 B 的 plugin_connections 行', async () => {
    for (const id of [userA, userB]) {
      await request(ctx.baseUrl).post('/api/plugins/fp/installation').set(auth(id)).expect(200);
      await ds!.query(
        `INSERT INTO plugin_connections (user_id, plugin_id, status, consented_at)
         VALUES ($1, 'fp', 'connected', now())`,
        [id],
      );
    }

    await request(ctx.baseUrl).delete('/api/plugins/fp/connection').set(auth(userA)).expect(200);

    const connsB = await ds!.query('SELECT 1 FROM plugin_connections WHERE user_id = $1', [userB]);
    expect(connsB).toHaveLength(1);
  });

  it('未登录返回 401', async () => {
    const res = await request(ctx.baseUrl).delete('/api/plugins/fp/connection');
    expect(res.status).toBe(401);
  });

  it('不存在的插件返回 404', async () => {
    const res = await request(ctx.baseUrl).delete('/api/plugins/no-such/connection').set(auth(userA));
    expect(res.status).toBe(404);
  });
});

describe.skipIf(!ds)('DELETE /api/plugins/:id/installation 卸载清理连接与 state', () => {
  let ctx: Awaited<ReturnType<typeof createPluginsApp>>;
  let userA: string;
  let userB: string;

  beforeAll(async () => {
    ctx = await createPluginsApp(ds!, [FAKE, FAKE_B]);
  });
  afterAll(async () => {
    await ctx?.app.close();
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    [userA, userB] = await resetPluginsDb(ds!);
  });

  const auth = (id: string) => ({ Authorization: `Bearer ${ctx.tokenFor(id)}` });

  it('卸载：同一事务里删 plugin_connections 和 plugin_oauth_states，安装记录也消失', async () => {
    await request(ctx.baseUrl).post('/api/plugins/fp/installation').set(auth(userA)).expect(200);
    await ds!.query(
      `INSERT INTO plugin_connections (user_id, plugin_id, status, consented_at)
       VALUES ($1, 'fp', 'connected', now())`,
      [userA],
    );
    await ds!.query(
      `INSERT INTO plugin_oauth_states (state, user_id, plugin_id, code_verifier, consented_at, expires_at)
       VALUES ('st1', $1, 'fp', 'cv1', now(), now() + interval '10 minutes')`,
      [userA],
    );

    const res = await request(ctx.baseUrl).delete('/api/plugins/fp/installation').set(auth(userA));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ installed: false });

    const conns    = await ds!.query('SELECT 1 FROM plugin_connections   WHERE user_id = $1', [userA]);
    const states   = await ds!.query('SELECT 1 FROM plugin_oauth_states  WHERE user_id = $1', [userA]);
    const installs = await ds!.query('SELECT 1 FROM plugin_installations WHERE user_id = $1', [userA]);
    expect(conns).toHaveLength(0);
    expect(states).toHaveLength(0);
    expect(installs).toHaveLength(0);
  });

  it('卸载未安装的插件（幂等）：连接/state 也一并清理，返回 { installed: false }', async () => {
    // 插件没有安装，但有残留的连接和 state（防御性清理）
    await ds!.query(
      `INSERT INTO plugin_connections (user_id, plugin_id, status, consented_at)
       VALUES ($1, 'fp', 'connected', now())`,
      [userA],
    );
    await ds!.query(
      `INSERT INTO plugin_oauth_states (state, user_id, plugin_id, code_verifier, consented_at, expires_at)
       VALUES ('st2', $1, 'fp', 'cv2', now(), now() + interval '10 minutes')`,
      [userA],
    );

    const res = await request(ctx.baseUrl).delete('/api/plugins/fp/installation').set(auth(userA));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ installed: false });

    const conns  = await ds!.query('SELECT 1 FROM plugin_connections  WHERE user_id = $1', [userA]);
    const states = await ds!.query('SELECT 1 FROM plugin_oauth_states WHERE user_id = $1', [userA]);
    expect(conns).toHaveLength(0);
    expect(states).toHaveLength(0);
  });

  it('A 卸载不影响 B 的连接和 state', async () => {
    for (const id of [userA, userB]) {
      await request(ctx.baseUrl).post('/api/plugins/fp/installation').set(auth(id)).expect(200);
      await ds!.query(
        `INSERT INTO plugin_connections (user_id, plugin_id, status, consented_at)
         VALUES ($1, 'fp', 'connected', now())`,
        [id],
      );
      await ds!.query(
        `INSERT INTO plugin_oauth_states (state, user_id, plugin_id, code_verifier, consented_at, expires_at)
         VALUES ($2, $1, 'fp', 'cv', now(), now() + interval '10 minutes')`,
        [id, `st-${id}`],
      );
    }

    await request(ctx.baseUrl).delete('/api/plugins/fp/installation').set(auth(userA)).expect(200);

    const connsB  = await ds!.query('SELECT 1 FROM plugin_connections  WHERE user_id = $1', [userB]);
    const statesB = await ds!.query('SELECT 1 FROM plugin_oauth_states WHERE user_id = $1', [userB]);
    expect(connsB).toHaveLength(1);
    expect(statesB).toHaveLength(1);
  });

  it('卸载只清自己插件的 state，同一用户另一个插件的 state 不动', async () => {
    // userA 安装 fp 和 fp-b 两个插件，只卸载 fp
    for (const id of ['fp', 'fp-b']) {
      await request(ctx.baseUrl).post(`/api/plugins/${id}/installation`).set(auth(userA)).expect(200);
      await ds!.query(
        `INSERT INTO plugin_oauth_states (state, user_id, plugin_id, code_verifier, consented_at, expires_at)
         VALUES ($1, $2, $3, 'cv', now(), now() + interval '10 minutes')`,
        [`st-${id}`, userA, id],
      );
    }

    await request(ctx.baseUrl).delete('/api/plugins/fp/installation').set(auth(userA)).expect(200);

    const remaining = await ds!.query(
      `SELECT plugin_id FROM plugin_oauth_states WHERE user_id = $1`,
      [userA],
    );
    expect(remaining).toHaveLength(1);
    expect(remaining[0].plugin_id).toBe('fp-b');
  });
});
