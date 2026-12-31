// backend/src/plugins/recipes/recipe-manifest.ts
import type { Language } from '../../i18n/language';
import type { PluginManifest, Localized } from '../plugin.types';
import type { RecipePackage, RecipeAbility } from './recipe-package';
import { chartKind } from './recipe-chart';
import { isPlanOnly } from './recipe-plan';
import { remindLine } from './recipe-remind';
import { RECIPE_TEXTS } from './recipe-texts';

/** 把 {…} 换成用户写的字。替换用函数，$& 这类字符才会原样出来 */
function fill(text: Localized, value: string): Localized {
  const put = (s: string) => s.replace(/\{\w+\}/, () => value);
  return { zh: put(text.zh), en: put(text.en) };
}

/** 能力名：做法名，同一做法第二、三次加 _2、_3 */
export function recipeCapabilityNames(pkg: RecipePackage): string[] {
  const counts: Partial<Record<string, number>> = {};
  return pkg.abilities.map(a => {
    const prev = counts[a.action] ?? 0;
    const count = prev + 1;
    counts[a.action] = count;
    return count === 1 ? a.action : `${a.action}_${count}`;
  });
}

/** 能力说明：zh `${when}：${capability.zh}`，en `${when}: ${capability.en}`；插件还能"建议任务"时，"记一条"写明只存下来 */
export function recipeCapabilityDescription(pkg: RecipePackage, ability: RecipeAbility): Localized {
  const saveOnly = ability.action === 'add_record' && pkg.abilities.some(a => a.action === 'suggest_tasks');
  const withStored = ability.action === 'suggest_tasks' && !!ability.recentDays;
  const withChart = ability.action === 'show_recent' && !!pkg.record?.fields.some(f => chartKind(f) !== null);
  const cap = RECIPE_TEXTS.capability[
    saveOnly ? 'add_record_save_only' : withStored ? 'suggest_tasks_stored' : withChart ? 'show_recent_chart' : ability.action];
  return {
    zh: `${ability.when}：${cap.zh}`,
    en: `${ability.when}: ${cap.en}`,
  };
}

/** 记录本加"建议任务"的插件自动多的两项能力的说明，带插件名 */
export function storedCapabilityDescription(pkg: RecipePackage, name: 'list_records' | 'remove_records'): Localized {
  return fill(RECIPE_TEXTS.stored[name], pkg.name);
}

/** 有练习计划的插件自动多的"看计划"的说明，带开始时说的那句话 */
export function viewPlanDescription(start: string): Localized {
  return fill(RECIPE_TEXTS.viewPlan, start);
}

/** "它会"的一行：有例句用例句写，没有用"什么时候用"写 */
function willDoLine(ability: RecipeAbility): Localized {
  const { example, when, action } = ability;
  return fill(example ? RECIPE_TEXTS.willDo.byExample[action] : RECIPE_TEXTS.willDo.byWhen[action], example || when);
}

/**
 * 登记内容：id；kind 只有练习计划的是 'plan'，别的都是 'recipe'；singleLanguage pkg.language；
 * name/intro/icon.glyph 两个语言槽都填插件包里的同一份文字；
 * description = intro，用到模型时 + '\n\n' + RECIPE_TEXTS.billing；
 * willDo/cannotDo/dataLocation 按 RECIPE_TEXTS 中英文各生成，到点提醒那一行按 recipe-remind.ts；
 * needsAccount false；hasDailyCard = !!pkg.daily；hasPlan = !!pkg.plan，有计划的另带 planStart = 开始时说的那句
 */
export function buildRecipeManifest(id: string, pkg: RecipePackage): PluginManifest {
  const usesModel =
    pkg.abilities.some(a => a.action === 'ask_model' || a.action === 'suggest_tasks') ||
    pkg.daily?.source === 'model';
  const hasSuggestTasks = pkg.abilities.some(a => a.action === 'suggest_tasks');

  // "它会"：练习计划两行，每项本事一行，有 daily、到点提醒时各再加一行
  const willDo: Localized[] = [
    ...(pkg.plan ? RECIPE_TEXTS.willDo.plan.map(line => fill(line, pkg.plan.start)) : []),
    ...pkg.abilities.map(willDoLine),
  ];
  if (pkg.daily) {
    willDo.push({
      zh: RECIPE_TEXTS.willDo.daily.zh,
      en: RECIPE_TEXTS.willDo.daily.en,
    });
  }
  if (pkg.remind) willDo.push({ zh: remindLine(pkg.remind, 'zh'), en: remindLine(pkg.remind, 'en') });

  // "它碰不到"
  const cannotDo: Localized[] = [pkg.plan ? RECIPE_TEXTS.cannotDo.chat : RECIPE_TEXTS.cannotDo.tasksAndChat];
  if (hasSuggestTasks || pkg.plan) {
    cannotDo.push({
      zh: RECIPE_TEXTS.cannotDo.noTaskWithoutAgreement.zh,
      en: RECIPE_TEXTS.cannotDo.noTaskWithoutAgreement.en,
    });
  }

  // "数据存在哪"：计划和记下的内容各一句，两样都没有才说不保存
  const { withPlan, withRecord, noRecord } = RECIPE_TEXTS.dataLocation;
  const kept: Localized[] = [...(pkg.plan ? [withPlan] : []), ...(pkg.record ? [withRecord] : [])];
  if (kept.length === 0) kept.push(noRecord);
  const dataLocation: Localized = { zh: kept.map(x => x.zh).join(''), en: kept.map(x => x.en).join(' ') };

  // 详细说明：简介；用到模型时另起一段加扣点说明
  const description: Localized = {
    zh: usesModel ? `${pkg.intro}\n\n${RECIPE_TEXTS.billing.zh}` : pkg.intro,
    en: usesModel ? `${pkg.intro}\n\n${RECIPE_TEXTS.billing.en}` : pkg.intro,
  };

  return {
    id,
    kind: isPlanOnly(pkg) ? 'plan' : 'recipe',
    singleLanguage: pkg.language as Language,
    needsAccount: false,
    hasDailyCard: !!pkg.daily,
    hasPlan: !!pkg.plan,
    ...(pkg.plan ? { planStart: pkg.plan.start } : {}),
    name:  { zh: pkg.name,       en: pkg.name },
    icon:  { glyph: { zh: pkg.icon.glyph, en: pkg.icon.glyph }, color: pkg.icon.color },
    intro: { zh: pkg.intro,      en: pkg.intro },
    description,
    dataLocation,
    willDo,
    cannotDo,
    ...(pkg.remind ? { reminder: pkg.remind } : {}),
  };
}
