import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import { App } from './App';
import { setLang } from './i18n';
import { resetSession, signIn, switchTabs } from './testSession';
import { MemoryRouter } from './testRouter';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const fetchMock = vi.fn();
type Monthly = Record<string, unknown> & { done: number };
let months: Record<string, Monthly>; // 空字符串是不带月份时给的当月
let plugins: { installed: boolean }[];
let replies: number;
let broken: boolean;

const december = (): Monthly => ({
  month: '2026-12', previousMonth: '2026-11', nextMonth: null, planned: 42, done: 27, percent: 64,
  periods: [
    { period: 'morning', planned: 11, done: 9, percent: 81 }, { period: 'afternoon', planned: 18, done: 11, percent: 61 },
    { period: 'dawn', planned: 1, done: 1, percent: 100 }, { period: 'untimed', planned: 3, done: 3, percent: 100 },
  ],
  postponed: [
    { id: '7', title: '跑步', date: '2026-12-25', postponeCount: 2, done: false },
    { id: '8', title: '整理报销单', date: '2026-12-26', postponeCount: 1, done: true },
  ],
});
const november = (): Monthly => ({
  ...december(), month: '2026-11', previousMonth: null, nextMonth: '2026-12', planned: 10, done: 5, percent: 50, postponed: [],
});

const me = {
  id: 'u1', nickname: '阿明', assistantName: '小白', language: 'zh', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  morningGreetingTime: '23:59:00', nightSummaryTime: '23:59:00', sleepStartTime: '23:00', sleepEndTime: '07:00', workStartTime: '09:00', workEndTime: '18:00',
};

const Probe = () => { const { pathname, search } = useLocation(); return <output data-testid="path">{pathname + search}</output>; };
const path = () => screen.getByTestId('path').textContent;
const open = async (...at: string[]) => {
  render(<MemoryRouter initialEntries={at} initialIndex={at.length - 1}><App /><Probe /></MemoryRouter>);
  await act(async () => {});
};
const click = async (el: Element) => { await act(async () => { fireEvent.click(el); }); };
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
const link = (name: RegExp) => screen.getByRole('link', { name });
const text = () => document.querySelector('.page')!.textContent!;

