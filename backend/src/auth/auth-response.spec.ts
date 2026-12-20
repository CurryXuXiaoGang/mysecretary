import { describe, it, expect } from 'vitest';
import { User } from '../users/entities/user.entity';
import { toAuthResponse, toUserProfile } from './auth-response';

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

  it('仍然不包含凭证', () => {
    const body = JSON.stringify(toAuthResponse({ accessToken: 'a', refreshToken: 'r', user, isNew: false }));
    expect(body).not.toContain('SECRET-HASH');
    expect(body).not.toContain('passwordHash');
  });
});
