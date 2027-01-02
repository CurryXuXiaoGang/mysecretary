import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import { App } from './App';
import { setLang } from './i18n';
import { resetSession, signIn } from './testSession';
import { testMode } from './api';
import { browserBack, MemoryRouter } from './testRouter';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const fetchMock = vi.fn();
const writeText = vi.fn();
const posts = () => fetchMock.mock.calls.filter((c) => c[0] === '/api/feedback').map((c) => JSON.parse(c[1].body));

let intercept: (url: string) => Promise<Response> | undefined;
let notes: string | null;

const user = {
  id: 'u1', nickname: '阿明', assistantName: '小白', assistantAvatar: null, userAvatar: null, language: 'zh',
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, morningGreetingTime: '23:59:00', nightSummaryTime: '23:59:00',
  sleepStartTime: '23:00', sleepEndTime: '07:00', workStartTime: '09:00', workEndTime: '18:00',
  isTestAccount: false, canUseTestAccount: false,
};
const message = (id: string, role: 1 | 2, content: string, extra = {}) =>
  ({ id, role, content, createdAt: '2026-01-01T00:00:00Z', ...extra });
const card = (pluginId: string, blocks: object[]) => ({ pluginId, pluginName: pluginId, card: { blocks } });
let history: object[];

const Probe = () => <output data-testid="path">{useLocation().pathname}</output>;
const path = () => screen.getByTestId('path').textContent;
const flush = () => act(async () => { await new Promise((r) => setTimeout(r)); });
const open = async (at: string) => {
  render(<MemoryRouter initialEntries={[at]}><App /><Probe /></MemoryRouter>);
  await flush();
};
const click = async (el: Element) => { await act(async () => { fireEvent.click(el); }); await flush(); };
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
const link = (name: string) => screen.getByRole('link', { name });
const box = () => screen.getByRole('textbox') as HTMLTextAreaElement;
const type = async (value: string) => { await act(async () => { fireEvent.change(box(), { target: { value } }); }); };
const fail = () => Promise.reject(new TypeError('offline'));
const defer = () => { let resolve!: (r: Response) => void; const promise = new Promise<Response>((r) => { resolve = r; }); return { promise, resolve }; };
const bubble = (text: string) => screen.getByText(text).closest('.bubble') as HTMLElement;
const copyIn = (el: Element) => within(el as HTMLElement).getByRole('button', { name: '复制' });
const openChat = async () => { await open('/'); await click(link('聊天')); };

