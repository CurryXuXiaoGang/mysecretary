import { describe, it, expect, vi } from 'vitest';
import { ForbiddenException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { VoiceAuth } from './voice-auth';

const authWith = (resolve: (token: string, testHeader?: string) => Promise<{ user: { id: string } }>) => new VoiceAuth({ resolve } as never);

describe('VoiceAuth.authenticate', () => {
  it('Bearer 令牌交给会话解析，带上测试账户头', async () => {
    const resolve = vi.fn(async () => ({ user: { id: '7' } }));
    expect(await authWith(resolve).authenticate('Bearer tok', '1')).toEqual({ userId: '7' });
    expect(resolve).toHaveBeenCalledWith('tok', '1');
  });

  it('缺少请求头或前缀不对：401，不解析（Cookie 不算数）', async () => {
    const resolve = vi.fn(async () => ({ user: { id: '7' } }));
    for (const header of [undefined, 'Basic abc']) {
      expect(await authWith(resolve).authenticate(header)).toEqual({ status: 401 });
    }
    expect(resolve).not.toHaveBeenCalled();
  });

  it('401、403 原样返回；取不到公钥和意外错误返回 503', async () => {
    for (const [error, status] of [
      [new UnauthorizedException(), 401],
      [new ForbiddenException(), 403],
      [new ServiceUnavailableException(), 503],
      [new Error('db down'), 503],
    ] as const) {
      expect(await authWith(async () => Promise.reject(error)).authenticate('Bearer x')).toEqual({ status });
    }
  });
});
