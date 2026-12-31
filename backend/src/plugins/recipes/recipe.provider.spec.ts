// backend/src/plugins/recipes/recipe.provider.spec.ts
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DataSource } from 'typeorm';
import { Logger } from '@nestjs/common';
import { z } from 'zod';
import { AIMessage } from '@langchain/core/messages';
import { ChatAnthropic } from '@langchain/anthropic';
import { startFakeLlmServer } from '../../chat/testing/fake-llm-server';
import { validateChatCard, validatePage } from '../plugin-output';
import { validateProviders } from '../plugin-registry';
import {
  RecipeProvider, dailySettingsHash, shuffledOrder,
  type RecipeDeps,
} from './recipe.provider';
import { toPracticePlan } from './recipe-plan';
import type { RecipePackage, RecipeField } from './recipe-package';
import type { RecipeRecordBook, RecipeRecord } from './recipe-records.service';
import { RecipeRecordError, RecipeRecordsService } from './recipe-records.service';
import { createTestDataSource, destroyTestDataSource } from '../../testing/test-db';
import { PluginRecord } from './entities/plugin-record.entity';
import { PluginDailyContent } from './entities/plugin-daily-content.entity';
import { subDays } from './recipe-stats';
import type { PluginUserContext } from '../plugin.types';
import type { Language } from '../../i18n/language';
import { fullestPlan, PUSHUPS } from '../testing/pushups';

// 要真的连库的用例用它；本机没有库时这些用例跳过
const ds: DataSource | null = await createTestDataSource([PluginRecord, PluginDailyContent]);
afterAll(async () => { await destroyTestDataSource(ds); });

// ─── 内存记录本 ────────────────────────────────────────────────────────────────

class InMemoryRecordBook implements RecipeRecordBook {
  records: RecipeRecord[] = [];
  dailyMap = new Map<string, { body: string; hash: string }>();
  private nextId = 1;

  async add(_day: string, values: Record<string, unknown>, fields: RecipeField[], language: Language): Promise<RecipeRecord> {
    if (this.records.length >= 5000) throw new RecipeRecordError(language === 'zh' ? '记录本满了' : 'full');
    const hasVal = fields.some(f => values[f.key] !== undefined && values[f.key] !== null);
    if (!hasVal) throw new RecipeRecordError(language === 'zh' ? '至少填一个' : 'empty');
    const record: RecipeRecord = { id: String(this.nextId++), day: _day, data: { ...values }, createdAt: new Date() };
    this.records.unshift(record);
    return record;
  }

  async recent(fromDay: string, limit: number): Promise<RecipeRecord[]> {
    return this.records.filter(r => r.day >= fromDay).slice(0, limit);
  }

  async count(): Promise<number> { return this.records.length; }

  async get(id: string): Promise<RecipeRecord | null> {
    return this.records.find(r => r.id === id) ?? null;
  }

  async remove(id: string): Promise<boolean> {
    const idx = this.records.findIndex(r => r.id === id);
    if (idx === -1) return false;
    this.records.splice(idx, 1);
    return true;
  }

  async removeMany(ids: string[]): Promise<RecipeRecord[]> {
    const removed = [...new Set(ids)].flatMap(id => this.records.filter(r => r.id === id));
    this.records = this.records.filter(r => !removed.includes(r));
    return removed;
  }

  async dailyContent(day: string, hash: string): Promise<string | null> {
    const e = this.dailyMap.get(day);
    if (!e || e.hash !== hash) return null;
    return e.body;
  }

  async saveDailyContent(day: string, hash: string, body: string): Promise<void> {
    this.dailyMap.set(day, { body, hash });
  }

  async dailyTexts(fromDay: string, beforeDay: string): Promise<Array<{ day: string; text: string }>> {
    return [...this.dailyMap].map(([day, e]) => ({ day, text: e.body }))
      .filter(x => x.day >= fromDay && x.day < beforeDay && x.text !== '')
      .sort((a, b) => (a.day < b.day ? 1 : -1));
  }

