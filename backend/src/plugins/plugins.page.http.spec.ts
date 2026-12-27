import { describe, it, expect, afterAll, beforeAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { createPluginsApp, resetPluginsDb, PLUGINS_ENTITIES } from './testing/plugins-http-fixture';
import { FakePluginProvider } from './testing/fake-plugin';
import { PLUGIN_RUNTIME_TIMEOUT } from './plugin-runtime';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource(PLUGINS_ENTITIES);

describe.skipIf(!ds)('GET /plugins/:id/page 和 POST /plugins/:id/actions', () => {
  let app: NestExpressApplication;
  let baseUrl: string;
  let tokenFor: (id: string) => string;
  let fake: FakePluginProvider;
  let userId: string;

  beforeAll(async () => {
    fake = new FakePluginProvider({ id: 'test-plugin', name: '测试插件' });
    ({ app, baseUrl, tokenFor } = await createPluginsApp(ds!, [fake], [
      { provide: PLUGIN_RUNTIME_TIMEOUT, useValue: 100 },
    ]));
  });

  afterAll(async () => {
    await app?.close();
    await destroyTestDataSource(ds);
  });

  beforeEach(async () => {
    [userId] = await resetPluginsDb(ds!);
    // 每个用例开始时重置假插件方的行为
    fake.onGetPage = async () => ({ title: '测试插件', blocks: [] });
    fake.onHandleAction = async () => ({ toast: 'ok' });
  });

  const auth = (id: string) => ({ Authorization: `Bearer ${tokenFor(id)}` });

  // ───────────── GET /plugins/:id/page ─────────────

  it('已安装：200，返回合格的页面说明书', async () => {
    fake.onGetPage = async () => ({
      title: '测试页面',
      blocks: [{ type: 'text', text: '欢迎' }],
    });
    await ds!.query(
      'INSERT INTO plugin_installations (user_id, plugin_id) VALUES ($1, $2)',
      [userId, 'test-plugin'],
    );

    const res = await request(baseUrl)
      .get('/api/plugins/test-plugin/page')
      .set(auth(userId));

    expect(res.status).toBe(200);
    expect(res.body.title).toBe('测试页面');
    expect(res.body.blocks[0]).toMatchObject({ type: 'text', text: '欢迎' });
  });

  it('未安装：403，message 为「请先安装这个插件」，不带测试账户被拒的代码', async () => {
    const res = await request(baseUrl)
      .get('/api/plugins/test-plugin/page')
      .set(auth(userId));

    expect(res.status).toBe(403);
    expect(res.body.message).toBe('请先安装这个插件');
    expect(res.body.code).toBeUndefined();
  });

  it('英文请求：未安装时 403，提示为英文', async () => {
    const res = await request(baseUrl).get('/api/plugins/test-plugin/page').set(auth(userId)).set('Accept-Language', 'en');
    expect(res.status).toBe(403);
    expect(res.body.message).toBe('Install this plugin first');
  });

  it('插件方返回不合格内容：502，message 为「插件返回的内容有问题，暂时打不开」', async () => {
    fake.onGetPage = async () => ({
      title: '测试',
      blocks: [{ type: 'unknown-type', foo: 'bar' }], // 不认识的积木
    });
    await ds!.query(
      'INSERT INTO plugin_installations (user_id, plugin_id) VALUES ($1, $2)',
      [userId, 'test-plugin'],
    );

    const res = await request(baseUrl)
      .get('/api/plugins/test-plugin/page')
      .set(auth(userId));

    expect(res.status).toBe(502);
    expect(res.body.message).toBe('插件返回的内容有问题，暂时打不开');
  });

  it('插件方超时（PLUGIN_RUNTIME_TIMEOUT = 100 ms）：502，message 为「插件暂时不可用，请稍后再试」', async () => {
    // onGetPage 永不 resolve，runtime 在 100 ms 后超时
    fake.onGetPage = () => new Promise(() => {});
    await ds!.query(
      'INSERT INTO plugin_installations (user_id, plugin_id) VALUES ($1, $2)',
      [userId, 'test-plugin'],
    );

    const res = await request(baseUrl)
      .get('/api/plugins/test-plugin/page')
      .set(auth(userId));

    expect(res.status).toBe(502);
    expect(res.body.message).toBe('插件暂时不可用，请稍后再试');
  });

  it('不存在的插件：404，message 为「插件不存在」', async () => {
    const res = await request(baseUrl)
      .get('/api/plugins/not-a-plugin/page')
      .set(auth(userId));

    expect(res.status).toBe(404);
    expect(res.body.message).toBe('插件不存在');
  });

  it('未登录：401', async () => {
    const res = await request(baseUrl).get('/api/plugins/test-plugin/page');
    expect(res.status).toBe(401);
  });

  // ───────────── POST /plugins/:id/actions ─────────────

  it('已安装、动作合法：200，返回 PluginActionResult', async () => {
    fake.onHandleAction = async (_, req) => ({ toast: `执行了 ${req.action}` });
    await ds!.query(
      'INSERT INTO plugin_installations (user_id, plugin_id) VALUES ($1, $2)',
      [userId, 'test-plugin'],
    );

    const res = await request(baseUrl)
      .post('/api/plugins/test-plugin/actions')
      .set(auth(userId))
      .send({ action: 'do-something', payload: { key: 'value' } });

    expect(res.status).toBe(200);
    expect(res.body.toast).toBe('执行了 do-something');
  });

  it('未安装：403，message 为「请先安装这个插件」', async () => {
    const res = await request(baseUrl)
      .post('/api/plugins/test-plugin/actions')
      .set(auth(userId))
      .send({ action: 'do-something' });

    expect(res.status).toBe(403);
    expect(res.body.message).toBe('请先安装这个插件');
  });

  it('插件方返回不合格内容：502，message 为「插件返回的内容有问题，暂时打不开」', async () => {
    fake.onHandleAction = async () => ({
      page: { title: '结果', blocks: [{ type: 'invalid-block' }] },
    });
    await ds!.query(
      'INSERT INTO plugin_installations (user_id, plugin_id) VALUES ($1, $2)',
      [userId, 'test-plugin'],
    );

    const res = await request(baseUrl)
      .post('/api/plugins/test-plugin/actions')
      .set(auth(userId))
      .send({ action: 'do-something' });

    expect(res.status).toBe(502);
    expect(res.body.message).toBe('插件返回的内容有问题，暂时打不开');
  });

  it('插件方超时：502，message 为「插件暂时不可用，请稍后再试」', async () => {
    fake.onHandleAction = () => new Promise(() => {});
    await ds!.query(
      'INSERT INTO plugin_installations (user_id, plugin_id) VALUES ($1, $2)',
      [userId, 'test-plugin'],
    );

    const res = await request(baseUrl)
      .post('/api/plugins/test-plugin/actions')
      .set(auth(userId))
      .send({ action: 'do-something' });

    expect(res.status).toBe(502);
    expect(res.body.message).toBe('插件暂时不可用，请稍后再试');
  });

  it('text 超过 2000 字：400', async () => {
    await ds!.query(
      'INSERT INTO plugin_installations (user_id, plugin_id) VALUES ($1, $2)',
      [userId, 'test-plugin'],
    );

    const res = await request(baseUrl)
      .post('/api/plugins/test-plugin/actions')
      .set(auth(userId))
      .send({ action: 'do-something', text: 'x'.repeat(2001) });

    expect(res.status).toBe(400);
  });

  it('payload 序列化后超过 4 KB：400', async () => {
    await ds!.query(
      'INSERT INTO plugin_installations (user_id, plugin_id) VALUES ($1, $2)',
      [userId, 'test-plugin'],
    );
    // {"data":"x...x"} ≈ 5010 字节 > 4096
    const res = await request(baseUrl)
      .post('/api/plugins/test-plugin/actions')
      .set(auth(userId))
      .send({ action: 'do-something', payload: { data: 'x'.repeat(5000) } });

    expect(res.status).toBe(400);
  });

  it('action 为空字符串：400', async () => {
    await ds!.query(
      'INSERT INTO plugin_installations (user_id, plugin_id) VALUES ($1, $2)',
      [userId, 'test-plugin'],
    );

    const res = await request(baseUrl)
      .post('/api/plugins/test-plugin/actions')
      .set(auth(userId))
      .send({ action: '' });

    expect(res.status).toBe(400);
  });

  it('action 超过 64 字符：400', async () => {
    await ds!.query(
      'INSERT INTO plugin_installations (user_id, plugin_id) VALUES ($1, $2)',
      [userId, 'test-plugin'],
    );

    const res = await request(baseUrl)
      .post('/api/plugins/test-plugin/actions')
      .set(auth(userId))
      .send({ action: 'x'.repeat(65) });

    expect(res.status).toBe(400);
  });

  it('缺少 action 字段：400', async () => {
    await ds!.query(
      'INSERT INTO plugin_installations (user_id, plugin_id) VALUES ($1, $2)',
      [userId, 'test-plugin'],
    );

    const res = await request(baseUrl)
      .post('/api/plugins/test-plugin/actions')
      .set(auth(userId))
      .send({ payload: { key: 'value' } });

    expect(res.status).toBe(400);
  });
});
