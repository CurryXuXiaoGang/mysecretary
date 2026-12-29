import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { App } from './App';
import { getLang, hasExplicitLang, setLang } from './i18n';
import { cookie, gone, LOGIN, resetSession, signIn, subOf } from './testSession';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const fetchMock = vi.fn();
const patches = () => fetchMock.mock.calls.filter((c) => c[1]?.method === 'PATCH').map((c) => JSON.parse(c[1].body));

type Account = Record<string, unknown>;
let accounts: Record<string, Account>;
// 返回 undefined 时走默认处理
let intercept: (url: string, method: string) => Promise<Response> | undefined;

const account = (id: string, extra: Account = {}): Account => ({
  id, nickname: '阿明', assistantName: '小白', assistantAvatar: null, userAvatar: null, language: 'zh', languageRev: 0,
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, morningGreetingTime: '23:59:00', nightSummaryTime: '23:59:00',
  sleepStartTime: '23:00', sleepEndTime: '07:00', workStartTime: '09:00', workEndTime: '18:00',
  isTestAccount: false, canUseTestAccount: false, ...extra,
});

// 账号语言写成功后的样子
const saved = (language: string, languageRev: number) =>
  json({ success: true, user: { ...accounts.u1, language, languageRev } });

function server() {
  fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const special = intercept(url, method);
    if (special) return special;
    if (url === '/api/users/me') return json(accounts[subOf(init)]);
    if (url === '/api/users/me/settings') {
      const { accountLanguage, ...rest } = JSON.parse(init.body as string);
      const me = accounts[subOf(init)];
      Object.assign(me, rest);
      if (accountLanguage) Object.assign(me, { language: accountLanguage, languageRev: (me.languageRev as number) + 1 });
      return json({ success: true, user: me });
    }
    if (url === '/api/billing/quota') return json({ balance: 1 });
    if (url === '/api/plugins') return json([]);
    if (url.startsWith('/api/chat/messages')) return json([]);
    return json({});
  });
}

const open = async (at = '/settings') => {
  render(<MemoryRouter initialEntries={[at]}><App /></MemoryRouter>);
  await act(async () => {});
};
// 切走再切回来：只有走开过，App 才算"回来了"（见 comeback.ts）
const visible = () => act(async () => {
  window.dispatchEvent(new Event('blur'));
  window.dispatchEvent(new Event('focus'));
});
const change = async (el: Element, value: string) => { await act(async () => { fireEvent.change(el, { target: { value } }); }); };
const choose = (value: string) => change(screen.getByRole('combobox'), value);
const click = async (name: string) => { await act(async () => { fireEvent.click(screen.getByRole('button', { name })); }); };
const heading = () => screen.getByRole('heading', { level: 2 }).textContent;
const defer = () => { let resolve!: (r: Response) => void; const promise = new Promise<Response>((r) => { resolve = r; }); return { promise, resolve }; };
const fail = () => Promise.reject(new TypeError('offline'));

beforeEach(() => {
  localStorage.clear();
  setLang('zh', false);
  accounts = { u1: account('u1'), u2: account('u2') };
  intercept = () => undefined;
  fetchMock.mockReset();
  resetSession();
  server();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('取到资料时应用账号语言', () => {
  it('账号选过的盖过本机记着的，记到本机，不发写请求', async () => {
    setLang('zh', true);
    Object.assign(accounts.u1, { language: 'en', languageRev: 1 });
    signIn();
    await open();
    expect(heading()).toBe('Settings');
    expect(localStorage.getItem('lang')).toBe('en');
    expect(patches()).toEqual([]);
  });
  it('账号没选过：沿用本机的选择，启动不发语言写请求', async () => {
    setLang('en', true);
    signIn();
    await open();
    expect(heading()).toBe('Settings');
    expect(patches()).toEqual([]);
  });
  it('账号没选过、本机也没选过：用秘书记录的，不记为本机选择', async () => {
    accounts.u1.language = 'en';
    signIn();
    await open();
    expect(heading()).toBe('Settings');
    expect(hasExplicitLang()).toBe(false);
    expect(patches()).toEqual([]);
  });
  it('浏览器里存不下了：照样打得开、用账号的语言，在这里换语言也马上生效', async () => {
    Object.assign(accounts.u1, { language: 'en', languageRev: 1 });
    signIn();
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('', 'QuotaExceededError'); });
    await open();
    const opened = document.querySelector('h2')?.textContent;
    if (opened) await choose('zh');
    full.mockRestore();
    expect([opened, document.querySelector('h2')?.textContent]).toEqual(['Settings', '设置']);
  });
  it('标签页切回来时跟上在主页的选择', async () => {
    signIn();
    await open();
    Object.assign(accounts.u1, { language: 'en', languageRev: 1 });
    await visible();
    expect(heading()).toBe('Settings');
  });
  it('切回来发现语言换了：再取一次（默认秘书名随请求语言变），只多取一次', async () => {
    signIn();
    await open();
    const reads = () => fetchMock.mock.calls.filter((c) => c[0] === '/api/users/me').length;
    const before = reads();
    Object.assign(accounts.u1, { language: 'en', languageRev: 1 });
    await visible();
    expect(getLang()).toBe('en');
    expect(reads() - before).toBe(2);
    await visible();
    expect(reads() - before).toBe(3);
    expect(patches()).toEqual([]);
  });

  it('比见过的次数小的资料是旧的', async () => {
    Object.assign(accounts.u1, { language: 'en', languageRev: 3 });
    signIn();
    await open();
    Object.assign(accounts.u1, { language: 'zh', languageRev: 2 });
    await visible();
    expect(getLang()).toBe('en');
  });
  it('见过的次数按账户隔离', async () => {
    Object.assign(accounts.u1, { language: 'en', languageRev: 3 });
    Object.assign(accounts.u2, { language: 'zh', languageRev: 1 });
    signIn();
    await open();
    cookie.user = 'u2';
    await visible();
    expect(getLang()).toBe('zh');
  });
});

