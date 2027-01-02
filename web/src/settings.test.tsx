import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import { App } from './App';
import { AI_AVATARS, USER_AVATARS } from './avatar';
import { setLang } from './i18n';
import { cookie, gone, LOGIN, resetSession, signIn, subOf, switchTabs } from './testSession';
import { MemoryRouter } from './testRouter';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const fetchMock = vi.fn();
const calls = (url: string, method = 'GET') => fetchMock.mock.calls.filter((c) => c[0] === url && (c[1].method ?? 'GET') === method);
const patches = () => calls('/api/users/me/settings', 'PATCH').map((c) => JSON.parse(c[1].body));

type Account = Record<string, unknown>;
let accounts: Record<string, Account>;
let habit: string;
// 返回 undefined 时走默认处理
let intercept: (url: string, method: string, body: Account) => Promise<Response> | undefined;

const account = (id: string, extra: Account = {}): Account => ({
  id, nickname: '阿明', assistantName: '小白', assistantAvatar: null, userAvatar: null, language: 'zh',
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, morningGreetingTime: '23:59:00', nightSummaryTime: '23:59:00',
  sleepStartTime: '23:00', sleepEndTime: '07:00', workStartTime: '09:00', workEndTime: '18:00',
  isTestAccount: false, canUseTestAccount: false, ...extra,
});

function server() {
  fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const body = init.body ? JSON.parse(init.body as string) : {};
    const sub = () => subOf(init);
    const special = intercept(url, method, body);
    if (special) return special;
    if (url === '/api/users/me') return json(accounts[sub()]);
    if (url === '/api/users/me/settings') return json({ success: true, user: Object.assign(accounts[sub()], body) });
    if (url === '/api/users/me/habit' && method === 'DELETE') { habit = ''; return json({ success: true }); }
    if (url === '/api/users/me/habit') return json({ habit });
    if (url === '/api/billing/quota') return json({ balance: 128, estimatedReplies: 64 });
    if (url === '/api/plugins') return json([]);
    if (url.startsWith('/api/chat/messages')) {
      return json([{ id: 's1', role: 2, content: '回复', createdAt: '2026-01-01T00:00:00Z' },
        { id: 's2', role: 1, content: '我说', createdAt: '2026-01-01T00:00:01Z' }]);
    }
    return json({});
  });
}

const Probe = () => <output data-testid="path">{useLocation().pathname}</output>;
const path = () => screen.getByTestId('path').textContent;
const open = async (at: string) => {
  const view = render(<MemoryRouter initialEntries={[at]}><App /><Probe /></MemoryRouter>);
  await act(async () => {});
  return view;
};
const click = async (el: Element) => { await act(async () => { fireEvent.click(el); }); };
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const dialog = () => screen.getByRole('dialog');
const inDialog = (name: string) => within(dialog()).getByRole('button', { name });
const type = async (el: Element, value: string) => { await act(async () => { fireEvent.change(el, { target: { value } }); }); };
const time = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const avatarOf = (el: Element | null) => el?.querySelector('img')?.getAttribute('data-avatar');
const defer = () => { let resolve!: (r: Response) => void; const promise = new Promise<Response>((r) => { resolve = r; }); return { promise, resolve }; };
const visible = () => act(async () => { switchTabs(); });
const fail = () => Promise.reject(new TypeError('offline'));

