// 给用户看怎么排：一句话和一张卡片。聊天里和新建插件的最后一步用同一份
import { addDays, clockText } from '../../common/clock.util';
import { dateText } from '../../common/date.util';
import type { Language } from '../../i18n/language';
import { t } from '../../i18n/messages';
import type { PlanPreview, PluginChatCard } from '../plugin-output';
import { daysText } from '../recipes/recipe-remind';
import { daysFor, planEndDate, planWeeks, rotate, timesPerWeek } from './plan-schedule';
import type { Layout, PlanDays, Session } from './plan-schedule';
import type { PracticePlan } from './practice-plan';

/**
 * kind：第一次开始（从某一段重新开始也是它）、只改日子或时间、按改过的计划重新排。end 是用户自己定过的最后一天。
 * layout.sessions 不能是空的：一次都排不下时没有东西可给看，调用方先挡住
 */
export interface PlanOutline {
  plan: PracticePlan; startStage: number; agreed: PlanDays; layout: Layout; today: string;
  kind: 'start' | 'change' | 'again'; end?: string;
}

const MOVED_SHOWN = 5;
const EVENING = 18 * 60;

// 30 天里的日子不会弄错是哪一年
const nearText = (date: string, today: string, language: Language) =>
  (date === today ? t('plan.today', {}, language) : dateText(date, today, language, false));

/** 这些日子落在第几段；第一次练习那天是哪一段就看哪一段 */
const stageOf = ({ plan, layout }: PlanOutline) => plan.stages[layout.sessions[0].stageIndex];
const rangeText = (all: number[]): string => {
  const low = Math.min(...all), high = Math.max(...all);
  return low === high ? `${low}` : `${low}–${high}`;
};
/** 第一次练习那一段实际用的日子，和真的会排的几项（日子不够时有的练习排不上） */
const daysNow = (o: PlanOutline): number[] => daysFor(o.agreed.days, timesPerWeek(stageOf(o)), o.agreed.byUser);
const practicesNow = (o: PlanOutline) => [...new Set(rotate(stageOf(o).practices, daysNow(o).length))];
const minutesText = (o: PlanOutline): string => rangeText(practicesNow(o).map((p) => p.minutes));
const whenText = (o: PlanOutline, language: Language): string =>
  t('plan.when', { days: daysText(daysNow(o), language), time: o.agreed.time }, language);

export function planSay(o: PlanOutline, language: Language): string {
  const { layout, today, kind } = o, stage = stageOf(o);
  const next = nearText(layout.sessions[0].date, today, language), when = whenText(o, language);
  if (kind === 'change') return t('plan.say.change', { when, next }, language);
  if (kind === 'again') return t('plan.say.again', { n: layout.sessions[0].stageIndex + 1, stage: stage.name, when, next }, language);
  const what = practicesNow(o).map((p) => p.title).join(language === 'zh' ? '、' : ', ');
  return t('plan.say.start', { stage: stage.name, what, when, minutes: minutesText(o), count: layout.sessions.length }, language);
}

/** 排好以后说的话：今天晚上六点以后的说"今晚" */
export function doneSay(first: Pick<Session, 'date' | 'start'>, today: string, changed: boolean, language: Language): string {
  const date = first.date === today && first.start >= EVENING ? t('plan.tonight', {}, language) : nearText(first.date, today, language);
  return t(changed ? 'plan.say.changed' : 'plan.say.done', { next: t('plan.next', { date, time: clockText(first.start) }, language) }, language);
}

/** 改了时间、排不下的逐条写，太多的写总数 */
function movedLines(moved: Layout['moved'], today: string, language: Language): string[] {
  const lines = moved.map(({ date, to }) => {
    const day = nearText(date, today, language);
    return to === null ? t('plan.card.skipped', { date: day }, language) : t('plan.card.moved', { date: day, time: clockText(to) }, language);
  });
  return lines.length > MOVED_SHOWN ? [...lines.slice(0, MOVED_SHOWN), t('plan.card.movedMore', { count: lines.length - MOVED_SHOWN }, language)] : lines;
}

