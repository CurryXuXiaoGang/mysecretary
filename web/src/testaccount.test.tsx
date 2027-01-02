import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useLocation, useNavigate } from 'react-router-dom';
import { App } from './App';
import { setLang } from './i18n';
import { testMode } from './api';
import { cookie, gone, inTest, LOGIN, resetSession, signIn, subOf, switchTabs } from './testSession';
import { MemoryRouter } from './testRouter';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const fetchMock = vi.fn();
const calls = (url: string, method = 'GET') => fetchMock.mock.calls.filter((c) => c[0] === url && (c[1].method ?? 'GET') === method);

type Account = Record<string, unknown>;
let accounts: Record<string, Account>;
let chats: Record<string, string>; // 每个账户的一条聊天记录
let tasks: Record<string, string>;
let intercept: (url: string, method: string, sub: () => string) => Promise<Response> | undefined;

const account = (id: string, extra: Account = {}): Account => ({
  id, nickname: '阿明', assistantName: '小白', assistantAvatar: null, userAvatar: null, language: 'zh',
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, morningGreetingTime: '23:59:00', nightSummaryTime: '23:59:00',
  sleepStartTime: '23:00', sleepEndTime: '07:00', workStartTime: '09:00', workEndTime: '18:00',
  isTestAccount: false, canUseTestAccount: false, ...extra,
});
const record = (id: string, content: string) => ({ id, role: 2, content, createdAt: '2026-01-01T00:00:00Z' });
const sse = (...events: object[]) => new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));

function server() {
  fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const sub = () => subOf(init);
    const special = intercept(url, method, sub);
    if (special) return special;
    if (url === '/api/users/me') return json(accounts[sub()]);
    if (url === '/api/users/me/settings') return json({ success: true, user: Object.assign(accounts[sub()], JSON.parse(init.body as string)) });
    if (url === '/api/users/me/habit' && method === 'DELETE') return json({ success: true });
    if (url === '/api/users/me/habit') return json({ habit: '喜欢早起' });
    if (url === '/api/test-account/switch') return json({ user: accounts.t1 });
    if (url === '/api/test-account/reset') { chats.t1 = ''; tasks.t1 = ''; return json({ success: true }); }
    if (url === '/api/billing/quota') return json({ balance: sub() === 't1' ? 500 : 128 });
    if (url === '/api/plugins') return json([]);
    if (url.startsWith('/api/chat/messages')) return json(chats[sub()] ? [record(`${sub()}-${chats[sub()]}`, chats[sub()])] : []);
    if (url.startsWith('/api/tasks/calendar-marks')) return json({ marks: {} });
    if (url === '/api/tasks/7') return json({ id: '7', level: 4, title: '写周报', status: 1, periodStart: '2026-01-01', periodEnd: '2026-01-01' });
    if (url.startsWith('/api/tasks?')) {
      return json({ tasks: tasks[sub()] ? [{ id: '7', level: 4, title: tasks[sub()], status: 1, periodStart: '2026-01-01', periodEnd: '2026-01-01' }] : [] });
    }
    return json({});
  });
}

function Probe() {
  const navigate = useNavigate();
  return <><output data-testid="path">{useLocation().pathname}</output><button data-testid="back" onClick={() => navigate(-1)} /></>;
}
const path = () => screen.getByTestId('path').textContent;
const flush = () => act(async () => { await new Promise((r) => setTimeout(r)); });
const open = async (at: string) => {
  const view = render(<MemoryRouter initialEntries={[at]}><App /><Probe /></MemoryRouter>);
  await flush();
  return view;
};
const click = async (el: Element) => { await act(async () => { fireEvent.click(el); }); await flush(); };
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const link = (name: string) => screen.getByRole('link', { name });
const dialog = () => screen.getByRole('dialog');
const inDialog = (name: string) => within(dialog()).getByRole('button', { name });
const type = async (el: Element, value: string) => { await act(async () => { fireEvent.change(el, { target: { value } }); }); };
const input = () => screen.getByRole('textbox') as HTMLTextAreaElement;
const banner = () => screen.queryByText('测试账户 · 每天 04:00 自动清空');
const bannerBack = () => within(banner()!.parentElement!).getByRole('button', { name: '切回我的账户' });
const rows = () => within(document.querySelector('.settings') as HTMLElement);
const storage = (key: string) => act(async () => { window.dispatchEvent(new StorageEvent('storage', { key })); });
const defer = () => { let resolve!: (r: Response) => void; const promise = new Promise<Response>((r) => { resolve = r; }); return { promise, resolve }; };
const fail = () => Promise.reject(new TypeError('offline'));
const calendarTab = () => click(link('日历'));
// 主页记着同一账户上次停的标签页（跨用例也在），要用输入框时先切到聊天
const openChat = async () => { await open('/'); await click(link('聊天')); };

