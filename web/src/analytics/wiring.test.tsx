import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { peek } from '../api';
import { App } from '../App';
import { installCrashReporting } from '../crash';
import { setLang } from '../i18n';
import { resetSession, signIn } from '../testSession';
import { EventName, EVENTS } from './events';
import { UsageTracker } from './tracker';
import { usage } from './usage';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const fetchMock = vi.fn();
const sse = () => new Response('data: {"type":"done"}\n\n');
let account: Record<string, unknown>;
let points: number;
const send = vi.fn(async (_body: string, _keepalive: boolean) => 204);

type Recorded = { name: string; props: Record<string, unknown> };
const queued = (): Recorded[] => JSON.parse(localStorage.getItem('usageQueue_u1') ?? '[]');
const sent = (): Recorded[] => send.mock.calls.flatMap((c) => JSON.parse(c[0]).events);
const all = () => [...sent(), ...queued()];
const props = (name: string) => all().filter((e) => e.name === name).map((e) => e.props);

const open = async (at = '/') => {
  render(<MemoryRouter initialEntries={[at]}><App /></MemoryRouter>);
  await act(async () => {});
};
const click = async (el: Element) => { await act(async () => { fireEvent.click(el); }); };
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const link = (name: string | RegExp) => screen.getByRole('link', { name });
// 主页停在上次的标签（别的用例可能停在日历）
const say = async (text: string) => {
  const tab = screen.queryByRole('link', { name: '聊天' });
  if (tab && document.querySelector('.app > .cols')) await click(tab);
  await act(async () => { fireEvent.change(screen.getByRole('textbox'), { target: { value: text } }); });
  await click(button('发送'));
};
const chatRequest = () => fetchMock.mock.calls.find((c) => c[0] === '/api/chat/messages' && c[1].method === 'POST')![1];

