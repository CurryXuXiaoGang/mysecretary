import { Key } from '../i18n';

export type ReviewView = 'week' | 'month' | 'quarter' | 'year';
// 按切换分的文案：按月的沿用原来的键，别的加后缀
export const perView = <B extends string>(base: B, view: ReviewView) =>
  `${base}${({ week: 'Week', month: '', quarter: 'Quarter', year: 'Year' } as const)[view]}` as const;

export const goalKinds: Record<number, Key> = { 1: 'reviewGoalYear', 5: 'reviewGoalQuarter', 2: 'reviewGoalMonth', 3: 'reviewGoalWeek' };