beforeEach(() => {
  localStorage.clear();
  setLang('zh', false);
  accounts = {
    u1: account('u1', { canUseTestAccount: true }),
    u2: account('u2', { nickname: '别人' }),
    t1: account('t1', { nickname: '测试员', isTestAccount: true }),
  };
  chats = { u1: '我的记录', u2: '别人的记录', t1: '测试记录' };
  tasks = { u1: '我的任务', u2: '别人的任务', t1: '测试任务' };
  intercept = () => undefined;
  fetchMock.mockReset();
  resetSession();
  server();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('切换和切回', () => {
  it('不在名单里看不到切换', async () => {
    accounts.u1.canUseTestAccount = false;
    signIn();
    await open('/settings');
    expect(screen.queryByRole('button', { name: '切换到测试账户' })).toBeNull();
    expect(banner()).toBeNull();
  });
  it('切换：回主页，显示测试账户的聊天和横条，不弹协议确认，草稿不带过去；切回不用重新登录', async () => {
    signIn();
    await open('/');
    await type(input(), '我的草稿');
    await click(link('设置'));
    await click(button('切换到测试账户'));
    expect(path()).toBe('/');
    expect(banner()).toBeTruthy();
    expect(screen.getByText('测试记录')).toBeTruthy();
    expect(screen.queryByText('我的记录')).toBeNull();
    expect(input().value).toBe('');
    await calendarTab();
    expect(screen.getByText('测试任务')).toBeTruthy();
    await click(link('聊天'));
    await type(input(), '测试草稿');
    await click(bannerBack());
    expect(path()).toBe('/');
    expect(banner()).toBeNull();
    expect(screen.getByText('我的记录')).toBeTruthy();
    expect(screen.queryByText('测试记录')).toBeNull();
    expect(input().value).toBe('');
    expect(testMode.on()).toBe(false);
    expect(calls(`${LOGIN}/auth/refresh`, 'POST')).toHaveLength(0);
  });
  it('切换失败：仍是原账户，并提示', async () => {
    intercept = (url) => (url === '/api/test-account/switch' ? fail() : undefined);
    signIn();
    await open('/settings');
    await click(button('切换到测试账户'));
    expect(screen.getByRole('alert').textContent).toBe('切换失败，请稍后重试');
    expect(path()).toBe('/settings');
    expect(testMode.on()).toBe(false);
  });
  it('连点切换只发一次', async () => {
    const slow = defer();
    intercept = (url) => (url === '/api/test-account/switch' ? slow.promise : undefined);
    signIn();
    await open('/settings');
    await click(button('切换到测试账户'));
    await click(button('切换到测试账户'));
    expect(calls('/api/test-account/switch', 'POST')).toHaveLength(1);
  });
  it('切换期间旧账户晚到的聊天和问候不显示', async () => {
    const slow = defer();
    intercept = (url, _, sub) => (url.startsWith('/api/chat/messages') && sub() === 'u1' ? slow.promise : undefined);
    signIn();
    await open('/');
    await click(link('设置'));
    await click(button('切换到测试账户'));
    await act(async () => slow.resolve(json([record('late', '晚到的我的记录')])));
    await flush();
    expect(screen.queryByText('晚到的我的记录')).toBeNull();
    expect(screen.getByText('测试记录')).toBeTruthy();
  });
  it('自己账户的回复还没完就切换了：它结束以后，不再替原来的聊天去取测试账户的记录', async () => {
    let end!: () => void;
    intercept = (url, method) => (url === '/api/chat/messages' && method === 'POST' ? Promise.resolve(new Response(new ReadableStream({ start(c) { end = () => { c.enqueue(new TextEncoder().encode('data: {"type":"done"}\n\n')); c.close(); }; } }))) : undefined);
    signIn();
    await openChat();
    await type(input(), '在吗');
    await click(button('发送'));
    await click(link('设置'));
    await click(button('切换到测试账户'));
    const n = calls('/api/chat/messages?limit=20', 'GET').length;
    await act(async () => end());
    await flush();
    expect(calls('/api/chat/messages?limit=20', 'GET')).toHaveLength(n);
  });
  it('在测试账户的复盘页让秘书写建议，还没写完就切回自己的账户：写完以后，不再替原来的聊天去取自己账户的记录', async () => {
    const slow = defer();
    intercept = (url, method) => {
      if (url.startsWith('/api/tasks/review')) return Promise.resolve(json({ view: 'month', period: '2026-12', start: '2026-12-01', end: '2026-12-31', previous: null, next: null, planned: 1, done: 1, percent: 100, periods: [], postponed: [] }));
      if (url.startsWith('/api/review-advice')) return method === 'POST' ? slow.promise : Promise.resolve(json({ advice: null }));
      return undefined;
    };
    inTest();
    await open('/review');
    await click(button('让秘书写几句'));
    await click(bannerBack());
    const n = calls('/api/chat/messages?limit=20', 'GET').length;
    await act(async () => slow.resolve(json({ advice: { text: '早点睡', writtenAt: '2026-12-27T10:00:00.000Z', outdated: false } })));
    await flush();
    expect(calls('/api/chat/messages?limit=20', 'GET')).toHaveLength(n);
  });
  it('打开主页就切换了：原来账户的晨间问候没显示出来，不算今天出过，切回来照常问候', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 24, 8)); // 夜里 11 点以后跑也一样
    accounts.u1.morningGreetingTime = '00:00:00';
    const slow = defer();
    let first = true;
    intercept = (url, _, sub) => {
      if (url === '/api/tasks/today') return Promise.resolve(json({ tasks: [] }));
      if (!url.startsWith('/api/chat/messages') || sub() !== 'u1' || !first) return undefined;
      first = false;
      return slow.promise;
    };
    signIn();
    await openChat();
    await click(link('设置'));
    await click(button('切换到测试账户'));
    await act(async () => slow.resolve(json([record('s1', '我的记录')])));
    await flush();
    await click(bannerBack());
    await flush();
    expect(document.body.textContent).toContain('早上好');
  });
  it('另一个标签页跟着换过去、再换回来', async () => {
    signIn();
    await open('/');
    testMode.enter();
    await storage('testMode');
    await flush();
    expect(banner()).toBeTruthy();
    expect(screen.getByText('测试记录')).toBeTruthy();
    testMode.leave();
    await storage('testMode');
    await flush();
    expect(banner()).toBeNull();
    expect(screen.getByText('我的记录')).toBeTruthy();
  });
  it('去了第三方的授权页，期间在别处切到测试账户，按后退回来：显示测试账户的主页，没有原来账户的内容', async () => {
    signIn();
    await openChat();
    expect(screen.getByText('我的记录')).toBeTruthy();
    testMode.enter();
    await act(async () => { window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); }); // 没有 storage 通知
    await flush();
    expect(path()).toBe('/');
    expect(banner()).toBeTruthy();
    expect(screen.getByText('测试记录')).toBeTruthy();
    expect(screen.queryByText('我的记录')).toBeNull();
  });
  it('别处已经切回、本页还没收到通知时点横条：不退出自己的账户', async () => {
    inTest();
    await open('/');
    testMode.leave();
    await click(bannerBack());
    expect(testMode.on()).toBe(false);
    expect(calls('/api/auth/logout', 'POST')).toHaveLength(0);
    expect(banner()).toBeNull();
  });
});

