import { describe, it, expect, afterAll, beforeEach, afterEach, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { createHmac } from 'crypto';
import { DataSource } from 'typeorm';
import { runWithLanguage } from '../i18n/language-context';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { User } from '../users/entities/user.entity';
import type { AnalyticsService } from './analytics.service';
import { clientContextMiddleware } from './client-context';
import { UsageDaily } from './entities/usage-daily.entity';
import { UsageEvent } from './entities/usage-event.entity';
import { TEST_SUBJECT_KEY, testAnalytics } from './testing/analytics-app';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([User, UsageEvent, UsageDaily]);
const subjectOf = (id: string) => createHmac('sha256', TEST_SUBJECT_KEY).update(id).digest('hex');
const SESSION = '0b0e7b1c-52a4-4c5e-9d7b-3f4f7a1c2d3e';

describe.skipIf(!ds)('AnalyticsService（唯一写入口）', () => {
  let service: AnalyticsService;
  let warn: ReturnType<typeof vi.spyOn>;
  let error: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    await ds!.query('TRUNCATE usage_events, users');
    await ds!.query(`INSERT INTO users (id, language, is_test, usage_stats, status) VALUES
      (7, 'en', false, true, 1), (8, 'zh', false, false, 1), (9, 'zh', false, true, 2), (0, 'zh', true, true, 1)`);
    service = testAnalytics(ds!, TEST_SUBJECT_KEY);
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(async () => destroyTestDataSource(ds));

  const rows = () => ds!.getRepository(UsageEvent).find({ order: { occurredAt: 'ASC' } });

  it('存摘要不存编号；没有请求时平台、版本、会话为空，语言取用户的', async () => {
    const before = Date.now();
    await service.record('7', 'overdue_moved', { count: 3 });

    const [row] = await rows();
    expect(row).toMatchObject({
      name: 'overdue_moved', subject: subjectOf('7'), props: { count: 3 },
      platform: null, appVersion: null, sessionId: null, seq: null, language: 'en',
    });
    expect(row.eventId).toMatch(/^[0-9a-f-]{36}$/);
    expect(row.occurredAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(Object.keys(row).sort()).toEqual(['appVersion', 'eventId', 'language', 'name', 'occurredAt', 'platform', 'props', 'receivedAt', 'seq', 'sessionId', 'subject']);
  });

  it('有请求时归到那次请求的会话；可以传用户对象', async () => {
    await new Promise<void>((resolve) => {
      const headers = { 'x-session-id': SESSION, 'x-client-platform': 'android', 'x-app-version': '1.2.0' };
      clientContextMiddleware({ headers } as never, {} as never, () => {
        void runWithLanguage('zh', () => service.record({ id: '7' }, 'change_undone')).then(resolve);
      });
    });
    expect(await rows()).toMatchObject([{ sessionId: SESSION, platform: 'android', appVersion: '1.2.0', language: 'zh', props: {} }]);
  });

  const during = (headers: Record<string, string>, fn: () => Promise<void>) =>
    new Promise<void>((resolve, reject) => {
      clientContextMiddleware({ headers } as never, {} as never, () => { void runWithLanguage('zh', fn).then(resolve, reject); });
    });

  it('请求没带平台（支付通知、授权回调）：语言取用户的，不用这个请求的', async () => {
    await during({}, () => service.record('7', 'order_paid', { amount_cents: 1 }, 'android'));
    expect(await rows()).toMatchObject([{ platform: 'android', language: 'en', sessionId: null }]);
  });

  it('请求带了平台：以请求的为准', async () => {
    await during({ 'x-client-platform': 'web' }, () => service.record('7', 'order_refunded', { amount_cents: 1 }, 'android'));
    expect(await rows()).toMatchObject([{ platform: 'web', language: 'zh' }]);
  });

  it.each([['关掉开关的', '8'], ['已注销的', '9'], ['测试账户', '0'], ['不存在的', '404']])('%s不记', async (_n, id) => {
    await service.record(id, 'change_undone');
    expect(await rows()).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([undefined, '', '   '])('没配密钥（%j）时什么都不记', async (key) => {
    await testAnalytics(ds!, key).record('7', 'change_undone');
    expect(await rows()).toEqual([]);
  });

  it('密钥短于 32 个字符：当作没配，启动时 WARN 一次，日志里没有密钥', async () => {
    const short = testAnalytics(ds!, 'k'.repeat(31));
    await short.record('7', 'change_undone');
    await short.record('7', 'change_undone');
    expect(await short.deleteFor(['7'], ds!.manager)).toBe(0);
    expect(await rows()).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('32');
    expect(String(warn.mock.calls[0][0])).not.toContain('kkk');
    await testAnalytics(ds!, ` ${'k'.repeat(32)} `).record('7', 'change_undone');
    expect(await rows()).toHaveLength(1);
  });

  it.each([[undefined, 1], [null, 1], [true, 1], [false, 0], ['false', 0], ['no', 0]])('analytics.enabled 写成 %j：记 %i 条', async (enabled, n) => {
    await testAnalytics(ds!, TEST_SUBJECT_KEY, enabled).record('7', 'change_undone');
    expect(await rows()).toHaveLength(n);
  });

  it('关掉记录但保留密钥：旧事件照样删得掉', async () => {
    await service.record('7', 'change_undone');
    expect(await testAnalytics(ds!, TEST_SUBJECT_KEY, false).deleteFor(['7'], ds!.manager)).toBe(1);
  });

  it('不合规的字段丢掉，日志只写字段名不写值', async () => {
    await service.record('7', 'setting_changed', { key: '秘密内容' });
    expect(await rows()).toMatchObject([{ name: 'setting_changed', props: {} }]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('key');
    expect(String(warn.mock.calls[0][0])).not.toContain('秘密内容');
  });

  it('客户端记的事件和清单外的事件，后端不能记', async () => {
    await service.record('7', 'app_open', { cold: true });
    await service.record('7', 'nope' as never);
    expect(await rows()).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('写库失败不抛出，只打 WARN', async () => {
    await ds!.query('ALTER TABLE usage_events RENAME TO usage_events_moved');
    try {
      await expect(service.record('7', 'change_undone')).resolves.toBeUndefined();
    } finally {
      await ds!.query('ALTER TABLE usage_events_moved RENAME TO usage_events');
    }
    expect(warn).toHaveBeenCalledTimes(1);
    expect(error).not.toHaveBeenCalled();
  });

  it('参数不对也不抛出', async () => {
    await expect(service.record(undefined as never, 'change_undone')).resolves.toBeUndefined();
    await expect(service.record('abc', 'change_undone')).resolves.toBeUndefined();
    expect(await rows()).toEqual([]);
  });

  it('误在还没提交的事务里等它：等锁超时后放弃，不会卡死', async () => {
    await ds!.transaction(async (em) => {
      await em.query('UPDATE users SET timezone = timezone WHERE id = 7');
      await service.record('7', 'change_undone');
    });
    expect(await rows()).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('关开关和记事件同时发生：关掉之后不会留下事件', async () => {
    let pending: Promise<void>;
    await ds!.transaction(async (em) => {
      await em.query('UPDATE users SET usage_stats = false WHERE id = 7');
      await service.deleteFor(['7'], em);
      pending = service.record('7', 'change_undone');
      await new Promise((r) => setTimeout(r, 200));
    });
    await pending!;
    expect(await rows()).toEqual([]);
  });

  it('deleteFor 只删给定账号的，返回条数；没配密钥返回 0', async () => {
    await ds!.query('UPDATE users SET usage_stats = true WHERE id = 8');
    await service.record('7', 'change_undone');
    await service.record('7', 'change_undone');
    await service.record('8', 'change_undone');

    expect(await testAnalytics(ds!).deleteFor(['7'], ds!.manager)).toBe(0);
    expect(await service.deleteFor([], ds!.manager)).toBe(0);
    expect(await service.deleteFor(['7'], ds!.manager)).toBe(2);
    expect((await rows()).map((r) => r.subject)).toEqual([subjectOf('8')]);
  });
});
