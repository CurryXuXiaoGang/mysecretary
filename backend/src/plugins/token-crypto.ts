import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';
import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';

// ─── 错误 ──────────────────────────────────────────────────────────────────────

export class TokenKeyMissingError extends Error {
  constructor(version?: string, detail?: string) {
    super(
      detail ??
      (version
        ? `钥匙版本 "${version}" 不存在，无法解密`
        : 'plugins.token_keys 或 plugins.token_key_current 未配置'),
    );
    this.name = 'TokenKeyMissingError';
  }
}

// ─── 注入令牌 ──────────────────────────────────────────────────────────────────

export const PLUGIN_TOKEN_CRYPTO = Symbol('PLUGIN_TOKEN_CRYPTO');

// ─── 格式常量 ──────────────────────────────────────────────────────────────────

const IV_BYTES = 12;   // GCM 推荐 IV 长度
const TAG_BYTES = 16;  // GCM 认证 tag 长度（Node 默认值）

// ─── 核心类 ────────────────────────────────────────────────────────────────────

/**
 * AES-256-GCM 令牌加密工具，密文带版本前缀。
 * 密文格式：`v<版本>:<base64(iv12 | tag16 | ciphertext)>`
 */
export class TokenCrypto {
  private readonly keys: Map<string, Buffer>;
  private readonly currentVersion: string;

  /**
   * @param keys    版本号 → base64 编码的 32 字节密钥，可包含多个历史版本
   * @param current 当前加密使用的版本号，必须是 keys 的一个键
   * @throws TokenKeyMissingError 若 current 不在 keys 里
   */
  constructor(keys: Record<string, string>, current: string) {
    if (!current || !(current in keys)) {
      throw new TokenKeyMissingError();
    }
    // Validate every key decodes to exactly 32 bytes before storing
    for (const [version, b64] of Object.entries(keys)) {
      const decoded = Buffer.from(b64, 'base64');
      if (decoded.length !== 32) {
        throw new TokenKeyMissingError(
          version,
          `钥匙版本 "${version}" base64 解码后需要恰好 32 字节，实际 ${decoded.length} 字节`,
        );
      }
    }
    this.keys = new Map(
      Object.entries(keys).map(([v, b64]) => [v, Buffer.from(b64, 'base64')]),
    );
    this.currentVersion = current;
  }

  /**
   * 用当前版本密钥加密明文，每次生成随机 IV，同一明文多次加密结果不同。
   */
  encrypt(plain: string): string {
    const key = this.keys.get(this.currentVersion)!;
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag(); // 16 字节
    // 拼接：iv(12) | tag(16) | ciphertext(N)
    const payload = Buffer.concat([iv, tag, encrypted]);
    return `v${this.currentVersion}:${payload.toString('base64')}`;
  }

  /**
   * 解析版本前缀，查找对应密钥，完成 AES-256-GCM 解密。
   * @throws TokenKeyMissingError 若版本号未在 keys 里注册
   * @throws Error 若 GCM 认证失败（密文或 tag 被篡改）
   */
  decrypt(enc: string): string {
    const colonIdx = enc.indexOf(':');
    if (colonIdx === -1 || !enc.startsWith('v')) {
      throw new Error('密文格式无效（缺少版本前缀）');
    }
    const version = enc.slice(1, colonIdx);
    const key = this.keys.get(version);
    if (!key) throw new TokenKeyMissingError(version);

    const payload = Buffer.from(enc.slice(colonIdx + 1), 'base64');
    if (payload.length < IV_BYTES + TAG_BYTES) {
      throw new Error('密文过短，无法解析 IV 和 tag');
    }
    const iv = payload.subarray(0, IV_BYTES);
    const tag = payload.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
    const ciphertext = payload.subarray(IV_BYTES + TAG_BYTES);

    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    // GCM 认证失败时 .final() 抛出 Error: Unsupported state or unable to authenticate data
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  }
}

// ─── 工厂函数 ──────────────────────────────────────────────────────────────────

/**
 * 从 ConfigService 读取 `plugins.token_keys` 和 `plugins.token_key_current`，
 * 任一缺失或构造失败时返回 null（后端照常启动，飞书笔记对所有人不可用）。
 */
const readTokenCryptoLogger = new Logger('readTokenCrypto');

export function readTokenCrypto(config: Pick<ConfigService, 'get'>): TokenCrypto | null {
  const keys = config.get<Record<string, string> | undefined>('plugins.token_keys');
  const current = config.get<string | undefined>('plugins.token_key_current');
  if (!keys || !current) return null;
  try {
    return new TokenCrypto(keys, current);
  } catch (err) {
    readTokenCryptoLogger.warn(
      `主密钥配置无效，飞书笔记将不可用：${(err as Error).message}`,
    );
    return null;
  }
}
