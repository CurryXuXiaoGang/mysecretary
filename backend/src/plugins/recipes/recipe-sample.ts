// backend/src/plugins/recipes/recipe-sample.ts
// 最后一步"建好以后是这样"里的示例数据：从用户写的那句话里取，说"刚喝了两杯水"，卡片上就是 2 杯
import type { RecipeField } from './recipe-package';

const ZH_DIGITS = '零一二三四五六七八九';
const EN_NUMBERS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const NUMBER_RE = new RegExp(`\\d+(?:\\.\\d+)?|[${ZH_DIGITS}两十百千]+|半|\\b(?:${EN_NUMBERS.join('|')})\\b`, 'gi');
// 几月几号、几点、星期几、"一下"里的数字不是要记的数
const NOT_AMOUNTS = [
  /[\d一二三四五六七八九十]+\s*(?:月(?:\s*[\d一二三四五六七八九十]+\s*[日号])?|[日号])/g,
  /(?:周|星期|礼拜)[一二三四五六日天]/g,
  /[\d一二两三四五六七八九十]+\s*(?:点|[:：](?=\d{2}))(?:半|[\d一二三四五六七八九十]+分?)?/g,
  /\b\d{1,2}\s*(?:am|pm)\b/gi,
  /一[下笔些直样起共会]/g,
];

// 中文数字后面跟着量词才像是数量；"三明治""零食"里的也是数字，实在没有别的才用它
const MEASURE_RE = /^[个位次遍回组杯瓶碗份盒包袋片粒颗块元角分毛斤两克吨米步里页章节本篇字句题集首张件条支根只头双套圈层趟口顿天周年岁度秒小公厘毫升刻]/;

function toNumber(s: string): number {
  if (/^\d/.test(s)) return Number(s);
  if (s === '半') return 0.5;
  const en = EN_NUMBERS.indexOf(s.toLowerCase());
  if (en >= 0) return en + 1;
  let total = 0;
  let digit = 0;
  for (const ch of s) {
    const times = { 十: 10, 百: 100, 千: 1000 }[ch];
    if (times) {
      total += (digit || 1) * times;
      digit = 0;
    } else {
      digit = ch === '两' ? 2 : ZH_DIGITS.indexOf(ch);
    }
  }
  return total + digit;
}

/** 按例句给每个字段一个示例值，取不到的用默认：数字 1、是、第一个选项；只有文字字段时用 fallbackText */
export function sampleValues(fields: RecipeField[], say: string, fallbackText: string): Record<string, unknown> {
  const amounts = NOT_AMOUNTS.reduce((s, re) => s.replace(re, ' '), say);
  const found = [...amounts.matchAll(NUMBER_RE)].map(m => {
    const after = amounts.slice(m.index + m[0].length).trimStart();
    return { n: toNumber(m[0]), after, sure: /^[\da-z]/i.test(m[0]) || MEASURE_RE.test(after) };
  }).sort((a, b) => Number(b.sure) - Number(a.sure));
  const numbers = new Map<string, number>();
  const take = (f: RecipeField, i: number) => {
    if (i >= 0 && i < found.length) numbers.set(f.key, found.splice(i, 1)[0].n);
  };
  const numberFields = fields.filter(f => f.type === 'number');
  // 先认后面跟着单位的（"5 公里"），剩下的按顺序
  for (const f of numberFields) if (f.unit) take(f, found.findIndex(x => x.after.startsWith(f.unit!)));
  for (const f of numberFields) if (!numbers.has(f.key)) take(f, 0);

  // 冒号后面的内容给第一个文字字段；还有别的项时，那段是数字或选项就不算它的
  const tail = /(?<!\d)\s*[:：]\s*(.+)$/.exec(say)?.[1];
  const onlyText = fields.every(f => f.type === 'text');
  const isOther = (s: string) => s.search(NUMBER_RE) >= 0 || fields.some(f => f.options?.includes(s));
  const text = onlyText ? tail ?? fallbackText : tail && !isOther(tail) ? tail : undefined;
  const firstText = fields.find(f => f.type === 'text');

  return Object.fromEntries(fields.flatMap((f): Array<[string, unknown]> => {
    if (f.type === 'number') return [[f.key, numbers.get(f.key) ?? 1]];
    if (f.type === 'boolean') return [[f.key, true]];
    if (f.type === 'choice') return [[f.key, f.options?.find(o => say.includes(o)) ?? f.options?.[0]]];
    return f === firstText && text !== undefined ? [[f.key, text]] : [];
  }));
}
