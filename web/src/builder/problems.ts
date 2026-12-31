import { getLang, Key, t } from '../i18n';
import { Issue, Problem } from './flow';

// 一处问题怎么说：没填的说还差什么，不对的说哪里不对
const say: Record<Problem, Key> = {
  name: 'pluginBuilderNeedName', glyph: 'pluginBuilderNeedGlyph', intro: 'pluginBuilderNeedIntro', fields: 'pluginBuilderNeedFields', fieldLabel: 'pluginBuilderNeedFields',
  saves: 'pluginBuilderNeedSaves', options: 'pluginBuilderNeedOptions', talk: 'pluginBuilderNeedTalk', prompt: 'pluginBuilderNeedRequest', pool: 'pluginBuilderNeedLines',
  pageText: 'pluginBuilderNeedPageText', nothing: 'pluginBuilderNeedAnything', tooLong: 'pluginBuilderTooLong', duplicate: 'pluginBuilderDuplicate',
  tooMany: 'pluginBuilderTooManyItems', tooManyAbilities: 'pluginBuilderTooManyDoes', tooFewOptions: 'pluginBuilderTooFewOptions', tooManyOptions: 'pluginBuilderTooManyOptions',
  optionTooLong: 'pluginBuilderOptionTooLong', optionDuplicate: 'pluginBuilderOptionDuplicate', optionLocked: 'pluginBuilderOptionLocked', tooManyLines: 'pluginBuilderTooManyPool',
  lineTooLong: 'pluginBuilderLineTooLong', pagePool: 'pluginBuilderPageNeedsLines', remindTime: 'pluginBuilderNeedRemindTime', remindDay: 'pluginBuilderNeedRemindDay',
  remindText: 'pluginBuilderNeedRemindText', tooManyTimes: 'pluginBuilderTooManyTimes', planMissing: 'pluginBuilderNeedPlan', planStageName: 'pluginBuilderNeedPlanStageName',
  planPractice: 'pluginBuilderNeedPlanPractice', planOutcome: 'pluginBuilderNeedPlanOutcome', planTooOften: 'pluginBuilderPlanTooOften', planTooLong: 'pluginBuilderPlanTooLong',
};
export const issueText = ({ path, problem, max = 0 }: Issue): string =>
  (path.endsWith('.when') ? t('pluginBuilderWhenTooLong') : t(say[problem], { max, n: Number(path.split('.').at(-1)) + 1 }));

// 没有自己的框可标的问题，写在按钮上方
const boxless = (path: string) => ['record.fields', 'abilities', 'page.show', 'remind.times', 'plan.stages'].includes(path) || path.endsWith('.when');
// 按钮上方的几行：没有框可标的一条一行，然后是「还差：……」，同样的话只说一遍
export function footerLines(issues: Issue[]): string[] {
  const missing = [...new Set(issues.filter((i) => i.missing).map(issueText))];
  const lines = issues.filter((i) => !i.missing && boxless(i.path)).map(issueText);
  return missing.length ? [...lines, t('pluginBuilderMissing', { items: missing.join(getLang() === 'zh' ? '、' : ', ') })] : lines;
}
