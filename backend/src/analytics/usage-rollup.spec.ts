import { describe, it, expect, afterAll, beforeEach, afterEach, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { UsageDaily } from './entities/usage-daily.entity';
import { UsageEvent } from './entities/usage-event.entity';
import { insertUsage } from './testing/usage-events';
import { UsageRollupService } from './usage-rollup.service';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([UsageEvent, UsageDaily]);
/** 北京时间 */
const cn = (text: string) => new Date(`${text}+08:00`);

describe.skipIf(!ds)('使用统计：每日汇总和过期删除', () => {
  let service: UsageRollupService;

  beforeEach(async () => {
    await ds!.query('TRUNCATE usage_events, usage_daily');
    service = new UsageRollupService(ds!);
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(async () => destroyTestDataSource(ds));

  const daily = async (where = 'true'): Promise<string[]> =>
    (await ds!.query(`SELECT day::text, name, platform, events, users FROM usage_daily WHERE ${where} ORDER BY day, name COLLATE "C", platform`))
      .map((r: Record<string, unknown>) => Object.values(r).join(' '));

  it('每天 03:30（上海）跑', () => {
    const options = Reflect.getMetadata('SCHEDULE_CRON_OPTIONS', UsageRollupService.prototype.nightly);
    expect(options).toMatchObject({ cronTime: '30 3 * * *', timeZone: 'Asia/Shanghai' });
  });

  it('按北京日历日分天，按平台分开并有合计；当天还没过完，不算', async () => {
    await insertUsage(ds!, [
      { who: 'a', at: '2026-12-27T23:59:59.999', name: 'message_sent' },
      { who: 'a', at: '2026-12-28T00:00', name: 'message_sent' },
      { who: 'a', at: '2026-12-28T10:00', name: 'message_sent', platform: 'web' },
      { who: 'b', at: '2026-12-28T23:59', name: 'message_sent' },
      { who: 'b', at: '2026-12-29T00:00', name: 'message_sent' },
    ]);
    await service.rollup(cn('2026-12-29T03:30'));
    expect(await daily(`name = 'message_sent'`)).toEqual([
      '2026-12-27 message_sent all 1 1',
      '2026-12-27 message_sent android 1 1',
      '2026-12-28 message_sent all 3 2',
      '2026-12-28 message_sent android 2 2',
      '2026-12-28 message_sent web 1 1',
    ]);
  });

  it('日活只算有会话的：夜间任务、支付通知记的事件不算这个人用过', async () => {
    await insertUsage(ds!, [
      { who: 'a', at: '2026-12-28T10:00', name: 'app_open' },
      { who: 'b', at: '2026-12-28T02:00', name: 'overdue_moved', platform: null, session: null },
      { who: 'b', at: '2026-12-28T11:00', name: 'order_paid', session: null },
    ]);
    await service.rollup(cn('2026-12-29T03:30'));
    expect(await daily(`name IN ('_active', 'overdue_moved')`)).toEqual([
      '2026-12-28 _active all 1 1',
      '2026-12-28 _active android 1 1',
      '2026-12-28 overdue_moved all 1 1',
      '2026-12-28 overdue_moved none 1 1',
    ]);
  });

  it('周活、月活是往前数 7 天、30 天（含当天）的去重人数', async () => {
    await insertUsage(ds!, [
      { who: 'a', at: '2026-11-29T10:00' },
      { who: 'b', at: '2026-12-22T10:00' },
      { who: 'b', at: '2026-12-28T10:00' },
      { who: 'c', at: '2026-12-21T10:00' },
    ]);
    await service.rollup(cn('2026-12-29T03:30'));
    expect(await daily(`day = '2026-12-28' AND name LIKE '\\_active\\_%'`)).toEqual([
      '2026-12-28 _active_30d all 4 3',
      '2026-12-28 _active_7d all 2 1',
    ]);
    expect(await daily(`day = '2026-12-27' AND name LIKE '\\_active\\_%'`)).toEqual([
      '2026-12-27 _active_30d all 3 3',
      '2026-12-27 _active_7d all 2 2',
    ]);
  });

  it('留存按首次出现那天分组；还没到的那几档没有行，到了没人回来的是 0', async () => {
    await insertUsage(ds!, [
      { who: 'a', at: '2026-12-20T10:00' }, { who: 'a', at: '2026-12-21T10:00' }, { who: 'a', at: '2026-12-27T10:00' },
      { who: 'b', at: '2026-12-20T10:00' }, { who: 'b', at: '2026-12-22T10:00' },
      { who: 'c', at: '2026-12-22T10:00' },
    ]);
    await service.rollup(cn('2026-12-29T03:30'));
    expect(await daily(`name = '_new' OR name LIKE '\\_kept%'`)).toEqual([
      '2026-12-20 _kept_1d all 1 1',
      '2026-12-20 _kept_7d all 1 1',
      '2026-12-20 _new all 2 2',
      '2026-12-22 _kept_1d all 0 0',
      '2026-12-22 _new all 1 1',
    ]);
  });

  it('30 日留存在第 30 天之后的那次汇总里补上', async () => {
    await insertUsage(ds!, [{ who: 'a', at: '2026-11-20T10:00' }, { who: 'a', at: '2026-12-20T10:00' }]);
    await service.rollup(cn('2026-12-20T03:30'));
    expect(await daily(`name = '_kept_30d'`)).toEqual([]);
    await service.rollup(cn('2026-12-21T03:30'));
    expect(await daily(`name = '_kept_30d'`)).toEqual(['2026-11-20 _kept_30d all 1 1']);
  });

  it('最老的事件到期删掉之后，一直在用的人不会又变成新用户', async () => {
    await insertUsage(ds!, [
      { who: 'a', at: '2026-08-20T10:00' }, { who: 'a', at: '2026-12-10T10:00' }, { who: 'a', at: '2026-12-28T10:00' },
    ]);
    await ds!.query(`INSERT INTO usage_daily VALUES ('2026-12-27', '_active', 'all', 1, 1)`);
    await service.rollup(cn('2026-12-29T03:30'));
    expect(await daily(`name = '_new'`)).toEqual([]);
  });

  it('可以重复执行，结果不变', async () => {
    await insertUsage(ds!, [{ who: 'a', at: '2026-12-27T10:00' }, { who: 'a', at: '2026-12-28T10:00' }]);
    await service.rollup(cn('2026-12-29T03:30'));
    const first = await daily();
    expect(first.length).toBeGreaterThan(0);
    await service.rollup(cn('2026-12-29T03:30'));
    await service.rollup(cn('2026-12-29T09:00'));
    expect(await daily()).toEqual(first);
  });

  it('漏跑几天，下一次一起补上，和每天都跑的结果一样', async () => {
    await insertUsage(ds!, [
      { who: 'a', at: '2026-12-10T10:00' }, { who: 'a', at: '2026-12-11T10:00' },
      { who: 'b', at: '2026-12-14T10:00' }, { who: 'a', at: '2026-12-17T10:00' }, { who: 'b', at: '2026-12-21T10:00' },
    ]);
    for (let d = 11; d <= 25; d++) await service.rollup(cn(`2026-12-${d}T03:30`));
    const everyDay = await daily();
    expect(everyDay.some((r) => r.startsWith('2026-12-21 _active all'))).toBe(true);

    await ds!.query('TRUNCATE usage_daily');
    await service.rollup(cn('2026-12-11T03:30'));
    await service.rollup(cn('2026-12-25T03:30'));
    expect(await daily()).toEqual(everyDay);
  });

  it('手机攒了几天才发来的事件，补进它发生的那天', async () => {
    await insertUsage(ds!, [{ who: 'a', at: '2026-12-22T10:00' }, { who: 'a', at: '2026-12-27T10:00' }]);
    await service.rollup(cn('2026-12-28T03:30'));
    await insertUsage(ds!, [{ who: 'b', at: '2026-12-21T09:00' }]);
    await service.rollup(cn('2026-12-29T03:30'));
    expect(await daily(`name = '_active' AND platform = 'all'`)).toEqual([
      '2026-12-21 _active all 1 1', '2026-12-22 _active all 1 1', '2026-12-27 _active all 1 1',
    ]);
  });

  it('有人关掉开关、旧事件删了：已经算好的汇总不变少', async () => {
    await insertUsage(ds!, [{ who: 'a', at: '2026-12-27T10:00' }, { who: 'b', at: '2026-12-27T10:00' }]);
    await service.rollup(cn('2026-12-28T03:30'));
    const before = await daily();
    await ds!.query(`DELETE FROM usage_events WHERE subject = 'b'`);
    await service.rollup(cn('2026-12-28T03:40'));
    expect(await daily()).toEqual(before);
  });

  it('一条事件都没有时什么也不写', async () => {
    await service.rollup(cn('2026-12-29T03:30'));
    expect(await daily()).toEqual([]);
  });

  describe('删除', () => {
    const left = async () => (await ds!.query('SELECT subject FROM usage_events ORDER BY 1')).map((r: { subject: string }) => r.subject);
    const now = cn('2026-12-29T03:30');
    const ago = (days: number, minutes = 0) => new Date(now.getTime() - days * 86_400_000 - minutes * 60_000);

    it('删超过 180 天的，刚好没到的留着；汇总不删', async () => {
      await insertUsage(ds!, [
        { who: 'old', at: ago(180, 1), received: ago(180, 1) },
        { who: 'edge', at: ago(180, -1), received: ago(180, -1) },
        { who: 'new', at: ago(1), received: ago(1) },
      ]);
      await ds!.query(`INSERT INTO usage_daily VALUES ('2025-01-01', '_active', 'all', 1, 1)`);
      expect(await service.purgeExpired(now)).toBe(1);
      expect(await left()).toEqual(['edge', 'new']);
      expect(await daily()).toEqual(['2025-01-01 _active all 1 1']);
    });

    it('手机时间偏快的，按收到的时间算满 180 天就删', async () => {
      await insertUsage(ds!, [
        { who: 'fast', at: ago(174), received: ago(180, 1) },
        { who: 'ok', at: ago(174), received: ago(174) },
      ]);
      expect(await service.purgeExpired(now)).toBe(1);
      expect(await left()).toEqual(['ok']);
    });

    it('定时任务先汇总再删；没配密钥、关掉记录都照跑（它不看配置）', async () => {
      const old = new Date(Date.now() - 181 * 86_400_000);
      await insertUsage(ds!, [{ who: 'old', at: old, received: old }]);
      await service.nightly();
      expect(await left()).toEqual([]);
      expect(await daily(`name = '_active' AND platform = 'all'`)).toHaveLength(1);
    });

    it('汇总失败也照样删，记 ERROR，不抛错', async () => {
      const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
      vi.spyOn(service, 'rollup').mockRejectedValue(new Error('boom'));
      const old = new Date(Date.now() - 181 * 86_400_000);
      await insertUsage(ds!, [{ who: 'old', at: old, received: old }]);
      await service.nightly();
      expect(await left()).toEqual([]);
      expect(error).toHaveBeenCalledTimes(1);
    });

    it('删除失败记 ERROR，不抛错', async () => {
      const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
      vi.spyOn(service, 'purgeExpired').mockRejectedValue(new Error('boom'));
      await service.nightly();
      expect(error).toHaveBeenCalledTimes(1);
    });
  });
});
