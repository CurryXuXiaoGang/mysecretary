import { BadRequestException } from '@nestjs/common';
import { addDays, weekdayOf } from '../common/clock.util';
import { t } from '../i18n/messages';

export type ReviewView = 'week' | 'month' | 'quarter' | 'year';

/** 复盘看的一期；start、end 都含 */
export interface Period {
  view: ReviewView;
  key: string;
  start: string;
  end: string;
}

export const REVIEW_VIEWS: readonly ReviewView[] = ['week', 'month', 'quarter', 'year'];

/** 每种复盘视图对应的目标大小（goalRank） */
export const VIEW_RANK: Record<ReviewView, number> = { week: 1, month: 2, quarter: 3, year: 4 };

export const MONTH_PATTERN = /^[1-9]\d{3}-(0[1-9]|1[0-2])$/;

// 周 2026W53（ISO 周）、月 2026-12、季 2026-Q4、年 2026。年份只认 1900–2999：再往后算周期会超出日期能写的范围
const KEY_PATTERN = /^(19\d{2}|2\d{3})(?:W(0[1-9]|[1-4]\d|5[0-3])|-(0[1-9]|1[0-2])|-Q([1-4]))?$/;

const pad = (n: number, width = 2) => String(n).padStart(width, '0');
// month 可以超出 1–12，会进到别的年
const dateOf = (year: number, month: number, day: number) => new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);

export function periodOfDate(view: ReviewView, date: string): Period {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const months = (from: number, count: number, key: string): Period => ({
    view, key, start: dateOf(year, from, 1), end: dateOf(year, from + count, 0),
  });
  if (view === 'week') {
    const start = addDays(date, 1 - weekdayOf(date));
    // ISO 规则：这一周的周四在哪年就算哪年，那年的第几个周四就是第几周
    const thursday = addDays(start, 3);
    const weekYear = thursday.slice(0, 4);
    const week = Math.floor((Date.parse(thursday) - Date.parse(`${weekYear}-01-01`)) / (7 * 86_400_000)) + 1;
    return { view, key: `${weekYear}W${pad(week)}`, start, end: addDays(start, 6) };
  }
  if (view === 'month') return months(month, 1, `${pad(year, 4)}-${pad(month)}`);
  if (view === 'quarter') {
    const quarter = Math.ceil(month / 3);
    return months(quarter * 3 - 2, 3, `${pad(year, 4)}-Q${quarter}`);
  }
  return months(1, 12, pad(year, 4));
}

/** 编号不合法（包括那一年没有第 53 周）返回 null。参数类型写 unknown：查询串里同一个参数写两次时拿到的是数组 */
export function parsePeriod(key: unknown): Period | null {
  const match = typeof key === 'string' ? KEY_PATTERN.exec(key) : null;
  if (!match) return null;
  const [, year, week, month, quarter] = match;
  if (week) {
    // 1 月 4 日总在第 1 周
    const jan4 = `${year}-01-04`;
    const period = periodOfDate('week', addDays(jan4, (Number(week) - 1) * 7));
    return period.key === key ? period : null;
  }
  if (month) return periodOfDate('month', `${year}-${month}-01`);
  if (quarter) return periodOfDate('quarter', `${year}-${pad(Number(quarter) * 3)}-01`);
  return periodOfDate('year', `${year}-01-01`);
}

export const shiftPeriod = (period: Period, by: 1 | -1): Period =>
  periodOfDate(period.view, by > 0 ? addDays(period.end, 1) : addDays(period.start, -1));

export function requirePeriod(value: unknown): Period {
  const period = parsePeriod(value);
  if (!period) throw new BadRequestException(t('task.badMonth'));
  return period;
}
