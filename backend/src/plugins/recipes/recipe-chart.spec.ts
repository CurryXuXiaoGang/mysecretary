import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Language } from '../../i18n/language';
import { chartData, chartKind, chartRecordsFrom, recipeCharts, ticksFor } from './recipe-chart';
import type { RecipeField } from './recipe-package';
import type { RecipeRecord } from './recipe-records.service';
import { streakOf, subDays } from './recipe-stats';

const TODAY = '2026-12-25'; // 星期五
const weight: RecipeField = { key: 'f1', label: '体重', type: 'number', unit: '公斤', agg: 'latest' };
const water: RecipeField = { key: 'f1', label: '杯数', type: 'number', unit: '杯', agg: 'sum' };
const checkin: RecipeField = { key: 'f1', label: '完成', type: 'boolean' };

/** 按记的先后写，返回和记录本一样新的在前；值是 f1 的，也可以给一整条 */
function saved(...rows: Array<[day: string, value: unknown]>): RecipeRecord[] {
  return rows
    .map(([day, value], i) => ({
      id: `${i + 1}`, day, createdAt: new Date(0),
      data: typeof value === 'object' ? value as Record<string, unknown> : { f1: value },
    }))
    .sort((a, b) => (a.day === b.day ? Number(b.id) - Number(a.id) : a.day < b.day ? 1 : -1));
}

describe('哪种内容画哪种图', () => {
  it('只看最近一次的数画折线，要加起来的画柱子，是/否画格子，文字和选项不画', () => {
    const kinds = [weight, water, { ...water, agg: undefined }, checkin,
      { key: 'f1', label: '备注', type: 'text' as const }, { key: 'f1', label: '花在哪', type: 'choice' as const, options: ['吃饭', '交通'] }];
    expect(kinds.map(chartKind)).toEqual(['line', 'bar', 'bar', 'month', null, null]);
  });
});

describe('刻度', () => {
  it.each([
    [62.4, 64.2, [62, 63, 64, 65]],
    [0, 8, [0, 5, 10]],
    [0, 1280, [0, 500, 1000, 1500]],
    [120, 133, [120, 125, 130, 135]],
    [0, 0.4, [0, 0.2, 0.4]],
    [36.4, 37.1, [36, 36.5, 37, 37.5]],
    [-3, 5, [-5, 0, 5]],
    [62.5, 62.5, [61, 62, 63, 64]],
    [0, 0, [0, 0.5, 1]],
  ])('%s 到 %s', (min, max, expected) => {
    expect(ticksFor(min, max)).toEqual(expected);
  });

  it('不管数多大多小，都是 2 到 4 个，从小到大，包住全部的数', () => {
    const values = [-1e12, -99_999, -3.7, -0.000001, 0, 0.000001, 0.1, 0.3, 1, 2.5, 7, 99.9, 1000.000001, 86_400, 1e12];
    for (const min of values) {
      for (const max of values.filter(v => v >= min)) {
        const ticks = ticksFor(min, max);
        const about = `${min} 到 ${max}：${ticks.join('、')}`;
        expect(ticks.length, about).toBeGreaterThanOrEqual(2);
        expect(ticks.length, about).toBeLessThanOrEqual(4);
        expect(ticks.every((v, i) => i === 0 || v > ticks[i - 1]), about).toBe(true);
        expect(ticks[0] <= min && ticks[ticks.length - 1] >= max, about).toBe(true);
      }
    }
  });

  it('两个很大又几乎一样的数：刻度也不重复', () => {
    const ticks = ticksFor(19_546_880_962.596348, 19_546_880_962.59635);
    expect(new Set(ticks).size).toBe(ticks.length);
    expect(ticks[0]).toBeLessThanOrEqual(19_546_880_962.596348);
    expect(ticks[ticks.length - 1]).toBeGreaterThanOrEqual(19_546_880_962.59635);
  });

  it('不是有限的数：报错，不会一直算下去', () => {
    expect(() => ticksFor(0, Infinity)).toThrow('算不出刻度');
    expect(() => ticksFor(NaN, NaN)).toThrow('算不出刻度');
  });
});

