import { Key } from '../i18n';

export type ReviewView = 'week' | 'month' | 'quarter' | 'year';
// 按切换分的文案：按月的沿用原来的键，别的加后缀
export const perView = <B extends string>(base: B, view: ReviewView) =>
  `${base}${({ week: 'Week', month: '', quarter: 'Quarter', year: 'Year' } as const)[view]}` as const;

export const goalKinds: Record<number, Key> = { 1: 'reviewGoalYear', 5: 'reviewGoalQuarter', 2: 'reviewGoalMonth', 3: 'reviewGoalWeek' };

// ISO 周 n 的周一是那年 1 月的第几天（可以小于 1、大于 31）。1 月 4 日总在第 1 周
export const weekMonday = (year: number, n: number) => 4 - ((new Date(year, 0, 4).getDay() + 6) % 7) + (n - 1) * 7;
