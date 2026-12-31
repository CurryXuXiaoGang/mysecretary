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
  months[''] = noGoals(noTasks({ ...december(), month: '2027-01', previousMonth: '2026-12' }));
  months['2026-12'] = { ...months['2026-12'], nextMonth: '2027-01' };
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
      return json(months[at.searchParams.get('month') ?? '']);
    }
    if (at.pathname === '/api/review-advice') {
      if (!post) return json({ advice: advices[at.searchParams.get('month')!] ?? null });
      const { month, seen } = JSON.parse(init.body as string), stored = advices[month];
      // 存着更晚写的，就是用户还没看过：直接给那一份，不写也不扣
      return stored && (!seen || Date.parse(stored.writtenAt) > Date.parse(seen)) ? json({ advice: stored }) : write(month);
    }
    if (at.pathname === '/api/chat/messages') return post ? reply() : json([{ id: 's1', role: 2, content: '早就说过的', createdAt: '2026-01-01T00:00:00Z' }]);
    if (at.pathname === '/api/billing/quota') return json({ balance, estimatedReplies: replies });
    if (at.pathname === '/api/billing/orders') return json({ orders: [] });
    if (at.pathname === '/api/plugins') return json(plugins);
    if (at.pathname === '/api/tasks/today') return json({ tasks: [] });
    const picked = goals().find((x) => at.pathname === `/api/tasks/${x.id}`);
    if (picked) return json({ ...picked, status: picked.outcome === 'missed' ? 4 : 1, outcomeNote: picked.note, description: null, startTime: null, endTime: null, estimatedDurationMin: null, ancestors: [] });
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
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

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

