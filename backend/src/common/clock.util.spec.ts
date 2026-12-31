import { describe, it, expect } from 'vitest';
import { addDays, clockIn, clockText, toMinutes, weekdayOf } from './clock.util';

describe('toMinutes', () => {
  it.each([
    ['10:00', 600],
    ['10:00:00', 600],
    ['09:05', 545],
    ['0:30', 30],
    ['24:00', 1440],
  ])('把 %s 解析成 %i 分钟', (text, minutes) => {
    expect(toMinutes(text)).toBe(minutes);
  });

  it.each([[null], [undefined], [''], ['abc'], ['25:00'], ['10:61'], ['10']])('解析不了的 %s 返回 null', (text) => {
    expect(toMinutes(text as never)).toBeNull();
  });
});

describe('addDays', () => {
  it.each([
    ['2026-12-23', -7, '2026-12-16'],
    ['2026-12-30', 3, '2027-01-02'],
    ['2026-03-01', -1, '2026-02-28'],
    ['2028-02-28', 1, '2028-02-29'],
  ])('%s 加 %i 天是 %s', (date, days, expected) => {
    expect(addDays(date, days)).toBe(expected);
  });
});

it('某个时区现在几点', () => {
  const now = new Date('2026-12-30T11:05:00Z');
  expect(clockText(clockIn(now, 'Asia/Shanghai'))).toBe('19:05');
  expect(clockText(clockIn(now, 'America/New_York'))).toBe('06:05');
  expect(clockText(clockIn(new Date('2026-12-29T16:00:00Z'), 'Asia/Shanghai'))).toBe('00:00');
});

it('星期几：周一是 1，周日是 7', () => {
  expect(['2026-12-28', '2026-12-30', '2027-01-03'].map(weekdayOf)).toEqual([1, 3, 7]);
});
