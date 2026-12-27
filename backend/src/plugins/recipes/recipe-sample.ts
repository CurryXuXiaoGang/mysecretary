// backend/src/plugins/recipes/recipe-sample.ts
// 最后一步"建好以后是这样"里的示例数据：从用户写的那句话里取，说"刚喝了两杯水"，卡片上就是 2 杯。
// 只求常见的说法对得上，认不出的用默认值；保存以后真的记录由秘书的模型来填，不走这里
import type { RecipeField } from './recipe-package';
import { round6 } from './recipe-stats';

const ZH_DIGITS = '零一二三四五六七八九';
const EN_ONES = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen',
];
const EN_TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const ZH_NUMBER = `[${ZH_DIGITS}两十](?:[${ZH_DIGITS}十百千万]|(?<=[百千万])两)*`;
const EN_NUMBER = `\\b(?:(?:${EN_TENS.join('|')})(?:[- ](?:${EN_ONES.slice(1, 10).join('|')}))?|${EN_ONES.join('|')}|half)\\b(?: hundred\\b| thousand\\b)?(?: and a half\\b)?`;
const NUMBER = `\\d+(?:\\.\\d+)?(?:\\s*万)?|${ZH_NUMBER}|半|${EN_NUMBER}`;

// 数字后面跟着量词才像是数量："三明治""一起"里的也是数字
const MEASURE = '[个位次遍回组杯瓶碗份盒包袋片粒颗块元角分毛斤两克吨米步里页章节本篇字句题集首张件条支根只头双套圈层趟口顿天周年岁度秒小公厘毫升刻]';

// 几点、几月几号、星期几、第几次不是要记的数
const N = '[\\d一二两三四五六七八九十]+';
const NOT_AMOUNTS = [
  `${N}\\s*点(?:半|钟|整|\\s*${N}\\s*[分刻]|(?:[二三四五]?十[一二三四五六七八九]?|[0-5]\\d)(?!\\s*${MEASURE}))?`,
  '\\d{1,2}[:：][0-5]\\d(?:\\s*[ap]m\\b)?', "\\d{1,2}\\s*(?:[ap]m\\b|o'clock)",
  `${N}\\s*月(?:\\s*${N}\\s*[日号])?`, `${N}\\s*[日号]`, '(?:19|20)\\d\\d\\s*年',
  '(?:周|星期|礼拜)[一二三四五六日天](?!\\s*[次回遍杯个顿趟])', `第\\s*${N}`,
  '\\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.? \\d{1,2}\\b', '\\d+(?:st|nd|rd|th)\\b',
].map(source => new RegExp(source, 'gi'));

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function zhToNumber(s: string): number {
  let total = 0;
  let section = 0;
  let digit = 0;
  let times = 1;
  for (const ch of s) {
    if (ch === '万') {
      total = (total + section + digit) * 10_000;
      [section, digit, times] = [0, 0, 10_000];
    } else if ('十百千'.includes(ch)) {
      times = { 十: 10, 百: 100, 千: 1000 }[ch]!;
      section += (digit || 1) * times;
      digit = 0;
    } else {
      digit = ch === '两' ? 2 : ZH_DIGITS.indexOf(ch);
      if (ch === '零') times = 1;
    }
  }
  // "一百二"是 120，"一百零二"是 102
  return total + section + digit * Math.max(1, times / 10);
}

function toNumber(s: string): number {
  if (/^\d/.test(s)) return parseFloat(s) * (s.endsWith('万') ? 10_000 : 1);
  if (s === '半') return 0.5;
  if (!/^[a-z]/i.test(s)) return zhToNumber(s);
  const [first, second = ''] = s.toLowerCase().split(/[- ]/);
  const tens = EN_TENS.indexOf(first);
  const n = first === 'half' ? 0.5 : tens < 0 ? EN_ONES.indexOf(first) : (tens + 2) * 10 + Math.max(0, EN_ONES.indexOf(second));
  return n * (/ hundred/i.test(s) ? 100 : / thousand/i.test(s) ? 1000 : 1) + (/ half$/i.test(s) ? 0.5 : 0);
}

