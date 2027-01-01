import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { createElement } from 'react';
import { testMode } from '../api';
import { setLang, t } from '../i18n';
import { Message, User } from '../types';
import { Chat } from './Chat';
import { readSse } from './sse';
import { dueGreeting } from './greeting';
import { ChatProvider, useChat } from './store';
import { mergeLatest } from './merge';
import { MemoryRouter } from '../testRouter';

const streamOf = (...parts: Uint8Array[]) =>
  new ReadableStream<Uint8Array>({ start(c) { parts.forEach((p) => c.enqueue(p)); c.close(); } });

describe('readSse', () => {
  it('跨包切分（含半个汉字），忽略心跳', async () => {
    const bytes = new TextEncoder().encode(': \n\ndata: {"type":"text","content":"好"}\n\ndata: {"type":"done"}\n\n');
    const events: unknown[] = [];
    await readSse(streamOf(bytes.slice(0, 37), bytes.slice(37)), (e) => events.push(e));
    expect(events).toEqual([{ type: 'text', content: '好' }, { type: 'done' }]);
  });
});

describe('pickGreeting', () => {
  const user = { morningGreetingTime: '07:00:00', nightSummaryTime: '21:00:00' };
  const at = (h: number, m = 0) => new Date(2026, 11, 24, h, m);
  const night = (nightSummaryTime: string) => ({ ...user, nightSummaryTime });
  // 该说的说了就记下
  const pickGreeting = (...args: Parameters<typeof dueGreeting>) => {
    const due = dueGreeting(...args);
    due?.keys.forEach((key) => localStorage.setItem(key, '1'));
    return due?.kind ?? null;
  };
  beforeEach(() => localStorage.clear());
  it('时间不到不问候', () => expect(pickGreeting(at(6), user, 'u1')).toBeNull());
  it('晨间一次，之后每两小时一次进展；刚说完早上好的这两小时不接着问，刷新网页也一样', () => {
    expect(pickGreeting(at(8), user, 'u1')).toBe('morning');
    expect(pickGreeting(at(8, 5), user, 'u1')).toBeNull();
    expect(pickGreeting(at(10), user, 'u1')).toBe('progress');
    expect(pickGreeting(at(11), user, 'u1')).toBeNull();
  });
  it('Scenario 晚上才第一次打开：只有晚间总结，再打开不补「早上好」', () => {
    expect(pickGreeting(at(21, 30), user, 'u1')).toBe('evening');
    expect(pickGreeting(at(21, 31), user, 'u1')).toBeNull();
    expect(pickGreeting(at(23, 59), user, 'u1')).toBeNull();
  });
  it('晚间总结按分钟算', () => {
    expect(pickGreeting(at(21), night('21:30:00'), 'u1')).toBe('morning');
    expect(pickGreeting(at(21, 30), night('21:30:00'), 'u1')).toBe('evening');
  });
  it('晚间总结说过以后又改晚了：不再问进展', () => {
    expect(pickGreeting(at(8), user, 'u1')).toBe('morning');
    expect(pickGreeting(at(21), user, 'u1')).toBe('evening');
    expect(pickGreeting(at(21, 5), night('23:00:00'), 'u1')).toBeNull();
  });
  it('没说过早上好、先看了晚间总结，又把它改晚：不倒回去说早上好', () => {
    expect(pickGreeting(at(21), user, 'u1')).toBe('evening');
    expect(pickGreeting(at(21, 5), night('23:00:00'), 'u1')).toBeNull();
    expect(pickGreeting(at(23), night('23:00:00'), 'u1')).toBeNull();
  });
  it('晚间总结设在零点以后：当天到不了，早上照常说早上好', () => {
    expect(pickGreeting(at(8), night('00:30:00'), 'u1')).toBe('morning');
    expect(pickGreeting(at(23), night('00:30:00'), 'u1')).toBe('progress');
  });
  it('当天记录按账户分开', () => {
    expect(pickGreeting(at(8), user, 'u1')).toBe('morning');
    expect(pickGreeting(at(8), user, 't1')).toBe('morning');
  });
});