  // 自己写好的内容都在连库的用例里测，这里用不到
  async lastPoolContent(): Promise<null> { return null; }
  async savePoolContent(): Promise<void> {}
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeBook(): InMemoryRecordBook { return new InMemoryRecordBook(); }

function makeRecordsDep(book: InMemoryRecordBook) {
  return {
    bookFor: vi.fn().mockReturnValue(book),
    clear: vi.fn().mockResolvedValue(undefined),
  };
}

function makeCredits(opts: { hasBalance?: boolean } = {}) {
  return {
    hasBalance: vi.fn().mockResolvedValue(opts.hasBalance ?? true),
    consume: vi.fn().mockResolvedValue(undefined),
  };
}

function makeModel(content: string, outputTokens?: number) {
  return {
    invoke: vi.fn().mockResolvedValue(
      new AIMessage({
        content,
        ...(outputTokens !== undefined
          ? { usage_metadata: { input_tokens: 5, output_tokens: outputTokens, total_tokens: 5 + outputTokens } }
          : {}),
      }),
    ),
  };
}

function makeCtx(overrides: Partial<PluginUserContext> = {}): PluginUserContext {
  return {
    userId: 'u1',
    timezone: 'Asia/Shanghai',
    language: 'zh',
    now: new Date('2026-12-23T10:00:00Z'), // CN = 2026-12-23 18:00
    ...overrides,
  };
}

// 最小合法插件包（喝水打卡）
const waterPkg: RecipePackage = {
  version: 1,
  language: 'zh',
  name: '喝水打卡',
  icon: { glyph: '水', color: '#2563EB' },
  intro: '记录每天喝水量',
  record: { fields: [{ key: 'f1', label: '杯数', type: 'number', unit: '杯' }] },
  abilities: [
    { action: 'add_record', when: '用户说喝了水时', example: '刚喝了两杯水' },
    { action: 'show_recent', when: '用户问最近喝水时' },
  ],
  page: { show: 'records' },
};

// 收集箱插件（建议任务）
const inboxPkg: RecipePackage = {
  version: 1,
  language: 'zh',
  name: '收集箱',
  icon: { glyph: '收', color: '#059669' },
  intro: '先记下，再变成建议任务',
  record: { fields: [{ key: 'f1', label: '内容', type: 'text' }] },
  abilities: [
    { action: 'suggest_tasks', when: '用户说整理收集箱时', prompt: '整理成可执行的任务', recentDays: 7 },
  ],
};

function makeProvider(pkg: RecipePackage, deps?: Partial<RecipeDeps>, book?: InMemoryRecordBook): [RecipeProvider, InMemoryRecordBook, ReturnType<typeof makeCredits>] {
  const b = book ?? makeBook();
  const credits = makeCredits();
  const model = makeModel('模型回复', 100);
  const provider = new RecipeProvider(
    'u-test0001',
    'u1',
    pkg,
    { records: makeRecordsDep(b) as any, credits, model, ...deps },
  );
  return [provider, b, credits];
}

// ─── dailySettingsHash / shuffledOrder ────────────────────────────────────────

describe('dailySettingsHash', () => {
  it('返回 64 个十六进制字符', () => {
    const h = dailySettingsHash({ source: 'pool', pool: ['a', 'b'], order: 'sequential' });
    expect(h).toMatch(/^[0-9a-f]{64}$/);
  });

  it('设置相同时哈希相同', () => {
    const d = { source: 'model' as const, prompt: 'xxx' };
    expect(dailySettingsHash(d)).toBe(dailySettingsHash(d));
  });

  it('设置不同时哈希不同', () => {
    expect(dailySettingsHash({ source: 'model' as const, prompt: 'a' })).not.toBe(
      dailySettingsHash({ source: 'model' as const, prompt: 'b' }),
    );
  });
});

describe('shuffledOrder：打乱时一轮的顺序', () => {
  it('每一轮每条正好出一次；连着两次不是同一条，两轮交界也是', () => {
    for (const size of [2, 3, 5, 100]) {
      const shown: number[] = [];
      for (let round = 0; round < 12; round++) {
        const order = shuffledOrder('u-abc12345', round, size);
        expect([...order].sort((x, y) => x - y)).toEqual(Array.from({ length: size }, (_, i) => i));
        shown.push(...order);
      }
      expect(shown.some((line, i) => i > 0 && line === shown[i - 1]), `${size} 条`).toBe(false);
    }
  });

  it('同样的编号和轮次每次算出来都一样；只有一条时一直是它', () => {
    expect(shuffledOrder('u-abc12345', 3, 10)).toEqual(shuffledOrder('u-abc12345', 3, 10));
    expect(shuffledOrder('u-abc12345', 40, 1)).toEqual([0]);
  });

  it('不同的轮次顺序不一样', () => {
    expect(new Set([0, 1, 2, 3].map(r => shuffledOrder('u-abc12345', r, 20).join())).size).toBe(4);
  });
});

// ─── manifest & isAvailableTo ─────────────────────────────────────────────────

describe('RecipeProvider: manifest & isAvailableTo', () => {
  it('manifest.id = id', () => {
    const [p] = makeProvider(waterPkg);
    expect(p.manifest.id).toBe('u-test0001');
  });

  it('isAvailableTo 自己 → true', () => {
    const [p] = makeProvider(waterPkg);
    expect(p.isAvailableTo({ userId: 'u1', language: 'zh' })).toBe(true);
  });

  it('isAvailableTo 其他人 → false', () => {
    const [p] = makeProvider(waterPkg);
    expect(p.isAvailableTo({ userId: 'u2', language: 'zh' })).toBe(false);
  });

  it('capabilities 数量等于 abilities 数量', () => {
    const [p] = makeProvider(waterPkg);
    expect(p.capabilities).toHaveLength(waterPkg.abilities.length);
  });

  it('add_record changesData = true', () => {
    const [p] = makeProvider(waterPkg);
    const cap = p.capabilities.find(c => c.name === 'add_record')!;
    expect(cap.changesData).toBe(true);
  });

  it('show_recent changesData = false', () => {
    const [p] = makeProvider(waterPkg);
    const cap = p.capabilities.find(c => c.name === 'show_recent')!;
    expect(cap.changesData).toBe(false);
  });
});

// ─── Scenario: 记一条 ─────────────────────────────────────────────────────────

describe('Scenario: 记一条', () => {
  it('调用后记录本多一条，result 有 saved 字段', async () => {
    const [p, book] = makeProvider(waterPkg);
    const cap = p.capabilities.find(c => c.name === 'add_record')!;
    const ctx = makeCtx();
    const { result } = await cap.invoke(ctx, { f1: 2 });

    expect(book.records).toHaveLength(1);
    expect(book.records[0].day).toBe('2026-12-23');
    expect(book.records[0].data['f1']).toBe(2);
    expect((result as any).saved).toBeDefined();
    expect((result as any).saved.values['杯数']).toBe(2);
  });

  it('返回的卡片包含记录内容且通过 validateChatCard', async () => {
    const [p] = makeProvider(waterPkg);
    const cap = p.capabilities.find(c => c.name === 'add_record')!;
    const { card } = await cap.invoke(makeCtx(), { f1: 3 });

    expect(card).toBeDefined();
    const validated = validateChatCard(card);
    const textBlock = validated.blocks.find(b => b.type === 'text') as any;
    expect(textBlock.text).toContain('杯数');
    expect(textBlock.text).toContain('3');
  });

  it('RecipeRecordError → result.error（无卡片）', async () => {
    const [p] = makeProvider(waterPkg);
    const cap = p.capabilities.find(c => c.name === 'add_record')!;
    // 不传任何字段值 → book.add 抛 RecipeRecordError
    const { result, card } = await cap.invoke(makeCtx(), {});
    expect((result as any).error).toBeDefined();
    expect(card).toBeUndefined();
  });

  it('补记 3 天前：记在那一天', async () => {
    const [p, book] = makeProvider(waterPkg);
    const cap = p.capabilities.find(c => c.name === 'add_record')!;
    const { result } = await cap.invoke(makeCtx(), { f1: 1, date: '2026-12-20' });
    expect((result as any).saved.day).toBe('2026-12-20');
    expect(book.records[0].day).toBe('2026-12-20');
  });

  it('日期是明天、31 天前或格式不对：不写入，返回日期错误', async () => {
    for (const date of ['2026-12-24', '2026-11-22', '12-20']) {
      const [p, book] = makeProvider(waterPkg);
      const cap = p.capabilities.find(c => c.name === 'add_record')!;
      const { result, card } = await cap.invoke(makeCtx(), { f1: 1, date });
      expect((result as any).error, date).toBe('日期只能是今天或之前 30 天内');
      expect(card).toBeUndefined();
      expect(book.records).toHaveLength(0);
    }
  });

  it('工具参数说明跟插件包语言走：英文插件的 date 说明里没有汉字', () => {
    const enPkg: RecipePackage = {
      ...waterPkg, language: 'en', name: 'Water', icon: { glyph: 'W', color: '#2563EB' }, intro: 'Water log',
      record: { fields: [{ key: 'f1', label: 'Cups', type: 'number', unit: 'cups' }] },
      abilities: [{ action: 'add_record', when: 'When the user drinks water' }],
    };
    const [p] = makeProvider(enPkg);
    const schema = p.capabilities[0].schema as z.ZodObject<Record<string, z.ZodTypeAny>>;
    expect(schema.shape.date.description).not.toMatch(/[一-鿿]/);
  });
});

// ─── Scenario: 看最近 ─────────────────────────────────────────────────────────

describe('Scenario: 看最近', () => {
  it('返回 days 数组含每天杯数合计', async () => {
    const [p, book] = makeProvider(waterPkg);
    const cap = p.capabilities.find(c => c.name === 'show_recent')!;

    await book.add('2026-12-23', { f1: 2 }, waterPkg.record!.fields, 'zh');
    await book.add('2026-12-23', { f1: 3 }, waterPkg.record!.fields, 'zh');
    await book.add('2026-12-22', { f1: 1 }, waterPkg.record!.fields, 'zh');

    const { result } = await cap.invoke(makeCtx(), { days: 7 });
    const days = (result as any).days as Array<{ day: string; count: number; sums: Record<string, number> }>;

    const dec23 = days.find(d => d.day === '2026-12-23')!;
    expect(dec23.count).toBe(2);
    expect(dec23.sums['杯数']).toBe(5);

    const dec22 = days.find(d => d.day === '2026-12-22')!;
    expect(dec22.count).toBe(1);
    expect(dec22.sums['杯数']).toBe(1);
  });

  it('卡片通过 validateChatCard', async () => {
    const [p, book] = makeProvider(waterPkg);
    const cap = p.capabilities.find(c => c.name === 'show_recent')!;
    await book.add('2026-12-23', { f1: 2 }, waterPkg.record!.fields, 'zh');
    const { card } = await cap.invoke(makeCtx(), {});
    expect(() => validateChatCard(card)).not.toThrow();
  });

  it('这几天没有记录时卡片含 recipe.recent.none 文字', async () => {
    const [p] = makeProvider(waterPkg);
    const cap = p.capabilities.find(c => c.name === 'show_recent')!;
    const { card } = await cap.invoke(makeCtx(), {});
    const validated = validateChatCard(card);
    const textBlock = validated.blocks.find(b => b.type === 'text') as any;
    expect(textBlock.text).toContain('这几天没有记录');
  });
});

describe('看最近：数字怎么算', () => {
  const recentOf = (p: RecipeProvider, args: Record<string, unknown> = {}) =>
    p.capabilities.find(c => c.name === 'show_recent')!.invoke(makeCtx(), args) as Promise<{ result: any; card: any }>;

  it('Scenario 只看最近一次的数字不加起来：给当天最后一次，也没有总数', async () => {
    const weightPkg: RecipePackage = {
      ...waterPkg, name: '体重记录',
      record: { fields: [{ key: 'f1', label: '体重', type: 'number', unit: '公斤', agg: 'latest' }] },
    };
    const [p, book] = makeProvider(weightPkg);
    await book.add('2026-12-22', { f1: 62.5 }, weightPkg.record!.fields, 'zh');   // 昨天早上
    await book.add('2026-12-22', { f1: 63 }, weightPkg.record!.fields, 'zh');     // 昨天晚上
    const { result, card } = await recentOf(p);
    expect(result.days).toEqual([{ day: '2026-12-22', count: 2, latest: { 体重: 63 } }]);
    expect(result.totals).toBeUndefined();
    expect(card.blocks[0]).toMatchObject({ type: 'chart', kind: 'line', value: '63', points: [{ day: '2026-12-22', value: 63 }] });
  });

  it('加起来的给每天合计和这几天的总数；没填这个数字的那天不写它；小数相加不带尾巴', async () => {
    const pkg: RecipePackage = { ...waterPkg, record: { fields: [
      { key: 'f1', label: '金额', type: 'number', unit: '元', agg: 'sum' }, { key: 'f2', label: '备注', type: 'text' },
    ] } };
    const [p, book] = makeProvider(pkg);
    await book.add('2026-12-21', { f2: '只写了备注' }, pkg.record!.fields, 'zh');
    await book.add('2026-12-22', { f1: 12.9 }, pkg.record!.fields, 'zh');
    await book.add('2026-12-22', { f1: 8.8 }, pkg.record!.fields, 'zh');
    const { result } = await recentOf(p);
    expect(result.days).toEqual([
      { day: '2026-12-22', count: 2, sums: { 金额: 21.7 } },
      { day: '2026-12-21', count: 1, sums: {} },
    ]);
    expect(result.totals).toEqual({ 金额: 21.7 });
  });

  it('既有加起来的、又有只看最近一次的：卡片按字段顺序放图，总数里只有加起来的；当天最后一条没称体重时用上一条的', async () => {
    const pkg: RecipePackage = { ...waterPkg, record: { fields: [
      { key: 'f1', label: '体重', type: 'number', unit: '公斤', agg: 'latest' }, { key: 'f2', label: '杯数', type: 'number', unit: '杯' },
    ] } };
    const [p, book] = makeProvider(pkg);
    await book.add('2026-12-22', { f1: 62.5, f2: 2 }, pkg.record!.fields, 'zh');
    await book.add('2026-12-22', { f2: 3 }, pkg.record!.fields, 'zh');
    const { result, card } = await recentOf(p);
    expect(result.days).toEqual([{ day: '2026-12-22', count: 2, sums: { 杯数: 5 }, latest: { 体重: 62.5 } }]);
    expect(result.totals).toEqual({ 杯数: 5 });
    expect(card.blocks.slice(0, 2).map((b: any) => [b.kind, b.title, b.value])).toEqual([['line', '体重', '62.5'], ['bar', '杯数', '5']]);
  });

  it('写明从哪天到哪天，另给从周一算起的条数和合计：问"这周"时和每日卡片是同一个算法', async () => {
    // makeCtx 的今天是 2026-12-23（周三），周一是 12-21
    const [p, book] = makeProvider(waterPkg);
    for (const [day, n] of [['2026-12-13', 7], ['2026-12-14', 1], ['2026-12-20', 10], ['2026-12-21', 3], ['2026-12-23', 2]] as const) {
      await book.add(day, { f1: n }, waterPkg.record!.fields, 'zh');
    }
    const weeks = {
      thisWeek: { from: '2026-12-21', to: '2026-12-23', count: 2, totals: { 杯数: 5 } },
      lastWeek: { from: '2026-12-14', to: '2026-12-20', count: 2, totals: { 杯数: 11 } },
    };
    expect((await recentOf(p)).result).toMatchObject({ from: '2026-12-17', to: '2026-12-23', totals: { 杯数: 15 }, ...weeks });
    const { result } = await recentOf(p, { days: 1 });
    expect(result).toMatchObject({ from: '2026-12-23', to: '2026-12-23', totals: { 杯数: 2 }, ...weeks });
    expect(result.records).toHaveLength(1);
  });

  it('英文单位和数字之间空一格', async () => {
    const pkg: RecipePackage = { ...waterPkg, record: { fields: [{ key: 'f1', label: '体重', type: 'number', unit: 'kg' }] } };
    const [p, book] = makeProvider(pkg);
    await book.add('2026-12-23', { f1: 62.5 }, pkg.record!.fields, 'zh');
    const { card } = await p.capabilities.find(c => c.name === 'add_record')!.invoke(makeCtx(), { f1: 62.5 }) as { card: any };
    expect(card.blocks[0].text).toBe('已记下：体重 62.5 kg');
  });

  const more = { type: 'text', text: '点"打开插件"看全部' };

  it('Scenario 问最近情况时给图：和打开插件看到的一样，不逐天列；结果写明图在下面、不用逐天复述', async () => {
    const [p, book] = makeProvider(waterPkg);
    for (let d = 10; d <= 23; d++) await book.add(`2026-12-${d}`, { f1: d % 4 }, waterPkg.record!.fields, 'zh');
    const { result, card } = await recentOf(p);
    const onPage = (await p.getPage(makeCtx(), 'home')).blocks.find(b => b.type === 'chart');
    expect(card.blocks).toEqual([onPage, more]);
    expect(result.note).toBe('走势图已经在回复下方的卡片上，用户看得到。chart 是图上写的字：说到最近一次、平均、连续几天时用它的数；用户问的是别的几天时，用 days、thisWeek、lastWeek 的。直接回答用户问的，不用逐天复述，也不要用文字画图；图上没有的内容（比如备注）用户问到照常说');
  });

  describe('秘书拿得到图上写的字：说的和图对得上', () => {
    const checkinPkg: RecipePackage = { ...waterPkg, record: { fields: [{ key: 'f1', label: '完成', type: 'boolean' }] } };
    const weightPkg: RecipePackage = { ...waterPkg, record: { fields: [{ key: 'f1', label: '体重', type: 'number', unit: '公斤', agg: 'latest' }] } };

    it('Scenario 问连续几天：只查了 7 天，也知道已经连着 23 天', async () => {
      const [p, book] = makeProvider(checkinPkg);
      for (let n = 23; n >= 1; n--) await book.add(subDays('2026-12-23', n), { f1: true }, checkinPkg.record!.fields, 'zh');
      const { result, card } = await recentOf(p);
      expect(result.days).toHaveLength(6);
      expect(card.blocks[0]).toMatchObject({ value: '23', suffix: '天连续' });
      expect(result.chart).toEqual(['23 天连续，最近 5 周做了 23 天']);
    });

    it('Scenario 好几天没记再问：这几天是空的，也说得出最近一次是多少', async () => {
      const [p, book] = makeProvider(weightPkg);
      await book.add('2026-12-01', { f1: 64 }, weightPkg.record!.fields, 'zh');
      await book.add('2026-12-12', { f1: 62.4 }, weightPkg.record!.fields, 'zh');
      const { result } = await recentOf(p);
      expect(result.days).toEqual([]);
      expect(result.chart).toEqual(['62.4 公斤，12-12，比 12-01 少了 1.6 公斤']);
    });

    it('有几张图时每一条写明是哪一项；英文插件用英文的标点', async () => {
      const fields: RecipePackage['record'] = { fields: [
        { key: 'f1', label: 'Weight', type: 'number', unit: 'kg', agg: 'latest' }, { key: 'f2', label: 'Water', type: 'number', unit: 'cups' },
      ] };
      const [p, book] = makeProvider({ ...waterPkg, language: 'en', record: fields });
      await book.add('2026-12-22', { f1: 62.5, f2: 4 }, fields!.fields, 'en');
      const { result } = await p.capabilities.find(c => c.name === 'show_recent')!.invoke(makeCtx({ language: 'en' }), {}) as { result: any };
      expect(result.chart).toEqual(['Weight: 62.5 kg; 12-22. Record one more day to draw a line', 'Water: 4 cups a day; Last 14 days: 4 cups. Days saved: 1']);
      expect(result.note).toContain('"Here\'s your chart."');
    });

    it('能画图的插件这次没有数可画：告诉秘书下面没有图，免得它说有', async () => {
      const [p] = makeProvider(waterPkg);
      const { result, card } = await recentOf(p);
      expect(card.blocks.map((b: any) => b.type)).toEqual(['text']);
      expect(result).not.toHaveProperty('chart');
      expect(result.note).toBe('这几天没有数可画，回复下方没有图，不要说有图');
    });
  });

  it('Scenario 问得比平时画的久：图画到问的那么多天；问得少时照平时画', async () => {
    const [p, book] = makeProvider(waterPkg);
    await book.add('2026-12-01', { f1: 3 }, waterPkg.record!.fields, 'zh');
    await book.add('2026-12-20', { f1: 5 }, waterPkg.record!.fields, 'zh');
    expect((await recentOf(p, { days: 23 })).card.blocks[0]).toMatchObject({ from: '2026-12-01', note: '最近 23 天一共 8 杯，记了 2 天' });
    expect((await recentOf(p, { days: 1 })).card.blocks[0]).toMatchObject({ from: '2026-12-10', note: '最近 14 天一共 5 杯，记了 1 天' });
  });

  it('问的那几天没记、图里别的日子有数时，也给图，不说这几天没有记录', async () => {
    const [p, book] = makeProvider(waterPkg);
    await book.add('2026-12-12', { f1: 5 }, waterPkg.record!.fields, 'zh');
    const { result, card } = await recentOf(p, { days: 3 });
    expect(result.days).toEqual([]);
    expect(card.blocks.map((b: any) => b.type)).toEqual(['chart', 'text']);
    expect(card.blocks[1]).toEqual(more);
  });

  it('图多取了一年的记录，也不混进这几天的数里', async () => {
    const pkg: RecipePackage = { ...waterPkg, record: { fields: [waterPkg.record!.fields[0], { key: 'f2', label: '完成', type: 'boolean' }] } };
    const [p, book] = makeProvider(pkg);
    for (const day of ['2026-03-01', '2026-12-10', '2026-12-22']) await book.add(day, { f1: 2, f2: true }, pkg.record!.fields, 'zh');
    const { result } = await recentOf(p);
    expect(result).toMatchObject({ totals: { 杯数: 2 }, thisWeek: { count: 1 }, lastWeek: { count: 0 } });
    expect(result.records).toHaveLength(1);
  });

  it('Scenario 没有能画的内容：照旧每天一行，最多 7 行，结果不说有图', async () => {
    const notes: RecipePackage = { ...waterPkg, record: { fields: [{ key: 'f1', label: '内容', type: 'text' }] } };
    const [p, book] = makeProvider(notes);
    for (let d = 10; d <= 23; d++) await book.add(`2026-12-${d}`, { f1: '一件事' }, notes.record!.fields, 'zh');
    const { result, card } = await recentOf(p, { days: 31 });
    expect(result.days).toHaveLength(14);
    expect(card.blocks[0].items).toHaveLength(7);
    expect(card.blocks[0].items[0]).toEqual({ title: '12-23', body: '1 条' });
    expect(card.blocks[1]).toEqual(more);
    expect(result).not.toHaveProperty('note');
  });
});

describe.skipIf(!ds)('看最近（真的连库）', () => {
  it('Scenario 记得多的时候合计也是全的：60 条都算进合计，列出来的最多 50 条', async () => {
    await ds!.query('TRUNCATE plugin_records RESTART IDENTITY');
    await ds!.query(
      `INSERT INTO plugin_records (user_id, plugin_id, day, data)
       SELECT 1, 'u-test0001', '2026-12-22'::date - (i % 3), '{"f1": 1}' FROM generate_series(1, 60) i`,
    );
    const p = new RecipeProvider('u-test0001', '1', waterPkg, {
      records: new RecipeRecordsService(ds!), credits: makeCredits(), model: makeModel(''),
    } as unknown as RecipeDeps);
    const { result } = await p.capabilities.find(c => c.name === 'show_recent')!.invoke(makeCtx({ userId: '1' }), {}) as { result: any };
    expect(result.totals).toEqual({ 杯数: 60 });
    expect(result.days.map((d: any) => [d.day, d.count, d.sums])).toEqual([
      ['2026-12-22', 20, { 杯数: 20 }], ['2026-12-21', 20, { 杯数: 20 }], ['2026-12-20', 20, { 杯数: 20 }],
    ]);
    expect(result.records).toHaveLength(50);
  });
});

// ─── Scenario: 建议任务不写任务 ───────────────────────────────────────────────

describe('Scenario: 建议任务不写任务', () => {
  it('返回 3 条建议且 changesData = false', async () => {
    const suggestions = [
      { title: '买菜', date: '2026-12-24' },
      { title: '整理书架' },
      { title: '回邮件' },
    ];
    const model = makeModel(JSON.stringify(suggestions), 150);
    const [p] = makeProvider(inboxPkg, { model } as any);
    const cap = p.capabilities.find(c => c.name === 'suggest_tasks')!;

    expect(cap.changesData).toBe(false);

    const { result } = await cap.invoke(makeCtx(), { material: '收集箱内容' });
    expect((result as any).suggestions).toHaveLength(3);
    // 秘书下一轮只看得到自己写过的文字，所以要它把建议写进回复里，先问再建
    expect((result as any).note).toBe('在回复里带序号把这几条逐条列出来（一条一行），问用户要建哪几条、什么时候做；用户同意后再用 create_task 建');
  });

  it('一次最多列 10 条：模型多给的、存着还没轮到的、用户当场说了一大串的，都写明可能还有没列的，让秘书告诉用户', async () => {
    const items = (n: number) => Array.from({ length: n }, (_, i) => ({ title: `第 ${i + 1} 件事` }));
    const more = '可能还有没列的，告诉用户处理完这几条再整理一次';
    const plan = async (given: number, stored: number, material?: string) => {
      const [p, book] = makeProvider(inboxPkg, { model: makeModel(JSON.stringify(items(given)), 150) } as any);
      for (let i = 0; i < stored; i++) await book.add('2026-12-23', { f1: `第 ${i + 1} 件事` }, inboxPkg.record!.fields, 'zh');
      const cap = p.capabilities.find(c => c.name === 'suggest_tasks')!;
      expect(cap.schema.safeParse({}).success, '存着的会自动带上，可以不填 material').toBe(true);
      return (await cap.invoke(makeCtx(), material === undefined ? {} : { material }) as { result: any }).result;
    };
    const tooMany = await plan(13, 0);
    expect(tooMany.suggestions).toHaveLength(10);
    expect(tooMany.note).toContain(more);
    expect((await plan(10, 12)).note).toContain(more);
    expect((await plan(10, 0, '十五件事……')).note).toContain(more);
    expect((await plan(10, 10)).note).not.toContain(more);
    expect((await plan(3, 0, '三件事')).note).not.toContain(more);
    expect((await plan(3, 3)).note).not.toContain(more);
  });

  it('不附卡片：建议写在秘书的回复里', async () => {
    const model = makeModel(JSON.stringify([{ title: '完成报告', date: '2026-12-24', durationMin: 60 }]), 100);
    const [p] = makeProvider(inboxPkg, { model } as any);
    const cap = p.capabilities.find(c => c.name === 'suggest_tasks')!;
    const { result, card } = await cap.invoke(makeCtx(), { material: '测试' });
    expect((result as any).suggestions).toEqual([{ title: '完成报告', date: '2026-12-24', durationMin: 60 }]);
    expect(card).toBeUndefined();
  });

  it('没有合格建议时返回空数组和 none 提示', async () => {
    const model = makeModel('这里没有 JSON 数组', 20);
    const [p] = makeProvider(inboxPkg, { model } as any);
    const cap = p.capabilities.find(c => c.name === 'suggest_tasks')!;
    const { result, card } = await cap.invoke(makeCtx(), { material: '测试' });
    expect((result as any).suggestions).toHaveLength(0);
    expect(card).toBeUndefined(); // 没有建议时无卡片
  });
});

// ─── 超时后晚到的回复 ─────────────────────────────────────────────────────────

describe('超时后晚到的回复不扣点', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  const shortTimeout = () => {
    const real = AbortSignal.timeout.bind(AbortSignal);
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => real(100));
  };
  const writePkg: RecipePackage = {
    ...inboxPkg,
    abilities: [{ action: 'ask_model', when: '用户说写总结时', prompt: '写一段总结' }],
  };
  const runWrite = async (model: RecipeDeps['model']) => {
    const [p, , credits] = makeProvider(writePkg, { model });
    const cap = p.capabilities.find(c => c.delivers)!;
    const { result } = await cap.invoke(makeCtx(), { material: '材料' });
    return { result: result as { error?: string; text?: string }, credits };
  };

