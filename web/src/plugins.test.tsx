import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useEffect } from 'react';
import { NavigateFunction, useLocation, useNavigate } from 'react-router-dom';
import { App } from './App';
import { testMode } from './api';
import { todayKey } from './calendar/model';
import { cookie, gone as redirected, resetSession, signIn as login, subOf, switchTabs } from './testSession';
import { setLang } from './i18n';
import { leave } from './plugins/leave';
import { PluginDetail } from './plugins/types';
import { MemoryRouter } from './testRouter';

vi.mock('./plugins/leave', () => ({ leave: vi.fn() })); // jsdom 不能真的跳转

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const fetchMock = vi.fn();
const calls = (url: string, method = 'GET') => fetchMock.mock.calls.filter((c) => c[0] === url && (c[1].method ?? 'GET') === method);
// 除了读取以外发出的请求，按先后
const writes = () => fetchMock.mock.calls.filter((c) => (c[1].method ?? 'GET') !== 'GET').map((c) => `${c[1].method} ${c[0]}`);

const account = (id: string, nickname: string, extra = {}) => ({
  id, nickname, assistantName: '小白', assistantAvatar: null, userAvatar: null, language: 'zh',
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, morningGreetingTime: '23:59:00', nightSummaryTime: '23:59:00',
  sleepStartTime: '23:00', sleepEndTime: '07:00', workStartTime: '09:00', workEndTime: '18:00',
  isTestAccount: false, canUseTestAccount: false, ...extra,
});
const accounts: Record<string, object> = { u1: account('u1', '阿明'), u2: account('u2', '别人'), t1: account('t1', '测试员', { isTestAccount: true }) };

const plugin = (id: string, name: string, intro: string, extra: Partial<PluginDetail> = {}): PluginDetail => ({
  id, name, intro, icon: { glyph: name[0], color: '#3370FF' }, needsAccount: false, hasDailyCard: false, installed: false,
  serviceName: null, connection: null, kind: 'plugin', mine: false, needsFix: false, hasPlan: false,
  description: `${name}的说明`, dataLocation: `${name}的数据位置`, willDo: [`${name}会做的事`], cannotDo: [`${name}碰不到的`], planStart: null, ...extra,
});
const news = (extra = {}) => plugin('ai-news', '每日AI新闻', '每天挑几条 AI 新闻', extra);
const notes = (extra = {}) => plugin('feishu-notes', '飞书笔记', '说一句就记下', { needsAccount: true, serviceName: '飞书', connection: 'none', ...extra });
const plan = (extra = {}) => plugin('speaking-12w', '表达力 12 周', '说得清楚、有条理', { kind: 'plan', hasPlan: true, ...extra });
const pushups = (extra = {}) => plugin('u-9', '俯卧撑', '一共 12 周，每周 3 次', { kind: 'plan', mine: true, hasPlan: true, installed: true, planStart: '开始练俯卧撑', ...extra }); // 自己建的，只有练习计划
const water = (extra = {}) => plugin('u-7', '喝水', '说一句，就记下杯数', { kind: 'recipe', mine: true, ...extra });
const weight = (extra = {}) => water({ reminder: { times: ['21:00'], days: [1, 2, 3, 4, 5, 6, 7], text: '喝了几杯？', schedule: '每天 21:00' }, ...extra });
const broken = (extra = {}) => plugin('u-8', '背单词', '', { kind: 'recipe', mine: true, needsFix: true, installed: true, ...extra });

const STAYS = '已经排好的练习还在日程里，以后不再排新的。都不要了，跟秘书说一声'; // 删除有练习计划的插件时多一句

let shelf: Record<string, PluginDetail[]>; // 每个账户能用的插件
let intercept: (url: string, method: string, sub: () => string) => Promise<Response> | undefined;
const gone = () => json({ message: '插件不存在' }, 404);
const AUTHORIZE = 'https://open.feishu.cn/open-apis/authen/v1/authorize?state=w.1';

function pluginsApi(url: string, method: string, sub: string) {
  if (url === '/api/plugins') return json(shelf[sub]);
  if (url === '/api/plugins/builder') return json({ canCreate: false }); // 能新建的在 builder.test.tsx 里
  const [, mine, id, rest] = /^\/api\/plugins\/(mine\/)?([^/]+)(?:\/(.+))?$/.exec(url)!;
  const found = shelf[sub].find((p) => p.id === id);
  if (!found) return gone();
  if (mine) {
    shelf[sub] = shelf[sub].filter((p) => p !== found);
    return new Response(null, { status: 204 });
  }
  if (!rest) return found.needsFix ? gone() : json(found);
  if (rest === 'installation') {
    found.installed = method === 'POST';
    if (found.needsAccount && !found.installed) found.connection = 'none'; // 卸载时连接一起删掉
    return json({ installed: found.installed });
  }
  if (rest === 'connection/start') {
    return found.installed ? json({ authorizeUrl: AUTHORIZE }) : json({ message: '请先安装这个插件' }, 403);
  }
  found.connection = 'none'; // DELETE connection
  return json({ connected: false });
}

function server() {
  fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    if (cookie.user === null) return json({}, 401);
    const sub = () => subOf(init);
    const special = intercept(url, method, sub);
    if (special) return special;
    if (url.startsWith('/api/plugins')) return pluginsApi(url, method, sub());
    if (url === '/api/users/me') return json(accounts[sub()]);
    if (url === '/api/billing/quota') return json({ balance: 128 });
    if (url.startsWith('/api/chat/messages')) return json([]);
    return json({});
  });
}

let go: NavigateFunction;
function Probe() {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  useEffect(() => { go = navigate; });
  return <output data-testid="path">{pathname + search}</output>;
}
const path = () => screen.getByTestId('path').textContent;
const flush = () => act(async () => { await new Promise((r) => setTimeout(r)); });
const open = async (...at: string[]) => {
  render(<MemoryRouter initialEntries={at} initialIndex={at.length - 1}><App /><Probe /></MemoryRouter>);
  await flush();
};
const browserBack = async () => { await act(async () => { await go(-1); }); await flush(); };
const click = async (el: Element) => { await act(async () => { fireEvent.click(el); }); await flush(); };
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
const link = (name: string | RegExp) => screen.getByRole('link', { name });
const noButton = (name: string) => expect(screen.queryByRole('button', { name })).toBeNull();
const dialog = () => screen.getByRole('dialog');
const inDialog = (name: string) => within(dialog()).getByRole('button', { name });
const group = (name: string) => within(screen.getByRole('region', { name }));
const row = (name: string) => within(screen.getByText(name).closest('li') as HTMLElement);
const alert = () => screen.getByRole('alert').textContent;
const defer = () => { let resolve!: (r: Response) => void; const promise = new Promise<Response>((r) => { resolve = r; }); return { promise, resolve }; };
const settle = async (slow: ReturnType<typeof defer>, res: Response) => { await act(async () => slow.resolve(res)); await flush(); };
const offline = () => Promise.reject(new TypeError('offline'));
const visible = async () => { await act(async () => { switchTabs(); }); await flush(); };
const signIn = (id = 'u1') => { if (id === 't1') testMode.enter(); else login(id); };
// 别的标签页切到了测试账户、本页还没收到通知
const swapped = () => testMode.enter();
// 别的标签页切到了测试账户，通知也到了
const switchAccount = async () => {
  swapped();
  await act(async () => { window.dispatchEvent(new StorageEvent('storage', { key: 'testMode' })); });
  await flush();
};

