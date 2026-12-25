// backend/src/plugins/recipes/recipe-chart.ts
// 记过的内容自动画成图。画哪种图由字段类型决定；每天的数和刻度都在这里算好，App 和网页版只负责画
import { Logger } from '@nestjs/common';
import type { Language } from '../../i18n/language';
import { t } from '../../i18n/messages';
import { PluginOutputError, validateChatCard, type PluginChart } from '../plugin-output';
import type { RecipeField } from './recipe-package';
import type { RecipeRecord } from './recipe-records.service';
import { latestOf, mondayOf, round6, streakOf, subDays, sumOf } from './recipe-stats';

/** 平时画多少天；格子固定画这一周和前 4 周 */
const LINE_DAYS = 30;
const BAR_DAYS = 14;
const WEEKS_BEFORE = 4;
/** 绝对值比它还大的数不画：多半是记错了，坐标也会写成科学计数法 */
const MAX_VALUE = 1e12;
/** 一个插件最多画几张 */
const MAX_CHARTS = 3;

const logger = new Logger('RecipeChart');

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

/** 刻度：1、2、5 乘 10 的几次方里最小、又不超过 4 个刻度的那一档，上下各取到整格。算不出来时抛错 */
export function ticksFor(min: number, max: number): number[] {
  // 只有一个数或者全都一样：上下各放宽 1，线画在中间；都是 0 时画 0 到 1
  const [low, high] = min < max ? [min, max] : min === 0 ? [0, 1] : [min - 1, max + 1];
  // 数都收到了 6 位小数，一格最小就是 0.000001；数很大时浮点数分不出那么细，一格也跟着变大，免得相邻两个刻度一样
  const finest = Math.max(-6, Math.floor(Math.log10(Math.max(Math.abs(low), Math.abs(high)))) - 14);
  // 数都是有限的，十几档以内一定找得到；写上头，是怕万一传进来无穷大时停不下来，把整个后端卡住
  for (let power = Math.max(finest, Math.floor(Math.log10(high - low)) - 1); power <= 20; power++) {
    for (const unit of [1, 2, 5]) {
      const at = (i: number) => round6(i * unit * 10 ** power);
      let first = Math.round(low / at(1));
      let last = Math.round(high / at(1));
      if (at(first) > low) first--;
      if (at(last) < high) last++;
      if (last - first < 4) return Array.from({ length: last - first + 1 }, (_, i) => at(first + i));
    }
  }
  throw new RangeError('算不出刻度');
}

export type ChartData = Pick<PluginChart, 'kind' | 'from' | 'to' | 'ticks' | 'points'>;

/** 这条记录里这一项的数大得离谱，不画 */
const isHuge = (r: RecipeRecord, key: string) => typeof r.data[key] === 'number' && Math.abs(r.data[key]) > MAX_VALUE;

/** 一个字段的图上每天的数和刻度；records 新的在前。这段时间一天都没有数、或者这个字段不画时是 null */
export function chartData(field: RecipeField, records: RecipeRecord[], today: string, askedDays = 0): ChartData | null {
  const kind = chartKind(field);
  if (kind === null) return null;
  const from = startOf(kind, today, askedDays);
  const byDay = new Map<string, RecipeRecord[]>();
  for (const r of records) {
    if (r.day < from || r.day > today || isHuge(r, field.key)) continue;
    const ofDay = byDay.get(r.day);
    if (ofDay) ofDay.push(r);
    else byDay.set(r.day, [r]);
  }
  const numberOf = (ofDay: RecipeRecord[]): number | undefined => {
    if (kind === 'line') return latestOf(field.key, ofDay);
    if (kind === 'bar') return sumOf(field.key, ofDay);
    const said = ofDay.map(r => r.data[field.key]);
    return said.includes(true) ? 1 : said.includes(false) ? 0 : undefined;
  };
  const points = [...byDay].flatMap(([day, ofDay]) => {
    const value = numberOf(ofDay);
    // 每条都不大、一天加起来却超过的也不画
    return value === undefined || Math.abs(value) > MAX_VALUE ? [] : [{ day, value: round6(value) }];
  }).sort((a, b) => (a.day < b.day ? -1 : 1));
  if (points.length === 0) return null;

  const values = points.map(p => p.value);
  // 柱子从 0 画起，刻度要带上 0
  const ticks = kind === 'bar' ? ticksFor(Math.min(0, ...values), Math.max(0, ...values)) : ticksFor(Math.min(...values), Math.max(...values));
  return { kind, from, to: today, ...(kind === 'month' ? {} : { ticks }), points };
}

