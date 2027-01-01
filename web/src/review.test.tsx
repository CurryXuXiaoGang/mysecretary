import { describe, it, expect, beforeEach, afterEach, onTestFinished, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useEffect } from 'react';
import { Location, useLocation } from 'react-router-dom';
import { App } from './App';
import { setLang } from './i18n';
import css from './theme.css?raw';
import { resetSession, signIn, switchTabs } from './testSession';
import { MemoryRouter } from './testRouter';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const fetchMock = vi.fn();
type Monthly = Record<string, unknown> & { done: number };
type Advice = { text: string; writtenAt: string; outdated: boolean };
let me: Record<string, unknown>;
let months: Record<string, Monthly>; // 空字符串是不带月份时给的当月
let advices: Record<string, Advice>; // 每个月存着的建议，没有就是没写过
let write: (month: string) => Response | Promise<Response>; // 服务端真的要写一份时怎么回（真的写才扣点）
let reply: () => Response | Promise<Response>; // 聊天里说了一句，服务端怎么回
let special: (path: string) => Response | Promise<Response> | undefined; // 个别用例要先拦下的读取
let plugins: { installed: boolean }[];
let balance: number;
let replies: number;
let broken: boolean;

const december = (): Monthly => ({
  view: 'month', period: '2026-12', start: '2026-12-01', end: '2026-12-31', previous: '2026-11', next: null, planned: 42, done: 27, percent: 64,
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
  ...december(), period: '2026-11', start: '2026-11-01', end: '2026-11-30', previous: null, next: '2026-12', planned: 10, done: 5, percent: 50, postponed: [],
});

// 和原型一样的四个目标
const goal = (id: string, title: string, level: number, periodEnd: string, outcome: string, note: string | null = null) =>
  ({ id, title, level, periodStart: level === 1 ? '2026-01-01' : '2026-12-01', periodEnd, outcome, note });
const goals = () => [
  goal('31', '读完 12 本书', 1, '2026-12-31', 'ongoing'), goal('32', '写完季度总结', 2, '2026-12-20', 'achieved'),
  goal('33', '每周跑步 2 次', 2, '2026-12-20', 'missed', '加班太多'), goal('34', '整理家里的照片', 2, '2026-12-25', 'unconfirmed'),
];
const withGoals = (month: Monthly, list: unknown[] = goals(), [total, achieved, unconfirmed] = [4, 1, 1]): Monthly =>
  ({ ...month, goals: list, goalCounts: { total, achieved, unconfirmed } });
const noGoals = (month: Monthly) => withGoals(month, [], [0, 0, 0]);
const noTasks = (month: Monthly): Monthly => ({ ...month, planned: 0, done: 0, percent: null, periods: [], postponed: [] });
// 过了零点：没写月份的，服务端给的是新的一个月
const newYear = () => {
  months[''] = noGoals(noTasks({ ...december(), period: '2027-01', start: '2027-01-01', end: '2027-01-31', previous: '2026-12' }));
  months['2026-12'] = { ...months['2026-12'], next: '2027-01' };
};

const OLD: Advice = { text: '早上的安排打勾了八成，重要的事放到早上。\n跑步先定每周 1 次。', writtenAt: '2026-12-27T10:00:00.000Z', outdated: false };
const NEW: Advice = { text: '照片改成每周六早上整理。', writtenAt: '2026-12-27T10:05:00.000Z', outdated: false };
const save = (advice: Advice) => (month: string) => { advices[month] = advice; return json({ advice }); };
const answered = () => new Response('data: {"type":"done"}\n\n');
const offline = (): never => { throw new TypeError('Failed to fetch'); };

let here: Location; // 现在这条历史，连同记在里面的 state
const Probe = () => {
  const location = useLocation();
  useEffect(() => { here = location; });
  return <output data-testid="path">{location.pathname + location.search}</output>;
};
const path = () => screen.getByTestId('path').textContent;
const flush = () => act(async () => { await new Promise((r) => setTimeout(r)); });
const open = async (...at: (string | Location)[]) => {
  render(<MemoryRouter initialEntries={at as string[]} initialIndex={at.length - 1}><App /><Probe /></MemoryRouter>);
  await flush();
};
const click = async (el: Element) => { await act(async () => { fireEvent.click(el); }); await flush(); };
// 先不回，等用例说回什么
const held = () => {
  let done!: (r: Response) => void;
  return { reply: new Promise<Response>((r) => { done = r; }), done: async (r: Response) => { await act(async () => done(r)); await flush(); } };
};
const requests = (method: string, path: string) =>
  fetchMock.mock.calls.filter(([url, init]) => (init?.method ?? 'GET') === method && new URL(url, 'http://x').pathname === path);
const comeBack = async () => { await act(async () => switchTabs()); await flush(); };
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
const link = (name: RegExp) => screen.getByRole('link', { name });
const text = () => document.querySelector('.page')!.textContent!;
// 一个目标的三个按钮放在以它命名的一组里
const marks = (title: string) => within(screen.getByRole('group', { name: title }));
const pressed = (title: string) => ['达成了', '没做到'].map((name) => marks(title).getByRole('button', { name }).getAttribute('aria-pressed'));
const open1 = (title: string) => marks(title).getByRole('button', { name: /进行中|还没确认/ });