  it('超时之后模型调用才返回：按没写出来处理', async () => {
    shortTimeout();
    const late = { invoke: vi.fn(() => new Promise(r => setTimeout(() => r(new AIMessage('晚到的回复')), 300))) };
    const { result, credits } = await runWrite(late as never);
    expect(result.error).toBeTruthy();
    expect(credits.consume).not.toHaveBeenCalled();
  });

  // Claude 流式读到一半被超时取消时，模型库不抛错，把半截回复当成功返回
  it('Claude 写到一半超时：半截回复不算数', async () => {
    shortTimeout();
    const server = await startFakeLlmServer((_body, res) => {
      const send = (type: string, data: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      send('message_start', { message: { id: 'm1', type: 'message', role: 'assistant', model: 'claude-sonnet-4-6', content: [], usage: { input_tokens: 1, output_tokens: 1 } } });
      send('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
      send('content_block_delta', { index: 0, delta: { type: 'text_delta', text: '半句' } });
    });
    try {
      const model = new ChatAnthropic({ apiKey: 'test-key', model: 'claude-sonnet-4-6', streaming: true, anthropicApiUrl: server.url });
      const { result, credits } = await runWrite(model);
      expect(result.error).toBeTruthy();
      expect(credits.consume).not.toHaveBeenCalled();
    } finally {
      server.close();
    }
  });
});

// ─── 收集箱：列出还存着的、拿走几条 ──────────────────────────────────────────

describe('自动多的两项能力', () => {
  const namesOf = (pkg: RecipePackage) => makeProvider(pkg)[0].capabilities.map(c => c.name);
  const add = { action: 'add_record' as const, when: '用户说先记下来时' };
  const recent = { action: 'show_recent' as const, when: '用户问最近记了什么时' };

  it('同时有记录本和建议任务时才有；加上三项本事正好五项，通过登记检查', () => {
    const full: RecipePackage = { ...inboxPkg, abilities: [add, recent, inboxPkg.abilities[0]] };
    expect(namesOf(full)).toEqual(['add_record', 'show_recent', 'suggest_tasks', 'list_records', 'remove_records']);
    expect(() => validateProviders([makeProvider(full)[0]])).not.toThrow();
    expect(namesOf(waterPkg)).toEqual(['add_record', 'show_recent']);
    expect(namesOf({ ...inboxPkg, record: undefined })).toEqual(['suggest_tasks']);
  });

  it('列出只读，拿走算改动了数据', () => {
    const [p] = makeProvider(inboxPkg);
    const changes = Object.fromEntries(p.capabilities.map(c => [c.name, c.changesData]));
    expect(changes).toEqual({ suggest_tasks: false, list_records: false, remove_records: true });
  });

  it('一次最多拿走 20 条，至少 1 条', () => {
    const [p] = makeProvider(inboxPkg);
    const { schema } = p.capabilities.find(c => c.name === 'remove_records')!;
    const ids = (n: number) => ({ ids: Array.from({ length: n }, (_, i) => String(i)) });
    expect([0, 1, 20, 21].map(n => schema.safeParse(ids(n)).success)).toEqual([false, true, true, false]);
  });

  it('拿走很多条很长的内容时，卡片照样合格，每一条都在；一条一行', async () => {
    const [p, book] = makeProvider(inboxPkg);
    for (let i = 0; i < 20; i++) await book.add('2026-12-23', { f1: `${i}`.padEnd(200, '长') }, inboxPkg.record!.fields, 'zh');
    const { card } = await p.capabilities.find(c => c.name === 'remove_records')!.invoke(makeCtx(), { ids: book.records.map(r => r.id) });
    expect(book.records).toHaveLength(0);
    const lines = validateChatCard(card).blocks.flatMap(b => (b as any).text.split('\n'));
    expect(lines[0]).toBe('已拿走：');
    expect(lines.slice(1).map((l: string) => l.slice(-200))).toEqual(Array.from({ length: 20 }, (_, i) => `${19 - i}`.padEnd(200, '长')));
  });

  it('六项都写满、一次拿走 20 条：已经删掉了，不能因为卡片放不下报没办成；卡片上截短，结果里是全文', async () => {
    const fields: RecipeField[] = Array.from({ length: 6 }, (_, i) => ({ key: `f${i + 1}`, label: `第${i + 1}项`, type: 'text' }));
    const [p, book] = makeProvider({ ...inboxPkg, record: { fields } });
    const full = Object.fromEntries(fields.map(f => [f.key, '长'.repeat(200)]));
    for (let i = 0; i < 20; i++) await book.add('2026-12-23', full, fields, 'zh');
    const { result, card } = await p.capabilities.find(c => c.name === 'remove_records')!.invoke(makeCtx(), { ids: book.records.map(r => r.id) });
    expect(book.records).toHaveLength(0);
    expect((result as any).removed).toHaveLength(20);
    expect((result as any).removed[0].values).toEqual(Object.fromEntries(fields.map(f => [f.label, '长'.repeat(200)])));
    const lines = validateChatCard(card).blocks.flatMap(b => (b as any).text.split('\n')).slice(1);
    expect(lines).toHaveLength(20);
    expect(lines.every(l => l.startsWith('第1项 长长') && l.endsWith('…'))).toBe(true);
  });

  it('截短的地方正好是一个 emoji：不留下半个，不然这条回复存不进聊天记录', async () => {
    const fields: RecipeField[] = ['a', 'b', 'c'].map((label, i) => ({ key: `f${i + 1}`, label, type: 'text' }));
    const [p, book] = makeProvider({ ...inboxPkg, record: { fields } });
    for (const pad of ['', '长']) {
      const { id } = await book.add('2026-12-23', { f1: `${pad}${'💧'.repeat(99)}`, f2: '💧'.repeat(100), f3: '💧'.repeat(100) }, fields, 'zh');
      const { card } = await p.capabilities.find(c => c.name === 'remove_records')!.invoke(makeCtx(), { ids: [id] });
      expect((card as any).blocks[0].text).toMatch(/…$/);
      expect(JSON.stringify(card)).not.toMatch(/\\ud[89a-f]/i);
    }
  });
});

describe.skipIf(!ds)('收集箱（真的连库）', () => {
  const setup = async () => {
    await ds!.query('TRUNCATE plugin_records RESTART IDENTITY');
    const records = new RecipeRecordsService(ds!);
    const p = new RecipeProvider('u-inbox001', '1', inboxPkg, {
      records, credits: makeCredits(), model: makeModel(''),
    } as unknown as RecipeDeps);
    const call = (name: string, args: Record<string, unknown> = {}) =>
      p.capabilities.find(c => c.name === name)!.invoke(makeCtx({ userId: '1' }), args) as Promise<{ result: any; card?: any }>;
    const book = records.bookFor('1', 'u-inbox001');
    const save = (text: string) => book.add('2026-12-23', { f1: text }, inboxPkg.record!.fields, 'zh');
    return { records, call, book, save };
  };

  it('Scenario 问还有什么没安排：列出还存着的和编号，新的在前，不改动任何东西', async () => {
    const { call, book, save } = await setup();
    await save('周五前交报销单');
    await save('给妈妈买生日礼物');
    const { result, card } = await call('list_records');
    expect(result).toEqual({ total: 2, records: [
      { id: '2', day: '2026-12-23', values: { 内容: '给妈妈买生日礼物' } },
      { id: '1', day: '2026-12-23', values: { 内容: '周五前交报销单' } },
    ] });
    expect(card).toBeUndefined();
    expect(await book.count()).toBe(2);
  });

  it('Scenario 拿走建成任务的几条：收集箱空了，卡片列出这两条的原文', async () => {
    const { call, book, save } = await setup();
    const a = await save('周五前交报销单');
    const b = await save('给妈妈买生日礼物');
    const { result, card } = await call('remove_records', { ids: [a.id, b.id] });
    expect(await book.count()).toBe(0);
    expect(result.removed.map((r: any) => r.values)).toEqual([{ 内容: '周五前交报销单' }, { 内容: '给妈妈买生日礼物' }]);
    expect(result).not.toHaveProperty('notFound');
    expect(card.title).toBe('收集箱');
    expect(card.blocks).toEqual([{ type: 'text', text: '已拿走：\n周五前交报销单\n给妈妈买生日礼物' }]);
  });

  it('Scenario 别人的编号拿不走：结果说明没找到，其余照常拿走；一条都没找到时算没办成', async () => {
    const { records, call, book, save } = await setup();
    const mine = await save('约牙医');
    const others = await records.bookFor('2', 'u-inbox001').add('2026-12-23', { f1: '别人的' }, inboxPkg.record!.fields, 'zh');
    const part = await call('remove_records', { ids: [mine.id, others.id] });
    expect(part.result.notFound).toEqual([others.id]);
    expect(part.result.note).toContain('没找到');
    expect(await book.count()).toBe(0);
    const none = await call('remove_records', { ids: [others.id] });
    expect(none).toEqual({ result: { error: '没找到这几条，先用 list_records 看看还存着哪些' } });
    expect(await records.bookFor('2', 'u-inbox001').count()).toBe(1);
  });
});

// ─── 让模型写：全文在卡片上，能复制 ──────────────────────────────────────────

describe('Scenario 写好的内容不重复一遍', () => {
  const weeklyReport: RecipePackage = {
    version: 1, language: 'zh', name: '周报助手', icon: { glyph: '周', color: '#059669' }, intro: '写周报',
    abilities: [{ action: 'ask_model', when: '用户要写周报时', example: '帮我把这周写成周报', prompt: '写成三段' }],
  };
  const write = async (language: Language) => {
    const [p] = makeProvider(weeklyReport, { model: makeModel('本周完成：登录页改版', 100) } as any);
    return p.capabilities[0].invoke(makeCtx({ language }), { material: '改了登录页' });
  };

  it('卡片上是全文、能复制；交给秘书的结果写明只回一句话、不要重复全文', async () => {
    const { result, card } = await write('zh');
    expect(card).toEqual({ title: '周报助手', blocks: [{ type: 'text', text: '本周完成：登录页改版', copyable: true }] });
    expect(result).toEqual({
      text: '本周完成：登录页改版',
      note: '全文已经在回复下方的卡片上，用户看得到。你只回一句话（比如"写好了"），不要重复全文',
    });
  });

  it('写出来是空的：算没写出来，不出空卡片，不扣点', async () => {
    const credits = makeCredits();
    const [p] = makeProvider(weeklyReport, { model: makeModel(' \n ', 100), credits } as any);
    expect(await p.capabilities[0].invoke(makeCtx(), { material: '改了登录页' })).toEqual({ result: { error: '这次没写出来，稍后再试' } });
    expect(credits.consume).not.toHaveBeenCalled();
  });

  it('这项能力标明写好的东西会交给用户，秘书说"改好了"才不会被当成没办事；别的能力没有', () => {
    const [writer] = makeProvider(weeklyReport);
    expect(writer.capabilities.map(c => [c.name, c.delivers ?? false])).toEqual([['ask_model', true]]);
    expect(makeProvider(inboxPkg)[0].capabilities.some(c => c.delivers)).toBe(false);
  });

  it('英文给出 "Here it is." 这样的说法', async () => {
    const { result } = await write('en');
    expect((result as any).note).toBe('The full text is already on the card below your reply. Reply with one short sentence such as "Here it is." and don\'t repeat the text');
  });

  it('别的卡片没有能复制的标记', async () => {
    const [p, book] = makeProvider(waterPkg);
    const saved = await p.capabilities[0].invoke(makeCtx(), { f1: 2 });
    await book.add('2026-12-23', { f1: 1 }, waterPkg.record!.fields, 'zh');
    const recent = await p.capabilities[1].invoke(makeCtx(), {});
    expect(JSON.stringify([saved.card, recent.card])).not.toContain('copyable');
  });
});

// ─── 单独调用模型时给了什么 ──────────────────────────────────────────────────

describe('单独调用模型的输入', () => {
  const humanOf = (model: { invoke: ReturnType<typeof vi.fn> }) => model.invoke.mock.calls[0][0][1].content as string;
  const suggestionModel = () => makeModel(JSON.stringify([{ title: '交报销单' }]), 100);
  const weeklyPkg: RecipePackage = {
    ...waterPkg, name: '运动周报',
    record: { fields: [
      { key: 'f1', label: '做了什么', type: 'text' }, { key: 'f2', label: '分钟', type: 'number' },
    ] },
    abilities: [{ action: 'ask_model', when: '用户要周报时', prompt: '写成周报', recentDays: 7 }],
  };

  it('Scenario 知道今天是几号：整理收集箱时写明今天是哪天、星期几（按用户时区）', async () => {
    const model = suggestionModel();
    const [p, book] = makeProvider(inboxPkg, { model } as any);
    await book.add('2026-12-23', { f1: '周五前交报销单' }, inboxPkg.record!.fields, 'zh');
    // 北京时间 12-24 早上 7 点，UTC 还是 12-23
    await p.capabilities[0].invoke(makeCtx({ now: new Date('2026-12-23T23:00:00Z') }), { material: '整理一下' });
    expect(humanOf(model)).toContain('今天是 2026-12-24 星期四');
    expect(humanOf(model)).toContain('周五前交报销单');
  });

  it('让模型写：记录用字段名，不给 f1 这样的内部编号；只带要的那几天', async () => {
    const model = makeModel('写好的周报', 100);
    const [p, book] = makeProvider(weeklyPkg, { model } as any);
    await book.add('2026-12-10', { f1: '太早的', f2: 5 }, weeklyPkg.record!.fields, 'zh');
    await book.add('2026-12-22', { f1: '跑步', f2: 30 }, weeklyPkg.record!.fields, 'zh');
    await p.capabilities[0].invoke(makeCtx(), { material: '帮我写周报' });
    expect(humanOf(model)).toContain('{"day":"2026-12-22","data":{"做了什么":"跑步","分钟":30}}');
    expect(humanOf(model)).not.toMatch(/"f\d+"/);
    expect(humanOf(model)).not.toContain('太早的');
  });

  it('建议任务：带上还存着的全部记录，早就记下的也带；正好 50 条时不提还有更早的', async () => {
    const model = suggestionModel();
    const [p, book] = makeProvider(inboxPkg, { model } as any);
    await book.add('2026-10-01', { f1: '两个多月前记的' }, inboxPkg.record!.fields, 'zh');
    for (let i = 2; i <= 50; i++) await book.add('2026-12-23', { f1: `第${i}件` }, inboxPkg.record!.fields, 'zh');
    const { result } = await p.capabilities[0].invoke(makeCtx(), { material: '整理一下' });
    expect(humanOf(model)).toContain('两个多月前记的');
    expect((result as any).note).not.toContain('更早');
  });

  it('建议任务：存了 51 条时只带最近 50 条，结果里说明还有更早的没列进来', async () => {
    const model = suggestionModel();
    const [p, book] = makeProvider(inboxPkg, { model } as any);
    for (let i = 1; i <= 51; i++) await book.add('2026-12-23', { f1: `第${i}件` }, inboxPkg.record!.fields, 'zh');
    const { result } = await p.capabilities[0].invoke(makeCtx(), { material: '整理一下' });
    expect(humanOf(model)).toContain('第51件');
    expect(humanOf(model)).not.toContain('"第1件"');
    expect((result as any).note).toContain('只带了最近 50 条，还有更早的没列进来，告诉用户');
  });

  it('建议任务：存了 51 条、这次一条建议都没给出时，也说明还有更早的没列进来', async () => {
    const [p, book] = makeProvider(inboxPkg, { model: makeModel('没有要做的事', 100) } as any);
    for (let i = 1; i <= 51; i++) await book.add('2026-12-23', { f1: `第${i}件` }, inboxPkg.record!.fields, 'zh');
    const { result } = await p.capabilities[0].invoke(makeCtx(), { material: '整理一下' });
    expect(result).toEqual({ suggestions: [], note: '没有给出建议；只带了最近 50 条，还有更早的没列进来，告诉用户' });
  });
});

// ─── Scenario: 余额不够 ───────────────────────────────────────────────────────

describe('Scenario: 余额不够', () => {
  it('ask_model：hasBalance=false → 不调用模型，返回 noCredits 错误', async () => {
    const model = makeModel('x', 10);
    const credits = makeCredits({ hasBalance: false });
    const askPkg: RecipePackage = {
      version: 1, language: 'zh', name: '问答', icon: { glyph: '答', color: '#7C3AED' },
      intro: '回答问题',
      abilities: [{ action: 'ask_model', when: '用户问时', prompt: '回答' }],
    };
    const [p] = makeProvider(askPkg, { model, credits } as any);
    const cap = p.capabilities.find(c => c.name === 'ask_model')!;
    const { result } = await cap.invoke(makeCtx(), { material: '问题' });

    expect(model.invoke).not.toHaveBeenCalled();
    expect((result as any).error).toContain('点数不够');
  });

  it('suggest_tasks：hasBalance=false → 不调用模型', async () => {
    const model = makeModel('[]', 10);
    const credits = makeCredits({ hasBalance: false });
    const [p] = makeProvider(inboxPkg, { model, credits } as any);
    const cap = p.capabilities.find(c => c.name === 'suggest_tasks')!;
    const { result } = await cap.invoke(makeCtx(), { material: '内容' });

    expect(model.invoke).not.toHaveBeenCalled();
    expect((result as any).error).toBeDefined();
    expect((result as any).error).toContain('点数不够');
  });
});

// ─── Scenario: 失败不扣点 ─────────────────────────────────────────────────────

describe('Scenario: 失败不扣点', () => {
  it('ask_model：模型抛错 → consume 不被调用，返回 modelFailed 错误', async () => {
    const model = { invoke: vi.fn().mockRejectedValue(new Error('timeout')) };
    const credits = makeCredits();
    const askPkg: RecipePackage = {
      version: 1, language: 'zh', name: '问答', icon: { glyph: '答', color: '#7C3AED' },
      intro: '回答问题',
      abilities: [{ action: 'ask_model', when: '用户问时', prompt: '回答' }],
    };
    const [p] = makeProvider(askPkg, { model, credits } as any);
    const cap = p.capabilities.find(c => c.name === 'ask_model')!;
    const { result } = await cap.invoke(makeCtx(), { material: '问题' });

    expect(credits.consume).not.toHaveBeenCalled();
    expect((result as any).error).toContain('没写出来');
  });

  it('ask_model：成功后 consume(userId, outputTokens) 被调用', async () => {
    const model = makeModel('回复内容', 200);
    const credits = makeCredits();
    const askPkg: RecipePackage = {
      version: 1, language: 'zh', name: '问答', icon: { glyph: '答', color: '#7C3AED' },
      intro: '回答问题',
      abilities: [{ action: 'ask_model', when: '用户问时', prompt: '回答' }],
    };
    const [p] = makeProvider(askPkg, { model, credits } as any);
    const cap = p.capabilities.find(c => c.name === 'ask_model')!;
    await cap.invoke(makeCtx(), { material: '问题' });

    expect(credits.consume).toHaveBeenCalledWith('u1', 200, 'plugin');
  });

  it('suggest_tasks：模型抛错 → consume 不被调用，返回 modelFailed 错误', async () => {
    const model = { invoke: vi.fn().mockRejectedValue(new Error('timeout')) };
    const credits = makeCredits();
    const [p] = makeProvider(inboxPkg, { model, credits } as any);
    const cap = p.capabilities.find(c => c.name === 'suggest_tasks')!;
    const { result } = await cap.invoke(makeCtx(), { material: '内容' });

    expect(credits.consume).not.toHaveBeenCalled();
    expect((result as any).error).toContain('没写出来');
  });
});

// ─── Scenario: 扣点失败不吞掉 ────────────────────────────────────────────────

describe('Scenario: 扣点失败不吞掉', () => {
  it('ask_model：consume 抛错 → invoke 拒绝，不返回 modelFailed', async () => {
    const model = makeModel('回复内容', 50);
    const credits = {
      hasBalance: vi.fn().mockResolvedValue(true),
      consume: vi.fn().mockRejectedValue(new Error('db down')),
    };
    const askPkg: RecipePackage = {
      version: 1, language: 'zh', name: '问答', icon: { glyph: '答', color: '#7C3AED' },
      intro: '回答问题',
      abilities: [{ action: 'ask_model', when: '用户问时', prompt: '回答' }],
    };
    const [p] = makeProvider(askPkg, { model, credits } as any);
    const cap = p.capabilities.find(c => c.name === 'ask_model')!;

    await expect(cap.invoke(makeCtx(), { material: '问题' })).rejects.toThrow('db down');
  });

  it('suggest_tasks：consume 抛错 → invoke 拒绝，不返回 modelFailed', async () => {
    const model = makeModel(JSON.stringify([{ title: '整理桌面' }]), 80);
    const credits = {
      hasBalance: vi.fn().mockResolvedValue(true),
      consume: vi.fn().mockRejectedValue(new Error('db down')),
    };
    const [p] = makeProvider(inboxPkg, { model, credits } as any);
    const cap = p.capabilities.find(c => c.name === 'suggest_tasks')!;

    await expect(cap.invoke(makeCtx(), { material: '内容' })).rejects.toThrow('db down');
  });
});

// ─── Scenario: 每日卡片 ───────────────────────────────────────────────────────

describe('dailyCard 只在有每日卡片时存在', () => {
  it('没有 daily：dailyCard 是 undefined（运行时据此跳过）', () => {
    const [p] = makeProvider(waterPkg);
    expect(p.dailyCard).toBeUndefined();
    expect(p.manifest.hasDailyCard).toBe(false);
  });
});

describe.skipIf(!ds)('自己写好的内容（真的连库）', () => {
  const LINES = ['第一条', '第二条', '第三条'];
  const linesPkg = (pool: string[], order: 'sequential' | 'random' = 'sequential'): RecipePackage => ({
    version: 1, language: 'zh', name: '每日一句', icon: { glyph: '句', color: '#D97706' }, intro: '每天给你一条',
    abilities: [], daily: { source: 'pool', pool, order }, page: { show: 'pool' },
  });
  const providerOf = (pkg: RecipePackage) => new RecipeProvider('u-lines001', '1', pkg, {
    records: new RecipeRecordsService(ds!), credits: makeCredits(), model: makeModel(''),
  } as unknown as RecipeDeps);
  const textOn = async (p: RecipeProvider, day: string) => {
    const card = await p.dailyCard!(makeCtx({ userId: '1', now: new Date(`${day}T02:00:00Z`) }));
    return (card.blocks[0] as any).text as string;
  };
  beforeEach(async () => { await ds!.query('TRUNCATE plugin_daily_content'); });

  it('Scenario 从第一条开始；Scenario 没打开的日子不跳过：周一第一条，周四才打开就是第二条；出完从头再来', async () => {
    const p = providerOf(linesPkg(LINES));
    expect(await textOn(p, '2026-12-21')).toBe('第一条');
    expect(await textOn(p, '2026-12-24')).toBe('第二条');
    expect(await textOn(p, '2026-12-25')).toBe('第三条');
    expect(await textOn(p, '2026-12-28')).toBe('第一条');
  });

  it('Scenario 内容池同一天是同一条：打乱时同一天取三次都一样', async () => {
    const p = providerOf(linesPkg(LINES, 'random'));
    const texts = [await textOn(p, '2026-12-24'), await textOn(p, '2026-12-24'), await textOn(p, '2026-12-24')];
    expect(new Set(texts).size).toBe(1);
    expect(LINES).toContain(texts[0]);
  });

  it('同时取两次（两台手机）只往后一条', async () => {
    const p = providerOf(linesPkg(LINES));
    expect(await Promise.all([textOn(p, '2026-12-24'), textOn(p, '2026-12-24')])).toEqual(['第一条', '第一条']);
    expect(await textOn(p, '2026-12-25')).toBe('第二条');
  });

  it('打乱：连着两轮，每轮每条各一次，两轮交界不重复', async () => {
    const pool = ['甲', '乙', '丙', '丁'];
    const p = providerOf(linesPkg(pool, 'random'));
    const shown: string[] = [];
    for (let i = 0; i < 8; i++) shown.push(await textOn(p, `2026-12-${10 + i}`));
    expect(shown.slice(0, 4).sort()).toEqual([...pool].sort());
    expect(shown.slice(4).sort()).toEqual([...pool].sort());
    expect(shown[4]).not.toBe(shown[3]);
  });

  it('Scenario 当天改了内容不会跳过：下午看到改后的第一条，第二天看到改后的第二条', async () => {
    expect(await textOn(providerOf(linesPkg(LINES)), '2026-12-24')).toBe('第一条');
    const edited = providerOf(linesPkg(['改过的第一条', '改过的第二条', '第三条']));
    expect(await textOn(edited, '2026-12-24')).toBe('改过的第一条');
    expect(await textOn(edited, '2026-12-24')).toBe('改过的第一条');
    expect(await textOn(edited, '2026-12-25')).toBe('改过的第二条');
  });

  // 这几种组合里，"看过 4 条再加 1 条"真的撞上刚出过的那条、要再往后一条，其余的不会撞上
  it('打乱时加了内容，第二天也不会和今天是同一条', async () => {
    const pool = ['甲', '乙', '丙', '丁', '戊'];
    for (let shown = 1; shown <= 4; shown++) {
      await ds!.query('TRUNCATE plugin_daily_content');
      const p = providerOf(linesPkg(pool, 'random'));
      let today = '';
      for (let i = 0; i < shown; i++) today = await textOn(p, `2026-12-${10 + i}`);
      for (const extra of [['新一'], ['新一', '新二'], ['新一', '新二', '新三', '新四']]) {
        await ds!.query('DELETE FROM plugin_daily_content WHERE day = $1', [`2026-12-${10 + shown}`]);
        expect(await textOn(providerOf(linesPkg([...pool, ...extra], 'random')), `2026-12-${10 + shown}`)).not.toBe(today);
      }
    }
  });

  it('内容改短了：当天取最后一条，第二天从头再来', async () => {
    const p = providerOf(linesPkg(LINES));
    for (const day of ['2026-12-21', '2026-12-22', '2026-12-23']) await textOn(p, day);   // 今天是第三条
    const shorter = providerOf(linesPkg(['甲', '乙']));
    expect(await textOn(shorter, '2026-12-23')).toBe('乙');
    expect(await textOn(shorter, '2026-12-24')).toBe('甲');
  });

  it('改成让 AI 写再改回来：从上次出到的地方接着往后', async () => {
    const p = providerOf(linesPkg(LINES));
    expect(await textOn(p, '2026-12-22')).toBe('第一条');
    const ai = new RecipeProvider('u-lines001', '1', { ...linesPkg(LINES), daily: { source: 'model', prompt: '写一句' }, page: undefined }, {
      records: new RecipeRecordsService(ds!), credits: makeCredits(), model: makeModel('AI 写的', 10),
    } as unknown as RecipeDeps);
    expect(await textOn(ai, '2026-12-23')).toBe('AI 写的');
    expect(await textOn(p, '2026-12-23')).toBe('第二条');
  });
});

describe('Scenario: 模型写的卡片一天只扣一次', () => {
  it('同一天第二次取卡片不调用模型也不扣点', async () => {
    const modelPkg: RecipePackage = {
      version: 1, language: 'zh', name: '模型卡片', icon: { glyph: '模', color: '#7C3AED' },
      intro: '模型写',
      abilities: [],
      daily: { source: 'model', prompt: '写一句励志的话' },
    };
    const book = makeBook();
    const model = makeModel('今天要加油！', 50);
    const credits = makeCredits();
    const p = new RecipeProvider(
      'u-model001', 'u1', modelPkg,
      { records: makeRecordsDep(book) as any, credits, model },
    );
    const ctx = makeCtx();

    const card1 = await p.dailyCard!(ctx);
    const card2 = await p.dailyCard!(ctx);

    // 模型只被调用一次
    expect(model.invoke).toHaveBeenCalledOnce();
    // 扣点只一次
    expect(credits.consume).toHaveBeenCalledOnce();
    // 两次卡片内容相同
    expect((card1!.blocks[0] as any).text).toBe('今天要加油！');
    expect((card2!.blocks[0] as any).text).toBe('今天要加油！');
  });

  it('余额不够时模型卡片返回失败提示', async () => {
    const modelPkg: RecipePackage = {
      version: 1, language: 'zh', name: '模型卡片', icon: { glyph: '模', color: '#7C3AED' },
      intro: '模型写',
      abilities: [],
      daily: { source: 'model', prompt: '写一句话' },
    };
    const credits = makeCredits({ hasBalance: false });
    const model = makeModel('x', 10);
    const p = new RecipeProvider(
      'u-model002', 'u1', modelPkg,
      { records: makeRecordsDep(makeBook()) as any, credits, model },
    );
    const card = await p.dailyCard!(makeCtx());

    expect(model.invoke).not.toHaveBeenCalled();
    // 应该返回 notice 类型的失败提示
    expect(card!.blocks[0].type).toBe('notice');
    expect((card!.blocks[0] as any).tone).toBe('warning');
  });
});

describe('Scenario 每天现写的不重样', () => {
  const dailyAi: RecipePackage = {
    version: 1, language: 'zh', name: '每日一句', icon: { glyph: '句', color: '#D97706' }, intro: '每天由 AI 写一条',
    abilities: [], daily: { source: 'model', prompt: '写一句打气的话' },
  };

  it('带上前 7 天写过的内容；没写出来的那天和 7 天前的不带；写好的能复制', async () => {
    const book = makeBook();
    const model = makeModel('今天写的', 50);
    await book.saveDailyContent('2026-12-15', 'h', '八天前写的');
    await book.saveDailyContent('2026-12-16', 'h', '七天前写的');
    await book.saveDailyContent('2026-12-20', 'h', '慢慢来');
    await book.saveDailyContent('2026-12-21', 'h', '');           // 这天没写出来
    await book.saveDailyContent('2026-12-22', 'h', '先完成再完美');
    const [p] = makeProvider(dailyAi, { model } as any, book);
    const card = await p.dailyCard!(makeCtx());
    const human = model.invoke.mock.calls[0][0][1].content as string;
    expect(human).toContain('—— 前几天写过的，今天换一条，不要重复 ——\n12-22：先完成再完美\n12-20：慢慢来\n12-16：七天前写的');
    expect(human).not.toContain('八天前写的');
    expect(card).toEqual({ title: '每日一句', blocks: [{ type: 'text', text: '今天写的', copyable: true }] });
    // 同一天再取用保存的，一样能复制
    expect(await p.dailyCard!(makeCtx())).toEqual(card);
  });

  it('还没写完又来取一次（切走再切回来）：等同一份，只写一次、只扣一次；写完再取用存好的', async () => {
    const reply = new AIMessage({ content: '慢慢来', usage_metadata: { input_tokens: 1, output_tokens: 50, total_tokens: 51 } });
    const model = { invoke: vi.fn(async () => { await new Promise(done => setTimeout(done, 20)); return reply; }) };
    const credits = makeCredits();
    const book = makeBook();
    // 每次请求的 provider 都是新建的
    const card = () => makeProvider(dailyAi, { model, credits } as any, book)[0].dailyCard!(makeCtx());
    const [first, second] = await Promise.all([card(), card()]);
    expect(first.blocks).toEqual([{ type: 'text', text: '慢慢来', copyable: true }]);
    expect(second).toEqual(first);
    expect(await card()).toEqual(first);
    expect(model.invoke).toHaveBeenCalledTimes(1);
    expect(credits.consume).toHaveBeenCalledTimes(1);
  });

  it('写出来是空的：这一天显示没写出来的提示，不扣点，当天不再调用', async () => {
    const model = makeModel('  ', 50);
    const credits = makeCredits();
    const [p] = makeProvider(dailyAi, { model, credits } as any);
    const card = await p.dailyCard!(makeCtx());
    expect(card.blocks).toEqual([{ type: 'notice', tone: 'warning', text: '今天的内容没写出来，明天再试' }]);
    expect(await p.dailyCard!(makeCtx())).toEqual(card);
    expect(model.invoke).toHaveBeenCalledTimes(1);
    expect(credits.consume).not.toHaveBeenCalled();
  });

  it('第一天没有写过的内容：不提不要重复', async () => {
    const model = makeModel('今天写的', 50);
    const [p] = makeProvider(dailyAi, { model } as any);
    await p.dailyCard!(makeCtx());
    expect(model.invoke.mock.calls[0][0][1].content).not.toContain('不要重复');
  });
});

describe('记录本汇总的每日卡片：说昨天和昨天所在的那一周', () => {
  // makeCtx 的今天是 2026-12-23（周三），昨天 12-22，这一周从 12-21 起
  type Row = [day: string, data: Record<string, unknown>];
  const summaryPkg = (fields: RecipeField[], language: Language = 'zh', example = '刚喝了两杯水'): RecipePackage => ({
    ...waterPkg, language, record: { fields }, daily: { source: 'records_summary' },
    abilities: [{ action: 'add_record', when: '用户说喝了水时', example }],
  });
  const summary = async (pkg: RecipePackage, rows: Row[], now = '2026-12-23T02:00:00Z') => {
    const book = makeBook();
    for (const [day, data] of rows) await book.add(day, data, pkg.record!.fields, 'zh');
    const [p] = makeProvider(pkg, undefined, book);
    const card = await p.dailyCard!(makeCtx({ now: new Date(now), language: pkg.language }));
    return validateChatCard(card).blocks.map(b => (b as any).text).join('\n');
  };
  const cups: RecipeField = { key: 'f1', label: '杯数', type: 'number', unit: '杯' };
  const weight: RecipeField = { key: 'f1', label: '体重', type: 'number', unit: '公斤', agg: 'latest' };
  const done: RecipeField = { key: 'f1', label: '完成', type: 'boolean' };
  const note: RecipeField = { key: 'f1', label: '内容', type: 'text' };

  it('Scenario 早上说的是昨天：昨天 6 杯、这周到昨天 12 杯；今天记的和上周的都不算', async () => {
    const text = await summary(summaryPkg([cups]), [
      ['2026-12-20', { f1: 9 }], ['2026-12-21', { f1: 6 }], ['2026-12-22', { f1: 4 }], ['2026-12-22', { f1: 2 }], ['2026-12-23', { f1: 5 }],
    ]);
    expect(text).toBe('昨天 6 杯，这周一共 12 杯');
  });

  it('Scenario 周一说上周：昨天 6 杯、上周一共 40 杯；早上不会把今天当成新的一周', async () => {
    const text = await summary(summaryPkg([cups]), [['2026-12-20', { f1: 6 }], ['2026-12-17', { f1: 34 }]], '2026-12-21T00:30:00Z');
    expect(text).toBe('昨天 6 杯，上周一共 40 杯');
  });

  it('加起来的数，昨天没有记：写明昨天没有记', async () => {
    expect(await summary(summaryPkg([cups]), [['2026-12-21', { f1: 12 }]])).toBe('昨天没有记，这周一共 12 杯');
  });

  it('只看最近一次的数字：最近一次的数和是哪一天；没有单位时不留空格', async () => {
    expect(await summary(summaryPkg([weight]), [['2026-12-21', { f1: 63 }], ['2026-12-22', { f1: 62.5 }]])).toBe('最近一次 62.5 公斤（12-22）');
    expect(await summary(summaryPkg([{ ...weight, unit: undefined }]), [['2026-12-22', { f1: 62.5 }]])).toBe('最近一次 62.5（12-22）');
  });

  it('数字不止一个时每个一行、写上名字；这周没填过的加起来是 0，最近一次可以是更早的那天', async () => {
    const fields: RecipeField[] = [cups, { key: 'f2', label: '体重', type: 'number', agg: 'latest' }, { key: 'f3', label: '跑步', type: 'number', unit: '公里' }];
    expect(await summary(summaryPkg(fields), [['2026-12-10', { f2: 62 }], ['2026-12-22', { f1: 6 }]]))
      .toBe('杯数：昨天 6 杯，这周一共 6 杯\n体重：最近一次 62（12-10）\n跑步：昨天没有记，这周一共 0 公里');
  });

  it('只看最近一次的数从来没填过、又没有别的可说时：说记了几条', async () => {
    const fields: RecipeField[] = [weight, { key: 'f2', label: '备注', type: 'text' }];
    expect(await summary(summaryPkg(fields), [['2026-12-22', { f2: '忘了称' }]])).toBe('昨天记了 1 条，这周一共 1 条');
  });

  it('这周到昨天没有记、今天已经记了：不说这几天没有记', async () => {
    expect(await summary(summaryPkg([cups]), [['2026-12-23', { f1: 2 }]])).toBe('昨天没有记，这周一共 0 杯');
    expect(await summary(summaryPkg([done]), [['2026-12-23', { f1: true }]])).toBe('完成：连续 1 天');
  });

  it('是/否：连续几天；昨天没有就写昨天没有；今天已经记了就算到今天', async () => {
    const two: Row[] = [['2026-12-21', { f1: true }], ['2026-12-22', { f1: true }]];
    expect(await summary(summaryPkg([done]), two)).toBe('完成：连续 2 天');
    expect(await summary(summaryPkg([done]), [...two, ['2026-12-23', { f1: true }]])).toBe('完成：连续 3 天');
    expect(await summary(summaryPkg([done]), [['2026-12-21', { f1: true }], ['2026-12-22', { f1: false }]])).toBe('完成：昨天没有');
  });

  it('没有数字和是/否：昨天和这周各记了几条', async () => {
    const rows: Row[] = [['2026-12-21', { f1: 'a' }], ['2026-12-21', { f1: 'b' }], ['2026-12-22', { f1: 'c' }]];
    expect(await summary(summaryPkg([note]), rows)).toBe('昨天记了 1 条，这周一共 3 条');
    expect(await summary(summaryPkg([note]), rows.slice(0, 2))).toBe('昨天没有记，这周一共 2 条');
  });

  it('那一周一条都没有：只写一句，带上"记一条"的例句；没有例句时不带', async () => {
    const old: Row[] = [['2026-12-01', { f1: 9 }]];
    expect(await summary(summaryPkg([cups]), old)).toBe('这几天没有记。说"刚喝了两杯水"就能记');
    expect(await summary(summaryPkg([cups], 'zh', ''), old)).toBe('这几天没有记');
  });

  it('今天是周日说这周；一月一日说去年那几天也对；同一天既有是又有否算是', async () => {
    // 2026-12-27 是周日，这一周从 12-21 起；2027-01-01 是周五，这一周从 2026-12-28 起
    expect(await summary(summaryPkg([cups]), [['2026-12-21', { f1: 4 }], ['2026-12-26', { f1: 2 }]], '2026-12-27T02:00:00Z')).toBe('昨天 2 杯，这周一共 6 杯');
    expect(await summary(summaryPkg([cups]), [['2026-12-27', { f1: 9 }], ['2026-12-28', { f1: 4 }], ['2026-12-31', { f1: 2 }]], '2027-01-01T02:00:00Z')).toBe('昨天 2 杯，这周一共 6 杯');
    expect(await summary(summaryPkg([done]), [['2026-12-22', { f1: true }], ['2026-12-22', { f1: false }]])).toBe('完成：连续 1 天');
  });

  it('有两项"记一条"、第一项没写例句时，用写了的那句', async () => {
    const pkg = summaryPkg([cups]);
    pkg.abilities = [{ action: 'add_record', when: '用户说喝了水时' }, ...pkg.abilities];
    expect(await summary(pkg, [])).toBe('这几天没有记。说"刚喝了两杯水"就能记');
  });

  it('英文界面用英文', async () => {
    const en = (f: RecipeField) => summaryPkg([f], 'en', 'Just had two cups');
    const c: RecipeField = { ...cups, unit: 'cups' };
    expect(await summary(en(c), [['2026-12-21', { f1: 6 }], ['2026-12-22', { f1: 6 }]])).toBe('Yesterday: 6 cups. This week: 12 cups');
    expect(await summary(en(c), [['2026-12-20', { f1: 6 }]], '2026-12-21T02:00:00Z')).toBe('Yesterday: 6 cups. Last week: 6 cups');
    expect(await summary(en(c), [['2026-12-21', { f1: 12 }]])).toBe('Nothing yesterday. This week: 12 cups');
    expect(await summary(en({ ...weight, unit: 'kg' }), [['2026-12-22', { f1: 62.5 }]])).toBe('Latest: 62.5 kg (12-22)');
    expect(await summary(en({ ...done, label: 'Done' }), [['2026-12-21', { f1: true }], ['2026-12-22', { f1: true }]])).toBe('Done: 2 days in a row');
    expect(await summary(en({ ...done, label: 'Done' }), [['2026-12-22', { f1: true }]])).toBe('Done: 1 day in a row');
    expect(await summary(en({ ...done, label: 'Done' }), [['2026-12-22', { f1: false }]])).toBe('Done: not yesterday');
    expect(await summary(en(note), [['2026-12-22', { f1: 'x' }], ['2026-12-22', { f1: 'y' }], ['2026-12-21', { f1: 'z' }]])).toBe('Yesterday: 2 saved. This week: 3');
    expect(await summary(en(c), [])).toBe('Nothing saved lately. Say "Just had two cups" to start');
  });
});

// （validatePage 已在文件顶部从 '../plugin-output' 导入，这里不再导入）

// ─── Scenario: 插件页和动作 ───────────────────────────────────────────────────

describe('Scenario: 删除一条记录要确认', () => {
  it('pick_record → 页面含确认提示和删除/取消按钮，通过 validatePage', async () => {
    const [p, book] = makeProvider(waterPkg);
    const ctx = makeCtx();

    // 先记一条
    await book.add('2026-12-23', { f1: 2 }, waterPkg.record!.fields, 'zh');
    const recordId = book.records[0].id;

    const result = await p.handleAction(ctx, { action: 'pick_record', payload: { recordId } });
    const page = (result as any).page;

    expect(() => validatePage(page)).not.toThrow();
    const hasNotice = page.blocks.some((b: any) => b.type === 'notice' && b.text.includes('删除这条记录'));
    const hasButtons = page.blocks.some((b: any) => b.type === 'buttons');
    expect(hasNotice).toBe(true);
    expect(hasButtons).toBe(true);

    // 确认在点的那一条下面，图和别的记录留在原处
    expect(page.blocks.map((b: any) => b.type)).toEqual(['text', 'text', 'chart', 'card_list', 'notice', 'buttons']);
    expect(page.blocks[0]).toEqual({ type: 'text', text: waterPkg.intro });

    // 按钮包含 delete_record 和 cancel 动作
    const buttonsBlock = page.blocks.find((b: any) => b.type === 'buttons');
    const deleteBtn = buttonsBlock.buttons.find((btn: any) => btn.action.id === 'delete_record');
    const cancelBtn = buttonsBlock.buttons.find((btn: any) => btn.action.id === 'cancel');
    expect(deleteBtn).toBeDefined();
    expect(cancelBtn).toBeDefined();
    expect(deleteBtn.action.payload.recordId).toBe(recordId);
  });

  describe('确认出现在点的那一条下面', () => {
    /** 记 n 天，第 1 条是最新的；点第几条，返回页面上的每一块：列表写成里面的日期 */
    async function pick(nth: number, n = 60) {
      const [p, book] = makeProvider(waterPkg);
      for (let i = n; i >= 1; i--) await book.add(subDays('2026-12-23', i), { f1: i }, waterPkg.record!.fields, 'zh');
      const recent = vi.spyOn(book, 'recent');
      const { page } = await p.handleAction(makeCtx(), { action: 'pick_record', payload: { recordId: book.records[nth - 1].id } });
      const blocks = validatePage(page).blocks;
      return {
        types: blocks.map(b => b.type), notice: (blocks.find(b => b.type === 'notice') as any).text as string, reads: recent.mock.calls.length,
        lists: blocks.flatMap(b => (b.type === 'card_list' ? [b.items.map(i => i.meta)] : [])),
      };
    }
    const days = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => subDays('2026-12-23', from + i));

    it('Scenario 点很靠下的一条：点第 30 条，确认在第 30 条和第 31 条之间；图和记录只各取一次', async () => {
      const { types, notice, lists, reads } = await pick(30);
      expect(types).toEqual(['text', 'text', 'chart', 'card_list', 'notice', 'buttons', 'card_list']);
      expect(notice).toBe('删除这条记录？ 杯数 30杯');
      expect(lists).toEqual([days(1, 30), days(31, 50)]);
      expect(reads).toBe(2);
    });

    it('点第一条、点最后一条：不留空的列表', async () => {
      const first = await pick(1);
      expect(first.types).toEqual(['text', 'text', 'chart', 'card_list', 'notice', 'buttons', 'card_list']);
      expect(first.lists).toEqual([days(1, 1), days(2, 50)]);
      const last = await pick(50);
      expect(last.types).toEqual(['text', 'text', 'chart', 'card_list', 'notice', 'buttons']);
      expect(last.lists).toEqual([days(1, 50)]);
    });

    it('点的那条已经不在列表里了（别的手机又记了很多）：确认放在列表最前面', async () => {
      const { types, notice, lists } = await pick(51);
      expect(types).toEqual(['text', 'text', 'chart', 'notice', 'buttons', 'card_list']);
      expect(notice).toBe('删除这条记录？ 杯数 51杯');
      expect(lists).toEqual([days(1, 50)]);
    });

    it('插件在别的手机上改成不列记录了：照新的样子显示，不问要不要删', async () => {
      const pool = Array.from({ length: 60 }, (_, i) => `第 ${i + 1} 句`);
      const [p, book] = makeProvider({ ...waterPkg, daily: { source: 'pool', pool, order: 'sequential' }, page: { show: 'pool' } });
      const { id } = await book.add('2026-12-22', { f1: 6 }, waterPkg.record!.fields, 'zh');
      const { page } = await p.handleAction(makeCtx(), { action: 'pick_record', payload: { recordId: id } });
      expect(page).toEqual(await p.getPage(makeCtx(), 'home'));
    });
  });

  it('delete_record → 记录被删除，返回正常页面和 toast', async () => {
    const [p, book] = makeProvider(waterPkg);
    const ctx = makeCtx();
    await book.add('2026-12-23', { f1: 2 }, waterPkg.record!.fields, 'zh');
    const recordId = book.records[0].id;

    const result = await p.handleAction(ctx, { action: 'delete_record', payload: { recordId } });

    expect(book.records).toHaveLength(0); // 已删除
    expect((result as any).toast).toContain('已删除');
    expect(() => validatePage((result as any).page)).not.toThrow();
  });

  it('cancel → 返回正常插件页', async () => {
    const [p] = makeProvider(waterPkg);
    const result = await p.handleAction(makeCtx(), { action: 'cancel' });
    expect(() => validatePage((result as any).page)).not.toThrow();
  });
});

