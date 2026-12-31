import { describe, expect, it } from 'vitest';
import { busySlots } from './busy-slots';

const TODAY = '2026-12-23', TOMORROW = '2026-12-24';
const task = (startTime: string | null, endTime: string | null, over: { status?: number; periodStart?: string } = {}) =>
  ({ status: 1, periodStart: TODAY, startTime, endTime, ...over });

describe('busySlots（哪些任务占着时间）', () => {
  it.each([[1, '没做的'], [2, '做完的']])('status=%i（%s）算', (status) => {
    expect(busySlots([task('18:00:00', '19:00:00', { status })])).toEqual(new Map([[TODAY, [{ start: 1080, end: 1140 }]]]));
  });

  it('取消的、没有起止时间的、结束不晚于开始的、读不出来的不算', () => {
    expect(busySlots([
      task('18:00:00', '19:00:00', { status: 3 }), task(null, null), task('18:00:00', null), task(null, '19:00:00'),
      task('19:00:00', '18:00:00'), task('18:00:00', '18:00:00'), task('xx', 'yy'),
    ])).toEqual(new Map());
  });

  it('同一天几条各记一段，不同的日子分开', () => {
    expect(busySlots([task('08:00:00', '09:00:00'), task('10:00:00', '11:00:00'), task('08:00:00', '09:00:00', { periodStart: TOMORROW })])).toEqual(new Map([
      [TODAY, [{ start: 480, end: 540 }, { start: 600, end: 660 }]], [TOMORROW, [{ start: 480, end: 540 }]],
    ]));
  });
});