describe('mergeLatest', () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 24, 0, minute)).toISOString();
  const rec = (id: string, content: string, minute: number, role: 1 | 2 = 1): Message =>
    ({ id, role, content, createdAt: at(minute) });
  const order = (prev: Message[], page: Message[], initial = false) =>
    mergeLatest(prev, page, initial).messages.map((m) => m.id);
  const s1 = rec('s1', '旧', 0, 2);

  it('发送失败后同样的话重发：成功的那条认领服务端记录', () => {
    const prev = [s1, rec('local_1', 'q', 1), rec('local_2', 'q', 2), rec('local_3', 'r', 2, 2)];
    expect(order(prev, [s1, rec('s2', 'q', 2), rec('s3', 'r', 2, 2)])).toEqual(['s1', 'local_1', 's2', 's3']);
  });
  it('前一条已存库、后一条没发出去：后一条排在后面', () => {
    const prev = [s1, rec('local_1', 'q1', 1), rec('local_2', 'q2', 2)];
    expect(order(prev, [s1, rec('s2', 'q1', 1)])).toEqual(['s1', 's2', 'local_2']);
  });
  it('这一页不满 20 条就是全部：现在没有的是在别处清掉的（测试账户每天清空），跟着去掉；还没存进服务端的留着', () => {
    const prev = [s1, rec('s2', '早就说过', 1), rec('local_1', '没发出去', 2)];
    expect(order(prev, [])).toEqual(['local_1']);
    expect(order(prev, [rec('s9', '清空以后说的', 5)])).toEqual(['local_1', 's9']);
    expect(mergeLatest(prev, [], false).reset).toBe(true);
    // 满一页的，更早的可能只是没在这一页里
    const page = Array.from({ length: 20 }, (_, i) => rec(`p${i}`, `p${i}`, 10 + i));
    expect(order([s1, page[0]], page)[0]).toBe('s1');
  });
  it('中间的几条在别处清掉了：本机的还是原来的先后，跟着前面还在的那条', () => {
    const hi: Message = { ...rec('local_hi', '早上好', 0, 2), isProactiveGreeting: true };
    const s2 = rec('s2', 'q', 1), s3 = rec('s3', 'q3', 3);
    expect(order([hi, s1, rec('local_1', '没发出去', 1)], [])).toEqual(['local_hi', 'local_1']);
    expect(order([hi, s1, s2, rec('local_1', '没发出去', 2), s3, rec('local_2', '也没发出去', 4)], [s1, s3]))
      .toEqual(['local_hi', 's1', 'local_1', 's3', 'local_2']);
  });
  it('早于本地消息的同内容记录不能认领它（容许几分钟时钟偏差）', () => {
    const old = rec('s0', 'q', 0);
    expect(order([rec('local_1', 'q', 60)], [old], true)).toEqual(['s0', 'local_1']);
    expect(order([rec('local_1', 'q', 62)], [rec('s2', 'q', 60)], true)).toEqual(['s2']);
  });

  describe('插件问的那句，跟着它下面的回答走', () => {
    const asked = (id: string, content: string, minute: number): Message => ({ ...rec(id, content, minute, 2), isAsked: true });
    const prev = [s1, asked('local_1', '体重多少？', 1), rec('local_2', '62.4', 1)];
    it('回答存好了：换成服务端存的那句。插件刚在手机上改了话、刚卸载的，按服务端的来', () => {
      const saved = rec('s3', '62.4', 1), reply = rec('s4', '记好了', 2, 2);
      expect(order(prev, [s1, rec('s2', '体重多少？', 1, 2), saved, reply])).toEqual(['s1', 's2', 's3', 's4']);
      expect(order(prev, [s1, rec('s2', '今天称了吗？', 1, 2), saved, reply])).toEqual(['s1', 's2', 's3', 's4']);
      expect(order(prev, [s1, saved, reply])).toEqual(['s1', 's3', 's4']);
    });
    it('昨天的回答没发出去，今天在手机上回了：昨天的两句还在原处，不插到今天的中间', () => {
      const page = [s1, rec('s2', '体重多少？', 60, 2), rec('s3', '63', 60), rec('s4', '记好了', 61, 2)];
      expect(order(prev, page)).toEqual(['s1', 'local_1', 'local_2', 's2', 's3', 's4']);
    });
  });

  describe('每日卡片上面的问题，回答晚到', () => {
    const q = rec('s2', 'q', 1);
    const a = rec('s3', 'a', 3, 2);
    const card: Message = { ...rec('local_card', '', 2, 2), isDailyCard: true };
    it('卡片让到回答后面，问题是刚存进去的也一样', () => {
      expect(order([s1, q, card], [s1, q, a])).toEqual(['s1', 's2', 's3', 'local_card']);
      expect(order([s1, rec('local_1', 'q', 1), card], [s1, q, a])).toEqual(['s1', 's2', 's3', 'local_card']);
    });
    it('还是没有回答，或者后面又是一个问题：不动', () => {
      expect(order([s1, q, card], [s1, q])).toEqual(['s1', 's2', 'local_card']);
      expect(order([s1, q, card], [s1, q, rec('s4', 'q2', 4)])).toEqual(['s1', 's2', 'local_card', 's4']);
    });
    it('后面那句是插件又在问（在提问页回的），不是它的回答：卡片不动，不插到问和答的中间', () => {
      const later = [rec('s4', '体重多少？', 5, 2), rec('s5', '62.4', 5), rec('s6', '记好了', 6, 2)];
      expect(order([s1, q, card], [s1, q, ...later])).toEqual(['s1', 's2', 'local_card', 's4', 's5', 's6']);
    });
    it('问候还在原来的位置；卡片之后没发出去的问题，还在卡片之后', () => {
      const greeting: Message = { ...rec('local_hi', '早上好', 2, 2), isProactiveGreeting: true };
      expect(order([s1, q, greeting, card, rec('local_2', '没发出去', 4)], [s1, q, a]))
        .toEqual(['s1', 's2', 'local_hi', 's3', 'local_card', 'local_2']);
      expect(order([s1, q, greeting, rec('local_2', '没发出去', 4)], [s1, q, a])).toEqual(['s1', 's2', 'local_hi', 'local_2', 's3']);
    });
  });
});

