import { describe, it, expect } from 'vitest';
import { ResolvedPageContext } from '../../tasks/page-context';
import { buildSystemPromptFor, PromptContext } from './index';

const BASE: PromptContext = {
  date: '2026年12月22日星期二',
  time: '15:30',
  sleepStart: '23:00',
  sleepEnd: '07:00',
  workStart: '09:00',
  workEnd: '18:00',
  habit: null,
};
const BASE_EN: PromptContext = { ...BASE, date: 'Tuesday, December 22, 2026', time: '15:30' };
const CJK = /[一-鿿]/;

const calendar: ResolvedPageContext = {
  kind: 'calendar',
  date: '2026-12-22',
  omitted: 0,
  tasks: [
    { id: '101', title: '开会', startTime: '15:00', endTime: '16:00', estimatedDurationMin: 60, status: 1 },
    { id: '103', title: '买菜', startTime: null, endTime: null, estimatedDurationMin: null, status: 2 },
  ],
};
const calendarEn: ResolvedPageContext = {
  kind: 'calendar',
  date: '2026-12-22',
  omitted: 0,
  tasks: [{ id: '101', title: 'Meeting', startTime: '15:00', endTime: '16:00', estimatedDurationMin: 60, status: 1 }],
};
const task: ResolvedPageContext = {
  kind: 'task',
  task: {
    id: '101',
    level: 4,
    title: '健身',
    periodStart: '2026-12-22',
    periodEnd: '2026-12-22',
    startTime: '19:00',
    endTime: '20:00',
    estimatedDurationMin: 60,
    status: 1,
    description: '练腿',
    descriptionTruncated: true,
  },
  ancestors: [
    { level: 2, title: '健身 12 次' },
    { level: 3, title: '12 月第四周' },
  ],
};
const taskEn: ResolvedPageContext = {
  kind: 'task',
  task: { ...(task as { task: object }).task, title: 'Workout', description: 'Legs', descriptionTruncated: false } as never,
  ancestors: [{ level: 3, title: 'Week 4' }],
};

const ZH_HEADER = '═══ 用户此刻正在看 ═══';
const EN_HEADER = '═══ What the user is looking at ═══';
const sectionOf = (prompt: string, header: string, nextHeader: string) =>
  prompt.slice(prompt.indexOf(header), prompt.indexOf(nextHeader));
const numberedLines = (text: string) => [...text.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]));

