import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import { App } from './App';
import { resetSession, signIn as login } from './testSession';
import { setLang } from './i18n';
import { MineMarketStatus, PluginDetail, PluginSummary } from './plugins/types';
import { MemoryRouter } from './testRouter';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const fetchMock = vi.fn();
const writes = () => fetchMock.mock.calls.filter((c) => (c[1].method ?? 'GET') !== 'GET').map((c) => `${c[1].method} ${c[0]}`);

const user = {
  id: 'u1', nickname: '阿明', assistantName: '小白', assistantAvatar: null, userAvatar: null, language: 'zh',
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, morningGreetingTime: '23:59:00', nightSummaryTime: '23:59:00',
  sleepStartTime: '23:00', sleepEndTime: '07:00', workStartTime: '09:00', workEndTime: '18:00',
  isTestAccount: false, canUseTestAccount: false,
};

const plugin = (id: string, name: string, extra: Partial<PluginDetail> = {}): PluginDetail => ({
  id, name, intro: `${name}的简介`, icon: { glyph: name[0], color: '#3370FF' }, needsAccount: false, hasDailyCard: false, installed: false,
  serviceName: null, connection: null, kind: 'plugin', mine: false, needsFix: false, hasPlan: false,
  description: `${name}的说明`, dataLocation: `${name}的数据位置`, willDo: [`${name}会做的事`], cannotDo: [`${name}碰不到的`], planStart: null, ...extra,
});
// 自建插件（自己的，可提交市场）
const mine = (extra: Partial<PluginDetail> = {}) => plugin('u-10', '跑步记录', { mine: true, installed: true, ...extra });
// 市场插件（别人可见的 m- 编号）
const marketPlugin = (state: 'listed' | 'delisted' | 'blocked' = 'listed', extra: Partial<PluginDetail> = {}) =>
  plugin('m-abc123', '跑步打卡', { installed: false, market: { authorName: '老王', state, reason: state === 'blocked' ? '包含不当内容' : null }, ...extra });
// 市场列表项
const marketItem = (extra: Partial<PluginSummary & { authorName: string }> = {}) => ({
  ...plugin('m-abc123', '跑步打卡', { installed: false }),
  authorName: '老王',
  ...extra,
});

const mineStatus = (extra: Partial<MineMarketStatus> = {}): MineMarketStatus => ({
  id: null, state: 'none', pending: false, rejectReason: null, blockReason: null, authorName: null, ...extra,
});

let shelf: PluginDetail[];
let marketList: { items: (PluginSummary & { authorName: string })[]; canReview: boolean; pending: number; reports: number };
let mineMarket: MineMarketStatus;
let intercept: (url: string, method: string, body: string) => Promise<Response> | undefined;

function server() {
  fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const body = init.body as string ?? '';
    const special = intercept(url, method, body);
    if (special) return special;
    if (url === '/api/plugins') return json(shelf);
    if (url === '/api/plugins/builder') return json({ canCreate: false, market: true });
    if (url === '/api/plugins/market') return json(marketList);
    // mine market status: /api/plugins/market/mine/:id
    if (/^\/api\/plugins\/market\/mine\//.test(url)) {
      if (method === 'GET') return json(mineMarket);
      if (method === 'PUT') return new Response(null, { status: 204 });
      if (method === 'DELETE') return new Response(null, { status: 204 });
    }
    // market report: /api/plugins/market/:id/report
    if (/^\/api\/plugins\/market\/[^/]+\/report$/.test(url)) return new Response(null, { status: 204 });
    // plugin detail
    if (/^\/api\/plugins\/[^/]+$/.test(url) && method === 'GET') {
      const [, id] = /^\/api\/plugins\/([^/]+)$/.exec(url)!;
      const found = shelf.find((p) => p.id === id);
      if (!found) return json({ message: '插件不存在' }, 404);
      return json(found);
    }
    // plugin installation
    if (/^\/api\/plugins\/[^/]+\/installation$/.test(url)) {
      const [, id] = /^\/api\/plugins\/([^/]+)\/installation$/.exec(url)!;
      const found = shelf.find((p) => p.id === id);
      if (!found) return json({ message: '插件不存在' }, 404);
      found.installed = method === 'POST';
      return json({ installed: found.installed });
    }
    if (url === '/api/users/me') return json(user);
    if (url === '/api/billing/quota') return json({ balance: 128 });
    if (url.startsWith('/api/chat/messages')) return json([]);
    return json({});
  });
}

