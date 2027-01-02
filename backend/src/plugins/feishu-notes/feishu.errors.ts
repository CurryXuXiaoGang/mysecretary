export class FeishuError extends Error {
  constructor(message: string, public readonly code?: number, public readonly status?: number) {
    super(message);
    this.name = 'FeishuError';
  }
}

export class FeishuAuthError extends FeishuError {
  constructor(code?: number, status?: number) {
    super('飞书凭证失效', code, status);
    this.name = 'FeishuAuthError';
  }
}

export class FeishuRateLimitError extends FeishuError {
  constructor(code?: number, status?: number) {
    super('飞书请求频率过高', code, status);
    this.name = 'FeishuRateLimitError';
  }
}

export class FeishuTableMissingError extends FeishuError {
  constructor(code?: number, status?: number) {
    super('飞书数据表不存在', code, status);
    this.name = 'FeishuTableMissingError';
  }
}

export class FeishuUnavailableError extends FeishuError {
  constructor(code?: number, status?: number) {
    super('飞书暂时不可用', code, status);
    this.name = 'FeishuUnavailableError';
  }
}

const AUTH_CODES = new Set([99991663, 99991668, 99991671, 99991677, 20064, 20037, 20026, 20024, 20073, 20074]);
const TABLE_MISSING_CODES = new Set([1254003, 1254004, 1254040, 1254041, 1254044]);

export function classifyFeishuError(p: { status: number; body: unknown }): FeishuError {
  const { status, body } = p;

  let code: number | undefined;
  let msg: string | undefined;

  if (body !== null && typeof body === 'object') {
    const b = body as Record<string, unknown>;
    if (typeof b.code === 'number') code = b.code;
    if (typeof b.msg === 'string') msg = b.msg;
    // OAuth2 style: { error, error_description }
    if (typeof b.error === 'string') {
      if (b.error === 'expired_token' || b.error === 'invalid_token') {
        return new FeishuAuthError(code, status);
      }
    }
  }

  // 凭证失效
  if (status === 401) return new FeishuAuthError(code, status);
  if (code !== undefined && AUTH_CODES.has(code)) return new FeishuAuthError(code, status);
  if (msg && msg.includes('token') && (msg.toLowerCase().includes('invalid') || msg.toLowerCase().includes('expired'))) {
    return new FeishuAuthError(code, status);
  }

  // 限流
  if (status === 429) return new FeishuRateLimitError(code, status);
  if (code === 99991400) return new FeishuRateLimitError(code, status);
  if (msg && (msg.toLowerCase().includes('rate limit') || msg.toLowerCase().includes('frequency'))) {
    return new FeishuRateLimitError(code, status);
  }

  // 表不存在
  if (code !== undefined && TABLE_MISSING_CODES.has(code)) return new FeishuTableMissingError(code, status);
  if (msg && (msg.includes('not exist') || msg.includes('NotFound'))) {
    return new FeishuTableMissingError(code, status);
  }

  // 5xx
  if (status >= 500) return new FeishuUnavailableError(code, status);

  // 其他
  return new FeishuUnavailableError(code, status);
}