beforeEach(() => {
  localStorage.clear();
  setLang('zh', false);
  accounts = { u1: account('u1'), u2: account('u2', { nickname: '别人' }) };
  habit = '喜欢早起';
  intercept = () => undefined;
  fetchMock.mockReset();
  resetSession();
  server();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('设置页', () => {
  it('从导航栏进设置再回主页；显示余额和说明，没有语音、日历权限', async () => {
    signIn();
    await open('/');
    await click(screen.getByRole('link', { name: '设置' }));
    expect(path()).toBe('/settings');
    expect(screen.getByText('128 点')).toBeTruthy();
    expect(screen.getByRole('link', { name: /128 点/ }).getAttribute('href')).toBe('/billing');
    expect(document.body.textContent).not.toContain('手机 App');
    expect(document.body.textContent).not.toMatch(/语音|日历权限/);
    expect(screen.getByRole('link', { name: '用户协议' }).getAttribute('href')).toBe('https://curryxu.com/legal/terms');
    expect(screen.getByRole('link', { name: '隐私政策' }).getAttribute('href')).toBe('https://curryxu.com/legal/privacy');
    await click(screen.getByRole('link', { name: '聊天' }));
    expect(path()).toBe('/');
  });
  it('Scenario 看得出能充值：点数那一行带「充值」，换成英文是「Top up」', async () => {
    signIn();
    await open('/settings');
    const row = screen.getByRole('link', { name: /128 点/ });
    expect(row.textContent).toContain('充值');
    await type(screen.getByLabelText('语言'), 'en');
    expect(row.textContent).toContain('Top up');
    expect(row.getAttribute('href')).toBe('/billing');
  });
  it('Scenario 换成英文：标签页的标题跟着变', async () => {
    signIn();
    await open('/settings');
    expect(document.title).toBe('我的秘书');
    await type(screen.getByLabelText('语言'), 'en');
    expect(document.title).toBe('mysecretary');
  });
  it('昵称为空时显示「用户」', async () => {
    accounts.u1.nickname = null;
    signIn();
    await open('/settings');
    expect(button(/^用户 ✎/)).toBeTruthy();
  });
  it('改昵称：设置页更新；聊天草稿还在，不重新问候', async () => {
    signIn();
    await open('/');
    await type(screen.getByRole('textbox'), '没发出去');
    await click(screen.getByRole('link', { name: '设置' }));
    await click(button(/阿明/));
    await type(within(dialog()).getByRole('textbox'), '  小红 ');
    await click(inDialog('保存'));
    expect(patches()).toEqual([{ nickname: '小红' }]);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(button(/^小红 ✎/)).toBeTruthy();
    await click(screen.getByRole('link', { name: '聊天' }));
    expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('没发出去');
  });
  it.each([['   ', '请输入名字'], ['字'.repeat(21), '名字最多 20 个字符'], ['a\tb', '名字不能包含换行']])(
    '秘书名字不合格 %j：说明原因、不发请求', async (value, message) => {
      signIn();
      await open('/settings');
      await click(button(/秘书名字/));
      await type(within(dialog()).getByRole('textbox'), value);
      await click(inDialog('保存'));
      expect(within(dialog()).getByRole('alert').textContent).toBe(message);
      expect(patches()).toEqual([]);
    });
  it('秘书名字保存失败：留在对话框，原值不变', async () => {
    intercept = (url) => (url === '/api/users/me/settings' ? fail() : undefined);
    signIn();
    await open('/settings');
    await click(button(/秘书名字/));
    await type(within(dialog()).getByRole('textbox'), '阿福');
    await click(inDialog('保存'));
    expect(within(dialog()).getByRole('alert').textContent).toBe('保存失败，请稍后重试');
    await click(inDialog('取消'));
    expect(button(/秘书名字/).textContent).toContain('小白');
  });
  it('时间显示到分；改完立即保存；空值不发请求', async () => {
    signIn();
    await open('/settings');
    expect(time('晨间问候').value).toBe('23:59');
    await type(time('晨间问候'), '');
    expect(patches()).toEqual([]);
    await act(async () => { fireEvent.blur(time('晨间问候')); });
    expect(time('晨间问候').value).toBe('23:59');
    await type(time('睡眠开始'), '22:30');
    expect(patches()).toEqual([{ sleepStartTime: '22:30' }]);
    expect(time('睡眠开始').value).toBe('22:30');
  });
  it('时间保存失败：提示并恢复原值', async () => {
    intercept = (url) => (url === '/api/users/me/settings' ? fail() : undefined);
    signIn();
    await open('/settings');
    await type(time('晨间问候'), '06:00');
    expect(time('晨间问候').value).toBe('23:59');
    expect(screen.getByRole('alert').textContent).toBe('保存失败，请稍后重试');
  });
  it('连续改两次：按顺序发，前一个没回来不发后一个，最后停在后一个', async () => {
    const first = defer();
    let n = 0;
    intercept = (url) => (url === '/api/users/me/settings' && n++ === 0 ? first.promise : undefined);
    signIn();
    await open('/settings');
    await type(time('工作开始'), '08:00');
    await type(time('工作开始'), '08:30');
    expect(patches()).toHaveLength(1);
    expect(time('工作开始').value).toBe('08:30');
    await act(async () => first.resolve(json({ success: true, user: { ...accounts.u1, workStartTime: '08:00' } })));
    expect(patches()).toHaveLength(2);
    expect(time('工作开始').value).toBe('08:30');
  });
  it('语言立即生效并写回账号', async () => {
    signIn();
    await open('/settings');
    await type(screen.getByRole('combobox'), 'en');
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeTruthy();
    expect(patches()).toEqual([{ accountLanguage: 'en' }]);
  });
  it('习惯：查看，清除前确认，清除后说明没有记住', async () => {
    signIn();
    await open('/settings');
    await click(button(/助手记住的习惯/));
    expect(within(dialog()).getByText('喜欢早起')).toBeTruthy();
    await click(inDialog('清除'));
    expect(calls('/api/users/me/habit', 'DELETE')).toHaveLength(0);
    await click(inDialog('清除'));
    expect(calls('/api/users/me/habit', 'DELETE')).toHaveLength(1);
    expect(screen.getByText('已清除助手记住的习惯')).toBeTruthy();
    await click(button(/助手记住的习惯/));
    expect(within(dialog()).getByText(/还没有记住你的习惯/)).toBeTruthy();
  });
  it('习惯清除失败：保留内容并提示', async () => {
    intercept = (url, method) => (url === '/api/users/me/habit' && method === 'DELETE' ? fail() : undefined);
    signIn();
    await open('/settings');
    await click(button(/助手记住的习惯/));
    await click(inDialog('清除'));
    await click(inDialog('清除'));
    expect(within(dialog()).getByRole('alert').textContent).toBe('清除失败，请稍后重试');
    expect(within(dialog()).getByText('喜欢早起')).toBeTruthy();
  });
  it('注销：取消不发请求', async () => {
    signIn();
    await open('/settings');
    await click(button('注销账户'));
    // 主人定稿的文字，逐字核对（英文和手机一字不差，由 sharedtexts.test.ts 核对）
    expect(dialog().textContent).toContain('注销后账户立即停用，聊天记录、任务和日历数据将被清除，您在博客的点赞、收藏和评论也会删除。您是博客作者的话，文章和图片也会全部删除；想保留文章，请先在博客退出写作。您上架到插件市场的插件也会停用，已经装了的人不能再使用。此操作不可逆。充值订单和点数流水会匿名保留。确认注销吗？');
    await click(inDialog('取消'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(calls('/api/users/me', 'DELETE')).toHaveLength(0);
  });
  it('注销确认：调登录服务，回登录页', async () => {
    signIn();
    await open('/settings');
    await click(button('注销账户'));
    sessionStorage.setItem('pluginDraft:u1:new', '{}');
    sessionStorage.setItem('topup:u1', '{"no":"ap1web","returned":false}');
    await click(inDialog('确认注销'));
    expect(sessionStorage.getItem('pluginDraft:u1:new'), '没保存的插件不留给下一个人').toBeNull();
    expect(sessionStorage.getItem('topup:u1'), '去付过的那一单也不留').toBeNull();
    expect(calls(`${LOGIN}/auth/account/delete`, 'POST')).toHaveLength(1);
    expect(gone[0]).toContain('https://curryxu.com/login?next=');
  });
  it('Scenario 登录已失效时注销：先说清楚账号还没有注销，点「去登录」才去登录页；取消就留在这里', async () => {
    intercept = (url) => (url === `${LOGIN}/auth/account/delete` ? Promise.resolve(json({}, 401)) : undefined);
    signIn();
    await open('/settings');
    for (const answer of ['取消', '去登录']) {
      await click(button('注销账户'));
      await click(inDialog('确认注销'));
      expect(gone).toHaveLength(0);
      expect(dialog().textContent).toContain('登录已失效');
      expect(dialog().textContent).toContain('账户还没有注销');
      await click(inDialog(answer));
    }
    expect(gone).toHaveLength(1);
    expect(calls(`${LOGIN}/auth/account/delete`, 'POST')).toHaveLength(2);
  });
  it('注销失败：提示并保持登录', async () => {
    intercept = (url) => (url === `${LOGIN}/auth/account/delete` ? fail() : undefined);
    signIn();
    await open('/settings');
    await click(button('注销账户'));
    await click(inDialog('确认注销'));
    expect(screen.getByRole('alert').textContent).toBe('注销失败，请稍后重试');
    expect(path()).toBe('/settings');
    expect(gone).toHaveLength(0);
  });
  it('退出：确认后调登录服务退出，回登录页', async () => {
    signIn();
    await open('/settings');
    await click(button('退出登录'));
    expect(gone).toHaveLength(0);
    await click(inDialog('退出'));
    expect(calls(`${LOGIN}/auth/logout`, 'POST')).toHaveLength(1);
    expect(gone).toHaveLength(1);
  });
  it('测试账户没有注销', async () => {
    accounts.u1.isTestAccount = true;
    signIn();
    await open('/settings');
    expect(screen.queryByRole('button', { name: '注销账户' })).toBeNull();
  });
});

describe('头像', () => {
  it('20 个秘书头像和 12 个用户头像，各有图片和中英文名', () => {
    expect(AI_AVATARS).toHaveLength(20);
    expect(USER_AVATARS).toHaveLength(12);
    for (const a of [...AI_AVATARS, ...USER_AVATARS]) expect(a.src && a.zh && a.en, a.id).toBeTruthy();
  });
  it('没选过显示默认；气泡两侧和导航栏都有头像', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('min-width'), addEventListener() {}, removeEventListener() {} }));
    signIn();
    const { container } = await open('/');
    expect(avatarOf(container.querySelector('.appnav'))).toBe('suit_1');
    expect(avatarOf(screen.getByText('回复').closest('.msg'))).toBe('suit_1');
    expect(avatarOf(screen.getByText('我说').closest('.msg'))).toBe('owner_1');
  });
  it('确认后才保存；刷新后聊天里仍是这个头像', async () => {
    signIn();
    await open('/settings');
    await click(button(/秘书头像/));
    await click(within(dialog()).getByRole('radio', { name: '线条·圆框' }));
    await click(inDialog('取消'));
    expect(patches()).toEqual([]);
    await click(button(/秘书头像/));
    expect(within(dialog()).getAllByRole('radio')).toHaveLength(20);
    await click(within(dialog()).getByRole('radio', { name: '线条·圆框' }));
    await click(inDialog('确认'));
    expect(patches()).toEqual([{ assistantAvatar: 'line_1' }]);
    cleanup();
    await open('/');
    expect(avatarOf(screen.getByText('回复').closest('.msg'))).toBe('line_1');
  });
  it('保存失败：提示并保留原头像', async () => {
    intercept = (url) => (url === '/api/users/me/settings' ? fail() : undefined);
    signIn();
    await open('/settings');
    await click(button('更换我的头像'));
    await click(within(dialog()).getByRole('radio', { name: '墨镜' }));
    await click(inDialog('确认'));
    expect(screen.getByRole('alert').textContent).toBe('保存失败，请稍后重试');
    expect(avatarOf(button('更换我的头像'))).toBe('owner_1');
  });
  it('标签页重新可见时取手机上的新选择', async () => {
    signIn();
    await open('/settings');
    accounts.u1.userAvatar = 'owner_9';
    await visible();
    expect(avatarOf(button('更换我的头像'))).toBe('owner_9');
  });
  it('晚到的旧资料不覆盖刚保存的值', async () => {
    signIn();
    await open('/settings');
    const stale = { ...accounts.u1 };
    const slow = defer();
    intercept = (url, method) => (url === '/api/users/me' && method === 'GET' ? slow.promise : undefined);
    await visible();
    await type(time('工作结束'), '19:00');
    await act(async () => slow.resolve(json(stale)));
    expect(time('工作结束').value).toBe('19:00');
  });
  it('换账号后，上一个账号晚到的资料和保存结果都不串进来', async () => {
    signIn();
    await open('/settings');
    const get = defer();
    const patch = defer();
    let held = false;
    intercept = (url, method) => {
      if (url === '/api/users/me/settings') return patch.promise;
      if (url === '/api/users/me' && method === 'GET' && !held) { held = true; return get.promise; }
      return undefined;
    };
    await visible();
    await type(time('工作结束'), '19:00');
    await act(async () => {
      cookie.user = 'u2';
      switchTabs();
    });
    await act(async () => {
      get.resolve(json(accounts.u1));
      patch.resolve(json({ success: true, user: { ...accounts.u1, workEndTime: '19:00' } }));
    });
    await click(screen.getByRole('link', { name: '设置' }));
    expect(button(/^别人 ✎/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^阿明 ✎/ })).toBeNull();
  });
});

