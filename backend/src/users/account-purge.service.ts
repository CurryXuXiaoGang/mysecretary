import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource, EntityManager } from 'typeorm';

export interface PurgeResult {
  // 这次实际删除或置空了多少行；0 表示没有任何东西需要清
  affectedRows: number;
}

// 按用户编号归属、注销时整表删除的表。订单、点数流水、点数余额不在这里：它们要留作交易记录。
export const PERSONAL_TABLES = ['quota_usage_logs', 'chat_messages', 'tasks', 'task_undo_batches', 'calendar_sync_acks', 'batch_compute_logs', 'user_feedback', 'plugin_installations', 'plugin_ai_news_digests', 'plugin_connections', 'plugin_oauth_states', 'plugin_feishu_notes_targets', 'user_plugins', 'plugin_records', 'plugin_daily_content'] as const;

@Injectable()
export class AccountPurgeService {
  private readonly logger = new Logger(AccountPurgeService.name);

  constructor(private readonly dataSource: DataSource) {}

  // 收到注销通知：置为已注销并清除个人数据，同一个事务，任何一步失败都整体回滚。可重复执行。
  // 还没进过秘书的编号插一行已注销的占位资料，这样它没过期的令牌建不出新资料
  async purgeUser(userId: string): Promise<void> {
    await this.dataSource.transaction(async (em) => {
      await em.query('INSERT INTO users (id, status) VALUES ($1, 2) ON CONFLICT (id) DO NOTHING', [userId]);
      await em.query('UPDATE users SET status = 2, updated_at = now() WHERE id = $1 AND status <> 2 AND is_test = false', [userId]);
      await this.purgeWhere(em, ' AND id = $1', [userId]);
    });
  }

  // 对所有已注销账号再清一遍：清掉上线前就已注销的旧账号，和注销之后才写进来的残留。重复执行没有副作用
  async purgeDeactivated(): Promise<PurgeResult> {
    return this.dataSource.transaction(async (em) => ({ affectedRows: await this.purgeWhere(em, '', []) }));
  }

  @Cron('0 4 * * *')
  async sweepDeactivated(): Promise<void> {
    try {
      const { affectedRows } = await this.purgeDeactivated();
      if (affectedRows > 0) this.logger.log(`已注销账号补扫：清理了 ${affectedRows} 行残留数据`);
    } catch (err) {
      this.logger.error(`已注销账号补扫失败：${(err as Error).message}`);
    }
  }

  // extra 是附加在「status = 2」之后的固定条件（不含任何外来值，外来值都走 params）
  private async purgeWhere(em: EntityManager, extra: string, params: unknown[]): Promise<number> {
    const scope = `SELECT id FROM users WHERE status = 2${extra}`;
    let affected = 0;
    const run = async (sql: string) => {
      const result = await em.query(sql, params);
      // TypeORM 的 DELETE / UPDATE 返回 [行, 受影响行数]
      if (Array.isArray(result) && typeof result[1] === 'number') affected += result[1];
    };

    for (const table of PERSONAL_TABLES) {
      await run(`DELETE FROM ${table} WHERE user_id IN (${scope})`);
    }
    // 订单留着（退款、开票、交易记录保存），但苹果内购的原始凭据可能含个人信息，清掉
    await run(`UPDATE purchase_orders SET raw_receipt = NULL, updated_at = now() WHERE raw_receipt IS NOT NULL AND user_id IN (${scope})`);
    await run(
      `UPDATE users SET nickname = NULL, assistant_name = NULL, avatar_url = NULL, user_prompt_habit = NULL,
              assistant_avatar = NULL, user_avatar = NULL, updated_at = now()
        WHERE status = 2${extra}
          AND (nickname IS NOT NULL OR assistant_name IS NOT NULL OR avatar_url IS NOT NULL
               OR assistant_avatar IS NOT NULL OR user_avatar IS NOT NULL OR user_prompt_habit IS NOT NULL)`,
    );
    // ponytail: 切换稳定前旧的身份列还在库里，注销仍要清掉；删列的那个迁移合并时把这段一起删掉
    const legacy: unknown[] = await em.query(
      "SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'users' AND column_name = 'password_hash'",
    );
    if (legacy.length > 0) {
      await run(
        `UPDATE users SET email = NULL, password_hash = NULL, wechat_unionid = NULL, wechat_openid = NULL
          WHERE status = 2${extra} AND (email IS NOT NULL OR password_hash IS NOT NULL OR wechat_unionid IS NOT NULL)`,
      );
    }
    return affected;
  }
}