describe('复盘里的目标', () => {
  beforeEach(() => { months[''] = months['2026-12'] = withGoals(december()); });
  const rows = () => [...document.querySelectorAll('.goals li')].map((x) => x.textContent);
  const HINT = '这个月还没有定目标。在下面跟秘书说一个，比如「月底前读完 2 本书」，到期了在这里看达成没有。';

  it('Scenario 四种结果：写明达成了、没做到、还没确认还是进行中，没做到的写原因；标题写达成几个、共几个', async () => {
    await open('/review');
    expect(text()).toContain('这个月的目标 · 达成 1 / 4');
    expect(rows()).toEqual([
      '读完 12 本书年目标 · 到 12月31日进行中', '写完季度总结月目标 · 到 12月20日达成了',
      '每周跑步 2 次月目标 · 到 12月20日 · 加班太多没做到', '整理家里的照片月目标 · 到 12月25日还没确认',
      '有 1 个还没确认。达成了还是没做到，在下面跟秘书说一声就记下。',
    ]);
    // 读屏时一个目标念成一项：标题、说明和结果都在同一个链接里
    expect(link(/每周跑步 2 次.*加班太多.*没做到/).getAttribute('href')).toBe('/task/33');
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
    expect(rows()).toEqual(['每天背 20 个单词周目标 · 到 12月13日达成了']);
  });

  it('Scenario 目标超过 20 个：达成几个、共几个用服务端数的，写还有几个没列出', async () => {
    const list = Array.from({ length: 20 }, (_, i) => goal(`${100 + i}`, `目标${i}`, 2, '2026-12-20', i < 7 ? 'achieved' : 'unconfirmed'));
    months[''] = withGoals(december(), list, [25, 9, 16]);
    await open('/review');
    expect(text()).toContain('达成 9 / 25');
    expect(rows()).toHaveLength(22);
    expect(rows().slice(20)).toEqual(['还有 5 个没有列出来', '有 16 个还没确认。达成了还是没做到，在下面跟秘书说一声就记下。']);
  });

  it('不认识的结果（服务端比网页新）：跳过那一个，算在没列出来的里面，别的照常', async () => {
    months[''] = withGoals(december(), [...goals(), goal('36', '学游泳', 2, '2026-12-28', 'paused')], [5, 1, 1]);
    await open('/review');
    expect(rows()).toHaveLength(6);
    expect(text()).not.toContain('学游泳');
    expect(rows()[4]).toBe('还有 1 个没有列出来');
  });

  it('原因最多显示两行，点进详情看全，读屏念的还是全文；文字放大到放不下时，标签折到下面', async () => {
    const why = '加班太多，'.repeat(30);
    months[''] = withGoals(december(), [goal('33', '每周跑步 2 次', 2, '2026-12-20', 'missed', why)], [1, 0, 0]);
    const sheet = document.head.appendChild(document.createElement('style'));
    sheet.textContent = css;
    onTestFinished(() => sheet.remove());
    await open('/review');
    const line = screen.getByText(`月目标 · 到 12月20日 · ${why}`);
    expect(getComputedStyle(line).getPropertyValue('-webkit-line-clamp')).toBe('2');
    expect(getComputedStyle(line).display).toBe('-webkit-box'); // 没有它 line-clamp 不起作用
    // 文字放大以后标签和标题挤不下一行：标签折到下面，标题、日期和原因照样有地方写
    expect(getComputedStyle(link(/每周跑步 2 次/)).flexWrap).toBe('wrap');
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
    await open('/settings', '/review?month=2026-11');
    await click(link(/每周跑步 2 次/));
    expect(path()).toBe('/task/33');
    expect(text()).toContain('没做到 · 加班太多');
    months['2026-11'] = withGoals(november(), [goal('33', '每周跑步 2 次', 2, '2026-11-20', 'achieved')], [1, 1, 0]);
    await click(button('返回'));
    expect(path()).toBe('/review?month=2026-11');
    expect(rows()).toEqual(['每周跑步 2 次月目标 · 到 11月20日达成了']);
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
      'Read 12 booksYear goal · due Dec 31In progress', 'Write the reportMonth goal · due Dec 20Achieved',
      'Run twice a weekMonth goal · due Dec 20 · too much overtimeMissed', 'Sort the photosWeek goal · due Dec 25Not confirmed',
      '2 more not listed', '1 goal needs your answer: tell your secretary below whether you made it.',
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
    expect(written()).toEqual([{ month: '2026-12' }]);
    expect(lines()).toEqual(['早上的安排打勾了八成，重要的事放到早上。', '跑步先定每周 1 次。']);
    expect(button(AGAIN).disabled).toBe(false);
    expect(text()).toContain('写一次通常扣 1 点');
  });

  it('点的时候说明现在显示的是哪一份：没有显示着的不带；有就把它的 writtenAt 一字不差带回去', async () => {
    write = save({ ...NEW, writtenAt: '2026-12-27T10:05:00.5Z' });
    await open('/review');
    await click(button(WRITE));
    await click(button(AGAIN));
    expect(written()).toEqual([{ month: '2026-12' }, { month: '2026-12', seen: '2026-12-27T10:05:00.5Z' }]);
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
    await open('/review?month=2026-12');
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
    intercept('/api/review-advice', () => json({ message: 'Cannot GET /review-advice?month=2026-12', error: 'Not Found', statusCode: 404 }, 404));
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
    await open('/review?month=2026-12');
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
    await open('/review?month=2026-12');
    await click(button(WRITE));
    await click(button('上个月'));
    await click(button('下个月'));
    advices['2026-12'] = OLD; // 服务端写好了，第一次的回应还在路上
    const again = vi.fn(save(NEW));
    write = again;
    await click(button(WRITE));
    expect(written()).toEqual([{ month: '2026-12' }, { month: '2026-12' }]);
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
    expect(written()).toEqual(Array(3).fill({ month: '2026-12', seen: OLD.writtenAt }));
    expect(again).not.toHaveBeenCalled();
  });

  it('没写成就翻到上个月：原因不带过去', async () => {
    write = () => json({ message: FAILED }, 502);
    await open('/review?month=2026-12');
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
    expect(written()).toEqual([{ month: '2026-12' }]);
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
  const box = () => screen.getByRole('textbox') as HTMLTextAreaElement;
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
    expect(sent()).toEqual({ content: '读书那个达成了', context: { type: 'review', month: '2026-11' }, entry: 'review_inline' });
    expect(msgs()!.textContent).toContain('读书那个达成了');
    expect(path()).toBe('/review?month=2026-11');
    expect(text()).toContain('达成 2 / 4');
  });

  it('Scenario 说完看到变化：还停在这个月，那个目标变成没做到、写出原因，不用离开页面', async () => {
    await open('/review');
    expect(link(/整理家里的照片/).textContent).toContain('还没确认');
    reply = () => {
      months[''] = months['2026-12'] = withGoals(december(), [...goals().slice(0, 3), goal('34', '整理家里的照片', 2, '2026-12-25', 'missed', '一直没空')], [4, 1, 0]);
      return answered();
    };
    await say('照片没整理完，一直没空');
    expect(sent().context).toEqual({ type: 'review', month: '2026-12' });
    expect(link(/整理家里的照片/).textContent).toBe('整理家里的照片月目标 · 到 12月25日 · 一直没空没做到');
    expect(text()).not.toContain('还没确认');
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
    await click(link(/^复盘/)); // 重新进来，看的是新的一个月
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
    await open('/review?month=2026-11');
    expect(text()).toContain('服务器开小差了');
    await say('读书达成了');
    expect(sent()).toEqual({ content: '读书达成了', context: { type: 'review', month: '2026-11' }, entry: 'review_inline' });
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
    expect(sent().context).toEqual({ type: 'review', month: '2026-11' });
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