/** 真排的时候和给他看的不一样的地方：第一次换了一天、卡片上没写过的改动；写过要改、现在又不用改了的也说 */
export function changedLines(shown: Pick<PlanPreview, 'kind' | 'first' | 'moved'>, { moved, sessions }: Layout, today: string, language: Language): string[] {
  // 没写过的取出来是 undefined，和"排不下"的 null 分得开
  const before = new Map(shown.moved.map((m) => [m.date, m.to])), now = new Set(moved.map((m) => m.date));
  const back = sessions.filter((s) => before.has(s.date) && !now.has(s.date));
  const from = nearText(shown.first, today, language), to = nearText(sessions[0].date, today, language);
  return [
    ...(from !== to && !now.has(shown.first) ? [t(shown.kind === 'start' ? 'plan.say.firstMoved' : 'plan.say.nextMoved', { from, to }, language)] : []),
    ...movedLines(moved.filter((m) => before.get(m.date) !== m.to), today, language),
    ...(back.length > 1 ? [t('plan.say.backMany', { count: back.length, time: clockText(back[0].start) }, language)]
      : back.map((s) => t('plan.say.back', { date: nearText(s.date, today, language), time: clockText(s.start) }, language))),
  ];
}

export function planCard(o: PlanOutline, language: Language): PluginChatCard {
  const { plan, startStage, agreed, layout, today, kind } = o;
  const { day1, sessions, moved } = layout, first = sessions[0], stage = stageOf(o);
  const next = nearText(first.date, today, language), weeks = planWeeks(plan, startStage);
  const text = (value: string) => ({ type: 'text' as const, text: value });

  // 日子和用户说的、和前一段不一样的，都写明：后面几段从第几周起是哪几天；用户说的天数比计划多或者少。用户定的最后一天以后才开始的段不提
  const notes: string[] = [];
  let week = 1, days = daysNow(o), stages = plan.stages.length;
  for (const [i, s] of plan.stages.entries()) {
    if (i < startStage - 1) continue;
    if (o.end && addDays(day1!, (week - 1) * 7) > o.end) { stages = i; break; }
    const own = daysFor(agreed.days, timesPerWeek(s), agreed.byUser);
    if (i > first.stageIndex && own.join() !== days.join()) {
      notes.push(t('plan.card.laterDays', { week, days: daysText(own, language) }, language));
      days = own;
    }
    week += s.weeks;
  }
  if (agreed.byUser) {
    const said = agreed.days.length, times = timesPerWeek(stage);
    if (times < said) notes.unshift(t('plan.card.picked', { times, days: daysText(daysNow(o), language) }, language));
    const short = plan.stages.flatMap((s, i) => (i >= first.stageIndex && i < stages && timesPerWeek(s) > said ? [i] : []));
    if (short.length > 0) {
      const from = 1 + plan.stages.slice(startStage - 1, short[0]).reduce((n, s) => n + s.weeks, 0), asks = rangeText(short.map((i) => timesPerWeek(plan.stages[i])));
      notes.push(short[0] === first.stageIndex ? t('plan.card.fewer', { times: asks, count: said }, language) : t('plan.card.fewerLater', { week: from, times: asks, count: said }, language));
    }
  }
  const shown = movedLines(moved, today, language);

  return {
    title: plan.name,
    blocks: [
      text(t('plan.card.when', { when: whenText(o, language), minutes: minutesText(o) }, language)),
      text(t(kind === 'start' ? 'plan.card.stage' : 'plan.card.stageNow', { n: first.stageIndex + 1, stage: stage.name }, language)),
      text(t(kind === 'start' ? 'plan.card.count' : 'plan.card.countChange', { count: sessions.length, next }, language)),
      text(o.end ? t('plan.card.endByUser', { date: dateText(o.end, today, language) }, language)
        : t('plan.card.end', { weeks, date: dateText(planEndDate(day1!, weeks), today, language) }, language)),
      ...(notes.length > 0 ? [text(notes.join('\n'))] : []),
      ...(shown.length > 0 ? [{ type: 'notice' as const, tone: 'info' as const, text: shown.join('\n') }] : []),
    ],
  };
}
