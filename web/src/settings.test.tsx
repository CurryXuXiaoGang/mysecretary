import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { App } from './App';
import { tokens } from './api';
import { AI_AVATARS, USER_AVATARS } from './avatar';
import { setLang } from './i18n';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const jwt = (sub: string) => `h.${btoa(JSON.stringify({ sub })).replace(/=+$/, '')}.s`;
const sub = () => JSON.parse(atob(localStorage.getItem('access')!.split('.')[1])).sub as string;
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
    const special = intercept(url, method, body);
    if (special) return special;
    if (url === '/api/users/me' && method === 'DELETE') return json({ success: true });
    if (url === '/api/users/me') return json(accounts[sub()]);
    if (url === '/api/users/me/settings') return json({ success: true, user: Object.assign(accounts[sub()], body) });
    if (url === '/api/users/me/habit' && method === 'DELETE') { habit = ''; return json({ success: true }); }
    if (url === '/api/users/me/habit') return json({ habit });
    if (url === '/api/billing/quota') return json({ balance: 128, estimatedReplies: 64 });
    if (url === '/api/legal/version') return json({ termsVersion: 'v2' });
    if (url === '/api/auth/register' || url === '/api/auth/login') {
      return json({ accessToken: jwt('u1'), refreshToken: 'r', user: accounts.u1 });
    }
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
const signIn = (id = 'u1') => { tokens.save(jwt(id), 'r'); localStorage.setItem(`terms:${id}`, 'v2'); };
const click = async (el: Element) => { await act(async () => { fireEvent.click(el); }); };
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const dialog = () => screen.getByRole('dialog');
const inDialog = (name: string) => within(dialog()).getByRole('button', { name });
const type = async (el: Element, value: string) => { await act(async () => { fireEvent.change(el, { target: { value } }); }); };
const time = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const avatarOf = (el: Element | null) => el?.querySelector('img')?.getAttribute('data-avatar');
const defer = () => { let resolve!: (r: Response) => void; const promise = new Promise<Response>((r) => { resolve = r; }); return { promise, resolve }; };
const visible = () => act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
const fail = () => Promise.reject(new TypeError('offline'));

