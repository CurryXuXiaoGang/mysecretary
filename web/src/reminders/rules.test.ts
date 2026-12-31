import { describe, expect, it, vi } from 'vitest';
import { PluginSummary } from '../plugins/types';
import { Task } from '../types';
import { rings } from './rules';

// 2026-12-16 是周三。时间都按电脑所在地
const at = (day: number, time: string) => new Date(`2026-12-${day}T${time}`).getTime();
const task = (extra: Partial<Task> = {}): Task => ({
  id: '1', level: 4, title: '开会', description: null, periodStart: '2026-12-16', periodEnd: '2026-12-16',
  startTime: '15:00:00', endTime: '16:00:00', estimatedDurationMin: null, status: 1, ...extra,
});
const plugin = (times: string[], days: number[], extra: Partial<PluginSummary> = {}): PluginSummary => ({
  id: 'u-1', name: '体重记录', icon: { glyph: '重', color: '#4F6AF0' }, intro: '', needsAccount: false, hasDailyCard: false,
  installed: true, serviceName: null, connection: null, kind: 'recipe', mine: true, needsFix: false, hasPlan: false,
  reminder: { times, days, text: '今天体重多少？', schedule: '' }, ...extra,
});
const DAILY = [1, 2, 3, 4, 5, 6, 7];
const day = (tasks: Task[], plugins: PluginSummary[] = [], from = 16) => rings(tasks, plugins, at(from, '00:00:00'), at(from, '23:59:59'));

describe('任务，规则和手机一样', () => {
  it('日级、有开始和结束时间、没打勾没取消的，开始那一刻响；只有标题', () => {
    expect(day([task()])).toEqual([{ at: at(16, '15:00:00'), title: '开会', path: '/task/1' }]);
  });
  it.each<[string, Partial<Task>]>([
    ['没有开始时间', { startTime: null }], ['没有结束时间', { endTime: null }], ['打了勾', { status: 2 }], ['取消了', { status: 3 }], ['不是日级的', { level: 3 }],
  ])('%s：不响', (_, extra) => {
    expect(day([task(extra), task({ id: '2', startTime: '17:00:00' })]).map((r) => r.path)).toEqual(['/task/2']);
  });
});

it('开始以前加的、改的响；开始以后才加、才改的不响', () => {
  const said = (time: string) => day([task({ updatedAt: new Date(at(16, time)).toISOString() })]).length;
  expect(['14:59:59', '15:00:00', '15:00:01'].map(said)).toEqual([1, 1, 0]);
});

describe('插件', () => {
  it('Scenario 只在选的那几天：工作日 17:30，周五响，周六、周日不响，周一又响', () => {
    const list = [plugin(['17:30'], [1, 2, 3, 4, 5])];
    expect([18, 19, 20, 21].map((d) => day([], list, d).length)).toEqual([1, 0, 0, 1]);
  });
  it('标题是插件名，正文是要说的那句话；一天几次的都算，周日是第 7 天', () => {
    expect(day([], [plugin(['21:00', '09:00'], [7])], 20)).toEqual([
      { at: at(20, '09:00:00'), title: '体重记录', body: '今天体重多少？', path: '/ask/u-1' },
      { at: at(20, '21:00:00'), title: '体重记录', body: '今天体重多少？', path: '/ask/u-1' },
    ]);
  });
  it('没装的、没设提醒的不响', () => {
    expect(day([], [plugin(['21:00'], DAILY, { installed: false }), plugin([], [], { reminder: null })])).toEqual([]);
  });
});

it('几样混在一起按先后排；from 那一刻的不算，to 那一刻的算；跨零点、跨月也接得上', () => {
  const list = [plugin(['00:00'], DAILY)], tasks = [task({ id: '2', startTime: '23:59:00' }), task()];
  expect(rings(tasks, list, at(16, '15:00:00'), at(17, '00:00:00')).map((r) => r.path)).toEqual(['/task/2', '/ask/u-1']);
  expect(rings(tasks, list, at(16, '14:59:59'), at(16, '15:00:00')).map((r) => r.path)).toEqual(['/task/1']);
  expect(rings([], list, at(31, '23:55:00'), at(31, '23:55:00') + 900_000).map((r) => new Date(r.at).toDateString())).toEqual(['Fri Jan 01 2027']);
});
it('夏令时从零点跳的地方（比如古巴）：换时间那几天，零点的也一天响一次', () => {
  vi.stubEnv('TZ', 'America/Havana');
  const noon = (d: number) => new Date(2026, 2, d, 12).getTime(), got: number[] = [];
  for (let from = noon(7); from < noon(10); from += 20_000) got.push(...rings([], [plugin(['00:00'], DAILY)], from, from + 20_000).map((r) => new Date(r.at).getDate()));
  vi.unstubAllEnvs();
  expect(got).toEqual([8, 9, 10]);
});
