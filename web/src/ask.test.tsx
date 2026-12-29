import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import { setLang } from './i18n';
import { browserBack, button, click, flush, goTo, json, open, path, plugin, sent, server, setUp, tearDown, title } from './builder/testPage';
import { cookie, gone, inTest, signIn, switchTabs } from './testSession';
import { Message } from './types';
import { fakeVoice, io, noVoice, settle, socket } from './voice/testVoice';

// 点了插件提醒到的那一页，照着手机 plugin_ask_page_test.dart 的用例走
const Q = '今天体重多少？', GONE = '没找到这个提醒，插件可能已经卸载或者改过了';
const reminder = (text = Q) => ({ times: ['21:00'], days: [1, 2, 3, 4, 5, 6, 7], text, schedule: '每天 21:00' });
const saved = (id: string, role: 1 | 2, content: string): Message => ({ id, role, content, createdAt: new Date(Date.now() - 10_000 + Number(id)).toISOString() });
const MESSAGES = '/api/chat/messages';
let history: Message[], replies: (() => Response)[], plugins: () => Promise<Response> | Response;
const sse = (...events: object[]) => () => new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
const offline = () => Promise.reject(new TypeError('offline'));

beforeEach(() => {
  setUp();
  [history, replies] = [[saved('1', 2, '改好了')], []];
  server.shelf = [plugin('u-1', { reminder: reminder() }), plugin('u-2', { name: '喝水', reminder: reminder('喝水了吗？') })];
  plugins = () => json(server.shelf);
  server.answer = (method, url) => {
    if (url === '/api/plugins') return plugins();
    if (url === MESSAGES && method === 'POST') return replies.shift()!();
    if (url.startsWith(MESSAGES)) return json(history);
  };
});
afterEach(() => { tearDown(); noVoice(); vi.restoreAllMocks(); });

const input = () => screen.getByRole('textbox') as HTMLTextAreaElement;
const lines = () => [...document.querySelectorAll('.msgs .bubble')].map((x) => (x.firstChild as HTMLElement).textContent);
const say = async (text: string) => { fireEvent.change(input(), { target: { value: text } }); await click(button('发送')); };
const text = () => document.body.textContent!;
const back = async () => { await act(async () => { switchTabs(); }); await flush(); };

it('Scenario 没回就走：顶上是插件名，上面是原来的对话，最下面是在问的那句；返回回到原来那一页，什么都没留下', async () => {
  await open('/settings', '/ask/u-1');
  expect([title(), lines(), input().placeholder]).toEqual(['体重记录', ['改好了', Q], '回一句就行']);
  await click(button('返回'));
  expect([path(), sent('POST', MESSAGES)]).toEqual(['/settings', []]);
});
it('直接打开这个地址，返回到主页', async () => {
  await open('/ask/u-1');
  await click(button('返回'));
  expect(path()).toBe('/');
});
it('Scenario 回一个数就记下：带上是在回答哪个插件；答完和主页一样聊，不再带', async () => {
  await open('/', '/ask/u-1');
  replies = [() => { history = [...history, saved('2', 2, Q), saved('3', 1, '62.4'), saved('4', 2, '记好了')]; return sse({ type: 'text', content: '记好了' }, { type: 'done' })(); }, sse({ type: 'error', message: '出错了' })];
  await say('62.4');
  expect(sent('POST', MESSAGES)).toEqual([{ content: '62.4', inputType: 1, context: { type: 'plugin', pluginId: 'u-1' }, entry: 'plugin_ask' }]);
  expect([lines(), input().placeholder]).toEqual([['改好了', Q, '62.4', '记好了'], '有什么想安排的…']);
  await say('明天三点开会');
  expect(sent('POST', MESSAGES)[1]).toEqual({ content: '明天三点开会', inputType: 1, entry: 'plugin_ask' });
  expect(lines().filter((x) => x === Q)).toHaveLength(1); // 后来说的话出错，不再问一遍
});
it('Scenario 说一句回答：和打字一样带上插件', async () => {
  fakeVoice();
  await open('/', '/ask/u-1');
  await act(async () => { fireEvent.click(button('语音输入')); });
  io.allow();
  await settle();
  await act(async () => { socket().open(); socket().say({ type: 'ready' }); socket().say({ type: 'done', text: '六十二点四', reason: 'stop' }); });
  replies = [sse({ type: 'done' })];
  await click(button('发送'));
  expect(sent('POST', MESSAGES)).toEqual([{ content: '六十二点四', inputType: 2, context: { type: 'plugin', pluginId: 'u-1' }, entry: 'plugin_ask' }]);
});
it('Scenario 没得到回复：问的那句再出现，再回还算回答', async () => {
  await open('/', '/ask/u-1');
  replies = [sse({ type: 'error', message: 'LLM 服务调用失败' }), sse({ type: 'done' })];
  await say('62.4');
  expect([lines().at(-1), input().placeholder]).toEqual([Q, '回一句就行']);
  await say('62.5');
  expect(sent('POST', MESSAGES)[1]).toMatchObject({ content: '62.5', context: { type: 'plugin', pluginId: 'u-1' } });
});