describe('测试模式的界面', () => {
  it('任务详情页顶部有横条', async () => {
    inTest();
    await open('/task/7');
    expect(banner()).toBeTruthy();
  });
  it('设置页：切回和清空，没有退出、注销、切换', async () => {
    inTest();
    await open('/settings');
    expect(rows().getByRole('button', { name: '切回我的账户' })).toBeTruthy();
    expect(rows().getByRole('button', { name: '清空测试数据' })).toBeTruthy();
    for (const name of ['退出登录', '注销账户', '切换到测试账户']) expect(screen.queryByRole('button', { name })).toBeNull();
    await click(rows().getByRole('button', { name: '切回我的账户' }));
    expect(path()).toBe('/');
    expect(testMode.on()).toBe(false);
  });
  it('被移出名单后操作（403）：回到自己的账户，不去登录页', async () => {
    inTest();
    intercept = (url, _, sub) => (url === '/api/billing/quota' && sub() === 't1' ? Promise.resolve(json({ code: 'test_account_forbidden' }, 403)) : undefined);
    await open('/settings');
    await flush();
    expect(banner()).toBeNull();
    expect(testMode.on()).toBe(false);
    expect(gone).toHaveLength(0);
  });
  it('登录过期时在测试账户发消息，续期没回来就切回：这条消息不会发进自己的账户', async () => {
    const slow = defer();
    let expired = true;
    intercept = (url, method) => {
      if (url === `${LOGIN}/auth/refresh`) return slow.promise.then((r) => { expired = false; return r; });
      return expired && url === '/api/chat/messages' && method === 'POST' ? Promise.resolve(json({}, 401)) : undefined;
    };
    inTest();
    await openChat();
    await type(input(), '明天三点开会');
    await click(button('发送'));
    await click(bannerBack());
    await act(async () => slow.resolve(json({ success: true })));
    await flush();
    expect(calls('/api/chat/messages', 'POST').map((c) => subOf(c[1]))).toEqual(['t1']);
    expect(screen.getByText('我的记录')).toBeTruthy();
  });
  it('打开没安装的插件（别的 403）：转到它的详情页，仍在测试账户，横条还在', async () => {
    inTest();
    intercept = (url) => {
      if (url === '/api/plugins/ai-news/page') return Promise.resolve(json({ message: '请先安装这个插件' }, 403));
      if (url !== '/api/plugins/ai-news') return undefined;
      return Promise.resolve(json({
        id: 'ai-news', name: '每日AI新闻', intro: '', icon: { glyph: '智', color: '#3B82F6' }, needsAccount: false, hasDailyCard: true, installed: false,
        serviceName: null, connection: null, kind: 'plugin', mine: false, needsFix: false, description: '', dataLocation: '', willDo: [], cannotDo: [],
      }));
    };
    await open('/plugin/ai-news');
    expect(path()).toBe('/plugins/ai-news');
    expect(button('安装')).toBeTruthy();
    expect(banner()).toBeTruthy();
    expect(testMode.on()).toBe(true);
  });
});

