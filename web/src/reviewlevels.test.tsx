import { describe, it, expect, beforeEach, afterEach, onTestFinished, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { App } from './App';
import { setLang } from './i18n';
import { places } from './pages/reviewPlace';
import css from './theme.css?raw';
import { resetSession, signIn } from './testSession';
import { browserBack, MemoryRouter } from './testRouter';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const fetchMock = vi.fn();
// periodEnd 只有周目标那一行写出来，别的级别用不到
const child = (id: string, title: string, level: number, period: string, outcome = 'ongoing', periodEnd = '2027-01-17') =>
  ({ id, title, level, period, outcome, periodEnd });
const goal = (id: string, title: string, level: number, periodEnd: string, more: Record<string, unknown> = {}) =>
  ({ id, title, level, periodEnd, outcome: 'ongoing', note: null, split: true, practices: 0, upper: null, children: [], skipped: [], ...more });
const tree = (level: number, goals: unknown[] = [], standalone: unknown[] = [], more: Record<string, unknown> = {}) =>
  ({ level, goals, total: goals.length, achieved: 0, unconfirmed: 0, standalone, standaloneTotal: standalone.length, ...more });
const review = (view: string, period: string, goalTree: unknown, more: Record<string, unknown> = {}) => ({
  view, period, previous: 'x', next: 'y', current: true, future: false, planned: 0, done: 0, percent: null, periods: [], postponed: [],
  goals: [], goalCounts: { total: 0, achieved: 0, unconfirmed: 0 }, goalTree, ...more,
});

const year = () => review('year', '2027', tree(1, [goal('1', '身体变好', 1, '2027-12-31', {
  children: [child('2', '减重 4 公斤', 5, '2027-Q1'), child('3', '跑完半马', 5, '2027-Q2', 'achieved')],
  skipped: [child('7', '减重 2 公斤', 2, '2027-01', 'achieved'), child('8', '游泳打卡', 2, '2027-02', 'missed'), child('9', '跑步 3 次', 3, '2027W02', 'unconfirmed')],
})], [goal('4', '考下驾照', 5, '2027-03-31', { upper: { id: '99', title: '学会开车' } })]));
const quarter = () => review('quarter', '2027-Q1', tree(5, [goal('2', '减重 4 公斤', 5, '2027-03-31', {
  upper: { id: '1', title: '身体变好' }, children: [child('7', '减重 2 公斤', 2, '2027-01', 'achieved')],
})]));

let periods: Record<string, unknown>; // 键是 period 或 view，空字符串是什么都没带
let here: string;
let history: ReturnType<typeof useNavigate>;
const Probe = () => {
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    history = navigate;
    here = location.pathname + location.search;
  });
  return null;
};
const flush = () => act(async () => { await new Promise((r) => setTimeout(r)); });
const open = async (...at: string[]) => {
  render(<MemoryRouter initialEntries={at} initialIndex={at.length - 1}><App /><Probe /></MemoryRouter>);
  await flush();
};
const click = async (el: Element) => { await act(async () => { fireEvent.click(el); }); await flush(); };
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
const link = (name: string | RegExp) => screen.getByRole('link', { name }) as HTMLAnchorElement;
const text = () => document.querySelector('.page')!.textContent!;
const title = () => document.querySelector('.review h2')!.textContent;
const boxes = () => [...document.querySelectorAll('.inside')];
const lines = (box = boxes()[0]) => [...box.children].map((x) => x.textContent);
const asked = () => fetchMock.mock.calls.map(([url]) => url as string).filter((url) => url.startsWith('/api/tasks/review'));
const inOrder = (...words: string[]) => {
  const at = words.map((x) => text().indexOf(x));
  expect(at).not.toContain(-1);
  expect(at).toEqual([...at].sort((a, b) => a - b));
};
let scroll: ReturnType<typeof vi.fn>;

