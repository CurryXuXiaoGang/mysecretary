// 照练习计划排的两个工具（规格 plugin/goal-plans）：preview_plan 给用户看怎么排，schedule_plan 照看过的那份排进日程。每份计划各认各的。
// 看没看过由这里把关，不靠模型自觉：schedule_plan 不收日子和时间，只认聊天记录里最后给看过的那一份
import { createHash } from 'crypto';
import { tool } from '@langchain/core/tools';
import type { StructuredTool } from '@langchain/core/tools';
import { z } from 'zod';
import { addDays, clockIn, clockText, toMinutes } from '../common/clock.util';
import { dateToCN } from '../common/date.util';
import type { Language } from '../i18n/language';
import { t } from '../i18n/messages';
import type { MessageKey } from '../i18n/messages';
import { dailyHours, defaultDays, endByUser, layOut, pickTime, planEndDate, planWeeks } from '../plugins/goal-plans/plan-schedule';
import type { Layout, PlanDays, PlanWindow, Session } from '../plugins/goal-plans/plan-schedule';
import { changedLines, doneSay, planCard, planSay } from '../plugins/goal-plans/plan-summary';
import type { PlanOutline } from '../plugins/goal-plans/plan-summary';
import { practiceRow } from '../plugins/goal-plans/plan-tasks';
import type { PracticePlan } from '../plugins/goal-plans/practice-plan';
import { MAX_PLUGIN_CARDS_PER_MESSAGE } from '../plugins/plugin-chat.bridge';
import type { PlanPreview, PluginCardRecord } from '../plugins/plugin-output';
import type { DateRange, PlanDay, TaskPlanService } from '../tasks/task-plan.service';
import type { TaskChangeContext } from '../tasks/task-undo.service';
import type { User } from '../users/entities/user.entity';
import { isRealDate } from './chat-context';

export interface PlanToolDeps {
  plans: TaskPlanService;
  /** 最近 24 小时里、这一轮之前，最后一张给看过这份计划怎么排的卡片；没有是 null */
  lastPreview(userId: string, planId: string): Promise<{ messageId: string; plan: PlanPreview } | null>;
  now(): Date;
  /** 排进日程以后调用：撤销会跳过这一轮自己的改动、撤掉更早的那批，所以这一轮不能再撤销 */
  onScheduled?(): void;
}

/** 一次排几天；最晚从第 30 天开始，所以读两倍的日程就够 */
const DAYS = 30;

/** 起步那一段起的内容的摘要值：变了，就是看过以后改过计划 */
const digestOf = (plan: PracticePlan, startStage: number): string =>
  createHash('sha256').update(JSON.stringify(plan.stages.slice(startStage - 1))).digest('hex').slice(0, 16);

