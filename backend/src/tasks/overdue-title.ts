import { t } from '../i18n/messages';
import type { Language } from '../i18n/language';

const TITLE_MAX_CHARS = 255;
// 中英文两种前缀都认，用户中途换语言也不叠前缀；改了 batch.overdueTitlePrefix 的文案要同步这里（单元测试会拦）
const PREFIX_PATTERN = /^\[(\d{4}-\d{2}-\d{2})(?:未完成| not done)\]/;

export function hasOverduePrefix(title: string): boolean {
  return PREFIX_PATTERN.test(title);
}

export function withOverduePrefix(title: string, fromDate: string, language: Language): string {
  if (hasOverduePrefix(title)) return title;
  const prefix = t('batch.overdueTitlePrefix', { date: fromDate }, language);
  const room = TITLE_MAX_CHARS - Array.from(prefix).length;
  const chars = Array.from(title);
  return prefix + (chars.length > room ? chars.slice(0, room).join('') : title);
}

// 前缀里的日期和去掉前缀的标题；没有前缀时日期为空
export function splitOverduePrefix(title: string): { date: string | null; title: string } {
  const match = PREFIX_PATTERN.exec(title);
  return match ? { date: match[1], title: title.slice(match[0].length) } : { date: null, title };
}
