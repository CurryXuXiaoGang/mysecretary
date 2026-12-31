import type { RecipePackage } from '../recipes/recipe-package';
import { mt } from './market-texts';

/**
 * 停用自建插件包：只留名字、图标、记录项和记录页，让装过的人还能看、能删自己记的；
 * 能力、提示词、每日内容、提醒、计划、作者的说明文字全部去掉
 */
export function retireRecipe(pkg: RecipePackage): RecipePackage {
  const { language, name, icon, record } = pkg;
  return {
    version: 1,
    language,
    name,
    icon,
    intro: mt('retiredIntro', language),
    ...(record ? { record } : {}),
    abilities: [],
    page: record ? { show: 'records' } : { show: 'text', text: mt('retiredPage', language) },
  };
}
