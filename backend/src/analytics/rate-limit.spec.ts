import { describe, it, expect } from 'vitest';
import { EventBatchLimiter } from './rate-limit';

describe('EventBatchLimiter', () => {
  it('每账号每分钟 60 次，别的账号不受影响，过一分钟恢复', () => {
    let now = 1_000_000;
    const limiter = new EventBatchLimiter(() => now);
    for (let i = 0; i < 60; i++) expect(limiter.accept('7')).toBe(true);
    expect(limiter.accept('7')).toBe(false);
    expect(limiter.accept('8')).toBe(true);
    now += 59_999;
    expect(limiter.accept('7')).toBe(false);
    now += 1;
    expect(limiter.accept('7')).toBe(true);
  });

  it('过期的账号会清掉，不会越攒越多', () => {
    let now = 0;
    const limiter = new EventBatchLimiter(() => now);
    for (let i = 0; i < 500; i++) limiter.accept(`old-${i}`);
    now = 60_000;
    limiter.accept('new');
    expect(limiter.size).toBe(1);
  });
});