beforeEach(() => {
  localStorage.clear();
  setLang('zh', false);
  accounts = { u1: account('u1'), u2: account('u2', { nickname: '别人' }) };
  habit = '喜欢早起';
  intercept = () => undefined;
  fetchMock.mockReset();
  server();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('设置页', () => {
  it('点昵称进设置，返回回主页；显示余额和说明，没有语音、插件、日历权限', async () => {
    signIn();
    await open('/');
    await click(screen.getByRole('link', { name: '阿明' }));
    expect(path()).toBe('/settings');
    expect(screen.getByText('128 点')).toBeTruthy();
    expect(screen.getByText('充值请用手机 App')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/语音|插件|日历权限|意见反馈|关于我们/);
    expect(screen.getByRole('link', { name: '用户协议' }).getAttribute('href')).toBe('/legal/terms');
    expect(screen.getByRole('link', { name: '隐私政策' }).getAttribute('href')).toBe('/legal/privacy');
    await click(screen.getByRole('link', { name: '返回' }));
    expect(path()).toBe('/');
  });
  it('昵称为空时顶栏显示「用户」', async () => {
    accounts.u1.nickname = null;
    signIn();
    await open('/');
    expect(screen.getByRole('link', { name: '用户' })).toBeTruthy();
  });
  it('改昵称：设置页和主页顶栏都更新；聊天草稿还在，不重新问候', async () => {
    signIn();
    await open('/');
    await type(screen.getByRole('textbox'), '没发出去');
    await click(screen.getByRole('link', { name: '阿明' }));
    await click(button(/阿明/));
    await type(within(dialog()).getByRole('textbox'), '  小红 ');
    await click(inDialog('保存'));
    expect(patches()).toEqual([{ nickname: '小红' }]);
    expect(screen.queryByRole('dialog')).toBeNull();
    await click(screen.getByRole('link', { name: '返回' }));
    expect(screen.getByRole('link', { name: '小红' })).toBeTruthy();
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
    expect(patches()).toEqual([{ language: 'en' }]);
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
    expect(dialog().textContent).toContain('不可逆');
    expect(dialog().textContent).toContain('匿名保留');
    await click(inDialog('取消'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(calls('/api/users/me', 'DELETE')).toHaveLength(0);
  });
  it('注销确认：清掉登录信息回登录页', async () => {
    signIn();
    await open('/settings');
    await click(button('注销账户'));
    await click(inDialog('确认注销'));
    expect(calls('/api/users/me', 'DELETE')).toHaveLength(1);
    expect(path()).toBe('/login');
    expect(tokens.has()).toBe(false);
  });
  it('注销失败：提示并保持登录', async () => {
    intercept = (url, method) => (url === '/api/users/me' && method === 'DELETE' ? fail() : undefined);
    signIn();
    await open('/settings');
    await click(button('注销账户'));
    await click(inDialog('确认注销'));
    expect(screen.getByRole('alert').textContent).toBe('注销失败，请稍后重试');
    expect(path()).toBe('/settings');
    expect(tokens.has()).toBe(true);
  });
  it('退出：确认后回登录页', async () => {
    signIn();
    await open('/settings');
    await click(button('退出登录'));
    expect(tokens.has()).toBe(true);
    await click(inDialog('退出'));
    expect(path()).toBe('/login');
    expect(tokens.has()).toBe(false);
    expect(calls('/api/auth/logout', 'POST')).toHaveLength(1);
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
  it('没选过显示默认；气泡两侧和顶栏都有头像', async () => {
    signIn();
    const { container } = await open('/');
    expect(avatarOf(container.querySelector('header'))).toBe('suit_1');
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
    localStorage.setItem('terms:u2', 'v2');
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
      tokens.save(jwt('u2'), 's');
      window.dispatchEvent(new StorageEvent('storage', { key: 'access' }));
    });
    await act(async () => {
      get.resolve(json(accounts.u1));
      patch.resolve(json({ success: true, user: { ...accounts.u1, workEndTime: '19:00' } }));
    });
    expect(screen.getByRole('link', { name: '别人' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: '阿明' })).toBeNull();
  });
});

describe('注册后引导', () => {
  const register = async () => {
    await open('/register');
    await click(screen.getByRole('checkbox'));
    await type(screen.getByLabelText('邮箱'), 'a@b.co');
    await type(screen.getByLabelText('邮箱验证码'), '123456');
    await type(screen.getByLabelText('昵称'), '小明');
    await type(screen.getByLabelText('密码'), 'abcd1234');
    await click(button('注册并登录'));
  };
  it('注册后进引导，两步默认值同手机端，完成后保存并进主页，不问时区', async () => {
    await register();
    expect(path()).toBe('/onboarding');
    expect([time('晨间问候').value, time('晚间总结').value]).toEqual(['07:00', '21:00']);
    expect(patches()).toEqual([]);
    await click(button('下一步'));
    expect(['睡眠开始', '睡眠结束', '工作开始', '工作结束'].map((l) => time(l).value)).toEqual(['23:00', '07:00', '09:00', '18:00']);
    await click(button('完成设置'));
    expect(patches()).toEqual([{
      morningGreetingTime: '07:00', nightSummaryTime: '21:00', sleepStartTime: '23:00', sleepEndTime: '07:00',
      workStartTime: '09:00', workEndTime: '18:00',
    }]);
    expect(path()).toBe('/');
  });
  it('保存失败：提示并停留', async () => {
    intercept = (url) => (url === '/api/users/me/settings' ? fail() : undefined);
    await register();
    await click(button('下一步'));
    await click(button('完成设置'));
    expect(path()).toBe('/onboarding');
    expect(screen.getByRole('alert').textContent).toBe('保存失败，请稍后重试');
  });
  it('协议版本没记上：确认后仍进引导', async () => {
    intercept = (url) => (url === '/api/legal/agree' && !localStorage.getItem('tried') ? (localStorage.setItem('tried', '1'), fail()) : undefined);
    await register();
    expect(path()).toBe('/legal/reconfirm');
    await click(screen.getByRole('checkbox'));
    await click(button('确认并继续'));
    await waitFor(() => expect(path()).toBe('/onboarding'));
  });
  it('登录不进引导', async () => {
    localStorage.setItem('terms:u1', 'v2');
    await open('/login');
    await type(screen.getByLabelText('邮箱'), 'a@b.co');
    await type(screen.getByLabelText('密码'), 'abcd1234');
    await click(button('登录'));
    expect(path()).toBe('/');
  });
});
