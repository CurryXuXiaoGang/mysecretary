// 一条任务写成一行："名字 · 几点"。聊天回复下面列的、新建插件最后一步画的，是同一个写法
import type { Language } from '../i18n/language';
import { dateText } from './date.util';

/** 名字里的 · 会被两端当成分隔，换成 ・；几行的并成一行 */
export const cardTitle = (title: string): string => title.replace(/·/g, '・').replace(/\s*\n\s*/g, ' ').trim();

/** 日级任务什么时候做：今天的只写钟点，别的日子前面写日期。time 是"19:30-19:50"，没有钟点的是空串 */
export function dayWhen(date: string, time: string, today: string, language: Language): string {
  if (date === today) return time || (language === 'en' ? 'Today' : '今天');
  return [dateText(date, today, language), time].filter(Boolean).join(' ');
}
