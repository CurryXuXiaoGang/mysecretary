import { describe, it, expect, beforeEach, vi } from 'vitest';
import { api, authFetch, browser, deleteAccount, logout, onChanged, onSignedOut, onTestSessionLost, peek, testMode, toLogin } from './api';
import { setLang } from './i18n';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const LOGIN = 'https://curryxu.com/api';
const fetchMock = vi.fn();
const signedOut = vi.fn();
const urls = () => fetchMock.mock.calls.map((c) => c[0]);

describe('api', () => {
  beforeEach(() => {
    localStorage.clear();
    setLang('zh', false);
    fetchMock.mockReset();
    signedOut.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    onSignedOut(signedOut);
  });

  it('请求带语言，不带令牌；测试模式带测试账户头', async () => {
    fetchMock.mockImplementation(async () => json(200, {}));
    setLang('en', false);
    await api('/users/me');
    expect(fetchMock.mock.calls[0][1].headers).toEqual({ 'Accept-Language': 'en', 'X-Usage': 'off' }); // 没启动使用统计（开发构建）
    testMode.enter();
    await api('/users/me');
    expect(fetchMock.mock.calls[1][1].headers['X-Test-Account']).toBe('1');
  });
  it('401 时向登录服务续期一次再重发；续期只带允许的请求头', async () => {
    testMode.enter();
    fetchMock.mockResolvedValueOnce(json(401, {})).mockResolvedValueOnce(json(200, { success: true }))
      .mockResolvedValueOnce(json(200, { ok: 1 }));
    await expect(api('/users/me')).resolves.toEqual({ ok: 1 });
    expect(urls()).toEqual(['/api/users/me', `${LOGIN}/auth/refresh`, '/api/users/me']);
    expect(fetchMock.mock.calls[1][1]).toMatchObject({ method: 'POST', credentials: 'include', headers: { 'Accept-Language': 'zh' } });
    expect(Object.keys(fetchMock.mock.calls[1][1].headers)).toEqual(['Accept-Language']);
  });
  it('续期被拒：清测试记号并通知退出', async () => {
    testMode.enter();
    fetchMock.mockImplementation(async () => json(401, {}));
    await expect(api('/users/me')).rejects.toMatchObject({ status: 401 });
    expect(signedOut).toHaveBeenCalled();
    expect(testMode.on()).toBe(false);
  });
  it('后台自己去取的：照样续期；续不了也不打断人，不去登录页，测试记号也不动', async () => {
    fetchMock.mockResolvedValueOnce(json(401, {})).mockResolvedValueOnce(json(200, {})).mockResolvedValueOnce(json(200, { ok: 1 }));
    await expect(peek('/plugins')).resolves.toEqual({ ok: 1 });
    testMode.enter();
    fetchMock.mockImplementation(async () => json(401, {}));
    await expect(peek('/plugins')).rejects.toMatchObject({ status: 401 });
    expect([signedOut.mock.calls.length, testMode.on()]).toEqual([0, true]);
    const lost = vi.fn();
    onTestSessionLost(lost);
    fetchMock.mockImplementation(async () => json(403, { code: 'test_account_forbidden' }));
    await expect(peek('/plugins')).rejects.toMatchObject({ status: 403 });
    expect([lost.mock.calls.length, testMode.on()]).toEqual([0, true]);
  });
  it('后台取的和人点的撞在一起，共用的那次续期被拒：人点的照样去登录页', async () => {
    fetchMock.mockImplementation(async () => json(401, {}));
    await Promise.allSettled([peek('/plugins'), api('/users/me')]);
    expect(signedOut).toHaveBeenCalledTimes(1);
  });
  it('改了任务、改了插件，成功了就说一声；取数据、别的接口、没成功的都不说', async () => {
    const changed = vi.fn();
    onChanged(changed);
    fetchMock.mockImplementation(async () => json(200, {}));
    for (const [path, method] of [['/tasks/5/completion', 'PATCH'], ['/tasks/5', 'DELETE'], ['/plugins/mine/u-1', 'PUT'], ['/plugins/u-1/installation', 'POST'], ['/plugins/mine', 'POST']]) await api(path, method);
    expect(changed.mock.calls).toEqual([[false], [false], [true], [true], [true]]); // 是不是插件
    for (const [path, method] of [['/tasks/5', 'GET'], ['/plugins', 'GET'], ['/users/me/settings', 'PATCH'], ['/plugins/mine/preview', 'POST'], ['/plugins/mine/try', 'POST'], ['/plugins/mine/plan-draft', 'POST'], ['/plugins/u-1/connection/start', 'POST']]) await api(path, method);
    fetchMock.mockImplementation(async () => json(500, {}));
    await api('/tasks/5', 'DELETE').catch(() => {});
    expect(changed).toHaveBeenCalledTimes(5);
    onChanged(() => {});
  });
  it('续期成功后仍是 401：当错误抛出，不退出、不循环', async () => {
    fetchMock.mockImplementation(async (url: string) => (url.startsWith(LOGIN) ? json(200, {}) : json(401, { message: 'x' })));
    await expect(api('/users/me')).rejects.toMatchObject({ status: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(signedOut).not.toHaveBeenCalled();
  });
  it.each([
    ['断网', () => Promise.reject(new TypeError('offline')), 0],
    ['500', async () => json(500, {}), 500],
  ])('续期时%s：不退出', async (_, respond, status) => {
    fetchMock.mockResolvedValueOnce(json(401, {})).mockImplementationOnce(respond);
    await expect(api('/users/me')).rejects.toMatchObject({ status });
    expect(signedOut).not.toHaveBeenCalled();
  });
  it('自建插件不合格：每一处的原因都带上；别的错误没有', async () => {
    const issues = [{ path: 'name', reason: '名字太长了' }, { path: 'record.fields.0.label', reason: '和别的重名了' }];
    fetchMock.mockImplementationOnce(async () => json(400, { message: '插件不合格', issues }));
    await expect(api('/plugins/mine', 'POST', {})).rejects.toMatchObject({ status: 400, message: '插件不合格', issues });
    fetchMock.mockImplementationOnce(async () => json(400, { message: '参数错误', issues: '不是一条条的' }));
    await expect(api('/plugins/mine', 'POST', {})).rejects.toMatchObject({ issues: undefined });
  });
  it('503 不续期、不退出', async () => {
    fetchMock.mockResolvedValueOnce(json(503, { message: '登录服务暂时不可用' }));
    await expect(api('/users/me')).rejects.toMatchObject({ status: 503 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(signedOut).not.toHaveBeenCalled();
  });
  it('并发的 401 共用一次续期', async () => {
    let renewed = false;
    fetchMock.mockImplementation(async (url: string) => {
      if (url.startsWith(LOGIN)) { renewed = true; return json(200, {}); }
      return renewed ? json(200, {}) : json(401, {});
    });
    await Promise.all([api('/a'), api('/b')]);
    expect(urls().filter((u) => u === `${LOGIN}/auth/refresh`)).toHaveLength(1);
  });
  it('测试模式下 403 带专门的代码：回到自己的账户，原请求不重发', async () => {
    const lost = vi.fn();
    onTestSessionLost(lost);
    testMode.enter();
    fetchMock.mockImplementation(async () => json(403, { code: 'test_account_forbidden' }));
    await expect(api('/x')).rejects.toMatchObject({ status: 403 });
    expect(lost).toHaveBeenCalledTimes(1);
    expect(testMode.on()).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it.each([['测试模式下', true], ['平时', false]])('%s别的 403（插件没安装）：照常抛出，账户不变', async (_, testing) => {
    const lost = vi.fn();
    onTestSessionLost(lost);
    if (testing) testMode.enter();
    fetchMock.mockImplementation(async () => json(403, { message: '请先安装这个插件' }));
    await expect(api('/x')).rejects.toMatchObject({ status: 403, message: '请先安装这个插件' });
    expect(lost).not.toHaveBeenCalled();
    expect(testMode.on()).toBe(testing);
  });
  it.each([['切回自己的账户', true], ['切到测试账户', false]])('等续期的时候%s：不重发，免得记进另一个账户', async (_, testing) => {
    if (testing) testMode.enter();
    fetchMock.mockImplementation(async (url: string) => {
      if (!url.startsWith(LOGIN)) return json(401, {});
      if (testing) testMode.leave(); else testMode.enter();
      return json(200, {});
    });
    await expect(api('/x', 'POST')).rejects.toMatchObject({ status: 0 });
    expect(urls()).toEqual(['/api/x', `${LOGIN}/auth/refresh`]);
    expect(signedOut).not.toHaveBeenCalled();
  });
  it('退出调登录服务；接口失败也算退出', async () => {
    testMode.enter();
    fetchMock.mockRejectedValueOnce(new TypeError('offline'));
    await logout();
    expect(urls()).toEqual([`${LOGIN}/auth/logout`]);
    expect(testMode.on()).toBe(false);
  });
  it('注销调登录服务：成功 true，登录已失效 false，其他失败抛出', async () => {
    fetchMock.mockResolvedValueOnce(json(201, {})).mockResolvedValueOnce(json(401, {})).mockResolvedValueOnce(json(500, {}));
    await expect(deleteAccount()).resolves.toBe(true);
    await expect(deleteAccount()).resolves.toBe(false);
    await expect(deleteAccount()).rejects.toMatchObject({ status: 500 });
    expect(urls()[0]).toBe(`${LOGIN}/auth/account/delete`);
  });
  it('去登录页带上当前地址', () => {
    const go = vi.spyOn(browser, 'go').mockImplementation(() => {});
    toLogin();
    expect(go).toHaveBeenCalledWith(`https://curryxu.com/login?next=${encodeURIComponent(window.location.href)}`);
    go.mockRestore();
  });
  it('authFetch 保留调用方的请求头；空响应体', async () => {
    fetchMock.mockImplementation(async () => new Response(null, { status: 204 }));
    await authFetch('/x', { headers: { 'X-Y': '1' } });
    expect(fetchMock.mock.calls[0][1].headers['X-Y']).toBe('1');
    await expect(api('/x')).resolves.toBeUndefined();
  });
});
