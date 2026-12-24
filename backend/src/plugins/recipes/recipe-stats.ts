// backend/src/plugins/recipes/recipe-stats.ts
// 记过的数字怎么算：看最近和每日汇总都用
import type { RecipeField } from './recipe-package';
import type { RecipeRecord } from './recipe-records.service';

/** 这几条里这个字段的合计；没有一条填过是 undefined。0.1 + 0.2 这样的小数相加会带一长串尾巴，统一收到 6 位小数 */
export function sumOf(key: string, records: RecipeRecord[]): number | undefined {
  const values = records.map(r => r.data[key]).filter((v): v is number => typeof v === 'number');
  return values.length > 0 ? Math.round(values.reduce((a, b) => a + b, 0) * 1e6) / 1e6 : undefined;
}

/** 这个字段最近一次的数：记录是新的在前，第一个填了的就是 */
export function latestOf(key: string, records: RecipeRecord[]): number | undefined {
  return records.map(r => r.data[key]).find((v): v is number => typeof v === 'number');
}

/** 每个字段一个数，按字段名放；没有一条填过这个字段的不放 */
export function numbersOf(fields: RecipeField[], records: RecipeRecord[], pickNumber: typeof sumOf): Record<string, number> {
  return Object.fromEntries(fields.flatMap(f => {
    const n = pickNumber(f.key, records);
    return n === undefined ? [] : [[f.label, n]];
  }));
}
