import { describe, it, expect, vi } from 'vitest';
import { timingSafeEqual } from 'crypto';
import { parseTrustedClientIpKeys, TrustedClientIpResolver } from './trusted-client-ip';

// 包一层只为了数调用次数，比较本身仍是真的 timingSafeEqual
vi.mock('crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('crypto')>();
  return { ...actual, timingSafeEqual: vi.fn(actual.timingSafeEqual) };
});

const KEY_A = 'test-service-key-0123456789abcdefXYZ';
const KEY_B = 'other-service-key-0123456789abcdefXYZ';
const requestWith = (headers: Record<string, string | string[]>) => ({ headers });

const errorMessage = (raw: unknown): string => {
  try {
    parseTrustedClientIpKeys(raw);
  } catch (err) {
    return (err as Error).message;
  }
  throw new Error('expected parseTrustedClientIpKeys to throw');
};

describe('parseTrustedClientIpKeys', () => {
  it.each([[undefined], [null], [[]]])('treats %j as "feature off" and returns no keys', (raw) => {
    expect(parseTrustedClientIpKeys(raw)).toEqual([]);
  });

  it('returns the configured keys in order', () => {
    expect(parseTrustedClientIpKeys([KEY_A, `${KEY_A}-next`])).toEqual([KEY_A, `${KEY_A}-next`]);
  });

  it.each([
    ['a single string', KEY_A, '字符串'],
    ['a number', 1234567890123456789012345678901234, '数字'],
    ['a boolean', true, '布尔值'],
    ['a mapping', { key: KEY_A }, '键值对'],
  ])('rejects %s instead of a list, naming the setting and the type but not the value', (_label, raw, typeName) => {
    const message = errorMessage(raw);
    expect(message).toContain('auth.trusted_client_ip_keys');
    expect(message).toContain('必须是字符串列表');
    expect(message).toContain(typeName);
    expect(message).not.toContain(KEY_A);
    expect(message).not.toContain('1234567890');
  });

  it('names the position and the problem of a bad item without echoing it', () => {
    const tooShort = errorMessage([KEY_A, 'too-short-secret']);
    expect(tooShort).toContain('auth.trusted_client_ip_keys 第 2 项太短');
    expect(tooShort).toContain('至少 32 个字符');
    expect(tooShort).not.toContain('too-short-secret');
    expect(tooShort).not.toContain(KEY_A);

    expect(errorMessage([''])).toContain('第 1 项太短');

    const notString = errorMessage([KEY_A, 987654321]);
    expect(notString).toContain('第 2 项不是字符串，而是数字');
    expect(notString).not.toContain('987654321');

    expect(errorMessage([KEY_A, null])).toContain('第 2 项不是字符串，而是空值');
  });
});

describe('TrustedClientIpResolver.hasValidKey', () => {
  const resolver = new TrustedClientIpResolver([KEY_A]);

  it('accepts the configured key', () => {
    expect(resolver.hasValidKey(requestWith({ 'x-service-key': KEY_A }))).toBe(true);
  });

  it.each([
    ['missing', {}],
    ['wrong', { 'x-service-key': 'not-the-service-key-0123456789abcdef' }],
    ['empty', { 'x-service-key': '' }],
    ['a prefix of the key', { 'x-service-key': KEY_A.slice(0, 20) }],
    ['repeated as two header lines', { 'x-service-key': [KEY_A, KEY_A] }],
    ['repeated and joined by a comma', { 'x-service-key': `${KEY_A}, ${KEY_A}` }],
  ])('rejects a key that is %s', (_label, headers) => {
    expect(resolver.hasValidKey(requestWith(headers))).toBe(false);
  });

  it('is always false when no key is configured', () => {
    expect(new TrustedClientIpResolver([]).hasValidKey(requestWith({ 'x-service-key': KEY_A }))).toBe(false);
  });

  it('accepts either key during a rotation, and the old key stops working once it is removed', () => {
    const rotating = new TrustedClientIpResolver([KEY_A, KEY_B]);
    expect(rotating.hasValidKey(requestWith({ 'x-service-key': KEY_A }))).toBe(true);
    expect(rotating.hasValidKey(requestWith({ 'x-service-key': KEY_B }))).toBe(true);

    const afterRotation = new TrustedClientIpResolver([KEY_B]);
    expect(afterRotation.hasValidKey(requestWith({ 'x-service-key': KEY_A }))).toBe(false);
  });

  it('compares against every configured key even when the first one matches', () => {
    vi.mocked(timingSafeEqual).mockClear();
    const both = new TrustedClientIpResolver([KEY_A, KEY_B]);
    expect(both.hasValidKey(requestWith({ 'x-service-key': KEY_A }))).toBe(true);
    expect(timingSafeEqual).toHaveBeenCalledTimes(2);
  });
});

describe('TrustedClientIpResolver.visitorTracker', () => {
  const resolver = new TrustedClientIpResolver([KEY_A]);
  const withVisitor = (visitor: string | string[] | undefined, key: string | null = KEY_A) =>
    requestWith({
      ...(key ? { 'x-service-key': key } : {}),
      ...(visitor === undefined ? {} : { 'x-trusted-client-ip': visitor }),
    });

  it.each([
    ['203.0.113.7', 'visitor:203.0.113.7'],
    ['::ffff:203.0.113.7', 'visitor:203.0.113.7'],
    ['2001:db8:1:2::1', 'visitor:2001:db8:1:2::/64'],
    ['2001:DB8:1:2:aaaa:bbbb:cccc:dddd', 'visitor:2001:db8:1:2::/64'],
  ])('uses %s as the visitor and groups it as %s', (ip, expected) => {
    expect(resolver.visitorTracker(withVisitor(ip))).toBe(expected);
  });

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['not an address', 'unknown'],
    ['a list of addresses', '203.0.113.7, 10.0.0.1'],
    ['sent as two header lines', ['203.0.113.7', '203.0.113.7']],
  ])('returns null when the visitor IP is %s, so the caller falls back to the connection IP', (_label, visitor) => {
    expect(resolver.visitorTracker(withVisitor(visitor))).toBeNull();
  });

  it('ignores a valid-looking visitor IP when the key is missing or wrong', () => {
    expect(resolver.visitorTracker(withVisitor('203.0.113.7', null))).toBeNull();
    expect(resolver.visitorTracker(withVisitor('203.0.113.7', 'not-the-service-key-0123456789abcdef'))).toBeNull();
  });
});