/** 话里的一个数：after 是它后面的文字；vague 表示不太像数量（"一口气""二十俯卧撑"），有别的就先用别的 */
interface Amount { at: number; n: number; after: string; counted: boolean; vague: boolean }

function amountsIn(say: string, units: string[]): Amount[] {
  const unit = units.map(u => `${escaped(u)}|`).join('');
  // "10,000"去掉逗号；"三点五公里""三十七点二"换成 3.5、37.2（"下午三点五杯""三点五分"里的是几点）
  const plain = say.replace(/(\d),(?=\d{3}(?!\d))/g, '$1').replace(
    new RegExp(`(?<![午上晚晨早])(${ZH_NUMBER})点([${ZH_DIGITS}]+)(\\s*(?:${unit}(?![分刻])${MEASURE}))?`, 'g'),
    (all: string, whole: string, rest: string, measure = '') => (measure !== '' || zhToNumber(whole) > 24
      ? `${zhToNumber(whole)}.${[...rest].map(ch => ZH_DIGITS.indexOf(ch)).join('')}${measure}` : all),
  );
  const text = NOT_AMOUNTS.reduce((s, re) => s.replace(re, ' '), plain);

  const found: Amount[] = [];
  const re = new RegExp(NUMBER, 'gi');
  for (let m = re.exec(text); m; m = re.exec(text)) {
    let n = toNumber(m[0]);
    let after = text.slice(re.lastIndex).trimStart();
    // "七个半小时""两杯半"多半个；"十二块五"多五毛，"35 块一份"不多
    const half = new RegExp(`^(?:个半|(?:${unit}${MEASURE})半)`).exec(after);
    const cents = new RegExp(`^[块元]\\s*([\\d${ZH_DIGITS}])(?=[毛角钱\\s]|$|[^\\p{L}\\d.])`, 'u').exec(after);
    if (half) n += 0.5;
    if (cents) n += (/\d/.test(cents[1]) ? Number(cents[1]) : ZH_DIGITS.indexOf(cents[1])) / 10;
    if (half || cents) re.lastIndex = text.length - after.length + (half ?? cents)![0].length;
    if (half?.[0] === '个半') after = after.slice(2);
    after = after.replace(/^个(?=小时|钟头|月)/, '');

    const counted = new RegExp(`^(?:${unit}${MEASURE})`).test(after);
    const alone = after === '' || /^[^\p{L}\d]/u.test(after);
    // 单个中文数字后面不是量词也没停顿，是词的一部分："三明治""零食""一起"
    if (!counted && !alone && /^[^\da-z]$/i.test(m[0])) continue;
    const vague = /^(?:一|one)$/i.test(m[0]) || (!counted && !alone && !/^[\da-z]/i.test(m[0])) || /\bat\s*$/i.test(text.slice(0, m.index));
    found.push({ at: m.index, n, after, counted, vague });
  }
  return found;
}

