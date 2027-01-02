import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useEffect } from 'react';
import { NavigateFunction, useLocation, useNavigate } from 'react-router-dom';
import { App } from './App';
import { testMode } from './api';
import { resetSession, signIn as login } from './testSession';
import { setLang } from './i18n';
import { Blocks } from './plugins/Blocks';
import { water } from './plugins/chart.fixtures';
import { PluginBlock, PluginDetail, PluginPageSpec } from './plugins/types';
import { browserBack, MemoryRouter } from './testRouter';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const fetchMock = vi.fn();
const writeText = vi.fn();
const calls = (url: string, method = 'GET') => fetchMock.mock.calls.filter((c) => c[0] === url && (c[1].method ?? 'GET') === method);

const user = {
  id: 'u1', nickname: '阿明', assistantName: '小白', assistantAvatar: null, userAvatar: null, language: 'zh',
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, morningGreetingTime: '23:59:00', nightSummaryTime: '23:59:00',
  sleepStartTime: '23:00', sleepEndTime: '07:00', workStartTime: '09:00', workEndTime: '18:00',
  isTestAccount: false, canUseTestAccount: false,
};
const plugin = (id: string, name: string, extra: Partial<PluginDetail> = {}): PluginDetail => ({
  id, name, intro: '', icon: { glyph: name[0], color: '#3370FF' }, needsAccount: false, hasDailyCard: false, installed: true,
  serviceName: null, connection: null, kind: 'plugin', mine: false, needsFix: false, hasPlan: false,
  description: `${name}的说明`, dataLocation: '', willDo: [], cannotDo: [], ...extra,
});
const NOTES = '/api/plugins/feishu-notes';
const NETWORK = '网络连接失败，请检查网络后重试';

let shelf: PluginDetail[];
let pages: Record<string, PluginPageSpec>; // 每个插件现在的页面
let intercept: (url: string, method: string) => Promise<Response> | undefined;
type Action = { action: string; payload?: Record<string, unknown>; text?: string };
let respond: (body: Action) => { page?: PluginPageSpec; toast?: string } | Promise<Response>; // 动作的结果

function pluginsApi(url: string, method: string, body: string) {
  if (url === '/api/plugins') return json(shelf);
  const [, id, rest] = /^\/api\/plugins\/([^/]+)(?:\/(.+))?$/.exec(url)!;
  const found = shelf.find((p) => p.id === id);
  if (!found) return json({ message: '插件不存在' }, 404);
  if (!rest) return json(found);
  if (rest === 'installation') {
    found.installed = method === 'POST';
    return json({ installed: found.installed });
  }
  if (!found.installed) return json({ message: '请先安装这个插件' }, 403);
  if (rest === 'page') return json(pages[id]);
  const result = respond(JSON.parse(body));
  return result instanceof Promise ? result : json(result);
}

let go: NavigateFunction;
function Probe() {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  useEffect(() => { go = navigate; });
  return <div data-testid="path">{pathname + search}</div>;
}
const path = () => screen.getByTestId('path').textContent;
const flush = () => act(async () => { await new Promise((r) => setTimeout(r)); });
const open = async (...at: string[]) => {
  render(<MemoryRouter initialEntries={at} initialIndex={at.length - 1}><App /><Probe /></MemoryRouter>);
  await flush();
};
const goTo = async (to: string | number) => { await act(async () => { await go(to as string); }); await flush(); };
const click = async (el: Element) => { await act(async () => { fireEvent.click(el); }); await flush(); };
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
const link = (name: string | RegExp) => screen.getByRole('link', { name });
const heading = (name: string) => screen.getByRole('heading', { name });
const offline = () => Promise.reject(new TypeError('offline'));
const page = (title: string, ...blocks: PluginBlock[]): PluginPageSpec => ({ title, blocks });
// 飞书笔记的页面换成这些积木再打开
const show = async (...blocks: PluginBlock[]) => {
  pages['feishu-notes'] = page('我的笔记', ...blocks);
  await open('/plugin/feishu-notes');
};
const box = (name: string) => screen.getByLabelText(name) as HTMLInputElement;
const card = (text: string) => screen.getByText(text).closest('li') as HTMLElement;
const copyIn = (el: HTMLElement) => within(el).getByRole('button', { name: '复制' });
const copied = () => writeText.mock.calls.at(-1)?.[0];

const note = { title: '王老师推荐的书', body: '《置身事内》，先看前三章。', meta: '09:12', tags: ['读书', '经济'],
  link: { url: 'https://example.feishu.cn/base/1', label: '在飞书打开' } };
