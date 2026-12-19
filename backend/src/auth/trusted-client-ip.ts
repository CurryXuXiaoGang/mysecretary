import { createHash, timingSafeEqual } from 'crypto';
import type { IncomingHttpHeaders } from 'http';
import { isIP } from 'net';
import { normalizeIp } from '@nestjs/throttler';

export const TRUSTED_CLIENT_IP_KEYS_CONFIG = 'auth.trusted_client_ip_keys';
const MIN_KEY_LENGTH = 32;
const KEY_HEADER = 'x-service-key';
const CLIENT_IP_HEADER = 'x-trusted-client-ip';

export type HeaderCarrier = { headers: IncomingHttpHeaders };

function describeType(value: unknown): string {
  if (Array.isArray(value)) return '列表';
  if (typeof value === 'string') return '字符串';
  if (typeof value === 'number') return '数字';
  if (typeof value === 'boolean') return '布尔值';
  if (value !== null && typeof value === 'object') return '键值对';
  return '空值';
}

// 报错只写位置和原因，不写值：错误日志会被分诊 Lambda 开成公开仓库里的 Issue
export function parseTrustedClientIpKeys(raw: unknown): string[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    throw new Error(`${TRUSTED_CLIENT_IP_KEYS_CONFIG} 必须是字符串列表，现在是${describeType(raw)}`);
  }
  raw.forEach((item, index) => {
    const position = `${TRUSTED_CLIENT_IP_KEYS_CONFIG} 第 ${index + 1} 项`;
    if (typeof item !== 'string') throw new Error(`${position}不是字符串，而是${describeType(item)}`);
    if (item.length < MIN_KEY_LENGTH) throw new Error(`${position}太短，至少 ${MIN_KEY_LENGTH} 个字符`);
  });
  return raw;
}

const sha256 = (value: string): Buffer => createHash('sha256').update(value).digest();

export class TrustedClientIpResolver {
  private readonly keyDigests: Buffer[];

  constructor(keys: string[]) {
    this.keyDigests = keys.map(sha256);
  }

  // 先取摘要再比：两边长度固定，耗时不随密钥内容或长度变化；每个密钥都比，不提前退出
  hasValidKey(req: HeaderCarrier): boolean {
    const provided = req.headers[KEY_HEADER];
    if (this.keyDigests.length === 0 || typeof provided !== 'string') return false;
    const digest = sha256(provided);
    let matched = false;
    for (const known of this.keyDigests) {
      if (timingSafeEqual(digest, known)) matched = true;
    }
    return matched;
  }

  // 返回 null 表示这个请求不走访客通道，调用方回退到连接来源 IP
  visitorTracker(req: HeaderCarrier): string | null {
    if (!this.hasValidKey(req)) return null;
    const ip = req.headers[CLIENT_IP_HEADER];
    if (typeof ip !== 'string' || isIP(ip) === 0) return null;
    return `visitor:${normalizeIp(ip)}`;
  }
}
