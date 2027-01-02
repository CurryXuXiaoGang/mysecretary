import type { ConfigService } from '@nestjs/config';

export interface FeishuConfig {
  /** 全局应用，只给按原办法连接的老连接用；没配就只影响它们 */
  appId: string;
  appSecret: string;
  baseUrl: string;
  accountsUrl: string;
  scopes: string;
  /** 用户编号；'*' 表示所有人 */
  allowedUserIds: string[];
}

export function readFeishuConfig(config: Pick<ConfigService, 'get'>): FeishuConfig {
  return {
    appId: config.get<string>('feishu.app_id') ?? '',
    appSecret: config.get<string>('feishu.app_secret') ?? '',
    baseUrl: config.get<string>('feishu.base_url') ?? 'https://open.feishu.cn',
    accountsUrl: config.get<string>('feishu.accounts_url') ?? 'https://accounts.feishu.cn',
    scopes: config.get<string>('feishu.scopes') ?? 'offline_access bitable:app',
    allowedUserIds: (config.get<unknown[]>('feishu_notes.allowed_user_ids') ?? []).map(String),
  };
}