const record = (id: number) => ({ title: `杯数 ${id}`, meta: '2026-12-25', action: { id: 'pick_record', payload: { recordId: `r${id}` } } });
const list = (...items: object[]): PluginBlock => ({ type: 'card_list', items });
const records = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => record(from + i));
/** 自建插件（recipe.provider.ts）：点了第 n 条，在它下面问要不要删 */
const asking = (n: number) => page('喝水', list(...records(1, n)), { type: 'notice', tone: 'warning', text: `删除这条记录？ 杯数 ${n}` }, buttons, list(...records(n + 1, 50)));
const input = (extra = {}): PluginBlock =>
  ({ type: 'input', placeholder: '写一条笔记', multiline: true, submitLabel: '记下', action: { id: 'add_note' }, ...extra });
const search = (extra = {}): PluginBlock => ({ type: 'search', placeholder: '搜笔记', action: { id: 'search' }, ...extra });
const buttons: PluginBlock = { type: 'buttons', buttons: [
  { label: '删除', style: 'primary', action: { id: 'delete_record', payload: { recordId: 'r1' } } },
  { label: '取消', style: 'secondary', action: { id: 'cancel' } },
] };

beforeEach(() => {
  localStorage.clear();
  setLang('zh', false);
  resetSession();
  login();
  shelf = [plugin('feishu-notes', '飞书笔记'), plugin('ai-news', '每日AI新闻')];
  pages = {
    'feishu-notes': page('我的笔记', { type: 'section', title: '12月25日' }),
    'ai-news': page('今日 AI 新闻', { type: 'empty', title: '今天还没有新的 AI 新闻' }),
  };
  intercept = () => undefined;
  respond = () => ({});
  fetchMock.mockReset().mockImplementation(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const special = intercept(url, method);
    if (special) return special;
    if (url.startsWith('/api/plugins')) return pluginsApi(url, method, init.body as string);
    if (url === '/api/users/me') return json(user);
    if (url === '/api/billing/quota') return json({ balance: 128 });
    if (url.startsWith('/api/chat/messages')) return json([]);
    return json({});
  });
  writeText.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('打开插件自己的页面', () => {
  it('从列表点一行进来：标题和内容由插件给，「管理」进详情，返回回列表', async () => {
    await open('/plugins');
    await click(link(/^飞书笔记/));
    expect(path()).toBe('/plugin/feishu-notes');
    expect(heading('我的笔记')).toBeTruthy();
    expect(heading('12月25日')).toBeTruthy();
    expect(link('管理').getAttribute('href')).toBe('/plugins/feishu-notes');
    await click(button('返回'));
    expect(path()).toBe('/plugins');
  });
  it('直接打开或刷新是同一个插件，返回去列表', async () => {
    await open('/plugin/ai-news');
    expect(heading('今日 AI 新闻')).toBeTruthy();
    await click(button('返回'));
    expect(path()).toBe('/plugins');
  });
  it('从主页进来，点「插件」去列表，浏览器后退回到这一页', async () => {
    await open('/');
    await goTo('/plugin/ai-news');
    await click(button('返回'));
    expect(path()).toBe('/plugins');
    await browserBack(); await flush();
    expect(path()).toBe('/plugin/ai-news');
  });
  it('没安装：转到详情页，不多一条历史；装好后点「打开」进来，后退回详情', async () => {
    shelf[0].installed = false;
    await open('/about', '/plugin/feishu-notes');
    expect(path()).toBe('/plugins/feishu-notes');
    await click(button('安装'));
    await click(link('打开'));
    expect(heading('我的笔记')).toBeTruthy();
    await browserBack(); await flush();
    expect(path()).toBe('/plugins/feishu-notes');
    await goTo(-1);
    expect(path()).toBe('/about');
  });
  it('插件不存在：说明，不给重试和管理', async () => {
    await open('/plugin/no-such-plugin');
    expect(screen.getByText('插件不存在')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '重试' })).toBeNull();
    expect(screen.queryByRole('link', { name: '管理' })).toBeNull();
  });
  it('取回失败显示原因和重试，这时也能去管理', async () => {
    intercept = (url) => (url === `${NOTES}/page` ? Promise.resolve(json({ message: '插件暂时不可用，请稍后再试' }, 502)) : undefined);
    await open('/plugin/feishu-notes');
    expect(screen.getByText('插件暂时不可用，请稍后再试')).toBeTruthy();
    expect(link('管理')).toBeTruthy();
    intercept = () => undefined;
    await click(button('重试'));
    expect(heading('我的笔记')).toBeTruthy();
    expect(screen.queryByText('插件暂时不可用，请稍后再试')).toBeNull();
  });
  it('取回失败后账户已经在别处换掉、还没收到通知：重试不拿另一个账户的令牌来取', async () => {
    intercept = (url) => (url === `${NOTES}/page` ? offline() : undefined);
    await open('/plugin/feishu-notes');
    testMode.enter();
    await click(button('重试'));
    expect(calls(`${NOTES}/page`)).toHaveLength(1);
  });
  it('从设置页一路进来，经过插件页和管理，后退到详情，再点「插件」到列表', async () => {
    await open('/');
    await click(link('设置'));
    await click(link('插件'));
    await click(link(/^飞书笔记/));
    await click(link('管理'));
    expect(path()).toBe('/plugins/feishu-notes');
    await click(link('打开'));
    await browserBack(); await flush();
    expect(path()).toBe('/plugins/feishu-notes');
    await click(button('返回'));
    expect(path()).toBe('/plugins');
    await click(link('设置'));
    expect(path()).toBe('/settings');
  });
  it.each([
    ['打开时发现没安装', async () => { shelf[0].installed = false; await click(link(/^飞书笔记/)); }],
    ['点了打开详情的按钮', async () => { await click(link(/^飞书笔记/)); await click(button('连接飞书')); }],
    ['点按钮时发现刚卸载了', async () => { await click(link(/^飞书笔记/)); shelf[0].installed = false; await click(button('取消')); }],
  ])('从设置页进来，%s而转到详情：一路返回仍回到设置页', async (_, turn) => {
    const connect: PluginBlock = { type: 'buttons', buttons: [{ label: '连接飞书', style: 'primary', action: { id: 'app:open_detail' } }] };
    pages['feishu-notes'] = page('我的笔记', connect, buttons);
    await open('/');
    await click(link('设置'));
    await click(link('插件'));
    await turn();
    expect(path()).toBe('/plugins/feishu-notes');
    await click(button('返回'));
    expect(path()).toBe('/plugins');
    await click(link('设置'));
    expect(path()).toBe('/settings');
  });
  it('从第三方授权回来再打开：一路返回都不会退到第三方的页面', async () => {
    await open('/about', '/plugins/feishu-notes?connect=ok'); // 前一条当作第三方的授权页
    await click(link('打开'));
    const seen = [];
    await click(button('返回')); // 插件页的「插件 ›」
    seen.push(path());
    await click(link('聊天'));
    seen.push(path());
    expect(seen).toEqual(['/plugins', '/']);
  });
  it('直接换到另一个插件：不带过来上一个的内容', async () => {
    await open('/plugin/feishu-notes');
    intercept = (url) => (url === '/api/plugins/ai-news/page' ? offline() : undefined);
    await goTo('/plugin/ai-news');
    expect(screen.queryByText('12月25日')).toBeNull();
    expect(screen.getByText(NETWORK)).toBeTruthy();
    expect(calls(`${NOTES}/page`)).toHaveLength(1);
  });
});

