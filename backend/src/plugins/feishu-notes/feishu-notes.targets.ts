import { DataSource, EntityManager } from 'typeorm';

export class FeishuNotesTargets {
  constructor(private readonly ds: DataSource) {}

  async get(userId: string): Promise<{ appToken: string; tableId: string; tableUrl: string } | null> {
    const rows = (await this.ds.query(
      `SELECT app_token, table_id, table_url
       FROM plugin_feishu_notes_targets
       WHERE user_id = $1`,
      [userId],
    )) as { app_token: string; table_id: string; table_url: string }[];
    if (rows.length === 0) return null;
    const r = rows[0];
    return { appToken: r.app_token, tableId: r.table_id, tableUrl: r.table_url };
  }

  async save(
    userId: string,
    t: { appToken: string; tableId: string; tableUrl: string },
  ): Promise<void> {
    await this.ds.query(
      `INSERT INTO plugin_feishu_notes_targets (user_id, app_token, table_id, table_url)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id) DO UPDATE
         SET app_token  = EXCLUDED.app_token,
             table_id   = EXCLUDED.table_id,
             table_url  = EXCLUDED.table_url,
             updated_at = now()`,
      [userId, t.appToken, t.tableId, t.tableUrl],
    );
  }

  async deleteFor(userId: string, manager: EntityManager): Promise<void> {
    await manager.query(
      'DELETE FROM plugin_feishu_notes_targets WHERE user_id = $1',
      [userId],
    );
  }
}
