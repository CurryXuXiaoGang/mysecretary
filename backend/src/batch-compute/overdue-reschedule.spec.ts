import { describe, it, expect } from 'vitest';
import {
  OVERDUE_CANDIDATE_DAYS,
  OVERDUE_LOOKBACK_DAYS,
  addDays,
  buildOccupancy,
  hasOverduePrefix,
  planMoves,
  selectOverdue,
  withOverduePrefix,
} from './overdue-reschedule';
import { t } from '../i18n/messages';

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

const D22 = '2026-12-22';
const D24 = '2026-12-24';
const busy = (date: string, start: string | null, end: string | null, over: Partial<Row> = {}): Row =>
  row({ id: `busy-${date}`, periodStart: date, startTime: start, endTime: end, ...over });
const move = (over: Partial<ReturnType<typeof planMoves>[number]> = {}) => ({
  taskId: '1',
  fromDate: D22,
  toDate: TODAY,
  startTime: '18:00:00',
  endTime: '19:00:00',
  ...over,
});
const planWith = (overdue: Row[], others: Row[] = []) => planMoves(overdue, TODAY, buildOccupancy(others));

describe('buildOccupancy（哪些任务算占用时间）', () => {
  it.each([1, 2, 3])('不分来源：source=%i 的任务都算', (source) => {
    expect(buildOccupancy([busy(TODAY, '18:00:00', '19:00:00', { source })]).get(TODAY)).toEqual([{ start: 1080, end: 1140 }]);
  });

  it('已完成的任务仍然算占用', () => {
    expect(buildOccupancy([busy(TODAY, '18:00:00', '19:00:00', { status: 2 })]).get(TODAY)).toHaveLength(1);
  });

  it('已取消、没有起止时间、时间有问题的不算占用', () => {
    const occupancy = buildOccupancy([
      busy(TODAY, '18:00:00', '19:00:00', { status: 3 }),
      busy(TODAY, null, null),
      busy(TODAY, '18:00:00', null),
      busy(TODAY, '19:00:00', '18:00:00'),
      busy(TODAY, 'xx', 'yy'),
    ]);
    expect(occupancy.get(TODAY) ?? []).toEqual([]);
  });

  it('同一天多条任务各记一段，不同日期各自独立', () => {
    const occupancy = buildOccupancy([busy(TODAY, '08:00:00', '09:00:00'), busy(TODAY, '10:00:00', '11:00:00'), busy(D24, '08:00:00', '09:00:00')]);
    expect(occupancy.get(TODAY)).toHaveLength(2);
    expect(occupancy.get(D24)).toHaveLength(1);
  });
});

describe('planMoves（逾期任务挪到哪天哪个钟点）', () => {
  it('昨天的任务挪到今天，保留原来的钟点', () => {
    expect(planWith([row()])).toEqual([move()]);
  });

  it('今天同一钟点有重叠的任务时顺延到第一个没有冲突的日子', () => {
    expect(planWith([row()], [busy(TODAY, '18:30:00', '19:30:00')])).toEqual([move({ toDate: D24 })]);
  });

  it('首尾相接不算冲突', () => {
    expect(planWith([row()], [busy(TODAY, '19:00:00', '20:00:00')])).toEqual([move()]);
    expect(planWith([row()], [busy(TODAY, '17:00:00', '18:00:00')])).toEqual([move()]);
  });

  it('已完成的任务和系统生成的任务也占用时间', () => {
    expect(planWith([row()], [busy(TODAY, '18:00:00', '19:00:00', { status: 2 })])[0].toDate).toBe(D24);
    expect(planWith([row()], [busy(TODAY, '18:00:00', '19:00:00', { source: 3 })])[0].toDate).toBe(D24);
  });

  it('已取消的和没有起止时间的任务不占用时间', () => {
    expect(planWith([row()], [busy(TODAY, '18:00:00', '19:00:00', { status: 3 }), busy(TODAY, null, null)])).toEqual([move()]);
  });

  it('别的日期上的占用不影响今天', () => {
    expect(planWith([row()], [busy(D24, '18:00:00', '19:00:00')])).toEqual([move()]);
  });

  it('7 天每天同一钟点都有任务时落在今天，起止时间置空；第 8 天的空位不用', () => {
    const wall = Array.from({ length: OVERDUE_CANDIDATE_DAYS }, (_, i) => busy(addDays(TODAY, i), '21:00:00', '22:00:00'));
    expect(planWith([row({ startTime: '21:00:00', endTime: '22:00:00' })], wall)).toEqual([move({ startTime: null, endTime: null })]);
  });

  it('第 7 天（今天 +6）还有空位就用它', () => {
    const wall = Array.from({ length: OVERDUE_CANDIDATE_DAYS - 1 }, (_, i) => busy(addDays(TODAY, i), '18:00:00', '19:00:00'));
    expect(planWith([row()], wall)[0].toDate).toBe(addDays(TODAY, OVERDUE_CANDIDATE_DAYS - 1));
  });

  it('本来没有起止时间的任务落在今天，起止时间仍为空', () => {
    expect(planWith([row({ startTime: null, endTime: null })])).toEqual([move({ startTime: null, endTime: null })]);
  });

  it.each([
    ['只有开始时间', '18:00:00', null],
    ['结束不晚于开始', '19:00:00', '18:00:00'],
    ['解析不了', 'xx', 'yy'],
  ])('起止时间有问题（%s）按没有起止时间处理', (_name, startTime, endTime) => {
    expect(planWith([row({ startTime, endTime })])).toEqual([move({ startTime: null, endTime: null })]);
  });

  it('同一晚多条：先挪的占住位置，后挪的避开', () => {
    const first = row({ id: '1', periodStart: '2026-12-21' });
    const second = row({ id: '2', periodStart: D22 });
    expect(planWith([first, second])).toEqual([
      move({ taskId: '1', fromDate: '2026-12-21', toDate: TODAY }),
      move({ taskId: '2', fromDate: D22, toDate: D24 }),
    ]);
  });

  it('没有起止时间的任务不占位，不影响后面的任务', () => {
    const noTime = row({ id: '1', startTime: null, endTime: null });
    const timed = row({ id: '2' });
    expect(planWith([noTime, timed])).toEqual([move({ taskId: '1', startTime: null, endTime: null }), move({ taskId: '2' })]);
  });

  it('不修改传入的占用表', () => {
    const occupancy = buildOccupancy([]);
    planMoves([row()], TODAY, occupancy);
    expect(occupancy.size).toBe(0);
  });
});

