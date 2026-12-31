import { describe, it, expect } from 'vitest';
import { formatTaskCards, rewriteModelText, stripSystemRecords } from './task-cards';
import type { Task } from '../tasks/entities/task.entity';

const task = (o: Partial<Task>): Task =>
  ({ id: '1', level: 4, title: '开会', periodStart: '2026-12-28', periodEnd: '2026-12-28', startTime: null, endTime: null, ...o }) as Task;
const today = '2026-12-28';

describe('formatTaskCards', () => {
  it('没有任务时是空串', () => {
    expect(formatTaskCards([], today, 'zh')).toBe('');
  });

  it('今天只写时间，没时间写「今天」/Today', () => {
    const tasks = [task({ startTime: '09:00:00', endTime: '12:00:00' }), task({ title: '读书' })];
    expect(formatTaskCards(tasks, today, 'zh')).toBe('\n· 读书 · 今天\n· 开会 · 09:00-12:00');
    expect(formatTaskCards(tasks, today, 'en')).toBe('\n· 读书 · Today\n· 开会 · 09:00-12:00');
  });

  it('其他日期写日期，跨年加年份', () => {
    const tasks = [
      task({ periodStart: '2027-01-03', periodEnd: '2027-01-03', title: 'B' }),
      task({ periodStart: '2026-12-26', periodEnd: '2026-12-26', title: 'A', startTime: '09:00', endTime: '12:00' }),
    ];
    expect(formatTaskCards(tasks, today, 'zh')).toBe('\n· A · 12月26日 09:00-12:00\n· B · 2027年1月3日');
    expect(formatTaskCards(tasks, today, 'en')).toBe('\n· A · Dec 26 09:00-12:00\n· B · Jan 3, 2027');
  });

  it('非日级写起止日期；标题里的 · 换成 ・', () => {
    const goal = task({ level: 2, title: '跑步·健身', periodStart: '2026-12-01', periodEnd: '2026-12-31' });
    expect(formatTaskCards([goal], today, 'zh')).toBe('\n· 跑步・健身 · 12月1日-12月31日');
    expect(formatTaskCards([goal], today, 'en')).toBe('\n· 跑步・健身 · Dec 1 - Dec 31');
  });

  it('超过 10 条只列 10 条并注明总数', () => {
    const tasks = Array.from({ length: 12 }, (_, i) => task({ id: String(i), title: `T${i}`, startTime: `${String(i + 8).padStart(2, '0')}:00` }));
    const zh = formatTaskCards(tasks, today, 'zh').split('\n').slice(1);
    expect(zh).toHaveLength(11);
    expect(zh[10]).toBe('（共 12 条，这里列了 10 条）');
    expect(formatTaskCards(tasks, today, 'en').split('\n').at(-1)).toBe('(12 in total, showing 10)');
  });
});

describe('formatTaskCards：已取消', () => {
  it('取消的不出卡，也不计入总数', () => {
    expect(formatTaskCards([task({ status: 3 })], today, 'zh')).toBe('');
    expect(formatTaskCards([task({ status: 3 }), task({ title: '读书' })], today, 'zh')).toBe('\n· 读书 · 今天');
  });
});

describe('rewriteModelText', () => {
  it('没有待出卡任务时行首 · 换成 •（含缩进的）', () => {
    expect(rewriteModelText('明天：\n· 开会 · 15:00\n  · 健身', [])).toBe('明天：\n• 开会 · 15:00\n  • 健身');
  });

  it('只删名称和待出卡任务标题相同的行，其余换成 •', () => {
    expect(rewriteModelText('记好了：\n· 开会 · 15:00\n  · 健身\n明天：\n· 开会准备 · 09:00\n· 读书 · 20:00', ['开会', '健身'])).toBe(
      '记好了：\n明天：\n• 开会准备 · 09:00\n• 读书 · 20:00',
    );
  });

  it('标题里带 · 也认得出', () => {
    expect(rewriteModelText('· 跑步·健身 · 09:00\n· 跑步・健身', ['跑步·健身'])).toBe('');
  });

  it.each(['（系统记录：这一轮实际新建 1 条任务）', '(System record: created 1)'])('删掉模型模仿的系统记录行：%s', (line) => {
    expect(rewriteModelText(`好的\n${line}`, [])).toBe('好的');
  });
});

describe('模型照抄的发送日期标记不发给用户', () => {
  it.each([
    ['（发于12月30日）建好了', '建好了'],
    ['（发于2025年12月31日）好的', '好的'],
    ['(sent Dec 30) Done', 'Done'],
    ['(sent Dec 31, 2025) Done', 'Done'],
  ])('%s', (raw, shown) => {
    expect(stripSystemRecords(raw)).toEqual({ text: shown, claimsChanges: false });
  });

  it('正常写的日期不动', () => {
    const text = '周报（12月30日）那条还在，(Dec 30) too';
    expect(stripSystemRecords(text).text).toBe(text);
  });
});
