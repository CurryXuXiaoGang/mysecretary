import { describe, it, expect } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { hashPassword, verifyPassword, burnPasswordCheck } from './password.util';
import { passwordRuleError, assertValidPassword } from './password-rules';

describe('password hashing', () => {
  it('produces a different hash for the same password each time (random salt)', async () => {
    const [a, b] = await Promise.all([hashPassword('Passw0rd!'), hashPassword('Passw0rd!')]);
    expect(a).not.toBe(b);
    expect(a.startsWith('scrypt$')).toBe(true);
  });

  it('accepts the correct password and rejects a wrong one', async () => {
    const hash = await hashPassword('Passw0rd!');
    expect(await verifyPassword('Passw0rd!', hash)).toBe(true);
    expect(await verifyPassword('Passw0rd?', hash)).toBe(false);
  });

  it('never contains the plaintext password', async () => {
    expect(await hashPassword('Passw0rd!')).not.toContain('Passw0rd');
  });

  it.each(['', 'plain', 'scrypt$1$2', 'scrypt$x$y$z$abc$def', 'bcrypt$a$b$c$d$e'])(
    'returns false (does not throw) for malformed stored value %j',
    async (stored) => {
      expect(await verifyPassword('Passw0rd!', stored)).toBe(false);
    },
  );

  it('burnPasswordCheck resolves without throwing', async () => {
    await expect(burnPasswordCheck('whatever1')).resolves.toBeUndefined();
  });
});

describe('password rules', () => {
  it('rejects a password shorter than 8 characters', () => {
    expect(passwordRuleError('abc1234')).toContain('至少');
  });

  it('rejects a password with no digit', () => {
    expect(passwordRuleError('abcdefghij')).toContain('字母和数字');
  });

  it('rejects a password with no letter', () => {
    expect(passwordRuleError('12345678')).toContain('字母和数字');
  });

  it('rejects a password longer than 64 characters', () => {
    expect(passwordRuleError('a1'.repeat(33))).toContain('最多');
  });

  it('accepts boundary lengths 8 and 64', () => {
    expect(passwordRuleError('abcdefg1')).toBeNull();
    expect(passwordRuleError('a1'.repeat(32))).toBeNull();
  });

  it('assertValidPassword throws BadRequestException with the reason', () => {
    expect(() => assertValidPassword('short1')).toThrow(BadRequestException);
    expect(() => assertValidPassword('abcdefg1')).not.toThrow();
  });
});