describe('每天的数', () => {
  it('体重：一天取最后一次，从 30 天前画到今天，更早的不画', () => {
    const records = saved(['2026-11-25', 70], ['2026-11-26', 64], ['2026-12-24', 62.6], ['2026-12-24', 62.4]);
    expect(chartData(weight, records, TODAY)).toEqual({
      kind: 'line', from: '2026-11-26', to: TODAY, ticks: [62, 63, 64],
      points: [{ day: '2026-11-26', value: 64 }, { day: '2026-12-24', value: 62.4 }],
    });
  });

  it('Scenario 没记的那天空着：喝水一天合成一个数，没记的那天没有数，不是 0', () => {
    const records = saved(['2026-12-23', 2], ['2026-12-23', 3], ['2026-12-25', 3]);
    expect(chartData(water, records, TODAY)).toEqual({
      kind: 'bar', from: '2026-12-12', to: TODAY, ticks: [0, 2, 4, 6],
      points: [{ day: '2026-12-23', value: 5 }, { day: '2026-12-25', value: 3 }],
    });
  });

  it('柱子的刻度总是带上 0：都是大数、都是负数时也一样', () => {
    expect(chartData(water, saved(['2026-12-24', 120], ['2026-12-25', 133]), TODAY)!.ticks).toEqual([0, 50, 100, 150]);
    expect(chartData(water, saved(['2026-12-24', -2], ['2026-12-25', -7]), TODAY)!.ticks).toEqual([-10, -5, 0]);
  });

  it('打卡：同一天有"是"就算做了，只记了"否"是没做，没填的那天没有数', () => {
    const records = saved(['2026-12-22', false], ['2026-12-22', true], ['2026-12-23', false], ['2026-12-24', { f2: '只写了备注' }]);
    expect(chartData(checkin, records, TODAY)).toEqual({
      kind: 'month', from: '2026-11-23', to: TODAY,
      points: [{ day: '2026-12-22', value: 1 }, { day: '2026-12-23', value: 0 }],
    });
  });

  it('Scenario 月初打开也看得到前几周：1 月 1 日从 11 月 30 日那一周画起', () => {
    const december = Array.from({ length: 20 }, (_, i): [string, boolean] => [`2026-12-${String(i + 5).padStart(2, '0')}`, true]);
    const chart = chartData(checkin, saved(...december), '2027-01-01')!;
    expect(chart.from).toBe('2026-11-30');
    expect(chart.points).toHaveLength(20);
  });

  it('格子从这一周的周一往前 4 周画起：今天是周一、周日、闰年 2 月底都对', () => {
    const fromOf = (today: string) => chartData(checkin, saved([today, true]), today)!.from;
    expect(fromOf('2026-12-21')).toBe('2026-11-23');
    expect(fromOf('2026-12-27')).toBe('2026-11-23');
    expect(fromOf('2028-02-29')).toBe('2028-01-31');
  });

  it('问的天数比平时画的多就画那么多天，不够时照平时画；格子总是 5 周', () => {
    const fromOf = (field: RecipeField, asked: number) =>
      chartData(field, saved(['2026-12-25', field.type === 'boolean' ? true : 1]), TODAY, asked)!.from;
    expect([31, 7].map(n => fromOf(weight, n))).toEqual(['2026-11-25', '2026-11-26']);
    expect([25, 7].map(n => fromOf(water, n))).toEqual(['2026-12-01', '2026-12-12']);
    expect(fromOf(checkin, 31)).toBe('2026-11-23');
  });

  it('这段时间一天都没有数时没有图；今天以后的不算；超过 1 万亿的数不画', () => {
    expect(chartData(weight, saved(['2026-11-15', 62]), TODAY)).toBeNull();
    expect(chartData(water, saved(['2026-12-26', 5]), TODAY)).toBeNull();
    expect(chartData(weight, saved(['2026-12-23', 63], ['2026-12-24', 9e20]), TODAY)!.points).toEqual([{ day: '2026-12-23', value: 63 }]);
    expect(chartData(water, saved(['2026-12-24', 9e20]), TODAY)).toBeNull();
  });

  it('同一天有一条大得离谱：只去掉那一条，别的照样算；几条加起来才超过的也不画', () => {
    expect(chartData(water, saved(['2026-12-24', 3], ['2026-12-24', 9e20]), TODAY)!.points).toEqual([{ day: '2026-12-24', value: 3 }]);
    expect(chartData(weight, saved(['2026-12-24', 62.5], ['2026-12-24', 9e20]), TODAY)!.points).toEqual([{ day: '2026-12-24', value: 62.5 }]);
    expect(chartData(water, saved(['2026-12-24', 6e11], ['2026-12-24', 6e11], ['2026-12-25', 1]), TODAY)!.points).toEqual([{ day: '2026-12-25', value: 1 }]);
  });
});

