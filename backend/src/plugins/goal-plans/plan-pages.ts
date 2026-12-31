// 计划里写了什么，给用户看和给秘书看的样子。官方方案和自建的计划共用，文字跟计划自己的语言走
import { t } from '../../i18n/messages';
import type { PluginBlock, PluginCard } from '../plugin-output';
import { formatStageTitle } from './goal-plan.texts';
import type { GoalPlanPractice } from './plan-file';
import type { PracticePlan } from './practice-plan';

/** 每一段是第几周到第几周，从第一段数起 */
function withWeeks({ stages, language }: PracticePlan) {
  let to = 0;
  return stages.map((stage) => {
    const from = to + 1;
    to += stage.weeks;
    return { stage, from, to, title: formatStageTitle(from, to, stage.name, language) };
  });
}

const frequency = (p: GoalPlanPractice, { language }: PracticePlan) => t('plan.frequency', { times: p.timesPerWeek, minutes: p.minutes }, language);
const goal = (outcome: string, { language }: PracticePlan) => t('plan.goal', { text: outcome }, language);

/** 插件页：每段一个标题，下面是练习、练到什么程度、参考链接 */
export function planPageBlocks(plan: PracticePlan): PluginBlock[] {
  return withWeeks(plan).flatMap(({ stage, title }): PluginBlock[] => [
    { type: 'section', title },
    { type: 'card_list', items: stage.practices.map((p) => ({ title: p.title, body: [frequency(p, plan), ...(p.howTo ? [p.howTo] : [])].join('\n') })) },
    // 用户写的是半句（"一次能做 15 个"），前面要有"练到："才通；我们写的方案是整句，照原样放。只有自建的有 start
    { type: 'text', text: plan.start === undefined ? stage.outcome : goal(stage.outcome, plan) },
    ...(stage.links.length > 0 ? [{ type: 'card_list' as const, items: stage.links.map((l) => ({ title: l.label, link: { url: l.url } })) }] : []),
  ]);
}

/** 一段一张小卡：聊天里看计划、新建时最后一步看计划用它；withOutcome 时最后加"练到：…" */
export function planStageCards(plan: PracticePlan, withOutcome: boolean): PluginCard[] {
  // 自建的和新建时改计划那一步的卡片写法一样，用逗号；我们写的方案照旧用冒号
  const line = plan.start === undefined ? 'plan.practice' : 'plan.practiceOwn';
  return withWeeks(plan).map(({ stage, title }) => ({
    title,
    body: [
      ...stage.practices.map((p) => t(line, { title: p.title, frequency: frequency(p, plan) }, plan.language)),
      ...(withOutcome ? [goal(stage.outcome, plan)] : []),
    ].join('\n'),
  }));
}

/** 给秘书看的每一段：第几周到第几周、练习、练到什么程度 */
export function planStagesForModel(plan: PracticePlan): Array<Record<string, unknown>> {
  return withWeeks(plan).map(({ stage, from, to }, i) => ({
    index: i + 1, name: stage.name, weeks: stage.weeks, weekFrom: from, weekTo: to, outcome: stage.outcome,
    practices: stage.practices.map(({ code, title, minutes, timesPerWeek, howTo }) => ({ code, title, minutes, timesPerWeek, howTo })),
  }));
}
