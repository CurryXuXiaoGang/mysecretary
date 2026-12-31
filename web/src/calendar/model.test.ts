import { describe, it, expect } from 'vitest';
import { dateKey, monthCells, normalize, statusKind } from './model';

describe('日历', () => {
  it('日期按本地时间', () => expect(dateKey(new Date(2026, 0, 5, 0, 30))).toBe('2026-01-05'));
  it('月历从周日开始，前面补空', () => {
    const cells = monthCells(2026, 11); // 2026-12-01 是周二
    expect(cells.slice(0, 3)).toEqual([null, null, 1]);
    expect(cells.filter(Boolean)).toHaveLength(31);
  });
  it('上级任务的下划线字段也认', () => {
    expect(normalize({ id: '1', period_start: '2026-12-01', start_time: '09:00' })).toMatchObject({ periodStart: '2026-12-01', startTime: '09:00' });
  });
  it('状态', () => {
    const task = { status: 1, periodStart: '2026-12-24', periodEnd: '2026-12-24', startTime: '10:00:00', endTime: '11:00:00' };
    expect(statusKind(task, new Date(2026, 11, 24, 9))).toBe('notStarted');
    expect(statusKind(task, new Date(2026, 11, 24, 10, 30))).toBe('inProgress');
    expect(statusKind(task, new Date(2026, 11, 24, 12))).toBe('unconfirmed');
    expect(statusKind({ ...task, status: 2 }, new Date())).toBe('done');
    expect(statusKind({ ...task, status: 4 }, new Date())).toBe('missed'); // 没做到：到没到期都这么写
  });
});
