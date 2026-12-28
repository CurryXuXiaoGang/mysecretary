import { describe, it, expect, vi } from 'vitest';
import { ForbiddenException, Logger, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { PUBLIC_URL, sessionConfig } from '../testing/session';
import { VoiceAuth } from './voice-auth';

const authWith = (resolve: (token: string, testHeader?: string) => Promise<{ user: { id: string } }>) => new VoiceAuth({ resolve } as never, sessionConfig());
const seven = () => vi.fn(async (_token: string, _testHeader?: string) => ({ user: { id: '7' } }));

describe('VoiceAuth.authenticate', () => {
  it('App：Bearer 令牌交给会话解析，带上测试账户头，不看来源', async () => {
    const resolve = seven();
    expect(await authWith(resolve).authenticate({ authorization: 'Bearer tok', 'x-test-account': '1', origin: 'http://blog.test' })).toEqual({ userId: '7' });
    expect(resolve).toHaveBeenCalledWith('tok', '1');
  });

  it('网页：登录 Cookie 加自己的来源能连上，地址参数 test=1 进测试账户', async () => {
    const resolve = seven();
    const headers = { cookie: 'other=1; cx_access=tok', origin: PUBLIC_URL };
    expect(await authWith(resolve).authenticate(headers)).toEqual({ userId: '7' });
    expect(await authWith(resolve).authenticate(headers, '1')).toEqual({ userId: '7' });
    expect(resolve.mock.calls).toEqual([['tok', undefined], ['tok', '1']]);
  });

  it('网页：来源是兄弟子域、没有来源，403，不解析', async () => {
    const resolve = seven();
    for (const origin of ['http://blog.test', undefined]) {
      expect(await authWith(resolve).authenticate({ cookie: 'cx_access=tok', origin })).toEqual({ status: 403 });
    }
    expect(resolve).not.toHaveBeenCalled();
  });

  it('什么都没带、头的前缀不对、坏的头配好的 Cookie：401，不解析', async () => {
    const resolve = seven();
    const good = { cookie: 'cx_access=tok', origin: PUBLIC_URL };
    for (const headers of [{}, { origin: PUBLIC_URL }, { authorization: 'Basic abc' }, { ...good, authorization: 'Basic abc' }]) {
      expect(await authWith(resolve).authenticate(headers)).toEqual({ status: 401 });
    }
    expect(resolve).not.toHaveBeenCalled();
  });

  it('401、403 原样返回；取不到公钥和意外错误返回 503，记一行原因，不带令牌', async () => {
    const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    for (const [error, status] of [
      [new UnauthorizedException(), 401],
      [new ForbiddenException(), 403],
      [new ServiceUnavailableException(), 503],
      [new Error('db down'), 503],
    ] as const) {
      expect(await authWith(async () => Promise.reject(error)).authenticate({ authorization: 'Bearer secret-token' })).toEqual({ status });
    }
    expect(log.mock.calls.map(String)).toEqual([expect.stringContaining('Service Unavailable'), expect.stringContaining('db down')]);
    expect(JSON.stringify(log.mock.calls)).not.toContain('secret-token');
  });
});