beforeEach(() => {
  localStorage.clear();
  setLang('zh', false);
  resetSession();
  signIn();
  intercept = () => undefined;
  notes = '周报模板\n先写本周完成';
  history = [message('s1', 2, '回复\n· 开会 · 10:00'), message('s2', 1, '我说')];
  writeText.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  fetchMock.mockReset().mockImplementation(async (url: string) => {
    const special = intercept(url);
    if (special) return special;
    if (url === '/api/users/me') return json(user);
    if (url === '/api/billing/quota') return json({ balance: 128 });
    if (url === '/api/plugins') return json([]);
    if (url === '/api/feedback') return json({ id: '1' }, 201);
    if (url.startsWith('/api/chat/messages')) return json(history);
    if (url === '/api/tasks/7') {
      return json({ id: '7', level: 4, title: '写周报', description: notes, status: 1, periodStart: '2026-01-01', periodEnd: '2026-01-01' });
    }
    if (url.startsWith('/api/tasks/calendar-marks')) return json({ marks: {} });
    if (url.startsWith('/api/tasks?')) return json({ tasks: [] });
    return json({});
  });
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('意见反馈', () => {
  const go = async () => { await open('/settings'); await click(link('意见反馈')); };
  it('默认「问题」，公开提示常驻，空白不能提交', async () => {
    await go();
    expect(path()).toBe('/feedback');
    expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('bug');
    expect(screen.getByText('内容会匿名公开在 GitHub，请勿填写个人信息')).toBeTruthy();
    expect(box().maxLength).toBe(2000);
    await type(' \n ');
    expect(button('提交').disabled).toBe(true);
  });
  it('提交：去掉首尾空白、不带 platform，回设置页提示已收到；离开再回来不再提示', async () => {
    await go();
    await type('  打不开  ');
    await act(async () => { fireEvent.change(screen.getByRole('combobox'), { target: { value: 'idea' } }); });
    await click(button('提交'));
    expect(posts()).toEqual([{ content: '打不开', category: 'idea' }]);
    expect(path()).toBe('/settings');
    expect(screen.getByText('已收到，感谢反馈')).toBeTruthy();
    await click(link('聊天'));
    await click(link('设置'));
    expect(screen.queryByText('已收到，感谢反馈')).toBeNull();
  });
  it.each([
    ['网络失败', fail, '网络连接失败，请检查网络后重试'],
    ['每天上限', async () => json({ message: '今天提交次数已达上限，请明天再试' }, 429), '今天提交次数已达上限，请明天再试'],
    ['服务端错误', async () => json({ message: 'Internal server error' }, 500), '提交失败，请稍后重试'],
  ])('%s：留在本页，内容和分类不变，可再提交', async (_, respond, text) => {
    intercept = (url) => (url === '/api/feedback' ? respond() : undefined);
    await go();
    await type('打不开');
    await click(button('提交'));
    expect(path()).toBe('/feedback');
    expect(screen.getByRole('alert').textContent).toBe(text);
    expect(box().value).toBe('打不开');
    expect(button('提交').disabled).toBe(false);
  });
  it('提交中不能重复提交', async () => {
    const slow = defer();
    intercept = (url) => (url === '/api/feedback' ? slow.promise : undefined);
    await go();
    await type('打不开');
    await click(button('提交'));
    expect(button('提交').disabled).toBe(true);
    await click(button('提交'));
    expect(posts()).toHaveLength(1);
  });
});

describe('关于页', () => {
  it('介绍、网页可用的功能和联系邮箱', async () => {
    await open('/settings');
    await click(link('关于我们'));
    expect(path()).toBe('/about');
    for (const text of ['私人秘书', '自然语言', 'AI 拆解', '语音交互']) expect(screen.getByText(text)).toBeTruthy();
    expect(link('support@curryxu.com').getAttribute('href')).toBe('mailto:support@curryxu.com');
    await click(button('复制'));
    expect(writeText).toHaveBeenLastCalledWith('support@curryxu.com');
    expect(screen.getByText('已复制')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/日历同步|系统日历/);
    await click(button('返回'));
    expect(path()).toBe('/settings');
  });
});

describe('复制', () => {
  it('气泡复制原文，不含时间，提示已复制；不发请求', async () => {
    await openChat();
    const before = fetchMock.mock.calls.length;
    await click(copyIn(bubble('回复')));
    expect(writeText).toHaveBeenLastCalledWith('回复\n· 开会 · 10:00');
    expect(within(bubble('回复')).getByRole('status').textContent).toBe('已复制');
    await click(copyIn(bubble('我说')));
    expect(writeText).toHaveBeenLastCalledWith('我说');
    expect(fetchMock.mock.calls.length).toBe(before);
  });
  it.each([
    ['剪贴板拒绝', () => writeText.mockRejectedValue(new Error('denied'))],
    ['浏览器没有剪贴板', () => Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })],
  ])('%s：提示复制失败', async (_, arrange) => {
    arrange();
    await openChat();
    await click(copyIn(bubble('我说')));
    expect(within(bubble('我说')).getByRole('status').textContent).toBe('复制失败');
  });
  it('正在输出的回复不提供复制', async () => {
    await openChat();
    const stream = new ReadableStream({
      start(c) { c.enqueue(new TextEncoder().encode('data: {"type":"text","content":"正在写"}\n\n')); },
    });
    intercept = (url) => (url === '/api/chat/messages' ? Promise.resolve(new Response(stream)) : undefined);
    await type('你好');
    await click(button('发送'));
    expect(within(bubble('正在写▌')).queryByRole('button', { name: '复制' })).toBeNull();
  });
  it('卡片：优先全文，否则标题、正文、链接各一行；什么都没有就不提供；只有卡片的气泡不提供整条复制', async () => {
    history = [message('s1', 2, '', { pluginCards: [card('p', [
      { type: 'card_list', items: [
        { title: '标题甲', body: '正文甲', meta: '09:30', link: { url: 'https://example.com/a', label: '查看原文' } },
        { title: '标题乙', copy_text: '全文乙' },
        { meta: '只有附注' },
      ] },
      { type: 'notice', text: '提示条' },
    ])] })];
    await openChat();
    const item = (text: string) => screen.getByText(text, { exact: false }).closest('.copyable')!;
    await click(copyIn(item('标题甲')));
    expect(writeText).toHaveBeenLastCalledWith('标题甲\n正文甲\nhttps://example.com/a');
    await click(copyIn(item('标题乙')));
    expect(writeText).toHaveBeenLastCalledWith('全文乙');
    await click(copyIn(item('提示条')));
    expect(writeText).toHaveBeenLastCalledWith('提示条');
    // 三个：两张有内容的卡片和提示条
    expect(screen.getAllByRole('button', { name: '复制' })).toHaveLength(3);
  });
  it('插件写好的周报：「复制」不随悬停隐藏，复制的是整份', async () => {
    const report = `本周完成\n${'· 登录和注册\n'.repeat(100)}下周计划`;
    history = [message('s1', 2, '写好了', { pluginCards: [card('u-7', [{ type: 'text', text: report, copyable: true }])] })];
    await openChat();
    const copy = copyIn(screen.getByText(/本周完成/).closest('.copyable')!);
    expect(copy.closest('.copybox')!.classList.contains('always')).toBe(true);
    await click(copy);
    expect(writeText).toHaveBeenLastCalledWith(report);
  });
  it('Scenario 方案任务的参考链接：只有 https:// 开头的能点，到中文标点为止，在新标签页打开；别的原样', async () => {
    notes = '先听一遍 https://example.com/a，再跟读';
    await open('/task/7');
    const a = link('https://example.com/a');
    expect([a.getAttribute('href'), a.getAttribute('target'), a.getAttribute('rel')]).toEqual(['https://example.com/a', '_blank', 'noopener noreferrer']);
    expect(a.closest('p')!.textContent).toBe('先听一遍 https://example.com/a，再跟读');
  });
  it('备注复制整段原文；没有备注不显示备注区', async () => {
    await open('/task/7');
    const section = screen.getByText('备注').closest('.copyable')!;
    await click(copyIn(section));
    expect(writeText).toHaveBeenLastCalledWith('周报模板\n先写本周完成');
    cleanup();
    notes = '先听一遍 https://example.com/a，再跟读';
    await open('/task/7');
    await click(copyIn(screen.getByText('备注').closest('.copyable')!));
    expect(writeText).toHaveBeenLastCalledWith('先听一遍 https://example.com/a，再跟读');
    cleanup();
    notes = null;
    await open('/task/7');
    expect(screen.queryByText('备注')).toBeNull();
  });
});