beforeEach(() => {
  localStorage.clear();
  setLang('zh', false);
  resetSession();
  signIn();
  shelf = { u1: [news({ installed: true }), notes(), plan()], u2: [news()], t1: [news()] };
  intercept = () => undefined;
  fetchMock.mockReset();
  vi.mocked(leave).mockReset().mockReturnValue(new Promise(() => {})); // 走成了：这一页不会再收到什么
  server();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('插件入口', () => {
  it('从主页顶栏进列表，返回回到主页，没发出的草稿还在', async () => {
    await open('/');
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '写到一半' } });
    await click(link('插件'));
    expect(path()).toBe('/plugins');
    expect(screen.getByText('每日AI新闻')).toBeTruthy();
    await click(button('返回'));
    expect(path()).toBe('/');
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('写到一半');
  });
  it('从设置页进列表，返回回到设置页', async () => {
    await open('/');
    await click(link('阿明'));
    await click(link(/^插件/));
    expect(path()).toBe('/plugins');
    await click(button('返回'));
    expect(path()).toBe('/settings');
  });
  it('直接打开列表地址，返回去主页', async () => {
    await open('/plugins');
    await click(button('返回'));
    expect(path()).toBe('/');
  });
});

describe('详情页的「开始练」', () => {
  const box = () => screen.getByRole('textbox') as HTMLTextAreaElement;
  const START = '开始练俯卧撑';
  // 哪种设备：窄屏还是宽屏，只有触屏还是有键盘
  const device = ({ wide = false, touch = false }) => vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('min-width: 900px') ? wide : query.includes('pointer: coarse') ? touch : false, addEventListener() {}, removeEventListener() {} }));
  // 日历：选着的是不是今天；点一个别的日子
  const onToday = () => document.querySelector('.grid [aria-pressed=true]')?.getAttribute('aria-current') === 'date';
  const pickAnother = () => click(document.querySelector('.grid button:not([aria-current])')!);
  const start = async () => { await go('/plugins/u-9'); await flush(); await click(button('开始练')); };
  beforeEach(() => { shelf.u1 = [pushups(), plan({ installed: true })]; });

  it('装着的自建计划：标题下面、说明上面；页面上只有一个主按钮，「打开」改成灰边', async () => {
    await open('/plugins/u-9');
    const about = screen.getByText('俯卧撑的说明'), follows = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    expect([follows(screen.getByText('一共 12 周，每周 3 次'), button('开始练')), follows(button('开始练'), about), follows(about, link('打开'))]).toEqual([true, true, true]);
    expect([...document.querySelectorAll('.primary')].map((x) => x.textContent)).toEqual(['开始练']);
  });
  it.each([['没装的', () => pushups({ installed: false }), '安装'], ['官方方案', () => plan({ installed: true }), '打开'], ['旧后端没给这一项的', () => pushups({ planStart: undefined }), '打开']] as const)(
    '%s：没有「开始练」，主按钮还是原来那个', async (_what, make, primary) => {
      const it = make();
      shelf.u1 = [it];
      await open(`/plugins/${it.id}`);
      noButton('开始练');
      expect([...document.querySelectorAll('.primary')].map((x) => x.textContent)).toEqual([primary]);
    });
  it('卸载以后没有了，装回来又有；正在卸载时点不了', async () => {
    await open('/plugins/u-9');
    await click(button('卸载'));
    const slow = defer();
    intercept = (url, method) => (method === 'DELETE' && url.endsWith('/installation') ? slow.promise : undefined);
    await click(inDialog('卸载'));
    expect(button('开始练').disabled).toBe(true);
    shelf.u1[0].installed = false;
    await settle(slow, json({ installed: false }));
    noButton('开始练');
    intercept = () => undefined;
    await click(button('安装'));
    expect(button('开始练').disabled).toBe(false);
  });
  it('Scenario 在电脑上开始练：回主页，那句话写好了、没有发出去，光标在末尾；按回车才发', async () => {
    device({ wide: true });
    await open('/', '/plugins/u-9');
    await click(button('开始练'));
    expect([path(), box().value, document.activeElement === box(), box().selectionStart]).toEqual(['/', START, true, START.length]);
    expect(writes()).toEqual([]);
    await act(async () => { fireEvent.keyDown(box(), { key: 'Enter' }); });
    await flush();
    const [sent] = calls('/api/chat/messages', 'POST');
    expect(JSON.parse(sent[1].body as string)).toMatchObject({ content: START, inputType: 1 });
    expect(box().value).toBe('');
  });
  it('浏览器的后退回到详情页', async () => {
    await open('/plugins/u-9');
    await click(button('开始练'));
    await browserBack();
    expect(path()).toBe('/plugins/u-9');
  });
  it('Scenario 手机浏览器上次停在日历：换到聊天，不放光标；再切到日历是今天', async () => {
    device({ touch: true });
    await open('/');
    await click(button('日历'));
    await pickAnother();
    expect(onToday()).toBe(false);
    await start();
    expect([button('聊天').getAttribute('aria-pressed'), box().value, document.activeElement === box()]).toEqual(['true', START, false]);
    await click(button('日历'));
    expect(onToday()).toBe(true);
  });
  it('电脑上日历选着别的日期：回到今天，发出去的不带那天', async () => {
    device({ wide: true });
    await open('/');
    await pickAnother();
    const day = todayKey();
    await start();
    expect(onToday()).toBe(true);
    await click(button('发送'));
    expect(JSON.parse(calls('/api/chat/messages', 'POST')[0][1].body as string).context).toEqual({ type: 'calendar', date: day });
  });
  it('Scenario 网页聊天里写到一半：留着，开始的那句接在下一行；再点一次还是这两行', async () => {
    await open('/');
    fireEvent.change(box(), { target: { value: '写到一半' } });
    for (let i = 0; i < 2; i++) {
      await start();
      expect(box().value).toBe(`写到一半\n${START}`);
    }
  });
  it('只在点了的那一次换到聊天：之后停在日历，去别的页面再回来还是日历', async () => {
    await open('/');
    await start();
    await click(button('日历'));
    await click(link('插件'));
    await click(button('返回'));
    expect(button('日历').getAttribute('aria-pressed')).toBe('true');
  });
  it('Scenario 刷新以后：输入框是空的；浏览器里、网址里、历史里都没有存这句话', async () => {
    await open('/plugins/u-9');
    const before = [JSON.stringify(localStorage), JSON.stringify(sessionStorage)];
    await click(button('开始练'));
    expect([JSON.stringify(localStorage), JSON.stringify(sessionStorage), path(), JSON.stringify(window.history.state)?.includes(START) ?? false]).toEqual([...before, '/', false]);
    cleanup();
    await open('/');
    expect(box().value).toBe('');
  });
  it('英文：Start practicing', async () => {
    intercept = (url) => (url === '/api/users/me' ? Promise.resolve(json(account('u1', '阿明', { language: 'en' }))) : undefined);
    shelf.u1 = [pushups({ planStart: 'Start push-ups' })];
    await open('/plugins/u-9');
    await click(button('Start practicing'));
    expect(box().value).toBe('Start push-ups');
  });
});

