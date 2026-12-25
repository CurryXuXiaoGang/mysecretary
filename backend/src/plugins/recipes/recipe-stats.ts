// backend/src/plugins/recipes/recipe-stats.ts
// 记过的内容怎么算、每日汇总怎么说
import type { Language } from '../../i18n/language';
import { t } from '../../i18n/messages';
import { saveExample, type RecipeField, type RecipePackage } from './recipe-package';
import type { RecipeRecord } from './recipe-records.service';

/** 往前 n 天的日期，YYYY-MM-DD */
export function subDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) - n * 86400000).toISOString().slice(0, 10);
}

/** 这一天所在那一周的周一 */
export function mondayOf(date: string): string {
  return subDays(date, (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7);
}

/** 0.1 + 0.2 这样的小数算出来会带一长串尾巴，统一收到 6 位小数 */
export const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** 这几条里这个字段的合计；没有一条填过是 undefined */
export function sumOf(key: string, records: RecipeRecord[]): number | undefined {
  const values = records.map(r => r.data[key]).filter((v): v is number => typeof v === 'number');
  return values.length > 0 ? round6(values.reduce((a, b) => a + b, 0)) : undefined;
}

/** 这个字段最近一次的数：记录是新的在前，第一个填了的就是 */
export function latestOf(key: string, records: RecipeRecord[]): number | undefined {
  return records.map(r => r.data[key]).find((v): v is number => typeof v === 'number');
}

/** 是/否连续几天：今天记了"是"就从今天往回数，还没有就从昨天数 */
export function streakOf(key: string, records: RecipeRecord[], today: string): number {
  const yes = new Set(records.filter(r => r.data[key] === true).map(r => r.day));
  let days = 0;
  for (let day = yes.has(today) ? today : subDays(today, 1); yes.has(day); day = subDays(day, 1)) days++;
  return days;
}

/** 从几条记录里算出一个字段的数：合计，或者最近一次 */
type PickNumber = (key: string, records: RecipeRecord[]) => number | undefined;

/** 每个字段一个数，按字段名放；没有一条填过这个字段的不放 */
export function numbersOf(fields: RecipeField[], records: RecipeRecord[], pickNumber: PickNumber): Record<string, number> {
  return Object.fromEntries(fields.flatMap(f => {
    const n = pickNumber(f.key, records);
    return n === undefined ? [] : [[f.label, n]];
  }));
}

/**
 * 每日汇总的文字：卡片在当天第一次打开聊天时出现，这时说今天几乎总是 0，所以说昨天，和昨天所在的那一周
 * （从周一到昨天；今天是周一时就是上周）。records 新的在前，要包含今天的
 */
export function summaryText(pkg: RecipePackage, records: RecipeRecord[], today: string, language: Language): string {
  const say = (key: Parameters<typeof t>[0], params = {}) => t(key, params, language);
  const yesterday = subDays(today, 1);
  const monday = mondayOf(yesterday);
  if (!records.some(r => r.day >= monday)) {
    const example = saveExample(pkg);
    return example ? say('recipe.summary.noneHint', { example }) : say('recipe.summary.none');
  }

  const ofYesterday = records.filter(r => r.day === yesterday);
  const ofWeek = records.filter(r => r.day >= monday && r.day <= yesterday);
  const week = (n: string) => say(mondayOf(today) === monday ? 'recipe.summary.thisWeek' : 'recipe.summary.lastWeek', { n });
  const join = (...parts: string[]) => parts.join(language === 'zh' ? '，' : '. ');
  const withUnit = (n: number, f: RecipeField) => (f.unit ? `${n} ${f.unit}` : `${n}`);

  const fields = pkg.record?.fields ?? [];
  const prefix = (f: RecipeField) =>
    fields.filter(x => x.type === 'number').length > 1 ? f.label + (language === 'zh' ? '：' : ': ') : '';
  const lines = fields.flatMap(f => {
    if (f.type === 'boolean') {
      const days = streakOf(f.key, records, today);
      if (days === 0) return [say('recipe.summary.streakNone', { label: f.label })];
      return [say(days === 1 ? 'recipe.summary.streakOne' : 'recipe.summary.streak', { label: f.label, days })];
    }
    if (f.type !== 'number') return [];
    if (f.agg === 'latest') {
      const last = records.find(r => typeof r.data[f.key] === 'number');
      if (!last) return [];
      return [prefix(f) + say('recipe.summary.latest', { n: withUnit(last.data[f.key] as number, f), day: last.day.slice(5) })];
    }
    const n = sumOf(f.key, ofYesterday);
    return [prefix(f) + join(
      n === undefined ? say('recipe.summary.yesterdayNone') : say('recipe.summary.yesterday', { n: withUnit(n, f) }),
      week(withUnit(sumOf(f.key, ofWeek) ?? 0, f)),
    )];
  });
  if (lines.length > 0) return lines.join('\n');

  // 没有数字和是/否可说：说记了几条
  return join(
    ofYesterday.length > 0 ? say('recipe.summary.yesterdayCount', { count: ofYesterday.length }) : say('recipe.summary.yesterdayNone'),
    week(say('recipe.summary.count', { count: ofWeek.length })),
  );
}