beforeEach(() => {
  localStorage.clear();
  setLang('zh', true);
  me = {
    id: 'u1', nickname: '阿明', assistantName: '小白', language: 'zh', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    morningGreetingTime: '23:59:00', nightSummaryTime: '23:59:00', sleepStartTime: '23:00', sleepEndTime: '07:00', workStartTime: '09:00', workEndTime: '18:00',
  };
  months = { '': december(), '2026-12': december(), '2026-11': november() };
  advices = {};
  write = save(NEW);
  reply = answered;
  special = () => undefined;
  plugins = [{ installed: true }, { installed: false }, { installed: true }];
  balance = 128;
  replies = 64;
  broken = false;
  resetSession();
  signIn();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
    const at = new URL(url, 'http://x'), post = init.method === 'POST';
    const early = post ? undefined : special(at.pathname);
    if (early) return early;
    if (at.pathname === '/api/users/me') return json(me);
    if (at.pathname === '/api/tasks/review') {
      if (broken) return json({ message: '服务器开小差了' }, 500);
      const key = at.searchParams.get('period') ?? at.searchParams.get('view') ?? '';
      return json(months[key === 'month' ? '' : key]);
    }
    if (at.pathname === '/api/review-advice') {
      if (!post) return json({ advice: advices[at.searchParams.get('period')!] ?? null });
      const { period, seen } = JSON.parse(init.body as string), stored = advices[period];
      // 存着更晚写的，就是用户还没看过：直接给那一份，不写也不扣
      return stored && (!seen || Date.parse(stored.writtenAt) > Date.parse(seen)) ? json({ advice: stored }) : write(period);
    }
    if (at.pathname === '/api/chat/messages') return post ? reply() : json([{ id: 's1', role: 2, content: '早就说过的', createdAt: '2026-01-01T00:00:00Z' }]);
    if (at.pathname === '/api/billing/quota') return json({ balance, estimatedReplies: replies });
    if (at.pathname === '/api/billing/orders') return json({ orders: [] });
    if (at.pathname === '/api/plugins') return json(plugins);
    if (at.pathname === '/api/tasks/today') return json({ tasks: [] });
    const picked = goals().find((x) => at.pathname === `/api/tasks/${x.id}`);
    if (picked) return json({ ...picked, status: picked.outcome === 'missed' ? 4 : 1, outcomeNote: picked.note, description: null, startTime: null, endTime: null, estimatedDurationMin: null, ancestors: [] });
    if (at.pathname === '/api/tasks/7/completion' && init.method === 'PATCH') {
      for (const m of Object.values(months)) if (m.period === '2026-12') m.done = 28;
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
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('复盘页', () => {
  it('Scenario 打开复盘：从设置页进来，当月的总数、各时段、延期最多的都有；不认识的时段跳过', async () => {
    await open('/', '/settings');
    await click(link(/^目标与复盘/));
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
    expect(path()).toBe('/review?view=month&period=2026-11');
    expect(text()).toContain('2026年11月');
    expect(text()).not.toContain('到今天为止');
    expect(text()).toContain('做了但忘了打勾的，去日历补上，这里会跟着变。');
    expect(text()).not.toContain('今天还没打勾的先不算');
    cleanup();
    await open('/settings', '/review?view=month&period=2026-11');
    expect(text()).toContain('2026年11月');
    await click(button('下个月'));
    await click(button('返回'));
    expect(path()).toBe('/settings');
  });

  it.each(['2026-13', '2026-1', 'abc', '2026-Q5'])('地址里的月份写错了（%s）：当没写，看当月', async (month) => {
    await open(`/review?view=month&period=${month}`);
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
    await open('/settings', '/review?view=month&period=2026-12');
    await click(link(/跑步/));
    expect(path()).toBe('/task/7');
    await click(screen.getByRole('checkbox'));
    await click(button('返回'));
    expect(path()).toBe('/review?view=month&period=2026-12');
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
    await open('/review?view=month&period=2026-11');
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

describe('复盘里的目标', () => {
  beforeEach(() => { months[''] = months['2026-12'] = withGoals(december()); });
  const rows = () => [...document.querySelectorAll('.goals li')].map((x) => (x.querySelector('a') ?? x).textContent);
  const HINT = '这个月还没有定目标。在下面跟秘书说一个，比如「月底前读完 2 本书」，到期了在这里看达成没有。';

  it('Scenario 三选一标出当前的，没做到的写原因；标题写达成几个、共几个', async () => {
    await open('/review');
    expect(text()).toContain('这个月的目标 · 达成 1 / 4');
    expect(rows()).toEqual([
      '读完 12 本书年目标 · 到 12月31日', '写完季度总结月目标 · 到 12月20日',
      '每周跑步 2 次月目标 · 到 12月20日 · 加班太多', '整理家里的照片月目标 · 到 12月25日',
      '有 1 个还没确认，点「达成了」或「没做到」标一下。',
    ]);
    expect(link(/每周跑步 2 次.*加班太多/).getAttribute('href')).toBe('/task/33');
    expect(pressed('每周跑步 2 次')).toEqual(['false', 'true']);
    expect(pressed('写完季度总结')).toEqual(['true', 'false']);
    expect(pressed('整理家里的照片')).toEqual(['false', 'false']);
    expect([open1('整理家里的照片').textContent, open1('整理家里的照片').getAttribute('aria-pressed')]).toEqual(['还没确认', 'true']);
    expect(open1('写完季度总结').getAttribute('aria-pressed')).toBe('false');
  });

  it('从上到下依次是总数、目标、各时段、延期最多的、建议', async () => {
    await open('/review');
    const at = ['安排 42 件', '这个月的目标', '什么时候最容易做完', '延期最多的', '秘书的建议'].map((x) => text().indexOf(x));
    expect(at).not.toContain(-1);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });

  it('周目标写「周目标」；都有结果了，就没有请你说一声的那句', async () => {
    months[''] = withGoals(december(), [goal('35', '每天背 20 个单词', 3, '2026-12-13', 'achieved')], [1, 1, 0]);
    await open('/review');
    expect(rows()).toEqual(['每天背 20 个单词周目标 · 到 12月13日']);
  });

  it('Scenario 目标超过 20 个：达成几个、共几个用服务端数的，写还有几个没列出', async () => {
    const list = Array.from({ length: 20 }, (_, i) => goal(`${100 + i}`, `目标${i}`, 2, '2026-12-20', i < 7 ? 'achieved' : 'unconfirmed'));
    months[''] = withGoals(december(), list, [25, 9, 16]);
    await open('/review');
    expect(text()).toContain('达成 9 / 25');
    expect(rows()).toHaveLength(22);
    expect(rows().slice(20)).toEqual(['还有 5 个没有列出来', '有 16 个还没确认，点「达成了」或「没做到」标一下。']);
  });

  it('不认识的结果（服务端比网页新）：跳过那一个，算在没列出来的里面，别的照常', async () => {
    months[''] = withGoals(december(), [...goals(), goal('36', '学游泳', 2, '2026-12-28', 'paused')], [5, 1, 1]);
    await open('/review');
    expect(rows()).toHaveLength(6);
    expect(text()).not.toContain('学游泳');
    expect(rows()[4]).toBe('还有 1 个没有列出来');
  });

  it('原因最多显示两行，点进详情看全，读屏念的还是全文', async () => {
    const why = '加班太多，'.repeat(30);
    months[''] = withGoals(december(), [goal('33', '每周跑步 2 次', 2, '2026-12-20', 'missed', why)], [1, 0, 0]);
    const sheet = document.head.appendChild(document.createElement('style'));
    sheet.textContent = css;
    onTestFinished(() => sheet.remove());
    await open('/review');
    const line = screen.getByText(`月目标 · 到 12月20日 · ${why}`);
    expect(getComputedStyle(line).getPropertyValue('-webkit-line-clamp')).toBe('2');
    expect(getComputedStyle(line).display).toBe('-webkit-box'); // 没有它 line-clamp 不起作用
  });

  it('Scenario 当月还没有目标：写一句怎么定，不写「达成 0 个」；以前的月份没有目标，就没有这一块。两种都能写建议', async () => {
    months = { '': noGoals(december()), '2026-11': noGoals(november()) };
    await open('/review');
    expect(text()).toContain(`这个月的目标${HINT}`);
    expect(text()).not.toContain('达成 0');
    expect(button('让秘书写几句')).toBeTruthy();
    await click(button('上个月'));
    expect(text()).toContain('50%');
    expect(text()).not.toContain('这个月的目标');
    expect(button('让秘书写几句')).toBeTruthy();
  });

  it('Scenario 只有目标没有任务：列出目标，能写建议；没有总数、各时段，也不说没有可以复盘的', async () => {
    months[''] = withGoals(noTasks(december()));
    await open('/review');
    expect(rows()).toHaveLength(5);
    expect(button('让秘书写几句')).toBeTruthy();
    for (const x of ['打勾', '什么时候最容易做完', '延期最多的', '没有可以复盘的任务']) expect(text()).not.toContain(x);
    expect(document.querySelector('.meter')).toBeNull();
  });

  it('任务和目标都没有：说明原因，没有建议；看当月还写一句怎么定目标，看以前的不写', async () => {
    months = { '': noGoals(noTasks(december())), '2026-11': noGoals(noTasks(november())) };
    await open('/review');
    expect(text()).toContain('这个月没有可以复盘的任务');
    expect(text()).toContain(HINT);
    expect(text()).not.toContain('秘书的建议');
    await click(button('上个月'));
    expect(text()).toContain('这个月没有可以复盘的任务');
    expect(text()).not.toContain(HINT);
    expect(text()).not.toContain('秘书的建议');
    expect(requests('GET', '/api/review-advice')).toHaveLength(0);
  });

  it('发布途中碰到旧服务端，返回里没有目标：当作没有，数字照常', async () => {
    months[''] = december();
    await open('/review');
    expect(text()).toContain('安排 42 件，打勾 27 件');
    expect(text()).toContain(HINT);
  });

  it('点一个目标看详情，写着没做到和原因；返回还是那个月，结果是新的', async () => {
    months['2026-11'] = withGoals(november());
    await open('/settings', '/review?view=month&period=2026-11');
    await click(link(/每周跑步 2 次/));
    expect(path()).toBe('/task/33');
    expect(text()).toContain('没做到 · 加班太多');
    months['2026-11'] = withGoals(november(), [goal('33', '每周跑步 2 次', 2, '2026-11-20', 'achieved')], [1, 1, 0]);
    await click(button('返回'));
    expect(path()).toBe('/review?view=month&period=2026-11');
    expect(rows()).toEqual(['每周跑步 2 次月目标 · 到 11月20日']);
  });

  it('英文：目标、建议、聊天框都翻了，没有漏下的汉字；只有一个时用单数', async () => {
    setLang('en', true);
    months[''] = withGoals({ ...december(), postponed: [] }, [
      goal('31', 'Read 12 books', 1, '2026-12-31', 'ongoing'), goal('32', 'Write the report', 2, '2026-12-20', 'achieved'),
      goal('33', 'Run twice a week', 2, '2026-12-20', 'missed', 'too much overtime'), goal('34', 'Sort the photos', 3, '2026-12-25', 'unconfirmed'),
    ], [6, 1, 1]);
    advices['2026-12'] = { text: 'Move running to weekend mornings.', writtenAt: OLD.writtenAt, outdated: true };
    await open('/review');
    expect(text()).toContain('Goals this month · 1 of 6 achieved');
    expect(rows()).toEqual([
      'Read 12 booksYear goal · due Dec 31', 'Write the reportMonth goal · due Dec 20',
      'Run twice a weekMonth goal · due Dec 20 · too much overtime', 'Sort the photosWeek goal · due Dec 25',
      '2 more not listed', '1 goal needs your answer: mark it Achieved or Missed.',
    ]);
    expect(text()).toContain('The numbers have changed since this was written.');
    expect(button('Rewrite')).toBeTruthy();
    expect(screen.getByPlaceholderText('Tell your secretary about this month…')).toBeTruthy();
    expect(text()).not.toMatch(/[\u4e00-\u9fff]/);
  });
});

describe('秘书的建议', () => {
  let december12: Monthly;
  beforeEach(() => {
    december12 = withGoals(december());
    months = { '': december12, '2026-12': december12, '2026-11': noGoals(november()) };
  });
  const WRITE = '让秘书写几句', AGAIN = '重写', WRITING = '正在写…', OUTDATED = '写完以后数字变了，可以重写。';
  const FAILED = '这次没写出来，没有扣点。稍后再试', LOST = '建议取不到';
  const lines = () => [...document.querySelectorAll('.advice p')].map((x) => x.textContent);
  const asked = () => requests('GET', '/api/review-advice').length;
  const written = () => requests('POST', '/api/review-advice').map(([, init]) => JSON.parse(init.body));
  const reason = () => screen.queryByRole('alert')?.textContent;
  const intercept = (url: string, answer: () => Response | Promise<Response>) => { special = (to) => (to === url ? answer() : undefined); };

  it('Scenario 第一次写：先说明写什么、扣几点，点了才写；写的时候点不了；写好一条一段，按钮换成「重写」', async () => {
    const wait = held();
    write = () => wait.reply;
    await open('/review');
    expect(text()).toContain('看着这个月的数字和目标，写几条下个月怎么安排。');
    expect(text()).toContain('写一次通常扣 1 点，写好就存下来，再打开不扣点。');
    expect(written()).toEqual([]);
    await click(button(WRITE));
    expect(button(WRITING).disabled).toBe(true);
    await wait.done(save(OLD)('2026-12'));
    expect(written()).toEqual([{ period: '2026-12' }]);
    expect(lines()).toEqual(['早上的安排打勾了八成，重要的事放到早上。', '跑步先定每周 1 次。']);
    expect(button(AGAIN).disabled).toBe(false);
    expect(text()).toContain('写一次通常扣 1 点');
  });

  it('点的时候说明现在显示的是哪一份：没有显示着的不带；有就把它的 writtenAt 一字不差带回去', async () => {
    write = save({ ...NEW, writtenAt: '2026-12-27T10:05:00.5Z' });
    await open('/review');
    await click(button(WRITE));
    await click(button(AGAIN));
    expect(written()).toEqual([{ period: '2026-12' }, { period: '2026-12', seen: '2026-12-27T10:05:00.5Z' }]);
  });

  it('写好以后，点数和这个月的数字都重取', async () => {
    write = (month) => { balance = 0; december12.done = 28; return save(NEW)(month); };
    await open('/review');
    await click(button(WRITE));
    expect(text()).toContain('打勾 28 件');
    expect(text()).toContain('点数不足，点击充值继续使用');
    expect(lines()).toEqual([NEW.text]);
  });

  it('Scenario 再次打开：直接显示存着的那份，不用再写', async () => {
    advices['2026-12'] = OLD;
    await open('/review?view=month&period=2026-12');
    expect(lines()).toHaveLength(2);
    expect(text()).not.toContain(OUTDATED);
    expect(button(AGAIN)).toBeTruthy();
    expect(written()).toEqual([]);
  });

  it('Scenario 写完以后补了打勾：照常显示原来的，提示可以重写；重写了就换成新的，提示也没了', async () => {
    advices['2026-12'] = { ...OLD, outdated: true };
    await open('/review');
    expect(lines()).toEqual([...OLD.text.split('\n'), OUTDATED]);
    await click(button(AGAIN));
    expect(lines()).toEqual([NEW.text]);
  });

  it('还没取到时先不画这一块；没取到写原因和「重试」，不让写，数字和目标照常；重试取到了就有', async () => {
    const wait = held();
    intercept('/api/review-advice', () => wait.reply);
    await open('/review');
    expect(text()).toContain('64%');
    expect(text()).not.toContain('秘书的建议');
    await wait.done(json({ message: LOST }, 500));
    expect(text()).toContain(`秘书的建议${LOST}`);
    expect(text()).toContain('这个月的目标 · 达成 1 / 4');
    expect(screen.queryByRole('button', { name: WRITE })).toBeNull();
    special = () => undefined;
    advices['2026-12'] = OLD;
    await click(button('重试'));
    expect(lines()).toHaveLength(2);
    expect(text()).not.toContain(LOST);
  });

  it('发布途中碰到旧服务端，还没有建议的接口（404）：这一块先不画，不给看英文原话；之后取到了就有', async () => {
    intercept('/api/review-advice', () => json({ message: 'Cannot GET /review-advice?view=month&period=2026-12', error: 'Not Found', statusCode: 404 }, 404));
    await open('/review');
    expect(text()).toContain('64%');
    expect(text()).not.toContain('秘书的建议');
    expect(text()).not.toContain('Cannot');
    special = () => undefined;
    await comeBack();
    write = () => json({ message: 'Cannot POST /review-advice', error: 'Not Found', statusCode: 404 }, 404); // 新旧两台都在，点的时候又碰到旧的
    await click(button(WRITE));
    expect(reason()).toBe('操作失败，请稍后重试');
  });

  it('双击「重试」：第二下落在刚换上来的「让秘书写几句」上，不算，不会扣点', async () => {
    intercept('/api/review-advice', () => json({ message: LOST }, 500));
    await open('/review');
    special = () => undefined;
    await click(button('重试'));
    await act(async () => { fireEvent.click(button(WRITE), { detail: 2 }); });
    expect(written()).toEqual([]);
  });

  it('Scenario 余额不足时写建议：说明点数不够，能去充值；点数重取，数字、目标和原来那份照常；充值回来不再写着点数不足', async () => {
    advices['2026-12'] = OLD;
    write = () => { balance = 0; return json({ message: '点数不足，充值后再让秘书写', code: 'INSUFFICIENT_CREDITS' }, 402); };
    await open('/review');
    await click(button(AGAIN));
    expect(reason()).toBe('点数不足，充值后再让秘书写充值');
    for (const x of ['64%', '达成 1 / 4', '跑步先定每周 1 次', '点数不足，点击充值继续使用']) expect(text()).toContain(x);
    expect(button(AGAIN).disabled).toBe(false);
    await click(link(/^充值$/));
    expect(path()).toBe('/billing');
    balance = 500;
    await comeBack(); // 付完款回到这一页
    await click(button('返回'));
    expect(path()).toBe('/review');
    expect(reason()).toBeUndefined();
    expect(text()).not.toContain('点数不足');
    expect(lines()).toEqual(OLD.text.split('\n'));
  });

  describe.each<[string, () => Response, string]>([
    ['上一份还在写（409）', () => json({ message: '上一份还在写，过一会儿再来看' }, 409), '上一份还在写，过一会儿再来看'],
    ['没写出来（502）', () => json({ message: FAILED }, 502), FAILED],
    ['断网', offline, '网络连接失败，请检查网络后重试'],
  ])('没写成：%s', (_, fail, why) => {
    it('说明原因，原来那份还在，还能再点；安静地再取一次，没有新的就照旧', async () => {
      advices['2026-12'] = OLD;
      write = fail;
      await open('/review');
      const n = asked();
      await click(button(AGAIN));
      expect(reason()).toBe(why);
      expect(lines()).toEqual([...OLD.text.split('\n'), why]);
      expect(button(AGAIN).disabled).toBe(false);
      expect(asked()).toBe(n + 1);
    });
    it.each([['没写过', WRITE], ['写过', AGAIN]])('这个月%s，再取时有了新的：直接显示，不再写没写成的原因，点数也重取', async (_, name) => {
      if (name === AGAIN) advices['2026-12'] = OLD;
      write = () => { advices['2026-12'] = NEW; balance = 0; return fail(); }; // 其实写好了，也扣了点
      await open('/review');
      await click(button(name));
      expect(lines()).toEqual([NEW.text]);
      expect(reason()).toBeUndefined();
      expect(text()).toContain('点数不足，点击充值继续使用'); // 点数跟着重取了
    });
  });

  it('断网时再取也没取到：只写一次原因，原来那份还在；网好了人再回来，取到新的就换上，原因也没了', async () => {
    advices['2026-12'] = OLD;
    write = () => { special = offline; return offline(); };
    await open('/review');
    await click(button(AGAIN));
    expect(text().split('网络连接失败')).toHaveLength(2);
    expect(text()).toContain('跑步先定每周 1 次');
    special = () => undefined;
    advices['2026-12'] = NEW;
    await comeBack();
    expect(lines()).toEqual([NEW.text]);
  });

  it('写之前就发出的读取晚到，带回来的是旧的；写好以后再取又没取到：显示的一直是刚写好的', async () => {
    advices['2026-12'] = OLD;
    await open('/review');
    const early = held(), numbers = held();
    intercept('/api/review-advice', () => early.reply);
    await comeBack();
    intercept('/api/tasks/review', () => numbers.reply);
    await click(button(AGAIN));
    await early.done(json({ advice: OLD }));
    expect(lines()).toEqual([NEW.text]);
    intercept('/api/review-advice', () => json({ message: LOST }, 500));
    await numbers.done(json(december12));
    expect(lines()).toEqual([NEW.text]);
    // 再重写时带的是显示着的这份。带成取到的那份旧的，服务端会把同一份再给一遍，就重写不了了
    await click(button(AGAIN));
    expect(written().map((x) => x.seen)).toEqual([OLD.writtenAt, NEW.writtenAt]);
  });

  it('写的时候数字又变了：写好以后再取一次，提示可以重写', async () => {
    write = (month) => { advices[month] = { ...NEW, outdated: true }; return json({ advice: NEW }); };
    await open('/review');
    await click(button(WRITE));
    expect(lines()).toEqual([NEW.text, OUTDATED]);
  });

  it('在这里写过，又在手机上重写了一份：人回来看到的是后写的那份', async () => {
    write = save(OLD);
    await open('/review');
    await click(button(WRITE));
    advices['2026-12'] = NEW;
    await comeBack();
    expect(lines()).toEqual([NEW.text]);
  });

  it('复盘每重取一次，建议也安静地重取一次：数字变了就提示；没取到不写原因，原来那份还在', async () => {
    advices['2026-12'] = OLD;
    await open('/review');
    advices['2026-12'] = { ...OLD, outdated: true };
    await comeBack();
    expect(text()).toContain(OUTDATED);
    intercept('/api/review-advice', () => json({ message: LOST }, 500));
    await comeBack();
    expect(lines()).toHaveLength(3);
    expect(text()).not.toContain(LOST);
  });

  it('正在写的时候人回来了：数字照常重取，建议等写完再取', async () => {
    const wait = held();
    write = () => wait.reply;
    await open('/review');
    await click(button(WRITE));
    const n = asked();
    december12.done = 28;
    await comeBack();
    expect(text()).toContain('打勾 28 件');
    expect(asked()).toBe(n);
    expect(button(WRITING).disabled).toBe(true);
    await wait.done(save(NEW)('2026-12'));
    expect(asked()).toBe(n + 1);
    expect(lines()).toEqual([NEW.text]);
  });

  it('正在写就翻到上个月：那边不是「正在写」，晚到的结果也不显示在那边；翻回来就有', async () => {
    const wait = held();
    write = () => wait.reply;
    await open('/review?view=month&period=2026-12');
    await click(button(WRITE));
    await click(button('上个月'));
    expect(button(WRITE).disabled).toBe(false);
    await wait.done(save(NEW)('2026-12'));
    expect(text()).toContain('2026年11月');
    expect(text()).not.toContain(NEW.text);
    await click(button('下个月'));
    expect(lines()).toEqual([NEW.text]);
  });

  it('Scenario 没等写完就离开：翻去上个月再回来又点了一次，显示已经写好的那一份，没有再写', async () => {
    const wait = held();
    write = () => wait.reply;
    await open('/review?view=month&period=2026-12');
    await click(button(WRITE));
    await click(button('上个月'));
    await click(button('下个月'));
    advices['2026-12'] = OLD; // 服务端写好了，第一次的回应还在路上
    const again = vi.fn(save(NEW));
    write = again;
    await click(button(WRITE));
    expect(written()).toEqual([{ period: '2026-12' }, { period: '2026-12' }]);
    expect(lines()).toEqual(OLD.text.split('\n'));
    expect(again).not.toHaveBeenCalled();
  });

  it('断网那次服务端还没写完：再点说还在写；再点时写好了，直接显示那一份、收起原因、重取点数，没有再写', async () => {
    advices['2026-12'] = OLD;
    write = offline;
    await open('/review');
    await click(button(AGAIN));
    expect(reason()).toContain('网络连接失败');
    write = () => json({ message: '上一份还在写，过一会儿再来看' }, 409);
    await click(button(AGAIN));
    expect(reason()).toBe('上一份还在写，过一会儿再来看');
    advices['2026-12'] = NEW;
    balance = 0;
    const again = vi.fn(save(NEW));
    write = again;
    await click(button(AGAIN));
    expect(lines()).toEqual([NEW.text]);
    expect(reason()).toBeUndefined();
    expect(text()).toContain('点数不足，点击充值继续使用');
    expect(written()).toEqual(Array(3).fill({ period: '2026-12', seen: OLD.writtenAt }));
    expect(again).not.toHaveBeenCalled();
  });

  it('没写成就翻到上个月：原因不带过去', async () => {
    write = () => json({ message: FAILED }, 502);
    await open('/review?view=month&period=2026-12');
    await click(button(WRITE));
    expect(reason()).toBe(FAILED);
    await click(button('上个月'));
    expect(button(WRITE)).toBeTruthy();
    expect(reason()).toBeUndefined();
  });

  it('月底零点前打开、零点后才让秘书写：写好的还看得到，不跳到下个月', async () => {
    await open('/review');
    newYear();
    await click(button(WRITE));
    expect(written()).toEqual([{ period: '2026-12' }]);
    expect(text()).toContain('2026年12月');
    expect(lines()).toEqual([NEW.text]);
  });

  it.each([
    ['写完', '点数是新的', () => save(NEW)('2026-12'), '127 点'], ['说没写出来', '不再去取建议', () => json({ message: FAILED }, 502), '128 点'],
  ])('写到一半去了设置页，之后才%s：不出错，%s', async (_, __, answer, points) => {
    const errors = vi.spyOn(console, 'error');
    const wait = held();
    write = () => wait.reply;
    await open('/settings', '/review');
    await click(button(WRITE));
    await click(button('返回'));
    const n = asked();
    balance = 127;
    await wait.done(answer());
    expect(screen.getByText(points)).toBeTruthy();
    expect(asked()).toBe(n);
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });
});

describe('复盘页的聊天框', () => {
  beforeEach(() => {
    months[''] = months['2026-12'] = withGoals(december());
    months['2026-11'] = withGoals(november());
  });
  const box = () => document.querySelector('.composer textarea') as HTMLTextAreaElement;
  const msgs = () => document.querySelector('.msgs');
  const type = (words: string) => fireEvent.change(box(), { target: { value: words } });
  const say = async (words: string) => { type(words); await click(button('发送')); };
  const sent = () => {
    const { content, context, entry } = JSON.parse(requests('POST', '/api/chat/messages').at(-1)![1].body);
    return { content, context, entry };
  };

  it('打开复盘页：聊天框收着，不冒出问候和每日卡片；展开看得到以前的对话。之后回主页照常问候', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 27, 8));
    me.morningGreetingTime = '07:00:00';
    await open('/', '/review');
    expect(msgs()).toBeNull();
    expect(box().placeholder).toBe('跟秘书说说这个月…');
    await click(button('展开对话'));
    expect(msgs()!.textContent).toContain('早就说过的');
    expect(text()).not.toContain('早上好');
    expect(requests('GET', '/api/plugins/daily-cards')).toHaveLength(0);
    await click(button('返回'));
    expect(document.body.textContent).toContain('早上好');
  });

  it('Scenario 翻到上个月再说：带上正在看的 2026-11；对话在上面展开，回完重取的还是这个月', async () => {
    await open('/review');
    await click(button('上个月'));
    reply = () => { months['2026-11'] = withGoals(november(), goals(), [4, 2, 1]); return answered(); };
    await say('读书那个达成了');
    expect(sent()).toEqual({ content: '读书那个达成了', context: { type: 'review', period: '2026-11' }, entry: 'review_inline' });
    expect(msgs()!.textContent).toContain('读书那个达成了');
    expect(path()).toBe('/review?view=month&period=2026-11');
    expect(text()).toContain('达成 2 / 4');
  });

  it('Scenario 说完看到变化：还停在这个月，那个目标变成没做到、写出原因，不用离开页面', async () => {
    await open('/review');
    expect(open1('整理家里的照片').getAttribute('aria-pressed')).toBe('true');
    reply = () => {
      months[''] = months['2026-12'] = withGoals(december(), [...goals().slice(0, 3), goal('34', '整理家里的照片', 2, '2026-12-25', 'missed', '一直没空')], [4, 1, 0]);
      return answered();
    };
    await say('照片没整理完，一直没空');
    expect(sent().context).toEqual({ type: 'review', period: '2026-12' });
    expect(link(/整理家里的照片/).textContent).toBe('整理家里的照片月目标 · 到 12月25日 · 一直没空');
    expect(pressed('整理家里的照片')).toEqual(['false', 'true']);
    expect(text()).not.toContain('个还没确认');
    expect(text()).toContain('2026年12月');
  });

  it('月底零点前打开、零点后才说：还停在原来那个月，看得到变化；人再回来也是，这时能翻到新的一个月', async () => {
    await open('/review');
    reply = () => { newYear(); months['2026-12'].goalCounts = { total: 4, achieved: 2, unconfirmed: 0 }; return answered(); };
    await say('照片整理完了');
    expect(text()).toContain('2026年12月');
    expect(text()).toContain('达成 2 / 4');
    await comeBack();
    expect(text()).toContain('2026年12月');
    await click(button('下个月'));
    expect(text()).toContain('2027年1月');
  });

  it('月底零点前没写月份打开，进目标详情、过了零点再返回：还是原来那个月，刷新也是；地址没变，返回一次就回设置页', async () => {
    await open('/settings', '/review');
    newYear();
    await click(link(/每周跑步 2 次/));
    await click(button('返回'));
    expect([path(), text().includes('2026年12月')]).toEqual(['/review', true]);
    cleanup();
    await open('/settings', here); // 刷新：这条历史还是原来那条
    expect([path(), text().includes('2026年12月')]).toEqual(['/review', true]);
    await click(button('返回'));
    expect(path()).toBe('/settings');
    await click(link(/^目标与复盘/)); // 重新进来，看的是新的一个月
    expect(text()).toContain('2027年1月');
  });

  it('直接打开复盘，看一个目标再回来，返回还是去设置页', async () => {
    await open('/review');
    await click(link(/每周跑步 2 次/));
    await click(button('返回'));
    await click(button('返回'));
    expect(path()).toBe('/settings');
  });

  it('回复结束以后没取到：数字、目标和建议都还是原来的', async () => {
    advices['2026-12'] = OLD;
    await open('/review');
    reply = () => { broken = true; return answered(); };
    await say('读书达成了');
    for (const x of ['64%', '达成 1 / 4', '跑步先定每周 1 次']) expect(text()).toContain(x);
  });

  it('Scenario 加载失败时：聊天框还在，能说；地址里写着月份就带上，没写就不带，都算在复盘页说的', async () => {
    broken = true;
    await open('/review?view=month&period=2026-11');
    expect(text()).toContain('服务器开小差了');
    await say('读书达成了');
    expect(sent()).toEqual({ content: '读书达成了', context: { type: 'review', period: '2026-11' }, entry: 'review_inline' });
    cleanup();
    await open('/review');
    await say('读书达成了');
    expect(sent()).toEqual({ content: '读书达成了', context: undefined, entry: 'review_inline' });
  });

  it('翻月还没取回来就说：带的是要去的那个月', async () => {
    await open('/review');
    special = (to) => (to === '/api/tasks/review' ? new Promise(() => {}) : undefined);
    await click(button('上个月'));
    await say('读书达成了');
    expect(sent().context).toEqual({ type: 'review', period: '2026-11' });
  });

  it('打到一半的字翻月以后还在；它是这一页自己的，主页上没有', async () => {
    await open('/', '/review');
    type('写到一半');
    await click(button('上个月'));
    expect(box().value).toBe('写到一半');
    await click(button('返回'));
    expect(box().value).toBe('');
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

describe('按周、月、季、年', () => {
  const week = (more: Record<string, unknown> = {}): Monthly => noGoals({
    ...december(), view: 'week', period: '2026W53', start: '2026-12-28', end: '2027-01-03', previous: '2026W52', next: null, ...more,
  });
  const quarter = (): Monthly => withGoals({ ...december(), view: 'quarter', period: '2026-Q4', start: '2026-10-01', end: '2026-12-31', previous: null });
  const year = (): Monthly => withGoals({ ...december(), view: 'year', period: '2026', start: '2026-01-01', end: '2026-12-31', previous: null });
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 31, 8));
    months = {
      '': withGoals(december()), '2026-12': withGoals(december()), week: week(), '2026W53': week(),
      '2026W52': week({ period: '2026W52', start: '2026-12-21', end: '2026-12-27', previous: null, next: '2026W53' }),
      quarter: quarter(), '2026-Q4': quarter(), year: year(), '2026': year(),
    };
  });
  const views = () => ['周', '月', '季', '年'].map((x) => button(x).getAttribute('aria-pressed'));
  const title = () => document.querySelector('.review h2')!.textContent;
  const asked = () => fetchMock.mock.calls.map(([url]) => url).filter((url) => url.startsWith('/api/tasks/review'));

  it('Scenario 按周看再刷新：切换后是那种的当前这一期，翻页后地址里写着，刷新还在', async () => {
    await open('/settings', '/review');
    expect(views()).toEqual(['false', 'true', 'false', 'false']);
    await click(button('周'));
    expect(path()).toBe('/review?view=week');
    expect(views()).toEqual(['true', 'false', 'false', 'false']);
    expect(title()).toBe('12月28日 – 1月3日');
    expect(screen.getByPlaceholderText('跟秘书说说这周…')).toBeTruthy();
    await click(button('上一周'));
    expect(path()).toBe('/review?view=week&period=2026W52');
    expect(title()).toBe('12月21日 – 12月27日');
    cleanup();
    await open('/settings', '/review?view=week&period=2026W52');
    expect(title()).toBe('12月21日 – 12月27日');
    expect(views()).toEqual(['true', 'false', 'false', 'false']);
    await click(button('下一周'));
    await click(button('返回'));
    expect(path()).toBe('/settings');
  });

  it('季、年的标题、目标那一块和聊天框提示跟着走', async () => {
    await open('/review');
    expect(title()).toBe('2026年12月');
    await click(button('季'));
    expect([title(), text().includes('这一季的目标 · 达成 1 / 4')]).toEqual(['2026年第4季度', true]);
    expect(screen.getByPlaceholderText('跟秘书说说这一季…')).toBeTruthy();
    await click(button('年'));
    expect([title(), text().includes('这一年的目标 · 达成 1 / 4')]).toEqual(['2026年', true]);
    expect(screen.getByPlaceholderText('跟秘书说说今年…')).toBeTruthy();
    await click(button('周'));
    expect(text()).toContain('这周还没有定目标');
    await click(button('月'));
    expect(path()).toBe('/review?view=month');
    expect(title()).toBe('2026年12月');
  });

  it('切换后没写周期打开的，进详情、过了这一期再返回还在那一周', async () => {
    months.week = months['2026W53'] = withGoals(week(), goals().slice(0, 1), [1, 0, 0]);
    await open('/settings', '/review');
    await click(button('周'));
    months.week = week({ period: '2027W01', start: '2027-01-04', end: '2027-01-10' });
    await click(link(/读完 12 本书/));
    await click(button('返回'));
    expect([path(), title()]).toEqual(['/review?view=week', '12月28日 – 1月3日']);
  });

  it('旧的 ?month= 不认：看当月', async () => {
    await open('/review?month=2026-11');
    expect(asked()).toEqual(['/api/tasks/review']);
    expect(title()).toBe('2026年12月');
  });

  it('取到之前写着要去的那一期', async () => {
    special = (to) => (to === '/api/tasks/review' ? new Promise(() => {}) : undefined);
    for (const [at, expected] of [
      ['view=week&period=2026W53', '12月28日 – 1月3日'], ['view=week&period=2027W01', '2027年1月4日 – 2027年1月10日'],
      ['view=quarter&period=2026-Q4', '2026年第4季度'], ['view=year&period=2026', '2026年'],
    ]) {
      await open(`/review?${at}`);
      expect(title()).toBe(expected);
      cleanup();
    }
  });

  it('周标题：不是今年的周两头都带年份', async () => {
    months['2025W02'] = week({ period: '2025W02' });
    await open('/review?view=week&period=2025W02');
    expect(title()).toBe('2025年1月6日 – 2025年1月12日');
    cleanup();
    vi.setSystemTime(new Date(2027, 0, 5, 8));
    await open('/review?view=week&period=2026W53');
    expect(title()).toBe('2026年12月28日 – 2027年1月3日');
  });

  it.each(['view=week&period=2025W53', 'view=year&period=1800', 'view=year&period=0000'])('地址里的周期服务端不认（%s）：当没写，回到当月', async (at) => {
    const bad = at.split('period=')[1];
    const before = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
      url === `/api/tasks/review?period=${bad}` ? json({ message: '时间段写错了' }, 400) : before(url, init));
    await open('/settings', `/review?${at}`);
    expect(path()).toBe('/review');
    expect([title(), text().includes('64%'), text().includes('时间段写错了')]).toEqual(['2026年12月', true, false]);
    await click(button('返回'));
    expect(path()).toBe('/settings');
  });

  it('英文：切换、标题、各组和按钮', async () => {
    setLang('en', true);
    months.quarter = {
      ...quarter(), postponed: [], goals: [goal('31', 'Read 12 books', 5, '2026-12-31', 'ongoing')], goalCounts: { total: 1, achieved: 0, unconfirmed: 0 },
      overdueGoals: [goal('37', 'Sort photos', 5, '2026-09-30', 'unconfirmed')], overdueCount: 1,
      laterGoals: [goal('38', 'Learn to swim', 5, '2027-03-31', 'ongoing')], laterCount: 1,
    };
    months[''] = { ...months[''], postponed: [] };
    await open('/review');
    await click(button('Quarter'));
    expect(title()).toBe('Q4 2026');
    expect(text()).toContain('So far this quarter');
    for (const x of ['Past due, not confirmed', 'Goals this quarter · 0 of 1 achieved', 'Due later', 'Quarter goal', 'Achieved', 'Missed']) expect(text()).toContain(x);
    expect(screen.getByPlaceholderText('Tell your secretary about this quarter…')).toBeTruthy();
    expect(text()).not.toMatch(/[\u4e00-\u9fff]/);
  });

  it('之前到期、这一期、以后到期依次排；空的组不显示；没列出的写个数；不拆的写明', async () => {
    months[''] = {
      ...withGoals(december(), [{ ...goal('31', '减重 2 公斤', 2, '2026-12-31', 'ongoing'), split: false }], [1, 0, 0]),
      overdueGoals: [goal('37', '整理照片', 2, '2026-11-30', 'unconfirmed')], overdueCount: 3,
      laterGoals: [goal('38', '开始学游泳', 2, '2027-01-31', 'ongoing')], laterCount: 1,
    };
    await open('/review');
    const at = ['之前到期还没确认', '整理照片', '还有 2 个没有列出来', '这个月的目标 · 达成 0 / 1', '减重 2 公斤月目标 · 到 12月31日 · 不拆任务', '以后到期', '开始学游泳'].map((x) => text().indexOf(x));
    expect(at).not.toContain(-1);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    cleanup();
    months[''] = withGoals(december());
    await open('/review');
    expect(text()).not.toContain('之前到期还没确认');
    expect(text()).not.toContain('以后到期');
  });

  it('只有之前到期的目标：不说没有可以复盘的', async () => {
    months[''] = { ...noGoals(noTasks(december())), overdueGoals: [goal('37', '整理照片', 2, '2026-11-30', 'unconfirmed')], overdueCount: 1 };
    await open('/review');
    expect(text()).toContain('整理照片');
    expect(text()).not.toContain('没有可以复盘的任务');
  });
});

describe('在页面上记结果', () => {
  const patches = () => requests('PATCH', '/api/tasks/34/outcome').map(([, init]) => JSON.parse(init.body));
  let outcome: string, note: string | null, practices: number, fail: boolean;
  const month = () => withGoals(december(), [{ ...goal('34', '整理家里的照片', 2, '2026-12-25', outcome, note), practices }], [1, outcome === 'achieved' ? 1 : 0, 0]);
  beforeEach(() => {
    outcome = 'unconfirmed'; note = null; practices = 0; fail = false;
    const base = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
      if (url === '/api/tasks/34/outcome') {
        if (fail) return json({ message: '这次没记上' }, 500);
        const body = JSON.parse(init.body as string);
        outcome = body.status === 2 ? 'achieved' : body.status === 4 ? 'missed' : 'unconfirmed';
        note = body.status !== 4 ? null : body.note === undefined ? note : body.note || null;
        months[''] = months['2026-12'] = month();
        return json({ success: true });
      }
      return base(url, init);
    });
    months[''] = months['2026-12'] = month();
  });
  const mark = (name: string) => click(marks('整理家里的照片').getByRole('button', { name }));
  const why = () => screen.queryByRole('textbox', { name: '原因（可不写）' }) as HTMLInputElement | null;

  it('Scenario 在页面上标达成、点错了：个数立即更新；点当前的不发请求，点「还没确认」改回去', async () => {
    await open('/review');
    await mark('达成了');
    expect(patches()).toEqual([{ status: 2 }]);
    expect(text()).toContain('达成 1 / 1');
    expect(pressed('整理家里的照片')).toEqual(['true', 'false']);
    await mark('达成了');
    expect(patches()).toEqual([{ status: 2 }]);
    await mark('还没确认');
    expect(patches()).toEqual([{ status: 2 }, { status: 1 }]);
    expect(pressed('整理家里的照片')).toEqual(['false', 'false']);
    expect(text()).toContain('还没确认');
  });

  it('没做到：出现原因框，保存带上原因，清空再保存就没了', async () => {
    await open('/review');
    expect(why()).toBeNull();
    await mark('没做到');
    expect(patches()).toEqual([{ status: 4 }]);
    fireEvent.change(why()!, { target: { value: ' 一直没空 ' } });
    await click(button('保存'));
    expect(patches()[1]).toEqual({ status: 4, note: '一直没空' });
    expect(why()!.value).toBe('一直没空');
    fireEvent.change(why()!, { target: { value: '' } });
    await click(button('保存'));
    expect(patches()[2]).toEqual({ status: 4, note: '' });
    expect(why()!.value).toBe('');
    await mark('没做到');
    expect(patches()).toHaveLength(3);
    await mark('还没确认');
    expect(patches()[3]).toEqual({ status: 1 });
    expect(why()).toBeNull();
  });

  it('会一起删掉练习的：先写明几次、确认了才记', async () => {
    practices = 3;
    months[''] = month();
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    await open('/review');
    await mark('没做到');
    expect(confirm).toHaveBeenCalledWith('记成「没做到」会一起删掉还没练的 3 次练习，确定吗？');
    expect(patches()).toEqual([]);
    confirm.mockReturnValue(true);
    await mark('没做到');
    expect(patches()).toEqual([{ status: 4 }]);
  });

  it('Scenario 失败：写原因，选中状态不变', async () => {
    await open('/review');
    fail = true;
    await mark('达成了');
    expect(screen.getByRole('alert').textContent).toBe('这次没记上');
    expect(pressed('整理家里的照片')).toEqual(['false', 'false']);
    fail = false;
    await mark('达成了');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(pressed('整理家里的照片')).toEqual(['true', 'false']);
  });

  describe('之前到期还没确认的，标完先留在原处', () => {
    const rows: Record<string, string> = { '37': '整理照片', '34': '整理家里的照片', '39': '清书架' };
    let marked: Set<string>;
    const at = (id: string) => goal(id, rows[id], 2, '2026-11-30', 'unconfirmed');
    const current = () => {
      const left = Object.keys({ '34': 0, '37': 0, '39': 0 }).filter((id) => !marked.has(id)).map(at);
      return { ...noGoals(noTasks(december())), overdueGoals: left, overdueCount: left.length };
    };
    beforeEach(() => {
      marked = new Set();
      months[''] = months['2026-12'] = current();
      months['2026-11'] = noGoals(november());
      const before = fetchMock.getMockImplementation()!;
      fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
        const id = /^\/api\/tasks\/(\d+)\/outcome$/.exec(url)?.[1];
        if (!id) return before(url, init);
        if (fail) return json({ message: '这次没记上' }, 500);
        if (JSON.parse(init.body as string).status === 1) marked.delete(id);
        else marked.add(id);
        months[''] = months['2026-12'] = current();
        return json({ success: true });
      });
    });
    const titles = () => [...document.querySelectorAll('.goals a .grow')].map((x) => x.firstChild!.textContent);

    it('没做到：还在原来的位置，能填原因、能撤回', async () => {
      await open('/review');
      expect(titles()).toEqual(['整理家里的照片', '整理照片', '清书架']);
      await click(marks('整理照片').getByRole('button', { name: '没做到' }));
      expect(titles()).toEqual(['整理家里的照片', '整理照片', '清书架']);
      expect(pressed('整理照片')).toEqual(['false', 'true']);
      fireEvent.change(why()!, { target: { value: '没空' } });
      await click(button('保存'));
      expect(requests('PATCH', '/api/tasks/37/outcome').map(([, init]) => JSON.parse(init.body))).toEqual([{ status: 4 }, { status: 4, note: '没空' }]);
      expect(why()!.value).toBe('没空');
      expect(link(/整理照片/).textContent).toContain('没空');
      await click(marks('整理照片').getByRole('button', { name: '还没确认' }));
      expect(pressed('整理照片')).toEqual(['false', 'false']);
      expect(titles()).toEqual(['整理家里的照片', '整理照片', '清书架']);
    });

    it('全标完了也还在，不说没有可以复盘的；翻页再回来就不留了', async () => {
      await open('/review');
      for (const title of Object.values(rows)) await click(marks(title).getByRole('button', { name: '达成了' }));
      expect(titles()).toEqual(['整理家里的照片', '整理照片', '清书架']);
      expect(pressed('清书架')).toEqual(['true', 'false']);
      expect(text()).not.toContain('没有可以复盘的任务');
      expect(text()).not.toContain('没有列出来');
      await click(button('上个月'));
      await click(button('下个月'));
      expect(titles()).toEqual([]);
    });

    it('没记上的不留新结果', async () => {
      await open('/review');
      fail = true;
      await click(marks('整理照片').getByRole('button', { name: '达成了' }));
      expect(pressed('整理照片')).toEqual(['false', 'false']);
    });
  });

  it('存的途中翻了页：存完重取正在看的那一期', async () => {
    months['2026-11'] = withGoals(november());
    const wait = held(), before = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => (url === '/api/tasks/34/outcome' ? wait.reply : before(url, init)));
    await open('/review');
    await mark('达成了');
    await click(button('上个月'));
    months['2026-11'] = withGoals(november(), goals(), [4, 3, 0]);
    await wait.done(json({ success: true }));
    expect(text()).toContain('达成 3 / 4');
  });

  it('双击不会记了又撤', async () => {
    await open('/review');
    const achieved = marks('整理家里的照片').getByRole('button', { name: '达成了' });
    await click(achieved);
    await act(async () => { fireEvent.click(achieved, { detail: 2 }); });
    await flush();
    expect(patches()).toEqual([{ status: 2 }]);
  });
});

