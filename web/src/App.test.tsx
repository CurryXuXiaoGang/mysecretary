import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import { App } from './App';
import { getLang, setLang } from './i18n';
import { cookie, gone, LOGIN, resetSession, signIn, subOf, switchTabs } from './testSession';
import { MemoryRouter } from './testRouter';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const fetchMock = vi.fn();
let needsOnboarding = false;

function server() {
  fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
    if (url === `${LOGIN}/auth/refresh`) return json({}, 401);
    if (cookie.user === null) return json({}, 401);
    if (url === '/api/users/me') {
      return json({ id: subOf(init), language: getLang(), needsOnboarding, isTestAccount: subOf(init) === 't1', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
    }
    if (url === '/api/tasks/123') return json({ id: '123', level: 4, title: '写周报', status: 1, periodStart: '2026-01-01', periodEnd: '2026-01-01' });
    return json({});
  });
}

const Probe = () => <output data-testid="path">{useLocation().pathname}</output>;
const path = () => screen.getByTestId('path').textContent;
const open = (at: string) => render(<MemoryRouter initialEntries={[at]}><App /><Probe /></MemoryRouter>);

describe('App', () => {
  beforeEach(() => {
    localStorage.clear();
    setLang('zh', false);
    needsOnboarding = false;
    resetSession();
    fetchMock.mockReset();
    server();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  });
  afterEach(cleanup);

  it('没登录：续期一次被拒后去登录服务的登录页，带回原地址', async () => {
    open('/task/123');
    await waitFor(() => expect(gone).toHaveLength(1));
    expect(gone[0]).toBe(`https://curryxu.com/login?next=${encodeURIComponent(window.location.href)}`);
  });
  it('已登录：任务详情保持地址；旧的 /login 地址回主页', async () => {
    signIn();
    open('/task/123');
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/tasks/123', expect.anything()));
    expect(path()).toBe('/task/123');
    cleanup();
    open('/login');
    await waitFor(() => expect(path()).toBe('/'));
    expect(gone).toHaveLength(0);
  });
  it.each([
    ['电脑上是文字', 'zh', true, 'curryxu.com'],
    ['手机浏览器上是图标', 'zh', false, 'curryxu.com 主页'],
    ['手机浏览器上的图标有英文读屏名', 'en', false, 'curryxu.com home page'],
  ] as const)('顶栏能回 curryxu.com 主页，%s，在当前标签页打开', async (_, lang, wide, name) => {
    setLang(lang, false);
    vi.stubGlobal('matchMedia', () => ({ matches: wide, addEventListener() {}, removeEventListener() {} }));
    signIn();
    open('/');
    const plugins = await screen.findByRole('link', { name: lang === 'zh' ? '插件' : 'Plugins' });
    const home = screen.getByRole('link', { name });
    expect(home.getAttribute('href')).toBe('https://curryxu.com');
    expect(home.hasAttribute('target')).toBe(false);
    expect(home.textContent).toBe(wide ? 'curryxu.com' : '');
    expect(home.querySelector('svg') !== null).toBe(!wide);
    expect(home.nextElementSibling).toBe(plugins);
  });
  it('还没做过基础设置先进引导页', async () => {
    needsOnboarding = true;
    signIn();
    open('/');
    await waitFor(() => expect(path()).toBe('/onboarding'));
  });
  it('续期成功后仍是 401：显示错误，不去登录页', async () => {
    fetchMock.mockImplementation(async (url: string) =>
      (url === `${LOGIN}/auth/refresh` ? json({}) : json({ message: 'token 无效或已过期' }, 401)));
    open('/');
    await waitFor(() => expect(screen.getByRole('button', { name: '重试' })).toBeTruthy());
    expect(gone).toHaveLength(0);
  });
  it('登录服务不可用（503）：显示错误和重试，不去登录页', async () => {
    fetchMock.mockImplementation(async () => json({ message: '登录服务暂时不可用，请稍后重试' }, 503));
    open('/');
    await waitFor(() => expect(screen.getByRole('button', { name: '重试' })).toBeTruthy());
    expect(gone).toHaveLength(0);
  });
  it('在登录页换了账号后回到本页：整页按新账号重读', async () => {
    signIn();
    open('/');
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/users/me', expect.anything()));
    await act(async () => {});
    signIn('u2');
    await act(async () => { switchTabs(); });
    await waitFor(() => expect(fetchMock.mock.calls.filter((c) => c[0] === '/api/users/me').length).toBeGreaterThanOrEqual(3));
  });
  describe('按后退回来，浏览器原样恢复了页面', () => {
    const restored = async (persisted = true) => {
      await act(async () => { window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted })); });
      await act(async () => {});
    };
    const loads = () => fetchMock.mock.calls.filter((c) => c[0] === '/api/users/me').length;
    beforeEach(async () => {
      signIn();
      open('/task/123');
      await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/tasks/123', expect.anything()));
      await act(async () => {});
    });

    it('离开期间在登录页换了账户：换成那个账户的主页', async () => {
      signIn('u2');
      await restored();
      await waitFor(() => expect(path()).toBe('/'));
    });
    it('账户没变：停在原处', async () => {
      await restored();
      expect(path()).toBe('/task/123');
    });
    it('离开期间退出了：去登录页', async () => {
      cookie.user = null;
      await restored();
      await waitFor(() => expect(gone).toHaveLength(1));
    });
    it('登录过期去了登录页，登录回来以后一路后退到这一页：接着能用，不停在「加载中」', async () => {
      cookie.user = null;
      await restored();
      await waitFor(() => expect(gone).toHaveLength(1));
      expect(document.body.textContent).toContain('加载中');
      signIn();
      await restored();
      await waitFor(() => expect(document.body.textContent).toContain('任务详情'));
      expect(path()).toBe('/task/123');
    });
    it('正常加载不是恢复，不核对', async () => {
      const before = loads();
      await restored(false);
      expect(loads()).toBe(before);
    });
  });
});
