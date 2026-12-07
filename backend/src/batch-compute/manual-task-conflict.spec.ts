import { describe, it, expect } from 'vitest';
import { buildManualSlots, overlapsManual, toMinutes } from './manual-task-conflict';

const manual = (over: Record<string, unknown> = {}) => ({ source: 1, status: 1, periodStart: '2026-12-05', startTime: '10:00:00', endTime: '11:00:00', ...over });

describe('toMinutes', () => {
  it.each([
    ['10:00', 600],
    ['10:00:00', 600],
    ['09:05', 545],
    ['0:30', 30],
    ['24:00', 1440],
  ])('把 %s 解析成 %i 分钟', (text, minutes) => {
    expect(toMinutes(text)).toBe(minutes);
  });

  it.each([[null], [undefined], [''], ['abc'], ['25:00'], ['10:61'], ['10']])('解析不了的 %s 返回 null', (text) => {
    expect(toMinutes(text as never)).toBeNull();
  });
});

describe('overlapsManual（生成任务是否与手动任务在时间上重叠）', () => {
  const slots = buildManualSlots([manual() as never]);

  it.each([
    ['完全包含', '10:00', '11:00', true],
    ['落在里面', '10:15', '10:45', true],
    ['前半段重叠', '09:30', '10:30', true],
    ['后半段重叠', '10:30', '11:30', true],
    ['把手动任务整个盖住', '09:00', '12:00', true],
    ['首尾相接（生成任务在后）', '11:00', '12:00', false],
    ['首尾相接（生成任务在前）', '09:00', '10:00', false],
    ['完全错开', '14:00', '15:00', false],
  ])('%s：%s–%s → %s', (_name, start, end, expected) => {
    expect(overlapsManual(slots, '2026-12-05', start, end)).toBe(expected);
  });

  it('别的日期不冲突', () => {
    expect(overlapsManual(slots, '2026-12-06', '10:00', '11:00')).toBe(false);
  });

  it('生成任务没有时间或时间解析不了时，无法判断冲突，按不冲突处理', () => {
    expect(overlapsManual(slots, '2026-12-05', null, null)).toBe(false);
    expect(overlapsManual(slots, '2026-12-05', '10:00', null)).toBe(false);
    expect(overlapsManual(slots, '2026-12-05', 'xx', 'yy')).toBe(false);
  });

  it('生成任务结束时间不晚于开始时间（坏数据）时按不冲突处理', () => {
    expect(overlapsManual(slots, '2026-12-05', '10:30', '10:30')).toBe(false);
    expect(overlapsManual(slots, '2026-12-05', '11:00', '10:00')).toBe(false);
  });
});

describe('buildManualSlots（哪些手动任务算占用时间）', () => {
  it('不是手动任务（source 不是 1）不算', () => {
    expect(overlapsManual(buildManualSlots([manual({ source: 3 }) as never]), '2026-12-05', '10:00', '11:00')).toBe(false);
  });

  it('已取消（status=3）的手动任务不算', () => {
    expect(overlapsManual(buildManualSlots([manual({ status: 3 }) as never]), '2026-12-05', '10:00', '11:00')).toBe(false);
  });

  it('已完成（status=2）的手动任务仍然算占用', () => {
    expect(overlapsManual(buildManualSlots([manual({ status: 2 }) as never]), '2026-12-05', '10:00', '11:00')).toBe(true);
  });

  it('没有起止时间或起止时间有问题的手动任务不算', () => {
    for (const bad of [{ startTime: null }, { endTime: null }, { startTime: '11:00:00', endTime: '10:00:00' }, { startTime: 'x' }]) {
      expect(overlapsManual(buildManualSlots([manual(bad) as never]), '2026-12-05', '10:00', '11:00'), JSON.stringify(bad)).toBe(false);
    }
  });

  it('同一天有多个手动任务时，与任何一个重叠都算', () => {
    const slots = buildManualSlots([manual() as never, manual({ startTime: '15:00:00', endTime: '16:00:00' }) as never]);
    expect(overlapsManual(slots, '2026-12-05', '15:30', '16:30')).toBe(true);
    expect(overlapsManual(slots, '2026-12-05', '12:00', '13:00')).toBe(false);
  });
});
