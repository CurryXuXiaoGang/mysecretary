import { describe, it, expect } from 'vitest';
import { isSessionRevoked } from './session.util';

const normal = { email: 'a@example.com', status: 1, passwordUpdatedAt: null };

describe('isSessionRevoked', () => {
  it('普通账户正常放行', () => {
    expect(isSessionRevoked(normal, 100)).toBe(false);
  });

  it('没有邮箱的旧账户一律失效', () => {
    expect(isSessionRevoked({ ...normal, email: null }, 100)).toBe(true);
  });

  it('测试账户没有邮箱也放行', () => {
    expect(isSessionRevoked({ ...normal, email: null, isTest: true }, 100)).toBe(false);
  });

  it('测试账户 status 不是 1 仍然失效', () => {
    expect(isSessionRevoked({ ...normal, email: null, isTest: true, status: 2 }, 100)).toBe(true);
  });

  it('已注销和已封禁的账户失效', () => {
    expect(isSessionRevoked({ ...normal, status: 2 }, 100)).toBe(true);
    expect(isSessionRevoked({ ...normal, status: 3 }, 100)).toBe(true);
  });

  it('改密之前签发的令牌失效，同一秒签发的放行', () => {
    const changed = { ...normal, passwordUpdatedAt: new Date(2000 * 1000) };
    expect(isSessionRevoked(changed, 1999)).toBe(true);
    expect(isSessionRevoked(changed, 2000)).toBe(false);
    expect(isSessionRevoked(changed, undefined)).toBe(true);
  });
});