describe('清空测试数据', () => {
  const ask = () => click(button('清空测试数据'));
  it('取消不发请求', async () => {
    inTest();
    await open('/settings');
    await ask();
    expect(dialog().textContent).toContain('确认清空吗');
    await click(inDialog('取消'));
    expect(calls('/api/test-account/reset', 'POST')).toHaveLength(0);
  });
  it('确认后提示已清空；聊天、日历、草稿、资料都重新加载', async () => {
    inTest();
    await open('/');
    await type(input(), '测试草稿');
    await click(link('设置'));
    await ask();
    accounts.t1.nickname = '新测试员';
    await click(inDialog('清空'));
    expect(calls('/api/test-account/reset', 'POST')).toHaveLength(1);
    expect(screen.getByText('测试数据已清空')).toBeTruthy();
    expect(button(/^新测试员 ✎/)).toBeTruthy();
    await click(link('聊天'));
    expect(screen.queryByText('测试记录')).toBeNull();
    expect(input().value).toBe('');
    await calendarTab();
    expect(screen.queryByText('测试任务')).toBeNull();
    await click(link('设置'));
    expect(screen.queryByText('测试数据已清空')).toBeNull();
  });
  it('清空后换了账户，返回到原来的设置页不再提示已清空', async () => {
    inTest();
    await open('/');
    await click(link('设置'));
    await ask();
    await click(inDialog('清空'));
    expect(screen.getByText('测试数据已清空')).toBeTruthy();
    await click(bannerBack());
    await click(screen.getByTestId('back'));
    expect(path()).toBe('/settings');
    expect(screen.queryByText('测试数据已清空')).toBeNull();
  });
  it('失败：提示，数据不动', async () => {
    intercept = (url) => (url === '/api/test-account/reset' ? fail() : undefined);
    inTest();
    await open('/settings');
    await ask();
    await click(inDialog('清空'));
    expect(screen.getByRole('alert').textContent).toBe('清空失败，请稍后重试');
  });
  it('另一个标签页清空后，本页也重新加载', async () => {
    inTest();
    await openChat();
    await type(input(), '测试草稿');
    chats.t1 = '';
    sessionStorage.setItem('pluginDraft:t1:new', '{}');
    await storage('testReset');
    await flush();
    expect(screen.queryByText('测试记录')).toBeNull();
    expect(input().value).toBe('');
    expect(sessionStorage.getItem('pluginDraft:t1:new'), '没保存的插件也是测试数据').toBeNull();
  });
  it('本页是自己的账户时，别的标签页清空测试数据：本页不动，没保存的插件还在', async () => {
    signIn();
    await openChat();
    await type(input(), '写到一半');
    sessionStorage.setItem('pluginDraft:u1:new', '{}');
    await storage('testReset');
    await flush();
    expect([input().value, sessionStorage.getItem('pluginDraft:u1:new')]).toEqual(['写到一半', '{}']);
  });
  const say = async (reply: Response) => {
    intercept = (url, method) => {
      if (url !== '/api/chat/messages' || method !== 'POST') return undefined;
      chats.t1 = '清空完成';
      return Promise.resolve(reply);
    };
    await type(input(), '清理数据');
    await click(button('发送'));
  };
  it('聊天里清空：只剩清空后的记录，草稿清掉，资料和日历重取', async () => {
    // 服务端的旧记录不足一页时，合并会保留它们，必须整段换掉
    inTest();
    await openChat();
    accounts.t1.assistantName = '默认秘书';
    sessionStorage.setItem('pluginDraft:t1:new', '{}');
    await say(sse({ type: 'tool_result', tool: 'reset_test_account' }, { type: 'done' }));
    expect(screen.getByText('清空完成')).toBeTruthy();
    expect(screen.queryByText('测试记录')).toBeNull();
    expect(screen.queryByText('清理数据')).toBeNull();
    await click(link('设置'));
    expect(button(/秘书名字/).textContent).toContain('默认秘书');
    await click(link('聊天'));
    expect(localStorage.getItem('testReset')).not.toBeNull();
    expect(sessionStorage.getItem('pluginDraft:t1:new')).toBeNull();
  });
  it('说完「清理数据」、回复还没收完就切回自己的账户：删的是测试账户没保存的插件，不是自己的', async () => {
    let finish!: () => void;
    inTest();
    await openChat();
    sessionStorage.setItem('pluginDraft:t1:new', '{}');
    sessionStorage.setItem('pluginDraft:u1:new', '{}');
    await say(new Response(new ReadableStream({ start(c) {
      finish = () => { c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ type: 'tool_result', tool: 'reset_test_account' })}\n\ndata: ${JSON.stringify({ type: 'done' })}\n\n`)); c.close(); };
    } })));
    await click(bannerBack());
    await act(async () => finish());
    await flush();
    expect(['pluginDraft:t1:new', 'pluginDraft:u1:new'].map((k) => sessionStorage.getItem(k))).toEqual([null, '{}']);
  });
  // 工具执行过数据就已经删了，回复有没有正常结束都要重读
  it.each([
    ['没有 done', [], '网络连接失败，请检查网络后重试'],
    ['以 error 结束', [{ type: 'error', message: '出错了' }], '出错了'],
  ])('清空后回复%s：照样重读，错误提示还在', async (_, tail, message) => {
    inTest();
    await openChat();
    await type(input(), '清理数据');
    await say(sse({ type: 'tool_result', tool: 'reset_test_account' }, ...tail));
    expect(screen.getByText('清空完成')).toBeTruthy();
    expect(screen.queryByText('测试记录')).toBeNull();
    expect(screen.getByText(message)).toBeTruthy();
    expect(localStorage.getItem('testReset')).not.toBeNull();
  });
});

describe('设置页的几处修正', () => {
  it('协议链接在新标签页打开登录服务的页面', async () => {
    signIn();
    await open('/settings');
    for (const [name, page] of [['用户协议', 'terms'], ['隐私政策', 'privacy']]) {
      expect(link(name).getAttribute('target')).toBe('_blank');
      expect(link(name).getAttribute('href')).toBe(`https://curryxu.com/legal/${page}`);
    }
  });
  it('注销请求没回来时再点一次：不重复发', async () => {
    const slow = defer();
    intercept = (url) => (url === `${LOGIN}/auth/account/delete` ? slow.promise : undefined);
    signIn();
    await open('/settings');
    for (let i = 0; i < 2; i++) {
      await click(button('注销账户'));
      await click(inDialog('确认注销'));
    }
    expect(calls(`${LOGIN}/auth/account/delete`, 'POST')).toHaveLength(1);
  });
  it('习惯清除晚到：不关掉别的对话框', async () => {
    const slow = defer();
    intercept = (url, method) => (url === '/api/users/me/habit' && method === 'DELETE' ? slow.promise : undefined);
    signIn();
    await open('/settings');
    await click(button(/助手记住的习惯/));
    await click(inDialog('清除'));
    await click(inDialog('清除'));
    await click(inDialog('取消'));
    await click(inDialog('关闭'));
    await click(button(/秘书名字/));
    await act(async () => slow.resolve(json({ success: true })));
    expect(screen.getByRole('dialog', { name: '秘书名字' })).toBeTruthy();
    expect(screen.getByText('已清除助手记住的习惯')).toBeTruthy();
  });
  it('名字保存晚到：不关掉别的对话框', async () => {
    const slow = defer();
    intercept = (url) => (url === '/api/users/me/settings' ? slow.promise : undefined);
    signIn();
    await open('/settings');
    await click(button(/秘书名字/));
    await type(within(dialog()).getByRole('textbox'), '阿福');
    await click(inDialog('保存'));
    await click(inDialog('取消'));
    await click(button('注销账户'));
    await act(async () => slow.resolve(json({ success: true, user: { ...accounts.u1, assistantName: '阿福' } })));
    expect(screen.getByRole('dialog', { name: '注销账户' })).toBeTruthy();
  });
  it('换账号后，上一个账号没回来的保存不堵住新账号的', async () => {
    intercept = (url, _, sub) => (url === '/api/users/me/settings' && sub() === 'u1' ? new Promise(() => {}) : undefined);
    signIn();
    await open('/settings');
    await type(screen.getByLabelText('工作结束'), '19:00');
    cookie.user = 'u2';
    await act(async () => { switchTabs(); });
    await flush();
    await click(link('设置'));
    await type(screen.getByLabelText('工作结束'), '20:00');
    expect(calls('/api/users/me/settings', 'PATCH')).toHaveLength(2);
  });
});
