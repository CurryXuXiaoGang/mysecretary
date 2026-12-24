import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { setLang, t } from '../i18n';
import { Message, User } from '../types';
import { Chat, MessageText, shouldSend } from './Chat';
import { ChatProvider, useChat } from './store';

describe('聊天呈现', () => {
  afterEach(cleanup);
  it('· 开头的行是任务卡片，HTML 按文字显示', () => {
    const { container } = render(<MessageText text={'安排：\n· 部门周会 · 10:00\n<img src=x>'} />);
    expect(container.querySelector('.taskline')?.textContent).toBe('部门周会10:00');
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain('<img src=x>');
  });
  it('组字中和 Shift+Enter 不发送', () => {
    expect(shouldSend({ key: 'Enter', shiftKey: false, isComposing: false, keyCode: 13 })).toBe(true);
    expect(shouldSend({ key: 'Enter', shiftKey: true, isComposing: false, keyCode: 13 })).toBe(false);
    expect(shouldSend({ key: 'Enter', shiftKey: false, isComposing: true, keyCode: 13 })).toBe(false);
    expect(shouldSend({ key: 'Enter', shiftKey: false, isComposing: false, keyCode: 229 })).toBe(false); // Safari
  });
});

describe('聊天界面', () => {
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
  const msg = (n: number, extra: Partial<Message> = {}): Message =>
    ({ id: `s${n}`, role: 2, content: `m${n}`, createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString(), ...extra });
  const user = { morningGreetingTime: '23:59:00', nightSummaryTime: '23:59:00' } as User;
  let history: Message[];
  let balance: number;
  let push: (event: object) => void;
  let end: () => void;
  const fetchMock = vi.fn();
  const sends = () => fetchMock.mock.calls.filter((c) => c[1].method === 'POST');

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 24, 8));
    localStorage.clear();
    setLang('zh', false);
    history = [msg(1)];
    balance = 10;
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
      if (url === '/api/billing/quota') return json({ balance });
      if (init.method === 'POST') {
        return new Response(new ReadableStream({
          start(c) {
            push = (e) => c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(e)}\n\n`));
            end = () => c.close();
          },
        }));
      }
      const before = new URL(url, 'http://x').searchParams.get('before_id');
      const stop = before ? history.findIndex((m) => m.id === before) : history.length;
      return json(history.slice(Math.max(0, stop - 20), stop));
    });
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

  function Page() {
    const { open } = useChat();
    useEffect(() => { void open(user); }, [open]);
    return <Chat hint="说点什么" />;
  }
  const show = async () => {
    const view = render(<ChatProvider><Page /></ChatProvider>);
    await screen.findByText(history[history.length - 1].content);
    return view;
  };
  const input = () => screen.getByRole('textbox') as HTMLTextAreaElement;
  const type = (value: string) => fireEvent.change(input(), { target: { value } });
  const button = () => screen.getByRole('button', { name: '发送' }) as HTMLButtonElement;

  it('Enter 发送，回复逐段出现并带光标，期间不能再发', async () => {
    const { container } = await show();
    type('你好');
    await act(async () => { fireEvent.keyDown(input(), { key: 'Enter', keyCode: 13 }); });
    expect(input().value).toBe('');
    expect(screen.getByText(t('thinking'))).toBeTruthy();
    expect(button().disabled).toBe(true);
    await act(async () => push({ type: 'status', message: '正在联网搜索' }));
    expect(screen.getByText('正在联网搜索')).toBeTruthy();
    await act(async () => push({ type: 'text', content: '好' }));
    expect(container.textContent).toContain('好▌');
    type('再来');
    await act(async () => { fireEvent.keyDown(input(), { key: 'Enter', keyCode: 13 }); });
    expect(sends()).toHaveLength(1);
    expect(input().value).toBe('再来');
    await act(async () => { push({ type: 'error', message: '回复失败了' }); end(); });
    expect(screen.getByText('回复失败了')).toBeTruthy();
    expect(screen.getByText('你好')).toBeTruthy();
    expect(button().disabled).toBe(false);
  });

  it('超过 500 字：提示、不发请求、保留草稿', async () => {
    await show();
    const long = '字'.repeat(501);
    type(long);
    fireEvent.click(button());
    expect(screen.getByText(t('tooLong'))).toBeTruthy();
    expect(input().value).toBe(long);
    expect(sends()).toHaveLength(0);
  });

  it('点数为零：输入框和按钮禁用，有横幅', async () => {
    balance = 0;
    await show();
    await waitFor(() => expect(input().disabled).toBe(true));
    expect(button().disabled).toBe(true);
    expect(screen.getByText(t('noCreditsBanner'))).toBeTruthy();
  });

  it('插件卡片只读显示', async () => {
    history = [msg(1, { pluginCards: [{ pluginId: 'p', pluginName: '插件', card: { blocks: [{ type: 'text', text: '卡片内容' }] } }] })];
    await show();
    expect(screen.getByText('插件')).toBeTruthy();
    expect(screen.getByText('卡片内容')).toBeTruthy();
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  // jsdom 不排版：用消息条数当高度，每条 100
  const measure = (box: HTMLElement) =>
    Object.defineProperty(box, 'scrollHeight', { get: () => box.querySelectorAll('.msg').length * 100 });

  it('打开停在最新处；滚到顶加载更早，阅读位置不动', async () => {
    history = Array.from({ length: 30 }, (_, i) => msg(i + 1));
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.querySelectorAll('.msg').length * 100;
    });
    const { container } = await show();
    const box = container.querySelector('.msgs') as HTMLElement;
    expect(box.scrollTop).toBe(2000);
    box.scrollTop = 30;
    await act(async () => { fireEvent.scroll(box); });
    expect(screen.getByText('m1')).toBeTruthy();
    expect(box.scrollTop).toBe(1030);
    vi.restoreAllMocks();
  });

  it('加载更早失败后，再滚到顶还能重试', async () => {
    history = Array.from({ length: 30 }, (_, i) => msg(i + 1));
    const { container } = await show();
    const box = container.querySelector('.msgs') as HTMLElement;
    measure(box);
    fetchMock.mockImplementationOnce(async () => new Response('{}', { status: 500 }));
    box.scrollTop = 0;
    await act(async () => { fireEvent.scroll(box); });
    expect(screen.getByText(t('errorGeneric'))).toBeTruthy();
    box.scrollTop = 0;
    await act(async () => { fireEvent.scroll(box); });
    expect(screen.getByText('m1')).toBeTruthy();
  });
});
