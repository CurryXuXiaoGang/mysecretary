import { describe, it, expect } from 'vitest';
import { buildScheduleSystemPrompt, buildPlanGoalsNote } from './schedule-prompt';
import type { PlanGoalNote } from './schedule-prompt';

const base = { sleepStartTime: '23:00', sleepEndTime: '07:00', workStartTime: '09:00', workEndTime: '18:00' };

// 改动前的完整提示词，中文用户必须逐字一致
const ZH = `你是一个日程排期引擎。根据用户的高层级目标，为未来一个月生成具体的日级别任务安排。

排期规则：
1. 不得覆盖或修改用户手动添加的日级别任务（source=1）
2. 默认不在睡眠时段（23:00-07:00）安排任务
3. 默认不在工作时段（09:00-18:00）安排自动任务
4. 合理分配时间，不要在同一天安排过多任务
5. 输出 JSON 数组，每个元素包含: title, period_start(YYYY-MM-DD), start_time(HH:MM), end_time(HH:MM), estimated_duration_min, parent_id(可选), level(固定为4)`;

describe('buildScheduleSystemPrompt', () => {
  it('中文用户的提示词与改动前逐字一致', () => {
    expect(buildScheduleSystemPrompt({ ...base, language: 'zh' })).toBe(ZH);
  });

  it('英文用户多一条规则：title 用英文书写，其余不变', () => {
    const en = buildScheduleSystemPrompt({ ...base, language: 'en' });
    expect(en.startsWith(ZH)).toBe(true);
    expect(en).toContain('6. title 字段必须用英文书写（Write every title in English）');
  });

  it('语言记录异常时按中文处理', () => {
    expect(buildScheduleSystemPrompt({ ...base, language: 'fr' as never })).toBe(ZH);
  });

  it('带昵称和自定义秘书名字的用户：排期提示词里不出现这两个名字，且和没有名字时逐字相同', () => {
    const user = { ...base, language: 'zh', nickname: '小明', assistantName: '阿福' } as never;
    const prompt = buildScheduleSystemPrompt(user);
    expect(prompt).not.toContain('小明');
    expect(prompt).not.toContain('阿福');
    expect(prompt).toBe(ZH);
  });
});

const NOTE: PlanGoalNote = {
  goalId: 'g1',
  goalTitle: '表达力目标',
  planName: '表达力 12 周',
  weeks: [
    {
      planWeek: 1,
      stageIndex: 0,
      weekStart: '2026-12-01',
      weekEnd: '2026-12-07',
      practices: [
        { code: 's1-read', title: '朗读3分钟并录音', minutes: 20, timesPerWeek: 3, existing: 0 },
      ],
    },
    {
      planWeek: 2,
      stageIndex: 0,
      weekStart: '2026-12-08',
      weekEnd: '2026-12-14',
      practices: [
        { code: 's1-read', title: '朗读3分钟并录音', minutes: 20, timesPerWeek: 3, existing: 2 },
      ],
    },
  ],
};

describe('buildPlanGoalsNote', () => {
  it('空数组返回空字符串（发给模型的用户消息逐字不变）', () => {
    expect(buildPlanGoalsNote([], 'zh')).toBe('');
    expect(buildPlanGoalsNote([], 'en')).toBe('');
  });

  it('有方案目标时含练习代号和每周次数', () => {
    const result = buildPlanGoalsNote([NOTE], 'zh');
    expect(result).toContain('s1-read');
    expect(result).toContain('3');  // timesPerWeek
    expect(result).toContain('2026-12-01');  // weekStart
    expect(result).toContain('g1');  // goalId (R3)
  });

  it('本周已建数量也在内容里', () => {
    const result = buildPlanGoalsNote([NOTE], 'zh');
    // 第 2 周 existing = 2
    expect(result).toContain('2');
  });

  it('英文用户收到英文格式，不含中文专属字样', () => {
    const result = buildPlanGoalsNote([NOTE], 'en');
    expect(result).toContain('s1-read');
    expect(result).not.toContain('每周');
    expect(result).not.toContain('方案目标排期指导');
  });

  it('要求每条返回任务带 practice 字段（中文提示）', () => {
    const result = buildPlanGoalsNote([NOTE], 'zh');
    expect(result).toContain('practice');
  });
});
