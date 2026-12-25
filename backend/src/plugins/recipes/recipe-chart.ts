// backend/src/plugins/recipes/recipe-chart.ts
// 记过的内容自动画成图。画哪种图由字段类型决定；每天的数和刻度都在这里算好，App 和网页版只负责画
import type { PluginChart } from '../plugin-output';
import type { RecipeField } from './recipe-package';
import type { RecipeRecord } from './recipe-records.service';
import { latestOf, mondayOf, round6, subDays, sumOf } from './recipe-stats';

/** 平时画多少天；格子固定画这一周和前 4 周 */
const LINE_DAYS = 30;
const BAR_DAYS = 14;
const WEEKS_BEFORE = 4;
/** 绝对值比它还大的数不画：多半是记错了，坐标也会写成科学计数法 */
const MAX_VALUE = 1e12;

/** 这个字段画哪种图；文字和选项不画 */
export function chartKind(field: RecipeField): PluginChart['kind'] | null {
  if (field.type === 'boolean') return 'month';
  if (field.type === 'number') return field.agg === 'latest' ? 'line' : 'bar';
  return null;
}

/** 图从哪天画起。askedDays 是用户问的天数，比平时画的多时画那么多天 */
function startOf(kind: PluginChart['kind'], today: string, askedDays: number): string {
  if (kind === 'month') return subDays(mondayOf(today), WEEKS_BEFORE * 7);
  return subDays(today, Math.max(kind === 'line' ? LINE_DAYS : BAR_DAYS, askedDays) - 1);
}

/** 画这些字段要从哪天的记录取起：是/否往前取一年，连续几天才数得准。没有能画的是 null */
export function chartRecordsFrom(fields: RecipeField[], today: string, askedDays = 0): string | null {
  const days = fields.flatMap(f => {
    const kind = chartKind(f);
    return kind === null ? [] : [kind === 'month' ? subDays(today, 365) : startOf(kind, today, askedDays)];
  });
  return days.length > 0 ? days.sort()[0] : null;
}

/** 刻度：1、2、5 乘 10 的几次方里最小、又不超过 4 个刻度的那一档，上下各取到整格 */
export function ticksFor(min: number, max: number): number[] {
  // 只有一个数或者全都一样：上下各放宽 1，线画在中间；都是 0 时画 0 到 1
  const [low, high] = min < max ? [min, max] : min === 0 ? [0, 1] : [min - 1, max + 1];
  // 数都收到了 6 位小数，一格最小就是 0.000001
  for (let power = Math.max(-6, Math.floor(Math.log10(high - low)) - 1); ; power++) {
    for (const unit of [1, 2, 5]) {
      const at = (i: number) => round6(i * unit * 10 ** power);
      let first = Math.round(low / at(1));
      let last = Math.round(high / at(1));
      if (at(first) > low) first--;
      if (at(last) < high) last++;
      if (last - first < 4) return Array.from({ length: last - first + 1 }, (_, i) => at(first + i));
    }
  }
}

export type ChartData = Pick<PluginChart, 'kind' | 'from' | 'to' | 'ticks' | 'points'>;

/** 一个字段的图上每天的数和刻度；records 新的在前。这段时间一天都没有数、或者这个字段不画时是 null */
export function chartData(field: RecipeField, records: RecipeRecord[], today: string, askedDays = 0): ChartData | null {
  const kind = chartKind(field);
  if (kind === null) return null;
  const from = startOf(kind, today, askedDays);
  const byDay = new Map<string, RecipeRecord[]>();
  for (const r of records) {
    if (r.day >= from && r.day <= today) byDay.set(r.day, [...(byDay.get(r.day) ?? []), r]);
  }
  const numberOf = (ofDay: RecipeRecord[]): number | undefined => {
    if (kind === 'line') return latestOf(field.key, ofDay);
    if (kind === 'bar') return sumOf(field.key, ofDay);
    const said = ofDay.map(r => r.data[field.key]);
    return said.includes(true) ? 1 : said.includes(false) ? 0 : undefined;
  };
  const points = [...byDay].flatMap(([day, ofDay]) => {
    const value = numberOf(ofDay);
    return value === undefined || Math.abs(value) > MAX_VALUE ? [] : [{ day, value: round6(value) }];
  }).sort((a, b) => (a.day < b.day ? -1 : 1));
  if (points.length === 0) return null;

  const values = points.map(p => p.value);
  // 柱子从 0 画起，刻度要带上 0
  const ticks = kind === 'bar' ? ticksFor(Math.min(0, ...values), Math.max(0, ...values)) : ticksFor(Math.min(...values), Math.max(...values));
  return { kind, from, to: today, ...(kind === 'month' ? {} : { ticks }), points };
}
