import { describe, it, expect, beforeEach } from 'vitest';
import { markShown, shownToday } from './daily';

describe('每日卡片今天显示过没有', () => {
  const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute);
  beforeEach(() => localStorage.clear());

  it('记过之后当天都算显示过，到本地的第二天零点重新算', () => {
    expect(shownToday('u1', at(24, 8))).toBe(false);
    markShown('u1', at(24, 8));
    expect(shownToday('u1', at(24, 0))).toBe(true);
    expect(shownToday('u1', at(24, 23, 59))).toBe(true);
    expect(shownToday('u1', at(25, 0))).toBe(false);
  });
  it('按账户分开', () => {
    markShown('u1', at(24, 8));
    expect(shownToday('t1', at(24, 8))).toBe(false);
  });
  it('每个账户只留一条，不会越积越多', () => {
    markShown('u1', at(24, 8));
    markShown('u1', at(25, 8));
    expect(localStorage).toHaveLength(1);
    expect(localStorage.getItem('dailyCards:u1')).toBe('2026-12-25');
  });
});