describe('画图要取多早的记录', () => {
  const note: RecipeField = { key: 'f2', label: '备注', type: 'text' };

  it('只取要画的那些天；有是/否的取一年，连续几天才数得准；没有能画的不用取', () => {
    expect(chartRecordsFrom([water], TODAY)).toBe('2026-12-12');
    expect(chartRecordsFrom([water, weight, note], TODAY)).toBe('2026-11-26');
    expect(chartRecordsFrom([water], TODAY, 31)).toBe('2026-11-25');
    expect(chartRecordsFrom([water, checkin], TODAY)).toBe(subDays(TODAY, 365));
    expect(chartRecordsFrom([note], TODAY)).toBeNull();
  });
});

describe('连续几天', () => {
  it('Scenario 打卡今天还没记：从昨天往回数；今天记了就算上今天；中间断了就到那里为止', () => {
    const days = saved(['2026-12-20', true], ['2026-12-22', true], ['2026-12-23', true], ['2026-12-24', true]);
    expect(streakOf('f1', days, TODAY)).toBe(3);
    expect(streakOf('f1', [...saved([TODAY, true]), ...days], TODAY)).toBe(4);
    expect(streakOf('f1', [...saved([TODAY, false]), ...days], TODAY)).toBe(3);
    expect(streakOf('f1', saved(['2026-12-23', true]), TODAY)).toBe(0);
  });
});

