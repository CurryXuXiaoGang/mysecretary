// 测试用：整页画出来，后端是假的。照着手机 plugin_builder_page_test.dart 的用例走
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement, useEffect } from 'react';
import { NavigateFunction, useLocation, useNavigate } from 'react-router-dom';
import { vi } from 'vitest';
import { App } from '../App';
import { getLang, setLang } from '../i18n';
import { MemoryRouter } from '../testRouter';
import { cookie, LOGIN, resetSession, signIn, subOf } from '../testSession';
import { builderJson, scenesJson } from './fixtures';

export const json = (body: unknown, status = 200) => new Response(body === undefined ? null : JSON.stringify(body), { status });
export const plugin = (id: string, extra = {}) => ({
  id, name: '体重记录', intro: '体重，说一句就记下', icon: { glyph: '重', color: '#2563EB' }, needsAccount: false, hasDailyCard: false, installed: true,
  serviceName: null, connection: null, kind: 'recipe', mine: true, needsFix: false, reminder: null, description: '说明', dataLocation: '你的账号里', willDo: ['记一条'], cannotDo: ['别的'], ...extra,
});
export const weight = { version: 1, language: 'zh', name: '体重记录', icon: { glyph: '重', color: '#2563EB' }, intro: '体重，说一句就记下',
  record: { fields: [{ key: 'f1', label: '体重', type: 'number', unit: '公斤', agg: 'latest' }] },
  abilities: [{ action: 'add_record', example: '今天早上 62.5 公斤' }, { action: 'show_recent', example: '最近体重怎么样' }], page: { show: 'records' },
  remind: { times: ['21:00'], days: [1, 2, 3, 4, 5, 6, 7], text: '今天体重多少？' } };

type Reply = Response | Promise<Response>;
type Stored = { package: Record<string, unknown>; needsFix?: boolean; hasRecords?: boolean };
// 假后端：每条用例开始时重置，用例里可以改
export const server = {
  answer: (() => undefined) as (method: string, url: string, body: Record<string, unknown>) => Reply | undefined, // 不管的走默认
  shelf: [] as Record<string, unknown>[], // 插件列表
  stored: {} as Record<string, Stored>, // 自己建的，编辑时取的那份
  canCreate: true,
  scenes: scenesJson.log, // 最后一步
};
const user = (id: string) => ({
  id, nickname: id === 't1' ? '测试员' : '阿明', assistantName: '小白', assistantAvatar: null, userAvatar: null, language: getLang(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  morningGreetingTime: '23:59:00', nightSummaryTime: '23:59:00', sleepStartTime: '23:00', sleepEndTime: '07:00', workStartTime: '09:00', workEndTime: '18:00', isTestAccount: id === 't1', canUseTestAccount: true,
});
const fetchMock = vi.fn();
export const sent = (method: string, url: string) => fetchMock.mock.calls.filter((c) => c[0] === url && (c[1].method ?? 'GET') === method).map((c) => (c[1].body ? JSON.parse(c[1].body) : undefined));
// 最近一次发到这里的请求，断开了没有看它
export const signalOf = (url: string) => fetchMock.mock.calls.findLast((c) => c[0] === url)![1].signal as AbortSignal;

export function setUp() {
  localStorage.clear();
  sessionStorage.clear();
  setLang('zh', true);
  resetSession();
  signIn();
  Object.assign(server, { answer: () => undefined, shelf: [plugin('u-1')], stored: { 'u-1': { package: weight, hasRecords: true } }, canCreate: true, scenes: scenesJson.log });
  fetchMock.mockReset().mockImplementation(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET', { stored } = server;
    const special = server.answer(method, url, init.body ? JSON.parse(init.body as string) : {});
    if (special) return special;
    if (url === `${LOGIN}/auth/refresh`) return json({}, cookie.user === null ? 401 : 200);
    if (url.startsWith('/api') && cookie.user === null) return json({ message: '请先登录' }, 401);
    if (url === '/api/users/me') return json(user(subOf(init)));
    if (url === '/api/billing/quota') return json({ balance: 10, estimatedReplies: 5 });
    if (url === '/api/plugins/builder') return json({ ...builderJson[getLang()], canCreate: server.canCreate });
    if (url === '/api/plugins') return json(server.shelf);
    if (url === '/api/plugins/mine/preview') return json({ scenes: server.scenes });
    if (url === '/api/plugins/mine/try') return json({ text: '本周完成：登录页改版。' });
    if (url === '/api/plugins/mine' && method === 'POST') { server.shelf = [...server.shelf, plugin('u-new')]; return json({ id: 'u-new' }, 201); }
    const mine = /^\/api\/plugins\/mine\/([\w-]+)$/.exec(url)?.[1];
    if (mine && !stored[mine]) return json({ message: '插件不存在' }, 404);
    if (mine && method === 'GET') return json({ id: mine, needsFix: false, hasRecords: false, ...stored[mine] });
    if (mine && method === 'PUT') { stored[mine].package = JSON.parse(init.body as string); return json(undefined, 204); }
    if (mine && method === 'DELETE') { server.shelf = server.shelf.filter((p) => p.id !== mine); return json(undefined, 204); }
    const one = server.shelf.find((p) => url === `/api/plugins/${p.id}`);
    if (one) return json(one);
    return url.startsWith('/api/plugins/') ? json({ message: '插件不存在' }, 404) : json(url.includes('/tasks') ? { tasks: [], marks: {} } : []);
  });
  vi.stubGlobal('fetch', fetchMock);
  Element.prototype.scrollIntoView = vi.fn(() => Promise.resolve()) as never; // jsdom 没有；新版 Chrome 里它返回 Promise
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
}
export const tearDown = () => { cleanup(); vi.unstubAllGlobals(); };

let go: NavigateFunction;
function Probe() {
  const navigate = useNavigate();
  useEffect(() => { go = navigate; }, [navigate]);
  return createElement('output', { 'data-testid': 'path' }, useLocation().pathname);
}
export const path = () => screen.getByTestId('path').textContent;
export const flush = () => act(async () => { await new Promise((r) => setTimeout(r)); });
export const open = async (...at: string[]) => {
  render(createElement(MemoryRouter, { initialEntries: at, initialIndex: at.length - 1 }, createElement(App), createElement(Probe)));
  await flush();
};
export const browserBack = async () => { await act(async () => { await go(-1); }); await flush(); };
export const goTo = async (to: string) => { await act(async () => { await go(to); }); await flush(); };
export const click = async (el: Element) => { await act(async () => { fireEvent.click(el); }); await flush(); };
export const type = async (el: Element, value: string) => { await act(async () => { fireEvent.change(el, { target: { value } }); }); };
export const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
export const choice = (name: string | RegExp) => screen.getByRole('radio', { name }) as HTMLInputElement;
export const field = (name: string | RegExp) => screen.getByRole('textbox', { name }) as HTMLTextAreaElement;
export const next = () => click(button('下一步'));
export const text = () => document.querySelector('.page')!.textContent!;
export const title = () => document.querySelector('.page h2')!.textContent;
// 从插件列表点「新建插件」进来，选一类
export const start = async (purpose: RegExp) => { await open('/plugins', '/plugins/new'); await click(button(purpose)); };