describe('聊天状态', () => {
  const user = { id: 'u1', morningGreetingTime: '07:00:00', nightSummaryTime: '21:00:00' } as User;
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const msg = (n: number, role: 1 | 2 = 2, content = `m${n}`): Message =>
    ({ id: `s${n}`, role, content, createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString() });
  const sse = (...events: object[]) =>
    new Response(streamOf(new TextEncoder().encode(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''))));

  let history: Message[];
  let balance: number;
  let reply: () => Response | Promise<Response>;
  let daily: () => Response | Promise<Response>; // 取每日卡片的结果
  const fetchMock = vi.fn();
  const sends = () => fetchMock.mock.calls.filter((c) => c[0] === '/api/chat/messages' && c[1].method === 'POST');
  // 服务端：保存问题和回复后返回 done
  const answer = (content: string, text: string) => () => {
    const n = history.length + 1;
    const createdAt = new Date().toISOString();
    history.push({ ...msg(n, 1, content), createdAt }, { ...msg(n + 1, 2, text), createdAt });
    return sse({ type: 'text', content: text }, { type: 'done' });
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 24, 8));
    localStorage.clear();
    setLang('zh', false);
    history = [];
    balance = 10;
    reply = () => sse({ type: 'done' });
    daily = () => json([]);
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
      if (url === '/api/billing/quota') return json({ balance });
      if (url === '/api/tasks/today') return json({ tasks: [{ title: '周会', startTime: '10:00:00' }] });
      if (url === 'https://curryxu.com/api/auth/refresh') return json({ success: true });
      if (url === '/api/plugins/daily-cards') return daily();
      if (init.method === 'POST') return reply();
      const before = new URL(url, 'http://x').searchParams.get('before_id');
      const end = before ? history.findIndex((m) => m.id === before) : history.length;
      return json(history.slice(Math.max(0, end - 20), end));
    });
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  const setup = () => renderHook(useChat, { wrapper: ChatProvider }).result;
  const contents = (chat: ReturnType<typeof setup>) => chat.current.messages.map((m) => m.content);
  const count = (chat: ReturnType<typeof setup>) => chat.current.messages.filter((m) => m.isProactiveGreeting).length;
  const seed = (n: number) => { history = Array.from({ length: n }, (_, i) => msg(i + 1)); };

  it('发送成功后用服务端记录替换本地消息，回复数加一', async () => {
    const chat = setup();
    reply = answer('你好', '在');
    await act(() => chat.current.send('你好'));
    expect(chat.current.messages.map((m) => m.id)).toEqual(['s1', 's2']);
    expect(chat.current).toMatchObject({ streaming: false, partial: '', error: '', replies: 1 });
  });

  it.each([
    [undefined, 'chat'], [{ type: 'calendar', date: '2026-12-24' }, 'calendar_inline'], [{ type: 'task', taskId: '1' }, 'task_inline'], [{ type: 'review', period: '2026-12' }, 'review_inline'],
  ] as const)('没说是哪个输入框的，使用统计按带的上下文记：%j 是 %s', async (context, entry) => {
    const chat = setup();
    await act(() => chat.current.send('你好', context));
    expect(JSON.parse(sends()[0][1].body)).toMatchObject({ entry });
  });

  it('隔了很久才读到「回完了」（电脑睡过去了）：同一条回复只有一份', async () => {
    const chat = setup();
    reply = () => {
      const res = answer('你好', '在')();
      vi.setSystemTime(new Date(2026, 11, 24, 8, 10));
      return res;
    };
    await act(() => chat.current.send('你好'));
    expect(chat.current.messages.map((m) => m.id)).toEqual(['s1', 's2']);
  });

  describe('有没有得到回答，看的是说的那一句', () => {
    const now = () => new Date().toISOString();
    const elsewhere = () => { const n = history.length + 1; history.push({ ...msg(n, 1, '手机上说的'), createdAt: now() }, { ...msg(n + 1, 2, '手机上回的'), createdAt: now() }); };
    const offline = () => Promise.reject(new TypeError('Failed to fetch'));

    it('没网没发出去，人到手机上说了别的、也有回答，再回来：这句的原因还在，写在这一句下面', async () => {
      const chat = setup();
      seed(1);
      await act(() => chat.current.loadHistory());
      reply = offline;
      await act(() => chat.current.send('明天三点开会'));
      elsewhere();
      await act(async () => { chat.current.refresh(); });
      expect(contents(chat)).toEqual(['m1', '明天三点开会', '手机上说的', '手机上回的']);
      expect(chat.current.failure).toEqual({ id: chat.current.messages[1].id, text: '网络连接失败，请检查网络后重试' });
    });

    it('这一句其实存进去了、还没有回答：原因跟着换到服务端存的那条下面', async () => {
      const chat = setup();
      reply = offline;
      await act(() => chat.current.send('明天三点开会'));
      history.push({ ...msg(1, 1, '明天三点开会'), createdAt: now() });
      await act(async () => { chat.current.refresh(); });
      expect(chat.current.messages.map((m) => m.id)).toEqual(['s1']);
      expect(chat.current.failure).toEqual({ id: 's1', text: '网络连接失败，请检查网络后重试' });
    });

    it('这一句后来存进去、有了回答：原因收起来', async () => {
      const chat = setup();
      reply = offline;
      await act(() => chat.current.send('明天三点开会'));
      answer('明天三点开会', '加好了')();
      vi.setSystemTime(new Date(2026, 11, 24, 8, 1));
      elsewhere();
      await act(async () => { chat.current.refresh(); });
      expect(chat.current.failure).toBeNull();
    });

    it('正在回复时取到过已经存好的回复，之后才读到「回完了」：只有一份，再取也是', async () => {
      const chat = setup();
      let finish = () => {};
      reply = () => new Response(new ReadableStream<Uint8Array>({ start(c) {
        const say = (e: object) => c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(e)}\n\n`));
        say({ type: 'text', content: '在' });
        finish = () => { say({ type: 'done' }); c.close(); };
      } }));
      let sending = Promise.resolve();
      await act(async () => { sending = chat.current.send('你好'); });
      answer('你好', '在')();
      await act(() => chat.current.loadHistory());
      await act(async () => { finish(); await sending; });
      expect(contents(chat)).toEqual(['你好', '在']);
      await act(() => chat.current.loadHistory());
      expect(contents(chat)).toEqual(['你好', '在']);
    });

    it.each([
      ['读流报错', (c: ReadableStreamDefaultController<Uint8Array>) => c.error(new Error('断了'))],
      ['没说回完就结束了', (c: ReadableStreamDefaultController<Uint8Array>) => c.close()],
    ])('连接悄悄断了（%s），回答已经看得见：不写没网', async (_, end) => {
      const chat = setup();
      let drop = () => {};
      reply = () => new Response(new ReadableStream<Uint8Array>({ start(c) { drop = () => end(c); } }));
      let sending = Promise.resolve();
      await act(async () => { sending = chat.current.send('你好'); });
      answer('你好', '在')();
      await act(() => chat.current.loadHistory());
      await act(async () => { drop(); await sending; });
      expect([contents(chat), chat.current.failure]).toEqual([['你好', '在'], null]);
    });

    it('同样的话说第二遍没发出去：不把上一遍的回答当成它的', async () => {
      const chat = setup();
      reply = answer('你好', '在');
      await act(() => chat.current.send('你好'));
      reply = offline;
      await act(() => chat.current.send('你好'));
      await act(async () => { chat.current.refresh(); });
      expect(contents(chat)).toEqual(['你好', '在', '你好']);
      expect(chat.current.failure?.id).toBe(chat.current.messages[2].id);
    });
  });

  it('清空测试数据以前就去取的记录，清空以后才到：不用', async () => {
    seed(3);
    const chat = setup();
    await act(() => chat.current.loadHistory());
    let arrive = () => {};
    const slow = new Promise<void>((r) => { arrive = r; });
    const real = fetchMock.getMockImplementation()!;
    let reads = 0;
    fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
      if (!url.startsWith('/api/chat/messages?') || init.method === 'POST') return real(url, init);
      if (++reads > 1) return json({ message: '断网了' }, 503); // 清空以后那次没取到
      const res = await real(url, init);
      await slow;
      return res;
    });
    reply = () => sse({ type: 'tool_result', tool: 'reset_test_account' }, { type: 'done' });
    await act(async () => {
      const early = chat.current.loadHistory();
      await chat.current.send('清理数据');
      arrive();
      await early;
    });
    expect(contents(chat)).toEqual([]);
  });

  it('错误帧：显示原因，问题留在对话里，可以接着发', async () => {
    const chat = setup();
    reply = () => sse({ type: 'text', content: '半' }, { type: 'error', message: '回复失败了' });
    await act(() => chat.current.send('问题一'));
    expect(chat.current).toMatchObject({ streaming: false, partial: '', error: '回复失败了', noCredits: false, replies: 1 });
    expect(contents(chat)).toEqual(['问题一']);
    reply = answer('问题二', '好');
    await act(() => chat.current.send('问题二'));
    expect(chat.current.error).toBe('');
    // 没存进服务端的问题一仍在
    expect(contents(chat)).toEqual(['问题一', '问题二', '好']);
  });

  it('错误帧 insufficient_credits：置为点数不足', async () => {
    const chat = setup();
    reply = () => { balance = 0; return sse({ type: 'error', code: 'insufficient_credits' }); };
    await act(() => chat.current.send('你好'));
    expect(chat.current).toMatchObject({ noCredits: true, error: '', streaming: false });
    expect(contents(chat)).toEqual(['你好']);
  });

  it('发送遇到 401：续期后重发一次', async () => {
    const chat = setup();
    const ok = answer('你好', '在');
    reply = () => (sends().length === 1 ? json({}, 401) : ok());
    await act(() => chat.current.send('你好'));
    expect(sends()).toHaveLength(2);
    expect(contents(chat)).toEqual(['你好', '在']);
    expect(chat.current.error).toBe('');
  });

  it('流中途结束没有 done/error：报网络错误，问题留着', async () => {
    const chat = setup();
    reply = () => sse({ type: 'text', content: '半' });
    await act(() => chat.current.send('你好'));
    expect(chat.current).toMatchObject({ streaming: false, partial: '', error: t('errorNetwork') });
    expect(contents(chat)).toEqual(['你好']);
  });

  it('读流抛错：不卡住，显示本地化的网络错误', async () => {
    const chat = setup();
    reply = () => new Response(new ReadableStream({ pull(c) { c.error(new TypeError('network error')); } }));
    await act(() => chat.current.send('你好'));
    expect(chat.current).toMatchObject({ streaming: false, error: t('errorNetwork') });
  });

  it('done 之后刷新历史失败：回复仍然可见', async () => {
    const chat = setup();
    reply = () => sse({ type: 'text', content: '在' }, { type: 'done' });
    fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
      if (init.method === 'POST') return reply();
      if (url === '/api/billing/quota') return json({ balance: 1 });
      return json({}, 500);
    });
    await act(() => chat.current.send('你好'));
    expect(contents(chat)).toEqual(['你好', '在']);
    expect(chat.current.streaming).toBe(false);
  });

  it('发送后刷新不丢已加载的更早消息和本地问候', async () => {
    seed(30);
    const chat = setup();
    await act(() => chat.current.open(user));
    await act(async () => { await chat.current.loadOlder(); });
    expect(chat.current.messages).toHaveLength(31);
    expect(chat.current.hasMore).toBe(false);
    reply = answer('你好', '在');
    await act(() => chat.current.send('你好'));
    expect(chat.current.messages).toHaveLength(33);
    expect(chat.current.hasMore).toBe(false);
    expect(contents(chat).slice(28, 30)).toEqual(['m29', 'm30']);
    expect(chat.current.messages[30].isProactiveGreeting).toBe(true);
    expect(contents(chat).slice(31)).toEqual(['你好', '在']);
  });

  it('离开太久、新消息超过一页时不留缺口', async () => {
    seed(20);
    const chat = setup();
    await act(() => chat.current.open(user));
    seed(60);
    await act(() => chat.current.open(user));
    expect(chat.current.messages.filter((m) => !m.isProactiveGreeting).map((m) => m.id))
      .toEqual(history.slice(40).map((m) => m.id));
    expect(chat.current.hasMore).toBe(true);
  });

  it('open 并发或马上再调一次，只问候一次', async () => {
    seed(2);
    const chat = setup();
    await act(async () => { await Promise.all([chat.current.open(user), chat.current.open(user)]); });
    await act(() => chat.current.open(user));
    expect(count(chat)).toBe(1);
    expect(chat.current.messages).toHaveLength(3);
    expect(contents(chat)[2]).toContain('• 周会（10:00）');
    vi.setSystemTime(new Date(2026, 11, 24, 10));
    await act(() => chat.current.open(user));
    expect(count(chat)).toBe(2);
  });

  it('打开途中就发了消息：消息不丢，顺序不乱，也不插问候', async () => {
    seed(2);
    const chat = setup();
    let release!: () => void;
    reply = () => new Promise<Response>((r) => { release = () => r(answer('抢先', '好')()); });
    await act(async () => {
      const opened = chat.current.open(user);
      void chat.current.send('抢先');
      await opened;
    });
    expect(contents(chat)).toEqual(['m1', 'm2', '抢先']);
    await act(async () => release());
    await vi.waitFor(() => expect(contents(chat)).toEqual(['m1', 'm2', '抢先', '好']));
    expect(chat.current.streaming).toBe(false);
  });

  it('历史读取失败后重新打开，错误消失', async () => {
    const chat = setup();
    fetchMock.mockImplementationOnce(async () => json({ balance: 1 })).mockImplementationOnce(async () => json({}, 500));
    await act(() => chat.current.open(user));
    expect(chat.current.error).not.toBe('');
    await act(() => chat.current.open(user));
    expect(chat.current.error).toBe('');
  });

  it('主页还没打开完人又回来了，这次没取到：打开照常完成，不报错', async () => {
    seed(1);
    const chat = setup();
    let release!: () => void;
    const slow = new Promise<void>((r) => { release = r; });
    const normal = fetchMock.getMockImplementation()!;
    let n = 0;
    fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
      if (!url.startsWith('/api/chat/messages')) return normal(url, init);
      if (++n > 1) return json({}, 500);
      await slow;
      return normal(url, init);
    });
    await act(async () => {
      const opened = chat.current.open(user);
      chat.current.refresh(user);
      await new Promise((r) => setTimeout(r));
      release();
      await opened;
    });
    expect(contents(chat)[0]).toBe('m1');
    expect(chat.current.error).toBe('');
  });

  it.each(['没取到', '取到的是旧的'])('主页第一次取得慢，人回来时后发的先取到了；先发的%s：不算数，照常问候', async (late) => {
    seed(1);
    const chat = setup();
    let release!: () => void;
    const slow = new Promise<void>((r) => { release = r; });
    const normal = fetchMock.getMockImplementation()!;
    let n = 0;
    fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
      if (!url.startsWith('/api/chat/messages') || ++n > 1) return normal(url, init);
      await slow;
      return late === '没取到' ? json({}, 500) : json([]);
    });
    await act(async () => {
      const opened = chat.current.open(user);
      chat.current.refresh(user);
      await new Promise((r) => setTimeout(r));
      release();
      await opened;
    });
    expect(contents(chat)[0]).toBe('m1');
    expect([chat.current.error, count(chat)]).toEqual(['', 1]);
  });
  it('主页的记录还没取回来就点进任务：不再多取一次', async () => {
    seed(1);
    const chat = setup();
    await act(async () => { await Promise.all([chat.current.open(user), chat.current.loadHistory()]); });
    expect(fetchMock.mock.calls.filter((c) => c[0].startsWith('/api/chat/messages'))).toHaveLength(1);
    expect(count(chat)).toBe(1);
  });

  it('原来没有任何服务端消息时，刷新后按这一页决定是否还有更早的', async () => {
    const chat = setup();
    await act(() => chat.current.open(user));
    expect(chat.current.hasMore).toBe(false);
    seed(30);
    await act(() => chat.current.open(user));
    expect(chat.current.hasMore).toBe(true);
  });

  it('晚上才第一次打开主页：只有晚间总结，再打开也不补早上的', async () => {
    vi.setSystemTime(new Date(2026, 11, 24, 22));
    const chat = setup();
    await act(() => chat.current.open(user));
    await act(() => chat.current.open(user));
    expect(count(chat)).toBe(1);
    expect(contents(chat)[0]).not.toContain('早上好');
  });

  it('Scenario 问候里的时间：写到分，不带秒', async () => {
    const chat = setup();
    await act(() => chat.current.open(user));
    expect(contents(chat)[0]).toContain('• 周会（10:00）');
  });

  it('刚说过早上好，刷新网页、另开一个标签页：这两小时都不接着问进展', async () => {
    const chat = setup();
    await act(() => chat.current.open(user));
    await act(() => chat.current.open(user));
    expect(count(chat)).toBe(1);
    cleanup();
    vi.setSystemTime(new Date(2026, 11, 24, 8, 5));
    const again = setup();
    await act(() => again.current.open(user));
    expect(count(again)).toBe(0);
    vi.setSystemTime(new Date(2026, 11, 24, 10));
    await act(() => again.current.open(user));
    expect(count(again)).toBe(1);
  });

  it('两个标签页同时打开：早上好只说一次', async () => {
    const tabs = [setup(), setup()];
    await act(async () => { await Promise.all(tabs.map((tab) => tab.current.open(user))); });
    expect(count(tabs[0]) + count(tabs[1])).toBe(1);
  });

  it('早上没取到今天的任务：先不说，也不算说过；下次打开照样说早上好', async () => {
    const real = fetchMock.getMockImplementation()!;
    let down = true;
    fetchMock.mockImplementation(async (url: string, init: RequestInit) => (url === '/api/tasks/today' && down ? json({}, 503) : real(url, init)));
    const chat = setup();
    await act(() => chat.current.open(user));
    expect(count(chat)).toBe(0);
    down = false;
    await act(() => chat.current.open(user));
    expect(contents(chat)).toEqual([expect.stringContaining('早上好')]);
  });

  describe('每日卡片', () => {
    // 聊天界面也画出来：用户看不到聊天时，卡片不会放进列表
    const setup = () => renderHook(useChat, {
      wrapper: ({ children }) => createElement(MemoryRouter, null, createElement(ChatProvider, null, createElement(Chat, { home: true, hint: '' }), children)),
    }).result;
    const card = (id: string) => ({ pluginId: id, pluginName: id, card: { blocks: [{ type: 'text', text: id }] } });
    const asked = () => fetchMock.mock.calls.filter((c) => c[0] === '/api/plugins/daily-cards').length;
    const list = (chat: ReturnType<typeof setup>) => chat.current.messages.map((m) =>
      m.isDailyCard ? `卡片 ${m.pluginCards!.map((c) => c.pluginId)}` : m.isProactiveGreeting ? '问候' : m.content);
    const flush = () => act(async () => { await new Promise((r) => setTimeout(r)); });
    const open = async (chat: ReturnType<typeof setup>) => { await act(() => chat.current.open(user)); await flush(); };
    const say = async (chat: ReturnType<typeof setup>, text: string) => { await act(async () => { void chat.current.send(text); }); await flush(); };
    const defer = () => { let resolve!: (r: Response) => void; const promise = new Promise<Response>((r) => { resolve = r; }); return { promise, resolve }; };
    const settle = async (slow: ReturnType<typeof defer>, res: Response) => { await act(async () => slow.resolve(res)); await flush(); };
    // 打开主页，卡片还没取到
    const waiting = async () => {
      seed(1);
      const slow = defer();
      daily = () => slow.promise;
      const chat = setup();
      await open(chat);
      expect(list(chat)).toEqual(['m1', '问候']);
      return { chat, arrive: () => settle(slow, json([card('ai-news')])) };
    };

    it('问候之后每张卡片各一条，按服务端给的顺序；当天再打开、刷新都不再取，第二天又有', async () => {
      seed(1);
      daily = () => json([card('ai-news'), card('u-7')]);
      const chat = setup();
      await open(chat);
      expect(list(chat)).toEqual(['m1', '问候', '卡片 ai-news', '卡片 u-7']);
      await open(chat);
      const reloaded = setup();
      await open(reloaded);
      expect(list(reloaded)).toEqual(['m1']);
      expect(asked()).toBe(1);
      vi.setSystemTime(new Date(2026, 11, 25, 8));
      await open(reloaded);
      expect(list(reloaded)).toEqual(['m1', '问候', '卡片 ai-news', '卡片 u-7']);
      // 只读取，不触发生成
      expect(fetchMock.mock.calls.every((c) => c[1].method === 'GET')).toBe(true);
    });
    it('不到问候的时间，也显示卡片', async () => {
      vi.setSystemTime(new Date(2026, 11, 24, 6));
      daily = () => json([card('ai-news')]);
      const chat = setup();
      await open(chat);
      expect(list(chat)).toEqual(['卡片 ai-news']);
    });
    it('取的时候照常聊天', async () => {
      const { chat, arrive } = await waiting();
      reply = answer('你好', '在');
      await say(chat, '你好');
      expect(list(chat)).toEqual(['m1', '问候', '你好', '在']);
      await arrive();
      expect(list(chat)).toEqual(['m1', '问候', '你好', '在', '卡片 ai-news']);
    });
    it.each([
      ['有文字', '在'],
      ['没有文字、只带卡片', ''],
    ])('正在回复时取到：等回复结束，排在回答后面（回答%s）', async (_, text) => {
      const { chat, arrive } = await waiting();
      const talk = defer();
      reply = () => talk.promise;
      await say(chat, '你好');
      await arrive();
      expect(list(chat)).toEqual(['m1', '问候', '你好']);
      await settle(talk, answer('你好', text)());
      expect(list(chat)).toEqual(['m1', '问候', '你好', text, '卡片 ai-news']);
    });
    it('回复还没结束，用户就切走了：回来时才显示，排在回答后面', async () => {
      const turnTo = (state: DocumentVisibilityState) => act(() => {
        vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
        document.dispatchEvent(new Event('visibilitychange'));
      });
      const { chat, arrive } = await waiting();
      const talk = defer();
      reply = () => talk.promise;
      await say(chat, '你好');
      await arrive();
      turnTo('hidden');
      await settle(talk, answer('你好', '在')());
      expect(list(chat)).toEqual(['m1', '问候', '你好', '在']);
      turnTo('visible');
      expect(list(chat)).toEqual(['m1', '问候', '你好', '在', '卡片 ai-news']);
    });
    it('回复失败也算结束', async () => {
      const { chat, arrive } = await waiting();
      const talk = defer();
      reply = () => talk.promise;
      await say(chat, '你好');
      await arrive();
      await settle(talk, sse({ type: 'error', message: '回复失败了' }));
      expect(list(chat)).toEqual(['m1', '问候', '你好', '卡片 ai-news']);
      expect(chat.current.error).toBe('回复失败了');
    });
    it('等的时候又问了一句：等第二句也答完', async () => {
      const { chat, arrive } = await waiting();
      const [first, reread, second] = [defer(), defer(), defer()];
      reply = () => (sends().length === 1 ? first.promise : second.promise);
      await say(chat, '一');
      await arrive();
      const server = fetchMock.getMockImplementation()!;
      fetchMock.mockImplementation((url: string, init: RequestInit) =>
        url.startsWith('/api/chat/messages?') ? reread.promise : server(url, init));
      await settle(first, answer('一', '一的回答')());
      await say(chat, '二'); // 第一句的记录还没重读完，已经能发下一句
      fetchMock.mockImplementation(server);
      await settle(reread, json(history));
      expect(list(chat)).toEqual(['m1', '问候', '一', '一的回答', '二']);
      await settle(second, answer('二', '二的回答')());
      expect(list(chat)).toEqual(['m1', '问候', '一', '一的回答', '二', '二的回答', '卡片 ai-news']);
    });
    it('发消息之后还在原来的位置，只有一张', async () => {
      seed(1);
      daily = () => json([card('ai-news')]);
      const chat = setup();
      await open(chat);
      for (const text of ['', '不客气']) { // 只带卡片的回答和每日卡片一样没有文字，不能顶替它
        reply = answer('谢谢', text);
        await say(chat, '谢谢');
      }
      expect(list(chat)).toEqual(['m1', '问候', '卡片 ai-news', '谢谢', '', '谢谢', '不客气']);
    });
    it('连着打开两次、离开又回来：只有一个请求，只显示一次', async () => {
      const slow = defer();
      daily = () => slow.promise;
      const chat = setup();
      await act(async () => { await Promise.all([chat.current.open(user), chat.current.open(user)]); });
      await open(chat);
      expect(asked()).toBe(1);
      await settle(slow, json([card('ai-news')]));
      expect(list(chat)).toEqual(['问候', '卡片 ai-news']);
    });
    it.each([
      ['断网', () => Promise.reject(new TypeError('offline'))],
      ['服务端出错', () => json({ message: '出错了' }, 500)],
      ['一张都没有', () => json([])],
    ])('%s：不提示，也不算显示过，下次打开再取', async (_, respond) => {
      daily = respond;
      const chat = setup();
      await open(chat);
      expect(list(chat)).toEqual(['问候']);
      expect(chat.current.error).toBe('');
      daily = () => json([card('ai-news')]);
      await open(chat);
      expect(list(chat)).toEqual(['问候', '卡片 ai-news']);
    });
    it('聊天记录没取到：不取卡片', async () => {
      const chat = setup();
      fetchMock.mockImplementationOnce(async () => json({ balance: 1 })).mockImplementationOnce(async () => json({}, 500));
      await open(chat);
      expect(asked()).toBe(0);
    });
    it('取的时候另一个标签页已经显示过：这边不再显示', async () => {
      const { chat, arrive } = await waiting();
      localStorage.setItem('dailyCards:u1', '2026-12-24');
      await arrive();
      expect(list(chat)).toEqual(['m1', '问候']);
    });
    it.each([
      ['页面已经换掉', cleanup],
      ['还没收到通知', () => testMode.enter()],
    ])('取的时候换了账户，%s：不显示；换回来再打开还能看到', async (_, leave) => {
      const { chat, arrive } = await waiting();
      act(leave);
      await arrive();
      expect(list(chat)).toEqual(['m1', '问候']);
      act(() => testMode.leave());
      daily = () => json([card('ai-news')]);
      const back = setup();
      await open(back);
      expect(list(back)).toEqual(['m1', '卡片 ai-news']);
    });
    it.each([
      ['已经取到、在等回复结束', true],
      ['还没取到', false],
    ])('聊天里清空了测试数据，卡片%s：不显示；重新装上插件再打开还能看到', async (_, arrived) => {
      const { chat, arrive } = await waiting();
      const talk = defer();
      reply = () => talk.promise;
      await say(chat, '清理数据');
      if (arrived) await arrive();
      history = [msg(2, 2, '清空了')];
      await settle(talk, sse({ type: 'tool_result', tool: 'reset_test_account' }, { type: 'done' }));
      if (!arrived) await arrive();
      expect(list(chat)).toEqual(['清空了']);
      daily = () => json([card('u-7')]);
      await open(chat);
      expect(list(chat)).toEqual(['清空了', '卡片 u-7']);
    });
    it('零点前打开、零点后才显示：算第二天的', async () => {
      vi.setSystemTime(new Date(2026, 11, 24, 23, 59));
      const { chat, arrive } = await waiting();
      vi.setSystemTime(new Date(2026, 11, 25, 0, 1));
      await arrive();
      expect(list(chat)).toEqual(['m1', '问候', '卡片 ai-news']);
      await open(chat);
      expect(asked()).toBe(1);
    });
  });
});
