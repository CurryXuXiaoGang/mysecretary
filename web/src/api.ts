import { usage, usageHeaders } from './analytics/usage';
import { getLang, t } from './i18n';

export class ApiError extends Error {
  // issues：自建插件哪几处不合格，一处一条
  constructor(public status: number, message: string, public code?: string, public retryAfter?: number, public issues?: { path: string; reason: string }[]) {
    super(message);
  }
}

// 账号、登录页和续期都在登录服务；线上默认，本机联调用 VITE_LOGIN_URL 指到本机主页
export const LOGIN_URL: string = import.meta.env.VITE_LOGIN_URL || 'https://curryxu.com';
export const browser = { go: (url: string) => window.location.assign(url) }; // 测试里换掉
export const toLogin = () => browser.go(`${LOGIN_URL}/login?next=${encodeURIComponent(window.location.href)}`);

// 测试模式只是本机的一个记号（存当时的账号编号），请求头带上它；令牌在 Cookie 里，脚本读不到
const TEST_KEY = 'testMode';
export const testMode = {
  on: () => localStorage.getItem(TEST_KEY) !== null,
  enter: () => localStorage.setItem(TEST_KEY, '1'),
  leave: () => localStorage.removeItem(TEST_KEY),
};

let signedOut = () => {};
export const onSignedOut = (fn: () => void) => { signedOut = fn; };
// 本页的账户已经不是原来那个：不在测试名单里了，或者在别处换了登录账号（这两种本页都收不到通知）
let testSessionLost = () => {};
export const onTestSessionLost = (fn: () => void) => { testSessionLost = fn; };
// 在另一个窗口换了登录账号，本页看不出来（Cookie 脚本读不到）：存东西之前问一声，不是就整页换成那个账号的
export async function sameUser(id: string): Promise<boolean> {
  if ((await api<{ id: string }>('/users/me')).id === id) return true;
  testSessionLost();
  return false;
}

async function request(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch {
    throw new ApiError(0, t('errorNetwork'));
  }
}

function send(path: string, init: RequestInit): Promise<Response> {
  const headers: Record<string, string> = { ...(init.headers as Record<string, string>), 'Accept-Language': getLang(), ...usageHeaders() };
  if (init.body) headers['Content-Type'] = 'application/json';
  if (testMode.on()) headers['X-Test-Account'] = '1';
  return request(`/api${path}`, { ...init, headers });
}

// 使用统计的上报：带登录状态，但不续期、不跳登录页（后台发送不能打断界面）。没收下的由调用方留着
export async function sendUsage(body: string, keepalive: boolean): Promise<number> {
  return (await send('/events', { method: 'POST', body, keepalive })).status;
}

// 调登录服务：跨域带它的 Cookie，只能带 Content-Type 和 Accept-Language（它只放行这些）。任何 2xx 都算成功
export function loginService(path: string, body?: unknown): Promise<Response> {
  const headers: Record<string, string> = { 'Accept-Language': getLang() };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  return request(`${LOGIN_URL}/api${path}`, {
    method: 'POST',
    credentials: 'include',
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

// 并发的 401 共用一次续期。返回 true 表示可以重试；被拒返回 false
let renewing: Promise<boolean> | null = null;
function refresh(): Promise<boolean> {
  renewing ??= (async () => {
    const res = await loginService('/auth/refresh');
    if (res.ok) return true;
    if (res.status !== 401) throw await toError(res);
    return false;
  })().finally(() => { renewing = null; });
  return renewing;
}

export async function logout(): Promise<void> {
  testMode.leave();
  await loginService('/auth/logout').catch(() => {});
}

// 注销账号在登录服务；登录已经失效时返回 false
export async function deleteAccount(): Promise<boolean> {
  const res = await loginService('/auth/account/delete');
  if (res.status === 401) return false;
  if (!res.ok) throw await toError(res);
  return true;
}

// quiet：后台自己去取的，不是人点的。登录过期、不在名单里了，都不打断正在看的页面，等人回来再说。
// 只是账号可能已在别处注销（分不出来），本机的使用统计数据先清掉
export async function authFetch(path: string, init: RequestInit = {}, quiet = false): Promise<Response> {
  const asTest = testMode.on();
  let res = await send(path, init);
  if (res.status === 401) {
    if (!(await refresh())) {
      if (quiet) usage.tracker?.forgetAll();
      else {
        testMode.leave();
        signedOut();
      }
    } else {
      // 等续期的时候换了账户：不重发，免得记进另一个账户
      if (testMode.on() !== asTest) throw new ApiError(0, t('errorNetwork'));
      // 续期成功后仍是 401：当成错误显示，不能再跳登录页，否则来回跳
      res = await send(path, init);
    }
  }
  if (res.ok) return res;
  const error = await toError(res);
  // 已经不在名单里：退回自己的账户，原请求不重发。别的 403（例如插件没安装）不动账户
  if (error.code === 'test_account_forbidden' && testMode.on() && !quiet) {
    testMode.leave();
    testSessionLost();
  }
  throw error;
}

// 在这个网页上打了勾、删了任务，装卸、改了插件：到点提醒要按新的来
let changed: (plugin: boolean) => void = () => {};
export const onChanged = (fn: typeof changed) => { changed = fn; };
const CHANGES = /^\/tasks\/|^\/plugins\/(mine(\/(?!preview$|try$|plan-draft$)[^/]+)?|[^/]+\/installation)$/;

export async function api<T = unknown>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await authFetch(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  if (method !== 'GET' && CHANGES.test(path)) changed(path.startsWith('/plugins'));
  return read<T>(res);
}
export const peek = async <T>(path: string): Promise<T> => read<T>(await authFetch(path, {}, true));

async function read<T>(res: Response): Promise<T> {
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

async function toError(res: Response): Promise<ApiError> {
  const data = await res.json().catch(() => ({}));
  let message = t('errorGeneric');
  if (Array.isArray(data.message)) message = t('errorValidation');
  else if (typeof data.message === 'string') {
    message = data.message.includes('ThrottlerException') ? t('errorThrottled') : data.message;
  }
  return new ApiError(res.status, message, data.code, data.retryAfterSeconds, Array.isArray(data.issues) ? data.issues : undefined);
}
