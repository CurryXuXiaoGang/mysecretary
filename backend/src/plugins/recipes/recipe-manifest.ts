// backend/src/plugins/recipes/recipe-manifest.ts
import type { Language } from '../../i18n/language';
import type { PluginManifest, Localized } from '../plugin.types';
import type { RecipePackage, RecipeAbility } from './recipe-package';
import { RECIPE_TEXTS } from './recipe-texts';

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

/** 能力说明：zh `${when}：${capability.zh}`，en `${when}: ${capability.en}` */
export function recipeCapabilityDescription(ability: RecipeAbility): Localized {
  const cap = RECIPE_TEXTS.capability[ability.action];
  return {
    zh: `${ability.when}：${cap.zh}`,
    en: `${ability.when}: ${cap.en}`,
  };
}

/**
 * 登记内容：id；kind 'recipe'；singleLanguage pkg.language；
 * name/intro/icon.glyph 两个语言槽都填插件包里的同一份文字；
 * description = intro，用到模型时 + '\n\n' + RECIPE_TEXTS.billing；
 * willDo/cannotDo/dataLocation 按 RECIPE_TEXTS 中英文各生成；
 * needsAccount false；hasDailyCard = !!pkg.daily
 */
export function buildRecipeManifest(id: string, pkg: RecipePackage): PluginManifest {
  const usesModel =
    pkg.abilities.some(a => a.action === 'ask_model' || a.action === 'suggest_tasks') ||
    pkg.daily?.source === 'model';
  const hasSuggestTasks = pkg.abilities.some(a => a.action === 'suggest_tasks');

  // "它会"：每项本事一行，有 daily 时再加一行
  const willDo: Localized[] = pkg.abilities.map(a => {
    const tpl = RECIPE_TEXTS.willDo[a.action];
    return {
      zh: tpl.zh.replace('{when}', a.when),
      en: tpl.en.replace('{when}', a.when),
    };
  });
  if (pkg.daily) {
    willDo.push({
      zh: RECIPE_TEXTS.willDo.daily.zh,
      en: RECIPE_TEXTS.willDo.daily.en,
    });
  }

  // "它碰不到"
  const cannotDo: Localized[] = [
    { zh: RECIPE_TEXTS.cannotDo.tasksAndChat.zh, en: RECIPE_TEXTS.cannotDo.tasksAndChat.en },
  ];
  if (hasSuggestTasks) {
    cannotDo.push({
      zh: RECIPE_TEXTS.cannotDo.noTaskWithoutAgreement.zh,
      en: RECIPE_TEXTS.cannotDo.noTaskWithoutAgreement.en,
    });
  }

  // "数据存在哪"
  const dataLocation: Localized = pkg.record
    ? { zh: RECIPE_TEXTS.dataLocation.withRecord.zh, en: RECIPE_TEXTS.dataLocation.withRecord.en }
    : { zh: RECIPE_TEXTS.dataLocation.noRecord.zh, en: RECIPE_TEXTS.dataLocation.noRecord.en };

  // 详细说明：简介；用到模型时另起一段加扣点说明
  const description: Localized = {
    zh: usesModel ? `${pkg.intro}\n\n${RECIPE_TEXTS.billing.zh}` : pkg.intro,
    en: usesModel ? `${pkg.intro}\n\n${RECIPE_TEXTS.billing.en}` : pkg.intro,
  };

  return {
    id,
    kind: 'recipe',
    singleLanguage: pkg.language as Language,
    needsAccount: false,
    hasDailyCard: !!pkg.daily,
    name:  { zh: pkg.name,       en: pkg.name },
    icon:  { glyph: { zh: pkg.icon.glyph, en: pkg.icon.glyph }, color: pkg.icon.color },
    intro: { zh: pkg.intro,      en: pkg.intro },
    description,
    dataLocation,
    willDo,
    cannotDo,
  };
}