describe('首次进入的引导', () => {
  beforeEach(() => { accounts.u1.needsOnboarding = true; signIn(); });
  it('先进引导，两步默认值同手机端，完成后带上完成标记保存并进主页，不问时区', async () => {
    await open('/');
    expect(path()).toBe('/onboarding');
    expect([time('晨间问候').value, time('晚间总结').value]).toEqual(['07:00', '21:00']);
    expect(patches()).toEqual([]);
    await click(button('下一步'));
    expect(['睡眠开始', '睡眠结束', '工作开始', '工作结束'].map((l) => time(l).value)).toEqual(['23:00', '07:00', '09:00', '18:00']);
    await click(button('完成设置'));
    expect(patches()).toEqual([{
      morningGreetingTime: '07:00', nightSummaryTime: '21:00', sleepStartTime: '23:00', sleepEndTime: '07:00',
      workStartTime: '09:00', workEndTime: '18:00', onboardingCompleted: true,
    }]);
    expect(path()).toBe('/');
  });
  it('保存失败：提示并停留', async () => {
    intercept = (url) => (url === '/api/users/me/settings' ? fail() : undefined);
    await open('/');
    await click(button('下一步'));
    await click(button('完成设置'));
    expect(path()).toBe('/onboarding');
    expect(screen.getByRole('alert').textContent).toBe('保存失败，请稍后重试');
  });
});
