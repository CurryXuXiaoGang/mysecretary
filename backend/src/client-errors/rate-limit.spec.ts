import { describe, it, expect, beforeEach } from 'vitest';
import { ClientErrorLimiter } from './rate-limit';

const HOUR = 3_600_000;

describe('ClientErrorLimiter', () => {
  let now: number;
  let limiter: ClientErrorLimiter;
  const acceptMany = (n: number, ip: (i: number) => string) => Array.from({ length: n }, (_, i) => limiter.accept(ip(i)));

  beforeEach(() => {
    now = Date.parse('2026-12-29T02:00:00Z');
    limiter = new ClientErrorLimiter(() => now);
  });

  it('同一 IP 一小时内收 20 条，第 21 条拒绝，别的 IP 不受影响', () => {
    expect(acceptMany(20, () => 'a')).not.toContain(false);
    expect(limiter.accept('a')).toBe(false);
    expect(limiter.accept('b')).toBe(true);
  });

  it('全部来源一小时内收 60 条，第 61 条拒绝', () => {
    expect(acceptMany(60, (i) => `ip${i}`)).not.toContain(false);
    expect(limiter.accept('new')).toBe(false);
  });

  it('满一小时后恢复，差一毫秒不恢复', () => {
    acceptMany(20, () => 'a');
    now += HOUR - 1;
    expect(limiter.accept('a')).toBe(false);
    now += 1;
    expect(limiter.accept('a')).toBe(true);
  });

  it('被拒绝的不占名额：一个 IP 狂刷不会用完全部来源的 60 条', () => {
    acceptMany(500, () => 'a');
    expect(acceptMany(40, (i) => `ip${i}`)).not.toContain(false);
    expect(limiter.accept('new')).toBe(false);
  });

  it('一天放行 5 种错误，第 6 种不放行，已放行的继续放行', () => {
    expect(['1', '2', '3', '4', '5'].map((k) => limiter.admitToday(k))).toEqual([true, true, true, true, true]);
    expect(limiter.admitToday('6')).toBe(false);
    expect(limiter.admitToday('1')).toBe(true);
  });

  it('按北京时间零点换天，不按 UTC', () => {
    now = Date.parse('2026-12-29T15:59:59Z'); // 北京 23:59:59
    ['1', '2', '3', '4', '5'].forEach((k) => limiter.admitToday(k));
    expect(limiter.admitToday('6')).toBe(false);
    now = Date.parse('2026-12-29T16:00:00Z'); // 北京次日 00:00
    expect(limiter.admitToday('6')).toBe(true);
    now = Date.parse('2026-12-30T00:00:00Z'); // UTC 换天，北京还是同一天
    ['7', '8', '9', '10'].forEach((k) => limiter.admitToday(k));
    expect(limiter.admitToday('11')).toBe(false);
  });
});