describe('聊天里的插件卡片和每日卡片', () => {
  const plugin = {
    id: 'ai-news', name: '每日AI新闻', intro: '', icon: { glyph: '智', color: '#3B82F6' }, needsAccount: false, hasDailyCard: true, installed: true,
    serviceName: null, connection: null, kind: 'plugin', mine: false, needsFix: false, description: '', dataLocation: '', willDo: [], cannotDo: [],
  };
  // 插件接口：没安装时页面返回 403
  const shelf = (installed: boolean) => (url: string) => {
    if (url === '/api/plugins/ai-news') return Promise.resolve(json({ ...plugin, installed }));
    if (url !== '/api/plugins/ai-news/page') return undefined;
    return Promise.resolve(installed ? json({ title: '今日 AI 新闻', blocks: [] }) : json({ message: '请先安装这个插件' }, 403));
  };
  // 屏幕上有哪些每日卡片：插件名加标签
  const shown = (tab: Pick<typeof screen, 'queryAllByText'> = screen) => tab.queryAllByText('每日卡片').map((x) => x.parentElement!.textContent);
  beforeEach(() => { history = [message('s1', 2, '看下面', { pluginCards: [card('ai-news', [{ type: 'text', text: '新模型发布' }])] })]; });

  it('「打开插件」进插件自己的页面，浏览器后退还是聊天', async () => {
    intercept = shelf(true);
    await openChat();
    await click(link('打开插件'));
    expect(path()).toBe('/plugin/ai-news');
    expect(screen.getByRole('heading', { name: '今日 AI 新闻' })).toBeTruthy();
    await browserBack(); await act(async () => {});
    expect(screen.getByText('新模型发布')).toBeTruthy();
  });
  it('插件已经卸载：卡片还在，「打开插件」到它的详情页', async () => {
    intercept = shelf(false);
    await openChat();
    expect(screen.getByText('新模型发布')).toBeTruthy();
    await click(link('打开插件'));
    expect(path()).toBe('/plugins/ai-news');
    expect(button('安装')).toBeTruthy();
  });
  it('看过自己的每日卡片后切到测试账户：换成测试账户的；切回来，当天不再显示', async () => {
    intercept = (url) => {
      const id = testMode.on() ? 't1' : 'u1';
      if (url === '/api/users/me') return Promise.resolve(json({ ...user, id, canUseTestAccount: id === 'u1', isTestAccount: id === 't1' }));
      if (url === '/api/test-account/switch') return Promise.resolve(json({ user: {} }));
      return url === '/api/plugins/daily-cards' ? Promise.resolve(json([card(`${id} 的插件`, [])])) : undefined;
    };
    await openChat();
    expect(shown()).toEqual(['u1 的插件每日卡片']);
    await click(link('设置'));
    await click(button('切换到测试账户'));
    expect(shown()).toEqual(['t1 的插件每日卡片']);
    await click(button('切回我的账户'));
    expect(shown()).toEqual([]);
  });

  describe('每日卡片显示出来才算显示过', () => {
    let arrive: () => Promise<void>; // 让取卡片的请求返回。之后再取的马上返回
    let fails: boolean;
    const turnTo = (state: DocumentVisibilityState) => act(async () => {
      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
      document.dispatchEvent(new Event('visibilitychange'));
    });
    // 取到时用户不在聊天前：怎么离开，怎么回来
    const ways: [string, () => Promise<void>, () => Promise<void>][] = [
      ['在设置页', () => click(link('设置')), () => click(link('聊天'))],
      ['在设置页切走又切回来', async () => { await click(link('设置')); await turnTo('hidden'); await turnTo('visible'); }, () => click(link('聊天'))],
      ['在看日历', () => click(link('日历')), () => click(link('聊天'))],
      ['切到了别的浏览器标签页', () => turnTo('hidden'), () => turnTo('visible')],
    ];
    const reopen = async () => { cleanup(); vi.restoreAllMocks(); await openChat(); }; // 关掉标签页，过一会儿再打开
    const tab = async () => {
      const view = within(render(<MemoryRouter><App /></MemoryRouter>).container);
      await flush();
      await click(view.getByRole('link', { name: '聊天' }));
      return view;
    };
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(2026, 11, 24, 8));
      const slow = defer();
      arrive = async () => { await act(async () => slow.resolve(json(null))); await flush(); };
      fails = false;
      intercept = (url) => (url !== '/api/plugins/daily-cards' ? undefined
        : slow.promise.then(() => (fails ? fail() : json([card(`${new Date().getDate()} 日的新闻`, [])]))));
    });
    afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

    it.each(ways)('取到时用户%s，没回来就关掉了：不算，下次打开还能看到', async (_, leave) => {
      await openChat();
      await leave();
      await arrive();
      await reopen();
      expect(shown()).toEqual(['24 日的新闻每日卡片']);
    });
    it.each(ways)('取到时用户%s，回来看得到；再来回、重新打开都不会多出来', async (_, leave, back) => {
      await openChat();
      await leave();
      await arrive();
      await back();
      expect(shown()).toEqual(['24 日的新闻每日卡片']);
      await leave();
      await back();
      expect(shown()).toEqual(['24 日的新闻每日卡片']);
      await reopen();
      expect(shown()).toEqual([]);
    });
    it('标签页开着过夜，昨天的卡片还在：再回主页，今天的照样出现，而且只有一次', async () => {
      await openChat();
      await arrive();
      vi.setSystemTime(new Date(2026, 11, 25, 8));
      await click(link('设置'));
      await click(link('聊天'));
      expect(shown()).toEqual(['24 日的新闻每日卡片', '25 日的新闻每日卡片']);
      await reopen();
      expect(shown()).toEqual([]);
    });
    it('昨天取到时用户不在、今天才回来：出现的是今天的', async () => {
      await openChat();
      await click(link('设置'));
      await arrive();
      vi.setSystemTime(new Date(2026, 11, 25, 8));
      await click(link('聊天'));
      expect(shown()).toEqual(['25 日的新闻每日卡片']);
    });
    it('两个标签页同时打开：只有一个显示', async () => {
      const tabs = [await tab(), await tab()];
      await arrive();
      expect(tabs.flatMap((x) => shown(x))).toEqual(['24 日的新闻每日卡片']);
    });
    it('取到时这个标签页在设置页，另一个标签页显示过了：回来不再显示', async () => {
      const here = await tab();
      await click(here.getByRole('link', { name: '设置' }));
      await arrive();
      expect(shown(await tab())).toEqual(['24 日的新闻每日卡片']);
      await click(here.getByRole('link', { name: '聊天' }));
      expect(shown(here)).toEqual([]);
    });
    it('卡片还在等着，又取了一次没取到：等着的那张不丢', async () => {
      await openChat();
      await click(link('日历'));
      await arrive();
      fails = true;
      await click(link('设置'));
      await click(link('聊天'));
      await click(link('聊天'));
      expect(shown()).toEqual(['24 日的新闻每日卡片']);
    });
  });
});
