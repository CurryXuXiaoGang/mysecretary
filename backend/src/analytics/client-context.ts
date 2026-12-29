import { AsyncLocalStorage } from 'async_hooks';
import type { NextFunction, Request, Response } from 'express';
import { NUMERIC_VERSION_PATTERN } from '../client-errors/report';

export const CLIENT_PLATFORMS = ['android', 'ios', 'web'] as const;
export type ClientPlatform = (typeof CLIENT_PLATFORMS)[number];

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 这次请求是哪个客户端、哪个会话发的；没带或不合规的是 null */
export interface ClientContext {
  sessionId: string | null;
  platform: ClientPlatform | null;
  appVersion: string | null;
  /** 开发调试版带 X-Usage: off：这次请求什么都不记 */
  usageOff: boolean;
}

const storage = new AsyncLocalStorage<ClientContext>();

export function isPlatform(value: unknown): value is ClientPlatform {
  return CLIENT_PLATFORMS.includes(value as ClientPlatform);
}

export function isAppVersion(value: unknown): value is string {
  return typeof value === 'string' && NUMERIC_VERSION_PATTERN.test(value);
}

export function clientContextMiddleware(req: Request, _res: Response, next: NextFunction): void {
  const session = req.headers['x-session-id'];
  const platform = req.headers['x-client-platform'];
  const version = req.headers['x-app-version'];
  storage.run(
    {
      sessionId: typeof session === 'string' && UUID_RE.test(session) ? session : null,
      platform: isPlatform(platform) ? platform : null,
      appVersion: isAppVersion(version) ? version : null,
      usageOff: req.headers['x-usage'] === 'off',
    },
    next,
  );
}

/** 不在请求里（定时任务）时是 null */
export function currentClient(): ClientContext | null {
  return storage.getStore() ?? null;
}