beforeEach(() => {
  localStorage.clear();
  points = 100;
  setLang('zh', false);
  account = {
    id: 'u1', nickname: '阿明', assistantName: '小白', language: 'zh', usageStats: true, isTestAccount: false,
    canUseTestAccount: false, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    morningGreetingTime: '23:59:00', nightSummaryTime: '23:59:00', sleepStartTime: '23:00', sleepEndTime: '07:00',
    workStartTime: '09:00', workEndTime: '18:00',
  };
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    if (url === '/api/users/me') return json(account);
    if (url === '/api/users/me/settings') return json({ user: Object.assign(account, JSON.parse(init.body as string)) });
    if (url === '/api/billing/quota') return json({ balance: points });
    if (url === '/api/billing/packages') return json([]);
    if (url === '/api/billing/orders') return json({ orders: [] });
    if (url === '/api/chat/messages' && method === 'POST') return sse();
    if (url.startsWith('/api/chat/messages')) return json([{ id: 's1', role: 2, content: '回复', createdAt: '2026-01-01T00:00:00Z' }]);
    if (url.startsWith('/api/tasks/calendar-marks')) return json({ marks: {} });
    if (url.startsWith('/api/tasks/7')) {
      return json({ id: '7', level: 4, title: '跑步', description: '五公里', periodStart: '2026-12-29', periodEnd: '2026-12-29', status: 1 });
    }
    if (url.startsWith('/api/tasks')) return json({ tasks: [] });
    if (url === '/api/plugins/daily-cards' || url === '/api/plugins') return json([]);
    return json({});
  });
  send.mockClear();
  resetSession();
  signIn();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn(async () => {}) } });
  usage.tracker = new UsageTracker({ send, blocked: () => false, version: '2026.12.29' });
  usage.tracker.start();
});
afterEach(() => {
  cleanup();
  usage.tracker?.stop();
  usage.tracker = undefined;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// 每个事件怎么触发、应当记下什么；清单里加了事件这里不写就过不了类型检查和下面的对照
const triggers: Record<EventName, () => Promise<void>> = {
  app_open: async () => {
    await open();
    expect(props('app_open')).toEqual([{ source: 'web', cold: true }]);
  },
  app_background: async () => {
    await open();
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(props('app_background')).toEqual([{ duration_s: 0 }]);
  },
  screen_view: async () => {
    await open();
    await click(link('设置'));
    expect(props('screen_view')).toEqual([{ screen: '/' }, { screen: '/settings', from: '/' }]);
  },
  app_error: async () => {
    const add = window.addEventListener.bind(window);
    const added: [string, EventListenerOrEventListenerObject][] = [];
    vi.spyOn(window, 'addEventListener').mockImplementation((type: string, fn: EventListenerOrEventListenerObject) => {
      added.push([type, fn]);
      add(type, fn);
    });
    installCrashReporting();
    await open();
    const error = new TypeError('boom');
    error.stack = `TypeError: boom\n    at run (${window.location.origin}/assets/index-a.js:1:1)`;
    await act(async () => { window.dispatchEvent(new ErrorEvent('error', { error })); });
    for (const [type, fn] of added) window.removeEventListener(type, fn);
    expect(props('app_error')).toEqual([{ kind: 'js' }]);
    // 错误上报不带使用统计的会话编号
    expect(fetchMock.mock.calls.find((c) => c[0] === '/api/client-errors')![1].headers).toEqual({ 'Content-Type': 'application/json' });
  },
  onboarding_step: async () => {
    account.needsOnboarding = true;
    await open();
    await click(button('下一步'));
    await click(button('完成设置'));
    expect(props('onboarding_step')).toEqual([{ step: 'greeting', result: 'done' }, { step: 'schedule', result: 'done' }]);
    expect(props('screen_view')[0]).toEqual({ screen: '/onboarding' });
  },
  signed_out: async () => {
    await open('/settings');
    await click(button(/退出登录/));
    await click(button('退出'));
    expect(sent().map((e) => e.name)).toContain('signed_out');
    expect(localStorage.getItem('usageQueue_u1')).toBeNull();
  },
  text_copied: async () => {
    await open();
    await click(button('复制'));
    expect(props('text_copied')).toEqual([{ what: 'message' }]);
    cleanup();
    await open('/task/7');
    await click(screen.getAllByRole('button', { name: '复制' })[0]);
    expect(props('text_copied')).toEqual([{ what: 'message' }, { what: 'note' }]);
    cleanup();
    await open('/about');
    await click(button('复制'));
    expect(props('text_copied').at(-1)).toEqual({ what: 'email' });
  },
  calendar_viewed: async () => {
    await open();
    await click(link('日历'));
    await click(button('下个月'));
    await act(async () => { await new Promise((r) => setTimeout(r, 400)); }); // 翻月后自动选中那一天，不记 day
    await click(button('15'));
    await click(link('日历')); // 已经在日历上，再点不算
    expect(props('calendar_viewed')).toEqual([{ view: 'month' }, { view: 'month' }, { view: 'day' }]);
  },
  billing_viewed: async () => {
    await open('/settings');
    await click(link(/^100 点/));
    cleanup();
    points = 0;
    await open();
    await click(link('点数不足，点击充值继续使用'));
    expect(props('billing_viewed')).toEqual([{ from: 'settings' }, { from: 'banner' }]);
    expect(props('screen_view').at(-1)).toEqual({ screen: '/billing', from: '/' });
  },
};

describe('界面事件', () => {
  it('清单里的每个事件都有触发点', () => {
    expect(Object.keys(triggers).sort()).toEqual(Object.keys(EVENTS).sort());
  });
  it.each(Object.keys(triggers) as EventName[])('%s', async (name) => { await triggers[name](); });
});

const wideScreen = () => vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));

describe('宽屏主页', () => {
  it('日历常显：进主页不记，翻月和点某天才记', async () => {
    wideScreen();
    await open();
    expect(props('calendar_viewed')).toEqual([]);
    await click(button('下个月'));
    await click(button('15'));
    expect(props('calendar_viewed')).toEqual([{ view: 'month' }, { view: 'day' }]);
  });
  it('聊天框带着选中的日期，入口是 calendar_inline', async () => {
    wideScreen();
    await open();
    await say('那天加个会');
    expect(JSON.parse(chatRequest().body as string)).toMatchObject({ entry: 'calendar_inline', context: { type: 'calendar' } });
  });
});

