import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { App } from './App';
import { tokens } from './api';
import { setLang } from './i18n';

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const jwt = (sub: string) => `h.${btoa(JSON.stringify({ sub })).replace(/=+$/, '')}.s`;
const fetchMock = vi.fn();
const calls = (url: string) => fetchMock.mock.calls.filter((c) => c[0] === url);

// /users/me 按当前令牌返回对应账号
function server() {
  fetchMock.mockImplementation(async (url: string) => {
    if (url === '/api/users/me') {
      const id = JSON.parse(atob(localStorage.getItem('access')!.split('.')[1])).sub;
      return json({ id, language: 'zh', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
    }
    if (url === '/api/legal/version') return json({ termsVersion: 'v2' });
    return json({});
  });
}

const Probe = () => <output data-testid="path">{useLocation().pathname}</output>;
const path = () => screen.getByTestId('path').textContent;
const open = (at: string) => render(<MemoryRouter initialEntries={[at]}><App /><Probe /></MemoryRouter>);
const otherTab = (change: () => void) => act(async () => {
  change();
  window.dispatchEvent(new StorageEvent('storage', { key: 'access' }));
});

describe('App', () => {
  beforeEach(() => {
    localStorage.clear();
    setLang('zh', false);
    fetchMock.mockReset();
    server();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(cleanup);

  it('未登录打开 / 去登录页', async () => {
    open('/');
    await waitFor(() => expect(path()).toBe('/login'));
    expect(screen.getByRole('button', { name: '登录' })).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('已登录打开 /login 回主页；任务详情刷新保持地址', async () => {
    tokens.save(jwt('u1'), 'r');
    localStorage.setItem('terms:u1', 'v2');
    open('/login');
    await waitFor(() => expect(path()).toBe('/'));
    cleanup();
    open('/task/123');
    await waitFor(() => expect(calls('/api/legal/version')).toHaveLength(2));
    await act(async () => {});
    expect(path()).toBe('/task/123');
  });
  it('协议版本旧了先去确认页，勾选确认后进主页', async () => {
    tokens.save(jwt('u1'), 'r');
    localStorage.setItem('terms:u1', 'v1');
    open('/task/123');
    await waitFor(() => expect(path()).toBe('/legal/reconfirm'));
    const submit = screen.getByRole('button', { name: '确认并继续' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(submit);
    await waitFor(() => expect(path()).toBe('/'));
    expect(localStorage.getItem('terms:u1')).toBe('v2');
  });
  it('注册：未勾选协议时获取验证码和提交都不发请求', async () => {
    open('/register');
    fireEvent.change(screen.getByLabelText('邮箱'), { target: { value: 'a@b.co' } });
    fireEvent.change(screen.getByLabelText('邮箱验证码'), { target: { value: '123456' } });
    fireEvent.change(screen.getByLabelText('昵称'), { target: { value: '小明' } });
    fireEvent.change(screen.getByLabelText('密码'), { target: { value: 'abcd1234' } });
    for (const name of ['获取验证码', '注册并登录']) {
      fireEvent.click(screen.getByRole('button', { name }));
      expect(screen.getByRole('alert').textContent).toBe('请先勾选同意《用户协议》和《隐私政策》');
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('别的标签页退出：回登录页', async () => {
    tokens.save(jwt('u1'), 'r');
    localStorage.setItem('terms:u1', 'v2');
    open('/');
    await waitFor(() => expect(calls('/api/legal/version')).toHaveLength(1));
    await act(async () => {});
    await otherTab(() => tokens.clear());
    await waitFor(() => expect(path()).toBe('/login'));
  });
  it('测试账户续期被拒：本页回到自己账户的主页', async () => {
    tokens.save(jwt('u1'), 'r');
    tokens.enterTest(jwt('t1'), 'tr', 'u1');
    localStorage.setItem('terms:u1', 'v2');
    localStorage.setItem('terms:t1', 'v2');
    const base = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (url: string, init) =>
      url === '/api/auth/refresh' || (url === '/api/users/me' && localStorage.getItem('access') === jwt('t1'))
        ? new Response('{}', { status: 401 })
        : base(url, init));
    open('/task/123');
    await waitFor(() => expect(calls('/api/legal/version')).toHaveLength(1));
    await waitFor(() => expect(path()).toBe('/'));
    expect(tokens.hasOwner()).toBe(false);
    expect(screen.queryByRole('button', { name: '重试' })).toBeNull();
    expect(screen.queryByRole('button', { name: '登录' })).toBeNull();
  });
  it('别的标签页换了账号：重新读取账号；同账号续期不重读', async () => {
    tokens.save(jwt('u1'), 'r');
    localStorage.setItem('terms:u1', 'v2');
    open('/');
    await waitFor(() => expect(calls('/api/legal/version')).toHaveLength(1));
    await act(async () => {});
    await otherTab(() => tokens.save(jwt('u1'), 'r2'));
    expect(calls('/api/users/me')).toHaveLength(1);
    await otherTab(() => tokens.save(jwt('u2'), 's'));
    // u2 在本浏览器没确认过协议
    await waitFor(() => expect(path()).toBe('/legal/reconfirm'));
    expect(calls('/api/users/me')).toHaveLength(2);
  });
  it('换账号的重读还没回来就换回原账号：不会一直停在加载中', async () => {
    tokens.save(jwt('u1'), 'r');
    localStorage.setItem('terms:u1', 'v2');
    open('/');
    await waitFor(() => expect(calls('/api/legal/version')).toHaveLength(1));
    await act(async () => {});
    const base = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation((url: string) =>
      url === '/api/users/me' && localStorage.getItem('access') === jwt('u2') ? new Promise(() => {}) : base(url));
    await otherTab(() => tokens.save(jwt('u2'), 's'));
    expect(screen.queryByText('加载中…')).not.toBeNull();
    await otherTab(() => tokens.save(jwt('u1'), 'r'));
    await waitFor(() => expect(screen.queryByText('加载中…')).toBeNull());
    expect(calls('/api/users/me')).toHaveLength(3);
  });
  describe('按后退回来，浏览器原样恢复了页面', () => {
    const restored = (persisted = true) => act(async () => { window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted })); });
    const notice = () => act(async () => { window.dispatchEvent(new StorageEvent('storage', { key: 'access' })); });
    const loads = () => calls('/api/users/me').map((c) => c[1].headers.Authorization);
    const [u1, u2] = [`Bearer ${jwt('u1')}`, `Bearer ${jwt('u2')}`];
    beforeEach(async () => {
      tokens.save(jwt('u1'), 'r');
      for (const id of ['u1', 'u2', 'u3']) localStorage.setItem(`terms:${id}`, 'v2');
      open('/task/123');
      await waitFor(() => expect(calls('/api/tasks/123')).toHaveLength(1));
      await act(async () => {});
    });

    it('离开期间在别处换了账户、没收到通知：换成那个账户的主页', async () => {
      tokens.save(jwt('u2'), 's');
      await restored();
      expect(path()).toBe('/');
      expect(loads()).toEqual([u1, u2]);
      expect(screen.queryByText('加载中…')).toBeNull();
      expect(screen.getByRole('link', { name: '用户' })).toBeTruthy();
    });
    it('离开期间退出了：回到登录页，不发请求', async () => {
      const before = fetchMock.mock.calls.length;
      tokens.clear();
      await restored();
      expect(path()).toBe('/login');
      expect(fetchMock.mock.calls).toHaveLength(before);
    });
    it('账户没变：停在原处，什么都不重取；只是续了期也一样', async () => {
      const before = fetchMock.mock.calls.length;
      await restored();
      tokens.save(jwt('u1'), 'r2');
      await restored();
      expect(path()).toBe('/task/123');
      expect(fetchMock.mock.calls).toHaveLength(before);
    });
    it.each([['恢复在先', restored, notice], ['通知在先', notice, restored]])('%s，两个都来了：只换一次', async (_, one, other) => {
      tokens.save(jwt('u2'), 's');
      await act(async () => { await Promise.all([one(), other()]); }); // 第一次的资料还没取回来，第二个就到了
      await one();
      await other(); // 换完以后又来一遍
      expect(loads()).toEqual([u1, u2]);
      expect(calls('/api/legal/version')).toHaveLength(2);
      expect(path()).toBe('/');
    });
    it('正在换的时候又换了一个：以最后那个为准', async () => {
      const base = fetchMock.getMockImplementation()!;
      fetchMock.mockImplementation((url: string) =>
        url === '/api/users/me' && localStorage.getItem('access') === jwt('u2') ? new Promise(() => {}) : base(url));
      tokens.save(jwt('u2'), 's');
      await restored();
      expect(screen.getByText('加载中…')).toBeTruthy();
      tokens.save(jwt('u3'), 'x');
      await restored();
      expect(loads()).toEqual([u1, u2, `Bearer ${jwt('u3')}`]);
      expect(screen.queryByText('加载中…')).toBeNull();
    });
    it('换的时候断网了：说明原因；同一个账户的通知再来时会再试', async () => {
      const base = fetchMock.getMockImplementation()!;
      fetchMock.mockImplementation((url: string) => (url === '/api/users/me' ? Promise.reject(new TypeError('offline')) : base(url)));
      tokens.save(jwt('u2'), 's');
      await restored();
      expect(screen.getByRole('button', { name: '重试' })).toBeTruthy();
      fetchMock.mockImplementation(base);
      await notice();
      expect(loads()).toEqual([u1, u2, u2]);
      expect(screen.queryByRole('button', { name: '重试' })).toBeNull();
    });
    it('正常加载不是恢复，不核对', async () => {
      tokens.save(jwt('u2'), 's');
      await restored(false);
      expect(path()).toBe('/task/123');
      expect(loads()).toEqual([u1]);
    });
  });
  it('资料还没读完，别处退出又登录了同一个账号：照样重新读出来', async () => {
    tokens.save(jwt('u1'), 'r');
    localStorage.setItem('terms:u1', 'v2');
    const base = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(() => new Promise(() => {}));
    open('/');
    await otherTab(() => tokens.clear());
    expect(path()).toBe('/login');
    fetchMock.mockImplementation(base);
    await otherTab(() => tokens.save(jwt('u1'), 'r2'));
    await waitFor(() => expect(path()).toBe('/'));
    expect(calls('/api/users/me')).toHaveLength(2);
  });
  it('停在登录页时离开又被恢复，还是没登录：写了一半的邮箱还在，不发请求', async () => {
    open('/login');
    fireEvent.change(screen.getByLabelText('邮箱'), { target: { value: 'a@b' } });
    await act(async () => { window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); });
    expect((screen.getByLabelText('邮箱') as HTMLInputElement).value).toBe('a@b');
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('别的标签页换了账号：本页回主页', async () => {
    tokens.save(jwt('u1'), 'r');
    localStorage.setItem('terms:u1', 'v2');
    localStorage.setItem('terms:u2', 'v2');
    open('/task/123');
    await waitFor(() => expect(calls('/api/legal/version')).toHaveLength(1));
    await act(async () => {});
    await otherTab(() => tokens.save(jwt('u2'), 's'));
    await waitFor(() => expect(path()).toBe('/'));
  });
});
