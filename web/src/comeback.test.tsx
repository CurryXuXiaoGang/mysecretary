import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { App } from './App';
import { setLang, t } from './i18n';
import { resetSession, signIn, switchTabs } from './testSession';
import { MemoryRouter } from './testRouter';

// 电脑上一直开着网页，这期间手机上改了东西（直接改下面这些变量），人再回来
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const fetchMock = vi.fn();
const calls = (part: string) => fetchMock.mock.calls.filter((c) => (c[1]?.method ?? 'GET') === 'GET' && c[0].includes(part)).length;
type Row = { id: string; title: string; day: string };
let me: Record<string, unknown>;
let account = 0; // 主页按账号记住位置，每个用例换一个账号
let tasks: Row[];
let messages: { id: string; role: 1 | 2; content: string; createdAt: string }[];
let balance: number;
let offline: boolean;
let gate: Promise<void> | null; // 除了资料，别的请求都等它
let reply: ReadableStreamDefaultController<Uint8Array>;
let plugin: Record<string, unknown>;
let done: number;

const said = (content: string, role: 1 | 2 = 1) => messages.push({ id: `s${messages.length + 1}`, role, content, createdAt: new Date().toISOString() });
const at = (...x: [number, number, number, number, number?, number?]) => vi.setSystemTime(new Date(x[0], x[1] - 1, x[2], x[3], x[4] ?? 0, x[5] ?? 0));
const pass = (seconds: number) => vi.setSystemTime(Date.now() + seconds * 1000);
const settle = () => act(async () => { await new Promise((r) => setTimeout(r)); });
const fire = async (target: Window | Document, type: string, more = {}) => { await act(async () => { target.dispatchEvent(Object.assign(new Event(type), more)); }); await settle(); };
const see = (state: string) => { // 切走、切回标签页
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
  return fire(document, 'visibilitychange');
};
const touch = () => fire(window, 'pointermove');
// 去拿手机，过一会儿回来动一下鼠标
const comeBack = async () => { pass(15); await touch(); };
const show = async (path = '/') => { render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>); await settle(); };
const click = async (el: Element) => { await act(async () => { fireEvent.click(el); }); await settle(); };
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
const input = () => screen.getByRole('textbox') as HTMLTextAreaElement;
const type = (value: string) => fireEvent.change(input(), { target: { value } });
const text = () => document.body.textContent!;
const picked = () => document.querySelector('.grid [aria-pressed=true]')?.firstChild?.textContent;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  at(2026, 12, 24, 8);
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
  localStorage.clear();
  setLang('zh', false);
  me = {
    id: `u${++account}`, nickname: '阿明', assistantName: '小白', language: 'zh', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    morningGreetingTime: '23:59:00', nightSummaryTime: '23:59:00', sleepStartTime: '23:00', sleepEndTime: '07:00', workStartTime: '09:00', workEndTime: '18:00',
  };
  tasks = [{ id: '1', title: '部门周会', day: '2026-12-24' }];
  messages = [];
  said('早就说过的话');
  balance = 10;
  offline = false;
  gate = null;
  done = 27;
  plugin = {
    id: 'u-1', name: '体重记录', icon: { glyph: '重', color: '#2563EB' }, intro: '说一句就记下', installed: true, kind: 'recipe', mine: true,
    needsAccount: false, connection: null, serviceName: null, description: '', dataLocation: '', willDo: ['每天 21:00 手机提醒你'], cannotDo: [],
  };
  resetSession();
  signIn();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
    if (offline) throw new TypeError('offline');
    if (gate && url !== '/api/users/me') await gate;
    const to = new URL(url, 'http://x');
    const full = (x: Row) => ({ ...x, level: 4, description: null, periodStart: x.day, periodEnd: x.day, startTime: null, endTime: null, estimatedDurationMin: null, status: 1, ancestors: [] });
    if (to.pathname === '/api/users/me') return json(me);
    if (to.pathname === '/api/billing/quota') return json({ balance, estimatedReplies: Math.floor(balance / 2) });
    if (to.pathname === '/api/plugins') return json([plugin]);
    if (to.pathname === '/api/plugins/u-1') return json(plugin);
    if (to.pathname === '/api/plugins/daily-cards') return json([{ pluginId: 'news', pluginName: '每日AI新闻', card: { blocks: [{ type: 'text', text: '今天的新闻' }] } }]);
    if (to.pathname === '/api/tasks/review') return json({ view: 'month', period: '2026-12', start: '2026-12-01', end: '2026-12-31', previous: null, next: null, planned: 42, done, percent: 64, periods: [], postponed: [] });
    if (to.pathname === '/api/tasks/calendar-marks') return json({ marks: {} });
    if (to.pathname === '/api/tasks/today') return json({ tasks: [] });
    if (to.pathname === '/api/tasks') return json({ tasks: tasks.filter((x) => x.day === to.searchParams.get('date')).map(full) });
    if (to.pathname.startsWith('/api/tasks/')) return json(full(tasks.find((x) => to.pathname.endsWith(`/${x.id}`))!));
    if (to.pathname === '/api/chat/messages' && init.method === 'POST') return new Response(new ReadableStream({ start(c) { reply = c; } }));
    if (to.pathname === '/api/chat/messages') return json(messages.slice(-20));
    return json({});
  });
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('换回来就是最新的', () => {
  it('Scenario 手机上刚加了任务：回来动一下鼠标，任务和对话都有了；草稿还在，不闪成加载中', async () => {
    await show();
    type('写到一半');
    tasks.push({ id: '2', title: '去接孩子', day: '2026-12-24' });
    said('今天 16:00 去接孩子');
    let open!: () => void;
    gate = new Promise((r) => { open = r; });
    await comeBack();
    expect(text()).toContain('部门周会');
    expect(text()).toContain('早就说过的话');
    expect(text()).not.toContain('加载中');
    await act(async () => open());
    await settle();
    expect(text()).toContain('去接孩子');
    expect(text()).toContain('今天 16:00 去接孩子');
    expect(input().value).toBe('写到一半');
  });

  it('一直在用（不到 15 秒就碰一下）不重取；键盘、滚轮、手指松开也算碰过', async () => {
    await show();
    const before = calls('/api/');
    for (const x of ['pointermove', 'keydown', 'wheel', 'pointerup', 'pointermove']) { pass(14); await fire(window, x); }
    expect(calls('/api/')).toBe(before);
    for (const x of ['pointermove', 'keydown', 'wheel', 'pointerup']) {
      const n = calls('/tasks?date=');
      pass(15);
      await fire(window, x);
      expect(calls('/tasks?date='), x).toBe(n + 1);
    }
  });

  it('切回标签页、换回这个程序马上重取，各算一次；紧接着动鼠标不再取', async () => {
    await show();
    const n = calls('/tasks?date=');
    await act(async () => switchTabs());
    await settle();
    await touch();
    expect(calls('/tasks?date=')).toBe(n + 1);
    await fire(window, 'blur');
    await fire(window, 'focus');
    expect(calls('/tasks?date=')).toBe(n + 2);
    // 切走再切回标签页：先收到哪个通知都只取一次
    for (const order of [['blur', 'hidden', 'visible', 'focus'], ['hidden', 'blur', 'focus', 'visible']]) {
      const before = calls('/tasks?date=');
      for (const x of order) await (x === 'hidden' || x === 'visible' ? see(x) : fire(window, x));
      expect(calls('/tasks?date='), order.join()).toBe(before + 1);
    }
    const last = calls('/tasks?date=');
    // 在页面里从一个框点到另一个框不算
    await act(async () => { input().focus(); input().blur(); input().focus(); });
    expect(calls('/tasks?date=')).toBe(last);
  });

  it('手指还按着不取，松开才取：不然列表可能赶在点击之前挪动；滑动页面也算碰过', async () => {
    await show();
    for (const x of ['pointerup', 'pointercancel']) { // 手指滑动页面时，松开发的是 pointercancel
      const n = calls('/tasks?date=');
      pass(15);
      await fire(window, 'pointermove', { buttons: 1 });
      expect(calls('/tasks?date=')).toBe(n);
      await fire(window, x);
      expect(calls('/tasks?date='), x).toBe(n + 1);
    }
  });

  it('在后台打开的标签页：第一次切过来也算回来', async () => {
    await see('hidden');
    await show();
    const n = calls('/tasks?date=');
    await see('visible');
    expect(calls('/tasks?date=')).toBe(n + 1);
  });

  it('切走以后页面自己换了地址，又在别处换了账号：切回来就是新账号的', async () => {
    await show('/task/1');
    let open!: () => void;
    gate = new Promise((r) => { open = r; });
    await click(button('删除'));
    await see('hidden');
    await act(async () => open()); // 切走以后才删完，自己回主页
    await settle();
    expect(text()).toContain('早就说过的话');
    me = { ...me, id: 'other', nickname: '阿红' };
    await see('visible');
    await click(screen.getByRole('link', { name: '设置' }));
    expect(text()).toContain('阿红');
  });

  it('Scenario 开着过夜：选中今天，照常问候、出每日卡片；当天只出一次', async () => {
    me = { ...me, morningGreetingTime: '07:00:00', nightSummaryTime: '21:00:00' };
    at(2026, 12, 24, 22);
    await show();
    expect(picked()).toBe('24');
    tasks.push({ id: '2', title: '圣诞采购', day: '2026-12-25' });
    at(2026, 12, 25, 8);
    await touch();
    expect(picked()).toBe('25');
    expect(text()).toContain('圣诞采购');
    expect(screen.getAllByText('今天的新闻')).toHaveLength(2); // 昨天一张，今天一张
    expect(text().split('早上好')).toHaveLength(2);
    await comeBack();
    expect(screen.getAllByText('今天的新闻')).toHaveLength(2);
    expect(text().split('早上好')).toHaveLength(2);
  });

  it('点过「今天」那一格的也跟到新的今天；选了别的日期的不动；跨月时月历翻过去', async () => {
    at(2026, 12, 31, 20);
    await show();
    await click(button('30'));
    await click(button('31'));
    at(2027, 1, 1, 9);
    await touch();
    expect([picked(), screen.queryByText('2027年1月') !== null]).toEqual(['1', true]);
    await click(button('5'));
    at(2027, 1, 2, 9);
    await touch();
    expect(picked()).toBe('5');
  });

  it('前一晚点了「明天」：到了那天它就是今天，再过一夜也跟着走', async () => {
    at(2026, 12, 24, 20);
    await show();
    await click(button('25'));
    at(2026, 12, 25, 9);
    await touch();
    expect(picked()).toBe('25');
    at(2026, 12, 26, 9);
    await touch();
    expect(picked()).toBe('26');
  });

  it('正翻着别的月份：过了零点也不把月历翻走', async () => {
    await show();
    await click(button('下个月'));
    at(2026, 12, 25, 9);
    await touch();
    expect(screen.queryByText('2027年1月')).not.toBeNull();
  });

  it('正在回复时不取，等回复结束；回复失败也算结束', async () => {
    for (const ending of ['data: {"type":"done"}\n\n', 'data: {"type":"error","message":"回复失败了"}\n\n']) {
      await show();
      type('加一个');
      await click(button('发送'));
      const n = calls('/tasks') + calls('/chat') + calls('/billing');
      tasks.push({ id: `t${tasks.length}`, title: `健身${tasks.length}`, day: '2026-12-24' });
      said(`手机上说的${tasks.length}`);
      await comeBack();
      expect(calls('/tasks') + calls('/chat') + calls('/billing')).toBe(n);
      await act(async () => { reply.enqueue(new TextEncoder().encode(ending)); reply.close(); });
      await settle();
      expect(text()).toContain(`健身${tasks.length - 1}`);
      expect(text()).toContain(`手机上说的${tasks.length}`);
      cleanup();
    }
  });

  it('回复途中人回来过，随后断线，其实已经答完了：答案出来，「网络连接失败」就没了', async () => {
    await show();
    type('加一个');
    await click(button('发送'));
    await comeBack();
    said('加一个');
    said('加好了', 2);
    await act(async () => reply.close());
    await settle();
    expect(text()).toContain('加好了');
    expect(text()).not.toContain(t('errorNetwork'));
  });

  it('主页正在回复时去了设置、复盘，人又回来：回复结束以后，点数和打勾的数也是新的', async () => {
    const leaveMidReply = async (...links: RegExp[]) => {
      await show();
      type('把晨跑打勾');
      await click(button('发送'));
      for (const name of links) await click(screen.getByRole('link', { name }));
      await comeBack();
    };
    const finish = async () => { await act(async () => { reply.enqueue(new TextEncoder().encode('data: {"type":"done"}\n\n')); reply.close(); }); await settle(); };
    await leaveMidReply(/^设置$/);
    expect(text()).toContain('10 点');
    balance = 8; // 回复完才扣
    await finish();
    expect(text()).toContain('8 点');
    cleanup();
    await leaveMidReply(/^设置$/, /复盘/);
    expect(text()).toContain('打勾 27 件');
    done = 28;
    await finish();
    expect(text()).toContain('打勾 28 件');
  });

  it('测试数据在手机上清空了：回来只剩现在有的', async () => {
    await show();
    expect(text()).toContain('早就说过的话');
    messages = [{ id: 's9', role: 1, content: '清空以后说的', createdAt: new Date().toISOString() }];
    await comeBack();
    expect(text()).toContain('清空以后说的');
    expect(text()).not.toContain('早就说过的话');
  });

  it('断网时回来：旧内容都在，不冒出原因；过 5 秒再动一下就再试，不用等满 15 秒', async () => {
    await show();
    offline = true;
    await comeBack();
    expect(text()).toContain('部门周会');
    expect(text()).toContain('早就说过的话');
    expect(text()).not.toContain(t('errorNetwork'));
    offline = false;
    said('网好了');
    for (let i = 0; i < 4; i++) { pass(1); await touch(); }
    expect(text()).not.toContain('网好了');
    pass(1);
    await touch();
    expect(text()).toContain('网好了');
  });

  it('没网时回来，接着点进别的页面：网好了，过 5 秒照样自己恢复', async () => {
    await show();
    offline = true;
    await comeBack();
    await click(screen.getByRole('link', { name: /部门周会/ }));
    expect(text()).toContain(t('errorNetwork'));
    offline = false;
    for (let i = 0; i < 5; i++) { pass(1); await touch(); }
    expect(text()).not.toContain(t('errorNetwork'));
    expect(calls('/api/tasks/1')).toBe(2);
  });

  it('上一句没发出去：原因还留着；它的回答后来有了，原因就没了', async () => {
    await show();
    offline = true;
    type('没网时说的');
    await click(button('发送'));
    offline = false;
    await comeBack();
    expect(text()).toContain('没网时说的');
    expect(text()).toContain(t('errorNetwork'));
    said('没网时说的');
    said('好的', 2);
    await comeBack();
    expect(text().split('没网时说的')).toHaveLength(2);
    expect(text()).toContain('好的');
    expect(text()).not.toContain(t('errorNetwork'));
  });

  it('一开始没取到聊天记录：回来时取到了，原因就没了', async () => {
    const normal = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url: string, init: RequestInit) => (url.startsWith('/api/chat') ? json({ message: '服务器开小差了' }, 500) : normal(url, init)));
    await show();
    expect(text()).toContain('服务器开小差了');
    fetchMock.mockImplementation(normal);
    await comeBack();
    expect(text()).toContain('早就说过的话');
    expect(text()).not.toContain('服务器开小差了');
  });

  it('Scenario 在手机上充好了：横幅没了，能直接输入', async () => {
    balance = 0;
    await show();
    expect(input().disabled).toBe(true);
    balance = 500;
    await comeBack();
    expect(screen.queryByText(t('chatNoCreditsBanner'))).toBeNull();
    expect(input().disabled).toBe(false);
  });

  it('设置页的点数、复盘的数字、任务详情和它下面的聊天、插件详情也都重取', async () => {
    await show('/settings');
    balance = 300;
    await comeBack();
    expect(text()).toContain('300 点');
    cleanup();
    await show('/review');
    done = 28;
    await comeBack();
    expect(text()).toContain('打勾 28 件');
    cleanup();
    await show('/task/1');
    tasks[0].title = '部门周会改到下午';
    said('把周会改到下午');
    await comeBack();
    expect(text()).toContain('部门周会改到下午');
    expect(text()).toContain('把周会改到下午');
    cleanup();
    await show('/plugins/u-1');
    plugin.willDo = ['每天 22:00 手机提醒你'];
    await comeBack();
    expect(text()).toContain('每天 22:00 手机提醒你');
  });

  it('账号的语言在手机上改了：没在这个浏览器里选过的跟着变，选过的不变', async () => {
    await show('/plugins/u-1');
    me = { ...me, language: 'en' };
    await comeBack();
    expect(button('Uninstall')).toBeTruthy();
    // 插件的文字由服务端按语言给：换好语言再取
    const last = fetchMock.mock.calls.filter((c) => c[0] === '/api/plugins/u-1').at(-1)!;
    expect(last[1].headers['Accept-Language']).toBe('en');
    cleanup();
    setLang('zh', true);
    await show('/settings');
    await comeBack();
    expect(text()).toContain('设置');
  });

  it('聊过以后再进任务详情、再回主页，各只取一次', async () => {
    await show();
    type('加一个');
    await click(button('发送'));
    await act(async () => { reply.enqueue(new TextEncoder().encode('data: {"type":"done"}\n\n')); reply.close(); });
    await settle();
    await click(screen.getByRole('link', { name: /部门周会/ }));
    expect(calls('/api/tasks/1')).toBe(1);
    const n = calls('/tasks?date=');
    await click(button('返回'));
    expect(calls('/tasks?date=')).toBe(n + 1);
  });
});
