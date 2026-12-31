import type { Language } from '../i18n/language';

const DEFAULT_TZ = 'Asia/Shanghai';
const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 返回指定时区今日日期字符串，格式 YYYY-MM-DD */
export function todayCN(tz = DEFAULT_TZ): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: tz });
}

/** 返回指定时区当前小时 (0-23) */
export function currentHourCN(tz = DEFAULT_TZ): number {
  return parseInt(new Date().toLocaleString('zh-CN', { timeZone: tz, hour: 'numeric', hour12: false }));
}

/** 把任意 Date 格式化为指定时区的 YYYY-MM-DD */
export function dateToCN(d: Date, tz = DEFAULT_TZ): string {
  return d.toLocaleDateString('en-CA', { timeZone: tz });
}

/** 给用户看的日期："1月1日"、"Jan 1"；和今天不同年的带上年份 */
export function dateText(date: string, today: string, language: Language, withYear = date.slice(0, 4) !== today.slice(0, 4)): string {
  const [year, month, day] = date.split('-').map(Number);
  if (language === 'en') return `${EN_MONTHS[month - 1]} ${day}${withYear ? `, ${year}` : ''}`;
  return `${withYear ? `${year}年` : ''}${month}月${day}日`;
}