describe('插件页写明怎么说', () => {
  const talkingPkg: RecipePackage = {
    ...waterPkg,
    abilities: [
      { action: 'add_record', when: '用户说喝了水时', example: '刚喝了两杯水' },
      { action: 'show_recent', when: '用户问最近喝水时', example: '这周喝了多少水' },
    ],
  };
  const inboxPage: RecipePackage = {
    ...inboxPkg, page: { show: 'records' },
    abilities: [{ action: 'add_record', when: '用户说先记下来时', example: '先记下来：周五前交报销单' }, inboxPkg.abilities[0]],
  };
  const blocksOf = async (pkg: RecipePackage, rows: Array<Record<string, unknown>> = [], language: Language = 'zh') => {
    const [p, book] = makeProvider(pkg);
    for (const data of rows) await book.add('2026-12-23', data, pkg.record!.fields, 'zh');
    return validatePage(await p.getPage(makeCtx({ language }), 'home')).blocks;
  };

  it('Scenario 还没有记录：简介、可以怎么说、说哪句话就会记在这里', async () => {
    expect(await blocksOf(talkingPkg)).toEqual([
      { type: 'text', text: '记录每天喝水量' },
      { type: 'text', text: '你可以说"刚喝了两杯水""这周喝了多少水"' },
      { type: 'empty', title: '还没有记录', body: '对秘书说"刚喝了两杯水"，就会记在这里' },
    ]);
    expect((await blocksOf(talkingPkg, [], 'en')).slice(1)).toEqual([
      { type: 'text', text: 'You can say "刚喝了两杯水" or "这周喝了多少水"' },
      { type: 'empty', title: 'Nothing saved yet', body: 'Say "刚喝了两杯水" to your secretary and it will be saved here' },
    ]);
  });

  it('有到点提醒时，"你可以说"下面再写一行几点提醒，跟着界面语言', async () => {
    const pkg = { ...talkingPkg, remind: { times: ['21:00'], days: [1, 2, 3, 4, 5, 6, 7], text: '今天喝了几杯水？' } };
    expect((await blocksOf(pkg)).slice(0, 3)).toEqual([
      { type: 'text', text: '记录每天喝水量' },
      { type: 'text', text: '你可以说"刚喝了两杯水""这周喝了多少水"' },
      { type: 'text', text: '每天 21:00 手机提醒你："今天喝了几杯水？"' },
    ]);
    expect((await blocksOf(pkg, [], 'en'))[2]).toEqual({ type: 'text', text: 'Your phone reminds you every day at 21:00: "今天喝了几杯水？"' });
  });

  it('Scenario 只提醒的插件：只有简介和几点提醒，不说还没有记录', async () => {
    const walk: RecipePackage = {
      ...waterPkg, name: '起来走走', intro: '到点叫你一声', record: undefined, abilities: [], daily: undefined, page: undefined,
      remind: { times: ['10:00', '15:00'], days: [1, 2, 3, 4, 5], text: '起来走走' },
    };
    expect(await blocksOf(walk)).toEqual([
      { type: 'text', text: '到点叫你一声' },
      { type: 'text', text: '工作日 10:00、15:00 手机提醒你："起来走走"' },
    ]);
  });

  it('没有例句的旧插件：不写怎么说，空的时候也只写还没有记录', async () => {
    const old = { ...waterPkg, abilities: [{ action: 'add_record' as const, when: '用户说喝了水时' }] };
    expect(await blocksOf(old)).toEqual([{ type: 'text', text: '记录每天喝水量' }, { type: 'empty', title: '还没有记录' }]);
  });

  it('要记的只有一个文字字段时，记录列表和"已记下"卡片都只写内容，不写字段名', async () => {
    const list = (await blocksOf(inboxPage, [{ f1: '周五前交报销单' }])).find(b => b.type === 'card_list') as any;
    expect(list.items[0].title).toBe('周五前交报销单');
    const [p] = makeProvider(inboxPage);
    const { card } = await p.capabilities[0].invoke(makeCtx(), { f1: '周五前交报销单' });
    expect(card!.blocks).toEqual([{ type: 'text', text: '已记下：周五前交报销单' }]);
  });

  it('别的情况照旧写字段名', async () => {
    const [p] = makeProvider(waterPkg);
    const { card } = await p.capabilities[0].invoke(makeCtx(), { f1: 2 });
    expect(card!.blocks).toEqual([{ type: 'text', text: '已记下：杯数 2杯' }]);
  });
});

