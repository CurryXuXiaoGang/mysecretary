import { describe, it, expect } from 'vitest';
import { buildPlannedDays } from './planned-days';

const task = (over: Record<string, unknown> = {}) => ({ source: 3, status: 1, periodStart: '2026-12-05', ...over });

describe('buildPlannedDays（窗口里哪些日子已经有系统任务）', () => {
  it('夜间排期任务（source=3）让它所在的日子算已排好', () => {
    expect(buildPlannedDays([task() as never])).toEqual(new Set(['2026-12-05']));
  });

  it('历史拆解生成任务（source=2）也算', () => {
    expect(buildPlannedDays([task({ source: 2 }) as never])).toEqual(new Set(['2026-12-05']));
  });

  it('手动任务（source=1）不算：只有手动任务的日子仍会被补', () => {
    expect(buildPlannedDays([task({ source: 1 }) as never]).size).toBe(0);
  });

  it.each([
    [1, '未完成'],
    [2, '已完成'],
    [3, '已取消'],
  ])('状态为 %i（%s）的系统任务也算', (status) => {
    expect(buildPlannedDays([task({ status }) as never]).has('2026-12-05')).toBe(true);
  });

  it('照计划排的练习不算：只有练习的日子还能排别的', () => {
    expect(buildPlannedDays([task({ planPractice: 's1p1' }) as never]).size).toBe(0);
  });

  it('多个日期各自独立，同一天多条任务只记一次，手动任务所在的日子不进集合', () => {
    const result = buildPlannedDays([
      task({ periodStart: '2026-12-05' }),
      task({ periodStart: '2026-12-05', source: 2 }),
      task({ periodStart: '2026-12-07' }),
      task({ periodStart: '2026-12-06', source: 1 }),
    ] as never[]);
    expect([...result].sort()).toEqual(['2026-12-05', '2026-12-07']);
  });

  it('空输入返回空集合', () => {
    expect(buildPlannedDays([]).size).toBe(0);
  });
});
