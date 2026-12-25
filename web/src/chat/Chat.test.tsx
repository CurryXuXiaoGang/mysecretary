import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { setLang, t } from '../i18n';
import { PluginBlock, PluginCardRecord } from '../plugins/types';
import { shouldSend } from '../shouldSend';
import { Message, User } from '../types';
import { Chat, MessageText } from './Chat';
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
  const user = { id: 'u1', morningGreetingTime: '23:59:00', nightSummaryTime: '23:59:00' } as User;
  let history: Message[];
  let dailyCards: PluginCardRecord[];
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
    dailyCards = [];
    balance = 10;
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
      if (url === '/api/billing/quota') return json({ balance });
      if (url === '/api/plugins/daily-cards') return json(dailyCards);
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
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  function Page() {
    const { open } = useChat();
    useEffect(() => { void open(user); }, [open]);
    return <Chat hint="说点什么" />;
  }
  const show = async () => {
    const view = render(<MemoryRouter><ChatProvider><Page /></ChatProvider></MemoryRouter>);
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

  const link = (name: string) => screen.getByRole('link', { name });
  const card = (blocks: PluginBlock[], extra: Partial<PluginCardRecord> = {}): PluginCardRecord =>
    ({ pluginId: 'ai-news', pluginName: '每日AI新闻', card: { title: '今日 AI 新闻', blocks }, ...extra });
  const news = card([{ type: 'card_list', items: [
    { title: '新模型发布', body: '长任务更稳', meta: '官方博客', link: { url: 'https://example.com/a' } },
    { title: '怎么评估智能体', body: '有能照着做的清单', meta: '某技术周刊' },
  ] }]);

  it('插件卡片在文字下方：插件名、每条新闻的标题、理由和来源，最后是「打开插件」', async () => {
    history = [msg(1, { content: '今天有两条值得看', pluginCards: [news] })];
    await show();
    const order = ['今天有两条值得看', '每日AI新闻', '新模型发布', '长任务更稳', '官方博客', '查看原文', '怎么评估智能体', '有能照着做的清单', '某技术周刊', '打开插件']
      .map((x) => screen.getByText(x));
    order.slice(1).forEach((el, i) => expect(order[i].compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy());
    expect(link('查看原文').getAttribute('href')).toBe('https://example.com/a');
    expect(link('查看原文').getAttribute('target')).toBe('_blank');
    expect(link('查看原文').getAttribute('rel')).toBe('noopener noreferrer');
    expect(link('打开插件').getAttribute('href')).toBe('/plugin/ai-news');
    // 卡片自己的标题不显示，和手机一样；不是每日卡片就没有标签
    expect(screen.queryByText('今日 AI 新闻')).toBeNull();
    expect(screen.queryByText('每日卡片')).toBeNull();
  });

  it('插件卡片只能看：带动作的不是按钮，能点的只有「打开插件」', async () => {
    history = [msg(1, { pluginCards: [card([
      { type: 'text', text: '卡片内容' }, { type: 'card_list', items: [{ title: '一条记录', action: { id: 'pick_record' } }] }, { type: 'notice', tone: 'info', text: '提示' },
    ])] })];
    await show();
    for (const text of ['每日AI新闻', '卡片内容', '一条记录', '提示']) expect(screen.getByText(text)).toBeTruthy();
    // 除发送外只有复制
    expect(screen.getAllByRole('button').map((b) => b.textContent).filter((x) => x !== t('copy'))).toEqual([t('send')]);
    expect(screen.getAllByRole('link').map((a) => a.textContent)).toEqual(['打开插件']);
  });

  it('插件编号里的特殊字符不会打开别的地址', async () => {
    history = [msg(1, { pluginCards: [card([], { pluginId: '../a?b' })] })];
    await show();
    expect(link('打开插件').getAttribute('href')).toBe('/plugin/..%2Fa%3Fb');
  });

  it('只有卡片、没有文字的消息：气泡里不留空行', async () => {
    history = [msg(1, { content: '', pluginCards: [news] }), msg(2)];
    await show();
    expect(screen.getByText('每日AI新闻').closest('.bubble')!.textContent).toMatch(/^每日AI新闻/);
  });

  it('每日卡片：带标签和插件名，没有空行，也不能整条复制', async () => {
    dailyCards = [card([{ type: 'card_list', items: [{ meta: '没有可复制的内容' }] }])];
    await show();
    const bubble = (await screen.findByText('每日卡片')).closest('.bubble') as HTMLElement;
    expect(bubble.textContent).toMatch(/^每日AI新闻每日卡片没有可复制的内容打开插件/);
    expect(bubble.querySelector('button')).toBeNull();
  });

  // jsdom 不排版：每条消息高 100，流式气泡另按文字长度增高，可视区高 500
  beforeEach(() => {
    const rows = (box: Element) => [...box.querySelectorAll('.msg')];
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
      const tail = rows(this).find((m) => m.textContent?.includes('▌'));
      return rows(this).length * 100 + (tail?.textContent?.length ?? 0);
    });
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(500);
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
      return rows(this.parentElement!).indexOf(this) * 100;
    });
  });
  const scrollTo = async (box: HTMLElement, top: number) => {
    box.scrollTop = top;
    await act(async () => { fireEvent.scroll(box); });
  };

  it('打开停在最新处；滚到顶加载更早，阅读位置不动', async () => {
    history = Array.from({ length: 30 }, (_, i) => msg(i + 1));
    const { container } = await show();
    const box = container.querySelector('.msgs') as HTMLElement;
    expect(box.scrollTop).toBe(2000);
    await scrollTo(box, 30);
    expect(screen.getByText('m1')).toBeTruthy();
    expect(box.scrollTop).toBe(1030);
  });

  it('加载更早失败后，再滚到顶还能重试', async () => {
    history = Array.from({ length: 30 }, (_, i) => msg(i + 1));
    const { container } = await show();
    const box = container.querySelector('.msgs') as HTMLElement;
    fetchMock.mockImplementationOnce(async () => new Response('{}', { status: 500 }));
    await scrollTo(box, 0);
    expect(screen.getByText(t('errorGeneric'))).toBeTruthy();
    await scrollTo(box, 0);
    expect(screen.getByText('m1')).toBeTruthy();
  });

  it('回复进行中往上翻不被拉回底部；贴着底部时跟随；发送时回到底部', async () => {
    history = Array.from({ length: 10 }, (_, i) => msg(i + 1));
    const { container } = await show();
    const box = container.querySelector('.msgs') as HTMLElement;
    type('你好');
    await act(async () => { fireEvent.click(button()); });
    await act(async () => push({ type: 'text', content: '好' }));
    expect(box.scrollTop).toBe(box.scrollHeight);
    await scrollTo(box, 100);
    await act(async () => push({ type: 'text', content: '的，这就安排' }));
    expect(box.scrollTop).toBe(100);
    await scrollTo(box, box.scrollHeight - 500 - 20);
    await act(async () => push({ type: 'text', content: '。' }));
    expect(box.scrollTop).toBe(box.scrollHeight);
    await act(async () => { push({ type: 'error', message: '断了' }); end(); });
    await scrollTo(box, 100);
    type('再来');
    await act(async () => { fireEvent.click(button()); });
    expect(box.scrollTop).toBe(box.scrollHeight);
  });

  it('回复进行中加载更早：下面变长不影响阅读位置', async () => {
    history = Array.from({ length: 30 }, (_, i) => msg(i + 1));
    const { container } = await show();
    const box = container.querySelector('.msgs') as HTMLElement;
    type('你好');
    await act(async () => { fireEvent.click(button()); });
    let release!: () => void;
    fetchMock.mockImplementationOnce(() => new Promise<Response>((r) => { release = () => r(json(history.slice(0, 10))); }));
    await scrollTo(box, 0);
    await act(async () => push({ type: 'text', content: '很长的一段回复'.repeat(20) }));
    await act(async () => release());
    expect(screen.getByText('m1')).toBeTruthy();
    expect(box.scrollTop).toBe(1000);
  });

  it('同一插件两张卡片不报重复 key', async () => {
    history = [msg(1, { pluginCards: ['甲', '乙'].map((text) => card([{ type: 'text', text }])) })];
    const errors = vi.spyOn(console, 'error');
    await show();
    expect(screen.getByText('乙')).toBeTruthy();
    expect(errors).not.toHaveBeenCalled();
  });

  it('超长提示在修改内容后消失', async () => {
    await show();
    type('字'.repeat(501));
    fireEvent.click(button());
    type('字');
    expect(screen.queryByText(t('tooLong'))).toBeNull();
  });

  it('组字中按 Enter 不发送，草稿保留', async () => {
    await show();
    type('nihao');
    await act(async () => { fireEvent.keyDown(input(), { key: 'Enter', keyCode: 13, isComposing: true }); });
    expect(sends()).toHaveLength(0);
    expect(input().value).toBe('nihao');
  });
});