describe('九种积木', () => {
  it('按说明书的顺序显示，文字原样、换行保留', async () => {
    await show(
      input(), search({ value: '周会' }), { type: 'section', title: '12月25日' }, { type: 'card_list', items: [note, { title: '周会要点' }] },
      { type: 'text', text: '第一行\n<img src=x>' }, buttons, { type: 'empty', title: '还没有记录', body: '说一句试试' },
      { type: 'notice', tone: 'warning', text: '飞书暂时不可用' },
    );
    expect(box('写一条笔记').tagName).toBe('TEXTAREA');
    expect(box('写一条笔记').value).toBe('');
    expect(box('搜笔记').value).toBe('周会');
    for (const text of ['王老师推荐的书', '《置身事内》，先看前三章。', '09:12', '读书', '经济']) expect(card('王老师推荐的书').textContent).toContain(text);
    expect(screen.getByText(/第一行/).textContent).toBe('第一行\n<img src=x>');
    expect(document.querySelector('.blocks img')).toBeNull();
    expect(screen.getByText('说一句试试')).toBeTruthy();
    const order = [button('记下'), button('搜索'), heading('12月25日'), card('周会要点'), screen.getByText(/第一行/), button('取消'),
      screen.getByText('还没有记录'), screen.getByText('飞书暂时不可用')];
    order.slice(1).forEach((el, i) => expect(order[i].compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy());
  });
  it('单行的输入框是一行的', async () => {
    await show(input({ multiline: false }));
    expect(box('写一条笔记').tagName).toBe('INPUT');
  });
  it('提示条分普通和警告', async () => {
    await show({ type: 'notice', tone: 'info', text: '还没有连接飞书' }, { type: 'notice', tone: 'warning', text: '飞书暂时不可用' });
    const tone = (text: string) => screen.getByText(text).closest('.notice')!.classList.contains('warning');
    expect([tone('还没有连接飞书'), tone('飞书暂时不可用')]).toEqual([false, true]);
  });
  it('不认识的积木跳过，其余照常', async () => {
    await show({ type: 'section', title: '上面' }, { type: 'map', points: [1] } as unknown as PluginBlock, { type: 'section', title: '下面' });
    expect(heading('上面')).toBeTruthy();
    expect(heading('下面')).toBeTruthy();
  });
  it('带动作的卡片：标题和正文是一个按钮，链接和「复制」在按钮外；不带动作的不是按钮', async () => {
    await show({ type: 'card_list', items: [{ ...note, action: { id: 'pick' } }, { title: '周会要点' }] });
    const hit = button(/王老师推荐的书/);
    expect(hit.textContent).toBe('王老师推荐的书《置身事内》，先看前三章。');
    expect(hit.querySelector('a, button')).toBeNull();
    expect(link('在飞书打开').closest('button')).toBeNull();
    expect(screen.queryByRole('button', { name: /周会要点/ })).toBeNull();
  });
  it('带动作、只有附注的卡片也点得到', async () => {
    await show({ type: 'card_list', items: [{ meta: '09:12', action: { id: 'pick' } }] });
    expect(button('09:12')).toBeTruthy();
  });
});

describe('链接', () => {
  it('在新标签页打开，没有自带文字时显示「查看原文」', async () => {
    await show({ type: 'card_list', items: [note, { title: '新闻', link: { url: 'http://example.com/a' } }] });
    for (const [name, href] of [['在飞书打开', 'https://example.feishu.cn/base/1'], ['查看原文', 'http://example.com/a']]) {
      expect(link(name).getAttribute('href')).toBe(href);
      expect(link(name).getAttribute('target')).toBe('_blank');
      expect(link(name).getAttribute('rel')).toBe('noopener noreferrer');
    }
  });
  it.each(['javascript:alert(1)', ' JavaScript:alert(1)', 'java\nscript:alert(1)', 'data:text/html,x', '//example.com', '/plugins', '不是地址', ''])(
    '%j 不成为链接，卡片其余部分照常', async (url) => {
      await show({ type: 'card_list', items: [{ title: '新闻', link: { url, label: '点我' } }] });
      expect(card('新闻').querySelector('a')).toBeNull();
    });
});

describe('复制', () => {
  it('卡片只显示前 100 个字，复制到的是 600 个字的全文', async () => {
    const full = '字'.repeat(600);
    await show({ type: 'card_list', items: [{ title: '长笔记', body: full.slice(0, 100), copy_text: full }] });
    expect(card('长笔记').textContent).not.toContain('字'.repeat(101));
    await click(copyIn(card('长笔记')));
    expect(copied()).toBe(full);
    expect(within(card('长笔记')).getByRole('status').textContent).toBe('已复制');
  });
  it('没有全文的卡片复制标题、正文、网址；只有附注和标签的不提供', async () => {
    await show({ type: 'card_list', items: [note, { meta: '只有附注', tags: ['标签'] }] });
    await click(copyIn(card('王老师推荐的书')));
    expect(copied()).toBe('王老师推荐的书\n《置身事内》，先看前三章。\nhttps://example.feishu.cn/base/1');
    expect(within(card('只有附注')).queryByRole('button')).toBeNull();
  });
  it('文字和提示条能复制，标题、空状态、按钮、输入框不提供', async () => {
    await show({ type: 'text', text: '一段文字' }, { type: 'notice', tone: 'info', text: '一句提示' },
      { type: 'section', title: '12月25日' }, { type: 'empty', title: '还没有记录', body: '说一句试试' }, buttons, input(), search());
    const all = screen.getAllByRole('button', { name: '复制' });
    expect(all).toHaveLength(2);
    await click(all[0]);
    expect(copied()).toBe('一段文字');
    await click(all[1]);
    expect(copied()).toBe('一句提示');
  });
  it('标明能复制的文字，「复制」不随悬停隐藏', async () => {
    await show({ type: 'text', text: '周报全文', copyable: true }, { type: 'text', text: '普通文字' });
    const always = (text: string) => copyIn(screen.getByText(text).closest('.copyable') as HTMLElement).closest('.copybox')!.classList.contains('always');
    expect([always('周报全文'), always('普通文字')]).toEqual([true, false]);
  });
});

describe('不传 onAction（聊天里的卡片）', () => {
  it('只给看样子的：哪种积木旁边都没有「复制」，标明能复制的文字除外', () => {
    const blocks: PluginBlock[] = [{ type: 'text', text: '一段文字' }, { type: 'card_list', items: [note] }, { type: 'notice', tone: 'info', text: '提示' }, water];
    const { container, rerender } = render(<Blocks blocks={blocks} plain />);
    expect(container.textContent).not.toContain('复制');
    rerender(<Blocks blocks={[{ type: 'text', text: '写好的', copyable: true }]} plain />);
    expect(screen.getAllByRole('button', { name: '复制' })).toHaveLength(1);
    rerender(<Blocks blocks={blocks} />);
    expect(screen.getAllByRole('button', { name: '复制' })).toHaveLength(4);
  });
  it('带动作的卡片只是卡片，按钮、搜索、输入都不画，其余照常', () => {
    render(<Blocks blocks={[{ type: 'text', text: '一段文字' }, { type: 'card_list', items: [{ ...note, action: { id: 'pick' } }] }, buttons, search(), input()]} />);
    expect(screen.getByText('一段文字')).toBeTruthy();
    expect(screen.getByText('王老师推荐的书')).toBeTruthy();
    expect(link('在飞书打开')).toBeTruthy();
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
    expect(screen.queryAllByRole('searchbox')).toHaveLength(0);
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['复制', '复制']);
  });
});

