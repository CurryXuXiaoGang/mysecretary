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
  it('时区不同才更新', async () => {
    const spy = vi.spyOn(client, 'api').mockResolvedValue({});
    await afterSignIn(user({}));
    expect(spy).not.toHaveBeenCalled();
    await afterSignIn(user({ timezone: 'Etc/Nowhere' }));
    expect(spy).toHaveBeenCalledWith('/users/me/settings', 'PATCH', { timezone: zone });
  });
  it('本机明确选过语言也不写回账号', async () => {
    const spy = vi.spyOn(client, 'api').mockResolvedValue({});
    setLang('en', true);
    await afterSignIn(user({ language: 'zh' }));
    expect(getLang()).toBe('en');
    expect(spy).not.toHaveBeenCalled();
  });
});