/** 按例句给每个字段一个示例值，取不到的用默认：数字 1、是、第一个选项；只有文字字段时用 fallbackText */
export function sampleValues(fields: RecipeField[], say: string, fallbackText: string): Record<string, unknown> {
  const numberFields = fields.filter(f => f.type === 'number');
  const units = numberFields.flatMap(f => (f.unit ? [f.unit] : []));
  const rest = amountsIn(say, units);
  const numbers = new Map<string, number>();

  // 先认后面跟着单位的（"5 公里"；"35 块"就是 35 元，cup 就是 cups）
  const hasUnit = (x: Amount, unit: string) =>
    x.after.toLowerCase().startsWith(unit.toLowerCase().replace(/(?<=[a-z]{2})s$/, '')) || (unit === '元' && x.after.startsWith('块'));
  for (const f of numberFields) {
    const i = f.unit ? rest.findIndex(x => hasUnit(x, f.unit!)) : -1;
    if (i >= 0) numbers.set(f.key, rest.splice(i, 1)[0].n);
  }
  // 剩下的挑最像的几个，再按说的顺序放：要的是元，"两杯咖啡 35"里就是 35
  const left = numberFields.filter(f => !numbers.has(f.key));
  const weight = (x: Amount) => (x.vague ? 0 : 2) + (x.counted && left.some(f => f.unit) ? 0 : 1);
  const best = [...rest].sort((a, b) => weight(b) - weight(a) || a.at - b.at).slice(0, left.length).sort((a, b) => a.at - b.at);
  best.forEach((x, i) => numbers.set(left[i].key, x.n));

  // 冒号后面的内容给第一个文字字段（8:30 里的冒号不算）；还有别的项时，那段只是一个数或一个选项就不算它的
  const tail = /(?:(?<!\d)\s*[:：]|[:：](?!\s*\d))\s*(.+)$/.exec(say)?.[1];
  const onlyNumber = new RegExp(`^(?:${NUMBER})\\s*(?:${units.map(u => `${escaped(u)}|`).join('')}${MEASURE}[钟钱里斤时]?|[a-z]*)[\\s。.!！]*$`, 'i');
  const isOther = (s: string) => onlyNumber.test(s.replace(/,/g, '')) || fields.some(f => f.options?.some(o => o.toLowerCase() === s.toLowerCase()));
  const onlyText = fields.every(f => f.type === 'text');
  // "登录页上线了；测试环境老是挂；明天先写周报"正好三段，记的也是三项：按顺序一段给一项
  const parts = (tail ?? say).split(/[;；]/).map(s => s.trim()).filter(s => s !== '');
  if (onlyText && fields.length > 1 && parts.length === fields.length) return Object.fromEntries(fields.map((f, i) => [f.key, parts[i]]));
  const text = onlyText ? tail ?? fallbackText : tail && !isOther(tail) ? tail : undefined;
  const firstText = fields.find(f => f.type === 'text');

  const said = say.toLowerCase();
  return Object.fromEntries(fields.flatMap((f): Array<[string, unknown]> => {
    if (f.type === 'number') return [[f.key, numbers.get(f.key) ?? 1]];
    if (f.type === 'boolean') return [[f.key, true]];
    if (f.type === 'choice') return [[f.key, f.options?.find(o => said.includes(o.toLowerCase())) ?? f.options?.[0]]];
    return f === firstText && text !== undefined ? [[f.key, text]] : [];
  }));
}

/** 前两周每天和那句话里的数差多少，从昨天往前：times 是要加起来的数的几倍，more 是只看最近一次的数多几个最小单位；空的那天没记 */
const BEFORE: Array<{ times: number; more: number } | null> = [
  { times: 3, more: 0 }, { times: 2, more: 1 }, { times: 4, more: 1 }, { times: 2, more: 0 }, null,
  { times: 3, more: 2 }, { times: 3, more: 1 }, { times: 2, more: 2 }, { times: 4, more: 3 }, null,
  { times: 3, more: 2 }, { times: 3, more: 3 }, { times: 2, more: 3 },
];

/** 那句话里的数的最后一位是多少：62.5 是 0.1，130 是 1 */
const lastDigit = (n: number) => 10 ** -(`${n}`.split('.')[1]?.length ?? 0);

/** 前两周每天的示例，从昨天往前，没记的那天是 null。由那句话里的数（sampleValues 的结果）推出来，有高有低，看得出图的样子；是 0 时按 1 推 */
export function samplesBefore(fields: RecipeField[], sample: Record<string, unknown>): Array<Record<string, unknown> | null> {
  return BEFORE.map(day => day && Object.fromEntries(fields.flatMap((f): Array<[string, unknown]> => {
    const said = sample[f.key];
    if (said === undefined) return [];
    if (typeof said !== 'number') return [[f.key, said]];
    return [[f.key, round6(f.agg === 'latest' ? said + day.more * lastDigit(said) : (said || 1) * day.times)]];
  })));
}
