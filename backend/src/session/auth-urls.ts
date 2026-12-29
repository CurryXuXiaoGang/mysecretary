import { ConfigService } from '@nestjs/config';

export const DEFAULT_LOGIN_URL = 'https://curryxu.com';

const origin = (value: unknown): string => new URL(String(value)).origin;

// 登录服务的地址：令牌签发方、公钥地址、网页 CSP 的 connect-src 都从它得出
export function loginUrl(config: ConfigService): string {
  return origin(config.get('auth.login_url') || DEFAULT_LOGIN_URL);
}

// 秘书自己的地址：校验 Cookie 写请求和语音握手的 Origin，网页 CSP 里的语音地址也从它得出。没配就启动失败
export function publicUrl(config: ConfigService): string {
  const value = config.get<string>('app.public_url');
  if (!value) throw new Error('缺少配置项 app.public_url（秘书自己的地址，例如 https://mysecretary.curryxu.com）');
  return origin(value);
}
