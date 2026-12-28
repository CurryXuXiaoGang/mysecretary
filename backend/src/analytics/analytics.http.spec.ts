import { describe, it, expect, afterAll, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { NestExpressApplication } from '@nestjs/platform-express';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { captureLogs } from '../testing/logs';
import { tokenFor } from '../testing/session';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { User } from '../users/entities/user.entity';
import type { AnalyticsService } from './analytics.service';
import { UsageDaily } from './entities/usage-daily.entity';
import { UsageEvent } from './entities/usage-event.entity';
import { startAnalyticsApp, TEST_SUBJECT_KEY } from './testing/analytics-app';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([User, UsageEvent, UsageDaily]);
const SESSION = randomUUID();
const event = (over: Record<string, unknown> = {}) => ({
  id: randomUUID(), name: 'screen_view', at: new Date().toISOString(), session: SESSION, seq: 1, props: { screen: '/chat' }, ...over,
});
const batch = (events: unknown[] = [event()], over: Record<string, unknown> = {}) => ({
  platform: 'android', appVersion: '1.0.0+12', language: 'zh', events, ...over,
});

describe.skipIf(!ds)('POST /api/events 和开关', () => {
  let app: NestExpressApplication;
  let url: string;
  let analytics: AnalyticsService;
  let logs: ReturnType<typeof captureLogs>;
  const clock = { now: 0 };

  beforeAll(async () => {
    ({ app, url, analytics } = await startAnalyticsApp(ds!, clock, { key: TEST_SUBJECT_KEY, owners: ['7'] }));
  });
  afterAll(async () => {
    await app?.close();
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    clock.now += 60_000;
    await ds!.query('TRUNCATE usage_events, users');
    await ds!.query(`INSERT INTO users (id, is_test) VALUES (7, false), (8, false), (0, true)`);
    logs = captureLogs();
  });
  afterEach(() => logs.restore());

  const post = (body: unknown, id = '7', headers: Record<string, string> = {}) =>
    request(url).post('/api/events').set({ Authorization: `Bearer ${tokenFor(id)}`, ...headers }).send(body as object);
  const patch = (body: object, id = '7', headers: Record<string, string> = {}) =>
    request(url).patch('/api/users/me/settings').set({ Authorization: `Bearer ${tokenFor(id)}`, ...headers }).send(body);
  const rows = () => ds!.getRepository(UsageEvent).find({ order: { seq: 'ASC' } });

  it('要登录', async () => {
    expect((await request(url).post('/api/events').send(batch())).status).toBe(401);
  });

  it('存下一批，字段对得上', async () => {
    const e = event({ seq: 12, props: { screen: '/task/42', from: '/chat' } });
    const res = await post(batch([e], { platform: 'web', language: 'en' }));
    expect(res.status).toBe(204);
    const [row] = await rows();
    expect(row).toMatchObject({
      eventId: e.id, name: 'screen_view', platform: 'web', appVersion: '1.0.0+12', language: 'en',
      sessionId: SESSION, seq: 12, props: { screen: '/task/:id', from: '/chat' },
    });
    expect(row.occurredAt.toISOString()).toBe(e.at);
  });

  it('带 X-Usage: off（开发调试版）：照样 204，上报的和后端记的都不存；关开关照常删', async () => {
    await post(batch());
    expect((await post(batch([event()]), '7', { 'X-Usage': 'off' })).status).toBe(204);
    await patch({ timezone: 'Europe/Paris' }, '7', { 'X-Usage': 'off' });
    expect((await rows()).map((r) => r.name)).toEqual(['screen_view']);
    await patch({ usageStats: false }, '7', { 'X-Usage': 'off' });
    expect(await rows()).toEqual([]);
  });

  it('同一批发两次、同一批里重复：每条只存一份', async () => {
    const e = event();
    const body = batch([e, e, event({ seq: 2 })]);
    expect((await post(body)).status).toBe(204);
    expect((await post(body)).status).toBe(204);
    expect(await rows()).toHaveLength(2);
  });

  it.each<[string, Record<string, unknown>]>([
    ['清单外的事件', { name: 'nope' }],
    ['原型上的名字', { name: 'constructor' }],
    ['后端记的事件', { name: 'order_paid', props: { amount_cents: 1 } }],
    ['这一端没有的事件', { name: 'reply_spoken', props: {} }],
    ['编号不是 UUID', { id: 'x' }],
    ['会话不是 UUID', { session: 'x' }],
    ['序号是负数', { seq: -1 }],
    ['时间读不出来', { at: 'yesterday' }],
    ['props 不是对象', { props: [1] }],
  ])('丢掉那一条，其余照存：%s', async (_n, over) => {
    const res = await post(batch([event({ seq: 1, ...over }), null, event({ seq: 2 })], { platform: 'web' }));
    expect(res.status).toBe(204);
    expect((await rows()).map((r) => r.seq)).toEqual([2]);
  });

  it('不合规的字段只丢那个字段', async () => {
    await post(batch([event({ props: { screen: '/chat', from: '我写的话', title: '买菜' } })]));
    expect(await rows()).toMatchObject([{ props: { screen: '/chat' } }]);
  });

  it.each<[string, unknown]>([
    ['不是对象', []],
    ['没有 events', { platform: 'web', appVersion: '1.0.0', language: 'zh' }],
    ['平台不认识', batch([], { platform: 'app' })],
    ['语言不认识', batch([], { language: 'fr' })],
    ['超过 100 条', batch(Array.from({ length: 101 }, () => event()))],
  ])('整个结构不对返回 400：%s', async (_n, body) => {
    expect((await post(body)).status).toBe(400);
    expect(await rows()).toEqual([]);
  });

  it.each(['zhangsan', '1 0', undefined])('版本号写成 %j：当没带，事件照存', async (appVersion) => {
    expect((await post(batch([event()], { appVersion }))).status).toBe(204);
    expect(await rows()).toMatchObject([{ name: 'screen_view', appVersion: null }]);
  });

  it('100 条一次存下', async () => {
    expect((await post(batch(Array.from({ length: 100 }, (_, seq) => event({ seq }))))).status).toBe(204);
    expect(await rows()).toHaveLength(100);
  });

  it('请求体上限 64KB', async () => {
    const pad = (n: number) => batch([event({ props: { screen: '/chat', pad: 'a'.repeat(n) } })]);
    expect((await post(pad(60_000))).status).toBe(204);
    expect((await post(pad(70_000))).status).toBe(413);
  });

  it('时间和接收时间差超过 7 天（早或晚）的按接收时间', async () => {
    const day = 86_400_000;
    const at = (d: number) => new Date(Date.now() + d * day).toISOString();
    const kept = at(-6.9);
    await post(batch([event({ seq: 1, at: at(-7.1) }), event({ seq: 2, at: at(7.1) }), event({ seq: 3, at: kept })]));
    const [a, b, c] = await rows();
    for (const r of [a, b]) expect(Math.abs(r.occurredAt.getTime() - Date.now())).toBeLessThan(60_000);
    expect(c.occurredAt.toISOString()).toBe(kept);
  });

  it('每账号每分钟 60 次，超出 429，别的账号照收，不记 ERROR', async () => {
    for (let i = 0; i < 60; i++) await post(batch([]));
    expect((await post(batch([]))).status).toBe(429);
    expect((await post(batch([]), '8')).status).toBe(204);
    expect(logs.records().filter((r) => r.level === 'error')).toEqual([]);
  });

  it('测试账户的不存', async () => {
    expect((await post(batch(), '7', { 'X-Test-Account': '1' })).status).toBe(204);
    expect(await rows()).toEqual([]);
  });

  it('写库失败返回 503 让客户端留着再发，只打 WARN', async () => {
    await ds!.query('ALTER TABLE usage_events RENAME TO usage_events_moved');
    try {
      expect((await post(batch())).status).toBe(503);
    } finally {
      await ds!.query('ALTER TABLE usage_events_moved RENAME TO usage_events');
    }
    expect(logs.records().filter((r) => r.level === 'error')).toEqual([]);
    expect(logs.records().filter((r) => r.level === 'warn')).toHaveLength(1);
  });

  it('开关默认开；关掉时删掉自己的原始事件，之后客户端和后端的都不存；再打开又开始存', async () => {
    const me = () => request(url).get('/api/users/me').set('Authorization', `Bearer ${tokenFor('7')}`);
    expect((await me()).body.usageStats).toBe(true);
    await post(batch());
    await post(batch(), '8');

    const off = await patch({ usageStats: false });
    expect(off.body.user.usageStats).toBe(false);
    expect((await me()).body.usageStats).toBe(false);
    expect(await rows()).toHaveLength(1);
    await post(batch());
    await analytics.record('7', 'change_undone');
    expect(await rows()).toHaveLength(1);

    expect((await patch({ usageStats: true })).body.user.usageStats).toBe(true);
    await post(batch());
    // 重新打开这件事本身也记一条
    await vi.waitFor(async () => expect((await rows()).map((r) => r.name).sort()).toEqual(['screen_view', 'screen_view', 'setting_changed']));
  });

  it('改别的设置不动已有事件；开关只收布尔', async () => {
    await post(batch());
    expect((await patch({ voiceReplyEnabled: false })).status).toBe(200);
    expect((await patch({ usageStats: 'no' })).status).toBe(400);
    await vi.waitFor(async () => expect((await rows()).map((r) => r.name).sort()).toEqual(['screen_view', 'setting_changed']));
  });

  it('后端记的事件归到那次请求的会话、平台和版本', async () => {
    await patch({ workStartTime: '10:30' }, '7', { 'X-Session-Id': SESSION, 'X-Client-Platform': 'ios', 'X-App-Version': '1.2.0', 'Accept-Language': 'en' });
    await vi.waitFor(async () => expect(await rows()).toMatchObject([
      { name: 'setting_changed', props: { key: 'workStartTime' }, sessionId: SESSION, platform: 'ios', appVersion: '1.2.0', language: 'en' },
    ]));
  });

  it('记不进去：业务照常成功，只打 WARN', async () => {
    await ds!.query('ALTER TABLE usage_events RENAME TO usage_events_moved');
    try {
      expect((await patch({ workStartTime: '10:30' })).body.user.workStartTime).toBe('10:30:00');
      await vi.waitFor(() => expect(logs.records().map((r) => r.level)).toEqual(['warn']));
    } finally {
      await ds!.query('ALTER TABLE usage_events_moved RENAME TO usage_events');
    }
  });

  it.each([null, 'x'])('开关写成 %j 不改变开关', async (v) => {
    await patch({ usageStats: v });
    expect((await ds!.getRepository(User).findOneByOrFail({ id: '7' })).usageStats).toBe(true);
  });

  it('删事件失败时开关也不改，不会显示关了却还留着', async () => {
    await ds!.query('ALTER TABLE usage_events RENAME TO usage_events_moved');
    try {
      expect((await patch({ usageStats: false })).status).toBe(500);
    } finally {
      await ds!.query('ALTER TABLE usage_events_moved RENAME TO usage_events');
    }
    expect((await ds!.getRepository(User).findOneByOrFail({ id: '7' })).usageStats).toBe(true);
  });

  it('关掉记录、保留密钥（回滚）：照收照丢 204；关开关照样删掉旧的', async () => {
    await post(batch());
    const off = await startAnalyticsApp(ds!, clock, { key: TEST_SUBJECT_KEY, enabled: false });
    try {
      const auth = { Authorization: `Bearer ${tokenFor('7')}` };
      expect((await request(off.url).post('/api/events').set(auth).send(batch())).status).toBe(204);
      expect(await rows()).toHaveLength(1);
      await request(off.url).patch('/api/users/me/settings').set(auth).send({ usageStats: false });
      expect(await rows()).toEqual([]);
    } finally {
      await off.app.close();
    }
  });

  it('没配密钥：照收照丢 204，开关照常读写', async () => {
    const off = await startAnalyticsApp(ds!, clock);
    try {
      const auth = { Authorization: `Bearer ${tokenFor('7')}` };
      expect((await request(off.url).post('/api/events').set(auth).send(batch())).status).toBe(204);
      expect(await rows()).toEqual([]);
      expect((await request(off.url).patch('/api/users/me/settings').set(auth).send({ usageStats: false })).body.user.usageStats).toBe(false);
    } finally {
      await off.app.close();
    }
  });
});