beforeEach(() => {
  localStorage.clear();
  places.clear(); // 直接打开的那条历史每次都叫 default
  setLang('zh', true);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 0, 5, 8));
  periods = { '': year(), '2027': year(), year: year(), '2027-Q1': quarter() };
  scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll as never;
  resetSession();
  signIn();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
    const at = new URL(url, 'http://x');
    if (at.pathname === '/api/users/me') {
      return json({
        id: 'u1', nickname: '阿明', assistantName: '小白', language: 'zh', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        morningGreetingTime: '23:59:00', nightSummaryTime: '23:59:00', sleepStartTime: '23:00', sleepEndTime: '07:00', workStartTime: '09:00', workEndTime: '18:00',
      });
    }
    if (at.pathname === '/api/tasks/review') return json(periods[at.searchParams.get('period') ?? at.searchParams.get('view') ?? '']);
    if (at.pathname === '/api/review-advice') return json({ advice: null });
    if (at.pathname === '/api/chat/messages') return json([]);
    if (at.pathname === '/api/billing/quota') return json({ balance: 1, estimatedReplies: 1 });
    if (init.method === 'PATCH') return json({ success: true });
    return json([]);
  });
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => {
  cleanup(); vi.useRealTimers(); vi.unstubAllGlobals();
  delete (Element.prototype as Partial<Element>).scrollIntoView;
});

