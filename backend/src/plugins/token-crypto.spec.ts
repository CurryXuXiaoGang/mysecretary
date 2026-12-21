import { describe, it, expect } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import { TokenCrypto, TokenKeyMissingError, readTokenCrypto, PLUGIN_TOKEN_CRYPTO } from './token-crypto';

// 两个独立的 32 字节测试密钥，用不同字节值以防混淆
const KEY1_B64 = Buffer.alloc(32, 0x11).toString('base64'); // 32 × 0x11
const KEY2_B64 = Buffer.alloc(32, 0x22).toString('base64'); // 32 × 0x22

function makeConfig(values: Record<string, unknown>): Pick<ConfigService, 'get'> {
  return {
    get: ((key: string, def?: unknown) => values[key] ?? def) as ConfigService['get'],
  };
}

// ─────────────────────────────────────────────────────────────
// TokenCrypto
// ─────────────────────────────────────────────────────────────

describe('TokenCrypto', () => {
  it('加解密往返一致', () => {
    const crypto = new TokenCrypto({ '1': KEY1_B64 }, '1');
    const plain = 'access-token-abc123';
    expect(crypto.decrypt(crypto.encrypt(plain))).toBe(plain);
  });

  it('同一明文两次加密结果不同（IV 随机）', () => {
    const crypto = new TokenCrypto({ '1': KEY1_B64 }, '1');
    const c1 = crypto.encrypt('same-plaintext');
    const c2 = crypto.encrypt('same-plaintext');
    expect(c1).not.toBe(c2);
  });

  it('篡改密文内容后解密失败（GCM 认证不通过）', () => {
    const crypto = new TokenCrypto({ '1': KEY1_B64 }, '1');
    const enc = crypto.encrypt('hello');
    const colonIdx = enc.indexOf(':');
    const payload = Buffer.from(enc.slice(colonIdx + 1), 'base64');
    // 翻转最后一个字节（密文区，非 IV 也非 tag）
    payload[payload.length - 1] ^= 0xff;
    const tampered = enc.slice(0, colonIdx + 1) + payload.toString('base64');
    expect(() => crypto.decrypt(tampered)).toThrow();
  });

  it('篡改 GCM tag 后解密失败', () => {
    const crypto = new TokenCrypto({ '1': KEY1_B64 }, '1');
    const enc = crypto.encrypt('hello');
    const colonIdx = enc.indexOf(':');
    const payload = Buffer.from(enc.slice(colonIdx + 1), 'base64');
    // tag 在 payload 的字节 12–27（IV 12 字节之后，tag 16 字节）
    payload[12] ^= 0xff;
    const tampered = enc.slice(0, colonIdx + 1) + payload.toString('base64');
    expect(() => crypto.decrypt(tampered)).toThrow();
  });

  it('篡改版本号到未知版本后解密失败，抛出 TokenKeyMissingError', () => {
    const crypto = new TokenCrypto({ '1': KEY1_B64 }, '1');
    const enc = crypto.encrypt('hello');
    // 把 "v1:..." 改成 "v9:..."（版本 9 不在 keys 里）
    const tampered = enc.replace(/^v\d+:/, 'v9:');
    expect(() => crypto.decrypt(tampered)).toThrow(TokenKeyMissingError);
  });

  it('切换当前版本后，旧版本加密的内容仍能解密', () => {
    // 用版本 1 加密
    const cryptoV1 = new TokenCrypto({ '1': KEY1_B64 }, '1');
    const enc = cryptoV1.encrypt('stored-token');
    // 新实例包含版本 1 和版本 2，当前版本切换为 2
    const cryptoV2 = new TokenCrypto({ '1': KEY1_B64, '2': KEY2_B64 }, '2');
    expect(cryptoV2.decrypt(enc)).toBe('stored-token');
  });

  it('decrypt：未知版本抛出 TokenKeyMissingError', () => {
    const crypto = new TokenCrypto({ '1': KEY1_B64 }, '1');
    // 手动构造一个版本为 "99" 的密文（payload 填零，满足最小长度 28 字节）
    const fakePayload = Buffer.alloc(40, 0x00).toString('base64');
    expect(() => crypto.decrypt(`v99:${fakePayload}`)).toThrow(TokenKeyMissingError);
  });
});

// ─────────────────────────────────────────────────────────────
// readTokenCrypto
// ─────────────────────────────────────────────────────────────

describe('readTokenCrypto', () => {
  it('缺 plugins.token_keys 时返回 null', () => {
    const cfg = makeConfig({ 'plugins.token_key_current': '1' });
    expect(readTokenCrypto(cfg)).toBeNull();
  });

  it('缺 plugins.token_key_current 时返回 null', () => {
    const cfg = makeConfig({ 'plugins.token_keys': { '1': KEY1_B64 } });
    expect(readTokenCrypto(cfg)).toBeNull();
  });

  it('两者都缺时返回 null', () => {
    expect(readTokenCrypto(makeConfig({}))).toBeNull();
  });

  it('两者都有时返回 TokenCrypto 实例', () => {
    const cfg = makeConfig({
      'plugins.token_keys': { '1': KEY1_B64 },
      'plugins.token_key_current': '1',
    });
    expect(readTokenCrypto(cfg)).toBeInstanceOf(TokenCrypto);
  });
});

// ─────────────────────────────────────────────────────────────
// F5：密钥长度校验
// ─────────────────────────────────────────────────────────────

describe('TokenCrypto — 密钥长度校验', () => {
  it('31 字节密钥 → 构造时抛 TokenKeyMissingError，消息含版本号', () => {
    const shortKey = Buffer.alloc(31).toString('base64');
    expect(() => new TokenCrypto({ '1': shortKey }, '1')).toThrow(TokenKeyMissingError);
    try {
      new TokenCrypto({ '1': shortKey }, '1');
    } catch (e) {
      expect((e as TokenKeyMissingError).message).toContain('1');
      expect((e as TokenKeyMissingError).message).not.toContain(shortKey);
    }
  });

  it('33 字节密钥 → 构造时抛 TokenKeyMissingError', () => {
    const longKey = Buffer.alloc(33).toString('base64');
    expect(() => new TokenCrypto({ '1': longKey }, '1')).toThrow(TokenKeyMissingError);
  });

  it('32 字节密钥 → 构造成功，不抛错', () => {
    const goodKey = Buffer.alloc(32).toString('base64');
    expect(() => new TokenCrypto({ '1': goodKey }, '1')).not.toThrow();
  });
});

describe('readTokenCrypto — 密钥长度校验', () => {
  it('31 字节密钥 → readTokenCrypto 返回 null（不抛错，不崩溃后端）', () => {
    const shortKey = Buffer.alloc(31).toString('base64');
    const cfg = makeConfig({
      'plugins.token_keys': { '1': shortKey },
      'plugins.token_key_current': '1',
    });
    expect(readTokenCrypto(cfg)).toBeNull();
  });
});

// ─────────────────────────────────────────────────────────────
// PLUGIN_TOKEN_CRYPTO 令牌
// ─────────────────────────────────────────────────────────────

describe('PLUGIN_TOKEN_CRYPTO', () => {
  it('是一个 Symbol', () => {
    expect(typeof PLUGIN_TOKEN_CRYPTO).toBe('symbol');
  });
});
