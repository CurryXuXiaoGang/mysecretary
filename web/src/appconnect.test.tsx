// 飞书笔记各连各的飞书：详情页按服务端给的 appConnect 画连接卡片、轮询
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useEffect } from 'react';
import { NavigateFunction, useNavigate } from 'react-router-dom';
import { App } from './App';
import { testMode } from './api';
import { cookie, resetSession, signIn, subOf } from './testSession';
import { setLang } from './i18n';
import { AppConnect, Flow, PluginDetail } from './plugins/types';
import { MemoryRouter } from './testRouter';
import theme from './theme.css?raw';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const fetchMock = vi.fn();
const PATH = '/api/plugins/feishu-notes';
const calls = (url: string, method = 'GET') => fetchMock.mock.calls.filter((c) => c[0] === url && (c[1].method ?? 'GET') === method);
const writes = () => fetchMock.mock.calls.filter((c) => (c[1].method ?? 'GET') !== 'GET').map((c) => `${c[1].method} ${c[0]}`);
const checks = () => calls(`${PATH}/connection/app/check`, 'POST').length;

const account = (id: string) => ({
  id, nickname: id, assistantName: '小白', assistantAvatar: null, userAvatar: null, language: 'zh',
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, morningGreetingTime: '23:59:00', nightSummaryTime: '23:59:00',
  sleepStartTime: '23:00', sleepEndTime: '07:00', workStartTime: '09:00', workEndTime: '18:00',
  isTestAccount: id === 't1', canUseTestAccount: false,
});

const LINK = 'https://open.feishu.cn/page/launcher?user_code=AAAA-BBBB';
const LINK2 = 'https://accounts.feishu.cn/open-apis/authen/v1/authorize?state=w.2';
const waiting = (extra: Partial<Flow> = {}): Flow => ({
  state: 'waiting', step: 1, totalSteps: 2, title: '第 1 步：在飞书里创建应用', text: '打开飞书点确认，什么都不用填。', notice: null,
  link: LINK, openLabel: '打开飞书', checkLabel: '我做完了，查一下', scanHint: '用手机飞书扫一扫', expiresText: '链接 10 分钟内有效',
  retryLabel: null, reason: null, pollAfterMs: 3000, ...extra,
});
const second = () => waiting({ step: 2, title: '第 2 步：允许读写笔记表', text: '应用建好了。', link: LINK2 });
const failed = (extra: Partial<Flow> = {}) => waiting({
  state: 'failed', title: '你点了拒绝', text: '没有连接。', link: null, expiresText: null, retryLabel: '重新开始', reason: 'denied', pollAfterMs: null, ...extra,
});
const done = () => waiting({ state: 'connected', link: null, pollAfterMs: null });
const appConnect = (flow: Flow | null = null, extra: Partial<AppConnect> = {}): AppConnect => ({
  notes: ['接下来会建一个只给你用的应用。', '豆包账号可能连不上。'], buttonLabel: '同意并连接飞书',
  disconnectNote: '断开后秘书不能再读写。应用要你自己去删。', uninstallNote: null, flow, ...extra,
});

let detail: PluginDetail;
const feishu = (flow: Flow | null = null, extra: Partial<PluginDetail> = {}): PluginDetail => ({
  id: 'feishu-notes', name: '飞书笔记', intro: '说一句就记下', icon: { glyph: '笔', color: '#3370FF' }, needsAccount: true, hasDailyCard: false,
  installed: true, serviceName: '飞书', connection: 'none', kind: 'plugin', mine: false, needsFix: false, hasPlan: false,
  description: '飞书笔记的说明', dataLocation: '数据位置', willDo: ['会做的事'], cannotDo: ['碰不到的'], appConnect: appConnect(flow), ...extra,
});
const setFlow = (flow: Flow | null) => { detail.appConnect = appConnect(flow, detail.appConnect ?? {}); detail.appConnect.flow = flow; };