// 每次聊天都会带上，所以每份计划只写编号、名字和开始时说的那句；内容要调 view_plan 才给
const TEXTS = {
  zh: {
    preview:
      '给用户看照练习计划怎么排，不改任何任务。用户要开始练一份计划、改练习的日子或时间、从某一段或某一天重新开始、重新排一下时调用，不用先查日程。' +
      '和用户说的对不上的不要用，对得上的不止一份时先问用哪一份；计划有开始前的问题的先问完。还没给他看过的，日子和时间前面几句里说过的也算，要带上。用户不想用计划就照常自己拆；用户说不练了，用 delete_task 删掉那个目标。' +
      '结果里的 say 是写好的话，照着说给用户。他看过以后还要改的，只带这次改的就行，没带的日子和时间照给他看过的来；重新开始的，从哪一段、哪天还要带上。正在练的什么都不带，是照现在说好的重新排；他想再看一眼刚才那份，把那份的日子和时间带上。' +
      '练什么、每次多久，要多练几次、多练几周，这里改不了，也不要用别的工具一条条改任务：请用户去这个插件里改，改完再用它重新排；编号不是 u- 开头的是官方方案，不能改，照实说。' +
      '想少练几天的，问清是哪几天，用 days 带上；想提早结束的，用 update_task 改那个目标的最后一天，后面的练习会跟着删。装着的计划：',
    schedule:
      '用户看过怎么排、同意以后调用，照给他看过的那份排进日程，会避开已有的安排，不用先查日程。还没给他看、或者他还没回话时不要调用。' +
      '结果里有 changed 时，那是和给他看的不一样的地方，也要告诉他。装着的计划：',
    planId: '计划的编号',
    days: '星期几，1 是周一、7 是周日。用户说了才带，没说不要自己填',
    time: '几点开始，HH:MM。用户说了才带，没说不要自己填',
    startDate: '从哪天开始，YYYY-MM-DD。用户说了才带，没说不要自己填',
    startStage: '从第几段开始，从 1 数。用户说了才带，没说不要自己填；计划有开始前的问题的，按用户的回答定',
    plan: ({ id, name, start }: PracticePlan) => `${id}：${name}${start ? `（用户会说"${start}"）` : ''}`,
  },
  en: {
    preview:
      'Shows the user how a practice plan would be scheduled, without changing any tasks. Call it when they want to start a plan, change its days or time, restart from a certain part or date, or reschedule it; no need to look up their schedule first. ' +
      "Don't use a plan that doesn't fit what they said; if more than one fits, ask which one. If the plan has start questions, ask them first. Until they have seen a schedule, days and a time they gave earlier in the chat count too, so pass them. If they don't want to use a plan, break the goal down yourself as usual; if they want to stop, delete the goal with delete_task. " +
      'The result has a ready-made line called "say": say it to the user as it is. If they want changes after seeing it, pass only what changes, and any days or time you leave out stay as shown; when restarting, pass the part or date again. For a plan already under way, passing nothing reschedules it with the days and time already agreed; to show the last one again, pass its days and time. ' +
      "What to practice, minutes, more times a week or more weeks can't be changed here, and don't edit tasks one by one with other tools: ask the user to edit the plugin, then reschedule with this tool. Plans whose id doesn't start with u- are built in and can't be edited, so say so. " +
      "To practice on fewer days, ask which days and pass days; to end earlier, change the goal's end date with update_task, and later practice is removed too. Installed plans:",
    schedule:
      "Call it after the user has seen the schedule and agreed; it schedules what they saw and works around what's already planned, so no need to look up their schedule first. Don't call it before they have seen it or before they reply. " +
      'If the result has a list called "changed", it says what differs from what they saw, so tell them that too. Installed plans:',
    planId: "The plan's id",
    days: 'Days of the week, 1 is Monday and 7 is Sunday. Only when the user said so; otherwise leave it out',
    time: 'Start time, HH:MM. Only when the user said so; otherwise leave it out',
    startDate: 'The day to start, YYYY-MM-DD. Only when the user said so; otherwise leave it out',
    startStage: "The part to start from, counting from 1. Only when the user said so; otherwise leave it out. If the plan has start questions, go by the user's answers",
    plan: ({ id, name, start }: PracticePlan) => `${id}: ${name}${start ? ` (the user will say "${start}")` : ''}`,
  },
} satisfies Record<Language, object>;

interface PreviewArgs { plan_id: string; days?: number[]; time?: string; start_date?: string; start_stage?: number }
const CLOCK = /^([01]?\d|2[0-3]):[0-5]\d$/;
// 参数写错了也先收下，由下面回它一句。不让 zod 抛错：那样会记成一条错误日志，这一轮在给看新的也记不下来
const hint = (type: Record<string, unknown>, description: string) => z.any().meta({ ...type, description });
const wellFormed = ({ days, time, start_stage }: PreviewArgs): boolean =>
  (days == null || (Array.isArray(days) && days.every((d) => Number.isInteger(d) && d >= 1 && d <= 7))) &&
  (time == null || CLOCK.test(time)) && (start_stage == null || Number.isInteger(start_stage));

