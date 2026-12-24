import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { tokens } from '../api';
import { setLang, t } from '../i18n';
import { Message, User } from '../types';
import { readSse } from './sse';
import { pickGreeting } from './greeting';
import { ChatProvider, useChat } from './store';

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
  const at = (h: number) => new Date(2026, 11, 24, h);
  beforeEach(() => localStorage.clear());
  it('时间不到不问候', () => expect(pickGreeting(at(6), user)).toBeNull());
  it('晨间一次，之后每两小时一次进展', () => {
    expect(pickGreeting(at(8), user)).toBe('morning');
    expect(pickGreeting(at(10), user)).toBe('progress');
    expect(pickGreeting(at(11), user)).toBeNull();
  });
  it('晚间总结一次', () => {
    expect(pickGreeting(at(22), user)).toBe('evening');
    expect(pickGreeting(at(22), user)).toBe('morning');
  });
});

describe('聊天状态', () => {
  const user = { morningGreetingTime: '07:00:00', nightSummaryTime: '21:00:00' } as User;
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const msg = (n: number, role: 1 | 2 = 2, content = `m${n}`): Message =>
    ({ id: `s${n}`, role, content, createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString() });
  const sse = (...events: object[]) =>
    new Response(streamOf(new TextEncoder().encode(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''))));

  let history: Message[];
  let balance: number;
  let reply: () => Response | Promise<Response>;
  const fetchMock = vi.fn();
  const sends = () => fetchMock.mock.calls.filter((c) => c[0] === '/api/chat/messages' && c[1].method === 'POST');
  // 服务端：保存问题和回复后返回 done
  const answer = (content: string, text: string) => () => {
    const n = history.length + 1;
    history.push(msg(n, 1, content), msg(n + 1, 2, text));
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
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
      if (url === '/api/billing/quota') return json({ balance });
      if (url === '/api/tasks/today') return json({ tasks: [{ title: '周会', startTime: '10:00' }] });
      if (url === '/api/auth/refresh') return json({ accessToken: 'new', refreshToken: 'r2' });
      if (init.method === 'POST') return reply();
      const before = new URL(url, 'http://x').searchParams.get('before_id');
      const end = before ? history.findIndex((m) => m.id === before) : history.length;
      return json(history.slice(Math.max(0, end - 20), end));
    });
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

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

  it('发送遇到 401：刷新令牌后重发一次', async () => {
    tokens.save('old', 'r');
    const chat = setup();
    const ok = answer('你好', '在');
    reply = () => (sends().length === 1 ? json({}, 401) : ok());
    await act(() => chat.current.send('你好'));
    expect(sends()).toHaveLength(2);
    expect(sends()[1][1].headers.Authorization).toBe('Bearer new');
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
});
