import { describe, it, expect, beforeEach, vi } from 'vitest';
import { api, authFetch, tokens, onSignedOut } from './api';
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
});
