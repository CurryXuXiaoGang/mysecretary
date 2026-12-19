import { describe, it, expect, vi, afterEach } from 'vitest';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ThrottlerOptions } from '@nestjs/throttler';
import { buildAuthThrottleOptions, createAuthThrottleOptions } from './auth.throttle';
import { TrustedClientIpResolver } from './trusted-client-ip';

describe('buildAuthThrottleOptions', () => {
  const { throttlers } = buildAuthThrottleOptions(new TrustedClientIpResolver([])) as { throttlers: ThrottlerOptions[] };

  it('has a per-IP limiter of 10 a minute, then a shared service limiter of 60 a minute', () => {
    expect(throttlers.map((t) => [t.name, t.ttl, t.limit])).toEqual([
      ['default', 60_000, 10],
      ['service', 60_000, 60],
    ]);
  });
});

describe('createAuthThrottleOptions', () => {
  const KEY_A = 'test-service-key-0123456789abcdefXYZ';
  const KEY_B = 'other-service-key-0123456789abcdefXYZ';
  const configWith = (value: unknown) => ({ get: vi.fn().mockReturnValue(value) }) as unknown as ConfigService;

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reads auth.trusted_client_ip_keys from the config', () => {
    const config = configWith(undefined);
    createAuthThrottleOptions(config);
    expect(config.get).toHaveBeenCalledWith('auth.trusted_client_ip_keys');
  });

  it('logs only whether the channel is on and how many keys it has, never the keys', () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    createAuthThrottleOptions(configWith([KEY_A, KEY_B]));
    createAuthThrottleOptions(configWith(undefined));
    expect(log.mock.calls.map(([message]) => message)).toEqual([
      '受信访客 IP 通道：已开启，2 个密钥',
      '受信访客 IP 通道：未开启',
    ]);
  });

  it('refuses to build the options for a bad config, without echoing it', () => {
    const attempt = () => createAuthThrottleOptions(configWith([KEY_A, 'too-short-secret']));
    expect(attempt).toThrow('auth.trusted_client_ip_keys 第 2 项太短');
    try {
      attempt();
    } catch (err) {
      expect((err as Error).message).not.toContain('too-short-secret');
      expect((err as Error).message).not.toContain(KEY_A);
    }
  });
});
