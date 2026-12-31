import { clockText } from '../../common/clock.util';
import type { Session } from './plan-schedule';
import type { PracticePlan } from './practice-plan';

/** 排好的一次练习，变成要写进任务表的一行：就是 tasks 的 PracticeRow，插件这边不引用 tasks，所以没标类型 */
export function practiceRow(plan: PracticePlan, { date, start, end, stageIndex, practice }: Session) {
  const { name, links } = plan.stages[stageIndex];
  const source = plan.language === 'zh' ? `来源：《${plan.name}》· ${name}` : `Source: ${plan.name} · ${name}`;
  return {
    date, startTime: clockText(start), endTime: clockText(end), title: practice.title, minutes: practice.minutes, practice: practice.code,
    description: [...(practice.howTo ? [practice.howTo] : []), ...links.map((l) => `${l.label} ${l.url}`), source].join('\n'),
  };
}