describe('getPage 插件页', () => {
  it('记录太长时标题截到 80 个字符，不留半个 emoji', async () => {
    const [p, book] = makeProvider({ ...inboxPkg, page: { show: 'records' } });
    await book.add('2026-12-23', { f1: `${'长'.repeat(79)}💧` }, inboxPkg.record!.fields, 'zh');
    const list = (await p.getPage(makeCtx(), 'home')).blocks.find(b => b.type === 'card_list') as any;
    expect(list.items[0].title).toBe('长'.repeat(79));
  });

  it('show records：有记录时 card_list，无时 empty；通过 validatePage', async () => {
    const [p, book] = makeProvider(waterPkg);
    const ctx = makeCtx();

    // 无记录
    const pageEmpty = await p.getPage(ctx, 'home');
    expect(() => validatePage(pageEmpty)).not.toThrow();
    const emptyBlock = (pageEmpty as any).blocks.find((b: any) => b.type === 'empty');
    expect(emptyBlock).toBeDefined();

    // 有记录
    await book.add('2026-12-23', { f1: 5 }, waterPkg.record!.fields, 'zh');
    const pageFull = await p.getPage(ctx, 'home');
    expect(() => validatePage(pageFull)).not.toThrow();
    const listBlock = (pageFull as any).blocks.find((b: any) => b.type === 'card_list');
    expect(listBlock).toBeDefined();
    expect(listBlock.items).toHaveLength(1);
    expect(listBlock.items[0].meta).toBe('2026-12-23');
  });

  it('show pool：card_list 含全部内容池条目', async () => {
    const poolShowPkg: RecipePackage = {
      version: 1, language: 'zh', name: '内容展示', icon: { glyph: '展', color: '#059669' },
      intro: '展示内容池',
      abilities: [],
      daily: { source: 'pool', pool: ['第一条', '第二条', '第三条'], order: 'sequential' },
      page: { show: 'pool' },
    };
    const [p] = makeProvider(poolShowPkg);
    const page = await p.getPage(makeCtx(), 'home');
    expect(() => validatePage(page)).not.toThrow();
    const listBlock = (page as any).blocks.find((b: any) => b.type === 'card_list');
    expect(listBlock.items).toHaveLength(3);
  });

  it('show pool：100 条内容池分成两个列表（每个列表最多 50 项），仍通过 validatePage', async () => {
    const pool = Array.from({ length: 100 }, (_, i) => `第${i + 1}条`);
    const bigPoolPkg: RecipePackage = {
      version: 1, language: 'zh', name: '内容展示', icon: { glyph: '展', color: '#059669' },
      intro: '展示内容池',
      abilities: [],
      daily: { source: 'pool', pool, order: 'sequential' },
      page: { show: 'pool' },
    };
    const [p] = makeProvider(bigPoolPkg);
    const page = await p.getPage(makeCtx(), 'home');
    expect(() => validatePage(page)).not.toThrow();
    const lists = (page as any).blocks.filter((b: any) => b.type === 'card_list');
    expect(lists).toHaveLength(2);
    expect(lists[0].items.length + lists[1].items.length).toBe(100);
  });

  it('show text：text 块含用户写的说明', async () => {
    const textPkg: RecipePackage = {
      version: 1, language: 'zh', name: '说明', icon: { glyph: '说', color: '#059669' },
      intro: '介绍',
      abilities: [],
      page: { show: 'text', text: '这是这个插件的详细说明' },
    };
    const [p] = makeProvider(textPkg);
    const page = await p.getPage(makeCtx(), 'home');
    expect(() => validatePage(page)).not.toThrow();
    const textBlock = (page as any).blocks.find((b: any) => b.type === 'text' && b.text === '这是这个插件的详细说明');
    expect(textBlock).toBeDefined();
  });
});

