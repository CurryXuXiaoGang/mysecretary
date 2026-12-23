import { describe, it, expect } from 'vitest';
import { OVERDUE_LOOKBACK_DAYS, addDays, selectOverdue } from './overdue-reschedule';

interface Row {
  id: string;
  source: number;
  status: number;
  periodStart: string;
  startTime: string | null;
  endTime: string | null;
  planPractice: string | null;
}

const TODAY = '2026-12-23';
const row = (over: Partial<Row> = {}): Row => ({
  id: '1',
  source: 1,
  status: 1,
  periodStart: '2026-12-22',
  startTime: '18:00:00',
  endTime: '19:00:00',
  planPractice: null,
  ...over,
});
const ids = (rows: Array<{ id: string }>) => rows.map((r) => r.id);

describe('addDays', () => {
  it.each([
    ['2026-12-23', -7, '2026-12-16'],
    ['2026-12-30', 3, '2027-01-02'],
    ['2026-03-01', -1, '2026-02-28'],
    ['2028-02-28', 1, '2028-02-29'],
  ])('%s 加 %i 天是 %s', (date, days, expected) => {
    expect(addDays(date, days)).toBe(expected);
  });
});

describe('selectOverdue（哪些任务算逾期未完成）', () => {
  it.each([1, 2, 3])('source=%i 的未完成任务都会被选中，不分来源', (source) => {
    expect(ids(selectOverdue([row({ source })], TODAY))).toEqual(['1']);
  });

  it.each([
    [2, '已完成'],
    [3, '已取消'],
  ])('状态为 %i（%s）的任务不选', (status) => {
    expect(selectOverdue([row({ status })], TODAY)).toEqual([]);
  });

  it.each([
    ['今天', '2026-12-23'],
    ['明天', '2026-12-24'],
    ['更晚', '2026-12-30'],
  ])('%s（%s）的任务不选', (_name, periodStart) => {
    expect(selectOverdue([row({ periodStart })], TODAY)).toEqual([]);
  });

  it('回看范围含第 7 天，第 8 天不选', () => {
    const edge = addDays(TODAY, -OVERDUE_LOOKBACK_DAYS);
    const tooEarly = addDays(TODAY, -OVERDUE_LOOKBACK_DAYS - 1);
    const picked = selectOverdue([row({ id: 'edge', periodStart: edge }), row({ id: 'early', periodStart: tooEarly })], TODAY);
    expect(ids(picked)).toEqual(['edge']);
  });

  it('带练习代号的方案任务不选', () => {
    expect(selectOverdue([row({ planPractice: 's1-read' })], TODAY)).toEqual([]);
  });

  it('按初定日期从早到晚排，同一天按开始时间从早到晚，没有开始时间的排最后', () => {
    const picked = selectOverdue(
      [
        row({ id: 'a', periodStart: '2026-12-22', startTime: '09:00:00' }),
        row({ id: 'b', periodStart: '2026-12-21', startTime: '18:00:00' }),
        row({ id: 'c', periodStart: '2026-12-22', startTime: null, endTime: null }),
        row({ id: 'd', periodStart: '2026-12-22', startTime: '08:00:00' }),
      ],
      TODAY,
    );
    expect(ids(picked)).toEqual(['b', 'd', 'a', 'c']);
  });

  it('空输入返回空数组', () => {
    expect(selectOverdue([], TODAY)).toEqual([]);
  });
});
