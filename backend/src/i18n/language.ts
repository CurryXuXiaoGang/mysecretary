export type Language = 'zh' | 'en';

export const DEFAULT_LANGUAGE: Language = 'zh';

// 只取第一项的主语言：'en-US,en;q=0.9' → 'en'；不是 zh/en 视为没有
export function parseLanguage(header: unknown): Language | null {
  if (typeof header !== 'string') return null;
  const first = header.split(',')[0] ?? '';
  const primary = first.split(';')[0].trim().toLowerCase().split('-')[0];
  return primary === 'zh' || primary === 'en' ? primary : null;
}
