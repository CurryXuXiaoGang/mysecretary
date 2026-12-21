import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { ConnectionStatus } from './plugin.types';

@Injectable()
export class PluginConnectionService {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * 读取 plugin_connections 表，返回每个 pluginId 的连接状态。
   * 表里没有该用户该插件的行时，Map 中该键不存在，调用方应视为 'none'。
   */
  async statusFor(userId: string, pluginIds: string[]): Promise<Map<string, ConnectionStatus>> {
    const result = new Map<string, ConnectionStatus>();
    if (pluginIds.length === 0) return result;
    const rows = await this.dataSource.query<Array<{ plugin_id: string; status: string }>>(
      `SELECT plugin_id, status
         FROM plugin_connections
        WHERE user_id = $1::bigint
          AND plugin_id = ANY($2)`,
      [userId, pluginIds],
    );
    for (const row of rows) {
      result.set(row.plugin_id, row.status as ConnectionStatus);
    }
    return result;
  }
}
