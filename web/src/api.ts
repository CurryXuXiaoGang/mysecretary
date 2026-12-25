import { getLang, t } from './i18n';

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string, public retryAfter?: number) {
    super(message);
  }
}

// access 最后写：别的标签页靠它的 storage 事件感知换账号
function write(access: string, refresh: string) {
  localStorage.setItem('refresh', refresh);
  localStorage.setItem('access', access);
}
function dropOwner() {
  localStorage.removeItem('ownerAccess');
  localStorage.removeItem('ownerRefresh');
}

export const tokens = {
  has: () => localStorage.getItem('access') !== null,
  // 登录和注册用；上一个人另存的令牌一并丢掉
  save(access: string, refresh: string) {
    dropOwner();
    write(access, refresh);
  },
  clear() {
    localStorage.removeItem('access');
    localStorage.removeItem('refresh');
    dropOwner();
  },
  hasOwner: () => localStorage.getItem('ownerRefresh') !== null,
  // 切到测试账户：先另存自己的令牌，已经另存过就不覆盖
  // askedSubject：发切换请求时的账号；返回前别处换了账号或退出了就不装，返回 false
  enterTest(access: string, refresh: string, askedSubject: string | undefined): boolean {
    const mine = localStorage.getItem('access');
    const mineRefresh = localStorage.getItem('refresh');
    if (mine === null || mineRefresh === null || tokenSubject() !== askedSubject) return false;
    if (!tokens.hasOwner()) {
      localStorage.setItem('ownerAccess', mine);
      localStorage.setItem('ownerRefresh', mineRefresh);
    }
    write(access, refresh);
    return true;
  },
  leaveTest(): boolean {
    const access = localStorage.getItem('ownerAccess');
    const refresh = localStorage.getItem('ownerRefresh');
    if (access === null || refresh === null) return false;
    write(access, refresh);
    dropOwner(); // 先写后删：写失败时另存的还在
    return true;
  },
};

let signedOut = () => {};
export const onSignedOut = (fn: () => void) => { signedOut = fn; };
// 本页的测试会话失效、已换回自己的账户（本页收不到 storage 事件）
let testSessionLost = () => {};
export const onTestSessionLost = (fn: () => void) => { testSessionLost = fn; };

async function send(path: string, init: RequestInit): Promise<Response> {
  const headers: Record<string, string> = { ...(init.headers as Record<string, string>), 'Accept-Language': getLang() };
  if (init.body) headers['Content-Type'] = 'application/json';
  const access = localStorage.getItem('access');
  if (access) headers.Authorization = `Bearer ${access}`;
  try {
    return await fetch(`/api${path}`, { ...init, headers });
  } catch {
    throw new ApiError(0, t('errorNetwork'));
  }
}

// 同一个刷新令牌的并发 401 共用一次刷新。返回 true 表示可以重试。
// 多个标签页共用 localStorage：刷新期间别处退出或换了令牌时，以本机现存的为准，不覆盖、不误清
let refreshing: { token: string | null; done: Promise<boolean> } | null = null;
function refresh(): Promise<boolean> {
  const token = localStorage.getItem('refresh');
  if (refreshing && refreshing.token === token) return refreshing.done;
  const done: Promise<boolean> = renew(token).finally(() => {
    if (refreshing?.done === done) refreshing = null;
  });
  refreshing = { token, done };
  return done;
}
async function renew(refreshToken: string | null): Promise<boolean> {
  if (refreshToken) {
    const res = await send('/auth/refresh', { method: 'POST', body: JSON.stringify({ refreshToken }) });
    // 响应体要在比对之前读完：比对和写入之间不能有 await
    const body = res.ok ? await res.json() : null;
    if (localStorage.getItem('refresh') === refreshToken) {
      if (res.status !== 401) {
        if (!res.ok) throw await toError(res);
        write(body.accessToken, body.refreshToken);
        return true;
      }
      if (tokens.leaveTest()) {
        testSessionLost();
        return false; // 账户换了，原请求不重发
      }
      tokens.clear();
    }
    if (tokens.has()) return true;
  }
  tokens.clear();
  signedOut();
  return false;
}

// 本机现存令牌所属账号
export const tokenSubject = () => subject(localStorage.getItem('access'));

// 令牌所属账号；解不出来返回 undefined
function subject(token: string | null): string | undefined {
  try {
    return JSON.parse(atob(token!.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).sub;
  } catch {
    return undefined;
  }
}

async function toError(res: Response): Promise<ApiError> {
  const data = await res.json().catch(() => ({}));
  let message = t('errorGeneric');
  if (Array.isArray(data.message)) message = t('errorValidation');
  else if (typeof data.message === 'string') {
    message = data.message.includes('ThrottlerException') ? t('errorThrottled') : data.message;
  }
  return new ApiError(res.status, message, data.code, data.retryAfterSeconds);
}

export async function authFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const sentAs = subject(localStorage.getItem('access'));
  let res = await send(path, init);
  if (res.status === 401 && !path.startsWith('/auth/') && (await refresh())) {
    // 别的标签页换了账号时不重发，免得把这个请求记到另一个账号上
    const now = subject(localStorage.getItem('access'));
    if (!sentAs || !now || sentAs === now) res = await send(path, init);
  }
  if (!res.ok) throw await toError(res);
  return res;
}

export async function api<T = unknown>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await authFetch(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}
