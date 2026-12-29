import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { setLang } from './i18n';
import { browserBack, button, click, flush, goTo, json, open, path, plugin, sent, server, setUp, tearDown, title } from './builder/testPage';
import { testMode } from './api';
import { cookie, gone, inTest, signIn, switchTabs } from './testSession';
import { Message } from './types';
import { fakeVoice, io, noVoice, settle, socket } from './voice/testVoice';

// 点了插件提醒到的那一页，照着手机 plugin_ask_page_test.dart 的用例走
const Q = '今天体重多少？', GONE = '没找到这个提醒，插件可能已经卸载或者改过了';
const reminder = (text = Q) => ({ times: ['21:00'], days: [1, 2, 3, 4, 5, 6, 7], text, schedule: '每天 21:00' });
// 服务端存的：每轮隔 10 秒，问的那句和回答前后脚，秘书的回复隔 3 秒
const saved = (id: string, role: 1 | 2, content: string): Message => ({ id, role, content, createdAt: new Date(Date.now() - 60_000 + Number(id) * 1000).toISOString() });
const turn = (n: number, asked: string, answer: string, reply?: string) => [
  saved(`${n}0.001`, 2, asked), saved(`${n}0.002`, 1, answer), ...(reply ? [saved(`${n}3`, 2, reply)] : []),
];
const MESSAGES = '/api/chat/messages';
let history: Message[], replies: (() => Response)[], plugins: () => Promise<Response> | Response;
const sse = (...events: object[]) => () => new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
const offline = () => Promise.reject(new TypeError('offline'));
// 秘书一直在回，等 finish 说完
const slowly = () => {
  let push!: ReadableStreamDefaultController<Uint8Array>;
  replies = [() => new Response(new ReadableStream({ start(c) { push = c; } }))];
  return async (...events: object[]) => {
    await act(async () => { events.forEach((e) => push.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(e)}\n\n`))); push.close(); });
    await flush();
  };
};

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
const asking = () => [lines().at(-1) === Q, input().placeholder === '回一句就行'];
const YES = [true, true], NO = [false, false];
const entry = { pathname: '/ask/u-1', key: 'k1' } as never; // 刷新以后，浏览器还记得是哪一次点开的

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

describe('回过就是回过了：离开这一页再回来，不再问，再说的也不算回答', () => {
  const answer = async () => { replies = [sse({ type: 'text', content: '记好了' }, { type: 'done' })]; await say('62.4'); };
  const plain = async () => {
    replies = [sse({ type: 'done' })];
    await say('明天三点开会');
    expect(sent('POST', MESSAGES).at(-1)).toEqual({ content: '明天三点开会', inputType: 1, entry: 'plugin_ask' });
  };
  it('Scenario 答完又回到这一页：去插件里看了一眼，再返回', async () => {
    await open('/', '/ask/u-1');
    await answer();
    await goTo('/plugins/u-1');
    await browserBack();
    expect(asking()).toEqual(NO);
    await plain();
  });
  it('网页停在提问页，第二次提醒又点开、又答了：返回到第一次那页，也不再问', async () => {
    await open('/', '/ask/u-1');
    await answer();
    await goTo('/ask/u-1');
    expect(asking()).toEqual(YES);
    await answer();
    await browserBack();
    expect(asking()).toEqual(NO);
    await plain();
  });
  it('刷新了网页，后来又答过别的也一样', async () => {
    await open('/', entry);
    await answer();
    await goTo('/ask/u-2');
    await answer();
    cleanup();
    await open('/', entry);
    expect(asking()).toEqual(NO);
    await plain();
  });
  it('秘书还在回的时候刷新了网页：不再问', async () => {
    await open('/', entry);
    slowly();
    await say('62.4');
    history = [...history, ...turn(1, Q, '62.4')];
    cleanup();
    await open('/', entry);
    expect(asking()).toEqual(NO);
  });
  it('秘书还在回的时候，在别的标签页切去了测试账户；切回来，不再问', async () => {
    await open('/', entry);
    const finish = slowly();
    await say('62.4');
    const other = async (change: () => void) => { change(); await act(async () => { window.dispatchEvent(new StorageEvent('storage', { key: 'testMode' })); }); await flush(); };
    await other(testMode.enter);
    await finish({ type: 'text', content: '记好了' }, { type: 'done' });
    await other(testMode.leave);
    cleanup();
    await open('/', entry);
    expect(asking()).toEqual(NO);
  });
  it('直接打开这个地址的：当天刷新不再问，第二天再打开又问', async () => {
    await open('/ask/u-1');
    await answer();
    cleanup();
    await open('/ask/u-1');
    expect(asking()).toEqual(NO);
    cleanup();
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 86_400_000 });
    await open('/ask/u-1');
    expect(asking()).toEqual(YES);
    vi.useRealTimers();
  });
  it('秘书还在回的时候离开、又返回：不再问；后来没回成，马上再问一遍', async () => {
    await open('/', '/ask/u-1');
    const finish = slowly();
    await say('62.4');
    await goTo('/settings');
    await browserBack();
    expect(asking()).toEqual(NO);
    await finish({ type: 'error', message: '出错了' });
    expect(asking()).toEqual(YES);
  });
  it('离开以后才没回成：返回时再问，再回还算回答', async () => {
    await open('/', '/ask/u-1');
    const finish = slowly();
    await say('62.4');
    await goTo('/settings');
    await finish({ type: 'error', message: '出错了' });
    await browserBack();
    expect(asking()).toEqual(YES);
    replies = [sse({ type: 'done' })];
    await say('62.5');
    expect(sent('POST', MESSAGES)[1]).toMatchObject({ content: '62.5', context: { type: 'plugin', pluginId: 'u-1' } });
  });
});

describe('没收到回复，人回来再看', () => {
  const lost = async () => {
    await open('/', '/ask/u-1');
    replies = [offline as never];
    await say('62.4');
    expect(asking()).toEqual(YES);
  };
  it('发完就合上了盖子，其实已经回好了：看得到回复，不再问', async () => {
    await lost();
    history = [...history, ...turn(1, Q, '62.4')];
    await back();
    expect(asking()).toEqual(YES); // 存下来了，还没回
    history = [...history, saved('13', 2, '记好了')];
    await back();
    expect([lines(), input().placeholder]).toEqual([['改好了', Q, '62.4', '记好了'], '有什么想安排的…']);
  });
  it('接着又答了另一个插件，这时才看到前一个其实回好了：返回去也不再问', async () => {
    await lost();
    await goTo('/ask/u-2');
    replies = [() => { history = [...history, ...turn(1, Q, '62.4', '记好了'), ...turn(2, '喝水了吗？', '喝了', '好的')]; return sse({ type: 'done' })(); }];
    await say('喝了');
    await browserBack();
    expect(asking()).toEqual(NO);
  });
  it('秘书说了出错（回答存下来了，不会再有回复），后来别的回复排在它后面：照样再问', async () => {
    await open('/', '/ask/u-1');
    replies = [() => { history = [...history, ...turn(1, Q, '62.4')]; return sse({ type: 'error', message: '出错了' })(); }];
    await say('62.4');
    history = [...history, saved('30', 2, '好的')];
    await back();
    expect(asking()).toEqual(YES);
  });
  it('没发出去，刷新了网页：照样再问', async () => {
    await open('/', entry);
    replies = [offline as never];
    await say('62.4');
    cleanup();
    await open('/', entry);
    expect(asking()).toEqual(YES);
  });
  it('存下来了、一直没回成，这期间在手机上回了别的插件：那句问话不当成回复，照样再问', async () => {
    await lost();
    history = [...history, ...turn(1, Q, '62.4'), ...turn(2, '喝水了吗？', '喝了', '好的')];
    await back();
    expect(asking()).toEqual(YES);
  });
  it('真的没发出去；这时手机上前一句的回复刚到，正好排在它后面：照样再问', async () => {
    history = [...history, saved('10', 1, '明天开会')];
    await lost();
    history = [...history, saved('13', 2, '好的')];
    await back();
    expect(asking()).toEqual(YES);
  });
  it('第一遍断了，又回一遍没发出去；第一遍其实回好了：不再问', async () => {
    await lost();
    replies = [offline as never];
    await say('62.5');
    history = [...history, ...turn(1, Q, '62.4', '记好了')];
    await back();
    expect(asking()).toEqual(NO);
  });
  it('第一遍断了，再回一遍秘书说出错；第一遍其实回好了：不再问', async () => {
    await lost();
    history = [...history, ...turn(1, Q, '62.4')];
    replies = [() => { history = [...history, saved('13', 2, '记好了'), ...turn(2, Q, '62.5')]; return sse({ type: 'error', message: '出错了' })(); }];
    await say('62.5');
    await back();
    expect(asking()).toEqual(NO);
  });
  it('第一次断了、存下来了没回成，再回一次秘书说出错：人回来照样再问', async () => {
    await lost();
    history = [...history, ...turn(1, Q, '62.4')];
    replies = [() => { history = [...history, ...turn(2, Q, '62.5')]; return sse({ type: 'error', message: '出错了' })(); }];
    await say('62.5');
    expect(asking()).toEqual(YES);
    await back();
    expect(asking()).toEqual(YES);
  });
  it('秘书还在回的时候去了别的页面、取过一次记录，后来断了，其实回好了：不再问', async () => {
    await open('/', '/ask/u-1');
    const finish = slowly();
    await say('62.4');
    history = [...history, ...turn(1, Q, '62.4')];
    await goTo('/');
    await finish(); // 没说完就断了
    history = [...history, saved('13', 2, '记好了')];
    await browserBack();
    await back();
    expect([lines(), input().placeholder]).toEqual([['改好了', Q, '62.4', '记好了'], '有什么想安排的…']);
  });
  it('秘书还在回的时候去了主页，已经看得到回复了，这时才断：不再问', async () => {
    await open('/', '/ask/u-1');
    const finish = slowly();
    await say('62.4');
    history = [...history, ...turn(1, Q, '62.4', '记好了')];
    await goTo('/');
    await finish(); // 回复存好了，「说完了」没传到
    await browserBack();
    expect(asking()).toEqual(NO);
  });
  it('第一遍断了，第二遍还在回的时候去了主页，看得到第一遍其实回好了；第二遍出错：不再问', async () => {
    await lost();
    const finish = slowly();
    await say('62.5');
    history = [...history, ...turn(1, Q, '62.4', '记好了')];
    await goTo('/');
    await finish({ type: 'error', message: '出错了' });
    await browserBack();
    expect(asking()).toEqual(NO);
  });
  it('秘书还在回的时候去了主页，别的回复正好排在这句下面；它自己出错了：照样再问', async () => {
    await open('/', '/ask/u-1');
    const finish = slowly();
    await say('62.4');
    history = [...history, ...turn(1, Q, '62.4', '好的')];
    await goTo('/');
    await finish({ type: 'error', message: '出错了' });
    await browserBack();
    expect(asking()).toEqual(YES);
  });
  it('断了以后去主页说别的，还在回的时候已经看得到前一句回好了；别的这句出错：回到提问页也不再问', async () => {
    await lost();
    await goTo('/');
    const finish = slowly();
    await say('明天开会');
    history = [...history, ...turn(1, Q, '62.4', '记好了')];
    await goTo('/settings');
    await goTo('/'); // 主页会取记录
    await finish({ type: 'error', message: '出错了' });
    history = history.slice(0, 1); // 返回提问页不再取：要在说完的那一刻就定下来
    for (let i = 0; i < 3; i++) await browserBack();
    expect([path(), ...asking()]).toEqual(['/ask/u-1', ...NO]);
  });
  it.each(['null', '{}', '"乱写的"', '{'])('标签页里存的是 %s：当没回过，页面照常', async (kept) => {
    sessionStorage.setItem('askAnswered', kept);
    await open('/', '/ask/u-1');
    expect(asking()).toEqual(YES);
  });
  it('刚回过一样的数，这次真的没发出去：照样再问', async () => {
    await open('/', '/ask/u-1');
    replies = [() => { history = [...history, ...turn(1, Q, '62.4', '记好了')]; return sse({ type: 'done' })(); }, offline as never];
    await say('62.4');
    await goTo('/ask/u-1');
    await say('62.4');
    await back();
    expect(asking()).toEqual(YES);
  });
  it('真的没发出去，这期间在手机上回了别的插件：照样再问', async () => {
    await lost();
    history = [...history, ...turn(1, '喝水了吗？', '喝了', '好的')];
    await back();
    expect(asking()).toEqual(YES);
  });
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
it('在测试账户里说了「清理数据」，插件跟着没了：马上说没找到', async () => {
  inTest();
  await open('/', '/ask/u-1');
  replies = [() => { [server.shelf, history] = [[], []]; return sse({ type: 'tool_result', tool: 'reset_test_account' }, { type: 'done' })(); }];
  await say('清理数据');
  expect([title(), text().includes(GONE)]).toEqual(['提醒', true]);
});
it('英文界面', async () => {
  setLang('en', true);
  await open('/', '/ask/u-1');
  expect(input().placeholder).toBe('Just reply here');
  server.shelf = [];
  await back();
  expect(text()).toContain('This reminder is gone. The plugin may have been removed or changed.');
});
