import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { afterSignIn, agreeTerms, needsTerms, passwordError } from './session';
import { getLang, setLang } from './i18n';
import * as client from './api';
import { User } from './types';

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const user = (over: Partial<User>) => ({ id: '1', language: 'zh', timezone: zone, ...over }) as User;

describe('session', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());
  it('密码规则', () => {
    expect(passwordError('abc1234')).toBe('shortPassword');
    expect(passwordError('abcdefgh')).toBe('weakPassword');
    expect(passwordError('a1'.repeat(33))).toBe('longPassword');
    expect(passwordError('abcd1234')).toBeNull();
  });
  it('本浏览器没确认过当前版本就要确认，按用户分开记', async () => {
    vi.spyOn(client, 'api').mockResolvedValue({ termsVersion: 'v2' });
    localStorage.setItem('terms:1', 'v2');
    expect(await needsTerms('1')).toBeNull();
    expect(await needsTerms('2')).toBe('v2');
  });
  it('版本取不到时放行', async () => {
    vi.spyOn(client, 'api').mockRejectedValue(new Error('x'));
    expect(await needsTerms('1')).toBeNull();
  });
  it('同意后记下版本；服务端拒绝时不记', async () => {
    const spy = vi.spyOn(client, 'api').mockResolvedValue({});
    await agreeTerms('1', 'v2');
    expect(spy).toHaveBeenCalledWith('/legal/agree', 'POST', { version: 'v2' });
    expect(localStorage.getItem('terms:1')).toBe('v2');
    spy.mockRejectedValue(new Error('x'));
    await expect(agreeTerms('2', 'v2')).rejects.toThrow();
    expect(localStorage.getItem('terms:2')).toBeNull();
  });
  it('没有明确选择语言时跟随账号，时区不同才更新', async () => {
    const spy = vi.spyOn(client, 'api').mockResolvedValue({});
    await afterSignIn(user({ language: 'en' }));
    expect(getLang()).toBe('en');
    expect(spy).not.toHaveBeenCalled();
    await afterSignIn(user({ language: 'en', timezone: 'Etc/Nowhere' }));
    expect(spy).toHaveBeenCalledWith('/users/me/settings', 'PATCH', { timezone: zone });
  });
  it('明确选过语言时写回账号；写回失败不影响', async () => {
    const spy = vi.spyOn(client, 'api').mockRejectedValue(new Error('x'));
    setLang('en', true);
    await afterSignIn(user({ language: 'zh' }));
    expect(getLang()).toBe('en');
    expect(spy).toHaveBeenCalledWith('/users/me/settings', 'PATCH', { language: 'en' });
  });
});
