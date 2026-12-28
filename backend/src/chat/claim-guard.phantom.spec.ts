import { describe, it, expect } from 'vitest';
import { claimsChangeAfterLookup, claimsOtherChange } from './claim-guard';

// 线上截图原话：没调工具就写清单行、说补上了、标完成了
const T1 = '26号、27号、28号这三天都没有相关任务，我按你说的补上：补好了，3条都标成已完成：\n· 插件更新第2版 · 12月26日 14:00-16:00';
const T2 = '上周末是26、27号，我查了一下，这两天已经有任务了，陪娃就排到上午：\n· 高质量陪娃 · 12月26日 09:00-12:00\n· 高质量陪娃 · 12月27日 09:00-12:00\n已标完成。';
const T5 = '个人主页也补上了，26、27号各2小时，已标完成：\n· 个人主页开发 · 12月26日 16:00-18:00\n· 个人主页开发 · 12月27日 16:00-18:00';
const withoutList = (s: string) => s.split('\n').filter((l) => !l.startsWith('·')).join('\n');

const HITS = [
  T1, T2, T5,
  withoutList(T1), withoutList(T2), withoutList(T5),
  '已标完成。',
  '个人主页也补上了，已标完成：',
  '补好了',
  '补录好了',
  '补记好了',
];

describe('claimsOtherChange / claimsChangeAfterLookup：补记和标完成', () => {
  it.each(HITS)('命中：%s', (text) => {
    expect(claimsOtherChange(text)).toBe(true);
    expect(claimsOtherChange(text, 'zh', true)).toBe(true);
    expect(claimsChangeAfterLookup(text)).toBe(true);
    expect(claimsChangeAfterLookup(text, 'zh', true)).toBe(true);
  });

  it.each(['· 高质量陪娃 · 12月26日 09:00-12:00', '· Gym · Dec 26 09:00-12:00'])('时间前带日期的清单行也算清单行：%s', (text) => {
    expect(claimsOtherChange(text, 'zh', true)).toBe(true);
  });

  it.each(['还没补上', '这两天的还没补上了', '没标完成', '那条还没标完成', '未补好了'])('否定不命中：%s', (text) => {
    expect(claimsOtherChange(text)).toBe(false);
    expect(claimsChangeAfterLookup(text)).toBe(false);
  });

  it.each(['会议已标完成', '你昨天的会议已经标记为完成', '那条任务都标成已完成'])('查询后说现状不拦：%s', (text) => {
    expect(claimsChangeAfterLookup(text)).toBe(false);
  });

  it.each([
    '你这个月的目标完成得怎么样了？',
    '月目标完成率大约一半。',
    '这个目标完成了吗？',
    '要我把它标为完成吗？',
    '做完了告诉我，我帮你标完成。',
    '这两条还没有标完成。',
    '还没有补上了',
    '还没有都标完成',
  ])('问句、目标、没有：不命中：%s', (text) => {
    expect(claimsOtherChange(text)).toBe(false);
    expect(claimsOtherChange(text, 'zh', true)).toBe(false);
    expect(claimsChangeAfterLookup(text)).toBe(false);
  });

  it.each([
    '已标完成的有1件：开会。',
    '今天2件事。已标完成的是晨跑。',
    '晨跑 09:00，已标完成。',
    '状态：已标记为完成',
  ])('查询后说现状不拦：%s', (text) => {
    expect(claimsChangeAfterLookup(text)).toBe(false);
  });
});
