// 测试用：扮演登录服务的会话。cookie 是「浏览器里现在登录的是谁」，脚本代码读不到它
import { vi } from 'vitest';
import { browser, testMode } from './api';

export const cookie: { user: string | null } = { user: null };
export const gone: string[] = []; // 被送去登录页的地址
export const signIn = (id = 'u1') => { cookie.user = id; };
export const resetSession = () => {
  cookie.user = null;
  gone.length = 0;
  vi.spyOn(browser, 'go').mockImplementation((url: string) => { gone.push(url); });
};
// 这个请求算在谁头上
export const subOf = (init: RequestInit = {}): string =>
  (init.headers as Record<string, string>)?.['X-Test-Account'] ? 't1' : cookie.user!;
export const inTest = () => { signIn(); testMode.enter(); };
export const LOGIN = 'https://curryxu.com/api';
// 切到别的标签页，再切回来。和浏览器一样先后发两次
export const switchTabs = () => {
  for (const state of ['hidden', 'visible']) {
    Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  }
};
