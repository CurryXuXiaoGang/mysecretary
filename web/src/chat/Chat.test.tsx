import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ReactNode, useEffect, useState } from 'react';
import { setLang, t } from '../i18n';
import { weight } from '../plugins/chart.fixtures';
import { PluginBlock, PluginCardRecord } from '../plugins/types';
import { shouldSend } from '../shouldSend';
import { Message, User } from '../types';
import { Chat, MessageText } from './Chat';
import { messageTime } from './time';
import { ChatProvider, useChat } from './store';
import { MemoryRouter } from '../testRouter';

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

describe('消息时间，和手机一样写', () => {
  const now = new Date(2026, 11, 28, 9, 30);
  const at = (...x: [number, number, number, number, number]) => messageTime(new Date(x[0], x[1] - 1, x[2], x[3], x[4]).toISOString(), now);
  it.each([
    ['今天只写钟点', [2026, 12, 28, 0, 5], '00:05', '00:05'],
    ['Scenario 昨天的消息', [2026, 12, 27, 14, 5], '昨天 14:05', 'Yesterday 14:05'],
    ['前天起写月日', [2026, 12, 26, 23, 59], '12月26日 23:59', 'Dec 26 23:59'],
    ['不是今年的带年份', [2025, 12, 31, 8, 0], '2025年12月31日 08:00', 'Dec 31, 2025 08:00'],
  ] as const)('%s', (_, when, zh, en) => {
    setLang('zh', false);
    expect(at(...(when as unknown as [number, number, number, number, number]))).toBe(zh);
    setLang('en', false);
    expect(at(...(when as unknown as [number, number, number, number, number]))).toBe(en);
  });
  it('元旦那天看昨晚的消息：写昨天，不写年份', () => {
    setLang('zh', false);
    expect(messageTime(new Date(2026, 11, 31, 22, 0).toISOString(), new Date(2027, 0, 1, 9))).toBe('昨天 22:00');
  });
});