describe('任务详情里的目标', () => {
  const base = { description: null, startTime: null, endTime: null, estimatedDurationMin: null, ancestors: [], outcomeNote: null };
  let daily: Record<string, unknown>, target: Record<string, unknown>, fail: boolean;
  const sent = (at: string) => requests('PATCH', at).map(([, init]) => JSON.parse(init.body));
  beforeEach(() => {
    fail = false;
    daily = {
      ...base, id: '50', level: 4, title: '周六爬山', periodStart: '2026-12-31', periodEnd: '2026-12-31', status: 1, parentId: null, goals: [],
      goalOptions: [{ id: '60', title: '减重 2 公斤', level: 2 }, { id: '61', title: '考下驾照', level: 5 }],
    };
    target = {
      ...base, id: '60', level: 2, title: '减重 2 公斤', periodStart: '2026-12-01', periodEnd: '2026-12-31', status: 1, parentId: null,
      split: false, outcome: 'ongoing', practices: 0,
      linked: { total: 2, done: 1, tasks: [{ id: '50', title: '周六爬山', periodStart: '2026-12-31', status: 1 }, { id: '51', title: '晨跑', periodStart: '2026-12-28', status: 2 }] },
    };
    const before = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
      if (init.method === 'PATCH' && fail) return json({ message: '这次没记上' }, 500);
      if (url === '/api/tasks/50/goals') {
        const { add, remove } = JSON.parse(init.body as string), options = daily.goalOptions as { id: string }[];
        const kept = (daily.goals as { id: string }[]).filter((x) => !remove.includes(x.id));
        daily = { ...daily, goals: [...kept, ...options.filter((x) => add.includes(x.id)).map((x) => ({ ...x, from: 'link' }))] };
        return json({ success: true });
      }
      if (url === '/api/tasks/60/outcome') {
        const { status } = JSON.parse(init.body as string);
        target = { ...target, status, outcome: status === 2 ? 'achieved' : 'ongoing' };
        return json({ success: true });
      }
      if (url === '/api/tasks/50') return json(daily);
      if (url === '/api/tasks/60') return json(target);
      return before(url, init);
    });
  });
  const row = () => document.querySelector('.goalrow')!;
  const listed = () => [...row().querySelectorAll('li')].map((x) => x.textContent);
  const edit = () => screen.queryByRole('button', { name: '改' });
  const box = (name: RegExp) => screen.getByRole('checkbox', { name }) as HTMLInputElement;
  const save = () => button('保存');
  const ten = (n: number) => Array.from({ length: n }, (_, i) => ({ id: String(70 + i), title: `目标${i}`, level: 2 }));
  const week = { id: '62', title: '每周运动 3 次', level: 3 };

  describe('目标算在哪个更大的目标里', () => {
    const year = { id: '70', title: '身体好一点', level: 1 };
    const quarter = { id: '61', title: '减重', level: 5, outcome: 'achieved' };
    const radio = (name: RegExp) => screen.getByRole('radio', { name }) as HTMLInputElement;
    const radios = () => screen.getAllByRole('radio').map((x) => [x.closest('label')!.textContent, (x as HTMLInputElement).checked]);
    beforeEach(() => {
      target = { ...target, upperGoal: null, upperOptions: [year, quarter] };
      const before = fetchMock.getMockImplementation()!;
      fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
        if (url === '/api/tasks/60/goals' && !fail) {
          const { add, remove } = JSON.parse(init.body as string), options = target.upperOptions as { id: string }[];
          const was = target.upperGoal as { id: string } | null;
          target = { ...target, upperGoal: options.find((x) => x.id === add[0]) ?? (was && remove.includes(was.id) ? null : was) };
          return json({ success: true });
        }
        return before(url, init);
      });
    });

    it('写现在算在哪个：名字点得进去，后面带层级', async () => {
      target = { ...target, upperGoal: quarter };
      await open('/task/60');
      expect(row().textContent).toBe('算在哪个更大的目标里改减重 · 季目标 · 达成了');
      expect(link(/^减重$/).getAttribute('href')).toBe('/task/61');
    });

    it('没挂：写「没有」；点开单选一个，保存只发加上的', async () => {
      await open('/task/60');
      expect(row().textContent).toBe('算在哪个更大的目标里改没有');
      await click(edit()!);
      const group = screen.getByRole('group', { name: '选一个更大的目标' });
      expect(group.textContent).toContain('只列级别更大、日期包含它到期那天的目标');
      expect(radios()).toEqual([['不算在任何目标里', true], ['身体好一点年目标', false], ['减重季目标 · 达成了', false]]);
      expect(document.activeElement).toBe(radio(/不算在任何目标里/));
      await click(radio(/身体好一点/));
      expect(sent('/api/tasks/60/goals')).toEqual([]);
      await click(save());
      expect(sent('/api/tasks/60/goals')).toEqual([{ add: ['70'], remove: [] }]);
      expect(link(/身体好一点/)).toBeTruthy();
      expect(screen.queryByRole('radio', { name: /减重/ })).toBeNull();
      expect(document.activeElement).toBe(edit());
    });

    it('换一个只发加上的；清掉只发去掉的', async () => {
      target = { ...target, upperGoal: quarter };
      await open('/task/60');
      await click(edit()!);
      expect(radio(/减重/).checked).toBe(true);
      await click(radio(/身体好一点/));
      await click(save());
      await click(edit()!);
      await click(radio(/不算在任何目标里/));
      await click(save());
      expect(sent('/api/tasks/60/goals')).toEqual([{ add: ['70'], remove: [] }, { add: [], remove: ['70'] }]);
      expect(row().textContent).toContain('没有');
    });

    it('没改就保存、取消、按 Esc：都不发请求', async () => {
      await open('/task/60');
      await click(edit()!);
      await click(save());
      await click(edit()!);
      await click(radio(/减重/));
      await click(button('取消'));
      await click(edit()!);
      expect(radio(/不算在任何目标里/).checked).toBe(true);
      await act(async () => { fireEvent.keyDown(radio(/减重/), { key: 'Escape' }); });
      expect(screen.queryByRole('radio', { name: /减重/ })).toBeNull();
      expect(sent('/api/tasks/60/goals')).toEqual([]);
    });

    it('保存没成功：写服务端的原因，单子还开着、选的还在', async () => {
      fail = true;
      await open('/task/60');
      await click(edit()!);
      await click(radio(/减重/));
      await click(save());
      expect(screen.getByRole('alert').textContent).toBe('这次没记上');
      expect(radio(/减重/).checked).toBe(true);
    });

    it('没有可选的、也没挂：写原因，没有「改」', async () => {
      target = { ...target, upperOptions: [] };
      await open('/task/60');
      expect(row().textContent).toBe('算在哪个更大的目标里没有可以选的更大目标');
      expect(edit()).toBeNull();
    });

    it('旧服务端没有这一项：不显示', async () => {
      const { upperGoal: _, upperOptions: __, ...old } = target;
      target = old;
      await open('/task/60');
      expect(document.querySelector('.goalrow')).toBeNull();
    });

    it('英文', async () => {
      setLang('en', true);
      me = { ...me, language: 'en' };
      await open('/task/60');
      expect(row().textContent).toBe('Part of a larger goalChangeNone');
      await click(button('Change'));
      expect(screen.getByRole('group', { name: 'Pick a larger goal' }).textContent)
        .toContain('Only larger goals whose dates include this goal\'s due date are listed');
      expect(radio(/Not part of any goal/).checked).toBe(true);
    });
  });

  it('逐行列出算在的全部目标：拆出来的写明，标过结果的写结果', async () => {
    daily = { ...daily, goals: [{ ...week, from: 'split' }, { id: '60', title: '减重 2 公斤', level: 2, outcome: 'achieved', from: 'link' }] };
    await open('/task/50');
    expect(listed()).toEqual(['每周运动 3 次 · 周目标 · 从它拆出来的', '减重 2 公斤 · 月目标 · 达成了']);
    expect(screen.queryByRole('checkbox', { name: /减重/ })).toBeNull();
  });

  it('一个都没有：写明，可以点「改」', async () => {
    await open('/task/50');
    expect(row().textContent).toContain('还没算在任何目标里');
    expect(edit()).toBeTruthy();
  });

  it('Scenario 详情页选：勾两个保存，只发加上的；再改只发变化的', async () => {
    await open('/task/50');
    await click(edit()!);
    expect(screen.getByRole('group', { name: '选目标（最多 10 个）' }).textContent).toContain('只列包含这一天的目标，别的目标跟秘书说。');
    await click(box(/减重 2 公斤/));
    await click(box(/考下驾照/));
    expect(sent('/api/tasks/50/goals')).toEqual([]);
    await click(save());
    expect(listed()).toEqual(['减重 2 公斤 · 月目标', '考下驾照 · 季目标']);
    expect(screen.queryByRole('checkbox', { name: /减重/ })).toBeNull();
    expect(document.activeElement).toBe(edit());
    await click(edit()!);
    await click(box(/减重 2 公斤/));
    await click(save());
    expect(sent('/api/tasks/50/goals')).toEqual([{ add: ['60', '61'], remove: [] }, { add: [], remove: ['60'] }]);
    expect(listed()).toEqual(['考下驾照 · 季目标']);
  });

  it('没有变化点保存、勾了又去掉、取消、按 Esc：都不发请求', async () => {
    await open('/task/50');
    await click(edit()!);
    await click(box(/减重/));
    await click(box(/减重/));
    await click(save());
    await click(edit()!);
    await click(box(/减重/));
    await click(button('取消'));
    await click(edit()!);
    expect(box(/减重/).checked).toBe(false);
    await act(async () => { fireEvent.keyDown(box(/减重/), { key: 'Escape' }); });
    expect(screen.queryByRole('checkbox', { name: /减重/ })).toBeNull();
    expect(sent('/api/tasks/50/goals')).toEqual([]);
  });

  it('拆出来的目标默认勾着，能去掉', async () => {
    daily = { ...daily, parentId: '62', goals: [{ ...week, from: 'split' }], goalOptions: [week] };
    await open('/task/50');
    await click(edit()!);
    expect(box(/每周运动/).checked).toBe(true);
    expect(box(/每周运动/).closest('label')!.textContent).toBe('每周运动 3 次周目标 · 从它拆出来的');
    await click(box(/每周运动/));
    await click(save());
    expect(sent('/api/tasks/50/goals')).toEqual([{ add: [], remove: ['62'] }]);
  });

  it('照计划排的练习：排它的目标勾着、不能去掉，写原因', async () => {
    daily = { ...daily, goals: [{ ...week, from: 'split', locked: true }], goalOptions: [week] };
    await open('/task/50');
    await click(edit()!);
    expect([box(/每周运动/).checked, box(/每周运动/).disabled]).toEqual([true, true]);
    const why = document.getElementById(box(/每周运动/).getAttribute('aria-describedby')!)!;
    expect(why.textContent).toBe('这是照计划排的练习，排它的目标不能去掉。');
  });

  it('超过 10 个：写原因，不能保存；去掉一个就能存', async () => {
    daily = { ...daily, goalOptions: ten(11) };
    await open('/task/50');
    await click(edit()!);
    for (let i = 0; i < 10; i++) await click(box(new RegExp(`目标${i}月`)));
    expect(screen.queryByRole('alert')).toBeNull();
    await click(box(/目标10/));
    expect(screen.getByRole('alert').textContent).toBe('最多 10 个，现在勾了 11 个。去掉几个再保存。');
    expect(save().disabled).toBe(true);
    await click(box(/目标10/));
    expect(save().disabled).toBe(false);
  });

  it('保存没成功：写原因，单子还开着、勾的还在', async () => {
    fail = true;
    await open('/task/50');
    await click(edit()!);
    await click(box(/考下驾照/));
    await click(save());
    expect(screen.getByRole('alert').textContent).toBe('这次没记上');
    expect(box(/考下驾照/).checked).toBe(true);
    fail = false;
    await click(save());
    expect(listed()).toEqual(['考下驾照 · 季目标']);
  });

  it('开着单子时别处加了一个：显示成勾着，保存不会把它去掉', async () => {
    await open('/task/50');
    await click(edit()!);
    await click(box(/考下驾照/));
    daily = { ...daily, goals: [{ id: '60', title: '减重 2 公斤', level: 2, from: 'link' }] };
    await click(screen.getAllByRole('checkbox')[0]); // 打勾会重取详情
    expect(box(/减重/).checked).toBe(true);
    await click(save());
    expect(sent('/api/tasks/50/goals')).toEqual([{ add: ['61'], remove: [] }]);
  });

  it('没有包含这一天的目标、也没算在任何目标里：写原因，没有「改」', async () => {
    daily = { ...daily, goalOptions: [] };
    await open('/task/50');
    expect(row().textContent).toBe('目标没有包含这一天的目标。要归到别的时间段的目标，直接跟秘书说。');
    expect(edit()).toBeNull();
  });

  it('旧服务端没有这一项：不显示', async () => {
    const { goals: _, goalOptions: __, ...old } = daily as Record<string, unknown>;
    daily = old;
    await open('/task/50');
    expect(document.querySelector('.goalrow')).toBeNull();
  });

  it('英文', async () => {
    setLang('en', true);
    me = { ...me, language: 'en' };
    daily = { ...daily, goals: [{ ...week, from: 'split', locked: true }], goalOptions: [week, ...ten(10)] };
    await open('/task/50');
    expect(listed()).toEqual(['每周运动 3 次 · Week goal · Broken out of it']);
    await click(button('Change'));
    for (let i = 0; i < 10; i++) await click(box(new RegExp(`目标${i}Month`)));
    expect(row().textContent).toContain('Pick goals (up to 10)');
    expect(row().textContent).toContain("This practice session was scheduled from a plan, so the goal that scheduled it can't be removed.");
    expect(screen.getByRole('alert').textContent).toBe('Up to 10 goals; 11 are ticked. Untick some before saving.');
  });

  it('目标页：层级、不拆任务、结果按钮、归到它的事', async () => {
    await open('/task/60');
    for (const x of ['月目标', '不拆任务', '归到这个目标的事 2 件，打勾 1 件']) expect(text()).toContain(x);
    expect(link(/周六爬山/).getAttribute('href')).toBe('/task/50');
    expect(link(/晨跑/).textContent).toContain('12月28日');
    // 划掉的样子读屏念不出来
    expect([link(/晨跑/).textContent!.includes('已完成'), link(/周六爬山/).textContent!.includes('已完成')]).toEqual([true, false]);
    await click(marks('减重 2 公斤').getByRole('button', { name: '达成了' }));
    expect(sent('/api/tasks/60/outcome')).toEqual([{ status: 2 }]);
    expect(pressed('减重 2 公斤')).toEqual(['true', 'false']);
  });

  it('目标页三选一：点当前的不发请求，标过的能改回进行中；过期的写还没确认', async () => {
    target = { ...target, status: 2, outcome: 'achieved', periodEnd: '2999-12-31' };
    await open('/task/60');
    const mark = (name: string) => click(marks('减重 2 公斤').getByRole('button', { name }));
    await mark('达成了');
    expect(sent('/api/tasks/60/outcome')).toEqual([]);
    await mark('进行中');
    expect(sent('/api/tasks/60/outcome')).toEqual([{ status: 1 }]);
    await mark('进行中');
    expect(sent('/api/tasks/60/outcome')).toHaveLength(1);
    cleanup();
    target = { ...target, status: 2, outcome: 'achieved', periodEnd: '2020-01-31' };
    await open('/task/60');
    expect(open1('减重 2 公斤').textContent).toBe('还没确认');
  });

  it('拆的、没有归到它的事的季目标：不写不拆任务，不显示那一块；取消了的没有按钮', async () => {
    target = { ...target, level: 5, split: true, linked: { total: 0, done: 0, tasks: [] } };
    await open('/task/60');
    expect(text()).toContain('季目标');
    expect(text()).not.toContain('不拆任务');
    expect(text()).not.toContain('归到这个目标的事');
    cleanup();
    target = { ...target, status: 3 };
    await open('/task/60');
    expect(screen.queryByRole('button', { name: '达成了' })).toBeNull();
  });

  it('上级链里的季目标写「季」', async () => {
    daily = { ...daily, ancestors: [{ id: '61', level: 5, title: '考下驾照' }] };
    await open('/task/50');
    expect(screen.getByText('季：考下驾照')).toBeTruthy();
  });
});
