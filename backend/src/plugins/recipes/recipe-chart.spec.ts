import { describe, expect, it } from 'vitest';
import { chartData, chartKind, chartRecordsFrom, ticksFor } from './recipe-chart';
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