describe('图上的文字', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  const chartsOf = (fields: RecipeField[], records: RecipeRecord[], language: Language = 'zh', askedDays?: number) =>
    recipeCharts('u-abcd1234', fields, records, TODAY, language, askedDays);
  /** 大字和小字连起来，和说明 */
  const words = (...args: Parameters<typeof chartsOf>) => chartsOf(...args).map(c => [[c.value, c.suffix].filter(Boolean).join(' '), c.note]);

  it('Scenario 体重画成一条线：大字是最近一次，说明写是哪天、比最早那天差多少；只有一张时不写是哪一项', () => {
    const records = saved(['2026-11-26', 64], ['2026-12-24', 62.6], ['2026-12-24', 62.4]);
    expect(chartsOf([weight], records)).toEqual([{
      type: 'chart', kind: 'line', value: '62.4', suffix: '公斤', unit: '公斤', note: '12-24，比 11-26 少了 1.6 公斤',
      from: '2026-11-26', to: TODAY, ticks: [62, 63, 64],
      points: [{ day: '2026-11-26', value: 64 }, { day: '2026-12-24', value: 62.4 }],
    }]);
  });

  it('多了、没变、没有单位', () => {
    expect(words([weight], saved(['2026-12-01', 62], ['2026-12-24', 62.3]))).toEqual([['62.3 公斤', '12-24，比 12-01 多了 0.3 公斤']]);
    expect(words([weight], saved(['2026-12-01', 62], ['2026-12-10', 65], ['2026-12-24', 62]))).toEqual([['62 公斤', '12-24，和 12-01 一样']]);
    expect(words([{ ...weight, unit: undefined }], saved(['2026-12-01', 7], ['2026-12-24', 5]))).toEqual([['5', '12-24，比 12-01 少了 2']]);
  });

  it('Scenario 只记过一天：已经有图，说明写再记一天就能连成线', () => {
    expect(words([weight], saved([TODAY, 62.5]))).toEqual([['62.5 公斤', '12-25，再记一天就能连成线']]);
  });

  it('喝水：大字是记了的那几天平均一天多少，说明写一共多少、记了几天；问得久就写问的天数', () => {
    const records = saved(['2026-12-02', 10], ['2026-12-23', 5], ['2026-12-25', 3]);
    expect(words([water], records)).toEqual([['4 杯一天', '最近 14 天一共 8 杯，记了 2 天']]);
    expect(words([water], records, 'zh', 25)).toEqual([['6 杯一天', '最近 25 天一共 18 杯，记了 3 天']]);
    expect(chartsOf([water], records)[0].unit).toBe('杯');
  });

  it('平均数不到 100 最多留一位小数，100 以上取整；没有单位也读得通', () => {
    const average = (field: RecipeField, ...values: number[]) =>
      words([field], saved(...values.map((v, i): [string, number] => [`2026-12-${20 + i}`, v])))[0][0];
    expect(average(water, 6, 5, 7, 8)).toBe('6.5 杯一天');
    expect(average(water, 1, 1, 2)).toBe('1.3 杯一天');
    expect(average({ ...water, unit: '元' }, 100, 101)).toBe('101 元一天');
    expect(average({ ...water, unit: undefined }, 3, 4)).toBe('3.5 一天');
    expect(average({ ...water, unit: 'km' }, 5, 5.4)).toBe('5.2 km 一天');
    expect(average({ ...water, unit: '元' }, -100, -101.4)).toBe('-101 元一天');
    expect(average({ ...water, unit: '元' }, 99.96)).toBe('100 元一天');
  });

  it('小数加起来不带一长串尾巴', () => {
    expect(words([water], saved(['2026-12-23', 0.1], ['2026-12-24', 0.2], ['2026-12-25', 0.3]))).toEqual([['0.2 杯一天', '最近 14 天一共 0.6 杯，记了 3 天']]);
  });

  it('打卡：连着的日子比格子还早也数得到；只记了"否"的那天不算做了', () => {
    const long = Array.from({ length: 50 }, (_, i): [string, boolean] => [subDays(TODAY, 50 - i), true]);
    expect(words([checkin], saved(...long))).toEqual([['50 天连续', '最近 5 周做了 32 天']]);
    expect(words([checkin], saved(['2026-12-22', false], ['2026-12-23', true], ['2026-12-24', true]))).toEqual([['2 天连续', '最近 5 周做了 2 天']]);
  });

  it('打卡：大字是连续几天，和每日卡片同一个算法；说明写最近 5 周做了几天', () => {
    const records = saved(['2026-11-20', true], ['2026-11-30', true], ['2026-12-22', true], ['2026-12-23', true], ['2026-12-24', true]);
    expect(words([checkin], records)).toEqual([['3 天连续', '最近 5 周做了 4 天']]);
    expect(chartsOf([checkin], records)[0]).not.toHaveProperty('ticks');
    expect(chartsOf([checkin], records)[0]).not.toHaveProperty('unit');
  });

  it('Scenario 好久没记：没有图；一条记录都没有也没有图', () => {
    expect(chartsOf([weight], saved(['2026-11-15', 62]))).toEqual([]);
    expect(chartsOf([weight, checkin], [])).toEqual([]);
  });

  it('Scenario 记账只画金额：选项和文字不画，只有一张时不写"金额"', () => {
    const fields: RecipeField[] = [
      { key: 'f1', label: '金额', type: 'number', unit: '元' },
      { key: 'f2', label: '花在哪', type: 'choice', options: ['吃饭', '交通'] },
      { key: 'f3', label: '备注', type: 'text' },
    ];
    const charts = chartsOf(fields, saved(['2026-12-24', { f1: 35, f2: '吃饭', f3: '午饭' }]));
    expect(charts.map(c => [c.kind, c.title, c.value])).toEqual([['bar', undefined, '35']]);
  });

  it('Scenario 要记的数很多：最多三张，按先后取有数的，每张写明是哪一项', () => {
    const fields = ['高压', '低压', '心率', '体温'].map((label, i): RecipeField => ({ key: `f${i + 1}`, label, type: 'number', agg: 'latest' }));
    expect(chartsOf(fields, saved([TODAY, { f1: 120, f2: 80, f3: 70, f4: 36.5 }])).map(c => c.title)).toEqual(['高压', '低压', '心率']);
    expect(chartsOf(fields, saved([TODAY, { f1: 120, f4: 36.5 }])).map(c => c.title)).toEqual(['高压', '体温']);
  });

  it('Scenario 记错了一个大得离谱的数：别的日子照画，大字是画得出来的最近一次', () => {
    const records = saved(['2026-12-20', 63], ['2026-12-23', 62.5], ['2026-12-24', 9e20]);
    expect(words([weight], records)).toEqual([['62.5 公斤', '12-23，比 12-20 少了 0.5 公斤']]);
  });

  it('有一张算坏了只少这一张，记一条警告，里面没有记录的内容', () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const broken: RecipeField = { key: 'f2', label: '步数', type: 'number', unit: '步'.repeat(30) };
    const charts = chartsOf([weight, broken], saved([TODAY, { f1: 62.5, f2: 8642 }]));
    expect(charts.map(c => c.kind)).toEqual(['line']);
    expect(charts[0]).not.toHaveProperty('title');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('u-abcd1234 的 f2');
    expect(warn.mock.calls[0][0]).not.toMatch(/8642|步/);
  });

  it('算的时候出了别的错：警告里只写错误的名字，不带里面的文字', () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const odd = { id: '1', day: TODAY, createdAt: new Date(0), get data(): Record<string, unknown> { throw new TypeError('记的是 8642 步'); } };
    expect(chartsOf([weight], [odd])).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('TypeError');
    expect(warn.mock.calls[0][0]).not.toContain('8642');
  });

  it('英文：读得通，没有汉字', () => {
    const kg: RecipeField = { key: 'f1', label: 'Weight', type: 'number', unit: 'kg', agg: 'latest' };
    const cups: RecipeField = { key: 'f1', label: 'Water', type: 'number', unit: 'cups' };
    const done: RecipeField = { key: 'f1', label: 'Done', type: 'boolean' };
    const all = [
      ...words([kg], saved(['2026-11-26', 64], ['2026-12-24', 62.4]), 'en'), ...words([kg], saved(['2026-11-26', 62], ['2026-12-24', 62.4]), 'en'),
      ...words([kg], saved(['2026-11-26', 62], ['2026-12-24', 62]), 'en'), ...words([kg], saved([TODAY, 62.5]), 'en'),
      ...words([cups], saved(['2026-12-23', 5], [TODAY, 3]), 'en'), ...words([{ ...cups, unit: undefined }], saved([TODAY, 3]), 'en'),
      ...words([done], saved(['2026-12-23', true], ['2026-12-24', true]), 'en'), ...words([done], saved([TODAY, true]), 'en'),
    ];
    expect(all).toEqual([
      ['62.4 kg', '12-24, down 1.6 kg from 11-26'], ['62.4 kg', '12-24, up 0.4 kg from 11-26'],
      ['62 kg', '12-24, same as 11-26'], ['62.5 kg', '12-25. Record one more day to draw a line'],
      ['4 cups a day', 'Last 14 days: 8 cups. Days saved: 2'], ['3 a day', 'Last 14 days: 3. Days saved: 1'],
      ['2 days in a row', 'Days done in the last 5 weeks: 2'], ['1 day in a row', 'Days done in the last 5 weeks: 1'],
    ]);
  });
});
