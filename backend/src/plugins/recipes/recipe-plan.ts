// backend/src/plugins/recipes/recipe-plan.ts
// 插件包里的练习计划：逐项检查，和变成能排进日程的样子。
// 和 recipe-package.ts 互相引用，所以 RECIPE_LIMITS 只在函数里用，不在加载时读
import type { Language } from '../../i18n/language';
import type { MessageKey } from '../../i18n/messages';
import type { PracticePlan } from '../goal-plans/practice-plan';
import { RECIPE_LIMITS, type RecipePackage } from './recipe-package';

export interface RecipePlan {
  /** 想开始时说的话 */
  start: string;
  stages: Array<{
    name: string;
    weeks: number;
    /** 练到什么程度 */
    outcome: string;
    practices: Array<{ title: string; timesPerWeek: number; minutes: number; howTo?: string }>;
  }>;
}

/** 逐项检查，规格 plugin/recipes「插件包的内容与检查」；先后和改计划那一页从上到下一样，第一条就是最上面的那处 */
export function planIssues(
  plan: RecipePlan,
  language: Language,
  add: (path: string, key: MessageKey, params?: Record<string, string | number>) => void,
): void {
  const { planStages, planPractices, planStageWeeks, planTotalWeeks, planTimes, planMinutesMin, planMinutesMax, example } = RECIPE_LIMITS;
  // 字数上限中英文各一套
  const lengthOf = (name: 'planStageName' | 'planOutcome' | 'planPractice' | 'planHowTo') =>
    RECIPE_LIMITS[`${name}${language === 'zh' ? 'Zh' : 'En'}` as const];
  const text = (path: string, value: string, max: number, missing: MessageKey, tooLong: MessageKey, at = {}) => {
    if (!value) add(path, missing, at);
    else if (value.length > max) add(path, tooLong, { ...at, max });
  };
  const outside = (value: number, min: number, max: number) => value < min || value > max;

  for (const [i, stage] of plan.stages.entries()) {
    const { practices } = stage;
    const path = `plan.stages.${i}`, n = i + 1;
    text(`${path}.name`, stage.name, lengthOf('planStageName'), 'recipe.missing.planStageName', 'recipe.invalid.planStageName', { n });
    if (outside(stage.weeks, 1, planStageWeeks)) add(`${path}.weeks`, 'recipe.invalid.planStageWeeks', { n, max: planStageWeeks });
    if (practices.length === 0) add(`${path}.practices`, 'recipe.missing.planPractice', { n });
    if (practices.length > planPractices) add(`${path}.practices`, 'recipe.invalid.planPracticeCount', { n, max: planPractices });
    for (const [j, p] of practices.entries()) {
      const at = { n, m: j + 1 }, one = `${path}.practices.${j}`;
      text(`${one}.title`, p.title, lengthOf('planPractice'), 'recipe.missing.planPracticeTitle', 'recipe.invalid.planPracticeTitle', at);
      if (outside(p.timesPerWeek, 1, planTimes)) add(`${one}.timesPerWeek`, 'recipe.invalid.planTimes', { ...at, max: planTimes });
      if (outside(p.minutes, planMinutesMin, planMinutesMax)) add(`${one}.minutes`, 'recipe.invalid.planMinutes', { ...at, min: planMinutesMin, max: planMinutesMax });
      if (p.howTo?.length > lengthOf('planHowTo')) add(`${one}.howTo`, 'recipe.invalid.planHowTo', { ...at, max: lengthOf('planHowTo') });
    }
    if (practices.reduce((sum, p) => sum + p.timesPerWeek, 0) > planTimes) add(`${path}.practices`, 'recipe.invalid.planTooOften', { n, max: planTimes });
    text(`${path}.outcome`, stage.outcome, lengthOf('planOutcome'), 'recipe.missing.planOutcome', 'recipe.invalid.planOutcome', { n });
  }

  if (plan.stages.length === 0) add('plan.stages', 'recipe.missing.planStage');
  if (plan.stages.length > planStages) add('plan.stages', 'recipe.invalid.planStageCount', { max: planStages });
  if (plan.stages.reduce((sum, s) => sum + s.weeks, 0) > planTotalWeeks) add('plan.stages', 'recipe.invalid.planTotalWeeks', { max: planTotalWeeks });
  text('plan.start', plan.start, example, 'recipe.missing.planStart', 'recipe.invalid.planStart');
}

/** 只有练习计划，别的积木一样都没有：类别算方案 */
export function isPlanOnly(pkg: RecipePackage): boolean {
  return !!pkg.plan && !pkg.record && pkg.abilities.length === 0 && !pkg.daily && !pkg.page && !pkg.remind;
}

/** 变成能排的样子，插件包里要有计划。代号按位置给，s1p1 是第一段第一项，只用来认出这是哪一项练习 */
export function toPracticePlan(id: string, pkg: RecipePackage): PracticePlan {
  const { start, stages } = pkg.plan!;
  return {
    id, language: pkg.language, name: pkg.name, start,
    stages: stages.map((stage, i) => ({
      ...stage,
      practices: stage.practices.map((p, j) => ({ ...p, code: `s${i + 1}p${j + 1}`, howTo: p.howTo ?? '' })),
      links: [],
    })),
  };
}
