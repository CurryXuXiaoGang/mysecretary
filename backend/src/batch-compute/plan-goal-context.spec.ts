import { describe, it, expect } from 'vitest';
import { planWindow, practiceCountInWeek } from './plan-goal-context';
import type { GoalPlan } from '../plugins/goal-plans/plan-file';

const PLAN: GoalPlan = {
  id: 'plan-test',
  language: 'zh',
  name: '测试方案',
  icon: { glyph: '测', color: '#123456' },
  intro: '测试用',
  description: '详细说明',
  fitFor: ['适合人群'],
  notFitFor: ['不适合人群'],
  questions: [],
  startRule: '从第一阶段',
  stages: [
    {
      name: '第一阶段',
      weeks: 2,
      outcome: '成果1',
      practices: [{ code: 's1-read', title: '朗读练习', minutes: 20, timesPerWeek: 3, howTo: '怎么做1' }],
      links: [],
    },
    {
      name: '第二阶段',
      weeks: 2,
      outcome: '成果2',
      practices: [{ code: 's2-speak', title: '演讲练习', minutes: 30, timesPerWeek: 2, howTo: '怎么做2' }],
      links: [],
    },
  ],
};

describe('planWindow', () => {
  it('从第二阶段起步', () => {
    const { days, ended } = planWindow(PLAN, 2, '2026-12-01', '2026-12-01', '2026-12-31');
    expect(ended).toBe(false);
    expect(days[0]).toEqual({
      date: '2026-12-01',
      planWeek: 1,
      stageIndex: 1,
      weekStart: '2026-12-01',
      weekEnd: '2026-12-07',
    });
    expect(days.every((d) => d.stageIndex !== 0)).toBe(true);
    expect(days).toHaveLength(14);
    expect(days[days.length - 1].date).toBe('2026-12-14');
  });

  it('方案排完后不再补', () => {
    const { days, ended } = planWindow(PLAN, 1, '2026-10-01', '2026-12-01', '2026-12-31');
    expect(ended).toBe(true);
    expect(days).toHaveLength(0);
  });

  it('窗口起点落在方案周中间', () => {
    const { days } = planWindow(PLAN, 1, '2026-11-28', '2026-12-01', '2026-12-31');
    expect(days[0].date).toBe('2026-12-01');
    expect(days[0].weekStart).toBe('2026-11-28');
    expect(days[0].planWeek).toBe(1);
  });

  it('方案还没开始', () => {
    const { days, ended } = planWindow(PLAN, 1, '2026-12-05', '2026-12-01', '2026-12-31');
    expect(ended).toBe(false);
    expect(days[0].date).toBe('2026-12-05');
  });
});

describe('practiceCountInWeek', () => {
  it('counts only the matching code with dates inside [weekStart, weekEnd] inclusive', () => {
    const ctx = {
      existingPractices: [
        { date: '2026-12-01', practice: 's1-read' },   // on boundary start → counted
        { date: '2026-12-07', practice: 's1-read' },   // on boundary end → counted
        { date: '2026-11-30', practice: 's1-read' },   // outside → not counted
        { date: '2026-12-04', practice: 's2-speak' },  // wrong code → not counted
      ],
    };
    expect(practiceCountInWeek(ctx, 's1-read', '2026-12-01', '2026-12-07')).toBe(2);
  });
});