describe('插件页上的图', () => {
  const checkinPkg: RecipePackage = {
    ...waterPkg, name: '打卡本', record: { fields: [{ key: 'f1', label: '完成', type: 'boolean' }] }, page: { show: 'records' },
  };
  const blocksOf = async (p: RecipeProvider) => validatePage(await p.getPage(makeCtx(), 'home')).blocks;

  it('Scenario 图在记录上面：简介和"你可以说"下面先是图，再是一条一条的记录；不调模型、不扣点', async () => {
    const credits = makeCredits();
    const model = makeModel('不该用到');
    const [p, book] = makeProvider(waterPkg, { credits, model } as any);
    await book.add('2026-12-22', { f1: 6 }, waterPkg.record!.fields, 'zh');
    await book.add('2026-12-23', { f1: 2 }, waterPkg.record!.fields, 'zh');
    const blocks = await blocksOf(p);
    expect(blocks.map(b => b.type)).toEqual(['text', 'text', 'chart', 'card_list']);
    expect(blocks[2]).toEqual({
      type: 'chart', kind: 'bar', value: '4', suffix: '杯一天', unit: '杯', note: '最近 14 天一共 8 杯，记了 2 天',
      from: '2026-12-10', to: '2026-12-23', ticks: [0, 2, 4, 6], points: [{ day: '2026-12-22', value: 6 }, { day: '2026-12-23', value: 2 }],
    });
    expect(credits.hasBalance).not.toHaveBeenCalled();
    expect(credits.consume).not.toHaveBeenCalled();
    expect(model.invoke).not.toHaveBeenCalled();
  });

  it('打卡往前取一年的记录：连着 60 天就写 60 天，不会只数到格子里那几周', async () => {
    const [p, book] = makeProvider(checkinPkg);
    for (let n = 60; n >= 1; n--) await book.add(subDays('2026-12-23', n), { f1: true }, checkinPkg.record!.fields, 'zh');
    expect((await blocksOf(p)).find(b => b.type === 'chart')).toMatchObject({ kind: 'month', value: '60', suffix: '天连续' });
  });

  it('好久没记、只记文字的没有图，以前的记录照常列出', async () => {
    const [old, oldBook] = makeProvider(waterPkg);
    await oldBook.add('2026-11-01', { f1: 6 }, waterPkg.record!.fields, 'zh');
    expect((await blocksOf(old)).map(b => b.type)).toEqual(['text', 'text', 'card_list']);
    const [inbox, inboxBook] = makeProvider({ ...inboxPkg, page: { show: 'records' } });
    await inboxBook.add('2026-12-23', { f1: '交报销单' }, inboxPkg.record!.fields, 'zh');
    expect((await blocksOf(inbox)).map(b => b.type)).not.toContain('chart');
  });

  it('没有能画的、还没有记录时，不多查一次', async () => {
    const readsOf = async (pkg: RecipePackage, value?: unknown) => {
      const [p, book] = makeProvider(pkg);
      if (value !== undefined) await book.add('2026-12-23', { f1: value }, pkg.record!.fields, 'zh');
      const recent = vi.spyOn(book, 'recent');
      await blocksOf(p);
      return recent.mock.calls.length;
    };
    expect(await readsOf({ ...inboxPkg, page: { show: 'records' } }, '交报销单')).toBe(1);
    expect(await readsOf(waterPkg)).toBe(1);
    expect(await readsOf(waterPkg, 2)).toBe(2);
  });

  it('画图要的记录没取到：只是没有图，列表照常打开；警告里只写错误的名字', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const [p, book] = makeProvider(waterPkg);
    await book.add('2026-12-23', { f1: 2 }, waterPkg.record!.fields, 'zh');
    const list = await book.recent('1970-01-01', 50);
    vi.spyOn(book, 'recent').mockResolvedValueOnce(list).mockRejectedValueOnce(new Error('Query read timeout: 杯数'));
    expect((await blocksOf(p)).map(b => b.type)).toEqual(['text', 'text', 'card_list']);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toBe('自建插件 u-test0001 没取到画图要的记录：Error');
    warn.mockRestore();
  });

  it('没选"显示最近的记录"的不放图；每日卡片也没有图', async () => {
    const [p, book] = makeProvider({ ...waterPkg, page: { show: 'text', text: '说明' }, daily: { source: 'records_summary' } });
    await book.add('2026-12-22', { f1: 6 }, waterPkg.record!.fields, 'zh');
    expect((await blocksOf(p)).map(b => b.type)).not.toContain('chart');
    expect((await p.dailyCard!(makeCtx())).blocks.map(b => b.type)).toEqual(['text']);
  });

  it('Scenario 记错了一个大得离谱的数：页面照常打开，别的日子照画，这一条也列着、能删掉', async () => {
    const [p, book] = makeProvider(waterPkg);
    await book.add('2026-12-21', { f1: 6 }, waterPkg.record!.fields, 'zh');
    const wrong = await book.add('2026-12-22', { f1: 9e20 }, waterPkg.record!.fields, 'zh');
    const blocks = await blocksOf(p);
    expect(blocks.find(b => b.type === 'chart')).toMatchObject({ points: [{ day: '2026-12-21', value: 6 }] });
    expect((blocks.find(b => b.type === 'card_list') as any).items).toHaveLength(2);
    await p.handleAction(makeCtx(), { action: 'delete_record', payload: { recordId: wrong.id } });
    expect(book.records.map(r => r.data)).toEqual([{ f1: 6 }]);
  });
});

