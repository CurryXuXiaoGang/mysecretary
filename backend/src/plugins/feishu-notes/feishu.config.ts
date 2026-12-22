import type { ConfigService } from '@nestjs/config';

export interface FeishuConfig {
  appId: string;
  appSecret: string;
  baseUrl: string;
  scopes: string;
  allowedUserIds: string[];
}

export function readFeishuConfig(config: Pick<ConfigService, 'get'>): FeishuConfig | null {
  const appId = config.get<string>('feishu.app_id');
  const appSecret = config.get<string>('feishu.app_secret');
  if (!appId || !appSecret) return null;

  const baseUrl = config.get<string>('feishu.base_url') ?? 'https://open.feishu.cn';
  const scopes = config.get<string>('feishu.scopes') ?? 'offline_access bitable:app';
  const rawIds = (config.get<unknown[]>('feishu_notes.allowed_user_ids') ?? []) as unknown[];
  const allowedUserIds = rawIds.map(String);

  return { appId, appSecret, baseUrl, scopes, allowedUserIds };
}
