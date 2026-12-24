import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../../auth/testing/test-db';
import { PluginRecord } from './entities/plugin-record.entity';
import { PluginDailyContent } from './entities/plugin-daily-content.entity';
// 文件不存在时 import 失败 → 整个文件标红 —— RED 条件
import { RecipeRecordsService, RecipeRecordError } from './recipe-records.service';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([PluginRecord, PluginDailyContent]);

describe.skipIf(!ds)('RecipeRecordsService', () => {
  let service: RecipeRecordsService;

  beforeEach(async () => {
    await ds!.query('TRUNCATE plugin_daily_content, plugin_records RESTART IDENTITY');
    service = new RecipeRecordsService(ds!);
  });

  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  // ----------------------------------------------------------------
  // 规格 plugin/storage「插件记录本」
  // ----------------------------------------------------------------

  describe('add() — 字段校验', () => {
    it('选项字段填了不存在的选项：写入失败，原因说明只能填哪几项', async () => {
      const book = service.bookFor('1', 'u-meal0001');
      const fields = [
        { key: 'f1', label: '餐次', type: 'choice' as const, options: ['早餐', '午餐', '晚餐', '加餐'] },
      ];

      await expect(
        book.add('2026-12-24', { f1: '夜宵' }, fields, 'zh'),
      ).rejects.toThrow(RecipeRecordError);

      await expect(
        book.add('2026-12-24', { f1: '夜宵' }, fields, 'zh'),
      ).rejects.toSatisfy((e: RecipeRecordError) => e.reason.includes('餐次'));

      // 表里没有任何记录
      expect(await book.count()).toBe(0);
    });

    it('选项字段填了合法选项：写入成功', async () => {
      const book = service.bookFor('1', 'u-meal0001');
      const fields = [
        { key: 'f1', label: '餐次', type: 'choice' as const, options: ['早餐', '午餐', '晚餐', '加餐'] },
      ];
      const rec = await book.add('2026-12-24', { f1: '早餐' }, fields, 'zh');
      expect(rec.data['f1']).toBe('早餐');
    });

    it('记录本满了（5000 条）：写入失败，提示先删旧记录', async () => {
      const book = service.bookFor('2', 'u-full0001');
      // 用 generate_series 一条 SQL 插入 5000 行
      await ds!.query(
        `INSERT INTO plugin_records (user_id, plugin_id, day, data)
         SELECT 2, 'u-full0001', '2026-12-24'::date + (gs % 30), '{"f1":"x"}'
         FROM generate_series(1, 5000) gs`,
      );
      expect(await book.count()).toBe(5000);

      const fields = [{ key: 'f1', label: '内容', type: 'text' as const }];
      await expect(
        book.add('2026-12-24', { f1: '第 5001 条' }, fields, 'zh'),
      ).rejects.toThrow(RecipeRecordError);

      await expect(
        book.add('2026-12-24', { f1: '第 5001 条' }, fields, 'zh'),
      ).rejects.toSatisfy((e: RecipeRecordError) => e.reason.includes('5000'));
    });
  });

  describe('add() — 其他插件隔离', () => {
    it('一个插件的记录本里不会出现另一个插件的记录', async () => {
      const bookA = service.bookFor('3', 'u-plug0001');
      const bookB = service.bookFor('3', 'u-plug0002');
      const fields = [{ key: 'f1', label: '内容', type: 'text' as const }];

      await bookA.add('2026-12-24', { f1: 'plugin-A 的记录' }, fields, 'zh');

      const recentB = await bookB.recent('2026-12-01', 50);
      expect(recentB).toHaveLength(0);
      expect(await bookB.count()).toBe(0);
    });
  });

  // ----------------------------------------------------------------
  // 规格 plugin/recipes「秘书的本事」：拿走几条
  // ----------------------------------------------------------------

  describe('removeMany()', () => {
    const fields = [{ key: 'f1', label: '内容', type: 'text' as const }];
    const texts = (records: Array<{ data: Record<string, unknown> }>) => records.map(r => r.data.f1);

    it('按给的顺序拿走，返回拿走的原文；重复的编号只算一次', async () => {
      const book = service.bookFor('6', 'u-inbox001');
      const a = await book.add('2026-12-23', { f1: '周五前交报销单' }, fields, 'zh');
      const b = await book.add('2026-12-24', { f1: '给妈妈买生日礼物' }, fields, 'zh');
      const c = await book.add('2026-12-24', { f1: '约牙医' }, fields, 'zh');
      expect(texts(await book.removeMany([b.id, a.id, b.id]))).toEqual(['给妈妈买生日礼物', '周五前交报销单']);
      expect((await book.recent('2026-12-01', 50)).map(r => r.id)).toEqual([c.id]);
    });

    it('Scenario 别人的编号拿不走：别的用户、别的插件的记录都还在；不是数字的编号当作没有', async () => {
      const mine = service.bookFor('6', 'u-inbox001');
      const otherUser = service.bookFor('7', 'u-inbox001');
      const otherPlugin = service.bookFor('6', 'u-inbox002');
      const x = await otherUser.add('2026-12-24', { f1: '别人的' }, fields, 'zh');
      const y = await otherPlugin.add('2026-12-24', { f1: '别的插件的' }, fields, 'zh');
      expect(await mine.removeMany([x.id, y.id, 'abc', '99999999999999999999999'])).toEqual([]);
      expect([await otherUser.count(), await otherPlugin.count()]).toEqual([1, 1]);
    });
  });

  // ----------------------------------------------------------------
  // 规格 plugin/storage「每日内容缓存」
  // ----------------------------------------------------------------

  describe('dailyContent() / saveDailyContent()', () => {
    it('改了提示词当天重写：hash 不同时返回 null，同 hash 时返回缓存内容', async () => {
      const book = service.bookFor('4', 'u-daily001');
      const day = '2026-12-24';
      const hash1 = 'a'.repeat(64);
      const hash2 = 'b'.repeat(64);

      // 用 hash1 存一条
      await book.saveDailyContent(day, hash1, '早上写的内容');

      // 同 hash 取到
      expect(await book.dailyContent(day, hash1)).toBe('早上写的内容');

      // hash 换成 hash2 后取不到（提示词改了）
      expect(await book.dailyContent(day, hash2)).toBeNull();

      // 用 hash2 存新内容（upsert）
      await book.saveDailyContent(day, hash2, '下午用新提示词写的内容');
      expect(await book.dailyContent(day, hash2)).toBe('下午用新提示词写的内容');
      // 旧 hash 再也取不到
      expect(await book.dailyContent(day, hash1)).toBeNull();
    });

    it('自己写好的内容：记住出到第几轮第几条；取的是不晚于这一天的最近一次；AI 写的不算', async () => {
      const book = service.bookFor('8', 'u-daily003');
      const hash = 'd'.repeat(64);
      expect(await book.lastPoolContent('2026-12-24')).toBeNull();
      const first = { day: '2026-12-22', round: 0, pos: 0, settingsHash: hash, body: '第一条' };
      await book.savePoolContent(first);
      await book.saveDailyContent('2026-12-23', hash, 'AI 写的');
      expect(await book.lastPoolContent('2026-12-24')).toEqual(first);
      expect(await book.lastPoolContent('2026-12-21')).toBeNull();

      // 同一天再存是更新；这一天改成 AI 写之后就不再算"出过一条"
      const second = { ...first, day: '2026-12-24', round: 1, pos: 2, body: '第三条' };
      await book.savePoolContent({ ...second, pos: 1 });
      await book.savePoolContent(second);
      expect(await book.lastPoolContent('2026-12-24')).toEqual(second);
      await book.saveDailyContent('2026-12-24', hash, 'AI 写的');
      expect(await book.lastPoolContent('2026-12-24')).toEqual(first);
    });

    it('前几天写过的内容：按范围取，新的在前；没写出来的那天不算', async () => {
      const book = service.bookFor('9', 'u-daily004');
      const hash = 'e'.repeat(64);
      for (const [day, body] of [['2026-12-16', '太早的'], ['2026-12-17', '甲'], ['2026-12-20', ''], ['2026-12-23', '乙'], ['2026-12-24', '今天的']]) {
        await book.saveDailyContent(day, hash, body);
      }
      expect(await book.dailyTexts('2026-12-17', '2026-12-24')).toEqual([{ day: '2026-12-23', text: '乙' }, { day: '2026-12-17', text: '甲' }]);
    });

    it('body 是空串时也能存取（写失败的占位符）', async () => {
      const book = service.bookFor('5', 'u-daily002');
      const hash = 'c'.repeat(64);
      await book.saveDailyContent('2026-12-24', hash, '');
      expect(await book.dailyContent('2026-12-24', hash)).toBe('');
    });
  });

  // ----------------------------------------------------------------
  // 规格 plugin/storage「卸载、删除和注销时清理」
  // ----------------------------------------------------------------

  describe('clear() — 卸载后再装是空的', () => {
    it('卸载后再装：记录本是空的，每日缓存也清空', async () => {
      const userId = '10';
      const pluginId = 'u-water001';
      const book = service.bookFor(userId, pluginId);
      const fields = [{ key: 'f1', label: '杯数', type: 'number' as const }];

      // 写入一条记录和一条每日缓存
      await book.add('2026-12-24', { f1: 3 }, fields, 'zh');
      await book.saveDailyContent('2026-12-24', 'h'.repeat(64), '今天喝了三杯水');
      expect(await book.count()).toBe(1);
      expect(await book.dailyContent('2026-12-24', 'h'.repeat(64))).toBe('今天喝了三杯水');

      // 卸载 → clear
      await service.clear(userId, pluginId);

      // 重新"安装"（即用同 userId + pluginId 再建一个 book）
      const bookAfter = service.bookFor(userId, pluginId);
      expect(await bookAfter.count()).toBe(0);
      expect(await bookAfter.dailyContent('2026-12-24', 'h'.repeat(64))).toBeNull();
    });

    it('clear 只清当前插件，其他插件和其他用户的数据不受影响', async () => {
      const fields = [{ key: 'f1', label: '值', type: 'text' as const }];
      // 同一用户另一个插件
      const bookOtherPlugin = service.bookFor('11', 'u-other011');
      await bookOtherPlugin.add('2026-12-24', { f1: '不应该被删' }, fields, 'zh');

      // 另一用户同名插件
      const bookOtherUser = service.bookFor('12', 'u-clear011');
      await bookOtherUser.add('2026-12-24', { f1: '也不应该被删' }, fields, 'zh');

      // 被 clear 的插件
      const bookTarget = service.bookFor('11', 'u-clear011');
      await bookTarget.add('2026-12-24', { f1: '要被删' }, fields, 'zh');

      await service.clear('11', 'u-clear011');

      expect(await bookTarget.count()).toBe(0);
      expect(await bookOtherPlugin.count()).toBe(1);  // 不动
      expect(await bookOtherUser.count()).toBe(1);    // 不动
    });

    it('在已传入的事务 manager 里执行（不自己开事务）', async () => {
      const fields = [{ key: 'f1', label: '值', type: 'text' as const }];
      const book = service.bookFor('13', 'u-txtest01');
      await book.add('2026-12-24', { f1: '事务内' }, fields, 'zh');

      // 在事务里 clear，然后故意回滚
      await expect(
        ds!.transaction(async (manager) => {
          await service.clear('13', 'u-txtest01', manager);
          throw new Error('故意回滚');
        }),
      ).rejects.toThrow('故意回滚');

      // 回滚后记录还在
      expect(await book.count()).toBe(1);
    });
  });

  // ----------------------------------------------------------------
  // remove() 返回值
  // ----------------------------------------------------------------

  describe('remove() — 返回值和跨用户隔离', () => {
    it('删存在的记录：返回 true，记录消失', async () => {
      const fields = [{ key: 'f1', label: '值', type: 'text' as const }];
      const book = service.bookFor('20', 'u-rmtest01');
      const rec = await book.add('2026-12-24', { f1: '要删的' }, fields, 'zh');
      const result = await book.remove(rec.id);
      expect(result).toBe(true);
      expect(await book.count()).toBe(0);
    });

    it('再次删同一条：返回 false', async () => {
      const fields = [{ key: 'f1', label: '值', type: 'text' as const }];
      const book = service.bookFor('21', 'u-rmtest02');
      const rec = await book.add('2026-12-24', { f1: '要删的' }, fields, 'zh');
      await book.remove(rec.id);
      const second = await book.remove(rec.id);
      expect(second).toBe(false);
    });

    it('通过另一个用户的 book 删同一条记录：返回 false，记录仍在', async () => {
      const fields = [{ key: 'f1', label: '值', type: 'text' as const }];
      const bookOwner = service.bookFor('22', 'u-rmtest03');
      const rec = await bookOwner.add('2026-12-24', { f1: '属于用户22' }, fields, 'zh');

      const bookOther = service.bookFor('23', 'u-rmtest03'); // 同插件，不同用户
      const result = await bookOther.remove(rec.id);
      expect(result).toBe(false);
      expect(await bookOwner.count()).toBe(1); // 记录未被删除
    });
  });
});
