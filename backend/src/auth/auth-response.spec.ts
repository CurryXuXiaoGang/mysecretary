import { describe, it, expect } from 'vitest';
import { User } from '../users/entities/user.entity';
import { toAuthResponse, toUserProfile } from './auth-response';
import { runWithLanguage } from '../i18n/language-context';

const user = {
  id: '7',
  nickname: 'a',
  avatarUrl: null,
  voiceReplyEnabled: true,
  nightSummaryTime: '21:00:00',
  morningGreetingTime: '07:00:00',
  sleepStartTime: '23:00',
  sleepEndTime: '07:00',
  workStartTime: '09:00',
  workEndTime: '18:00',
  timezone: 'Asia/Shanghai',
  language: 'en',
  passwordHash: 'SECRET-HASH',
} as unknown as User;

describe('toUserProfile', () => {
  it('包含 language：客户端没有本机选择时据此显示，缺失会被当成 zh', () => {
    expect(toUserProfile(user).language).toBe('en');
    expect(toAuthResponse({ accessToken: 'a', refreshToken: 'r', user, isNew: true }).user.language).toBe('en');
  });

  it('assistantName 是生效的名字：没设置过时按请求语言取默认名，设置过的原样返回', () => {
    expect(toUserProfile(user).assistantName).toBe('小白');
    expect(runWithLanguage('en', () => toUserProfile(user).assistantName)).toBe('Xiaobai');
    expect(toUserProfile({ ...user, assistantName: '阿福' } as User).assistantName).toBe('阿福');
  });

  it('带账号上选中的头像，没选过为 null', () => {
    expect(toUserProfile({ ...user, assistantAvatar: null, userAvatar: null } as User)).toMatchObject({ assistantAvatar: null, userAvatar: null });
    const chosen = { ...user, assistantAvatar: 'line_1', userAvatar: 'owner_2' } as User;
    expect(toAuthResponse({ accessToken: 'a', refreshToken: 'r', user: chosen, isNew: false }).user).toMatchObject({ assistantAvatar: 'line_1', userAvatar: 'owner_2' });
  });

  it('仍然不包含凭证', () => {
    const body = JSON.stringify(toAuthResponse({ accessToken: 'a', refreshToken: 'r', user, isNew: false }));
    expect(body).not.toContain('SECRET-HASH');
    expect(body).not.toContain('passwordHash');
  });
});
