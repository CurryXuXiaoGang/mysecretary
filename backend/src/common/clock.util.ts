// 一天里的钟点和日子：钟点是从 0 点起的分钟数，日子是 YYYY-MM-DD，都不看时区

export interface Slot {
  start: number;
  end: number;
}

// "10:00" 或 "10:00:00" -> 从 0 点起的分钟数；解析不了返回 null
export function toMinutes(time: string | null | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(time ?? '');
  if (!m) return null;
  const hours = Number(m[1]);
  const minutes = Number(m[2]);
  if (hours > 24 || minutes > 59 || (hours === 24 && minutes > 0)) return null;
  return hours * 60 + minutes;
}

export const clockText = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** 某个时区现在几点，从 0 点起的分钟数 */
export const clockIn = (now: Date, timezone: string): number =>
  toMinutes(new Intl.DateTimeFormat('sv-SE', { timeZone: timezone, timeStyle: 'short' }).format(now))!;

// 首尾相接不算重叠
export const overlaps = (slots: readonly Slot[], start: number, end: number): boolean =>
  slots.some((s) => start < s.end && s.start < end);

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export const daysBetween = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** 1 是周一，7 是周日 */
export const weekdayOf = (date: string): number => new Date(`${date}T00:00:00Z`).getUTCDay() || 7;
