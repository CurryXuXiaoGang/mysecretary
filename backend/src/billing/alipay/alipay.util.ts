// 整数分 -> 支付宝要求的两位小数字符串，例如 500 -> "5.00"。金额一律用整数分计算，只在这里格式化。
export function centsToYuanString(cents: number): string {
  if (!Number.isInteger(cents) || cents < 0) throw new RangeError(`金额必须是非负整数分：${cents}`);
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
}

// 支付宝返回的金额字符串 -> 整数分；格式不对返回 null（调用方当作"金额对不上"处理）
export function yuanStringToCents(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0') || '0');
}

// 支付宝的 time_expire 是北京时间 "yyyy-MM-dd HH:mm:ss"。显式按 UTC+8 换算，不依赖进程时区。
export function formatBeijingTime(date: Date): string {
  return new Date(date.getTime() + 8 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ');
}

// 去掉 PEM 头尾和空白，只留 Base64；SDK 接受不带头尾的单行 Base64，这样 YAML 里写 PEM 或单行都行
export function normalizeKey(key: string): string {
  return key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
}
