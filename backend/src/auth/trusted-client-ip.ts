export const TRUSTED_CLIENT_IP_KEYS_CONFIG = 'auth.trusted_client_ip_keys';
const MIN_KEY_LENGTH = 32;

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
