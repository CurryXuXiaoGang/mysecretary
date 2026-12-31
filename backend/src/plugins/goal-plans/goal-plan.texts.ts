import type { Language } from '../../i18n/language';
import type { Localized } from '../plugin.types';

export const GOAL_PLAN_TEXTS: Record<Language, {
  dataLocation: string;
  willDo: string[];
  cannotDo: string[];
  viewPlanDescription: string;
}> = {
  zh: {
    dataLocation: '方案内容由我们提供并保存；按方案排出来的任务就是你自己的任务，和其他任务一样保存。',
    willDo: [
      '你说出对得上的目标时，先问几个问题、给你看按方案排的预览，你同意后再排进日程',
      '每条任务附上做法和参考链接，并注明来自这份方案',
      '之后每晚接着按方案排后面几周',
    ],
    cannotDo: [
      '你的聊天记录',
      '不经你同意不会建任何任务',
    ],
    viewPlanDescription:
      '用户说出和这份方案对得上的宽泛目标，或者问方案里练什么、怎么练时先调用。要照它练的：有开始前的问题就一个一个问，问完用 preview_plan 给用户看怎么排，带上从第几段开始。用户说不用方案就照常拆。',
  },
  en: {
    dataLocation: 'The plan content is provided and stored by us. Tasks scheduled from the plan are your own tasks and are stored like any other task.',
    willDo: [
      'When you name a goal it fits, it asks a few questions and shows a preview first, and only schedules after you agree',
      'Each task comes with how-to steps and reference links, and notes which plan it came from',
      'Every night it keeps scheduling the following weeks from the plan',
    ],
    cannotDo: [
      'Your chat history',
      'It never creates a task without your agreement',
    ],
    viewPlanDescription:
      "Use when the user names a broad goal this plan fits or asks what's in it. To begin: ask its questions (if any) one by one, then use preview_plan with the start stage. If they decline, plan as usual.",
  },
};

export function formatStageTitle(weekFrom: number, weekTo: number, name: string, language: Language): string {
  if (language === 'zh') {
    return weekFrom === weekTo ? `第 ${weekFrom} 周 · ${name}` : `第 ${weekFrom}–${weekTo} 周 · ${name}`;
  }
  return weekFrom === weekTo ? `Week ${weekFrom} · ${name}` : `Weeks ${weekFrom}–${weekTo} · ${name}`;
}

export function same(text: string): Localized { return { zh: text, en: text }; }