let intercept: (url: string, method: string) => Promise<Response> | undefined;
let checked: () => Flow | null; // check 查到什么
function server() {
  fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    if (cookie.user === null) return json({}, 401);
    const special = intercept(url, method);
    if (special) return special;
    if (url === '/api/users/me') return json(account(subOf(init)));
    if (url === '/api/plugins/builder') return json({ canCreate: false });
    if (url === PATH) return json(detail);
    if (url === `${PATH}/installation`) { detail.installed = method === 'POST'; if (!detail.installed) { detail.connection = 'none'; setFlow(null); } return json({}); }
    if (url === `${PATH}/connection/app`) { setFlow(waiting()); return json({ flow: waiting() }); }
    if (url === `${PATH}/connection/app/check`) {
      const flow = checked();
      setFlow(flow);
      if (flow?.state === 'connected') detail.connection = 'connected';
      return json({ flow });
    }
    if (url === `${PATH}/connection`) { detail.connection = 'none'; setFlow(null); return json({}); }
    if (url === '/api/billing/quota') return json({ balance: 1 });
    if (url.startsWith('/api/chat/messages')) return json([]);
    return json({});
  });
}

let go: NavigateFunction;
function Probe() {
  const navigate = useNavigate();
  useEffect(() => { go = navigate; });
  return null;
}
const wait = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const flush = async () => { for (let i = 0; i < 5; i++) await wait(); };
const open = async () => {
  render(<MemoryRouter initialEntries={['/plugins/feishu-notes']}><App /><Probe /></MemoryRouter>);
  await flush();
};
const click = async (el: Element) => { await act(async () => { fireEvent.click(el); }); await flush(); };
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
const noButton = (name: string) => expect(screen.queryByRole('button', { name })).toBeNull();
const link = () => screen.queryByRole('link', { name: '打开飞书' }) as HTMLAnchorElement | null;
const status = () => screen.getAllByRole('status').map((x) => x.textContent).join('');
const card = () => document.querySelector('.connectcard') as HTMLElement | null;
const segments = () => [...document.querySelectorAll('.connectbar i')].map((x) => x.className === 'on');
const dialog = () => screen.getByRole('dialog');
const defer = () => { let resolve!: (r: Response) => void; const promise = new Promise<Response>((r) => { resolve = r; }); return { promise, resolve }; };
const setVisible = async (state: 'hidden' | 'visible') => {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
  await flush();
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
  localStorage.clear();
  setLang('zh', false);
  resetSession();
  signIn();
  detail = feishu();
  intercept = () => undefined;
  checked = () => detail.appConnect!.flow;
  fetchMock.mockReset();
  server();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('没连上，还没开始', () => {
  it('说明逐行在按钮上面，按钮文字用服务端给的；不点不发任何请求', async () => {
    await open();
    const notes = screen.getByText('接下来会建一个只给你用的应用。');
    expect(screen.getByText('豆包账号可能连不上。')).toBeTruthy();
    expect(notes.compareDocumentPosition(button('同意并连接飞书')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(card()).toBeNull();
    await wait(60_000);
    expect(writes()).toEqual([]);
  });
  it('需要重新连接：原来的警示语照旧', async () => {
    detail = feishu(null, { connection: 'needs_reauth', appConnect: appConnect(null, { buttonLabel: '重新授权飞书' }) });
    await open();
    expect(screen.getByText('授权已失效，需要重新连接飞书')).toBeTruthy();
    expect(button('重新授权飞书')).toBeTruthy();
  });
  it('没安装：点了先装再开始，出卡片', async () => {
    detail = feishu(null, { installed: false });
    await open();
    await click(button('同意并连接飞书'));
    expect(writes()).toEqual([`POST ${PATH}/installation`, `POST ${PATH}/connection/app`]);
    expect(screen.getByText('第 1 步：在飞书里创建应用')).toBeTruthy();
    expect(button('卸载')).toBeTruthy();
    noButton('同意并连接飞书');
    expect(screen.queryByText('豆包账号可能连不上。')).toBeNull();
  });
  it('开始失败（429）：说明原因，按钮还在，能再点', async () => {
    await open();
    intercept = (url) => (url === `${PATH}/connection/app` ? Promise.resolve(json({ message: '点得太快了' }, 429)) : undefined);
    await click(button('同意并连接飞书'));
    expect(screen.getByRole('alert').textContent).toContain('点得太快了');
    expect(button('同意并连接飞书').disabled).toBe(false);
  });
  it('appConnect 为 null：还是原来那个按钮，走 connection/start', async () => {
    detail = feishu(null, { appConnect: null });
    intercept = (url) => (url === `${PATH}/connection/start` ? Promise.resolve(json({ message: '停在这' }, 500)) : undefined);
    await open();
    await click(button('同意并连接飞书'));
    expect(writes()).toEqual([`POST ${PATH}/connection/start`]);
    expect(card()).toBeNull();
  });
});

describe('进行中的卡片', () => {
  it('进度、标题、说明、打开飞书（新标签页）、有效期、查一下；不显示主按钮和说明', async () => {
    detail = feishu(waiting({ notice: '上一个链接过期了，换了一个新的' }));
    await open();
    expect(segments()).toEqual([true, false]);
    expect(status()).toContain('第 1 步：在飞书里创建应用');
    expect(status()).toContain('打开飞书点确认');
    expect(status()).toContain('换了一个新的');
    expect([link()!.getAttribute('href'), link()!.target, link()!.rel]).toEqual([LINK, '_blank', 'noopener noreferrer']);
    expect(screen.getByText('链接 10 分钟内有效')).toBeTruthy();
    expect(button('我做完了，查一下')).toBeTruthy();
    expect(card()!.querySelector('.qrbox svg')).toBeTruthy();
    expect(screen.getByText('用手机飞书扫一扫')).toBeTruthy();
    noButton('同意并连接飞书');
    expect(screen.queryByText('豆包账号可能连不上。')).toBeNull();
  });
  it('重新授权只有一段', async () => {
    detail = feishu(waiting({ totalSteps: 1 }), { connection: 'needs_reauth' });
    await open();
    expect(segments()).toEqual([true]);
  });
  it.each(['http://open.feishu.cn/a', 'https://feishu.cn.evil.example/a', 'https://evilfeishu.cn/a', 'javascript:alert(1)', 'https://open.larksuite.com/a', '不是地址'])(
    '链接 %s：不给打开，不画二维码', async (bad) => {
      detail = feishu(waiting({ link: bad }));
      await open();
      expect(link()).toBeNull();
      expect(card()!.querySelector('.qrbox')).toBeNull();
      expect(button('我做完了，查一下')).toBeTruthy();
    });
  it('feishu.cn 本身也行', async () => {
    detail = feishu(waiting({ link: 'https://feishu.cn/a' }));
    await open();
    expect(link()).toBeTruthy();
  });
  it('二维码只在有鼠标、够宽的地方显示', () => {
    expect(theme).toMatch(/\.qrbox\{display:none\}/);
    expect(theme).toMatch(/@media \(hover:hover\) and \(pointer:fine\) and \(min-width:640px\)\{\.qrbox\{display:flex/);
  });
});

describe('二维码大小', () => {
  it.each([300, 120])('链接长 %i：每格 4 个像素，四周留 4 格白边', async (n) => {
    const long = 'https://open.feishu.cn/a?x='.padEnd(n, 'aB3-');
    detail = feishu(waiting({ link: long }));
    await open();
    const svg = card()!.querySelector('.qrbox svg') as SVGElement;
    const [min, , size] = svg.getAttribute('viewBox')!.split(' ').map(Number);
    expect(min).toBe(-4);
    expect(svg.style.width).toBe(`${size * 4}px`);
  });
});

describe('换语言', () => {
  // 服务端按请求语言给字
  const english = (init: RequestInit) => (init.headers as Record<string, string>)['Accept-Language'] === 'en';
  beforeEach(() => {
    const zh = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
      if (url === PATH && english(init)) return json({ ...detail, intro: 'Say it', appConnect: appConnect(waiting({ title: 'Step 1: Create the app' })) });
      if (url === '/api/plugins') return json([{ ...detail, intro: english(init) ? 'Say it' : '说一句就记下' }]);
      return zh(url, init);
    });
  });
  const toEnglish = () => click(screen.getAllByRole('button', { name: 'English' })[0]);

  it('详情页重取一次：卡片留着，换成英文', async () => {
    detail = feishu(waiting());
    await open();
    const box = card();
    await toEnglish();
    expect(card()).toBe(box);
    expect(status()).toContain('Step 1: Create the app');
    expect(screen.getByText('Say it')).toBeTruthy();
    expect(calls(PATH)).toHaveLength(2);
  });
  it('换语言前发出、之后才回来的查询不画上去', async () => {
    detail = feishu(waiting());
    const slow = defer();
    intercept = (url) => (url.endsWith('/check') ? slow.promise : undefined);
    await open();
    await wait(3000);
    await toEnglish();
    await act(async () => slow.resolve(json({ flow: waiting() })));
    await flush();
    expect(status()).toContain('Step 1: Create the app');
  });
  it('插件列表也重取', async () => {
    await open();
    await act(async () => { await go('/plugins'); });
    await flush();
    await toEnglish();
    expect(screen.getByText('Say it')).toBeTruthy();
  });
});

describe('轮询', () => {
  beforeEach(() => { detail = feishu(waiting()); });

  it('进页面后隔 pollAfterMs 查一次', async () => {
    await open();
    expect(checks()).toBe(0);
    await wait(2999);
    expect(checks()).toBe(0);
    await wait(1);
    expect(checks()).toBe(1);
    await wait(3000);
    expect(checks()).toBe(2);
  });
  it('pollAfterMs 为 null 不查', async () => {
    detail = feishu(failed());
    await open();
    await wait(60_000);
    expect(checks()).toBe(0);
  });
  it('页面看不见就停，回来马上查一次', async () => {
    await open();
    await setVisible('hidden');
    await wait(60_000);
    expect(checks()).toBe(0);
    await setVisible('visible');
    expect(checks()).toBe(1);
    await wait(3000);
    expect(checks()).toBe(2);
  });
  it('离开页面就停', async () => {
    await open();
    await act(async () => { await go('/plugins'); });
    await wait(60_000);
    expect(checks()).toBe(0);
  });
  it.each([['断网', () => Promise.reject(new TypeError('offline'))], ['502', () => Promise.resolve(json({}, 502))]] as const)(
    '查询失败（%s）：卡片留着，5 秒后再试', async (_what, fail) => {
      intercept = (url) => (url.endsWith('/check') ? fail() : undefined);
      await open();
      await wait(3000);
      expect(checks()).toBe(1);
      expect(screen.getByText('第 1 步：在飞书里创建应用')).toBeTruthy();
      expect(screen.queryByRole('alert')).toBeNull();
      await wait(4999);
      expect(checks()).toBe(1);
      await wait(1);
      expect(checks()).toBe(2);
    });
  it('「查一下」：进了第 2 步，卡片和按钮还是原来那个节点，焦点不丢，读屏听得到', async () => {
    await open();
    const [box, check, region] = [card(), button('我做完了，查一下'), card()!.querySelector('[role=status]')];
    check.focus();
    checked = second;
    await click(check);
    expect(card()).toBe(box);
    expect(card()!.querySelector('[role=status]')).toBe(region);
    expect(button('我做完了，查一下')).toBe(check);
    expect(document.activeElement).toBe(check);
    expect(region!.textContent).toContain('第 2 步');
    expect(segments()).toEqual([true, true]);
    expect(link()!.getAttribute('href')).toBe(LINK2);
  });
  it('查到失败：说原因，焦点挪到卡片上；重新开始调第一个接口', async () => {
    await open();
    button('我做完了，查一下').focus();
    checked = () => failed();
    await click(button('我做完了，查一下'));
    expect(status()).toContain('你点了拒绝');
    expect(segments()).toEqual([]); // 失败只有标题、说明和按钮
    expect(link()).toBeNull();
    noButton('我做完了，查一下');
    expect(document.activeElement).toBe(card());
    await click(button('重新开始'));
    expect(writes().filter((w) => w === `POST ${PATH}/connection/app`)).toHaveLength(1);
    expect(screen.getByText('第 1 步：在飞书里创建应用')).toBeTruthy();
  });
  it('查到连上了：重取详情，显示已连接，停止查询', async () => {
    await open();
    checked = done;
    await wait(3000);
    await flush();
    expect(screen.getByText('已连接飞书')).toBeTruthy();
    expect(card()).toBeNull();
    expect(screen.getByRole('link', { name: '打开' })).toBeTruthy();
    await wait(60_000);
    expect(checks()).toBe(1);
  });
  it('查到 flow 没了：重取详情，回到说明和主按钮', async () => {
    await open();
    checked = () => null;
    await wait(3000);
    await flush();
    expect(card()).toBeNull();
    expect(button('同意并连接飞书')).toBeTruthy();
  });
  it('查的时候卸载了：晚到的结果不再画出来', async () => {
    const slow = defer();
    intercept = (url) => (url.endsWith('/check') ? slow.promise : undefined);
    await open();
    await wait(3000);
    await click(button('卸载'));
    await click(within(dialog()).getByRole('button', { name: '卸载' }));
    await act(async () => slow.resolve(json({ flow: second() })));
    await flush();
    expect(screen.queryByText('第 2 步：允许读写笔记表')).toBeNull();
    expect(button('同意并连接飞书')).toBeTruthy();
  });
  it('查的时候切到了测试账户：旧账户的结果不画到新账户的页面上', async () => {
    const slow = defer();
    intercept = (url) => (url.endsWith('/check') ? slow.promise : undefined);
    await open();
    await wait(3000);
    testMode.enter();
    await act(async () => { window.dispatchEvent(new StorageEvent('storage', { key: 'testMode' })); });
    await flush();
    detail = feishu();
    await act(async () => { await go('/plugins/feishu-notes'); });
    await flush();
    await act(async () => slow.resolve(json({ flow: second() })));
    await flush();
    expect(screen.queryByText('第 2 步：允许读写笔记表')).toBeNull();
  });
  it('别的标签页切了账户、本页还没收到通知：不再发查询', async () => {
    await open();
    testMode.enter();
    await wait(60_000);
    expect(checks()).toBe(0);
  });
});

describe('确认框', () => {
  it('断开用 disconnectNote', async () => {
    detail = feishu(null, { connection: 'connected' });
    await open();
    await click(button('断开连接'));
    expect(dialog().textContent).toContain('应用要你自己去删');
  });
  it('appConnect 为 null 的断开还是原来那句', async () => {
    detail = feishu(null, { connection: 'connected', appConnect: null });
    await open();
    await click(button('断开连接'));
    expect(dialog().textContent).not.toContain('应用要你自己去删');
    expect(dialog().querySelector('p')!.textContent).toContain('飞书');
  });
  it('卸载：uninstallNote 有值时在原来那句后面另起一段', async () => {
    detail = feishu(null, { connection: 'connected', appConnect: appConnect(null, { uninstallNote: '飞书里的应用要你自己删。' }) });
    await open();
    await click(button('卸载'));
    expect([...dialog().querySelectorAll('p')].map((p) => p.textContent)).toEqual([expect.any(String), '飞书里的应用要你自己删。']);
  });
  it('卸载：没有 uninstallNote 就只有原来那句', async () => {
    detail = feishu(null, { connection: 'connected' });
    await open();
    await click(button('卸载'));
    expect(dialog().querySelectorAll('p')).toHaveLength(1);
  });
});

it('不往浏览器里存东西', async () => {
  await open();
  const before = { ...localStorage, ...sessionStorage };
  await click(button('同意并连接飞书'));
  await wait(3000);
  expect({ ...localStorage, ...sessionStorage }).toEqual(before);
});

