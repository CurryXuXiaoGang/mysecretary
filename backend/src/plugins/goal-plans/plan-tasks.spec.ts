import { describe, it, expect } from 'vitest';
import { practiceRow } from './plan-tasks';
import type { GoalPlan } from './plan-file';
import type { PracticePlan } from './practice-plan';
import { PUSHUPS } from '../testing/pushups';
import { toPracticePlan } from '../recipes/recipe-plan';

// ─── 方案 fixture（与 goal-plan.provider.spec.ts 中一致，直接复制核心字段）────

const plan: GoalPlan = {
  id: 'plan-expression-12w',
  language: 'zh',
  name: '表达力 12 周',
  icon: { glyph: '讲', color: '#7C3AED' },
  intro: '12 周每天十几二十分钟，说得清楚、有条理',
  description: '详细说明',
  fitFor: [],
  notFitFor: [],
  questions: [],
  startRule: '从第一阶段开始',
  stages: [
    {
      name: '开口与声音', weeks: 3, outcome: '朗读不卡顿',
      practices: [{ code: 's1-read', title: '朗读3分钟并录音', minutes: 20, timesPerWeek: 3,
        howTo: '先做腹式呼吸，朗读3分钟并录音，复述大意，回放数口头禅。' }],
      links: [
        { label: 'Julian Treasure演讲', url: 'https://www.ted.com/talks/julian_treasure_how_to_speak_so_that_people_want_to_listen' },
        { label: 'Toastmasters演讲恐惧', url: 'https://www.toastmasters.org/resources/public-speaking-tips/how-to-overcome-your-fear-of-public-speaking' },
      ],
    },
    {
      name: '结构与逻辑', weeks: 3, outcome: 'PREP 1分钟内讲完',
      practices: [{ code: 's2-prep', title: 'PREP一分钟即兴演讲', minutes: 25, timesPerWeek: 3,
        howTo: '用PREP写稿录音讲，第2遍不看稿。' }],
      links: [],
    },
    {
      name: '场景实战', weeks: 3, outcome: '不看稿录5分钟汇报',
      practices: [
        { code: 's3-mock', title: '模拟工作汇报并录像', minutes: 25, timesPerWeek: 2, howTo: '选一件事写PREP稿录像。' },
        { code: 's3-real', title: '真实发言后写回顾', minutes: 25, timesPerWeek: 1, howTo: '向真实的人讲，写150字回顾。' },
      ],
      links: [],
    },
    {
      name: '感染力与迁移', weeks: 3, outcome: '录3分钟个人故事',
      practices: [
        { code: 's4-dub', title: '配音跟练TED片段', minutes: 30, timesPerWeek: 1, howTo: 'TED跟读录音。' },
        { code: 's4-story', title: '讲一个2分钟个人故事', minutes: 25, timesPerWeek: 1, howTo: '选经历，录音讲2遍。' },
        { code: 's4-share', title: '进行一次真实分享', minutes: 20, timesPerWeek: 1, howTo: '真实分享后记下反应。' },
      ],
      links: [{ label: 'TED合集', url: 'https://www.ted.com/playlists/226/before_public_speaking' }],
    },
  ],
};

/** 第几段、第几项（从 0 数）排在 2027-01-04 07:05 */
const row = (of: PracticePlan, stageIndex: number, n = 0) => {
  const practice = of.stages[stageIndex].practices[n];
  return practiceRow(of, { date: '2027-01-04', start: 425, end: 425 + practice.minutes, stageIndex, practice });
};

describe('排好的一次练习变成任务表的一行', () => {
  it('日子和钟点照排好的，名字、几分钟、代号照计划填；备注依次是怎么练、两条参考链接、来源', () => {
    expect(row(plan, 0)).toEqual({
      date: '2027-01-04', startTime: '07:05', endTime: '07:25', title: '朗读3分钟并录音', minutes: 20, practice: 's1-read',
      description: [
        '先做腹式呼吸，朗读3分钟并录音，复述大意，回放数口头禅。',
        'Julian Treasure演讲 https://www.ted.com/talks/julian_treasure_how_to_speak_so_that_people_want_to_listen',
        'Toastmasters演讲恐惧 https://www.toastmasters.org/resources/public-speaking-tips/how-to-overcome-your-fear-of-public-speaking',
        '来源：《表达力 12 周》· 开口与声音',
      ].join('\n'),
    });
  });

  it('没有参考链接的只有两行；一段里有几项的，填的是排到的那一项', () => {
    expect(row(plan, 1).description).toBe('用PREP写稿录音讲，第2遍不看稿。\n来源：《表达力 12 周》· 结构与逻辑');
    expect(row(plan, 2, 1)).toMatchObject({ title: '真实发言后写回顾', practice: 's3-real', description: '向真实的人讲，写150字回顾。\n来源：《表达力 12 周》· 场景实战' });
  });

  describe('自建插件里的计划', () => {
    const pushups = toPracticePlan('u-pushups1', PUSHUPS);

    it('Scenario 自建的计划：备注是怎么练和来源两行', () => {
      expect(row(pushups, 0)).toMatchObject({ title: '跪姿俯卧撑', minutes: 20, practice: 's1p1', description: '膝盖着地，胸口贴近地面再撑起来\n来源：《俯卧撑》· 打基础' });
    });

    it('没写怎么练：备注只有来源一行，不留空行；英文插件的来源是英文', () => {
      expect(row(pushups, 1).description).toBe('来源：《俯卧撑》· 上强度');
      expect(row({ ...pushups, language: 'en', name: 'Push-ups' }, 1).description).toBe('Source: Push-ups · 上强度');
    });
  });
});