/** 最近给看过、还没照着排的那份。照着排过、后来取消了的也不算：那是他不要了的 */
export async function pendingPreview(userId: string, planId: string, { plans, lastPreview }: Pick<PlanToolDeps, 'plans' | 'lastPreview'>): Promise<PlanPreview | null> {
  const seen = await lastPreview(userId, planId);
  return seen && !(await plans.used(userId, planId, seen.messageId)) ? seen.plan : null;
}

/** 装着计划时才有的两个工具；plans 是空的返回 [] */
export function buildPlanTools(
  user: User, plans: PracticePlan[], language: Language, cards: PluginCardRecord[], change: TaskChangeContext, deps: PlanToolDeps,
): StructuredTool[] {
  if (plans.length === 0) return [];
  const texts = TEXTS[language];
  const timezone = user.timezone || 'Asia/Shanghai';
  const hours = dailyHours(user);
  // 同一轮里同一份计划，给看和排只能有一样：接着排，用户还没回话；排好再给看新的，他会以为已经改了。
  // 给看没给成的、卡片放不下的也算给看，值是给他看的那几次练习
  const previewedNow = new Map<string, Session[]>(), scheduledNow = new Set<string>();
  // 这一轮用户说了行、因为看过以后改了计划没排成的：接着重新给看，他要的就是看过的那份
  const agreedNow = new Set<string>();

  const error = (key: MessageKey, params: Record<string, string | number> = {}) => ({ error: t(key, params, language) });
  const planOf = (id: string) => plans.find((p) => p.id === id);
  const rangeNow = (): DateRange => {
    const now = deps.now(), today = dateToCN(now, timezone);
    return { from: today, to: addDays(today, DAYS * 2 - 1), today, clock: clockIn(now, timezone) };
  };

  /** 从哪一段、哪天算起，排哪些日子；end 是用户自己定过的最后一天。给看和真排都走这里，真排时读到的是加锁以后的 */
  const frameOf = (
    { kind, startStage, startDate }: Pick<PlanPreview, 'kind' | 'startStage' | 'startDate'>, { goal, busy, taken }: PlanDay, { today, clock }: DateRange,
  ) => {
    const window = (from: string, to: string): PlanWindow => ({ from, to, today, clock, busy, taken, hours });
    // 排 30 天，原来排得更远的排到原来那天：少排的那几天夜里会补上，夜里补的撤销不掉，再撤销就有一天练两次
    const from = kind === 'start' && startDate > today ? startDate : today, month = addDays(from, DAYS - 1);
    const through = goal?.planSchedule.through, last = through > month ? through : month;
    if (kind === 'start') return { startStage, day1: null, end: null, window: window(from, last) };
    const end = endByUser(goal);
    return { startStage: goal.planStartStage, day1: goal.planStartedOn, end, window: window(today, end && end < last ? end : last) };
  };

  /** 一次都排不出来，是为什么 */
  const nothingFits = (plan: PracticePlan, { startStage, day1, window }: ReturnType<typeof frameOf>, { moved }: Layout) => {
    // 计划改短了，照现在的算，最后一天已经过了
    if (day1 !== null && planEndDate(day1, planWeeks(plan, startStage)) < window.today) return error('plan.error.finished');
    // 有说好的日子、就是放不下，是钟点的问题；一天都没有，是计划快结束了
    return error(day1 === null || moved.length > 0 ? 'plan.error.noRoom' : 'plan.error.noDaysLeft');
  };

  const previewPlan = async (args: PreviewArgs) => {
    const { plan_id, days, time, start_date, start_stage } = args;
    const plan = planOf(plan_id);
    if (!plan) return error('plan.error.notInstalled');
    if (scheduledNow.has(plan.id)) return error('plan.error.scheduledThisTurn');
    previewedNow.set(plan.id, previewedNow.get(plan.id) ?? []);
    if (!wellFormed(args)) return error('plan.error.badArgs');
    const range = rangeNow(), { today } = range, latest = addDays(today, DAYS - 1);
    if (start_date != null && !(isRealDate(start_date) && start_date >= today && start_date <= latest)) {
      return error('plan.error.badDate', { from: today, to: latest });
    }

    const day = await deps.plans.look(user.id, plan.id, range), { goal } = day, agreed = goal?.planSchedule;
    // 这一轮给看过的别的计划也当成已有的安排：两份一起开始，才不会都排在同一个钟点
    for (const [id, sessions] of previewedNow) {
      if (id !== plan.id) for (const { date, start, end } of sessions) day.busy.set(date, [...(day.busy.get(date) ?? []), { start, end }]);
    }

    // 用户这次没说的，先照最近给看过、还没排的那份，不靠模型记得带上；再照目标上说好的；都没有的由系统定。
    // 正在练的什么都没说，就是重新排一下，照目标上说好的，不看给看过、他没答应的那份
    const justAgain = goal && !days?.length && !time && start_stage == null && start_date == null;
    const pending = justAgain && !agreedNow.has(plan.id) ? null : await pendingPreview(user.id, plan.id, deps);
    // 正在练的不照那份重新开始，除非刚说了行：他可能已经不想了，又没有办法说「不要重新开始」
    const fromPending = !goal || (agreedNow.has(plan.id) && pending?.kind === 'start');
    const startStage = start_stage ?? (fromPending ? pending?.startStage : goal.planStartStage) ?? 1;
    const startDate = start_date ?? (fromPending ? pending?.startDate : null) ?? null;
    if (!plan.stages[startStage - 1]) return fromPending || start_stage != null ? error('plan.error.badStage', { max: plan.stages.length }) : error('plan.error.finished');
    const said = days?.length ? [...new Set(days)].sort() : undefined;
    // 系统定的日子不照那份：换了起步的那一段、改过计划的，要按现在的次数重新定
    const base = pending?.byUser ? pending : agreed;
    const which = said ? { days: said, byUser: true } : { days: base?.days ?? defaultDays(plan.stages[startStage - 1]), byUser: base?.byUser ?? false };
    const known = time ? clockText(toMinutes(time)) : pending?.time ?? agreed?.time;

    const restart = fromPending || start_stage != null || start_date != null;
    const kind = restart ? 'start' : said || time || known !== agreed.time || which.days.join() !== agreed.days.join() ? 'change' : 'again';
    const frame = frameOf({ kind, startStage, startDate }, day, range);
    const at = known ?? pickTime(plan.stages.slice(startStage - 1), which, frame.window);
    if (at === null) return { ask: t('plan.tool.askTime', {}, language) };
    const chosen: PlanDays = { ...which, time: at };
    const layout = layOut(plan, startStage, chosen, frame.day1, frame.window);
    if (layout.sessions.length === 0) return nothingFits(plan, frame, layout);

    const outline: PlanOutline = { plan, startStage, agreed: chosen, layout, today, kind, end: frame.end };
    const say = planSay(outline, language), card = planCard(outline, language);
    previewedNow.set(plan.id, layout.sessions);
    // 同一轮里又看了一遍的，只留最后这张
    const earlier = cards.findIndex((c) => c.plan && c.pluginId === plan.id);
    if (earlier >= 0) cards.splice(earlier, 1);
    if (cards.length >= MAX_PLUGIN_CARDS_PER_MESSAGE) {
      const lines = card.blocks.flatMap((b) => ('text' in b ? [b.text] : []));
      return { say, card: lines.join('\n'), next: t('plan.tool.noCard', { max: MAX_PLUGIN_CARDS_PER_MESSAGE }, language) };
    }
    cards.push({
      pluginId: plan.id, pluginName: plan.name, card,
      plan: { ...chosen, startStage, startDate, kind, first: layout.sessions[0].date, moved: layout.moved, digest: digestOf(plan, startStage) },
    });
    return { say, card: t('plan.tool.card', {}, language), next: t('plan.tool.next', {}, language) };
  };

  const schedulePlan = async ({ plan_id }: { plan_id: string }) => {
    const plan = planOf(plan_id);
    if (!plan) return error('plan.error.notInstalled');
    if (previewedNow.has(plan.id)) return error('plan.error.waitForUser');
    const seen = await deps.lastPreview(user.id, plan.id);
    if (!seen) return error('plan.error.previewFirst');
    const { messageId, plan: chosen } = seen, { days, byUser, time } = chosen;
    // already 是告诉 streamChat 的：这时秘书说「已经排好了」是实话
    const already = { ...error('plan.error.alreadyScheduled'), already: true };
    // 照它排的目标已经不在练的，加锁以后读不到，在这里查。取消（3）、没做到（4）的，练习已经一起删了，不能说早就排好了；
    // 也不照旧的那份排：用户这声「行」可能只是在应取消那句
    const status = await deps.plans.used(user.id, plan.id, messageId);
    if (status) return status > 2 ? error('plan.error.previewFirst') : already;
    if (chosen.digest !== digestOf(plan, chosen.startStage)) {
      agreedNow.add(plan.id);
      return error('plan.error.previewFirst');
    }

    const range = rangeNow();
    let refused = error('plan.error.previewFirst');
    let layout: Layout;
    const done = await deps.plans.schedule(user.id, plan.id, range, (day) => {
      const { goal } = day;
      // 加锁以后再查一次：两台设备同时说行，前一个刚照这份排完
      if (goal?.planSchedule.preview === messageId) {
        refused = already;
        return null;
      }
      // 看过的是怎么改，要改的那个目标却没了
      if (!goal && chosen.kind !== 'start') return null;
      const frame = frameOf(chosen, day, range), { startStage, day1, end, window } = frame;
      layout = layOut(plan, startStage, chosen, day1, window);
      if (layout.sessions.length === 0) {
        refused = nothingFits(plan, frame, layout);
        return null;
      }
      const weeks = planWeeks(plan, startStage), planEnd = planEndDate(layout.day1, weeks);
      return {
        goal: {
          // 目标的名字用户可能改过，不改回去
          title: goal?.title ?? plan.name,
          periodStart: layout.day1, periodEnd: end ?? planEnd,
          planStartStage: startStage, planStartedOn: layout.day1,
          planSchedule: {
            days, byUser, time, preview: messageId,
            // 计划先练完的只记到那天，以后计划加长，多出来的日子夜里才排得上
            through: planEnd < window.to ? planEnd : window.to,
            // 最后一天是用户定的，周数就不跟着计划变：两边碰巧一样长，以后就认不出是谁定的了
            weeks: end ? goal.planSchedule.weeks : weeks,
          },
        },
        rows: layout.sessions.map((session) => practiceRow(plan, session)),
      };
    }, change);
    if (!done) return refused;
    scheduledNow.add(plan.id);
    deps.onScheduled?.();

    const changed = changedLines(chosen, layout, range.today, language);
    return {
      done: true, id: done.tasks[0].id, count: done.tasks.length,
      say: doneSay(layout.sessions[0], range.today, chosen.kind !== 'start', language),
      ...(changed.length > 0 ? { changed } : {}),
    };
  };

  const planId = hint({ type: 'string', enum: plans.map((p) => p.id) }, texts.planId);
  const listed = plans.map((p) => `\n${texts.plan(p)}`).join('');
  return [
    tool(async (args) => JSON.stringify(await previewPlan(args)), {
      name: 'preview_plan',
      description: texts.preview + listed,
      schema: z.object({
        plan_id: planId,
        days: hint({ type: 'array', items: { type: 'integer', minimum: 1, maximum: 7 } }, texts.days).optional(),
        time: hint({ type: 'string', pattern: CLOCK.source }, texts.time).optional(),
        start_date: hint({ type: 'string' }, texts.startDate).optional(),
        start_stage: hint({ type: 'integer' }, texts.startStage).optional(),
      }),
    }),
    tool(async (args) => JSON.stringify(await schedulePlan(args)), {
      name: 'schedule_plan',
      description: texts.schedule + listed,
      schema: z.object({ plan_id: planId }),
    }),
  ];
}
