import { ChartBlock } from '../types';

const points = (from: string, values: (number | null)[]) => values.flatMap((value, i) =>
  (value === null ? [] : [{ day: new Date(Date.parse(from) + i * 864e5).toISOString().slice(0, 10), value }]));
// 今天是 2026-12-25 星期五；数和文字照后端 recipe-chart.ts 真的会给的
export const weight: ChartBlock = {
  type: 'chart', kind: 'line', value: '62.4', suffix: '公斤', unit: '公斤', note: '12-24，比 11-26 少了 1.6 公斤',
  from: '2026-11-26', to: '2026-12-25', ticks: [62, 63, 64],
  points: [{ day: '2026-11-26', value: 64 }, { day: '2026-12-08', value: 63.5 }, { day: '2026-12-24', value: 62.4 }],
};
export const water: ChartBlock = {
  type: 'chart', kind: 'bar', value: '5.9', suffix: '杯一天', unit: '杯', note: '最近 14 天一共 71 杯，记了 12 天',
  from: '2026-12-12', to: '2026-12-25', ticks: [0, 5, 10], points: points('2026-12-12', [6, 5, 7, null, 8, 6, 4, 6, null, 7, 5, 6, 8, 3]),
};
export const checkin: ChartBlock = {
  type: 'chart', kind: 'month', value: '1', suffix: '天连续', note: '最近 5 周做了 3 天', from: '2026-11-23', to: '2026-12-25',
  points: [{ day: '2026-12-21', value: 1 }, { day: '2026-12-22', value: 1 }, { day: '2026-12-23', value: 0 }, { day: '2026-12-24', value: 1 }],
};
