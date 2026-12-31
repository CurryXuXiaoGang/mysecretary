import { describe, expect, it } from 'vitest';
import { dateText } from './date.util';

describe('dateText', () => {
  it.each([
    ['2026-12-31', '12月31日', 'Dec 31'],
    ['2026-03-05', '3月5日', 'Mar 5'],
    ['2027-01-01', '2027年1月1日', 'Jan 1, 2027'],
    ['2025-06-30', '2025年6月30日', 'Jun 30, 2025'],
  ])('今天是 2026-12-30，%s 写成"%s"、"%s"：不同年的带上年份', (date, zh, en) => {
    expect([dateText(date, '2026-12-30', 'zh'), dateText(date, '2026-12-30', 'en')]).toEqual([zh, en]);
  });

  it('不会弄错是哪一年时可以不带年份', () => {
    expect([dateText('2027-01-01', '2026-12-30', 'zh', false), dateText('2027-01-01', '2026-12-30', 'en', false)]).toEqual(['1月1日', 'Jan 1']);
  });
});
