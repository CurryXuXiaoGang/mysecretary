import { ThrottlerModuleOptions } from '@nestjs/throttler';

// 每个 IP 每分钟 10 次（ttl 毫秒），登录 / 注册 / 发码 / 重置密码共用同一个额度，
// 而不是默认的"每个接口各算各的"。
export function buildAuthThrottleOptions(): ThrottlerModuleOptions {
  return {
    throttlers: [{ ttl: 60_000, limit: 10 }],
    generateKey: (_context, tracker, throttlerName) => `auth:${throttlerName}:${tracker}`,
  };
}
