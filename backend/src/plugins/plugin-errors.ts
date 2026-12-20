import { BadGatewayException, ForbiddenException, HttpException, NotFoundException } from '@nestjs/common';
import { PluginOutputError } from './plugin-output';

export class PluginNotFoundError extends Error {
  constructor() { super('插件不存在'); this.name = 'PluginNotFoundError'; }
}

export class PluginNotInstalledError extends Error {
  constructor() { super('请先安装这个插件'); this.name = 'PluginNotInstalledError'; }
}

export class PluginUnavailableError extends Error {
  constructor(reason: string) { super(reason); this.name = 'PluginUnavailableError'; }
}

// 其他错误原样抛出
export function toHttpException(err: unknown): HttpException {
  if (err instanceof PluginNotFoundError) return new NotFoundException('插件不存在');
  if (err instanceof PluginNotInstalledError) return new ForbiddenException('请先安装这个插件');
  if (err instanceof PluginUnavailableError) return new BadGatewayException('插件暂时不可用，请稍后再试');
  if (err instanceof PluginOutputError) return new BadGatewayException('插件返回的内容有问题，暂时打不开');
  throw err;
}
