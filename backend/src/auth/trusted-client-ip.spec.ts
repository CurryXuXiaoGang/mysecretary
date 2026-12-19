import { describe, it, expect } from 'vitest';
import { parseTrustedClientIpKeys } from './trusted-client-ip';

const KEY_A = 'test-service-key-0123456789abcdefXYZ';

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
