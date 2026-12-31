import type { Language } from '../../i18n/language';
import type { GoalPlanStage } from './plan-file';

/** 能排进日程的一份练习计划：我们写的拆解方案、用户自建插件里的计划都是这个样子。start 是自建的才有：想开始时说的话 */
export interface PracticePlan {
  id: string;
  language: Language;
  name: string;
  start?: string;
  stages: GoalPlanStage[];
}
