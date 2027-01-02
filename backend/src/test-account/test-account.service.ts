import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { isUniqueViolation } from '../common/db.util';
import { CreditService, NEW_USER_GIFT_POINTS } from '../billing/credit.service';
import { PERSONAL_TABLES } from '../users/account-purge.service';
import { User } from '../users/entities/user.entity';
import { TEST_ACCOUNT_ID, TEST_ACCOUNT_NICKNAME } from './test-account.constants';

// 清空时保留：已连接的第三方账号和飞书笔记表位置（每天重新授权、重新建表代价太大）。
// 用自己的飞书应用连的除外，见 clearPluginConnections
const KEPT_TABLES: readonly string[] = ['plugin_connections', 'plugin_feishu_notes_targets'];

@Injectable()
export class TestAccountService {
  private readonly logger = new Logger(TestAccountService.name);

  constructor(
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    private readonly dataSource: DataSource,
    private readonly credits: CreditService,
  ) {}

  // 第一次切换时创建；并发创建靠部分唯一索引兜底，输的一方重读已有的那一行
  async ensureAccount(owner: Pick<User, 'timezone' | 'language'>): Promise<User> {
    const existing = await this.userRepo.findOne({ where: { isTest: true } });
    if (existing) return existing;
    try {
      const created = await this.userRepo.save(
        this.userRepo.create({
          id: TEST_ACCOUNT_ID,
          isTest: true,
          onboardedAt: new Date(),
          nickname: TEST_ACCOUNT_NICKNAME,
          timezone: owner.timezone,
          language: owner.language,
        }),
      );
      await this.credits.initNewUser(created.id);
      return created;
    } catch (err) {
      if (isUniqueViolation(err)) return this.userRepo.findOneOrFail({ where: { isTest: true } });
      throw err;
    }
  }

  // 整号清空，同一个事务；只作用于 is_test 为真的账户，传普通账户编号什么也不做
  async reset(userId: string): Promise<void> {
    await this.dataSource.transaction(async (em) => {
      const rows = await em.query('SELECT id FROM users WHERE id = $1 AND is_test = true FOR UPDATE', [userId]);
      if (rows.length === 0) return;
      // 表名来自常量清单，不含外来值
      await this.clearPluginConnections(em, userId);
      for (const table of PERSONAL_TABLES) {
        if (KEPT_TABLES.includes(table)) continue;
        await em.query(`DELETE FROM ${table} WHERE user_id = $1`, [userId]);
      }
      await em.query(
        `UPDATE users SET nickname = $2, assistant_name = NULL, avatar_url = NULL, user_prompt_habit = NULL,
                assistant_avatar = NULL, user_avatar = NULL,
                night_summary_time = DEFAULT, morning_greeting_time = DEFAULT, voice_reply_enabled = DEFAULT,
                sleep_start_time = DEFAULT, sleep_end_time = DEFAULT, work_start_time = DEFAULT, work_end_time = DEFAULT,
                updated_at = now()
          WHERE id = $1`,
        [userId, TEST_ACCOUNT_NICKNAME],
      );
      await this.credits.setBalance(userId, NEW_USER_GIFT_POINTS * 1000, 'test_account_reset', em);
    });
  }

  /** 用自己的飞书应用连的（含没连完的）：应用编号、密钥和笔记表位置一起删 */
  async clearPluginConnections(em: EntityManager, userId: string): Promise<void> {
    await em.query(
      `DELETE FROM plugin_feishu_notes_targets WHERE user_id = $1 AND (
         EXISTS (SELECT 1 FROM plugin_connections WHERE user_id = $1 AND plugin_id = 'feishu-notes' AND app_id IS NOT NULL)
         OR EXISTS (SELECT 1 FROM plugin_app_flows WHERE user_id = $1 AND plugin_id = 'feishu-notes'))`,
      [userId],
    );
    await em.query('DELETE FROM plugin_connections WHERE user_id = $1 AND app_id IS NOT NULL', [userId]);
    await em.query('DELETE FROM plugin_app_flows WHERE user_id = $1', [userId]);
  }

  async resetExisting(): Promise<void> {
    const account = await this.userRepo.findOne({ where: { isTest: true } });
    if (account) await this.reset(account.id);
  }

  // 每天 04:00（容器时区 Asia/Shanghai，和已注销账号的补扫同一个时间点）
  @Cron('0 4 * * *')
  async sweepDaily(): Promise<void> {
    try {
      await this.resetExisting();
    } catch (err) {
      this.logger.error(`测试账户每日清空失败：${(err as Error).message}`);
    }
  }
}
