import { describe, it, expect } from 'vitest';
import { ThrottlerOptions } from '@nestjs/throttler';
import { buildAuthThrottleOptions } from './auth.throttle';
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