describe('换了账号的旧页面', () => {
  it('资料刷新发现账号变了：旧账号没发的不再发，重读没回来时也不发', async () => {
    vi.useFakeTimers();
    try {
      await open();
      const before = queued().length;
      expect(before).toBeGreaterThan(0);
      account.id = 'u2';
      const normal = fetchMock.getMockImplementation()!;
      let reads = 0;
      fetchMock.mockImplementation((url: string, init?: RequestInit) =>
        url === '/api/users/me' && ++reads > 1 ? new Promise(() => {}) : normal(url, init));
      await act(async () => { for (const x of ['blur', 'focus']) window.dispatchEvent(new Event(x)); }); // 换到别的程序再回来
      expect(reads).toBe(2); // 发现换了账号，正在重读
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      expect(send).not.toHaveBeenCalled();
      expect(queued()).toHaveLength(before);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('续期被拒', () => {
  const reject = (refreshStatus: number) => {
    const normal = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
      url.endsWith('/auth/refresh') ? json({}, refreshStatus) : url === '/api/users/me' ? json({}, 401) : normal(url, init));
    return () => fetchMock.mockImplementation(normal);
  };
  const comeBack = () => act(async () => { for (const x of ['blur', 'focus']) window.dispatchEvent(new Event(x)); }); // 换到别的程序再回来
  const stored = () => Object.keys(localStorage).filter((k) => k.startsWith('usage')).sort();

  it('账号可能已在别处注销：本机记录和用户编号都清掉，重新登录照常记', async () => {
    localStorage.setItem('usageQueue_u0', JSON.stringify([{ id: 'x', at: new Date().toISOString() }]));
    await open();
    expect(stored()).toEqual(['usageAccount', 'usageQueue_u0', 'usageQueue_u1']);
    const recover = reject(401);
    await comeBack();
    expect(stored()).toEqual([]);

    recover();
    cleanup();
    await open();
    await click(link('设置'));
    expect(localStorage.getItem('usageAccount')).toBe('u1');
    expect(queued().map((e) => e.name)).toContain('screen_view');
  });
  it('网页放在后台、自己去取的时候发现的：人还没回来，也先清掉；又登录了照常记', async () => {
    localStorage.setItem('usageQueue_u0', JSON.stringify([{ id: 'x', at: new Date().toISOString() }]));
    await open();
    const recover = reject(401);
    await act(() => peek('/users/me').catch(() => {}));
    expect(stored()).toEqual([]);
    recover();
    await comeBack();
    await click(link('设置'));
    expect([localStorage.getItem('usageAccount'), queued().map((e) => e.name)]).toEqual(['u1', ['screen_view']]);
  });
  it('续期时服务端出错：记录留着', async () => {
    await open();
    reject(500);
    await act(() => peek('/users/me').catch(() => {}));
    await comeBack();
    expect(stored()).toEqual(['usageAccount', 'usageQueue_u1']);
  });
});

describe('业务请求', () => {
  it('聊天带会话、平台、版本和入口', async () => {
    await open();
    await say('你好');
    expect(chatRequest().headers).toMatchObject({
      'X-Session-Id': usage.tracker!.headers['X-Session-Id'], 'X-Client-Platform': 'web', 'X-App-Version': '2026.12.29',
    });
    expect(chatRequest().headers).not.toHaveProperty('X-Usage');
    expect(JSON.parse(chatRequest().body as string)).toMatchObject({ entry: 'chat', inputType: 1 });
  });
  it('任务详情里的聊天入口是 task_inline', async () => {
    await open('/task/7');
    await say('改到明天');
    expect(JSON.parse(chatRequest().body as string)).toMatchObject({ entry: 'task_inline' });
  });
  it('开发构建（没有启动统计）带 X-Usage: off', async () => {
    usage.tracker!.stop();
    usage.tracker = undefined;
    await open();
    expect(fetchMock.mock.calls[0][1].headers).toMatchObject({ 'X-Usage': 'off' });
    expect(fetchMock.mock.calls[0][1].headers).not.toHaveProperty('X-Session-Id');
  });
});

describe('开关和测试账户', () => {
  it('设置页开关在语言那组，关掉后保存、清掉没发的', async () => {
    await open('/settings');
    const box = screen.getByRole('switch', { name: /使用数据统计/ }) as HTMLInputElement;
    expect(box.closest('.card')!.textContent).toContain('语言');
    expect(screen.getByText('记录用了哪些功能，不记内容')).toBeTruthy();
    expect(box.checked).toBe(true);
    expect(queued().length).toBeGreaterThan(0);
    await click(box);
    expect(account.usageStats).toBe(false);
    expect(box.checked).toBe(false);
    expect(localStorage.getItem('usageQueue_u1')).toBeNull();
  });
  it('英文界面', async () => {
    setLang('en', true);
    account.language = 'en';
    await open('/settings');
    expect(screen.getByRole('switch', { name: /Usage statistics/ })).toBeTruthy();
    expect(screen.getByText('Records which features you use, never what you write')).toBeTruthy();
  });
  it('测试账户：不显示开关，不入队', async () => {
    account.isTestAccount = true;
    await open('/settings');
    expect(screen.queryByRole('switch')).toBeNull();
    expect(queued()).toEqual([]);
  });
});