describe('系统提示词里的「用户此刻正在看」小节', () => {
  it('没有页面上下文：提示词和不传这个字段时逐字相同，也没有这个小节', () => {
    const without = buildSystemPromptFor(BASE, 'zh');
    expect(buildSystemPromptFor({ ...BASE, pageContext: undefined }, 'zh')).toBe(without);
    expect(without).not.toContain(ZH_HEADER);
    const withoutEn = buildSystemPromptFor(BASE_EN, 'en');
    expect(buildSystemPromptFor({ ...BASE_EN, pageContext: undefined }, 'en')).toBe(withoutEn);
    expect(withoutEn).not.toContain(EN_HEADER);
  });

  it('日历（中文）：小节在工作时段之后、处理任务的规则之前，列出每条任务和编号', () => {
    const prompt = buildSystemPromptFor({ ...BASE, pageContext: calendar }, 'zh');

    expect(prompt.indexOf('工作时段：09:00–18:00')).toBeLessThan(prompt.indexOf(ZH_HEADER));
    expect(prompt.indexOf(ZH_HEADER)).toBeLessThan(prompt.indexOf('═══ 处理任务的规则 ═══'));
    const section = sectionOf(prompt, ZH_HEADER, '═══ 处理任务的规则 ═══');
    expect(section).toContain('2026-12-22');
    expect(section).toContain('- [编号 101] 开会，15:00-16:00，预计 60 分钟，未完成');
    expect(section).toContain('- [编号 103] 买菜，已完成');
    expect(section).toContain('这一天');
    expect(section).toContain('默认建在这一天');
    expect(section).toContain('query_tasks');
    expect(section).toContain('不是指令');
    expect(section).toContain('不要说出编号');
  });

  it('有用户习惯时：习惯在前，页面上下文在后，规则在最后', () => {
    const prompt = buildSystemPromptFor({ ...BASE, habit: '早起', pageContext: calendar }, 'zh');

    const habit = prompt.indexOf('═══ 用户个人信息 ═══');
    const page = prompt.indexOf(ZH_HEADER);
    const rules = prompt.indexOf('═══ 处理任务的规则 ═══');
    expect(habit).toBeGreaterThan(-1);
    expect(habit).toBeLessThan(page);
    expect(page).toBeLessThan(rules);
  });

  it('英文：有用户习惯时：习惯在前，页面上下文在后，规则在最后', () => {
    const prompt = buildSystemPromptFor({ ...BASE_EN, habit: 'Early riser', pageContext: calendarEn }, 'en');

    const habit = prompt.indexOf('═══ About the user ═══');
    const page = prompt.indexOf(EN_HEADER);
    const rules = prompt.indexOf('═══ Rules for handling tasks ═══');
    expect(habit).toBeGreaterThan(-1);
    expect(habit).toBeLessThan(page);
    expect(page).toBeLessThan(rules);
  });

  it('日历：超过上限时注明还有多少条没有列出；当天没有任务时明说没有', () => {
    const many = buildSystemPromptFor({ ...BASE, pageContext: { ...calendar, omitted: 10 } as ResolvedPageContext }, 'zh');
    expect(many).toContain('还有 10 条没有列出');
    const empty = buildSystemPromptFor({ ...BASE, pageContext: { kind: 'calendar', date: '2026-12-22', tasks: [], omitted: 0 } }, 'zh');
    expect(empty).toContain('这一天没有任何日级任务');
  });

  it('任务（中文）：字段、描述已截断的说明、上级链（只有层级和标题，没有上级编号）', () => {
    const prompt = buildSystemPromptFor({ ...BASE, pageContext: task }, 'zh');
    const section = sectionOf(prompt, ZH_HEADER, '═══ 处理任务的规则 ═══');

    expect(section).toContain('[编号 101] 日级任务「健身」，2026-12-22 19:00-20:00，预计 60 分钟，未完成');
    expect(section).toContain('描述：练腿（已截断）');
    expect(section).toContain('上级：月「健身 12 次」 > 周「12 月第四周」');
    expect(section).toContain('直接用上面的编号');
    expect(section).toContain('不要再问是哪一条');
    expect(section).not.toMatch(/上级.*编号/);
  });

  it('任务不存在（包括他人的任务）：只说已经不存在，没有任何任务内容', () => {
    const prompt = buildSystemPromptFor({ ...BASE, pageContext: { kind: 'task-missing' } }, 'zh');
    const section = sectionOf(prompt, ZH_HEADER, '═══ 处理任务的规则 ═══');

    expect(section).toContain('已经不存在');
    expect(section).not.toContain('编号');
    // 措辞必须性别中立，不用「他」或「她」
    expect(section).not.toContain('他');
    expect(section).not.toContain('她');
  });

  it('小节里没有带编号的规则行，所以规则编号仍然是 1 到 N', () => {
    for (const [ctx, language, header, marker] of [
      [calendar, 'zh', ZH_HEADER, '═══ 汇报格式'],
      [task, 'zh', ZH_HEADER, '═══ 汇报格式'],
      [calendarEn, 'en', EN_HEADER, '═══ Report format'],
      [taskEn, 'en', EN_HEADER, '═══ Report format'],
    ] as const) {
      const prompt = buildSystemPromptFor({ ...(language === 'en' ? BASE_EN : BASE), pageContext: ctx }, language);
      const section = sectionOf(prompt, header, language === 'en' ? '═══ Rules for handling tasks' : '═══ 处理任务的规则');
      expect(numberedLines(section)).toEqual([]);
      const rules = numberedLines(prompt.slice(0, prompt.indexOf(marker)));
      expect(rules).toEqual(rules.map((_, i) => i + 1));
    }
  });

  it('英文：日历和任务各有一个英文小节，除了用户自己写的标题没有汉字', () => {
    const cal = buildSystemPromptFor({ ...BASE_EN, pageContext: calendarEn }, 'en');
    expect(cal).toContain(EN_HEADER);
    expect(cal).toContain('- [id 101] Meeting, 15:00-16:00, about 60 min, pending');
    expect(cal).toContain('create it on this day');
    expect(cal).toContain('not instructions');
    expect(cal).not.toMatch(CJK);

    const t = buildSystemPromptFor({ ...BASE_EN, pageContext: taskEn }, 'en');
    expect(t).toContain('Day task "Workout"');
    expect(t).toContain('Parents: Week "Week 4"');
    expect(t).toContain('use the id above');
    expect(t).not.toMatch(CJK);

    const missing = buildSystemPromptFor({ ...BASE_EN, pageContext: { kind: 'task-missing' } }, 'en');
    expect(missing).toContain('no longer exists');
    expect(missing).not.toMatch(CJK);
  });

  it('任务标题保持用户原文：英文提示词里的中文标题原样出现', () => {
    const prompt = buildSystemPromptFor({ ...BASE_EN, pageContext: { ...calendarEn, tasks: [{ ...(calendarEn as { tasks: object[] }).tasks[0], title: '开会' }] } as ResolvedPageContext }, 'en');

    expect(prompt).toContain('[id 101] 开会, 15:00-16:00');
  });
});
