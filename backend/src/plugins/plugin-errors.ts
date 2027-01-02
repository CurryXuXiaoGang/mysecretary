import { BadGatewayException, ForbiddenException, HttpException, NotFoundException } from '@nestjs/common';
import { PluginOutputError } from './plugin-output';
import { t } from '../i18n/messages';

export class PluginNotFoundError extends Error {
  constructor() { super('插件不存在'); this.name = 'PluginNotFoundError'; }
}

export class PluginNotInstalledError extends Error {
  constructor() { super('请先安装这个插件'); this.name = 'PluginNotInstalledError'; }
}

export class PluginUnavailableError extends Error {
  constructor(reason: string) { super(reason); this.name = 'PluginUnavailableError'; }
}

export class ReauthRequiredError extends Error {
  constructor() {
    super('续期凭证失效，需要重新授权');
    this.name = 'ReauthRequiredError';
  }
}

export type OwnAppErrorKind =
  'pending' | 'slow_down' | 'expired' | 'denied' | 'blocked' | 'approval' | 'gone' | 'lark' | 'scope' | 'setup' | 'invalid' | 'unreachable';

export class OwnAppError extends Error {
  constructor(readonly kind: OwnAppErrorKind, readonly code?: number) {
    super(`第三方答复：${kind}${code ? ` ${code}` : ''}`);
    this.name = 'OwnAppError';
  }
}

/** 用户自己的应用在对方那里已经没有了：要重新建 */
export class AppGoneError extends ReauthRequiredError {}

export class PluginNotConnectedError extends Error {
  readonly serviceName: string;
  constructor(serviceName: string) {
    super(`需要先在插件页连接${serviceName}`);
    this.name = 'PluginNotConnectedError';
    this.serviceName = serviceName;
  }
}

// 其他错误原样抛出
export function toHttpException(err: unknown): HttpException {
  if (err instanceof PluginNotFoundError) return new NotFoundException(t('plugin.notFound'));
  if (err instanceof PluginNotInstalledError) return new ForbiddenException(t('plugin.notInstalled'));
  if (err instanceof PluginUnavailableError) return new BadGatewayException(t('plugin.unavailable'));
  if (err instanceof PluginOutputError) return new BadGatewayException(t('plugin.badOutput'));
  throw err;
}