describe('在设置页换语言', () => {
  it('立即生效，写进账号', async () => {
    signIn();
    await open();
    await choose('en');
    expect(heading()).toBe('Settings');
    expect(patches()).toEqual([{ accountLanguage: 'en' }]);
  });
  it('保存结果里的次数记下来，之后更旧的资料不改回去', async () => {
    intercept = (url) => (url === '/api/users/me/settings' ? Promise.resolve(saved('en', 5)) : undefined);
    signIn();
    await open();
    await choose('en');
    Object.assign(accounts.u1, { language: 'zh', languageRev: 4 });
    await visible();
    expect(getLang()).toBe('en');
  });
  it('保存失败：保持刚选的、不补写，下次取到资料时以账号为准', async () => {
    Object.assign(accounts.u1, { language: 'zh', languageRev: 1 });
    intercept = (url) => (url === '/api/users/me/settings' ? fail() : undefined);
    signIn();
    await open();
    await choose('en');
    expect(heading()).toBe('Settings');
    expect(patches()).toHaveLength(1);
    await visible();
    expect(heading()).toBe('设置');
    expect(patches()).toHaveLength(1);
  });
  it('保存进行中返回的资料不把刚选的改回去', async () => {
    Object.assign(accounts.u1, { language: 'zh', languageRev: 1 });
    const patch = defer();
    intercept = (url) => (url === '/api/users/me/settings' ? patch.promise : undefined);
    signIn();
    await open();
    await choose('en');
    await visible();
    expect(getLang()).toBe('en');
    await act(async () => patch.resolve(saved('en', 2)));
    expect(getLang()).toBe('en');
  });
  it('排在别的保存后面还没发出时，返回的资料也不改回去', async () => {
    Object.assign(accounts.u1, { language: 'zh', languageRev: 1 });
    intercept = (url) => (url === '/api/users/me/settings' ? new Promise(() => {}) : undefined);
    signIn();
    await open();
    await change(screen.getByLabelText('工作结束'), '19:00');
    await choose('en');
    await visible();
    expect(getLang()).toBe('en');
  });
  it('保存进行中发出、保存失败后才返回的资料不改回去', async () => {
    Object.assign(accounts.u1, { language: 'zh', languageRev: 1 });
    const patch = defer();
    const get = defer();
    let slow = false;
    intercept = (url, method) => {
      if (url === '/api/users/me/settings') return patch.promise;
      if (url === '/api/users/me' && method === 'GET' && slow) return get.promise;
      return undefined;
    };
    signIn();
    await open();
    await choose('en');
    slow = true;
    await visible();
    await act(async () => patch.resolve(json({}, 500)));
    await act(async () => get.resolve(json(accounts.u1)));
    expect(getLang()).toBe('en');
  });
  it('上一个账户迟到的保存结果不落到新账户', async () => {
    Object.assign(accounts.u2, { language: 'zh', languageRev: 1 });
    const patch = defer();
    intercept = (url) => (url === '/api/users/me/settings' ? patch.promise : undefined);
    signIn();
    await open();
    await choose('en');
    cookie.user = 'u2';
    await visible();
    expect(getLang()).toBe('zh');
    await act(async () => patch.resolve(saved('en', 9)));
    expect(getLang()).toBe('zh');
    // 上一个账户的次数也没有记到新账户头上
    Object.assign(accounts.u2, { language: 'en', languageRev: 2 });
    await visible();
    expect(getLang()).toBe('en');
  });
});

describe('退出后沿用', () => {
  it('账号没选过、本机也没点过：退出时记住正在显示的语言', async () => {
    accounts.u1.language = 'en';
    signIn();
    await open();
    await click('Log out');
    // 确认框里的按钮和设置页那一行同名，取框里最后一个
    const confirm = screen.getByRole('dialog').querySelectorAll('button');
    await act(async () => { fireEvent.click(confirm[confirm.length - 1]); });
    expect(fetchMock.mock.calls.some((c) => c[0] === `${LOGIN}/auth/logout`)).toBe(true);
    expect(localStorage.getItem('lang')).toBe('en');
    expect(getLang()).toBe('en');
  });
  it('本来就没登录：不把浏览器语言固定下来', async () => {
    intercept = (url) => (url === '/api/users/me' || url === `${LOGIN}/auth/refresh` ? Promise.resolve(json({}, 401)) : undefined);
    await open();
    expect(gone).toHaveLength(1);
    expect(hasExplicitLang()).toBe(false);
  });
});
