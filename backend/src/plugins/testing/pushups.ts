import type { Language } from '../../i18n/language';
import type { RecipePackage } from '../recipes/recipe-package';

/** 规格里的俯卧撑：只有练习计划的自建插件，三段各 4 周，每周 3 次、每次 20 分钟；只有第一段写了怎么练 */
export const PUSHUPS: RecipePackage = {
  version: 1,
  language: 'zh',
  name: '俯卧撑',
  icon: { glyph: '俯', color: '#DB2777' },
  intro: '一共 12 周，每周 3 次',
  abilities: [],
  plan: {
    start: '开始练俯卧撑',
    stages: [
      {
        name: '打基础', weeks: 4, outcome: '一次能做 15 个跪姿的',
        practices: [{ title: '跪姿俯卧撑', timesPerWeek: 3, minutes: 20, howTo: '膝盖着地，胸口贴近地面再撑起来' }],
      },
      { name: '上强度', weeks: 4, outcome: '一次能做 12 个', practices: [{ title: '标准俯卧撑', timesPerWeek: 3, minutes: 20 }] },
      { name: '冲目标', weeks: 4, outcome: '一次能做 25 个', practices: [{ title: '递增组', timesPerWeek: 3, minutes: 20 }] },
    ],
  },
};

/** 每一处都写到上限的一份：六段、一共 52 周，一段一周 7 次，每次 120 分钟 */
export function fullestPlan(language: Language): RecipePackage {
  const [intro, name, outcome, title, howTo] = language === 'zh' ? [30, 8, 60, 20, 150] : [80, 20, 120, 40, 300];
  const practices = [3, 2, 2].map((timesPerWeek) => ({ title: '练'.repeat(title), timesPerWeek, minutes: 120, howTo: '怎'.repeat(howTo) }));
  return {
    ...PUSHUPS, language, name: '名'.repeat(12), icon: { glyph: language === 'zh' ? '练' : 'P', color: '#DB2777' }, intro: '简'.repeat(intro),
    plan: { start: '始'.repeat(30), stages: [12, 12, 12, 12, 2, 2].map((weeks) => ({ name: '段'.repeat(name), weeks, outcome: '到'.repeat(outcome), practices })) },
  };
}