describe.skipIf(!ds)('插件页上的图（真的连库）', () => {
  it('图按全部记录算：60 条都算进去，下面的列表只列 50 条', async () => {
    await ds!.query('TRUNCATE plugin_records RESTART IDENTITY');
    await ds!.query(
      `INSERT INTO plugin_records (user_id, plugin_id, day, data)
       SELECT 1, 'u-test0001', '2026-12-22'::date - (i % 3), '{"f1": 1}' FROM generate_series(1, 60) i`,
    );
    const p = new RecipeProvider('u-test0001', '1', waterPkg, {
      records: new RecipeRecordsService(ds!), credits: makeCredits(), model: makeModel(''),
    } as unknown as RecipeDeps);
    const { blocks } = await p.getPage(makeCtx({ userId: '1' }), 'home');
    expect(blocks.find(b => b.type === 'chart')).toMatchObject({
      note: '最近 14 天一共 60 杯，记了 3 天',
      points: [{ day: '2026-12-20', value: 20 }, { day: '2026-12-21', value: 20 }, { day: '2026-12-22', value: 20 }],
    });
    expect((blocks.find(b => b.type === 'card_list') as any).items).toHaveLength(50);
  });
});

describe('onUninstall', () => {
  it('调用 deps.records.clear(userId, id)', async () => {
    const book = makeBook();
    const recordsDep = makeRecordsDep(book);
    const [p] = makeProvider(waterPkg, { records: recordsDep as any });
    await p.onUninstall('u1', {} as any);
    expect(recordsDep.clear).toHaveBeenCalledWith('u1', 'u-test0001', {});
  });
});