function Probe() {
  const { pathname, search } = useLocation();
  return <output data-testid="path">{pathname + search}</output>;
}
const path = () => screen.getByTestId('path').textContent;
const flush = () => act(async () => { await new Promise((r) => setTimeout(r)); });
const open = async (...at: string[]) => {
  render(<MemoryRouter initialEntries={at} initialIndex={at.length - 1}><App /><Probe /></MemoryRouter>);
  await flush();
};
const click = async (el: Element) => { await act(async () => { fireEvent.click(el); }); await flush(); };
const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
const noButton = (name: string) => expect(screen.queryByRole('button', { name })).toBeNull();
const dialog = () => screen.getByRole('dialog');
const inDialog = (name: string) => within(dialog()).getByRole('button', { name });
const write = async (el: Element, value: string) => { await act(async () => { fireEvent.change(el, { target: { value } }); }); };

beforeEach(() => {
  localStorage.clear();
  setLang('zh', false);
  resetSession();
  login();
  shelf = [mine()];
  marketList = { items: [], canReview: false, pending: 0, reports: 0 };
  mineMarket = mineStatus();
  intercept = () => undefined;
  fetchMock.mockReset();
  server();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('市场 tab 显示条件', () => {
  it('builder.market=false 时不显示切换 tab', async () => {
    intercept = (url) => url === '/api/plugins/builder' ? Promise.resolve(json({ canCreate: false, market: false })) : undefined;
    await open('/plugins');
    expect(screen.queryByRole('button', { name: '市场' })).toBeNull();
    expect(screen.queryByRole('button', { name: '我的插件' })).toBeNull();
  });
  it('builder.market=true 时显示「我的插件 / 市场」切换', async () => {
    await open('/plugins');
    expect(button('我的插件')).toBeTruthy();
    expect(button('市场')).toBeTruthy();
  });
  it('默认选中「我的插件」，URL 没有 tab 参数', async () => {
    await open('/plugins');
    expect(button('我的插件').getAttribute('aria-pressed')).toBe('true');
    expect(button('市场').getAttribute('aria-pressed')).toBe('false');
    expect(path()).toBe('/plugins');
  });
  it('直接打开 ?tab=market 显示市场', async () => {
    await open('/plugins?tab=market');
    expect(button('市场').getAttribute('aria-pressed')).toBe('true');
    expect(button('我的插件').getAttribute('aria-pressed')).toBe('false');
  });
  it('点「市场」切换到市场，URL 变成 ?tab=market', async () => {
    await open('/plugins');
    await click(button('市场'));
    expect(path()).toBe('/plugins?tab=market');
    expect(button('市场').getAttribute('aria-pressed')).toBe('true');
  });
  it('点「我的插件」从市场切回来，URL 变成 /plugins', async () => {
    await open('/plugins?tab=market');
    await click(button('我的插件'));
    expect(path()).toBe('/plugins');
    expect(button('我的插件').getAttribute('aria-pressed')).toBe('true');
  });
});

describe('市场列表', () => {
  beforeEach(() => {
    marketList = {
      items: [marketItem(), marketItem({ id: 'm-def456', name: '单词卡', intro: '每天一个单词', authorName: '阿青', installed: true })],
      canReview: false, pending: 0, reports: 0,
    };
  });

  // 行是横排的，链接前面多任何东西都会把这一行的图标和名字挤到右边；分隔线用样式里的上边线
  it('每一行只放链接本身，各行才对得齐', async () => {
    await open('/plugins?tab=market');
    for (const name of ['跑步打卡', '单词卡']) {
      const link = screen.getByRole('link', { name: new RegExp(name) });
      expect([...link.closest('li')!.children]).toEqual([link]);
    }
  });

  it('显示名字、简介和作者', async () => {
    await open('/plugins?tab=market');
    expect(screen.getByText('跑步打卡')).toBeTruthy();
    expect(screen.getByText('作者：老王')).toBeTruthy();
    expect(screen.getByText('单词卡')).toBeTruthy();
    expect(screen.getByText('作者：阿青')).toBeTruthy();
  });
  it('已安装的显示「已安装」', async () => {
    await open('/plugins?tab=market');
    expect(screen.getByText('已安装')).toBeTruthy();
  });
  it('点市场条目进详情', async () => {
    shelf = [marketPlugin()];
    await open('/plugins?tab=market');
    await click(screen.getByText('跑步打卡').closest('a')!);
    expect(path()).toBe('/plugins/m-abc123');
  });
  it('空市场显示提示', async () => {
    marketList.items = [];
    await open('/plugins?tab=market');
    expect(screen.getByText('市场里还没有插件')).toBeTruthy();
  });
  it('加载失败显示错误和重试', async () => {
    intercept = (url) => url === '/api/plugins/market' ? Promise.reject(new TypeError('offline')) : undefined;
    await open('/plugins?tab=market');
    expect(screen.getByText('网络连接失败，请检查网络后重试')).toBeTruthy();
    intercept = () => undefined;
    await click(button('重试'));
    expect(screen.queryByText('网络连接失败，请检查网络后重试')).toBeNull();
  });
});

describe('市场搜索', () => {
  beforeEach(() => {
    marketList = {
      items: [
        marketItem({ id: 'm-1', name: '跑步打卡', intro: '记录跑步', authorName: '老王' }),
        marketItem({ id: 'm-2', name: '单词卡', intro: '背英文单词', authorName: '阿青' }),
        marketItem({ id: 'm-3', name: '饮食记录', intro: '跑步后补充蛋白质', authorName: '小李' }),
      ],
      canReview: false, pending: 0, reports: 0,
    };
  });

  it('按名字过滤', async () => {
    await open('/plugins?tab=market');
    await write(screen.getByPlaceholderText('搜插件名、简介、作者'), '单词');
    expect(screen.getByText('单词卡')).toBeTruthy();
    expect(screen.queryByText('跑步打卡')).toBeNull();
    expect(screen.queryByText('饮食记录')).toBeNull();
  });
  it('按简介过滤（跨插件匹配）', async () => {
    await open('/plugins?tab=market');
    await write(screen.getByPlaceholderText('搜插件名、简介、作者'), '跑步');
    expect(screen.getByText('跑步打卡')).toBeTruthy();
    expect(screen.getByText('饮食记录')).toBeTruthy();
    expect(screen.queryByText('单词卡')).toBeNull();
  });
  it('按作者过滤，不区分大小写', async () => {
    await open('/plugins?tab=market');
    await write(screen.getByPlaceholderText('搜插件名、简介、作者'), '阿青');
    expect(screen.getByText('单词卡')).toBeTruthy();
    expect(screen.queryByText('跑步打卡')).toBeNull();
  });
  it('没有匹配时显示「没找到」', async () => {
    await open('/plugins?tab=market');
    await write(screen.getByPlaceholderText('搜插件名、简介、作者'), 'zzz');
    expect(screen.getByText('没找到')).toBeTruthy();
  });
  it('清空搜索框后恢复全部', async () => {
    await open('/plugins?tab=market');
    await write(screen.getByPlaceholderText('搜插件名、简介、作者'), '单词');
    expect(screen.queryByText('跑步打卡')).toBeNull();
    await write(screen.getByPlaceholderText('搜插件名、简介、作者'), '');
    expect(screen.getByText('跑步打卡')).toBeTruthy();
  });
});

describe('审核入口', () => {
  it('canReview=false 时不显示审核入口', async () => {
    marketList = { items: [], canReview: false, pending: 2, reports: 1 };
    await open('/plugins?tab=market');
    noButton('审核');
  });
  it('canReview=true 时显示审核入口，包含待审核数量', async () => {
    marketList = { items: [], canReview: true, pending: 2, reports: 1 };
    await open('/plugins?tab=market');
    expect(button('审核')).toBeTruthy();
    expect(screen.getByText('待审核 2 · 问题反映 1')).toBeTruthy();
  });
  it('点审核进入插件页 /plugin/market-review', async () => {
    marketList = { items: [], canReview: true, pending: 1, reports: 0 };
    // market-review 插件页：404 表示没装，不影响测试路径
    intercept = (url) => url === '/api/plugins/market-review/page' ? Promise.resolve(json({ title: '插件审核', blocks: [] })) : undefined;
    await open('/plugins?tab=market');
    await click(button('审核'));
    expect(path()).toBe('/plugin/market-review');
  });
});

describe('作者区：自己的插件 + market 功能开启', () => {
  it('mine=false 不显示「插件市场」区', async () => {
    shelf = [plugin('ai-news', '每日AI新闻', { installed: true })];
    await open('/plugins/ai-news');
    expect(screen.queryByText('插件市场')).toBeNull();
  });
  it('mine=true 且 builder.market=true 时显示「插件市场」区', async () => {
    await open('/plugins/u-10');
    expect(screen.getByText('插件市场')).toBeTruthy();
  });
  it('builder.market=false 时不显示「插件市场」区', async () => {
    intercept = (url) => url === '/api/plugins/builder' ? Promise.resolve(json({ canCreate: false, market: false })) : undefined;
    await open('/plugins/u-10');
    expect(screen.queryByText('插件市场')).toBeNull();
  });
  it('state=none：显示「还没上架」和「申请上架」按钮', async () => {
    mineMarket = mineStatus({ state: 'none' });
    await open('/plugins/u-10');
    expect(screen.getByText('还没上架')).toBeTruthy();
    expect(button('申请上架')).toBeTruthy();
    noButton('提交新版本');
    noButton('撤回申请');
    noButton('下架');
  });
  it('state=listed, pending=false：显示「已上架」和「提交新版本」「下架」按钮', async () => {
    mineMarket = mineStatus({ id: 'm-abc', state: 'listed', pending: false });
    await open('/plugins/u-10');
    expect(screen.getByText('已上架')).toBeTruthy();
    expect(button('提交新版本')).toBeTruthy();
    expect(button('下架')).toBeTruthy();
    noButton('申请上架');
    noButton('撤回申请');
  });
  it('state=listed, pending=true：显示「已上架，新版审核中」和「撤回申请」「下架」按钮', async () => {
    mineMarket = mineStatus({ id: 'm-abc', state: 'listed', pending: true });
    await open('/plugins/u-10');
    expect(screen.getByText('已上架，新版审核中')).toBeTruthy();
    expect(button('撤回申请')).toBeTruthy();
    expect(button('下架')).toBeTruthy();
    noButton('提交新版本');
    noButton('申请上架');
  });
  it('state=none, pending=true：显示「审核中」和「撤回申请」，没有「下架」', async () => {
    mineMarket = mineStatus({ state: 'none', pending: true });
    await open('/plugins/u-10');
    expect(screen.getByText('审核中')).toBeTruthy();
    expect(button('撤回申请')).toBeTruthy();
    noButton('下架');
  });
  it('state=delisted：显示「已下架」和「申请上架」', async () => {
    mineMarket = mineStatus({ id: 'm-abc', state: 'delisted' });
    await open('/plugins/u-10');
    expect(screen.getByText('已下架')).toBeTruthy();
    expect(button('申请上架')).toBeTruthy();
    noButton('下架');
  });
  it('state=blocked：显示「被下架：{reason}」和「申请上架」', async () => {
    mineMarket = mineStatus({ id: 'm-abc', state: 'blocked', blockReason: '含有违规内容' });
    await open('/plugins/u-10');
    expect(screen.getByText('被下架：含有违规内容')).toBeTruthy();
    expect(button('申请上架')).toBeTruthy();
  });
  it('rejectReason 非空时另起一行「没通过：{reason}」', async () => {
    mineMarket = mineStatus({ state: 'none', rejectReason: '作者名不合规' });
    await open('/plugins/u-10');
    expect(screen.getByText('没通过：作者名不合规')).toBeTruthy();
  });
});

describe('申请上架对话框', () => {
  it('点「申请上架」弹出对话框，含提醒文字，作者名预填', async () => {
    mineMarket = mineStatus({ state: 'none', authorName: '老王' });
    await open('/plugins/u-10');
    await click(button('申请上架'));
    expect(dialog()).toBeTruthy();
    expect(within(dialog()).getByDisplayValue('老王')).toBeTruthy();
    expect(within(dialog()).getByText('通过后，别人能看到插件里的全部文字。不要写个人信息。')).toBeTruthy();
    expect(within(dialog()).getByRole('button', { name: '提交' })).toBeTruthy();
  });
  it('作者名为空时不可提交', async () => {
    mineMarket = mineStatus({ state: 'none', authorName: null });
    await open('/plugins/u-10');
    await click(button('申请上架'));
    expect(within(dialog()).getByRole('button', { name: '提交' }).getAttribute('disabled')).toBeDefined();
  });
  it('提交发 PUT，成功后关闭对话框，状态更新', async () => {
    mineMarket = mineStatus({ state: 'none', authorName: null });
    await open('/plugins/u-10');
    await click(button('申请上架'));
    await write(within(dialog()).getByRole('textbox'), '老王');
    mineMarket = mineStatus({ state: 'none', pending: true, authorName: '老王' });
    await click(within(dialog()).getByRole('button', { name: '提交' }));
    expect(writes()).toEqual(['PUT /api/plugins/market/mine/u-10/submission']);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('审核中')).toBeTruthy();
  });
  it('400 错误在对话框里显示', async () => {
    intercept = (url, method) => url === '/api/plugins/market/mine/u-10/submission' && method === 'PUT'
      ? Promise.resolve(json({ message: '作者名包含敏感词' }, 400)) : undefined;
    mineMarket = mineStatus({ state: 'none', authorName: '测试' });
    await open('/plugins/u-10');
    await click(button('申请上架'));
    await click(within(dialog()).getByRole('button', { name: '提交' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(within(dialog()).getByRole('alert').textContent).toBe('作者名包含敏感词');
  });
  it('「提交新版本」也打开同一个对话框', async () => {
    mineMarket = mineStatus({ id: 'm-abc', state: 'listed', pending: false, authorName: '老王' });
    await open('/plugins/u-10');
    await click(button('提交新版本'));
    expect(dialog()).toBeTruthy();
    expect(within(dialog()).getByDisplayValue('老王')).toBeTruthy();
  });
  it('取消对话框不发请求', async () => {
    mineMarket = mineStatus({ state: 'none', authorName: '老王' });
    await open('/plugins/u-10');
    await click(button('申请上架'));
    await click(inDialog('取消'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(writes()).toEqual([]);
  });
});

describe('撤回申请', () => {
  it('点「撤回申请」发 DELETE，状态变回未申请', async () => {
    mineMarket = mineStatus({ state: 'none', pending: true, authorName: '老王' });
    await open('/plugins/u-10');
    mineMarket = mineStatus({ state: 'none', pending: false, authorName: '老王' });
    await click(button('撤回申请'));
    expect(writes()).toEqual(['DELETE /api/plugins/market/mine/u-10/submission']);
    expect(screen.queryByText('审核中')).toBeNull();
    expect(screen.getByText('还没上架')).toBeTruthy();
  });
  it('撤回失败：说明原因，仍在审核中', async () => {
    intercept = (url, method) => url === '/api/plugins/market/mine/u-10/submission' && method === 'DELETE'
      ? Promise.reject(new TypeError('offline')) : undefined;
    mineMarket = mineStatus({ state: 'none', pending: true });
    await open('/plugins/u-10');
    await click(button('撤回申请'));
    expect(screen.getByText('审核中')).toBeTruthy();
  });
});

describe('作者下架', () => {
  it('点「下架」弹出确认框，取消不发请求', async () => {
    mineMarket = mineStatus({ id: 'm-abc', state: 'listed', pending: false });
    await open('/plugins/u-10');
    await click(button('下架'));
    expect(dialog()).toBeTruthy();
    expect(dialog().textContent).toContain('下架后市场里看不到了，已经装了的人照常能用。');
    await click(inDialog('取消'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(writes()).toEqual([]);
  });
  it('确认下架发 DELETE /listing，状态变为已下架', async () => {
    mineMarket = mineStatus({ id: 'm-abc', state: 'listed', pending: false });
    await open('/plugins/u-10');
    await click(button('下架'));
    mineMarket = mineStatus({ id: 'm-abc', state: 'delisted', pending: false });
    await click(inDialog('下架'));
    expect(writes()).toEqual(['DELETE /api/plugins/market/mine/u-10/listing']);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('已下架')).toBeTruthy();
  });
});

describe('市场插件详情页', () => {
  it('显示作者名', async () => {
    shelf = [marketPlugin('listed', { installed: true })];
    await open('/plugins/m-abc123');
    expect(screen.getByText('作者：老王')).toBeTruthy();
  });
  it('state=listed：不显示下架提示', async () => {
    shelf = [marketPlugin('listed', { installed: true })];
    await open('/plugins/m-abc123');
    expect(screen.queryByText(/下架/)).toBeNull();
  });
  it('state=delisted：显示「已下架，不会再更新」', async () => {
    shelf = [marketPlugin('delisted', { installed: true })];
    await open('/plugins/m-abc123');
    expect(screen.getByText('已下架，不会再更新')).toBeTruthy();
  });
  it('state=blocked 有原因：显示「已下架，暂停使用：{reason}」', async () => {
    shelf = [marketPlugin('blocked', { installed: true })];
    await open('/plugins/m-abc123');
    expect(screen.getByText('已下架，暂停使用：包含不当内容')).toBeTruthy();
  });
  it('state=blocked 无原因：显示「已下架，暂停使用」', async () => {
    shelf = [marketPlugin('blocked', { installed: true, market: { authorName: '老王', state: 'blocked', reason: null } })];
    await open('/plugins/m-abc123');
    expect(screen.getByText('已下架，暂停使用')).toBeTruthy();
  });
  it('停用以后没有「它会」「它碰不到」的内容：两个标题都不显示', async () => {
    shelf = [marketPlugin('blocked', { installed: true, willDo: [], cannotDo: [] })];
    await open('/plugins/m-abc123');
    expect(screen.queryByText('它会')).toBeNull();
    expect(screen.queryByText('它碰不到')).toBeNull();
    expect(screen.getByText('数据存在哪')).toBeTruthy();
  });
  it('state=listed，未安装：显示「安装」', async () => {
    shelf = [marketPlugin('listed')];
    await open('/plugins/m-abc123');
    expect(button('安装')).toBeTruthy();
  });
  it('state=delisted，未安装：不显示「安装」', async () => {
    shelf = [marketPlugin('delisted')];
    await open('/plugins/m-abc123');
    noButton('安装');
  });
  it('state=blocked，未安装：不显示「安装」', async () => {
    shelf = [marketPlugin('blocked')];
    await open('/plugins/m-abc123');
    noButton('安装');
  });
  it('已安装的市场插件：有「打开」「卸载」，无论 state', async () => {
    shelf = [marketPlugin('blocked', { installed: true })];
    await open('/plugins/m-abc123');
    expect(screen.getByRole('link', { name: '打开' })).toBeTruthy();
    expect(button('卸载')).toBeTruthy();
  });
  it('市场插件没有「编辑」和「删除」', async () => {
    shelf = [marketPlugin('listed', { installed: true })];
    await open('/plugins/m-abc123');
    noButton('编辑');
    noButton('删除');
  });
  it('市场插件没有「插件市场」作者区', async () => {
    shelf = [marketPlugin('listed', { installed: true })];
    await open('/plugins/m-abc123');
    expect(screen.queryByText('插件市场')).toBeNull();
  });
});

describe('反映问题', () => {
  it('已安装的市场插件显示「反映问题」按钮', async () => {
    shelf = [marketPlugin('listed', { installed: true })];
    await open('/plugins/m-abc123');
    expect(button('反映问题')).toBeTruthy();
  });
  it('未安装的市场插件不显示「反映问题」', async () => {
    shelf = [marketPlugin('listed')];
    await open('/plugins/m-abc123');
    noButton('反映问题');
  });
  it('自建插件不显示「反映问题」', async () => {
    await open('/plugins/u-10');
    noButton('反映问题');
  });
  it('点「反映问题」弹对话框，输入并提交', async () => {
    shelf = [marketPlugin('listed', { installed: true })];
    await open('/plugins/m-abc123');
    await click(button('反映问题'));
    expect(dialog()).toBeTruthy();
    expect(within(dialog()).getByText('哪里有问题？只有审核的人看得到')).toBeTruthy();
    const box = within(dialog()).getByRole('textbox') as HTMLTextAreaElement;
    await write(box, '插件有广告');
    await click(within(dialog()).getByRole('button', { name: '提交' }));
    expect(writes()).toEqual(['POST /api/plugins/market/m-abc123/report']);
    expect(screen.queryByRole('dialog')).toBeNull();
    // 成功后有「已收到」提示
    expect(screen.getByText('已收到')).toBeTruthy();
  });
  it('反映内容为空时不可提交', async () => {
    shelf = [marketPlugin('listed', { installed: true })];
    await open('/plugins/m-abc123');
    await click(button('反映问题'));
    const btn = within(dialog()).getByRole('button', { name: '提交' }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
  });
  it('提交失败：说明原因，对话框留着', async () => {
    intercept = (url, method) => /\/report$/.test(url) && method === 'POST'
      ? Promise.reject(new TypeError('offline')) : undefined;
    shelf = [marketPlugin('listed', { installed: true })];
    await open('/plugins/m-abc123');
    await click(button('反映问题'));
    await write(within(dialog()).getByRole('textbox'), '有问题');
    await click(within(dialog()).getByRole('button', { name: '提交' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(within(dialog()).getByRole('alert').textContent).toBe('网络连接失败，请检查网络后重试');
  });
  it('取消对话框不发请求', async () => {
    shelf = [marketPlugin('listed', { installed: true })];
    await open('/plugins/m-abc123');
    await click(button('反映问题'));
    await click(inDialog('取消'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(writes()).toEqual([]);
  });
});

describe('删除自建插件时的市场提示', () => {
  it('在市场上（state=listed）时，删除确认框多一句市场提示', async () => {
    mineMarket = mineStatus({ id: 'm-abc', state: 'listed', pending: false });
    await open('/plugins/u-10');
    await click(button('删除'));
    expect(dialog().textContent).toContain('市场上的也会一起下架，装了的人照常能用。');
  });
  it('不在市场上时（state=none），删除确认框没有市场提示', async () => {
    mineMarket = mineStatus({ state: 'none' });
    await open('/plugins/u-10');
    await click(button('删除'));
    expect(dialog().textContent).not.toContain('市场上的也会一起下架');
  });
});

describe('审核页不显示「管理」', () => {
  it('/plugin/market-review 页面不显示「管理」链接', async () => {
    intercept = (url) => {
      if (url === '/api/plugins/market-review/page') {
        return Promise.resolve(json({ title: '审核', blocks: [{ type: 'empty', title: '没有待审核的插件' }] }));
      }
      return undefined;
    };
    await open('/plugin/market-review');
    expect(screen.queryByRole('link', { name: '管理' })).toBeNull();
  });
  it('普通插件页正常显示「管理」', async () => {
    shelf = [plugin('ai-news', '每日AI新闻', { installed: true })];
    intercept = (url) => {
      if (url === '/api/plugins/ai-news/page') {
        return Promise.resolve(json({ title: '每日 AI 新闻', blocks: [] }));
      }
      return undefined;
    };
    await open('/plugin/ai-news');
    expect(screen.getByRole('link', { name: '管理' })).toBeTruthy();
  });
});