describe('前缀文案 batch.overdueTitlePrefix', () => {
  it('中文', () => {
    expect(t('batch.overdueTitlePrefix', { date: '2026-12-22' }, 'zh')).toBe('[2026-12-22未完成]');
  });

  it('英文', () => {
    expect(t('batch.overdueTitlePrefix', { date: '2026-12-22' }, 'en')).toBe('[2026-12-22 not done]');
  });
});

describe('withOverduePrefix（标题前缀）', () => {
  it('中文用户', () => {
    expect(withOverduePrefix('读书', '2026-12-22', 'zh')).toBe('[2026-12-22未完成]读书');
  });

  it('英文用户', () => {
    expect(withOverduePrefix('Reading', '2026-12-22', 'en')).toBe('[2026-12-22 not done]Reading');
  });

  it.each([
    ['中文前缀，中文用户', '[2026-12-22未完成]读书', 'zh'],
    ['英文前缀，英文用户', '[2026-12-22 not done]Reading', 'en'],
    ['中文前缀，英文用户', '[2026-12-22未完成]读书', 'en'],
    ['英文前缀，中文用户', '[2026-12-22 not done]Reading', 'zh'],
  ] as const)('已经带前缀的标题保持不变，保留最初的日期（%s）', (_name, title, language) => {
    expect(withOverduePrefix(title, '2026-12-24', language)).toBe(title);
  });

  it.each([['[2026-12-22]读书'], ['[读书]'], ['读书 [2026-12-22未完成]'], ['【2026-12-22未完成】读书'], ['']])(
    '不是以前缀开头的标题（%s）照常加前缀',
    (title) => {
      expect(withOverduePrefix(title, '2026-12-22', 'zh')).toBe(`[2026-12-22未完成]${title}`);
    },
  );

  it('hasOverduePrefix 认得出 t() 在两种语言下生成的前缀', () => {
    for (const language of ['zh', 'en'] as const) {
      expect(hasOverduePrefix(`${t('batch.overdueTitlePrefix', { date: '2026-12-22' }, language)}读书`)).toBe(true);
    }
    expect(hasOverduePrefix('读书')).toBe(false);
  });

  it('加前缀后超过 255 个字符时截断原标题，前缀保留', () => {
    const result = withOverduePrefix('a'.repeat(300), '2026-12-22', 'zh');
    expect(Array.from(result)).toHaveLength(255);
    expect(result.startsWith('[2026-12-22未完成]a')).toBe(true);
  });

  it('按字符而不是 UTF-16 单元截断，不拆开 emoji', () => {
    const result = withOverduePrefix('😀'.repeat(300), '2026-12-22', 'zh');
    expect(Array.from(result)).toHaveLength(255);
    expect(result.endsWith('😀')).toBe(true);
  });

  it('刚好 255 个字符不截断', () => {
    const prefixLength = Array.from('[2026-12-22未完成]').length;
    const title = 'a'.repeat(255 - prefixLength);
    expect(withOverduePrefix(title, '2026-12-22', 'zh')).toBe(`[2026-12-22未完成]${title}`);
  });
});