beforeEach(() => {
  localStorage.clear();
  setLang('zh', true);
  months = { '': december(), '2026-12': december(), '2026-11': november() };
  plugins = [{ installed: true }, { installed: false }, { installed: true }];
  replies = 64;
  broken = false;
  resetSession();
  signIn();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
    const at = new URL(url, 'http://x');
    if (at.pathname === '/api/users/me') return json(me);
    if (at.pathname === '/api/tasks/review') {
      if (broken) return json({ message: '服务器开小差了' }, 500);
      return json(months[at.searchParams.get('month') ?? '']);
    }
    if (at.pathname === '/api/billing/quota') return json({ balance: 128, estimatedReplies: replies });
    if (at.pathname === '/api/plugins') return json(plugins);
    if (at.pathname === '/api/tasks/7/completion' && init.method === 'PATCH') {
      for (const m of Object.values(months)) if (m.month === '2026-12') m.done = 28;
      return json({ success: true });
    }
    if (at.pathname === '/api/tasks/7') {
      return json({ id: '7', level: 4, title: '跑步', description: null, periodStart: '2026-12-27', periodEnd: '2026-12-27', startTime: null, endTime: null, estimatedDurationMin: null, status: 1, ancestors: [] });
    }
    return json([]);
  });
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('复盘页', () => {
  it('Scenario 打开复盘：从设置页进来，当月的总数、各时段、延期最多的都有；不认识的时段跳过', async () => {
    await open('/', '/settings');
    await click(link(/^复盘/));
    expect(path()).toBe('/review');
    for (const x of ['2026年12月', '到今天为止', '64%', '安排 42 件，打勾 27 件', '什么时候最容易做完', '延期最多的']) expect(text()).toContain(x);
    const rows = [...document.querySelectorAll('.periods li')].map((x) => x.textContent);
    expect(rows).toEqual(['早上 12 点前9 / 11 件81%', '下午 12 到 18 点11 / 18 件61%', '没定时间 3 / 3 件100%']);
    expect([...document.querySelectorAll<HTMLElement>('.meter i')].map((x) => x.style.width)).toEqual(['64%', '81%', '61%', '100%']);
    expect(link(/跑步/).textContent).toContain('原定 12月25日 · 延期 2 次');
    expect(link(/整理报销单/).textContent).toContain('原定 12月26日 · 延期 1 次 · 已打勾');
    expect(button('下个月').disabled).toBe(true);
    await click(button('返回'));
    expect(path()).toBe('/settings');
  });

  it('Scenario 翻到上个月再刷新：月份在地址里；返回一次就回设置页', async () => {
    await open('/settings', '/review');
    await click(button('上个月'));
    expect(path()).toBe('/review?month=2026-11');
    expect(text()).toContain('2026年11月');
    expect(text()).not.toContain('到今天为止');
    expect(text()).toContain('做了但忘了打勾的，去日历补上，这里会跟着变。');
    expect(text()).not.toContain('今天还没打勾的先不算');
    cleanup();
    await open('/settings', '/review?month=2026-11');
    expect(text()).toContain('2026年11月');
    await click(button('下个月'));
    await click(button('返回'));
    expect(path()).toBe('/settings');
  });

  it.each(['2026-13', '2026-1', 'abc'])('地址里的月份写错了（%s）：当没写，看当月', async (month) => {
    await open(`/review?month=${month}`);
    expect(text()).toContain('64%');
    expect(button('上个月').disabled).toBe(false);
  });

  it('直接打开这个地址，翻过月再返回：去设置页', async () => {
    await open('/review');
    await click(button('上个月'));
    await click(button('返回'));
    expect(path()).toBe('/settings');
  });

  it('翻月还没取回来时，写着要去的月份，两个箭头都点不了', async () => {
    await open('/review');
    let release!: () => void;
    fetchMock.mockImplementationOnce(() => new Promise<Response>((r) => { release = () => r(json(november())); }));
    await click(button('上个月'));
    expect(text()).toContain('2026年11月');
    expect(text()).not.toContain('64%');
    expect([button('上个月').disabled, button('下个月').disabled]).toEqual([true, true]);
    await act(async () => release());
    expect(text()).toContain('50%');
  });

  it('Scenario 补上打勾再返回：还是那个月，打勾数加 1', async () => {
    await open('/settings', '/review?month=2026-12');
    await click(link(/跑步/));
    expect(path()).toBe('/task/7');
    await click(screen.getByRole('checkbox'));
    await click(button('返回'));
    expect(path()).toBe('/review?month=2026-12');
    expect(text()).toContain('安排 42 件，打勾 28 件');
  });

  it('Scenario 没有可以复盘的任务：说明原因，照样能翻月', async () => {
    months[''] = { ...december(), planned: 0, done: 0, percent: null, periods: [], postponed: [] };
    await open('/review');
    expect(text()).toContain('这个月没有可以复盘的任务');
    expect(text()).toContain('过了原定日子的任务，或者打了勾的任务，才会算进来');
    expect(document.querySelector('.meter')).toBeNull();
    await click(button('上个月'));
    expect(text()).toContain('50%');
  });

  it('Scenario 没有延期过的任务：没有这一块', async () => {
    await open('/review?month=2026-11');
    expect(text()).not.toContain('延期最多的');
  });

  it('Scenario 取不到：显示原因和重试，不说没有任务', async () => {
    broken = true;
    await open('/review');
    expect(text()).toContain('服务器开小差了');
    expect(text()).not.toContain('没有可以复盘的任务');
    broken = false;
    await click(button('重试'));
    expect(text()).toContain('64%');
    expect(text()).not.toContain('服务器开小差了');
  });

  it('人回来时没取到：旧的数字还在，写出原因；重试以后原因就没了', async () => {
    await open('/review');
    broken = true;
    await act(async () => switchTabs());
    await act(async () => {});
    expect(text()).toContain('64%');
    expect(text()).toContain('服务器开小差了');
    broken = false;
    await click(button('重试'));
    expect(text()).toContain('64%');
    expect(text()).not.toContain('服务器开小差了');
  });

  it('英文：月份、单复数都对', async () => {
    setLang('en', true);
    await open('/review');
    for (const x of ['December 2026', 'So far this month', '42 planned, 27 checked off', 'When you get things done']) expect(text()).toContain(x);
    expect(link(/跑步/).textContent).toContain('Set for Dec 25 · postponed 2 times');
    expect(link(/整理报销单/).textContent).toContain('Set for Dec 26 · postponed 1 time · checked off');
  });
});

describe('设置页上的数', () => {
  it('Scenario 还能聊多少：点数下面写大约几条；插件写装了几个', async () => {
    await open('/settings');
    expect(screen.getByText('128 点')).toBeTruthy();
    expect(screen.getByText('≈ 64 条 AI 回复')).toBeTruthy();
    expect(within(link(/^插件/)).getByText(/2 个插件/)).toBeTruthy();
  });
  it('英文只有一条、一个时用单数', async () => {
    setLang('en', true);
    replies = 1;
    plugins = [{ installed: true }];
    await open('/settings');
    expect(screen.getByText('≈ 1 AI reply')).toBeTruthy();
    expect(within(link(/^Plugins/)).getByText(/1 plugin\b/)).toBeTruthy();
  });
});