/** 图上面的大字、后面的小字和一行说明 */
function chartWords(
  field: RecipeField, data: ChartData, records: RecipeRecord[], language: Language,
): Pick<PluginChart, 'value' | 'suffix' | 'unit' | 'note'> {
  const say = (key: Parameters<typeof t>[0], params = {}) => t(key, params, language);
  const withUnit = (n: number) => (field.unit ? `${n} ${field.unit}` : `${n}`);
  const { kind, from, to, points } = data;
  const unit = field.unit ? { unit: field.unit } : {};

  if (kind === 'month') {
    const days = streakOf(field.key, records, to);
    const count = points.filter(p => p.value === 1).length;
    return {
      value: `${days}`, suffix: say(days === 1 ? 'recipe.chart.inARowOne' : 'recipe.chart.inARow'),
      note: say('recipe.chart.done', { weeks: WEEKS_BEFORE + 1, count }),
    };
  }
  if (kind === 'bar') {
    const total = round6(points.reduce((sum, p) => sum + p.value, 0));
    const average = total / points.length;
    // 中文里 km、ml 这样的单位后面空一格："5.2 km 一天"
    const gap = language === 'zh' && /[a-z]$/i.test(field.unit ?? '') ? ' ' : '';
    return {
      value: `${Math.abs(average) < 100 ? Math.round(average * 10) / 10 : Math.round(average)}`,
      suffix: say('recipe.chart.perDay', { unit: (field.unit ?? '') + gap }).trim(), ...unit,
      note: say('recipe.chart.total', {
        days: (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1, n: withUnit(total), count: points.length,
      }),
    };
  }
  const first = points[0];
  const last = points[points.length - 1];
  const change = round6(last.value - first.value);
  const key = points.length === 1 ? 'single' : change === 0 ? 'same' : change < 0 ? 'less' : 'more';
  return {
    value: `${last.value}`, ...(field.unit ? { suffix: field.unit } : {}), ...unit,
    note: say(`recipe.chart.${key}`, { day: last.day.slice(5), first: first.day.slice(5), n: withUnit(Math.abs(change)) }),
  };
}

/** 图上写的字连成一句，交给秘书：它看不到图，说的数要和图上的一样 */
export function chartSentence({ title, value, suffix, note }: PluginChart, language: Language): string {
  const said = [[value, suffix].filter(Boolean).join(' '), note].filter(Boolean).join(language === 'zh' ? '，' : '; ');
  return title ? `${title}${language === 'zh' ? '：' : ': '}${said}` : said;
}

/**
 * 记过的内容画成图，最多 3 张，按字段的先后取有数的；有几张时每张写明是哪一项。
 * records 新的在前，要从 chartRecordsFrom 那天取起。
 * 服务端检查是"一处不合格整页打不开"，所以每张各自先过一遍，算坏的只少这一张：不能让人连删掉那条记录都做不到
 */
export function recipeCharts(
  pluginId: string, fields: RecipeField[], records: RecipeRecord[], today: string, language: Language, askedDays = 0,
): PluginChart[] {
  const drawn: PluginChart[] = [];
  for (const field of fields) {
    if (drawn.length === MAX_CHARTS) break;
    try {
      const data = chartData(field, records, today, askedDays);
      if (data === null) continue;
      const chart: PluginChart = { type: 'chart', title: field.label, ...data, ...chartWords(field, data, records, language) };
      validateChatCard({ blocks: [chart] });
      drawn.push(chart);
    } catch (err) {
      // 检查报的原因里没有记录的内容；别的错误不一定，只写名字
      logger.warn(`自建插件 ${pluginId} 的 ${field.key} 画不出图：${err instanceof PluginOutputError ? err.message : (err as Error).name}`);
    }
  }
  // 只有一张时不用写是哪一项
  return drawn.length > 1 ? drawn : drawn.map(({ title: _title, ...chart }) => chart);
}