describe('目标分层：每个视图只往下看一级', () => {
  it('年视图：本级卡片带里面的季目标和跳级的折起来，单独的季目标写出算在哪', async () => {
    periods[''] = { ...year(), overdueGoals: [goal('50', '整理照片', 1, '2026-12-31', { outcome: 'unconfirmed' })], overdueCount: 1,
      laterGoals: [goal('51', '学游泳', 1, '2028-12-31')], laterCount: 1 };
    await open('/review');
    inOrder('之前到期还没确认', '整理照片', '这一年的目标 · 达成 0 / 1', '身体变好', '单独的季目标', '考下驾照', '以后到期', '学游泳');
    expect(text()).not.toContain('包含这期间到期的更小目标');
    expect(lines()).toEqual([
      '里面的季目标 · 达成 1 / 2', '第一季 减重 4 公斤进行中›', '第二季 跑完半马达成了›',
      '还有 2 个月目标 展开', '还有 1 个周目标 展开',
    ]);
    expect(link('算在「学会开车」里 ›').getAttribute('href')).toBe('/task/99');
    expect(link(/^身体变好/).getAttribute('href')).toBe('/task/1');
    const months = button('还有 2 个月目标 展开');
    expect(months.getAttribute('aria-expanded')).toBe('false');
    await click(months);
    expect(lines().slice(3)).toEqual(['还有 2 个月目标 收起', '1月 减重 2 公斤达成了›', '2月 游泳打卡没做到›', '还有 1 个周目标 展开']);
    await click(button('还有 1 个周目标 展开'));
    expect(lines().at(-1)).toBe('到1月17日 跑步 3 次还没确认›');
    await click(button('还有 2 个月目标 收起'));
    expect(text()).not.toContain('游泳打卡');
    // 单独的卡片没有方框
    expect(boxes()).toHaveLength(1);
  });

  it('只有跳级的也画方框，不写达成几个；一个都没有不画；别的年份带上年份', async () => {
    periods[''] = review('year', '2027', tree(1, [
      goal('1', '身体变好', 1, '2027-12-31', { skipped: [child('7', '减重 2 公斤', 2, '2028-01')] }), goal('5', '读书', 1, '2027-12-31'),
    ]));
    await open('/review');
    expect(boxes()).toHaveLength(1);
    await click(button('还有 1 个月目标 展开'));
    expect(lines()).toEqual(['还有 1 个月目标 收起', '2028年1月 减重 2 公斤进行中›']);
    cleanup();
    periods[''] = review('year', '2027', tree(1, [goal('1', '身体变好', 1, '2027-12-31', { children: [child('2', '减重', 5, '2028-Q1')] })]));
    await open('/review');
    expect(lines()[1]).toBe('2028年第一季 减重进行中›');
  });

  it('周目标那一行写它的到期日，不按周的编号推；年份也按到期日', async () => {
    periods[''] = review('month', '2027-01', tree(2, [goal('1', '减重', 2, '2027-01-31', {
      children: [child('2', '游泳', 3, '2027W02', 'ongoing', '2027-01-15'), child('3', '跑步', 3, '2026W53', 'ongoing', '2027-01-03'),
        child('4', '爬山', 3, '2027W52', 'ongoing', '2028-01-01')],
    })]));
    await open('/review');
    expect(lines().slice(1)).toEqual(['到1月15日 游泳进行中›', '到1月3日 跑步进行中›', '到2028年1月1日 爬山进行中›']);
    // 跳过去的仍是服务端给的那一周
    expect(link(/爬山/).getAttribute('href')).toBe('/review?view=week&period=2027W52&focus=4');
  });

  it('超过 20 个：本级和单独的各写还有几个没列出来', async () => {
    periods[''] = review('year', '2027', tree(1, [goal('1', '身体变好', 1, '2027-12-31')], [goal('4', '考下驾照', 5, '2027-03-31')],
      { total: 23, achieved: 2, unconfirmed: 3, standaloneTotal: 25 }));
    await open('/review');
    inOrder('达成 2 / 23', '还有 22 个没有列出来', '有 3 个还没确认', '单独的季目标', '考下驾照', '还有 24 个没有列出来');
  });

  it('点方框里一行跳到那一期并标出它；返回回到原来那一期，过了零点也是', async () => {
    await open('/settings', '/review?view=year');
    await click(link(/第一季 减重 4 公斤/));
    expect(here).toBe('/review?view=quarter&period=2027-Q1&focus=2');
    expect(asked().at(-1)).toBe('/api/tasks/review?period=2027-Q1&focus=2');
    expect(title()).toBe('2027年第1季度');
    const card = document.querySelector('.tree .focus')!;
    expect(card.textContent).toContain('减重 4 公斤');
    expect(card.getAttribute('aria-current')).toBe('true');
    expect(scroll.mock.contexts).toEqual([card]);
    expect(link('算在「身体变好」里 ›').getAttribute('href')).toBe('/task/1');
    // 过了一年：没写周期的这一页记着原来是哪一期
    periods.year = review('year', '2028', tree(1));
    await click(button('返回'));
    expect([here, title()]).toEqual(['/review?view=year', '2027年']);
    expect(asked().at(-1)).toBe('/api/tasks/review?period=2027');
    expect(document.querySelector('.tree .focus')).toBeNull();
    await browserBack(); await flush();
    expect(here).toBe('/settings');
  });

  it('浏览器后退也回到原来那一期；直接打开的，跳过去再返回回到原来那一期', async () => {
    await open('/review');
    await click(link(/第一季 减重 4 公斤/));
    await act(async () => { await history(-1); });
    await flush();
    expect([here, title()]).toEqual(['/review', '2027年']);
    await click(link(/第一季 减重 4 公斤/));
    await click(button('返回'));
    expect(title()).toBe('2027年');
    expect(screen.queryByRole('button', { name: '返回' })).toBeNull();
  });

  // jsdom 没有排版：滚动条能到哪里按里面有多少东西算，和浏览器一样超出的截掉
  const fakeScroll = () => {
    const tops = new WeakMap<Element, number>();
    const clamp = (el: Element, top: number) => Math.min(top, el.querySelectorAll('*').length * 10);
    Object.defineProperty(Element.prototype, 'scrollTop', {
      configurable: true,
      get(this: Element) { tops.set(this, clamp(this, tops.get(this) ?? 0)); return tops.get(this); },
      set(this: Element, top: number) { tops.set(this, clamp(this, top)); },
    });
    // 浏览器在内容一变短时就截掉，不等有人来读
    const shrunk = new MutationObserver(() => { void document.querySelector('.app>.review')?.scrollTop; });
    shrunk.observe(document.body, { childList: true, subtree: true });
    onTestFinished(() => { shrunk.disconnect(); delete (Element.prototype as { scrollTop?: number }).scrollTop; });
  };
  const box = () => document.querySelector('.app>.review')!;
  const scrollTo = (top: number) => { box().scrollTop = top; fireEvent.scroll(box()); };
  const back = async () => { await act(async () => { await history(-1); }); await flush(); };

  it.each(['/review', '/review?period=2027'])('%s 展开、滚下去再跳走：后退回来还展开着、还在原处', async (at) => {
    fakeScroll();
    await open('/settings', at);
    await click(button('还有 2 个月目标 展开'));
    scrollTo(150);
    expect(box().scrollTop).toBe(150);
    await click(link(/第一季 减重 4 公斤/));
    fireEvent.scroll(box());
    // 取数是晚到的：回来时先是「加载中」，滚动条被截到顶上也不能记下来
    let answer!: () => void;
    const normal = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.startsWith('/api/tasks/review')) await new Promise<void>((r) => { answer = r; });
      return normal(url, init);
    });
    await back();
    fireEvent.scroll(box());
    await act(async () => { answer(); });
    await flush();
    expect(button('还有 2 个月目标 收起')).toBeTruthy();
    expect(button('还有 1 个周目标 展开')).toBeTruthy();
    expect(box().scrollTop).toBe(150);
  });

  it('下面的建议晚到、页面还不够长：到齐了再滚到原处；人先动手了就不再抢', async () => {
    fakeScroll();
    let answer: (() => void) | undefined;
    let slow = false;
    const normal = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (slow && url.startsWith('/api/review-advice')) await new Promise<void>((r) => { answer = r; });
      return normal(url, init);
    });
    periods['2027'] = periods[''] = { ...year(), planned: 1, done: 0, percent: 0 };
    await open('/review?period=2027');
    const full = box().querySelectorAll('*').length * 10;
    scrollTo(full);
    for (const touched of [false, true]) {
      slow = false;
      await click(link(/第一季 减重 4 公斤/));
      slow = true;
      await back();
      expect(box().scrollTop).toBeLessThan(full);
      if (touched) fireEvent.wheel(box());
      const before = box().scrollTop;
      await act(async () => { answer!(); });
      await flush();
      expect(box().scrollTop).toBe(touched ? before : full);
    }
  });

  it('切换视图、翻页从头开始：折着的、在顶上', async () => {
    fakeScroll();
    periods.month = year();
    await open('/review?period=2027');
    for (const name of ['月', '下一年']) {
      await click(button('还有 2 个月目标 展开'));
      scrollTo(150);
      await click(button(name));
      expect(button('还有 2 个月目标 展开')).toBeTruthy();
      expect(box().scrollTop).toBeLessThan(150);
    }
  });

  it('跳过去以后记结果：重取还带着 focus，不再滚一次；切换页签照旧换掉这条历史', async () => {
    await open('/settings', '/review');
    await click(link(/第一季 减重 4 公斤/));
    await click(within(screen.getByRole('group', { name: '减重 4 公斤' })).getByRole('button', { name: '达成了' }));
    expect(asked().at(-1)).toBe('/api/tasks/review?period=2027-Q1&focus=2');
    expect(scroll).toHaveBeenCalledTimes(1);
    await click(button('年'));
    expect(here).toBe('/review?view=year');
    await click(button('返回'));
    expect(here).toBe('/review');
  });

  it('本级和单独都没有：当前这一期写怎么定，过去的不写；只有单独的不写「还没有定目标」', async () => {
    periods[''] = review('month', '2027-01', tree(2));
    await open('/review');
    expect(text()).toContain('这个月还没有定目标');
    cleanup();
    periods[''] = review('month', '2026-12', tree(2), { current: false });
    await open('/review');
    expect(text()).not.toContain('还没有定目标');
    cleanup();
    periods[''] = review('month', '2027-01', tree(2, [], [goal('6', '整理旧照片', 3, '2027-01-17')]));
    await open('/review');
    inOrder('单独的周目标', '整理旧照片');
    expect(text()).not.toContain('还没有定目标');
    expect(text()).not.toContain('没有可以复盘的任务');
    expect(button('让秘书写几句')).toBeTruthy();
  });

  it('还没到的那一期：不写到今天为止、没有建议和空状态，能往前翻', async () => {
    periods[''] = review('quarter', '2027-Q2', tree(5), { current: false, future: true, previous: '2027-Q1' });
    await open('/review');
    for (const x of ['到今天为止', '没有可以复盘的任务', '还没有定目标', '秘书的建议']) expect(text()).not.toContain(x);
    await click(button('上一季'));
    expect(here).toBe('/review?view=quarter&period=2027-Q1');
    cleanup();
    periods[''] = review('quarter', '2027-Q2', tree(5, [goal('3', '跑完半马', 5, '2027-06-30')]), { current: false, future: true, planned: 1, done: 1, percent: 100 });
    await open('/review');
    expect(text()).toContain('跑完半马');
    for (const x of ['到今天为止', '去日历补上', '秘书的建议']) expect(text()).not.toContain(x);
  });

  it('当前这一期按 current 判断，不看有没有下一期', async () => {
    periods[''] = review('month', '2027-01', tree(2), { planned: 2, done: 1, percent: 50 });
    await open('/review');
    expect(text()).toContain('到今天为止');
    await click(button('月'));
    expect(asked()).toHaveLength(1);
  });

  it('旧服务端没有 goalTree：本级卡片用原来的目标，没有方框和单独的', async () => {
    periods[''] = { ...review('month', '2027-01', undefined), current: undefined, future: undefined, next: null,
      goals: [{ id: '2', title: '减重', level: 2, periodEnd: '2027-01-31', outcome: 'ongoing', note: null, split: true, practices: 0 }],
      goalCounts: { total: 1, achieved: 0, unconfirmed: 0 } };
    await open('/review');
    inOrder('这个月的目标 · 达成 0 / 1', '减重');
    expect(boxes()).toHaveLength(0);
    expect(text()).not.toContain('单独的');
  });

  it('英文', async () => {
    setLang('en', true);
    periods[''] = review('year', '2027', tree(1, [goal('1', 'Get fit', 1, '2027-12-31', {
      upper: { id: '9', title: 'Life' },
      children: [child('2', 'Lose 4 kg', 5, '2027-Q1')],
      skipped: [child('7', 'Lose 2 kg', 2, '2027-01'), child('9', 'Run', 3, '2027W02'), child('10', 'Swim', 3, '2027W03')],
    })], [goal('4', 'Driving licence', 5, '2027-03-31')]));
    await open('/review');
    expect(lines()).toEqual(['Quarterly goals inside · 0 / 1 achieved', 'Q1 Lose 4 kgIn progress›', '1 more monthly goal Show', '2 more weekly goals Show']);
    await click(button('1 more monthly goal Show'));
    await click(button('2 more weekly goals Show'));
    expect(lines()).toContain('Jan Lose 2 kgIn progress›');
    expect(lines()).toContain('By Jan 17 RunIn progress›');
    expect(text()).toContain('Standalone quarterly goals');
    expect(link('Part of “Life” ›')).toBeTruthy();
    expect(text()).not.toMatch(/[\u4e00-\u9fff]/);
  });

  it('320 宽、大字号：很长的标题换行，结果和箭头不被挤掉', async () => {
    const long = 'a'.repeat(100);
    periods[''] = review('year', '2027', tree(1, [goal('1', long, 1, '2027-12-31', { upper: { id: '9', title: long }, children: [child('2', long, 5, '2027-Q1')] })]));
    const sheet = document.head.appendChild(document.createElement('style'));
    sheet.textContent = css;
    onTestFinished(() => sheet.remove());
    await open('/review');
    const [name, outcome] = link(new RegExp(`第一季 ${long}`)).children;
    expect(parseFloat(getComputedStyle(name).minWidth)).toBe(0);
    expect(getComputedStyle(name).overflowWrap).toBe('anywhere');
    expect(getComputedStyle(outcome).whiteSpace).toBe('nowrap');
    expect(getComputedStyle(link(`算在「${long}」里 ›`)).overflowWrap).toBe('anywhere');
  });
});
