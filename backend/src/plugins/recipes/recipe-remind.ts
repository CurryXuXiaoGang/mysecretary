// backend/src/plugins/recipes/recipe-remind.ts
// 到点提醒怎么说、最近一次是什么时候响的。几点响由手机自己排，服务端只算文字和日子
import type { Language } from '../../i18n/language';
import { t, type MessageKey } from '../../i18n/messages';
import type { PluginReminder } from '../plugin.types';
import { subDays } from './recipe-stats';

/** 手机的钟可能比服务器快一点：刚响就回答的，往后多算 5 分钟，不然会算成昨天那次 */
const CLOCK_SLACK_MS = 5 * 60_000;

/** 哪几天：每天、工作日、周末，别的逐个写 */
export function daysText(days: number[], language: Language): string {
  const preset: Partial<Record<string, MessageKey>> = {
    '1,2,3,4,5,6,7': 'recipe.remind.everyDay', '1,2,3,4,5': 'recipe.remind.workdays', '6,7': 'recipe.remind.weekends',
  };
  const key = preset[days.join()];
  if (key) return t(key, {}, language);
  const names = t('recipe.remind.weekdayNames', {}, language).split(',');
  return t('recipe.remind.someDays', { days: listText(days.map(d => names[d - 1]), language) }, language);
}

/** 中文用"、"隔开；英文 A, B and C */
function listText(items: string[], language: Language): string {
  if (language === 'zh') return items.join('、');
  return items.length < 2 ? items.join() : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** "工作日 10:00、15:00" */
export function scheduleText({ days, times }: Pick<PluginReminder, 'days' | 'times'>, language: Language): string {
  return t('recipe.remind.schedule', { days: daysText(days, language), times: listText(times, language) }, language);
}

/** 详情页"它会"和插件页上的一行；说的话有几行时连成一行 */
export function remindLine(remind: PluginReminder, language: Language): string {
  const text = remind.text.split('\n').map(line => line.trim()).filter(line => line !== '').join(' ');
  return t('recipe.remind.line', { schedule: scheduleText(remind, language), text }, language);
}

/** 最近一次该响是哪天几点，按用户的时区。通知是系统重复发的，点开时拿不到它是哪天响的，只能这样往回找 */
export function lastAsked({ days, times }: Pick<PluginReminder, 'days' | 'times'>, now: Date, timezone: string): { day: string; time: string } {
  // sv-SE 的写法正好是 2026-12-27 21:03
  const [today, clock] = new Intl.DateTimeFormat('sv-SE', { timeZone: timezone, dateStyle: 'short', timeStyle: 'short' })
    .format(new Date(now.getTime() + CLOCK_SLACK_MS)).split(' ');
  // 最多往回 7 天：只在今天响、今天的还没到时，上一次正好是 7 天前
  for (let back = 0; back <= 7; back++) {
    const day = subDays(today, back);
    const weekday = new Date(`${day}T00:00:00Z`).getUTCDay() || 7;
    // 时间从小到大排好了；HH:MM 可以直接比大小
    const time = days.includes(weekday) ? times.filter(x => back > 0 || x <= clock).pop() : undefined;
    if (time) return { day, time };
  }
  throw new Error('提醒没有选哪几天或者几点');
}
