import { describe, it, expect, afterAll, beforeAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';
import { createPluginsApp, resetPluginsDb, PLUGINS_ENTITIES } from './testing/plugins-http-fixture';
import { FakePluginProvider } from './testing/fake-plugin';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource(PLUGINS_ENTITIES);

describe.skipIf(!ds)('GET /plugins/daily-cards', () => {
  let app: NestExpressApplication;
  let baseUrl: string;
  let tokenFor: (id: string) => string;
  let withCard: FakePluginProvider;
  let noCard: FakePluginProvider;
  let errorCard: FakePluginProvider;
  let userId: string;

  beforeAll(async () => {
    // 三种插件：有每日卡片、没有每日卡片、有每日卡片但调用会出错
    withCard = new FakePluginProvider({ id: 'plugin-with-card', name: '有卡片插件', hasDailyCard: true });
    noCard = new FakePluginProvider({ id: 'plugin-no-card', name: '无卡片插件', hasDailyCard: false });
    errorCard = new FakePluginProvider({ id: 'plugin-error-card', name: '错误卡片插件', hasDailyCard: true });

    ({ app, baseUrl, tokenFor } = await createPluginsApp(ds!, [withCard, noCard, errorCard]));
  });

  afterAll(async () => {
    await app?.close();
    await destroyTestDataSource(ds);
  });

  beforeEach(async () => {
    [userId] = await resetPluginsDb(ds!);
    // 重置卡片行为为可用的合格卡片
    withCard.onDailyCard = async () => ({
      title: '今日卡片',
      blocks: [{ type: 'text', text: '今日内容' }],
    });
    errorCard.onDailyCard = async () => {
      throw new Error('卡片生成失败');
    };
  });

  const auth = (id: string) => ({ Authorization: `Bearer ${tokenFor(id)}` });

  it('已安装 hasDailyCard=true 的插件：返回卡片列表，含 pluginId 和 pluginName', async () => {
    await ds!.query(
      'INSERT INTO plugin_installations (user_id, plugin_id) VALUES ($1, $2)',
      [userId, 'plugin-with-card'],
    );

    const res = await request(baseUrl)
      .get('/api/plugins/daily-cards')
      .set(auth(userId));

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].pluginId).toBe('plugin-with-card');
    expect(res.body[0].pluginName).toBe('有卡片插件');
    expect(res.body[0].card.title).toBe('今日卡片');
  });

  it('已安装 hasDailyCard=false 的插件：不出现在返回结果里', async () => {
    await ds!.query(
      'INSERT INTO plugin_installations (user_id, plugin_id) VALUES ($1, $2)',
      [userId, 'plugin-no-card'],
    );

    const res = await request(baseUrl)
      .get('/api/plugins/daily-cards')
      .set(auth(userId));

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(0);
  });

  it('一个插件的 dailyCard 抛错：其他插件的卡片照常返回', async () => {
    await ds!.query(
      `INSERT INTO plugin_installations (user_id, plugin_id) VALUES
        ($1, 'plugin-with-card'), ($1, 'plugin-error-card')`,
      [userId],
    );

    const res = await request(baseUrl)
      .get('/api/plugins/daily-cards')
      .set(auth(userId));

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].pluginId).toBe('plugin-with-card');
  });

  it('一个插件返回不合格的卡片内容：只少那张，其他照常', async () => {
    errorCard.onDailyCard = async () => ({
      title: '无效卡片',
      blocks: [{ type: 'unknown-type' }], // 不合格
    });
    await ds!.query(
      `INSERT INTO plugin_installations (user_id, plugin_id) VALUES
        ($1, 'plugin-with-card'), ($1, 'plugin-error-card')`,
      [userId],
    );

    const res = await request(baseUrl)
      .get('/api/plugins/daily-cards')
      .set(auth(userId));

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].pluginId).toBe('plugin-with-card');
  });

  it('没有安装任何插件：返回空列表', async () => {
    const res = await request(baseUrl)
      .get('/api/plugins/daily-cards')
      .set(auth(userId));

    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it('/plugins/daily-cards 不会被 GET :id 路由拦截：不返回 404「插件不存在」', async () => {
    // 没有 id 为 "daily-cards" 的插件；若路由顺序错误会得到 404
    const res = await request(baseUrl)
      .get('/api/plugins/daily-cards')
      .set(auth(userId));

    expect(res.status).toBe(200);
    expect(res.body.message).toBeUndefined(); // 不是错误响应
    expect(Array.isArray(res.body)).toBe(true);
  });

  it('Accept-Language: en：pluginName 返回英文名', async () => {
    await ds!.query(
      'INSERT INTO plugin_installations (user_id, plugin_id) VALUES ($1, $2)',
      [userId, 'plugin-with-card'],
    );

    const res = await request(baseUrl)
      .get('/api/plugins/daily-cards')
      .set(auth(userId))
      .set('Accept-Language', 'en');

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].pluginName).toBe('Fake plugin');
  });

  it('未登录：401', async () => {
    const res = await request(baseUrl).get('/api/plugins/daily-cards');
    expect(res.status).toBe(401);
  });
});
