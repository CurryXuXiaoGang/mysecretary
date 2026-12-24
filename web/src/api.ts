import { getLang, t } from './i18n';

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string, public retryAfter?: number) {
    super(message);
  }
}

export const tokens = {
  has: () => localStorage.getItem('access') !== null,
  save(access: string, refresh: string) {
    localStorage.setItem('access', access);
    localStorage.setItem('refresh', refresh);
  },
  clear() {
    localStorage.removeItem('access');
    localStorage.removeItem('refresh');
  },
};

let signedOut = () => {};
export const onSignedOut = (fn: () => void) => { signedOut = fn; };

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

// 并发的 401 共用一次刷新。返回 true 表示可以重试。
// 多个标签页共用 localStorage：刷新期间别处退出或换了令牌时，以本机现存的为准，不覆盖、不误清
let refreshing: Promise<boolean> | null = null;
function refresh(): Promise<boolean> {
  refreshing ??= (async () => {
    const refreshToken = localStorage.getItem('refresh');
    if (refreshToken) {
      const res = await send('/auth/refresh', { method: 'POST', body: JSON.stringify({ refreshToken }) });
      // 响应体要在比对之前读完：比对和写入之间不能有 await
      const body = res.ok ? await res.json() : null;
      if (localStorage.getItem('refresh') === refreshToken) {
        if (res.status !== 401) {
          if (!res.ok) throw await toError(res);
          tokens.save(body.accessToken, body.refreshToken);
          return true;
        }
        tokens.clear();
      }
      if (tokens.has()) return true;
    }
    tokens.clear();
    signedOut();
    return false;
  })().finally(() => { refreshing = null; });
  return refreshing;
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