describe('插件列表', () => {
  it('分两组，显示简介和标签；需要账号的没装时说明，装了显示连接状态', async () => {
    shelf.u1 = [
      news({ installed: true }), notes({ installed: true, connection: 'connected' }), plan(), water({ installed: true }),
      plugin('other', '别家笔记', '也要连账号', { needsAccount: true, serviceName: '别家', connection: 'none' }),
    ];
    await open('/plugins');
    const installed = group('已安装');
    const rest = group('还没安装');
    for (const name of ['每日AI新闻', '飞书笔记', '喝水']) expect(installed.getByText(name)).toBeTruthy();
    for (const name of ['表达力 12 周', '别家笔记']) expect(rest.getByText(name)).toBeTruthy();
    expect(row('每日AI新闻').getByText('每天挑几条 AI 新闻')).toBeTruthy();
    expect(row('表达力 12 周').getByText('方案')).toBeTruthy();
    expect(row('喝水').getByText('我建的')).toBeTruthy();
    expect(row('飞书笔记').getByText('已连接')).toBeTruthy();
    expect(row('飞书笔记').queryByText('需要连接账号')).toBeNull();
    expect(row('别家笔记').getByText('需要连接账号')).toBeTruthy();
    expect(row('别家笔记').queryByText('未连接')).toBeNull();
    expect(row('每日AI新闻').queryByText(/连接|方案|我建的/)).toBeNull();
  });
  it('Scenario 自建的计划有两个标签：列表和详情都写着我建的、方案；还记东西的只写我建的', async () => {
    shelf.u1 = [pushups(), pushups({ id: 'u-10', name: '体重', kind: 'recipe' })];
    await open('/plugins');
    expect(['我建的', '方案'].map((tag) => [row('俯卧撑').queryByText(tag) !== null, row('体重').queryByText(tag) !== null])).toEqual([[true, true], [true, false]]);
    await click(link('管理 俯卧撑'));
    for (const tag of ['我建的', '方案']) expect(screen.getByText(tag)).toBeTruthy();
  });
  it('授权失效用警示色，没连上不用', async () => {
    shelf.u1 = [notes({ installed: true, connection: 'needs_reauth' })];
    await open('/plugins');
    expect(row('飞书笔记').getByText('需要重新连接').className).toBe('warn');
    cleanup();
    shelf.u1 = [notes({ installed: true })];
    await open('/plugins');
    expect(row('飞书笔记').getByText('未连接').className).not.toBe('warn');
  });
  it('已安装的点一行打开插件，「管理」进详情，两个链接不嵌套；没装的点一行进详情', async () => {
    await open('/plugins');
    const row = link(/^每日AI新闻/);
    expect(row.getAttribute('href')).toBe('/plugin/ai-news');
    expect(link('管理 每日AI新闻').getAttribute('href')).toBe('/plugins/ai-news');
    expect(row.querySelector('a, button')).toBeNull();
    expect(group('还没安装').getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/plugins/feishu-notes', '/plugins/speaking-12w']);
  });
  it('一个都没装：说明还没有安装', async () => {
    shelf.u1 = [news()];
    await open('/plugins');
    expect(screen.getByText('还没有安装插件')).toBeTruthy();
    expect(group('还没安装').getByText('每日AI新闻')).toBeTruthy();
  });
  it('手机上装了一个，回到这个标签页就在「已安装」里', async () => {
    await open('/plugins');
    expect(group('还没安装').getByText('表达力 12 周')).toBeTruthy();
    shelf.u1 = [news({ installed: true }), notes(), plan({ installed: true })];
    await visible();
    expect(group('已安装').getByText('表达力 12 周')).toBeTruthy();
  });
  it('回到这个标签页时账户已经在别处换掉、还没收到通知：旧页面不再取，回主页', async () => {
    await open('/plugins');
    swapped();
    await visible();
    expect(path()).toBe('/'); // 应用发现换了账户，整页按新账户重读
    expect(calls('/api/plugins')).toHaveLength(2); // 第二次是新账户的主页发的；旧的列表页自己没有再取
  });
  it('取回失败显示原因和重试，不说成没有插件', async () => {
    intercept = (url) => (url === '/api/plugins' ? offline() : undefined);
    await open('/plugins');
    expect(screen.getByText('网络连接失败，请检查网络后重试')).toBeTruthy();
    expect(screen.queryByText('还没有安装插件')).toBeNull();
    intercept = () => undefined;
    await click(button('重试'));
    expect(screen.getByText('每日AI新闻')).toBeTruthy();
    expect(screen.queryByText('网络连接失败，请检查网络后重试')).toBeNull();
  });
  it('取回失败后账户已经在别处换掉、还没收到通知：重试不替另一个账户取', async () => {
    intercept = (url) => (url === '/api/plugins' ? offline() : undefined);
    await open('/plugins');
    swapped();
    await click(button('重试'));
    expect(calls('/api/plugins')).toHaveLength(1);
  });
  it('换了账户，上一个账户晚到的列表不显示', async () => {
    const slow = defer();
    intercept = (url, _, sub) => (url === '/api/plugins' && sub() === 'u1' ? slow.promise : undefined);
    await open('/plugins');
    await switchAccount();
    expect(path()).toBe('/');
    await click(link('插件'));
    await settle(slow, json([plan({ installed: true })]));
    expect(screen.queryByText('表达力 12 周')).toBeNull();
    expect(group('还没安装').getByText('每日AI新闻')).toBeTruthy();
  });
});

describe('授权没成功，回到列表', () => {
  it.each([
    ['linkExpired', '链接已失效，请重新连接'], ['unavailable', '操作失败，请稍后重试'], ['constructor', '操作失败，请稍后重试'],
  ])('%s：说明一句，地址里的参数去掉、不多一条历史，离开后不再提示', async (value, text) => {
    await open('/about', `/plugins?connect=${value}`);
    expect(alert()).toBe(text);
    expect(path()).toBe('/plugins');
    await visible();
    expect(alert()).toBe(text);
    await browserBack();
    expect(path()).toBe('/about');
    await act(async () => { await go('/plugins'); });
    await flush();
    expect(screen.getByText('每日AI新闻')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
  it('页面上的返回去主页，不退回第三方的页面', async () => {
    await open('/about', '/plugins?connect=linkExpired'); // 前一条当作第三方的授权页
    await click(button('返回'));
    expect(path()).toBe('/');
  });
});

describe('读不出来的自建插件', () => {
  it('不能新建插件的用户：带标签；点开说明读不出来，可以删除；取消不发请求', async () => {
    shelf.u1 = [broken()];
    await open('/plugins');
    expect(row('背单词').getByText('需要修改')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /背单词/ })).toBeNull();
    await click(button(/背单词/));
    expect(dialog().textContent).toContain('这个插件的内容读不出来，可以删除它');
    expect(dialog().textContent).toContain('删除后，这个插件和它记下的内容都会删除');
    await click(inDialog('取消'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(writes()).toEqual([]);
  });
  it('删除后重取列表，这一行不在了', async () => {
    shelf.u1 = [news({ installed: true }), broken()];
    await open('/plugins');
    await click(button(/背单词/));
    await click(inDialog('删除'));
    expect(writes()).toEqual(['DELETE /api/plugins/mine/u-8']);
    expect(screen.queryByText('背单词')).toBeNull();
    expect(screen.getByText('每日AI新闻')).toBeTruthy();
  });
  it('已经在手机上删掉了：在这里删除后这一行也不在了', async () => {
    shelf.u1 = [news({ installed: true }), broken()];
    await open('/plugins');
    shelf.u1 = [news({ installed: true })];
    await click(button(/背单词/));
    await click(inDialog('删除'));
    expect(screen.queryByText('背单词')).toBeNull();
    expect(screen.getByText('每日AI新闻')).toBeTruthy();
  });
  it('删除失败：在这一行说明原因，插件还在；点开别的也不会挪过去；再删成功后提示不在了', async () => {
    intercept = (_, method) => (method === 'DELETE' ? offline() : undefined);
    shelf.u1 = [broken(), broken({ id: 'u-9', name: '记账' })];
    await open('/plugins');
    await click(button(/背单词/));
    await click(inDialog('删除'));
    expect(row('背单词').getByRole('alert').textContent).toBe('网络连接失败，请检查网络后重试');
    const stays = () => {
      const other = button(/记账/).closest('li') as HTMLElement; // 对话框标题也是这个名字
      expect(within(other).queryByRole('alert')).toBeNull();
      expect(row('背单词').getByRole('alert')).toBeTruthy();
    };
    await click(button(/记账/));
    stays();
    await click(inDialog('取消'));
    stays();
    intercept = () => undefined;
    await click(button(/背单词/));
    await click(inDialog('删除'));
    expect(screen.queryByText('背单词')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

const NETWORK = '网络连接失败，请检查网络后重试';
const isAfter = (a: Element, b: Element) => Boolean(b.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING);

describe('插件详情', () => {
  it('显示介绍、说明和三块内容，按钮在三块之后', async () => {
    shelf.u1 = [plan()];
    await open('/plugins/speaking-12w');
    expect(screen.getByRole('heading', { name: '表达力 12 周' })).toBeTruthy();
    for (const text of ['说得清楚、有条理', '方案', '表达力 12 周的说明', '表达力 12 周的数据位置', '表达力 12 周会做的事']) {
      expect(screen.getByText(text)).toBeTruthy();
    }
    for (const name of ['数据存在哪', '它会', '它碰不到']) expect(screen.getByRole('heading', { name })).toBeTruthy();
    expect(isAfter(button('安装'), screen.getByText('表达力 12 周碰不到的'))).toBe(true);
    expect(screen.queryByText(/连接/)).toBeNull();
  });
  it('不存在的插件：说明，不给重试，返回去列表', async () => {
    await open('/plugins/no-such-plugin');
    expect(screen.getByText('插件不存在')).toBeTruthy();
    noButton('重试');
    await click(button('返回'));
    expect(path()).toBe('/plugins');
  });
  it('接口下别的固定地址返回的不是插件，也算不存在', async () => {
    intercept = (url) => (url === '/api/plugins/builder' ? Promise.resolve(json({ canCreate: true })) : undefined);
    await open('/plugins/builder');
    expect(screen.getByText('插件不存在')).toBeTruthy();
  });
  it('取回失败显示原因和重试', async () => {
    intercept = (url) => (url === '/api/plugins/ai-news' ? offline() : undefined);
    await open('/plugins/ai-news');
    expect(screen.getByText(NETWORK)).toBeTruthy();
    expect(screen.queryByText('插件不存在')).toBeNull();
    intercept = () => undefined;
    await click(button('重试'));
    expect(screen.getByText('每日AI新闻的说明')).toBeTruthy();
    expect(screen.queryByText(NETWORK)).toBeNull();
  });
  it('从列表进详情再返回列表，下一次返回回到进来的入口，不在两页之间打转', async () => {
    await open('/');
    await click(link('阿明'));
    await click(link(/^插件/));
    await click(link('管理 每日AI新闻'));
    expect(path()).toBe('/plugins/ai-news');
    await click(button('返回'));
    expect(path()).toBe('/plugins');
    await click(button('返回'));
    expect(path()).toBe('/settings');
  });
});

describe('安装和卸载', () => {
  beforeEach(() => { shelf.u1 = [news(), plan({ installed: true })]; });
  const installUrl = '/api/plugins/ai-news/installation';

  it('安装成功后变成「打开」和「卸载」', async () => {
    await open('/plugins/ai-news');
    await click(button('安装'));
    expect(writes()).toEqual([`POST ${installUrl}`]);
    expect(link('打开').getAttribute('href')).toBe('/plugin/ai-news');
    expect(button('卸载')).toBeTruthy();
    noButton('安装');
    noButton('断开连接');
  });
  it('连点两次只发一个请求；重取回来之前按钮一直不可用', async () => {
    const post = defer();
    const get = defer();
    await open('/plugins/ai-news');
    intercept = (url, method) => (url === installUrl ? post.promise : method === 'GET' && url === '/api/plugins/ai-news' ? get.promise : undefined);
    await act(async () => { fireEvent.click(button('安装')); fireEvent.click(button('安装')); });
    await click(button('安装'));
    expect(calls(installUrl, 'POST')).toHaveLength(1);
    expect(button('安装').disabled).toBe(true);
    await settle(post, json({ installed: true }));
    expect(button('安装').disabled).toBe(true);
    await settle(get, json(news({ installed: true })));
    expect(button('卸载').disabled).toBe(false);
  });
  it('安装时断网：说明原因，仍是「安装」，可以再点', async () => {
    intercept = (url) => (url === installUrl ? offline() : undefined);
    await open('/plugins/ai-news');
    await click(button('安装'));
    expect(alert()).toBe(NETWORK);
    expect(button('安装').disabled).toBe(false);
    intercept = () => undefined;
    await click(button('安装'));
    expect(button('卸载')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
  it('装上了但重取失败：说明原因，重试后变成已安装', async () => {
    await open('/plugins/ai-news');
    intercept = (url, method) => (method === 'GET' && url === '/api/plugins/ai-news' ? offline() : undefined);
    await click(button('安装'));
    expect(screen.getByRole('alert').textContent).toContain(NETWORK);
    intercept = () => undefined;
    await click(button('重试'));
    expect(button('卸载')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
  it('卸载先确认，说明数据会删除；取消不发请求，插件还装着', async () => {
    shelf.u1 = [news({ installed: true })];
    await open('/plugins/ai-news');
    await click(button('卸载'));
    expect(dialog().textContent).toContain('卸载后，这个插件为你保存的数据会被删除');
    await click(inDialog('取消'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(writes()).toEqual([]);
    expect(link('打开')).toBeTruthy();
  });
  it('确认卸载后变回「安装」；失败说明原因，仍是已安装', async () => {
    shelf.u1 = [news({ installed: true })];
    intercept = (url) => (url === installUrl ? Promise.resolve(json({ message: '服务器开小差了' }, 500)) : undefined);
    await open('/plugins/ai-news');
    await click(button('卸载'));
    await click(inDialog('卸载'));
    expect(alert()).toBe('服务器开小差了');
    expect(link('打开')).toBeTruthy();
    intercept = () => undefined;
    await click(button('卸载'));
    await click(inDialog('卸载'));
    expect(writes()).toEqual([`DELETE ${installUrl}`, `DELETE ${installUrl}`]);
    expect(button('安装')).toBeTruthy();
    expect(screen.queryByRole('link', { name: '打开' })).toBeNull();
  });
  it('方案卸载时改为说明排好的任务不会删', async () => {
    await open('/plugins/speaking-12w');
    await click(button('卸载'));
    expect(dialog().textContent).toContain('卸载后不会删除已经排好的任务');
    expect(dialog().textContent).not.toContain('数据会被删除');
  });
});

describe('连接第三方账号', () => {
  const installUrl = '/api/plugins/feishu-notes/installation';
  const startUrl = '/api/plugins/feishu-notes/connection/start';
  const connect = '同意并连接飞书';
  beforeEach(() => { shelf.u1 = [news(), notes()]; });

  it('没装时点同意：先安装，再发起授权，在当前标签页打开；没点之前什么都不发', async () => {
    await open('/plugins/feishu-notes');
    expect(screen.getByText('未连接')).toBeTruthy();
    expect(isAfter(button(connect), screen.getByText('飞书笔记碰不到的'))).toBe(true);
    noButton('安装');
    noButton('卸载');
    expect(writes()).toEqual([]);
    await click(button(connect));
    expect(writes()).toEqual([`POST ${installUrl}`, `POST ${startUrl}`]);
    expect(JSON.parse(calls(startUrl, 'POST')[0][1].body)).toEqual({ client: 'web' });
    expect(vi.mocked(leave).mock.calls).toEqual([[AUTHORIZE]]);
    expect(button(connect).disabled).toBe(true); // 正在离开，不能再点
  });
  it('已经装了只发起授权', async () => {
    shelf.u1 = [notes({ installed: true })];
    await open('/plugins/feishu-notes');
    expect(screen.queryByRole('link', { name: '打开' })).toBeNull();
    expect(button('卸载')).toBeTruthy();
    await click(button(connect));
    expect(writes()).toEqual([`POST ${startUrl}`]);
  });
  it.each(['http://open.feishu.cn/x', 'javascript:alert(1)', '/plugins', undefined])('授权地址是 %s：不跳转，提示打不开，可以再点', async (authorizeUrl) => {
    intercept = (url) => (url === startUrl ? Promise.resolve(json({ authorizeUrl })) : undefined);
    await open('/plugins/feishu-notes');
    await click(button(connect));
    expect(leave).not.toHaveBeenCalled();
    expect(alert()).toBe('打不开这个链接');
    expect(button(connect).disabled).toBe(false);
  });
  it('安装成功但发起失败：说明原因，重取后是已安装、未连接', async () => {
    intercept = (url) => (url === startUrl ? offline() : undefined);
    await open('/plugins/feishu-notes');
    await click(button(connect));
    expect(alert()).toBe(NETWORK);
    expect(button(connect).disabled).toBe(false);
    expect(button('卸载').disabled).toBe(false);
    expect(leave).not.toHaveBeenCalled();
  });
  it('发起时整个断网：说明原因，点「重试」取回来以后提示不在了', async () => {
    await open('/plugins/feishu-notes');
    intercept = () => offline();
    await click(button(connect));
    expect(screen.getByRole('alert').textContent).toContain(NETWORK);
    intercept = () => undefined;
    await click(button('重试'));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(button(connect).disabled).toBe(false);
  });
  it('打开详情后在别处卸载了：发起被拒，再点一次会先安装', async () => {
    shelf.u1 = [notes({ installed: true })];
    await open('/plugins/feishu-notes');
    shelf.u1 = [notes()];
    await click(button(connect));
    expect(alert()).toBe('请先安装这个插件');
    noButton('卸载');
    await click(button(connect));
    expect(writes()).toEqual([`POST ${startUrl}`, `POST ${installUrl}`, `POST ${startUrl}`]);
    expect(leave).toHaveBeenCalledTimes(1);
  });
  it('授权成功回来：显示已连接和「打开」，地址里的参数去掉，不多一条历史', async () => {
    shelf.u1 = [notes({ installed: true, connection: 'connected' })];
    await open('/about', '/plugins/feishu-notes?connect=ok');
    expect(screen.getByText('已连接飞书')).toBeTruthy();
    expect(link('打开')).toBeTruthy();
    noButton(connect);
    expect(path()).toBe('/plugins/feishu-notes');
    await browserBack();
    expect(path()).toBe('/about');
  });
  it('地址写着成功但服务端没有连上：显示未连接，不说已连接', async () => {
    await open('/plugins/feishu-notes?connect=ok');
    expect(screen.getByText('未连接')).toBeTruthy();
    expect(screen.queryByText('已连接飞书')).toBeNull();
    expect(button(connect)).toBeTruthy();
  });
  it.each([
    ['denied', '你在飞书里取消了授权'], ['unavailable', '飞书暂时连不上，请稍后再试'],
    ['setupFailed', '在飞书里准备笔记表失败，请稍后重试'], ['linkExpired', '链接已失效，请重新连接'],
  ])('没成功回来（%s）：说明原因，仍是「同意并连接」；再发起时提示清掉', async (value, text) => {
    await open(`/plugins/feishu-notes?connect=${value}`);
    expect(alert()).toBe(text);
    expect(path()).toBe('/plugins/feishu-notes');
    await click(button(connect));
    expect(screen.queryByRole('alert')).toBeNull();
  });
  it('没成功回来、第一次取详情又失败：重试成功后仍说明授权为什么没成', async () => {
    intercept = (url) => (url === '/api/plugins/feishu-notes' ? offline() : undefined);
    await open('/plugins/feishu-notes?connect=denied');
    expect(screen.queryByText('你在飞书里取消了授权')).toBeNull(); // 还不知道是哪家
    intercept = () => undefined;
    await click(button('重试'));
    expect(alert()).toBe('你在飞书里取消了授权');
  });
  it('没成功回来后改做别的，上一次授权的提示也清掉', async () => {
    shelf.u1 = [notes({ installed: true })];
    await open('/plugins/feishu-notes?connect=denied');
    expect(alert()).toBe('你在飞书里取消了授权');
    await click(button('卸载'));
    await click(inDialog('卸载'));
    noButton('卸载');
    expect(screen.queryByRole('alert')).toBeNull();
  });
  it.each([['/plugins/feishu-notes', 'whatever'], ['/plugins/feishu-notes', 'constructor'], ['/plugins/ai-news', 'denied']])(
    '%s?connect=%s：不认识的结果、不用连账号的插件都不提示', async (at, value) => {
      await open(`${at}?connect=${value}`);
      expect(screen.getByText('数据存在哪')).toBeTruthy();
      expect(screen.queryByRole('alert')).toBeNull();
      expect(path()).toBe(at);
    });
  it('授权回来后点页面上的返回：去列表，再返回去主页，都不退回第三方的页面', async () => {
    await open('/about', '/plugins/feishu-notes?connect=denied'); // 前一条当作第三方的授权页
    await click(button('返回'));
    expect(path()).toBe('/plugins');
    await click(button('返回'));
    expect(path()).toBe('/');
  });
  it('授权失效：说明要重新连接，有「同意并连接」和「卸载」，没有「打开」', async () => {
    shelf.u1 = [notes({ installed: true, connection: 'needs_reauth' })];
    await open('/plugins/feishu-notes');
    expect(screen.getByText('需要重新连接').className).toBe('warn');
    expect(screen.getByText('授权已失效，需要重新连接飞书')).toBeTruthy();
    expect(button(connect)).toBeTruthy();
    expect(button('卸载')).toBeTruthy();
    expect(screen.queryByRole('link', { name: '打开' })).toBeNull();
    noButton('断开连接');
  });
  it('断开先确认，取消不发请求；断开后仍是已安装，要重新连接', async () => {
    shelf.u1 = [notes({ installed: true, connection: 'connected' })];
    await open('/plugins/feishu-notes');
    await click(button('断开连接'));
    expect(dialog().textContent).toContain('断开后秘书不能再读写你在飞书里的内容');
    await click(inDialog('取消'));
    expect(writes()).toEqual([]);
    await click(button('断开连接'));
    await click(inDialog('断开连接'));
    expect(writes()).toEqual(['DELETE /api/plugins/feishu-notes/connection']);
    expect(screen.getByText('未连接')).toBeTruthy();
    expect(button(connect)).toBeTruthy();
    expect(button('卸载')).toBeTruthy();
  });
  it.each([['断开连接', '断开连接'], ['卸载', '卸载']])('%s成功但重取失败：不再写着已连接；重试后是未连接', async (name, confirm) => {
    shelf.u1 = [notes({ installed: true, connection: 'connected' })];
    await open('/plugins/feishu-notes');
    intercept = (url, method) => (method === 'GET' && url === '/api/plugins/feishu-notes' ? offline() : undefined);
    await click(button(name));
    await click(inDialog(confirm));
    expect(screen.getByRole('alert').textContent).toContain(NETWORK);
    expect(screen.queryByText('已连接飞书')).toBeNull();
    intercept = () => undefined;
    await click(button('重试'));
    expect(screen.getByText('未连接')).toBeTruthy();
  });
  it('断开失败：还连着，仍写着已连接', async () => {
    shelf.u1 = [notes({ installed: true, connection: 'connected' })];
    await open('/plugins/feishu-notes');
    intercept = () => offline();
    await click(button('断开连接'));
    await click(inDialog('断开连接'));
    expect(screen.getByRole('alert').textContent).toContain(NETWORK);
    expect(screen.getByText('已连接飞书')).toBeTruthy();
    expect(button('断开连接').disabled).toBe(false);
  });
  it('测试账户清空后没装但还连着：显示「安装」，装上直接能用，不再去授权', async () => {
    signIn('t1');
    shelf.t1 = [notes({ connection: 'connected' })];
    await open('/plugins/feishu-notes');
    expect(screen.getByText('已连接飞书')).toBeTruthy();
    for (const name of [connect, '断开连接', '卸载']) noButton(name);
    expect(screen.queryByRole('link', { name: '打开' })).toBeNull();
    await click(button('安装'));
    expect(writes()).toEqual([`POST ${installUrl}`]);
    expect(link('打开')).toBeTruthy();
    expect(button('断开连接')).toBeTruthy();
    expect(leave).not.toHaveBeenCalled();
  });
});

describe('自建插件的详情', () => {
  const removeUrl = '/api/plugins/mine/u-7';
  beforeEach(() => { shelf.u1 = [news({ installed: true }), water({ installed: true })]; });
  it.each([['卸载', '卸载后，这个插件为你保存的数据会被删除'], ['删除', '删除后，这个插件和它记下的内容都会删除']])(
    'Scenario 在网页上%s带提醒的插件：说清楚手机什么时候才不再响；没有提醒的不提', async (name, text) => {
      shelf.u1 = [weight({ installed: true })];
      await open('/plugins/u-7');
      await click(button(name));
      expect(dialog().textContent).toContain(text);
      expect(dialog().textContent).toContain('手机下次打开 App 以后才不再响');
      cleanup();
      shelf.u1 = [water({ installed: true })];
      await open('/plugins/u-7');
      await click(button(name));
      expect(dialog().textContent).toContain(text);
      expect(dialog().textContent).not.toContain('响');
    });

  const said = () => Array.from(dialog().querySelectorAll('p'), (x) => x.textContent);
  const GONE = '卸载后，这个插件为你保存的数据会被删除', KEEPS = '卸载后不会删除已经排好的任务，之后按普通目标继续排';
  it.each([
    ['只有练习计划', {}, [KEEPS]], ['还记东西', { kind: 'recipe' }, [GONE, KEEPS]], ['没有练习计划', { kind: 'recipe', hasPlan: false }, [GONE]],
  ] as const)('Scenario 卸载自建的计划：%s的，该说的几句都说，不该说的不说', async (_, extra, lines) => {
    shelf.u1 = [pushups(extra)];
    await open('/plugins/u-9');
    await click(button('卸载'));
    expect(said()).toEqual(lines);
  });
  it('Scenario 删除练到一半的计划：先说明插件和记下的都会删，再说明排好的练习还在、以后不再排新的；没有计划的不提', async () => {
    shelf.u1 = [pushups({ reminder: weight().reminder })];
    await open('/plugins/u-9');
    await click(button('删除'));
    expect(said()).toEqual(['删除后，这个插件和它记下的内容都会删除', STAYS, '手机下次打开 App 以后才不再响']);
    await click(inDialog('删除'));
    expect([writes(), path()]).toEqual([['DELETE /api/plugins/mine/u-9'], '/plugins']);
    cleanup();
    shelf.u1 = [water({ installed: true })];
    await open('/plugins/u-7');
    await click(button('删除'));
    expect(said()).toEqual(['删除后，这个插件和它记下的内容都会删除']);
  });
  it('带「我建的」，能打开、卸载、删除，不能新建的用户没有「编辑」；官方插件没有删除', async () => {
    await open('/plugins/u-7');
    expect(screen.getByText('我建的')).toBeTruthy();
    expect(link('打开').getAttribute('href')).toBe('/plugin/u-7');
    expect(button('卸载')).toBeTruthy();
    expect(button('删除')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/新建|编辑/);
    cleanup();
    await open('/plugins/ai-news');
    noButton('删除');
  });
  it('删除先确认，取消不发请求；确认后回到列表，不再出现，后退也回不到它', async () => {
    await open('/plugins');
    await click(link('管理 喝水'));
    await click(button('删除'));
    expect(dialog().textContent).toContain('删除后，这个插件和它记下的内容都会删除');
    await click(inDialog('取消'));
    expect(writes()).toEqual([]);
    await click(button('删除'));
    await click(inDialog('删除'));
    expect(writes()).toEqual([`DELETE ${removeUrl}`]);
    expect(path()).toBe('/plugins');
    expect(screen.getByText('每日AI新闻')).toBeTruthy();
    expect(screen.queryByText('喝水')).toBeNull();
    await browserBack();
    expect(path()).toBe('/plugins');
  });
  it.each(['删除', '卸载'])('已经在手机上删掉了，在这里点「%s」：说明不存在，不再留着它和按钮', async (name) => {
    await open('/plugins/u-7');
    shelf.u1 = [news()];
    await click(button(name));
    await click(inDialog(name));
    expect(screen.getByText('插件不存在')).toBeTruthy();
    for (const other of ['删除', '卸载']) noButton(other);
  });
  it('删除失败：说明原因，留在详情，可以再点', async () => {
    intercept = (url) => (url === removeUrl ? offline() : undefined);
    await open('/plugins/u-7');
    await click(button('删除'));
    await click(inDialog('删除'));
    expect(alert()).toBe(NETWORK);
    expect(path()).toBe('/plugins/u-7');
    expect(button('删除').disabled).toBe(false);
  });
});

describe('请求没回来时', () => {
  const detailUrl = '/api/plugins/feishu-notes';
  const installUrl = `${detailUrl}/installation`;
  const startUrl = `${detailUrl}/connection/start`;
  const connect = '同意并连接飞书';
  const hold = (url: string, method = 'POST') => {
    const slow = defer();
    intercept = (u, m) => (u === url && m === method ? slow.promise : undefined);
    return slow;
  };
  // 别的标签页换了账号，本页还没收到通知
  const swapTokens = () => swapped();
  const pageshow = async (persisted: boolean) => {
    await act(async () => { window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted })); });
    await flush();
  };

  it('「打开」也点不开', async () => {
    const slow = hold('/api/plugins/ai-news/installation', 'DELETE');
    await open('/plugins/ai-news');
    await click(button('卸载'));
    await click(inDialog('卸载'));
    expect(link('打开').getAttribute('aria-disabled')).toBe('true');
    await click(link('打开'));
    expect(path()).toBe('/plugins/ai-news');
    await settle(slow, json({ message: '服务器开小差了' }, 500));
    expect(link('打开').getAttribute('aria-disabled')).not.toBe('true');
  });
  it('离开了详情页：不再重取，也不再接着发起授权', async () => {
    const slow = hold(installUrl);
    await open('/plugins/feishu-notes');
    await click(button(connect));
    await click(button('返回'));
    const reads = calls(detailUrl).length;
    await settle(slow, json({ installed: true }));
    expect(calls(startUrl, 'POST')).toHaveLength(0);
    expect(calls(detailUrl)).toHaveLength(reads);
    expect(path()).toBe('/plugins');
  });
  it.each([['安装', 'POST'], ['卸载', 'DELETE']])('点了%s就离开：结果回来后不再重取', async (name, method) => {
    shelf.u1 = [news({ installed: name === '卸载' })];
    const slow = hold('/api/plugins/ai-news/installation', method);
    await open('/plugins/ai-news');
    await click(button(name));
    if (name === '卸载') await click(inDialog(name));
    await click(button('返回'));
    const reads = calls('/api/plugins/ai-news').length;
    await settle(slow, json({}));
    expect(calls('/api/plugins/ai-news')).toHaveLength(reads);
  });
  it('第三方的页面没打开（加载被停下）：按钮重新可用，能再点', async () => {
    let stay!: () => void;
    vi.mocked(leave).mockReturnValueOnce(new Promise((r) => { stay = () => r('stopped'); }));
    await open('/plugins/feishu-notes');
    await click(button(connect));
    expect(button(connect).disabled).toBe(true);
    await act(async () => stay());
    expect(button(connect).disabled).toBe(false);
    await click(button(connect));
    expect(leave).toHaveBeenCalledTimes(2);
  });
  describe('离开时停不停加载', () => {
    const stop = vi.fn();
    beforeEach(() => { stop.mockReset(); vi.stubGlobal('stop', stop); });
    it('第三方的页面还在加载：停下它，不会看到列表后又被带走', async () => {
      const at: (string | null)[] = [];
      stop.mockImplementation(() => { at.push(path()); });
      await open('/plugins/feishu-notes');
      await click(button(connect));
      expect(at).toEqual([]);
      await click(button('返回'));
      expect(at).toEqual(['/plugins/feishu-notes']); // 换了地址再停就晚了：浏览器照样把人带走
      expect(path()).toBe('/plugins');
    });
    it('等久了按钮已经可用，但对方可能还在加载：点返回照样停下', async () => {
      vi.mocked(leave).mockResolvedValueOnce('unknown');
      await open('/plugins/feishu-notes');
      await click(button(connect));
      expect(button(connect).disabled).toBe(false);
      await click(button('返回'));
      expect(stop).toHaveBeenCalledTimes(1);
    });
    it.each([
      ['从没去过', async () => {}],
      ['加载被停下了', async () => { vi.mocked(leave).mockResolvedValueOnce('stopped'); await click(button(connect)); }],
      ['等久了、后来去成了又按后退回来', async () => { vi.mocked(leave).mockResolvedValueOnce('unknown'); await click(button(connect)); await pageshow(true); }],
      ['去了又按后退回来', async () => { await click(button(connect)); await pageshow(true); }],
    ])('%s：不停，免得掐断聊天里正在输出的回复', async (_, before) => {
      await open('/plugins/feishu-notes');
      await before();
      await click(button('返回'));
      expect(path()).toBe('/plugins');
      expect(stop).not.toHaveBeenCalled();
    });
    it.each([
      ['加载时在别处换了账户', async () => {}],
      ['去了、换了账户、又按后退回来', async () => { swapped(); await pageshow(true); }],
    ])('%s：不停，免得掐断新账户正在取的资料', async (_, before) => {
      await open('/plugins/feishu-notes');
      await click(button(connect));
      await before();
      await switchAccount();
      expect(path()).toBe('/');
      expect(stop).not.toHaveBeenCalled();
    });
  });
  it('授权地址回来时已经离开：不跳去第三方', async () => {
    const slow = hold(startUrl);
    await open('/plugins/feishu-notes');
    await click(button(connect));
    await click(button('返回'));
    await settle(slow, json({ authorizeUrl: AUTHORIZE }));
    expect(leave).not.toHaveBeenCalled();
  });
  it('删除回来时已经在别的页面：不再跳回列表', async () => {
    shelf.u1 = [water()];
    const slow = hold('/api/plugins/mine/u-7', 'DELETE');
    await open('/plugins/u-7');
    await click(button('删除'));
    await click(inDialog('删除'));
    await act(async () => { await go('/about'); });
    await settle(slow, new Response(null, { status: 204 }));
    expect(path()).toBe('/about');
  });
  it('直接换到另一个插件：它的按钮能用，上一个插件的结果和提示不带过来', async () => {
    shelf.u1 = [news(), notes(), plugin('other', '别家笔记', '', { needsAccount: true, serviceName: '别家', connection: 'none' })];
    const slow = hold(installUrl);
    await open('/plugins/feishu-notes?connect=denied');
    await click(button(connect));
    await act(async () => { await go('/plugins/ai-news'); });
    await flush();
    expect(button('安装').disabled).toBe(false);
    await settle(slow, json({ message: '服务器开小差了' }, 500));
    expect(screen.getByText('每日AI新闻的说明')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    cleanup();
    await open('/plugins/feishu-notes?connect=denied');
    await act(async () => { await go('/plugins/other'); });
    await flush();
    expect(screen.getByText('别家笔记的说明')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
  it.each([['通知到了', switchAccount], ['还没收到通知', async () => swapTokens()]])(
    '换了账户（%s）：晚到的授权地址不打开', async (_, change) => {
      const slow = hold(startUrl);
      await open('/plugins/feishu-notes');
      await click(button(connect));
      await change();
      await settle(slow, json({ authorizeUrl: AUTHORIZE }));
      expect(leave).not.toHaveBeenCalled();
    });
  it('换了账户、还没收到通知：不把这次操作做到另一个账户上', async () => {
    shelf.u1 = [news({ installed: true }), notes()];
    shelf.t1 = [news({ installed: true }), notes()];
    const slow = hold(installUrl);
    await open('/plugins/feishu-notes');
    await click(button(connect));
    swapTokens();
    await settle(slow, json({ installed: true }));
    expect(calls(startUrl, 'POST')).toHaveLength(0); // 安装是上一个账户的，不接着给这个账户发起授权
    cleanup();
    testMode.leave();
    await open('/plugins/ai-news');
    await click(button('卸载'));
    swapTokens();
    await click(inDialog('卸载'));
    expect(calls('/api/plugins/ai-news/installation', 'DELETE')).toHaveLength(0);
  });
  it('换了账户，上一个账户晚到的详情不显示', async () => {
    const slow = hold(detailUrl, 'GET');
    await open('/plugins/feishu-notes');
    await switchAccount();
    await settle(slow, json(notes()));
    expect(path()).toBe('/');
    expect(screen.queryByText('飞书笔记的说明')).toBeNull();
  });
  it('在第三方页面按后退，浏览器原样恢复这一页：按钮重新可用，状态重取', async () => {
    await open('/plugins/feishu-notes');
    await click(button(connect));
    expect(leave).toHaveBeenCalledTimes(1);
    await pageshow(false); // 正常加载，不是恢复
    expect(button(connect).disabled).toBe(true);
    await pageshow(true);
    expect(button(connect).disabled).toBe(false);
    await click(button(connect));
    expect(leave).toHaveBeenCalledTimes(2);
    shelf.u1 = [notes({ installed: true, connection: 'connected' })]; // 这次授权成了，但仍按后退回来
    await pageshow(true);
    expect(screen.getByText('已连接飞书')).toBeTruthy();
    expect(button('断开连接').disabled).toBe(false);
  });
  it('恢复时账户已经在别处换掉、还没收到通知：不替另一个账户取', async () => {
    await open('/plugins/feishu-notes');
    await click(button(connect));
    const reads = calls(detailUrl).length;
    swapTokens();
    await pageshow(true);
    expect(calls(detailUrl)).toHaveLength(reads);
  });
  it('恢复时已经在别处退出：去登录页', async () => {
    await open('/plugins/feishu-notes');
    await click(button(connect));
    cookie.user = null;
    await pageshow(true);
    expect(redirected.length).toBeGreaterThan(0);
  });
  it('恢复之前没做完的操作作废：晚到的结果不会突然跳走', async () => {
    const slow = hold(installUrl);
    await open('/plugins/feishu-notes');
    await click(button(connect));
    await pageshow(true);
    await settle(slow, json({ installed: true }));
    expect(calls(startUrl, 'POST')).toHaveLength(0);
    expect(leave).not.toHaveBeenCalled();
    expect(button(connect).disabled).toBe(false);
  });
});

describe('删除读不出来的插件，请求没回来时', () => {
  const removeUrl = '/api/plugins/mine/u-8';
  const ask = async () => { await click(button(/背单词/)); return inDialog('删除'); };
  let slow: ReturnType<typeof defer>;
  beforeEach(() => {
    shelf.u1 = [broken()];
    slow = defer();
    intercept = (url) => (url === removeUrl ? slow.promise : undefined);
  });

  it('连点或者再点开一次，都只发一个请求', async () => {
    await open('/plugins');
    const yes = await ask();
    await act(async () => { fireEvent.click(yes); fireEvent.click(yes); });
    await click(await ask());
    expect(calls(removeUrl, 'DELETE')).toHaveLength(1);
  });
  it('离开了列表：不再重取', async () => {
    await open('/plugins');
    await click(await ask());
    await click(button('返回'));
    await settle(slow, new Response(null, { status: 204 }));
    expect(calls('/api/plugins')).toHaveLength(1);
  });
  it('换了账户、还没收到通知：不删到另一个账户上', async () => {
    await open('/plugins');
    const yes = await ask();
    swapped();
    await click(yes);
    expect(calls(removeUrl, 'DELETE')).toHaveLength(0);
  });
});