describe('动作', () => {
  const ACTIONS = `${NOTES}/actions`;
  const sent = () => calls(ACTIONS, 'POST').map((c) => JSON.parse(c[1].body));
  const toast = () => screen.getAllByRole('status').filter((x) => !x.closest('.copybox')).map((x) => x.textContent).join('|');
  const write = async (el: Element, value: string) => { await act(async () => { fireEvent.change(el, { target: { value } }); }); };
  const enter = async (el: Element, extra = {}) => { await act(async () => { fireEvent.keyDown(el, { key: 'Enter', keyCode: 13, ...extra }); }); await flush(); };
  const defer = () => { let resolve!: (r: Response) => void; const promise = new Promise<Response>((r) => { resolve = r; }); return { promise, resolve }; };
  const settle = async (slow: ReturnType<typeof defer>, res: Response) => { await act(async () => slow.resolve(res)); await flush(); };
  const hold = () => { const slow = defer(); respond = () => slow.promise; return slow; };

  it('记一条笔记：发出原文；成功后列表有这条，输入框清空，底部有提示', async () => {
    respond = ({ text }) => ({ page: page('我的笔记', input(), list({ title: text!.trim() })), toast: '已记到飞书' });
    await show(input());
    await write(box('写一条笔记'), '  买书\n');
    await click(button('记下'));
    expect(sent()).toEqual([{ action: 'add_note', text: '  买书\n' }]);
    expect(card('买书')).toBeTruthy();
    expect(box('写一条笔记').value).toBe('');
    expect(button('记下').disabled).toBe(true);
    expect(toast()).toBe('已记到飞书');
  });
  it.each([
    ['只返回提示', () => ({ toast: '飞书暂时不可用，请稍后再试' }), '飞书暂时不可用，请稍后再试'],
    ['断网', offline, NETWORK],
    ['插件出错', async () => json({ message: '插件暂时不可用，请稍后再试' }, 502), '插件暂时不可用，请稍后再试'],
  ])('%s：说明原因，页面、写好的字和焦点都不动，可以再点', async (_, result, text) => {
    respond = result;
    await show(input({ multiline: false }), list(note));
    const el = box('写一条笔记');
    el.focus();
    await write(el, '买书');
    await enter(el);
    expect(toast()).toBe(text);
    expect(box('写一条笔记')).toBe(el);
    expect(el.value).toBe('买书');
    expect(document.activeElement).toBe(el);
    expect(card('王老师推荐的书')).toBeTruthy();
    await click(button('记下'));
    expect(sent()).toHaveLength(2);
  });
  it('做下一件事时，上一次的提示就收掉：不会一边是新页面，一边还写着失败', async () => {
    respond = () => ({ toast: '飞书暂时不可用，请稍后再试' });
    await show(buttons);
    await click(button('取消'));
    expect(toast()).toBe('飞书暂时不可用，请稍后再试');
    respond = () => ({ page: page('喝水') });
    await click(button('取消'));
    expect(heading('喝水')).toBeTruthy();
    expect(toast()).toBe('');
  });
  it('没有新页面也没有提示：什么都不变', async () => {
    await show(input());
    await write(box('写一条笔记'), '买书');
    await click(button('记下'));
    expect(box('写一条笔记').value).toBe('买书');
    expect(toast()).toBe('');
  });
  it('等结果时按钮不可用、框不能改但焦点还在；连点、换别的点、按回车都只有一个请求', async () => {
    const slow = hold();
    await show(input({ multiline: false }), search(), buttons, list(record(1)));
    await write(box('写一条笔记'), '买书');
    box('写一条笔记').focus();
    await act(async () => { fireEvent.click(button('取消')); fireEvent.click(button('取消')); fireEvent.click(button('记下')); });
    for (const name of ['记下', '搜索', '删除', '取消', /杯数 1/]) expect(button(name).disabled).toBe(true);
    for (const name of ['写一条笔记', '搜笔记']) expect([box(name).readOnly, box(name).disabled]).toEqual([true, false]);
    expect(document.activeElement).toBe(box('写一条笔记'));
    await enter(box('写一条笔记'));
    await enter(box('搜笔记'));
    expect(sent()).toEqual([{ action: 'cancel' }]);
    await settle(slow, json({}));
    for (const name of ['记下', '搜索', '取消']) expect(button(name).disabled).toBe(false);
    expect(box('写一条笔记').readOnly).toBe(false);
  });
  it('点一条记录：带上它的数据，新页面里有确认，再点删除', async () => {
    respond = ({ action }) => (action === 'pick_record' ? { page: asking(40) } : { page: page('喝水'), toast: '已删除' });
    await show(list(...records(1, 50)));
    await click(button(/^杯数 40/));
    const [picked, question, next] = [button(/^杯数 40/), screen.getByText('删除这条记录？ 杯数 40'), button(/^杯数 41/)];
    const before = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect([before(picked, question), before(question, next)]).toEqual([true, true]);
    await click(button('删除'));
    expect(sent()).toEqual([
      { action: 'pick_record', payload: { recordId: 'r40' } }, { action: 'delete_record', payload: { recordId: 'r1' } },
    ]);
    expect(toast()).toBe('已删除');
  });
  describe('双击只算一次点击', () => {
    // 浏览器给的 detail 是同一处连点的第几下；键盘触发的是 0
    const tap = async (el: Element, detail: number) => { await act(async () => { fireEvent.click(el, { detail }); }); await flush(); };

    it('双击一条记录：第二下落在新出现的「删除」上不算；隔一会儿再点、用键盘按都算', async () => {
      respond = ({ action }) => (action === 'pick_record' ? { page: page('喝水', buttons, list(record(1))) } : {});
      await show(list(record(1)));
      await tap(button(/^杯数 1/), 1);
      await tap(button('删除'), 2);
      expect(sent().map((x) => x.action)).toEqual(['pick_record']);
      await tap(button('删除'), 1);
      await tap(button('删除'), 0);
      expect(sent().map((x) => x.action)).toEqual(['pick_record', 'delete_record', 'delete_record']);
    });
    it('第二下落在新出现的记录上也不算', async () => {
      respond = () => ({ page: page('喝水', list(record(1))) });
      await show(buttons);
      await tap(button('取消'), 1);
      await tap(button(/^杯数 1/), 2);
      expect(sent().map((x) => x.action)).toEqual(['cancel']);
      await tap(button(/^杯数 1/), 1);
      expect(sent()).toHaveLength(2);
    });
    it('只返回提示、按钮马上又能点时，「记下」和「搜索」的第二下也不算', async () => {
      respond = () => ({ toast: '飞书暂时不可用，请稍后再试' });
      await show(input(), search());
      await write(box('写一条笔记'), '买书');
      for (const name of ['记下', '搜索']) {
        await tap(button(name), 1);
        await tap(button(name), 2);
      }
      expect(sent().map((x) => x.action)).toEqual(['add_note', 'search']);
      await tap(button('记下'), 1);
      expect(sent()).toHaveLength(3);
    });
  });
  it('输入框没有内容、只有空白时不能提交', async () => {
    await show(input({ multiline: false }));
    expect(button('记下').disabled).toBe(true);
    await write(box('写一条笔记'), ' \u3000 ');
    expect(button('记下').disabled).toBe(true);
    await enter(box('写一条笔记'));
    expect(sent()).toEqual([]);
  });
  it('单行时回车提交，中文组字中的回车不算；多行时回车是换行', async () => {
    await show(input({ multiline: false }));
    await write(box('写一条笔记'), '买书');
    await enter(box('写一条笔记'), { isComposing: true });
    await enter(box('写一条笔记'), { keyCode: 229 });
    expect(sent()).toEqual([]);
    await enter(box('写一条笔记'));
    expect(sent()).toEqual([{ action: 'add_note', text: '买书' }]);
    cleanup();
    await show(input());
    await write(box('写一条笔记'), '买书');
    await enter(box('写一条笔记'));
    expect(sent()).toHaveLength(1);
  });
  it('按住回车不放：只提交一次，不会每次失败后又自动重发', async () => {
    respond = () => ({ toast: '飞书暂时不可用，请稍后再试' });
    await show(input({ multiline: false }), search());
    await write(box('写一条笔记'), '买书');
    for (const name of ['写一条笔记', '搜笔记']) {
      await enter(box(name));
      await enter(box(name), { repeat: true });
      await enter(box(name), { repeat: true });
    }
    expect(sent()).toEqual([{ action: 'add_note', text: '买书' }, { action: 'search' }]);
    await enter(box('写一条笔记')); // 松开再按算新的一次
    expect(sent()).toHaveLength(3);
  });
  it('搜索：带去掉首尾空白的字；新页面的框里是这次搜的；清空后也能提交，不带文字', async () => {
    respond = ({ text }) => ({ page: page('我的笔记', search({ value: text })) });
    await show(search());
    await write(box('搜笔记'), ' 周会 ');
    await click(button('搜索'));
    expect(box('搜笔记').value).toBe('周会');
    await write(box('搜笔记'), '');
    await enter(box('搜笔记'));
    expect(sent()).toEqual([{ action: 'search', text: '周会' }, { action: 'search' }]);
    expect(box('搜笔记').value).toBe('');
  });
  it('打开详情的动作直接进详情，不发请求；别的 app: 动作忽略', async () => {
    const act = (id: string, label: string): PluginBlock => ({ type: 'buttons', buttons: [{ label, style: 'primary', action: { id } }] });
    await show(act('app:something_new', '以后的功能'), act('app:open_detail', '连接飞书'));
    await click(button('以后的功能'));
    expect(path()).toBe('/plugin/feishu-notes');
    await click(button('连接飞书'));
    expect(path()).toBe('/plugins/feishu-notes');
    expect(sent()).toEqual([]);
  });
  it('点的时候发现别处刚卸载了：转到详情，不多一条历史', async () => {
    pages['feishu-notes'] = page('我的笔记', buttons);
    await open('/about', '/plugin/feishu-notes');
    shelf[0].installed = false;
    await click(button('取消'));
    expect(path()).toBe('/plugins/feishu-notes');
    expect(button('安装')).toBeTruthy();
    await goTo(-1);
    expect(path()).toBe('/about');
  });
  it.each([
    ['卸载', () => { shelf[0].installed = false; }, '请先安装这个插件'],
    ['删掉', () => { shelf = []; }, '插件不存在'],
  ])('提交文字时发现刚在别处%s了：说明原因，留在这一页，写好的字还在', async (_, change, reason) => {
    await show(input(), search());
    await write(box('写一条笔记'), '买生日蛋糕');
    change();
    await click(button('记下'));
    expect(toast()).toBe(reason);
    expect(path()).toBe('/plugin/feishu-notes');
    expect(box('写一条笔记').value).toBe('买生日蛋糕');
    await write(box('搜笔记'), '周会');
    await click(button('搜索'));
    expect(path()).toBe('/plugin/feishu-notes');
    expect([box('写一条笔记').value, box('搜笔记').value]).toEqual(['买生日蛋糕', '周会']);
  });
  it('点的时候发现已经在手机上删掉了：说明插件不存在，不留着点不动的页面', async () => {
    pages['feishu-notes'] = page('我的笔记', buttons);
    await open('/plugin/feishu-notes');
    shelf = [];
    await click(button('取消'));
    expect(screen.getByText('插件不存在')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '取消' })).toBeNull();
  });
  it('提示约 3 秒后消失；新的替换旧的，重新计时', async () => {
    let n = 0;
    respond = () => ({ toast: `第 ${++n} 次` });
    await show(buttons);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const press = () => act(async () => { fireEvent.click(button('取消')); });
      const wait = (ms: number) => act(async () => { vi.advanceTimersByTime(ms); });
      await press();
      expect(toast()).toBe('第 1 次');
      await wait(2000);
      await press();
      expect(toast()).toBe('第 2 次');
      await wait(2000);
      expect(toast()).toBe('第 2 次');
      await wait(1500);
      expect(toast()).toBe('');
    } finally {
      vi.useRealTimers();
    }
  });
  it.each([
    ['新页面', () => json({ page: page('晚到的页面'), toast: '晚到的提示' })],
    ['已卸载', () => json({ message: '请先安装这个插件' }, 403)],
  ])('结果（%s）回来时已经离开：不跳走，也不提示', async (_, late) => {
    const slow = hold();
    await show(buttons);
    await click(button('取消'));
    await goTo('/about');
    await settle(slow, late());
    expect(path()).toBe('/about');
    expect(screen.queryByText('晚到的提示')).toBeNull();
  });
  it('结果没回来就换到另一个插件：新的那个不受影响', async () => {
    const slow = hold();
    pages['ai-news'] = page('今日 AI 新闻', buttons);
    await show(buttons);
    await click(button('取消'));
    await goTo('/plugin/ai-news');
    expect(button('取消').disabled).toBe(false);
    await settle(slow, json({ page: page('晚到的页面'), toast: '晚到的提示' }));
    expect(heading('今日 AI 新闻')).toBeTruthy();
    expect(toast()).toBe('');
  });
  it('账户在别处换掉、还没收到通知：不发请求，晚到的结果也不显示', async () => {
    const slow = hold();
    await show(buttons);
    await click(button('取消'));
    testMode.enter();
    await settle(slow, json({ page: page('晚到的页面') }));
    expect(heading('我的笔记')).toBeTruthy();
    cleanup();
    testMode.leave();
    await show(buttons);
    testMode.enter();
    await click(button('取消'));
    expect(sent()).toHaveLength(1);
  });

  it('Scenario 插件页上的图：画在记录上面，点一天看得到那天的数，不发请求；不认识的图跳过', async () => {
    await show(water, { ...water, kind: 'radar' } as never, list(record(1)));
    const charts = [...document.querySelectorAll('.chart')];
    expect(charts).toHaveLength(1);
    expect(charts[0].compareDocumentPosition(button(/^杯数 1/)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const svg = charts[0].querySelector('svg')!;
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 300, height: 160 }) as DOMRect;
    await act(async () => { fireEvent.pointerMove(svg, { clientX: 299, clientY: 50, pointerType: 'mouse' }); });
    expect(charts[0].querySelector('.tip')?.textContent).toBe('3 杯12-25');
    expect(sent()).toEqual([]);
  });

  describe('回到顶部', () => {
    const scrollIntoView = vi.fn();
    beforeEach(() => { scrollIntoView.mockReset(); Element.prototype.scrollIntoView = scrollIntoView; });
    afterEach(() => { delete (Element.prototype as Partial<Element>).scrollIntoView; });

    it('来了新页面就回到顶部；只有提示时不动', async () => {
      respond = () => ({ toast: '飞书暂时不可用，请稍后再试' });
      await show(buttons);
      await click(button('取消'));
      expect(scrollIntoView).not.toHaveBeenCalled();
      respond = () => ({ page: page('喝水', buttons) });
      await click(button('取消'));
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
      // 测试模式下滚动的是 .shell 自己，对它自己调没有用，要用它里面最上面的那个
      expect(scrollIntoView.mock.contexts[0]).toBe(document.querySelector('.shell')!.firstElementChild);
      respond = () => ({ page: page('喝水', buttons) }); // 内容一模一样的页面也算新页面
      await click(button('取消'));
      expect(scrollIntoView).toHaveBeenCalledTimes(2);
    });

    it('Scenario 删除自建插件的一条记录：滚到问的那一组看得见，本来就看得见时不动；答完留在原处', async () => {
      respond = ({ action }) => ({ page: action === 'pick_record' ? asking(40) : page('喝水', list(...records(1, 50))) });
      await show(list(...records(1, 50)));
      await click(button(/^杯数 40/));
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
      const group = scrollIntoView.mock.contexts[0] as Element;
      expect([group.contains(screen.getByText('删除这条记录？ 杯数 40')), group.contains(button('删除')), group.contains(button(/^杯数 41/))]).toEqual([true, true, false]);
      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' }); // 已经看得见时浏览器不滚
      // 答完也留在原处；之后别的动作换来的页面照旧回到顶部
      await click(button('取消'));
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
      respond = () => ({ page: page('喝水', list(record(1))) });
      await click(button(/^杯数 40/));
      expect(scrollIntoView).toHaveBeenCalledTimes(2);
      expect(scrollIntoView.mock.contexts[1]).toBe(document.querySelector('.shell')!.firstElementChild);
    });

    it('新页面只有提示条、没有要选的按钮：照旧回到顶部', async () => {
      respond = () => ({ page: page('我的笔记', { type: 'notice', tone: 'warning', text: '最近的笔记没取到' }, list(note), buttons) });
      await show(list(...records(1, 50)));
      await click(button(/^杯数 40/));
      expect(scrollIntoView.mock.contexts).toEqual([document.querySelector('.shell')!.firstElementChild]);
    });

    it('打开页面时本来就有提示和按钮（比如去连接飞书）：不滚；点了以后照旧回到顶部', async () => {
      respond = () => ({ page: page('我的笔记', list(note)) });
      await show({ type: 'notice', tone: 'info', text: '还没连接飞书' }, buttons);
      expect(scrollIntoView).not.toHaveBeenCalled();
      await click(button('取消'));
      expect(scrollIntoView.mock.contexts).toEqual([document.querySelector('.shell')!.firstElementChild]);
    });
  });
});
