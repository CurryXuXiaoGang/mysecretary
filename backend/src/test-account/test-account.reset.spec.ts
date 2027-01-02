import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { CreditService, NEW_USER_GIFT_POINTS } from '../billing/credit.service';
import { CreditTransaction } from '../billing/entities/credit-transaction.entity';
import { UserCredits } from '../billing/entities/user-credits.entity';
import { User } from '../users/entities/user.entity';
import { PURGE_ENTITIES } from '../users/testing/purge-entities';
import { TestAccountService } from './test-account.service';
import { testAnalytics } from '../analytics/testing/analytics-stub';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource(PURGE_ENTITIES);

const CLEARED = ['chat_messages', 'tasks', 'calendar_sync_acks', 'batch_compute_logs', 'quota_usage_logs', 'user_feedback', 'plugin_installations', 'plugin_ai_news_digests', 'plugin_oauth_states', 'review_advices', 'review_label_claims', 'review_labels'] as const;
const KEPT = ['plugin_connections', 'plugin_feishu_notes_targets'] as const;
const INITIAL = NEW_USER_GIFT_POINTS * 1000;

describe.skipIf(!ds)('TestAccountService.reset：整号清空', () => {
  let credits: CreditService;
  let service: TestAccountService;

  beforeEach(async () => {
    vi.restoreAllMocks();
    await ds!.query(
      'TRUNCATE user_feedback, quota_usage_logs, calendar_sync_acks, batch_compute_logs, chat_messages, task_undo_operations, task_undo_batches, tasks, credit_transactions, user_credits, purchase_orders, credit_packages, plugin_installations, plugin_ai_news_digests, plugin_connections, plugin_oauth_states, plugin_app_flows, plugin_feishu_notes_targets, review_advices, review_label_claims, review_labels, users RESTART IDENTITY CASCADE',
    );
    credits = new CreditService(ds!.getRepository(UserCredits), ds!.getRepository(CreditTransaction), ds!, testAnalytics());
    service = new TestAccountService(ds!.getRepository(User), ds!, credits);
  });
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  // 什么个人数据都有的账户；isTest 为假时是普通账户（用来确认不会被动到）
  async function seedAccount(opts: { isTest: boolean; balance?: number }): Promise<string> {
    const rows = await ds!.query(
      `INSERT INTO users (is_test, nickname, assistant_name, avatar_url, user_prompt_habit, timezone, language, voice_reply_enabled, night_summary_time, assistant_avatar, user_avatar)
       VALUES ($1, '改过的昵称', '阿福', 'avatar-3', '习惯', 'America/New_York', 'en', false, '22:30:00', 'line_1', 'owner_2') RETURNING id`,
      [opts.isTest],
    );
    const id = String(rows[0].id);
    const balance = opts.balance ?? 5000;
    await ds!.query(`INSERT INTO chat_messages (user_id, role, content) VALUES ($1, 1, '你好')`, [id]);
    await ds!.query(`INSERT INTO tasks (user_id, level, title, period_start, period_end, source) VALUES ($1, 4, '任务', '2026-12-03', '2026-12-03', 1)`, [id]);
    await ds!.query(`INSERT INTO calendar_sync_acks (user_id, sync_date, task_count, status) VALUES ($1, '2026-12-03', 1, 1)`, [id]);
    await ds!.query(`INSERT INTO batch_compute_logs (user_id, run_date, window_start, window_end, status) VALUES ($1, '2026-12-03', '2026-12-03', '2027-01-02', 1)`, [id]);
    await ds!.query(`INSERT INTO quota_usage_logs (user_id, source) VALUES ($1, 'credit')`, [id]);
    await ds!.query(`INSERT INTO user_feedback (user_id, category, content, status) VALUES ($1, 'bug', '反馈', 'pending')`, [id]);
    await ds!.query(`INSERT INTO plugin_installations (user_id, plugin_id, installed_at) VALUES ($1, 'feishu-notes', now())`, [id]);
    await ds!.query(`INSERT INTO plugin_ai_news_digests (user_id, digest_date, status, claimed_at) VALUES ($1, '2026-12-20', 'ready', now())`, [id]);
    await ds!.query(
      `INSERT INTO plugin_oauth_states (state, user_id, plugin_id, code_verifier, consented_at, expires_at)
       VALUES ($2, $1, 'feishu-notes', 'cv', now(), now() + interval '10 minutes')`,
      [id, `state-${id}`],
    );
    await ds!.query(`INSERT INTO plugin_connections (user_id, plugin_id, status, consented_at) VALUES ($1, 'feishu-notes', 'connected', now())`, [id]);
    await ds!.query(`INSERT INTO plugin_feishu_notes_targets (user_id, app_token, table_id, table_url) VALUES ($1, 'tok', 'tid', 'https://example.com')`, [id]);
    await ds!.query(`INSERT INTO review_advices (user_id, month, body) VALUES ($1, '2026-12', '少排一点')`, [id]);
    await ds!.query(`INSERT INTO review_label_claims (user_id, claimed_at) VALUES ($1, now())`, [id]);
    await ds!.query(`INSERT INTO review_labels (user_id, title_hash, major) VALUES ($1, 'hash', 'health')`, [id]);
    await ds!.query(`INSERT INTO user_credits (user_id, balance) VALUES ($1, $2)`, [id, balance]);
    await ds!.getRepository(CreditTransaction).save({ userId: id, deltaMilliPoints: -1000, reason: 'consume', balanceAfter: balance });
    return id;
  }
  const count = async (table: string, id: string) =>
    Number((await ds!.query(`SELECT count(*)::int AS n FROM ${table} WHERE user_id = $1`, [id]))[0].n);
  const balanceOf = async (id: string) => Number((await ds!.query('SELECT balance FROM user_credits WHERE user_id = $1', [id]))[0].balance);
  const resetTx = async (id: string) =>
    (await ds!.query(`SELECT delta_milli_points, balance_after FROM credit_transactions WHERE user_id = $1 AND reason = 'test_account_reset'`, [id])) as Array<{ delta_milli_points: string; balance_after: string }>;

  it('新用户赠点是 50 点（清空把余额恢复到同一个数）', () => {
    expect(NEW_USER_GIFT_POINTS).toBe(50);
  });

  it('内容被清空：聊天、任务、同步回执、排期日志、用量日志、反馈、插件安装、新闻缓存、授权中间状态、复盘建议、复盘归类', async () => {
    const id = await seedAccount({ isTest: true });
    await service.reset(id);
    for (const table of CLEARED) expect(await count(table, id), table).toBe(0);
  });

  it('飞书连接和笔记表位置保留，安装记录没了', async () => {
    const id = await seedAccount({ isTest: true });
    await service.reset(id);
    for (const table of KEPT) expect(await count(table, id), table).toBe(1);
    expect(await count('plugin_installations', id)).toBe(0);
  });

  it('资料恢复成初始值，时区和语言不动，账户本身还在', async () => {
    const id = await seedAccount({ isTest: true });
    await service.reset(id);
    const row = (await ds!.query('SELECT * FROM users WHERE id = $1', [id]))[0];
    expect(row).toMatchObject({
      is_test: true,
      status: 1,
      nickname: '测试账户',
      assistant_name: null,
      avatar_url: null,
      assistant_avatar: null,
      user_avatar: null,
      user_prompt_habit: null,
      voice_reply_enabled: true,
      night_summary_time: '21:00:00',
      timezone: 'America/New_York',
      language: 'en',
    });
  });

  it('余额低于初始值：恢复到初始值，记一条 test_account_reset 流水，delta 是正的差额', async () => {
    const id = await seedAccount({ isTest: true, balance: 5000 });
    await service.reset(id);
    expect(await balanceOf(id)).toBe(INITIAL);
    const tx = await resetTx(id);
    expect(tx).toHaveLength(1);
    expect(Number(tx[0].delta_milli_points)).toBe(INITIAL - 5000);
    expect(Number(tx[0].balance_after)).toBe(INITIAL);
  });

  it('余额恰好是初始值：不新增流水', async () => {
    const id = await seedAccount({ isTest: true, balance: INITIAL });
    await service.reset(id);
    expect(await balanceOf(id)).toBe(INITIAL);
    expect(await resetTx(id)).toHaveLength(0);
  });

  it('充值过、余额高于初始值：同样回到初始值，delta 是负的', async () => {
    const id = await seedAccount({ isTest: true, balance: 80_000 });
    await service.reset(id);
    expect(await balanceOf(id)).toBe(INITIAL);
    expect(Number((await resetTx(id))[0].delta_milli_points)).toBe(INITIAL - 80_000);
  });

  it('原来的点数流水保留', async () => {
    const id = await seedAccount({ isTest: true });
    await service.reset(id);
    expect(await count('credit_transactions', id)).toBe(2);
  });

  it('只清测试账户：普通账户的数据一条不动，对普通账户编号调用也什么都不做', async () => {
    const test = await seedAccount({ isTest: true });
    const normal = await seedAccount({ isTest: false });
    await service.reset(test);
    await service.reset(normal);
    for (const table of CLEARED) expect(await count(table, normal), table).toBe(1);
    expect(await balanceOf(normal)).toBe(5000);
  });

  it('清除失败时整体回滚：数据和资料都保持原样', async () => {
    const id = await seedAccount({ isTest: true });
    vi.spyOn(credits, 'setBalance').mockRejectedValueOnce(new Error('boom'));
    await expect(service.reset(id)).rejects.toThrow('boom');
    for (const table of CLEARED) expect(await count(table, id), table).toBe(1);
    expect((await ds!.query('SELECT nickname FROM users WHERE id = $1', [id]))[0].nickname).toBe('改过的昵称');
  });

  it('聊天中途清空之后，仍然能保存助手回复并按本轮扣点', async () => {
    const id = await seedAccount({ isTest: true });
    await service.reset(id);
    await ds!.query(`INSERT INTO chat_messages (user_id, role, content) VALUES ($1, 2, '已清空')`, [id]);
    await credits.consume(id, 4500, 'chat');
    expect(await count('chat_messages', id)).toBe(1);
    expect(await balanceOf(id)).toBe(INITIAL - 1000);
  });

  it('resetExisting：没有测试账户时什么也不做，有就清空', async () => {
    await expect(service.resetExisting()).resolves.toBeUndefined();
    const id = await seedAccount({ isTest: true });
    await service.resetExisting();
    expect(await count('chat_messages', id)).toBe(0);
  });

  it('每天 04:00 由定时任务调用，出错只记日志', async () => {
    const options = Reflect.getMetadata('SCHEDULE_CRON_OPTIONS', TestAccountService.prototype.sweepDaily);
    expect(options.cronTime).toBe('0 4 * * *');
    vi.spyOn(service, 'resetExisting').mockRejectedValueOnce(new Error('db down'));
    await expect(service.sweepDaily()).resolves.toBeUndefined();
  });
});
