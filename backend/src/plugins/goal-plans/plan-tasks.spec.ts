import { describe, it, expect } from 'vitest';
import {
  findPractice, practiceTaskFields, planDayPosition, planEndDate, totalPlanWeeks,
} from './plan-tasks';
import type { GoalPlan } from './plan-file';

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

// ─── findPractice ─────────────────────────────────────────────────────────────

describe('findPractice', () => {
  it('找到 s1-read → stageIndex=0, practice.title 正确', () => {
    const ref = findPractice(plan, 's1-read');
    expect(ref).not.toBeNull();
    expect(ref!.stageIndex).toBe(0);
    expect(ref!.practice.title).toBe('朗读3分钟并录音');
  });

  it('找到 s3-mock → stageIndex=2', () => {
    const ref = findPractice(plan, 's3-mock');
    expect(ref!.stageIndex).toBe(2);
  });

  it('找到 s4-share → stageIndex=3', () => {
    expect(findPractice(plan, 's4-share')!.stageIndex).toBe(3);
  });

  it('不存在的代号 → null', () => {
    expect(findPractice(plan, 'nonexistent')).toBeNull();
  });
});

// ─── practiceTaskFields ───────────────────────────────────────────────────────

describe('practiceTaskFields: s1-read', () => {
  const f = () => practiceTaskFields(plan, 's1-read')!;

  it('title = "朗读3分钟并录音"', () => {
    expect(f().title).toBe('朗读3分钟并录音');
  });

  it('estimatedDurationMin = 20', () => {
    expect(f().estimatedDurationMin).toBe(20);
  });

  it('planPractice = "s1-read"', () => {
    expect(f().planPractice).toBe('s1-read');
  });

  it('description 以 howTo 开头', () => {
    expect(f().description).toMatch(/^先做腹式呼吸/);
  });

  it('description 含两条参考链接（label url 格式）', () => {
    const d = f().description;
    expect(d).toContain('Julian Treasure演讲 https://www.ted.com/talks/julian_treasure_how_to_speak_so_that_people_want_to_listen');
    expect(d).toContain('Toastmasters演讲恐惧 https://www.toastmasters.org/resources/public-speaking-tips/how-to-overcome-your-fear-of-public-speaking');
  });

  it('description 最后一行逐字是"来源：《表达力 12 周》· 开口与声音"', () => {
    const lines = f().description.split('\n');
    expect(lines[lines.length - 1]).toBe('来源：《表达力 12 周》· 开口与声音');
  });
});

describe('practiceTaskFields: s2-prep（无链接）', () => {
  it('description 仅含 howTo 和来源行，中间无链接行', () => {
    const fields = practiceTaskFields(plan, 's2-prep')!;
    const lines = fields.description.split('\n');
    expect(lines).toHaveLength(2); // howTo + 来源行
    expect(lines[0]).toBe('用PREP写稿录音讲，第2遍不看稿。');
    expect(lines[1]).toBe('来源：《表达力 12 周》· 结构与逻辑');
  });
});

describe('practiceTaskFields: 不存在的代号', () => {
  it('返回 null', () => {
    expect(practiceTaskFields(plan, 'nonexistent')).toBeNull();
  });
});

// ─── totalPlanWeeks ───────────────────────────────────────────────────────────

describe('totalPlanWeeks', () => {
  it('startStage=1 → 12 周', () => {
    expect(totalPlanWeeks(plan, 1)).toBe(12);
  });

  it('startStage=2 → 9 周', () => {
    expect(totalPlanWeeks(plan, 2)).toBe(9);
  });

  it('startStage=4 → 3 周', () => {
    expect(totalPlanWeeks(plan, 4)).toBe(3);
  });
});

// ─── planEndDate ─────────────────────────────────────────────────────────────

describe('planEndDate', () => {
  it('startStage=1, startedOn=2026-12-01, 12周 → 2027-02-22', () => {
    expect(planEndDate(plan, 1, '2026-12-01')).toBe('2027-02-22');
  });

  it('startStage=2, startedOn=2026-12-01, 9周 → 2027-02-01', () => {
    expect(planEndDate(plan, 2, '2026-12-01')).toBe('2027-02-01');
  });
});

// ─── planDayPosition ─────────────────────────────────────────────────────────

describe('planDayPosition: startStage=1', () => {
  const start = '2026-12-01';

  it('date < startedOn → before', () => {
    expect(planDayPosition(plan, 1, start, '2026-11-30')).toEqual({ kind: 'before' });
  });

  it('date = startedOn → active, planWeek=1, stageIndex=0', () => {
    const pos = planDayPosition(plan, 1, start, start);
    expect(pos).toMatchObject({ kind: 'active', planWeek: 1, stageIndex: 0 });
  });

  it('第 7 天（week 2 开始）→ planWeek=2, stageIndex=0', () => {
    const pos = planDayPosition(plan, 1, start, '2026-12-08');
    expect(pos).toMatchObject({ kind: 'active', planWeek: 2, stageIndex: 0 });
  });

  it('第 21 天（week 4 第 1 天，第 2 阶段）→ planWeek=4, stageIndex=1', () => {
    // startedOn + 21 days = 2026-12-22（day index 21，planWeek=floor(21/7)+1=4，stage1 is weeks 1-3，stage2 is weeks 4-6）
    const pos = planDayPosition(plan, 1, start, '2026-12-22');
    expect(pos).toMatchObject({ kind: 'active', planWeek: 4, stageIndex: 1 });
  });

  it('排完后第一天（startedOn + 84 days）→ ended', () => {
    // 2026-12-01 + 84 days = 2027-02-23
    expect(planDayPosition(plan, 1, start, '2027-02-23')).toEqual({ kind: 'ended' });
  });

  it('最后一天（startedOn + 83 days）→ active, planWeek=12, stageIndex=3', () => {
    // 2026-12-01 + 83 days = 2027-02-22
    const pos = planDayPosition(plan, 1, start, '2027-02-22');
    expect(pos).toMatchObject({ kind: 'active', planWeek: 12, stageIndex: 3 });
  });

  it('weekStart 和 weekEnd 正确（week 1）', () => {
    const pos = planDayPosition(plan, 1, start, start) as Extract<ReturnType<typeof planDayPosition>, { kind: 'active' }>;
    expect(pos.weekStart).toBe('2026-12-01');
    expect(pos.weekEnd).toBe('2026-12-07');
  });

  it('weekStart 和 weekEnd 正确（week 2）', () => {
    const pos = planDayPosition(plan, 1, start, '2026-12-08') as any;
    expect(pos.weekStart).toBe('2026-12-08');
    expect(pos.weekEnd).toBe('2026-12-14');
  });
});

describe('planDayPosition: startStage=2（起步阶段 2 时第一周是第二阶段）', () => {
  const start = '2026-12-01';

  it('date = startedOn → active, planWeek=1, stageIndex=1', () => {
    const pos = planDayPosition(plan, 2, start, start);
    expect(pos).toMatchObject({ kind: 'active', planWeek: 1, stageIndex: 1 });
  });

  it('排完后（startedOn + 63 days，共 9 周）→ ended', () => {
    // 2026-12-01 + 63 days = 2027-02-02
    expect(planDayPosition(plan, 2, start, '2027-02-02')).toEqual({ kind: 'ended' });
  });

  it('最后一天（startedOn + 62 days）→ active, planWeek=9, stageIndex=3', () => {
    const pos = planDayPosition(plan, 2, start, '2027-02-01');
    expect(pos).toMatchObject({ kind: 'active', planWeek: 9, stageIndex: 3 });
  });
});
