import { describe, expect, it } from 'vitest';
import { toPracticePlan } from '../recipes/recipe-plan';
import { PUSHUPS } from '../testing/pushups';
import { planStageCards } from './plan-pages';

// 插件页、给秘书的内容和不带"练到"的小卡，在两种插件各自的测试里查
describe('planStageCards：新建插件最后一步的那几张小卡', () => {
  const pushups = toPracticePlan('u-pushups1', PUSHUPS);

  it('每项练习一行，最后一行是"练到：…"', () => {
    const [first, ...rest] = pushups.stages;
    const plank = { code: 's1p2', title: '平板支撑', minutes: 5, timesPerWeek: 1, howTo: '收紧肚子' };
    const plan = { ...pushups, stages: [{ ...first, weeks: 1, practices: [...first.practices, plank] }, ...rest] };
    expect(planStageCards(plan, true)).toEqual([
      { title: '第 1 周 · 打基础', body: '跪姿俯卧撑，每周 3 次，每次 20 分钟\n平板支撑，每周 1 次，每次 5 分钟\n练到：一次能做 15 个跪姿的' },
      { title: '第 2–5 周 · 上强度', body: '标准俯卧撑，每周 3 次，每次 20 分钟\n练到：一次能做 12 个' },
      { title: '第 6–9 周 · 冲目标', body: '递增组，每周 3 次，每次 20 分钟\n练到：一次能做 25 个' },
    ]);
  });

  it('英文', () => {
    const [stage] = pushups.stages;
    expect(planStageCards({ ...pushups, language: 'en', stages: [{ ...stage, name: 'Basics', outcome: '15 in a row', practices: [{ ...stage.practices[0], title: 'Knee push-ups' }] }] }, true))
      .toEqual([{ title: 'Weeks 1–4 · Basics', body: 'Knee push-ups, 3× a week, 20 min\nGoal: 15 in a row' }]);
  });
});