describe('Scenario 插件已经删了、不再提醒了：说一声，照样能聊', () => {
  it.each<[string, () => object[]]>([
    ['插件删了，或者是另一个账户的', () => []], ['卸载了', () => [plugin('u-1', { reminder: reminder(), installed: false })]], ['不再提醒了', () => [plugin('u-1')]],
  ])('%s', async (_, list) => {
    server.shelf = list() as Record<string, unknown>[];
    await open('/', '/ask/u-1');
    expect([title(), text().includes(GONE), lines()]).toEqual(['提醒', true, ['改好了']]);
    replies = [sse({ type: 'done' })];
    await say('明天三点开会');
    expect(sent('POST', MESSAGES)).toEqual([{ content: '明天三点开会', inputType: 1, entry: 'plugin_ask' }]);
  });
  it('地址里的编号乱写的，也一样', async () => {
    await open('/', '/ask/%E4%B8%8D%E5%AD%98%E5%9C%A8');
    expect(text()).toContain(GONE);
  });
});

describe('插件列表', () => {
  it('没有网：说明原因，可以重试；取回来就问', async () => {
    plugins = offline;
    await open('/', '/ask/u-1');
    expect(text()).toContain('网络连接失败，请检查网络后重试');
    expect([lines(), text().includes(GONE), screen.queryByRole('textbox')]).toEqual([[], false, null]);
    let arrive!: (r: Response) => void;
    plugins = () => new Promise((r) => { arrive = r; });
    await click(button('重试'));
    expect([text().includes('加载中'), text().includes(GONE)]).toEqual([true, false]);
    await act(async () => { arrive(json(server.shelf)); });
    await flush();
    expect(lines()).toEqual(['改好了', Q]);
  });
  it('人回来时重取：打了一半的字还在；里面没有了再改口；没取到就还用原来的', async () => {
    await open('/', '/ask/u-1');
    fireEvent.change(input(), { target: { value: '打了一半' } });
    plugins = offline;
    await back();
    expect([lines().at(-1), input().value]).toEqual([Q, '打了一半']);
    [server.shelf, plugins] = [[], () => json([])];
    await back();
    expect([text().includes(GONE), lines(), input().value]).toEqual([true, ['改好了'], '打了一半']);
  });
});

it('换到另一条提醒：换成那一句，上一句打了一半的不带过去', async () => {
  await open('/', '/ask/u-1');
  fireEvent.change(input(), { target: { value: '62' } });
  await goTo('/ask/u-2');
  expect([title(), lines().at(-1), input().value]).toEqual(['喝水', '喝水了吗？', '']);
  await browserBack();
  expect(title()).toBe('体重记录');
});
it('同一条提醒第二天又点开：再问一次', async () => {
  await open('/', '/ask/u-1');
  replies = [sse({ type: 'done' })];
  await say('62.4');
  expect(input().placeholder).toBe('有什么想安排的…');
  await goTo('/ask/u-1');
  expect([lines().at(-1), input().placeholder]).toEqual([Q, '回一句就行']);
});
it('登录过期：去登录页，回来还在这一页', async () => {
  cookie.user = null;
  await open('/ask/u-1');
  expect(gone).toHaveLength(1);
  expect(decodeURIComponent(gone[0])).toContain('/login?next=');
  tearDown();
  setUp();
  signIn();
  server.shelf = [plugin('u-1', { reminder: reminder() })];
  await open('/ask/u-1');
  expect(title()).toBe('体重记录');
});
it('在测试账户里点开自己的提醒：说没找到，不切回自己的账户', async () => {
  inTest();
  plugins = () => json([]);
  await open('/', '/ask/u-1');
  expect([text().includes(GONE), text().includes('测试账户 · 每天 04:00 自动清空')]).toEqual([true, true]);
});
it('英文界面', async () => {
  setLang('en', true);
  await open('/', '/ask/u-1');
  expect(input().placeholder).toBe('Just reply here');
  server.shelf = [];
  await back();
  expect(text()).toContain('This reminder is gone. The plugin may have been removed or changed.');
});
