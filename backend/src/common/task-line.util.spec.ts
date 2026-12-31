import { describe, expect, it } from 'vitest';
import { cardTitle, dayWhen } from './task-line.util';

describe('cardTitle', () => {
  it('名字里的 · 换成 ・，几行并成一行，去掉两头的空白', () => {
    expect(cardTitle(' 跑步·健身\n  拉伸 ')).toBe('跑步・健身 拉伸');
  });
});

describe('dayWhen', () => {
  const both = (date: string, time: string) => [dayWhen(date, time, '2026-12-30', 'zh'), dayWhen(date, time, '2026-12-30', 'en')];

  it('今天的只写钟点；没有钟点的写"今天"', () => {
    expect(both('2026-12-30', '19:30-19:50')).toEqual(['19:30-19:50', '19:30-19:50']);
    expect(both('2026-12-30', '')).toEqual(['今天', 'Today']);
  });

  it('别的日子前面写日期，跨年的带年份；没有钟点的只写日期', () => {
    expect(both('2026-12-31', '19:30-19:50')).toEqual(['12月31日 19:30-19:50', 'Dec 31 19:30-19:50']);
    expect(both('2027-01-01', '19:30-19:50')).toEqual(['2027年1月1日 19:30-19:50', 'Jan 1, 2027 19:30-19:50']);
    expect(both('2027-01-01', '')).toEqual(['2027年1月1日', 'Jan 1, 2027']);
  });
});