describe('delete_record 和 pick_record 边界用例', () => {
  it('delete_record 没有 recordId → 正常页，toast 为 undefined', async () => {
    const [p] = makeProvider(waterPkg);
    const result = await p.handleAction(makeCtx(), { action: 'delete_record' });
    expect(() => validatePage((result as any).page)).not.toThrow();
    expect((result as any).toast).toBeUndefined();
  });

  it('delete_record 传了已不存在的 id → toast 为 undefined，记录本不变', async () => {
    const [p, book] = makeProvider(waterPkg);
    const ctx = makeCtx();
    await book.add('2026-12-23', { f1: 1 }, waterPkg.record!.fields, 'zh');
    const result = await p.handleAction(ctx, { action: 'delete_record', payload: { recordId: 'stale-999' } });
    expect((result as any).toast).toBeUndefined();
    expect(book.records).toHaveLength(1); // 未删除
  });

  it('pick_record 传了已不存在的 id → 正常页（无确认 notice）', async () => {
    const [p, book] = makeProvider(waterPkg);
    const ctx = makeCtx();
    await book.add('2026-12-23', { f1: 1 }, waterPkg.record!.fields, 'zh');
    const result = await p.handleAction(ctx, { action: 'pick_record', payload: { recordId: 'stale-999' } });
    const page = (result as any).page;
    expect(() => validatePage(page)).not.toThrow();
    const hasNotice = page.blocks.some((b: any) => b.type === 'notice');
    expect(hasNotice).toBe(false);
  });
});

// ─── 练习计划：能排的那份、看计划、插件页 ─────────────────────────────────────

describe('练习计划', () => {
  const add = { action: 'add_record' as const, when: '用户说做了几个时', example: '今天做了 12 个' };
  const recent = { action: 'show_recent' as const, when: '用户问最近做了几个时' };
  const suggest = { action: 'suggest_tasks' as const, when: '用户说整理时', prompt: '整理', recentDays: 31 };
  const record: RecipePackage['record'] = { fields: [{ key: 'f1', label: '个数', type: 'number', unit: '个' }] };
  const remind = { times: ['21:00'], days: [1, 2, 3, 4, 5, 6, 7], text: '今天练了吗？' };
  const viewOf = (p: RecipeProvider) => p.capabilities.find(c => c.name === 'view_plan')!;
  const PLAN_BLOCKS = [
    { type: 'section', title: '第 1–4 周 · 打基础' },
    { type: 'card_list', items: [{ title: '跪姿俯卧撑', body: '每周 3 次，每次 20 分钟\n膝盖着地，胸口贴近地面再撑起来' }] },
    { type: 'text', text: '练到：一次能做 15 个跪姿的' },
    { type: 'section', title: '第 5–8 周 · 上强度' },
    { type: 'card_list', items: [{ title: '标准俯卧撑', body: '每周 3 次，每次 20 分钟' }] },
    { type: 'text', text: '练到：一次能做 12 个' },
    { type: 'section', title: '第 9–12 周 · 冲目标' },
    { type: 'card_list', items: [{ title: '递增组', body: '每周 3 次，每次 20 分钟' }] },
    { type: 'text', text: '练到：一次能做 25 个' },
  ];

  it('有计划的能取到那份能排的计划；没有计划的取不到，也没有看计划', () => {
    expect(makeProvider(PUSHUPS)[0].practicePlan).toEqual(toPracticePlan('u-test0001', PUSHUPS));
    const [water] = makeProvider(waterPkg);
    expect(water.practicePlan).toBeUndefined();
    expect(viewOf(water)).toBeUndefined();
  });

  it('Scenario 三项本事加一份计划：六项能力，看计划排在最后、只读，通过登记检查', () => {
    const [p] = makeProvider({ ...PUSHUPS, record, abilities: [add, recent, suggest] });
    expect(p.capabilities.map(c => c.name)).toEqual(['add_record', 'show_recent', 'suggest_tasks', 'list_records', 'remove_records', 'view_plan']);
    expect(viewOf(p).changesData).toBe(false);
    expect(() => validateProviders([p])).not.toThrow();
  });

  it('只有计划的插件：能力只有看计划，通过登记检查；中英文插件每一处都写到最长也一样', () => {
    const [p] = makeProvider(PUSHUPS);
    expect(p.capabilities.map(c => c.name)).toEqual(['view_plan']);
    for (const pkg of [PUSHUPS, fullestPlan('zh'), fullestPlan('en')]) {
      expect(() => validateProviders([makeProvider(pkg)[0]]), pkg.language).not.toThrow();
    }
  });

  it('看计划：给秘书全部内容，没有开始前的问题、起步说明和参考链接；附一张卡片，一段一小格', async () => {
    const [p] = makeProvider(PUSHUPS);
    const { result, card } = await viewOf(p).invoke(makeCtx(), {});
    expect(result).toEqual({
      planId: 'u-test0001', name: '俯卧撑',
      stages: [
        {
          index: 1, name: '打基础', weeks: 4, weekFrom: 1, weekTo: 4, outcome: '一次能做 15 个跪姿的',
          practices: [{ code: 's1p1', title: '跪姿俯卧撑', minutes: 20, timesPerWeek: 3, howTo: '膝盖着地，胸口贴近地面再撑起来' }],
        },
        { index: 2, name: '上强度', weeks: 4, weekFrom: 5, weekTo: 8, outcome: '一次能做 12 个', practices: [{ code: 's2p1', title: '标准俯卧撑', minutes: 20, timesPerWeek: 3, howTo: '' }] },
        { index: 3, name: '冲目标', weeks: 4, weekFrom: 9, weekTo: 12, outcome: '一次能做 25 个', practices: [{ code: 's3p1', title: '递增组', minutes: 20, timesPerWeek: 3, howTo: '' }] },
      ],
    });
    expect(JSON.stringify(result)).not.toMatch(/questions|startRule|links/);
    expect(validateChatCard(card)).toEqual({ title: '俯卧撑', blocks: [{ type: 'card_list', items: [
      { title: '第 1–4 周 · 打基础', body: '跪姿俯卧撑，每周 3 次，每次 20 分钟' },
      { title: '第 5–8 周 · 上强度', body: '标准俯卧撑，每周 3 次，每次 20 分钟' },
      { title: '第 9–12 周 · 冲目标', body: '递增组，每周 3 次，每次 20 分钟' },
    ] }] });
  });

  it('Scenario 打开俯卧撑插件：依次是简介、你可以说、三段计划，没有任何按钮和动作', async () => {
    const [p] = makeProvider(PUSHUPS);
    const page = validatePage(await p.getPage(makeCtx(), 'home'));
    expect(page).toEqual({ title: '俯卧撑', blocks: [{ type: 'text', text: '一共 12 周，每周 3 次' }, { type: 'text', text: '你可以说"开始练俯卧撑"' }, ...PLAN_BLOCKS] });
    expect(JSON.stringify(page)).not.toMatch(/action|buttons/);
  });

  it('还有别的积木时：先写开始的那句，再是本事的例句；计划在几点提醒下面、记录上面', async () => {
    const [p, book] = makeProvider({ ...PUSHUPS, record, remind, abilities: [add, recent], page: { show: 'records' } });
    await book.add('2026-12-23', { f1: 12 }, record!.fields, 'zh');
    const { blocks } = validatePage(await p.getPage(makeCtx(), 'home'));
    expect(blocks.slice(0, 3)).toEqual([
      { type: 'text', text: '一共 12 周，每周 3 次' }, { type: 'text', text: '你可以说"开始练俯卧撑""今天做了 12 个"' }, { type: 'text', text: '每天 21:00 手机提醒你："今天练了吗？"' },
    ]);
    expect(blocks.slice(3, 12)).toEqual(PLAN_BLOCKS);
    expect(blocks.slice(12).map(b => b.type)).toEqual(['chart', 'card_list']);
    const en = validatePage(await p.getPage(makeCtx({ language: 'en' }), 'home')).blocks;
    expect(en[1]).toEqual({ type: 'text', text: 'You can say "开始练俯卧撑" or "今天做了 12 个"' });
    // 计划照插件自己的语言写，和官方方案一样
    expect(en.slice(3, 12)).toEqual(PLAN_BLOCKS);
  });

  it('点一条记录问要不要删时：计划还在上面，问的话只出现在记录那里', async () => {
    const [p, book] = makeProvider({ ...PUSHUPS, record, abilities: [add], page: { show: 'records' } });
    const { id } = await book.add('2026-12-23', { f1: 12 }, record!.fields, 'zh');
    const { page } = await p.handleAction(makeCtx(), { action: 'pick_record', payload: { recordId: id } });
    expect(page!.blocks.slice(2, 11)).toEqual(PLAN_BLOCKS);
    expect(page!.blocks.slice(11).map(b => b.type)).toEqual(['chart', 'card_list', 'notice', 'buttons']);
  });

  it('英文插件：插件页和卡片都是英文', async () => {
    const stages = [{ name: 'Basics', weeks: 1, outcome: '15 in a row', practices: [{ title: 'Knee push-ups', timesPerWeek: 3, minutes: 20, howTo: 'Knees down' }] }];
    const [p] = makeProvider({ ...PUSHUPS, language: 'en', name: 'Push-ups', plan: { start: 'Start push-ups', stages } });
    const { blocks } = validatePage(await p.getPage(makeCtx({ language: 'en' }), 'home'));
    expect(blocks.slice(1)).toEqual([
      { type: 'text', text: 'You can say "Start push-ups"' },
      { type: 'section', title: 'Week 1 · Basics' }, { type: 'card_list', items: [{ title: 'Knee push-ups', body: '3× a week, 20 min\nKnees down' }] }, { type: 'text', text: 'Goal: 15 in a row' },
    ]);
    expect((await viewOf(p).invoke(makeCtx(), {})).card).toEqual({ title: 'Push-ups', blocks: [{ type: 'card_list', items: [{ title: 'Week 1 · Basics', body: 'Knee push-ups, 3× a week, 20 min' }] }] });
  });

  it('每一处都写到最长：插件页和看计划的卡片照样合格', async () => {
    for (const language of ['zh', 'en'] as const) {
      const [p, book] = makeProvider({ ...fullestPlan(language), record, remind, abilities: [add, recent, suggest], page: { show: 'records' } });
      for (let i = 0; i < 60; i++) await book.add('2026-12-23', { f1: i }, record!.fields, 'zh');
      expect(validatePage(await p.getPage(makeCtx(), 'home')).blocks.filter(b => b.type === 'section')).toHaveLength(6);
      const { blocks } = validateChatCard((await viewOf(p).invoke(makeCtx(), {})).card);
      expect(blocks.flatMap(b => (b.type === 'card_list' ? b.items : []))).toHaveLength(6);
    }
  });
});

describe('getPage 无 page 字段', () => {
  it('插件包没有 page → getPage 恰好返回一个块（intro 文字块）', async () => {
    const noPagePkg: RecipePackage = {
      version: 1, language: 'zh', name: '无页插件', icon: { glyph: '无', color: '#059669' },
      intro: '只有本事',
      abilities: [{ action: 'ask_model', when: '用户问时', prompt: '回答' }],
    };
    const [p] = makeProvider(noPagePkg);
    const page = await p.getPage(makeCtx(), 'home');
    expect(() => validatePage(page)).not.toThrow();
    expect((page as any).blocks).toHaveLength(1);
    expect((page as any).blocks[0]).toEqual({ type: 'text', text: '只有本事' });
  });
});
