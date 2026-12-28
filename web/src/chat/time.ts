import { dateKey } from '../calendar/model';
import { getLang, t } from '../i18n';

// 和手机 message_bubble.dart 的 formatMessageTime 一样：今天只写钟点，昨天写「昨天」，不是今年的带年份
export function messageTime(createdAt: string, now = new Date()): string {
  const at = new Date(createdAt);
  const time = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  if (dateKey(at) === dateKey(now)) return time;
  if (dateKey(at) === dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) return t('chatTimeYesterday', { time });
  const year = at.getFullYear() === now.getFullYear() ? undefined : 'numeric';
  return `${at.toLocaleDateString(getLang() === 'zh' ? 'zh-CN' : 'en-US', { year, month: 'short', day: 'numeric' })} ${time}`;
}
