import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { afterSignIn } from './session';
import { getLang, setLang } from './i18n';
import * as client from './api';
import { User } from './types';

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const user = (over: Partial<User>) => ({ id: '1', language: 'zh', timezone: zone, ...over }) as User;

describe('session', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());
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
