import { describe, it, expect } from 'vitest';
import { parsePeriod, periodOfDate, requirePeriod, shiftPeriod } from './review-period';

describe('parsePeriod', () => {
  it.each([
    ['2026W53', 'week', '2026-12-28', '2027-01-03'],
    ['2027W01', 'week', '2027-01-04', '2027-01-10'],
    ['2026W01', 'week', '2025-12-29', '2026-01-04'],
    ['2026-12', 'month', '2026-12-01', '2026-12-31'],
    ['2028-02', 'month', '2028-02-01', '2028-02-29'],
    ['2026-Q1', 'quarter', '2026-01-01', '2026-03-31'],
    ['2026-Q4', 'quarter', '2026-10-01', '2026-12-31'],
    ['2026', 'year', '2026-01-01', '2026-12-31'],
    ['1900', 'year', '1900-01-01', '1900-12-31'],
    ['2999-Q4', 'quarter', '2999-10-01', '2999-12-31'],
  ])('%s', (key, view, start, end) => {
    expect(parsePeriod(key)).toEqual({ view, key, start, end });
  });

  it.each([
    '2026-13', '2026-00', '2026-1', '2026W54', '2025W53', '2026W00', '2026W1', '2026-W01', '2026-Q5', '2026-Q0', '2026Q4',
    '0000-01', '0999', '1899', '1899-12', '3000', '9999W52', 'abc', '', ' 2026', '2026\n', '2026-12-01', 2026, 202612, null, undefined, ['2026-12'], { key: '2026' },
  ])('%j 不是时间段', (value) => {
    expect(parsePeriod(value)).toBeNull();
  });

  it('requirePeriod：错了抛 400', () => {
    expect(requirePeriod('2026-Q4').view).toBe('quarter');
    expect(() => requirePeriod('2026W54')).toThrow('时间段写错了');
  });
});

describe('periodOfDate', () => {
  it.each([
    ['week', '2026-12-27', '2026W52'],
    ['week', '2026-12-28', '2026W53'],
    ['week', '2026-12-31', '2026W53'],
    ['week', '2027-01-03', '2026W53'],
    ['week', '2027-01-04', '2027W01'],
    ['month', '2026-12-31', '2026-12'],
    ['quarter', '2026-09-30', '2026-Q3'],
    ['quarter', '2026-10-01', '2026-Q4'],
    ['year', '2027-01-03', '2027'],
  ] as const)('%s %s 在 %s', (view, date, key) => {
    expect(periodOfDate(view, date)).toEqual(parsePeriod(key));
  });
});

describe('shiftPeriod', () => {
  it.each([
    ['2026W53', 1, '2027W01'],
    ['2027W01', -1, '2026W53'],
    ['2026-12', 1, '2027-01'],
    ['2026-01', -1, '2025-12'],
    ['2026-03', -1, '2026-02'],
    ['2026-Q4', 1, '2027-Q1'],
    ['2026-Q1', -1, '2025-Q4'],
    ['2026', 1, '2027'],
    ['2026', -1, '2025'],
  ] as const)('%s 移动 %i 是 %s', (key, by, expected) => {
    expect(shiftPeriod(parsePeriod(key)!, by)).toEqual(parsePeriod(expected));
  });
});
