import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AnalyticsService } from '../analytics/analytics.service';
import type { PluginProvider } from './plugin.types';

@Injectable()
export class PluginInstallationsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly analytics: AnalyticsService,
  ) {}

  async installedIds(userId: string): Promise<Set<string>> {
    const rows: { plugin_id: string }[] = await this.dataSource.query(
      'SELECT plugin_id FROM plugin_installations WHERE user_id = $1',
      [userId],
    );
    return new Set(rows.map(r => r.plugin_id));
  }

  /** 用过的插件编号：现在装着的，加上任何一个任务记着的方案 */
  async usedIds(userId: string): Promise<Set<string>> {
    const rows: { id: string }[] = await this.dataSource.query(
      `SELECT plugin_id AS id FROM plugin_installations WHERE user_id = $1
       UNION SELECT plan_id FROM tasks WHERE user_id = $1 AND plan_id IS NOT NULL`,
      [userId],
    );
    return new Set(rows.map(r => r.id));
  }

  /** 这个账户在哪些插件上存着东西：装着的，加上连着账号的 */
  async storedIds(userId: string): Promise<Set<string>> {
    const rows: { id: string }[] = await this.dataSource.query(
      `SELECT plugin_id AS id FROM plugin_installations WHERE user_id = $1
       UNION SELECT plugin_id FROM plugin_connections WHERE user_id = $1`,
      [userId],
    );
    return new Set(rows.map(r => r.id));
  }

  async isInstalled(userId: string, pluginId: string): Promise<boolean> {
    const rows: unknown[] = await this.dataSource.query(
      'SELECT 1 FROM plugin_installations WHERE user_id = $1 AND plugin_id = $2 LIMIT 1',
      [userId, pluginId],
    );
    return rows.length > 0;
  }

  async install(userId: string, pluginId: string): Promise<void> {
    const inserted: unknown[] = await this.dataSource.query(
      'INSERT INTO plugin_installations (user_id, plugin_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING 1',
      [userId, pluginId],
    );
    if (inserted.length > 0) void this.analytics.record(userId, 'plugin_installed', { plugin: pluginId });
  }

  // 同一事务：先删安装行，再调插件方钩子（hook 可在同一事务里删自己的表）；
  // 无论是否安装，都清掉该用户该插件的连接和 oauth state（幂等防御）；
  // 若未安装则不调 hook，幂等成功
  async uninstall(userId: string, provider: PluginProvider): Promise<void> {
    const removed = await this.dataSource.transaction(async (manager) => {
      const result: unknown = await manager.query(
        'DELETE FROM plugin_installations WHERE user_id = $1 AND plugin_id = $2',
        [userId, provider.manifest.id],
      );
      // TypeORM DELETE 返回 [rows, affectedRows]
      const affected = Array.isArray(result) && typeof result[1] === 'number' ? result[1] : 0;
      // 无论是否安装都清理（防御性，幂等）
      await manager.query(
        'DELETE FROM plugin_connections WHERE user_id = $1 AND plugin_id = $2',
        [userId, provider.manifest.id],
      );
      await manager.query(
        'DELETE FROM plugin_app_flows WHERE user_id = $1 AND plugin_id = $2',
        [userId, provider.manifest.id],
      );
      await manager.query(
        'DELETE FROM plugin_oauth_states WHERE user_id = $1 AND plugin_id = $2',
        [userId, provider.manifest.id],
      );
      if (affected > 0) {
        await provider.onUninstall(userId, manager);
      }
      return affected > 0;
    });
    if (removed) void this.analytics.record(userId, 'plugin_uninstalled', { plugin: provider.manifest.id });
  }
}