describe('聊天界面', () => {
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
  const msg = (n: number, extra: Partial<Message> = {}): Message =>
    ({ id: `s${n}`, role: 2, content: `m${n}`, createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString(), ...extra });
  const user = { id: 'u1', morningGreetingTime: '23:59:00', nightSummaryTime: '23:59:00' } as User;
  let history: Message[];
  let dailyCards: PluginCardRecord[] | Promise<PluginCardRecord[]>;
  let balance: number;
  let touchOnly: boolean;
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
    touchOnly = false;
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(hover: none) and (pointer: coarse)' && touchOnly }));
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
      if (url === '/api/billing/quota') return json({ balance });
      if (url === '/api/plugins/daily-cards') return json(await dailyCards);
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

  let comeBack: () => void; // 人离开一会儿又回来
  let again: () => void; // 又点了一次「聊天」标签
  function Page() {
    const [taps, setTaps] = useState(0);
    useEffect(() => { again = () => setTaps((n) => n + 1); }, []);
    const { open, refresh } = useChat();
    useEffect(() => { void open(user); }, [open]);
    useEffect(() => { comeBack = () => refresh(user); }, [refresh]);
    return <Chat home hint="说点什么" taps={taps} />;
  }
  const page = (here = true) => <MemoryRouter><ChatProvider>{here && <Page />}</ChatProvider></MemoryRouter>;
  const show = async () => {
    const view = render(page());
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

  it('Scenario 手机浏览器里分行写：只有触屏时回车换行，点「发送」才发出去', async () => {
    touchOnly = true;
    await show();
    type('第一行');
    expect(fireEvent.keyDown(input(), { key: 'Enter', keyCode: 13 })).toBe(true); // 没拦下来，浏览器会换行
    expect(sends()).toHaveLength(0);
    type('第一行\n第二行');
    await act(async () => { fireEvent.click(button()); });
    expect(JSON.parse(sends()[0][1].body).content).toBe('第一行\n第二行');
  });

  it('用键盘的：回车被拦下来，不会多出一个空行', async () => {
    await show();
    type('你好');
    let kept!: boolean;
    await act(async () => { kept = fireEvent.keyDown(input(), { key: 'Enter', keyCode: 13 }); });
    expect(kept).toBe(false);
    expect(sends()).toHaveLength(1);
  });

  it('输入框跟着内容长高：垫在下面撑高度的那一份和框里的字一样，发出去以后变回一行', async () => {
    await show();
    const sizer = () => input().parentElement!.dataset.text;
    type('一\n二\n三');
    expect(sizer()).toBe('一\n二\n三');
    await act(async () => { fireEvent.click(button()); });
    expect(sizer()).toBe('');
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
    expect(screen.getByText(t('chatNoCreditsBanner'))).toBeTruthy();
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

  it('Scenario 卡片里有图：画出来，图上面的文字能复制；不认识的积木跳过，不留空的复制按钮', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    const blocks = [weight, { type: 'text', text: '点"打开插件"看全部' }, { type: 'gauge', value: 3 }] as PluginBlock[];
    history = [msg(1, { content: '比上个月少了 1.6 公斤', pluginCards: [card(blocks, { pluginId: 'u-abcd1234', pluginName: '体重记录' })] })];
    const { container } = await show();
    const box = container.querySelector('.plugincard')!;
    expect(box.querySelectorAll('svg')).toHaveLength(1);
    expect(box.textContent).toContain('点"打开插件"看全部');
    const copies = [...box.querySelectorAll('button')];
    expect(copies).toHaveLength(2);
    fireEvent.click(copies[0]);
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('62.4 公斤\n12-24，比 11-26 少了 1.6 公斤'));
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

  // jsdom 不排版：每条消息高 100，每日卡片高 900，「很长的回答」高 700；流式气泡另按文字长度增高，可视区高 500。
  // wrap：转屏后文字重新折行，都变成几倍高
  let view = 500;
  let wrap = 1;
  const rows = (box: Element) => [...box.querySelectorAll('.msg')];
  const tall = (list: Element[]) => list.reduce((sum, m) =>
    sum + (m.querySelector('.tag.daily') ? 900 : m.textContent!.includes('很长的回答') ? 700 : 100) * wrap, 0);
  beforeEach(() => {
    view = 500;
    wrap = 1;
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
      const tail = rows(this).find((m) => m.textContent?.includes('▌'));
      return tall(rows(this)) + (tail?.textContent?.length ?? 0);
    });
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => view);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) { return tall([this]); });
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
      const all = rows(this.parentElement!);
      return tall(all.slice(0, all.indexOf(this)));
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

  it('Scenario 正在往上翻旧消息：离开再回来，多了新消息也停在原处；停在最新处的跟到最新', async () => {
    history = Array.from({ length: 10 }, (_, i) => msg(i + 1));
    const { container } = await show();
    const box = container.querySelector('.msgs') as HTMLElement;
    await scrollTo(box, 300);
    history = [...history, msg(11)];
    await act(async () => comeBack());
    expect(screen.getByText('m11')).toBeTruthy();
    expect(box.scrollTop).toBe(300);
    await scrollTo(box, 600);
    history = [...history, msg(12)];
    await act(async () => comeBack());
    expect(screen.getByText('m12')).toBeTruthy();
    expect(box.scrollTop).toBe(1200);
  });

  describe('翻看聊天记录', () => {
    const box = () => document.querySelector('.msgs') as HTMLElement; // 离开再回来就是新的一个
    const status = () => screen.queryByText(t('loading'));
    // 去插件页、任务详情，再返回主页
    const leave = async (rerender: (ui: ReactNode) => void) => { await act(async () => rerender(page(false))); };
    const back = async (rerender: (ui: ReactNode) => void) => { await act(async () => rerender(page())); };

    it('Scenario 从卡片点进插件再返回：停在原来那条，露出来多少也一样；这期间来了新消息也不动', async () => {
      history = Array.from({ length: 20 }, (_, i) => msg(i + 1, i === 7 ? { pluginCards: [news] } : {}));
      const { rerender } = await show();
      await scrollTo(box(), 730);
      expect(link('打开插件').closest('.msg')).toHaveProperty('offsetTop', 700); // 点的就是最上面露出来的这条
      await leave(rerender);
      history = [...history, msg(21)];
      await back(rerender);
      expect(screen.getByText('m21')).toBeTruthy();
      expect(box().scrollTop).toBe(730);
      // 再离开、再回来还是这里；翻回最新处以后就跟着最新
      await leave(rerender);
      await back(rerender);
      expect(box().scrollTop).toBe(730);
      await scrollTo(box(), 1600);
      await leave(rerender);
      history = [...history, msg(22)];
      await back(rerender);
      expect(box().scrollTop).toBe(2200);
    });

    it('回复途中翻着旧消息，去了别的页面再回来：还停在原来那条', async () => {
      history = Array.from({ length: 20 }, (_, i) => msg(i + 1));
      const { rerender } = await show();
      type('你好');
      await act(async () => { fireEvent.click(button()); });
      await act(async () => push({ type: 'text', content: '好' }));
      await scrollTo(box(), 330);
      await leave(rerender);
      await back(rerender);
      await act(async () => push({ type: 'text', content: '的，这就安排' }));
      expect(box().scrollTop).toBe(330);
    });

    it('翻回刚问的那句、从头读回答，等它回完没再滚动就离开：返回还在那句', async () => {
      history = Array.from({ length: 20 }, (_, i) => msg(i + 1));
      const { rerender } = await show();
      type('你好');
      await act(async () => { fireEvent.click(button()); });
      await act(async () => push({ type: 'text', content: '很长的回答' }));
      await scrollTo(box(), 2000);
      const createdAt = new Date().toISOString(); // 存进服务端以后，这句换了编号
      history = [...history, msg(21, { role: 1, content: '你好', createdAt }), msg(22, { content: '很长的回答', createdAt })];
      await act(async () => { push({ type: 'done' }); end(); });
      await leave(rerender);
      await back(rerender);
      expect(box().scrollTop).toBe(2000);
    });

    it('中间去任务详情，在那边的聊天里翻过：那边从最新处开始，主页还停在原来那条', async () => {
      history = Array.from({ length: 20 }, (_, i) => msg(i + 1));
      const { rerender } = await show();
      await scrollTo(box(), 730);
      await act(async () => rerender(<MemoryRouter><ChatProvider><Chat hint="说点什么" /></ChatProvider></MemoryRouter>));
      expect(box().scrollTop).toBe(2000);
      await scrollTo(box(), 130);
      await back(rerender);
      expect(box().scrollTop).toBe(730);
    });

    it('上面又加载过更早的，回来还是那条，不是那个高度', async () => {
      history = Array.from({ length: 30 }, (_, i) => msg(i + 1));
      const { rerender } = await show();
      await scrollTo(box(), 30); // 加载了更早的 10 条，那条往下挪了 1000
      expect(box().scrollTop).toBe(1030);
      await leave(rerender);
      await back(rerender);
      expect(box().scrollTop).toBe(1030);
    });

    it('滚到顶、更早的还没到就离开又返回：提示还在；那一页补进来时，停在原来那条不动', async () => {
      history = Array.from({ length: 30 }, (_, i) => msg(i + 1));
      const { rerender } = await show();
      let release!: () => void;
      fetchMock.mockImplementationOnce(() => new Promise<Response>((r) => { release = () => r(json(history.slice(0, 10))); }));
      await scrollTo(box(), 30);
      await leave(rerender);
      await back(rerender);
      expect(status()).toBeTruthy();
      await act(async () => { release(); await new Promise((r) => setTimeout(r)); });
      expect(screen.getByText('m1')).toBeTruthy();
      expect(box().scrollTop).toBe(1030);
      expect(status()).toBeNull();
    });

    it('翻着旧消息去了别处，在那边又说了一句：回主页到最新处，看得到刚说的', async () => {
      history = Array.from({ length: 20 }, (_, i) => msg(i + 1));
      const { rerender } = await show();
      await scrollTo(box(), 330);
      await act(async () => rerender(<MemoryRouter><ChatProvider><Chat hint="说点什么" /></ChatProvider></MemoryRouter>));
      type('加一个健身');
      await act(async () => { fireEvent.click(button()); });
      const createdAt = new Date().toISOString();
      history = [...history, msg(21, { role: 1, content: '加一个健身', createdAt }), msg(22, { content: '加好了', createdAt })];
      await act(async () => { push({ type: 'text', content: '加好了' }); push({ type: 'done' }); end(); });
      await back(rerender);
      expect(screen.getByText('加一个健身')).toBeTruthy();
      expect(box().scrollTop).toBe(box().scrollHeight);
    });

    it('离开太久，那条已经不在列表里：到最新处', async () => {
      history = Array.from({ length: 20 }, (_, i) => msg(i + 1));
      const { rerender } = await show();
      await scrollTo(box(), 300);
      await leave(rerender);
      await act(async () => comeBack()); // 在别的页面上回来过，记录已经整段换掉
      history = Array.from({ length: 60 }, (_, i) => msg(i + 1));
      await act(async () => comeBack());
      await back(rerender);
      expect(screen.queryByText('m4')).toBeNull();
      expect(box().scrollTop).toBe(2000);
    });

    it('再点一次「聊天」标签：回到最新处', async () => {
      history = Array.from({ length: 20 }, (_, i) => msg(i + 1));
      await show();
      await scrollTo(box(), 300);
      await act(async () => again());
      expect(box().scrollTop).toBe(2000);
    });

    it('第一次加载、加载更早的消息时有提示，好了就没有；换回来重取时不提示', async () => {
      history = Array.from({ length: 30 }, (_, i) => msg(i + 1));
      const normal = fetchMock.getMockImplementation()!;
      const waits: (() => void)[] = [];
      fetchMock.mockImplementation(async (...a: unknown[]) => { await new Promise<void>((r) => waits.push(r)); return normal(...a); });
      const go = () => act(async () => { waits.splice(0).forEach((f) => f()); await new Promise((r) => setTimeout(r)); });
      render(page());
      await act(async () => {});
      expect(status()).toBeTruthy();
      await go();
      await go();
      expect(screen.getByText('m30')).toBeTruthy();
      expect(status()).toBeNull();
      await scrollTo(box(), 0);
      expect(status()).toBeTruthy();
      await go();
      expect(screen.getByText('m1')).toBeTruthy();
      expect(status()).toBeNull();
      await act(async () => comeBack());
      expect(status()).toBeNull();
      await go();
    });

    it('消息撑不满窗口：接着取更早的，直到能滚动或者取完；一直停在最新处', async () => {
      view = 3500;
      history = Array.from({ length: 50 }, (_, i) => msg(i + 1));
      await show();
      await waitFor(() => expect(screen.getByText('m11')).toBeTruthy());
      expect(screen.queryByText('m10')).toBeNull();
      expect(box().scrollTop).toBe(4000);
      cleanup();
      view = 9000;
      await show();
      await waitFor(() => expect(screen.getByText('m1')).toBeTruthy());
    });

    it('窗口后来才变高的也一样', async () => {
      history = Array.from({ length: 50 }, (_, i) => msg(i + 1));
      const resized: (() => void)[] = [];
      vi.stubGlobal('ResizeObserver', class { constructor(run: () => void) { resized.push(run); } observe() {} disconnect() {} });
      await show();
      view = 3500;
      await act(async () => resized.forEach((run) => run()));
      await waitFor(() => expect(screen.getByText('m11')).toBeTruthy());
      expect(box().scrollTop).toBe(4000);
    });

    it('撑不满又取不到更早的：说明原因，不会不停地试', async () => {
      view = 3500;
      history = Array.from({ length: 50 }, (_, i) => msg(i + 1));
      const normal = fetchMock.getMockImplementation()!;
      let tries = 0;
      fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
        if (!url.includes('before_id')) return normal(url, init);
        tries++;
        return new Response('{}', { status: 500 });
      });
      await show();
      await screen.findByText(t('errorGeneric'));
      await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
      expect(tries).toBe(1);
    });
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

  describe('每日卡片比消息区还高', () => {
    let arrive: () => Promise<void>; // 让取卡片的请求返回
    const box = () => document.querySelector('.msgs') as HTMLElement; // 离开再回来就是新的一个
    let rerender: (ui: ReactNode) => void;
    // 打开主页，有十条记录，卡片还没取到
    const start = async (cards = [news]) => {
      history = Array.from({ length: 10 }, (_, i) => msg(i + 1));
      let release!: () => void;
      dailyCards = new Promise((r) => { release = () => r(cards); });
      arrive = () => act(async () => release());
      rerender = (await show()).rerender;
    };
    const say = async (text: string) => { type(text); await act(async () => { fireEvent.click(button()); }); };
    // 服务端存好问题和回答，再结束这次回复
    const finish = async (question: string, text: string) => {
      const now = new Date().toISOString();
      history = [...history, msg(11, { role: 1, content: question, createdAt: now }), msg(12, { content: text, createdAt: now })];
      await act(async () => { push({ type: 'text', content: text }); push({ type: 'done' }); end(); });
    };
    // 这条消息的顶边离消息区顶边多远：0 到 500 之间就看得到
    const at = (text: string | RegExp) => (screen.getByText(text).closest('.msg') as HTMLElement).offsetTop - box().scrollTop;

    it('放出来时，上面那条消息还在画面里，卡片露出开头', async () => {
      await start();
      await arrive();
      expect([at('m10'), at('每日卡片')]).toEqual([0, 100]);
    });
    it('回复结束时放出来：回答还在画面里', async () => {
      await start();
      await say('你好');
      await arrive();
      await finish('你好', '在的');
      expect([at('在的'), at('每日卡片')]).toEqual([0, 100]);
    });
    it('回复失败时放出来：问题和原因还在画面里，原因在卡片上面', async () => {
      await start();
      await say('你好');
      await arrive();
      await act(async () => { push({ type: 'error', message: '回复失败了' }); end(); });
      expect([at('你好'), at('每日卡片')]).toEqual([0, 100]);
      expect(screen.getByText('回复失败了').compareDocumentPosition(screen.getByText('每日卡片')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
    it('回答比消息区还高：停在它的结尾，再往下露出卡片的开头', async () => {
      await start();
      await say('你好');
      await arrive();
      await finish('你好', '很长的回答');
      const top = at('每日卡片');
      expect(top).toBeGreaterThan(300);
      expect(top).toBeLessThan(450);
    });
    it('回复中途断线、回答后来才存好：再回来时，问题、回答、卡片依次排，回答在画面里', async () => {
      await start();
      await say('你好');
      await arrive();
      await act(async () => end());
      expect(screen.getByText(t('errorNetwork'))).toBeTruthy();
      const now = new Date().toISOString();
      history = [...history, msg(11, { role: 1, content: '你好', createdAt: now }), msg(12, { content: '晚到的回答', createdAt: now })];
      rerender(page(false));
      rerender(page());
      await screen.findByText('晚到的回答');
      expect([at('你好'), at('晚到的回答'), at('每日卡片')]).toEqual([-100, 0, 100]);
    });
    it('翻到最后一张卡片底下点「打开插件」，再返回：还在最底下，不跳回第一张的开头', async () => {
      await start([news, news]);
      await arrive();
      await scrollTo(box(), box().scrollHeight - 500);
      const place = box().scrollTop;
      expect(at('m10')).toBeLessThan(-500); // 第一张的开头早就翻过去了
      await act(async () => rerender(page(false)));
      await act(async () => rerender(page()));
      expect(box().scrollTop).toBe(place);
    });
    it('滚到过顶上、又翻到卡片最底下，这时更早的一页才到：还在最底下，不拉回卡片的开头', async () => {
      history = Array.from({ length: 30 }, (_, i) => msg(i + 1));
      dailyCards = [news];
      await show();
      await screen.findByText('每日卡片');
      let release!: () => void;
      fetchMock.mockImplementationOnce(() => new Promise<Response>((r) => { release = () => r(json(history.slice(0, 10))); }));
      await scrollTo(box(), 0);
      await scrollTo(box(), box().scrollHeight - 500);
      const place = at('每日卡片');
      await act(async () => { release(); await new Promise((r) => setTimeout(r)); });
      expect(screen.getByText('m1')).toBeTruthy();
      expect(at('每日卡片')).toBe(place);
    });
    it('用户往上翻着看旧消息：不动', async () => {
      await start();
      await scrollTo(box(), 200);
      await arrive();
      expect(box().scrollTop).toBe(200);
    });
    it('卡片之后又问一句：照常滚到底', async () => {
      await start();
      await arrive();
      await say('哪条最值得看');
      expect(box().scrollTop).toBe(box().scrollHeight);
      await finish('哪条最值得看', '第一条');
      expect(box().scrollTop).toBe(box().scrollHeight);
    });
    it('昨天的卡片下面直接来了今天的：露出今天这张的开头', async () => {
      await start();
      await arrive();
      vi.setSystemTime(new Date(2026, 11, 25, 6));
      rerender(page(false));
      dailyCards = [card([{ type: 'text', text: '第二天的新闻' }])];
      rerender(page());
      await screen.findByText('第二天的新闻');
      const top = at('第二天的新闻');
      expect(top).toBeGreaterThan(300);
      expect(top).toBeLessThan(450);
    });

    describe('消息区的高度会变', () => {
      let resized: () => void; // 浏览器通知高度变了。开始观察时先通知一次
      // 和浏览器一样：滚动位置最多到底，滚过之后通知一次
      const settle = () => act(async () => {
        box().scrollTop = Math.min(box().scrollTop, box().scrollHeight - view);
        fireEvent.scroll(box());
      });
      // 滚动的通知在「高度变了」的通知前后都可能来
      const resize = async (to: number, times = 1) => {
        view = to;
        wrap = times;
        await settle();
        await act(async () => resized());
        await settle();
      };
      const left = () => box().scrollHeight - box().scrollTop - view; // 离最底下还有多远
      beforeEach(() => {
        vi.stubGlobal('ResizeObserver', class {
          constructor(callback: () => void) { resized = callback; }
          observe() { queueMicrotask(resized); }
          disconnect() {}
        });
      });

      it('离开再回来，还是露出卡片的开头；变矮也一样', async () => {
        await start();
        await arrive();
        rerender(page(false));
        rerender(page());
        await screen.findByText('每日卡片');
        await settle();
        await resize(300);
        expect([at('m10'), at('每日卡片')]).toEqual([0, 100]);
      });
      it('回答比消息区还高，之后又变矮（比如出现点数不足的横幅）：照样露出卡片的开头', async () => {
        await start();
        await say('你好');
        await arrive();
        await finish('你好', '很长的回答');
        await settle();
        await resize(300);
        expect(at('每日卡片')).toBeGreaterThan(100);
        expect(at('每日卡片')).toBeLessThan(250);
      });
      it('回来时手机上又聊过：到最新的那条', async () => {
        await start();
        await arrive();
        rerender(page(false));
        history = [...history, msg(11, { content: '手机上说的', createdAt: new Date().toISOString() })];
        rerender(page());
        await settle();
        await screen.findByText('手机上说的');
        expect(box().scrollTop).toBe(box().scrollHeight);
      });

      // 每一步：消息区多高、文字几倍高
      const changes: [string, [number, number][]][] = [
        ['变矮再变高', [[440, 1], [500, 1], [300, 1], [800, 1]]],
        ['转屏再转回来', [[800, 2], [500, 1], [300, 0.5], [500, 1]]],
      ];
      it.each(changes)('翻到了卡片最底下，之后%s：一直贴着底', async (_, steps) => {
        await start();
        await arrive();
        await scrollTo(box(), box().scrollHeight - 500);
        for (const step of steps) {
          await resize(...step);
          expect(left()).toBe(0);
        }
      });
      it.each(changes)('停在卡片开头，之后%s：上面那条和卡片的开头一直看得到', async (_, steps) => {
        await start();
        await arrive();
        await settle();
        for (const step of steps) {
          await resize(...step);
          expect([at('m10'), at('每日卡片')]).toEqual([0, 100 * step[1]]);
        }
      });
      it('翻到底又翻回卡片中间，之后变矮再变高：不动', async () => {
        await start();
        await arrive();
        await scrollTo(box(), box().scrollHeight - 500);
        await scrollTo(box(), 1100);
        for (const to of [440, 500]) {
          await resize(to);
          expect(box().scrollTop).toBe(1100);
        }
      });
      it.each(changes)('没有每日卡片，之后%s：一直贴着底', async (_, steps) => {
        await start([]);
        await arrive();
        await settle();
        for (const step of steps) {
          await resize(...step);
          expect(left()).toBe(0);
        }
      });
      it('卡片原来放得下，变矮后放不下了：露出上面那条和卡片的开头，不是卡片的结尾', async () => {
        view = 1200;
        await start();
        await arrive();
        await settle();
        expect(left()).toBe(0);
        await resize(500);
        expect([at('m10'), at('每日卡片')]).toEqual([0, 100]);
      });
      it('卡片放出来的同时，消息区变矮了一点（点数不足的横幅）：照样露出上面那条和卡片的开头', async () => {
        await start();
        await settle();
        await arrive();
        await resize(460);
        expect([at('m10'), at('每日卡片')]).toEqual([0, 100]);
      });
    });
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
