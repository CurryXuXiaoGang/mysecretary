import { dateKey } from '../calendar/model';

// 每日卡片今天在这个浏览器显示过没有，按账户分开记。只记最近一次的日期，不会越积越多
const key = (userId: string) => `dailyCards:${userId}`;
export const shownToday = (userId: string, now: Date) => localStorage.getItem(key(userId)) === dateKey(now);
export const markShown = (userId: string, now: Date) => localStorage.setItem(key(userId), dateKey(now));
