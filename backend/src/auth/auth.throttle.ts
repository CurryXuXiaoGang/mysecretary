import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ThrottlerModuleOptions, normalizeIp } from '@nestjs/throttler';
import { type HeaderCarrier, TRUSTED_CLIENT_IP_KEYS_CONFIG, TrustedClientIpResolver, parseTrustedClientIpKeys } from './trusted-client-ip';

// 每个 IP 每分钟 10 次（ttl 毫秒），登录 / 注册 / 发码 / 重置密码共用同一个额度，
// 而不是默认的"每个接口各算各的"。
export function buildAuthThrottleOptions(resolver: TrustedClientIpResolver): ThrottlerModuleOptions {
  return {
    throttlers: [
      {
        name: 'default',
        ttl: 60_000,
        limit: 10,
        // 带有效服务密钥的博客服务器按访客 IP 计数；其余请求和库的默认实现一致，按连接来源 IP
        getTracker: (req: HeaderCarrier & { ip: string }) => resolver.visitorTracker(req) ?? normalizeIp(req.ip),
      },
      {
        // 排在 default 后面：访客自己超额时直接 429，不消耗这个共享的总上限
        name: 'service',
        ttl: 60_000,
        limit: 60,
        getTracker: () => 'service',
        skipIf: (context) => !resolver.hasValidKey(context.switchToHttp().getRequest()),
      },
    ],
    generateKey: (_context, tracker, throttlerName) => `auth:${throttlerName}:${tracker}`,
  };
}

// 配置写错就抛错，让后端启动失败；日志只写开启状态和个数，方便运维重启后确认配置生效
export function createAuthThrottleOptions(config: ConfigService): ThrottlerModuleOptions {
  const keys = parseTrustedClientIpKeys(config.get(TRUSTED_CLIENT_IP_KEYS_CONFIG));
  new Logger('AuthThrottle').log(keys.length > 0 ? `受信访客 IP 通道：已开启，${keys.length} 个密钥` : '受信访客 IP 通道：未开启');
  return buildAuthThrottleOptions(new TrustedClientIpResolver(keys));
}
