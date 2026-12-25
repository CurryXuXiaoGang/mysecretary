import { describe, it, expect, beforeEach, vi } from 'vitest';
import { api, authFetch, tokens, onSignedOut, onTestSessionLost } from './api';
import { setLang } from './i18n';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

const jwt = (sub: string, iat = 0) => `h.${btoa(JSON.stringify({ sub, iat })).replace(/=+$/, "")}.s`;

describe('api', () => {
  const fetchMock = vi.fn();
  const signedOut = vi.fn();
  beforeEach(() => {
    localStorage.clear();
    fetchMock.mockReset();
    signedOut.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    onSignedOut(signedOut);
    tokens.save('a1', 'r1');
  });

  it('401 时刷新一次并用新令牌重试', async () => {
    fetchMock
      .mockResolvedValueOnce(json(401, {}))
      .mockResolvedValueOnce(json(201, { accessToken: 'a2', refreshToken: 'r2' }))
      .mockResolvedValueOnce(json(200, { ok: 1 }));
    await expect(api('/users/me')).resolves.toEqual({ ok: 1 });
    expect(fetchMock.mock.calls[2][1].headers.Authorization).toBe('Bearer a2');
  });
  it('刷新被拒：清令牌并通知退出', async () => {
    fetchMock.mockResolvedValueOnce(json(401, {})).mockResolvedValueOnce(json(401, {}));
    await expect(api('/users/me')).rejects.toMatchObject({ status: 401 });
    expect(tokens.has()).toBe(false);
    expect(signedOut).toHaveBeenCalled();
  });
  it('刷新时断网：保留令牌', async () => {
    fetchMock.mockResolvedValueOnce(json(401, {})).mockRejectedValueOnce(new TypeError('offline'));
    await expect(api('/users/me')).rejects.toMatchObject({ status: 0 });
    expect(tokens.has()).toBe(true);
    expect(signedOut).not.toHaveBeenCalled();
  });
  it('/auth/ 的 401 不刷新，原样给出服务端原因', async () => {
    fetchMock.mockResolvedValueOnce(json(401, { message: '邮箱或密码错误' }));
    await expect(api('/auth/login', 'POST', {})).rejects.toThrow('邮箱或密码错误');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("请求带语言和令牌", async () => {
    setLang("en", false);
    fetchMock.mockResolvedValueOnce(json(200, {}));
    await api("/users/me");
    expect(fetchMock.mock.calls[0][1].headers).toMatchObject({ "Accept-Language": "en", Authorization: "Bearer a1" });
  });
  it("并发的 401 共用一次刷新", async () => {
    fetchMock.mockImplementation(async (url: string, init: { headers: Record<string, string> }) => {
      if (url === "/api/auth/refresh") return json(201, { accessToken: "a2", refreshToken: "r2" });
      return init.headers.Authorization === "Bearer a2" ? json(200, {}) : json(401, {});
    });
    await Promise.all([api("/a"), api("/b")]);
    expect(fetchMock.mock.calls.filter((c) => c[0] === "/api/auth/refresh")).toHaveLength(1);
  });
  it("并发请求遇到刷新被拒：只通知退出一次", async () => {
    fetchMock.mockImplementation(async () => json(401, {}));
    await Promise.allSettled([api("/a"), api("/b")]);
    expect(signedOut).toHaveBeenCalledTimes(1);
  });
  it("刷新成功但重试仍 401：不循环、不退出", async () => {
    fetchMock
      .mockResolvedValueOnce(json(401, {}))
      .mockResolvedValueOnce(json(201, { accessToken: "a2", refreshToken: "r2" }))
      .mockResolvedValueOnce(json(401, {}));
    await expect(api("/users/me")).rejects.toMatchObject({ status: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(tokens.has()).toBe(true);
    expect(signedOut).not.toHaveBeenCalled();
  });
  it("刷新接口 500：保留令牌", async () => {
    fetchMock.mockResolvedValueOnce(json(401, {})).mockResolvedValueOnce(json(500, {}));
    await expect(api("/users/me")).rejects.toMatchObject({ status: 500 });
    expect(tokens.has()).toBe(true);
    expect(signedOut).not.toHaveBeenCalled();
  });
  it("刷新期间别的标签页退出了：不把令牌写回去", async () => {
    fetchMock.mockResolvedValueOnce(json(401, {})).mockImplementationOnce(async () => {
      tokens.clear();
      return json(201, { accessToken: "a2", refreshToken: "r2" });
    });
    await expect(api("/users/me")).rejects.toMatchObject({ status: 401 });
    expect(tokens.has()).toBe(false);
    expect(signedOut).toHaveBeenCalled();
  });
  it("旧刷新令牌被拒，但别的标签页已换了新令牌：用新令牌重试，不退出", async () => {
    fetchMock
      .mockResolvedValueOnce(json(401, {}))
      .mockImplementationOnce(async () => {
        tokens.save("b1", "s1");
        return json(401, {});
      })
      .mockResolvedValueOnce(json(200, { ok: 1 }));
    await expect(api("/users/me")).resolves.toEqual({ ok: 1 });
    expect(fetchMock.mock.calls[2][1].headers.Authorization).toBe("Bearer b1");
    expect(signedOut).not.toHaveBeenCalled();
  });
  it("authFetch 保留调用方的请求头", async () => {
    fetchMock.mockResolvedValueOnce(json(200, {}));
    await authFetch("/chat", { headers: { Accept: "text/event-stream" } });
    expect(fetchMock.mock.calls[0][1].headers).toMatchObject({ Accept: "text/event-stream", Authorization: "Bearer a1" });
  });
  it("读刷新响应体期间别的标签页退出了：不把令牌写回去", async () => {
    fetchMock.mockResolvedValueOnce(json(401, {})).mockResolvedValueOnce({
      ok: true,
      status: 201,
      json: async () => {
        tokens.clear();
        return { accessToken: "a2", refreshToken: "r2" };
      },
    });
    await expect(api("/users/me")).rejects.toMatchObject({ status: 401 });
    expect(tokens.has()).toBe(false);
    expect(signedOut).toHaveBeenCalled();
  });
  it("别的标签页换了账号：不用新账号重发请求", async () => {
    tokens.save(jwt("u1"), "r1");
    fetchMock.mockResolvedValueOnce(json(401, {})).mockImplementationOnce(async () => {
      tokens.save(jwt("u2"), "s1");
      return json(401, {});
    });
    await expect(api("/chat", "POST", {})).rejects.toMatchObject({ status: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(tokens.has()).toBe(true);
    expect(signedOut).not.toHaveBeenCalled();
  });
  it("同一账号的新令牌：照常重发", async () => {
    tokens.save(jwt("u1", 1), "r1");
    fetchMock
      .mockResolvedValueOnce(json(401, {}))
      .mockResolvedValueOnce(json(201, { accessToken: jwt("u1", 2), refreshToken: "r2" }))
      .mockResolvedValueOnce(json(200, { ok: 1 }));
    await expect(api("/chat", "POST", {})).resolves.toEqual({ ok: 1 });
  });
  it("空响应体（204）", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(api("/x", "DELETE")).resolves.toBeUndefined();
  });

  describe('测试账户', () => {
    const lost = vi.fn();
    const stored = () => Object.fromEntries(['access', 'refresh', 'ownerAccess', 'ownerRefresh'].map((k) => [k, localStorage.getItem(k)]));
    const owner = { access: jwt('me'), refresh: 'r1', ownerAccess: null, ownerRefresh: null };
    const testing = { access: jwt('test'), refresh: 't1', ownerAccess: jwt('me'), ownerRefresh: 'r1' };
    beforeEach(() => {
      lost.mockReset();
      onTestSessionLost(lost);
      tokens.save(jwt('me'), 'r1');
    });

    it('进出往返', () => {
      expect(tokens.hasOwner()).toBe(false);
      expect(tokens.enterTest(jwt('test'), 't1', 'me')).toBe(true);
      expect(stored()).toEqual(testing);
      expect(tokens.hasOwner()).toBe(true);
      expect(tokens.leaveTest()).toBe(true);
      expect(stored()).toEqual(owner);
      expect(tokens.hasOwner()).toBe(false);
    });
    it('access 最后写：别的标签页收到通知时其余键已就位', () => {
      const writes: ReturnType<typeof stored>[] = [];
      const set = Storage.prototype.setItem;
      const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k, v) {
        set.call(this, k, v);
        if (k === 'access') writes.push(stored());
      });
      tokens.enterTest(jwt('test'), 't1', 'me');
      tokens.leaveTest();
      spy.mockRestore();
      expect(writes).toEqual([testing, { ...owner, ownerAccess: jwt('me'), ownerRefresh: 'r1' }]);
    });
    it('重复进入不覆盖另存的自己的令牌', () => {
      tokens.enterTest(jwt('test'), 't1', 'me');
      tokens.enterTest(jwt('test', 1), 't2', 'test');
      expect(localStorage.getItem('ownerRefresh')).toBe('r1');
      expect(localStorage.getItem('refresh')).toBe('t2');
    });
    it('切换请求返回前别处换了账号：不装上测试令牌，返回 false', () => {
      tokens.save(jwt('b'), 's1');
      expect(tokens.enterTest(jwt('test'), 't1', 'me')).toBe(false);
      expect(stored()).toEqual({ ...owner, access: jwt('b'), refresh: 's1' });
    });
    it('换回时写令牌失败：另存的还在', () => {
      tokens.enterTest(jwt('test'), 't1', 'me');
      const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
      expect(() => tokens.leaveTest()).toThrow();
      spy.mockRestore();
      expect(tokens.hasOwner()).toBe(true);
    });
    it('换回后的请求不共用测试账户那次还没回来的续期', async () => {
      tokens.enterTest(jwt('test'), 't1', 'me');
      let answer!: (r: Response) => void;
      fetchMock.mockImplementation(async (url: string, init: { headers: Record<string, string>; body?: string }) => {
        if (url === '/api/auth/refresh') {
          if (init.body!.includes('t1')) return new Promise<Response>((r) => { answer = r; });
          return json(201, { accessToken: jwt('me', 1), refreshToken: 'r2' });
        }
        return init.headers.Authorization === `Bearer ${jwt('me', 1)}` ? json(200, { ok: 1 }) : json(401, {});
      });
      const old = api('/chat', 'POST', {}).catch((e) => e);
      await vi.waitFor(() => expect(answer).toBeTypeOf('function'));
      tokens.leaveTest();
      const mine = api('/users/me').catch((e) => e);
      await new Promise((r) => setTimeout(r));
      answer(json(401, {}));
      await expect(mine).resolves.toEqual({ ok: 1 });
      await expect(old).resolves.toMatchObject({ status: 401 });
    });
    it('切换请求返回前已经退出：不装上测试令牌', () => {
      tokens.clear();
      expect(tokens.enterTest(jwt('test'), 't1', 'me')).toBe(false);
      expect(tokens.has()).toBe(false);
      expect(tokens.hasOwner()).toBe(false);
    });
    it('没有另存时切回返回 false，什么也不改', () => {
      expect(tokens.leaveTest()).toBe(false);
      expect(stored()).toEqual(owner);
    });
    it('clear 清四个键；重新登录也丢掉另存的', () => {
      tokens.enterTest(jwt('test'), 't1', 'me');
      tokens.clear();
      expect(localStorage.length).toBe(0);
      tokens.save(jwt('me'), 'r1');
      tokens.enterTest(jwt('test'), 't1', 'me');
      tokens.save(jwt('u2'), 's1');
      expect(tokens.hasOwner()).toBe(false);
    });
    it('测试账户续期成功：另存的令牌还在', async () => {
      tokens.enterTest(jwt('test'), 't1', 'me');
      fetchMock
        .mockResolvedValueOnce(json(401, {}))
        .mockResolvedValueOnce(json(201, { accessToken: jwt('test', 1), refreshToken: 't2' }))
        .mockResolvedValueOnce(json(200, {}));
      await api('/users/me');
      expect(stored()).toEqual({ ...testing, access: jwt('test', 1), refresh: 't2' });
    });
    it('测试账户续期被拒：换回自己的账户，不登出、不重发', async () => {
      tokens.enterTest(jwt('test'), 't1', 'me');
      fetchMock.mockImplementation(async () => json(401, {}));
      await Promise.allSettled([api('/chat', 'POST', {}), api('/b', 'POST', {})]);
      expect(stored()).toEqual(owner);
      expect(fetchMock.mock.calls.map((c) => c[0]).sort()).toEqual(['/api/auth/refresh', '/api/b', '/api/chat']);
      expect(lost).toHaveBeenCalledTimes(1);
      expect(signedOut).not.toHaveBeenCalled();
    });
    it('换回后自己的令牌续期也被拒：照常登出', async () => {
      tokens.enterTest(jwt('test'), 't1', 'me');
      fetchMock.mockImplementation(async () => json(401, {}));
      await expect(api('/users/me')).rejects.toMatchObject({ status: 401 });
      await expect(api('/users/me')).rejects.toMatchObject({ status: 401 });
      expect(localStorage.length).toBe(0);
      expect(signedOut).toHaveBeenCalledTimes(1);
    });
    it.each([200, 401])('测试账户续期期间别的标签页已经换回（续期 %i）：不覆盖、不误清', async (status) => {
      tokens.enterTest(jwt('test'), 't1', 'me');
      fetchMock.mockResolvedValueOnce(json(401, {})).mockImplementationOnce(async () => {
        tokens.leaveTest();
        return json(status, { accessToken: jwt('test', 1), refreshToken: 't2' });
      });
      await expect(api('/chat', 'POST', {})).rejects.toMatchObject({ status: 401 });
      expect(stored()).toEqual(owner);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(lost).not.toHaveBeenCalled();
      expect(signedOut).not.toHaveBeenCalled();
    });
    it.each([200, 401])('自己的续期期间别的标签页切到了测试账户（续期 %i）：不覆盖测试令牌', async (status) => {
      fetchMock.mockResolvedValueOnce(json(401, {})).mockImplementationOnce(async () => {
        tokens.enterTest(jwt('test'), 't1', 'me');
        return json(status, { accessToken: jwt('me', 1), refreshToken: 'r2' });
      });
      await expect(api('/chat', 'POST', {})).rejects.toMatchObject({ status: 401 });
      expect(stored()).toEqual(testing);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(lost).not.toHaveBeenCalled();
      expect(signedOut).not.toHaveBeenCalled();
    });
  });
});
