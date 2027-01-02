import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { PURGE_ENTITIES } from './testing/purge-entities';
import { TEST_SUBJECT_KEY, testAnalytics } from '../analytics/testing/analytics-app';
import { AccountPurgeService } from './account-purge.service';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource(PURGE_ENTITIES);

const PERSONAL_TABLES = ['chat_messages', 'tasks', 'task_undo_batches', 'calendar_sync_acks', 'batch_compute_logs', 'quota_usage_logs', 'user_feedback', 'plugin_installations', 'plugin_ai_news_digests', 'plugin_connections', 'plugin_oauth_states', 'plugin_app_flows', 'plugin_feishu_notes_targets', 'user_plugins', 'plugin_records', 'plugin_daily_content', 'review_advices', 'review_label_claims', 'review_labels', 'market_reports'] as const;
const KEPT_TABLES = ['purchase_orders', 'credit_transactions', 'user_credits'] as const;

describe.skipIf(!ds)('AccountPurgeService（注销时清除个人数据）', () => {
  let service: AccountPurgeService;

  beforeEach(async () => {
    vi.restoreAllMocks();
    await ds!.query(
      'TRUNCATE user_feedback, quota_usage_logs, calendar_sync_acks, batch_compute_logs, chat_messages, task_undo_operations, task_undo_batches, tasks, credit_transactions, user_credits, purchase_orders, credit_packages, plugin_installations, plugin_ai_news_digests, plugin_connections, plugin_oauth_states, plugin_app_flows, plugin_feishu_notes_targets, user_plugins, plugin_records, plugin_daily_content, review_advices, review_label_claims, review_labels, market_reports, market_plugins, usage_events, users RESTART IDENTITY CASCADE',
    );
    service = new AccountPurgeService(ds!, testAnalytics(ds!, TEST_SUBJECT_KEY));
  });
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  // 一个什么个人数据都有的用户
  async function seedUser(email: string, opts: { status?: number } = {}): Promise<string> {
    const rows = await ds!.query(
      `INSERT INTO users (nickname, assistant_name, avatar_url, user_prompt_habit, timezone, status, assistant_avatar, user_avatar)
       VALUES ('小明', '阿福', 'avatar-3', '喜欢早上开会', 'America/New_York', $1, 'line_1', 'owner_2') RETURNING id`,
      [opts.status ?? 1],
    );
    const id = String(rows[0].id);
    const msg = await ds!.query(`INSERT INTO chat_messages (user_id, role, content) VALUES ($1, 1, '我想学钢琴'), ($1, 2, '好的') RETURNING id`, [id]);
    const parent = await ds!.query(
      `INSERT INTO tasks (user_id, level, title, period_start, period_end, source) VALUES ($1, 2, '练琴月', '2026-12-01', '2026-12-31', 1) RETURNING id`,
      [id],
    );
    await ds!.query(
      `INSERT INTO tasks (user_id, parent_id, level, title, period_start, period_end, source) VALUES ($1, $2, 4, '练琴', '2026-12-03', '2026-12-03', 1), ($1, $2, 4, '练琴2', '2026-12-04', '2026-12-04', 3)`,
      [id, parent[0].id],
    );
    await ds!.query(`INSERT INTO calendar_sync_acks (user_id, sync_date, task_count, status) VALUES ($1, '2026-12-03', 2, 1)`, [id]);
    await ds!.query(`INSERT INTO batch_compute_logs (user_id, run_date, window_start, window_end, status) VALUES ($1, '2026-12-03', '2026-12-03', '2027-01-02', 1)`, [id]);
    await ds!.query(`INSERT INTO quota_usage_logs (user_id, chat_message_id, source) VALUES ($1, $2, 'credit')`, [id, msg[0].id]);
    await ds!.query(
      `INSERT INTO user_feedback (user_id, category, content, status) VALUES ($1, 'bug', '待同步的反馈', 'pending'), ($1, 'idea', '同步中的反馈', 'syncing'), ($1, 'other', '已同步的反馈', 'created')`,
      [id],
    );
    const undoBatch = await ds!.query(
      `INSERT INTO task_undo_batches (user_id, batch_key, source_message_id) VALUES ($1, $2, $3) RETURNING id`,
      [id, `batch-${email}`, msg[0].id],
    );
    await ds!.query(`INSERT INTO market_reports (user_id, market_id, text) VALUES ($1, 'm-abc12345', '有问题')`, [id]);
    await ds!.query(
      `INSERT INTO task_undo_operations (batch_id, kind, task_id, after_state) VALUES ($1, 'create', $2, '{"title":"练琴"}')`,
      [undoBatch[0].id, parent[0].id],
    );
    await ds!.query(
      `INSERT INTO purchase_orders (user_id, platform, channel, channel_order_id, trade_no, idempotency_key, status, amount_cents, credit_count, raw_receipt)
       VALUES ($1, 'android', 'alipay', $2, $3, $2, 2, 500, 500, 'RAW-RECEIPT-WITH-APPLE-DATA')`,
      [id, `ap-${email}`, `trade-${email}`],
    );
    await ds!.query(`INSERT INTO credit_transactions (user_id, delta_milli_points, reason, balance_after) VALUES ($1, 500000, 'purchase', 500000)`, [id]);
    await ds!.query(`INSERT INTO user_credits (user_id, balance) VALUES ($1, 321000)`, [id]);
    await ds!.query(`INSERT INTO plugin_installations (user_id, plugin_id, installed_at) VALUES ($1, 'ai-news', now())`, [id]);
    await ds!.query(
      `INSERT INTO plugin_ai_news_digests (user_id, digest_date, status, claimed_at) VALUES ($1, '2026-12-20', 'ready', now())`,
      [id],
    );
    await ds!.query(
      `INSERT INTO plugin_connections (user_id, plugin_id, status, consented_at) VALUES ($1, 'feishu-notes', 'connected', now())`,
      [id],
    );
    await ds!.query(
      `INSERT INTO plugin_oauth_states (state, user_id, plugin_id, code_verifier, consented_at, expires_at)
       VALUES ($2, $1, 'feishu-notes', 'cv', now(), now() + interval '10 minutes')`,
      [id, `state-${id}`],
    );
    await ds!.query(
      `INSERT INTO plugin_feishu_notes_targets (user_id, app_token, table_id, table_url) VALUES ($1, 'tok', 'tid', 'https://example.com')`,
      [id],
    );
    // 自建插件相关数据
    const pluginId = `u-${email.slice(0, 8)}`;
    await ds!.query(
      `INSERT INTO user_plugins (id, user_id, package) VALUES ($1, $2, '{"version":1}')`,
      [pluginId, id],
    );
    await ds!.query(
      `INSERT INTO plugin_records (user_id, plugin_id, day, data) VALUES ($1, $2, '2026-12-24', '{"f1":"test"}')`,
      [id, pluginId],
    );
    await ds!.query(
      `INSERT INTO plugin_daily_content (user_id, plugin_id, day, body, settings_hash) VALUES ($1, $2, '2026-12-24', 'body', 'hash64chars0000000000000000000000000000000000000000000000000000')`,
      [id, pluginId],
    );
    await ds!.query(
      `INSERT INTO plugin_app_flows (user_id, plugin_id, phase, total_steps, consented_at) VALUES ($1, 'feishu-notes', 'register', 2, now())`,
      [id],
    );
    await ds!.query(`INSERT INTO review_advices (user_id, month, body) VALUES ($1, '2026-12', '少排一点')`, [id]);
    await ds!.query(`INSERT INTO review_label_claims (user_id, claimed_at) VALUES ($1, now())`, [id]);
    await ds!.query(`INSERT INTO review_labels (user_id, title_hash, major) VALUES ($1, 'hash', 'health')`, [id]);
    return id;
  }

  const count = async (table: string, userId: string) => Number((await ds!.query(`SELECT count(*)::int AS n FROM ${table} WHERE user_id = $1`, [userId]))[0].n);
  const usageEvents = async () => (await ds!.query('SELECT count(*)::int AS n FROM usage_events'))[0].n;
  const userRow = async (id: string) => (await ds!.query('SELECT * FROM users WHERE id = $1', [id]))[0];
  const snapshot = async (userId: string) => ({
    tables: await Promise.all([...PERSONAL_TABLES, ...KEPT_TABLES].map((t) => count(t, userId))),
    user: await userRow(userId),
  });

  describe('purgeUser', () => {
    it('反馈记录（含待同步和同步中的）一并删除，其他用户的反馈不动', async () => {
      const id = await seedUser('a@example.com');
      const other = await seedUser('b@example.com');

      await service.purgeUser(id);

      expect(await count('user_feedback', id)).toBe(0);
      expect(await count('user_feedback', other)).toBe(3);
    });

    it('撤销历史一并删除，批次下的操作记录随批次级联删除，其他用户的不动', async () => {
      const id = await seedUser('a@example.com');
      const other = await seedUser('b@example.com');
      const ops = await ds!.query(
        'SELECT o.id FROM task_undo_operations o JOIN task_undo_batches b ON b.id = o.batch_id WHERE b.user_id = $1',
        [id],
      );

      await service.purgeUser(id);

      expect(await count('task_undo_batches', id)).toBe(0);
      expect(await count('task_undo_batches', other)).toBe(1);
      const remainingOps = await ds!.query('SELECT id FROM task_undo_operations WHERE id = ANY($1::bigint[])', [ops.map((r: { id: string }) => r.id)]);
      expect(remainingOps).toHaveLength(0);
    });

    it('把用户标成已注销，清掉所有个人数据表', async () => {
      const id = await seedUser('a@example.com');

      await service.purgeUser(id);

      for (const table of PERSONAL_TABLES) expect(await count(table, id), table).toBe(0);
      expect((await userRow(id)).status).toBe(2);
    });

    it('清空资料上的昵称、秘书名字、头像和习惯文本，保留不含身份的偏好', async () => {
      const id = await seedUser('a@example.com');

      await service.purgeUser(id);

      const user = await userRow(id);
      expect(user).toMatchObject({ nickname: null, assistant_name: null, avatar_url: null, user_prompt_habit: null, assistant_avatar: null, user_avatar: null });
      expect(user).toMatchObject({ timezone: 'America/New_York' });
    });

    it('保留充值订单、点数流水和点数余额，只清掉订单上的原始凭据', async () => {
      const id = await seedUser('a@example.com');

      await service.purgeUser(id);

      for (const table of KEPT_TABLES) expect(await count(table, id), table).toBe(1);
      const order = (await ds!.query('SELECT trade_no, amount_cents, credit_count, status, raw_receipt FROM purchase_orders WHERE user_id = $1', [id]))[0];
      expect(order).toMatchObject({ trade_no: 'trade-a@example.com', amount_cents: 500, credit_count: 500, status: 2, raw_receipt: null });
      expect(Number((await ds!.query('SELECT balance FROM user_credits WHERE user_id = $1', [id]))[0].balance)).toBe(321000);
    });

    it('不动其他用户的任何数据', async () => {
      const a = await seedUser('a@example.com');
      const b = await seedUser('b@example.com');
      const before = await snapshot(b);

      await service.purgeUser(a);

      expect(await snapshot(b)).toEqual(before);
      expect(before.tables.every((n) => n > 0)).toBe(true);
    });

    it('不动别的状态的账号', async () => {
      const a = await seedUser('a@example.com');
      const banned = await seedUser('banned@example.com', { status: 3 });
      const before = await snapshot(banned);

      await service.purgeUser(a);

      expect(await snapshot(banned)).toEqual(before);
    });

    it('之后新建的账号看不到旧数据', async () => {
      const old = await seedUser('a@example.com');
      await service.purgeUser(old);

      const created = await ds!.query(`INSERT INTO users (nickname) VALUES (NULL) RETURNING id`);

      expect(String(created[0].id)).not.toBe(old);
      for (const table of PERSONAL_TABLES) expect(await count(table, String(created[0].id)), table).toBe(0);
    });

    it('重复执行没有副作用，也不报错', async () => {
      const id = await seedUser('a@example.com');
      await service.purgeUser(id);
      const after = await snapshot(id);

      await service.purgeUser(id);

      expect(await snapshot(id)).toEqual(after);
    });

    it('只清掉当前用户的秘书名字，别人的不动', async () => {
      const a = await seedUser('a@example.com');
      const b = await seedUser('b@example.com');

      await service.purgeUser(a);

      expect((await userRow(a)).assistant_name).toBeNull();
      expect((await userRow(b)).assistant_name).toBe('阿福');
    });

    it('用户不存在时什么都不做', async () => {
      await expect(service.purgeUser('99999')).resolves.toBeUndefined();
    });

    it('清除途中任何一步失败，整体回滚：账号和所有数据保持注销前的样子', async () => {
      const id = await seedUser('a@example.com');
      const before = await snapshot(id);
      await ds!.query('ALTER TABLE quota_usage_logs RENAME TO quota_usage_logs_moved');

      try {
        await expect(service.purgeUser(id)).rejects.toThrow();
      } finally {
        await ds!.query('ALTER TABLE quota_usage_logs_moved RENAME TO quota_usage_logs');
      }

      expect(await snapshot(id)).toEqual(before);
      expect((await userRow(id)).status).toBe(1);
      expect((await userRow(id)).nickname).toBe('小明');
    });

    it('插件安装记录和每日AI新闻生成记录一并删除，其他用户的不动', async () => {
      const id = await seedUser('a@example.com');
      const other = await seedUser('b@example.com');

      await service.purgeUser(id);

      expect(await count('plugin_installations', id)).toBe(0);
      expect(await count('plugin_ai_news_digests', id)).toBe(0);
      expect(await count('plugin_installations', other)).toBe(1);
      expect(await count('plugin_ai_news_digests', other)).toBe(1);
    });

    it('连接记录、OAuth state 和飞书表位置一并删除，其他用户的不动', async () => {
      const id = await seedUser('a@example.com');
      const other = await seedUser('b@example.com');

      await service.purgeUser(id);

      expect(await count('plugin_connections', id)).toBe(0);
      expect(await count('plugin_oauth_states', id)).toBe(0);
      expect(await count('plugin_feishu_notes_targets', id)).toBe(0);
      expect(await count('plugin_connections', other)).toBe(1);
      expect(await count('plugin_oauth_states', other)).toBe(1);
      expect(await count('plugin_feishu_notes_targets', other)).toBe(1);
    });

    it('使用记录一并删除，其他用户的不动', async () => {
      const [id, other] = [await seedUser('a@example.com'), await seedUser('b@example.com')];
      const analytics = testAnalytics(ds!, TEST_SUBJECT_KEY);
      for (const user of [id, id, other]) await analytics.record(user, 'change_undone');

      await service.purgeUser(id);

      expect(await usageEvents()).toBe(1);
      await analytics.record(id, 'change_undone');
      expect(await usageEvents()).toBe(1);
      expect(await analytics.deleteFor([other], ds!.manager)).toBe(1);
    });

    it('没进过秘书的编号也记成已注销，之后它的旧令牌建不出新资料', async () => {
      await service.purgeUser('77');

      expect((await userRow('77')).status).toBe(2);
    });

    it('测试账户不能被通知注销', async () => {
      await ds!.query(`INSERT INTO users (id, is_test, nickname) VALUES (0, true, '测试账户')`);

      await service.purgeUser('0');

      expect(await userRow('0')).toMatchObject({ status: 1, nickname: '测试账户' });
    });
  });

  describe('purgeDeactivated（每晚补扫）', () => {
    it('清掉本次改动上线前就已注销、但数据还在的旧账号，保留它的订单和流水', async () => {
      const legacy = await seedUser('legacy@example.com', { status: 2 });

      const result = await service.purgeDeactivated();

      for (const table of PERSONAL_TABLES) expect(await count(table, legacy), table).toBe(0);
      expect(await userRow(legacy)).toMatchObject({ nickname: null, assistant_name: null, user_prompt_habit: null, status: 2 });
      for (const table of KEPT_TABLES) expect(await count(table, legacy), table).toBe(1);
      expect(result.affectedRows).toBeGreaterThan(0);
    });

    it('清掉注销之后才写进来的残留数据（比如注销时还在生成的最后一条回复）', async () => {
      const id = await seedUser('a@example.com');
      await service.purgeUser(id);
      await ds!.query(`INSERT INTO chat_messages (user_id, role, content) VALUES ($1, 2, '迟到的回复')`, [id]);

      await service.purgeDeactivated();

      expect(await count('chat_messages', id)).toBe(0);
    });

    it.each(['assistant_avatar', 'user_avatar'])('已注销账号只剩 %s 时也会被清掉', async (column) => {
      const id = await seedUser('a@example.com');
      await service.purgeUser(id);
      await ds!.query(`UPDATE users SET ${column} = 'x' WHERE id = $1`, [id]);

      await service.purgeDeactivated();

      expect((await userRow(id))[column]).toBeNull();
    });

    it('清掉已注销账号留下的使用记录，算进条数；没注销的不动', async () => {
      const [id, other] = [await seedUser('a@example.com'), await seedUser('b@example.com')];
      const analytics = testAnalytics(ds!, TEST_SUBJECT_KEY);
      await service.purgeUser(id);
      await ds!.query('UPDATE users SET status = 1 WHERE id = $1', [id]);
      for (const user of [id, id, other]) await analytics.record(user, 'change_undone');
      await ds!.query('UPDATE users SET status = 2 WHERE id = $1', [id]);

      expect((await service.purgeDeactivated()).affectedRows).toBe(2);
      expect(await usageEvents()).toBe(1);
    });

    it('不动正常账号和已封禁账号', async () => {
      const active = await seedUser('active@example.com');
      const banned = await seedUser('banned@example.com', { status: 3 });
      await seedUser('legacy@example.com', { status: 2 });
      const before = [await snapshot(active), await snapshot(banned)];

      await service.purgeDeactivated();

      expect([await snapshot(active), await snapshot(banned)]).toEqual(before);
    });

    it('没有可清除的数据时什么都不改，返回 0，也不报错', async () => {
      const id = await seedUser('a@example.com');
      await service.purgeUser(id);
      await service.purgeDeactivated();

      const again = await service.purgeDeactivated();

      expect(again.affectedRows).toBe(0);
    });

    it('补扫：已注销账号在注销之后才写进来的反馈记录也被清除', async () => {
      const id = await seedUser('d@example.com');
      await service.purgeUser(id);
      await ds!.query(`INSERT INTO user_feedback (user_id, content) VALUES ($1, '注销之后才写进来的')`, [id]);

      await service.purgeDeactivated();

      expect(await count('user_feedback', id)).toBe(0);
    });

    it('每天 04:00 由定时任务调用', () => {
      const options = Reflect.getMetadata('SCHEDULE_CRON_OPTIONS', AccountPurgeService.prototype.sweepDeactivated);
      expect(options.cronTime).toBe('0 4 * * *');
    });

    it('定时任务出错时只记日志，不会让进程崩溃', async () => {
      vi.spyOn(service, 'purgeDeactivated').mockRejectedValueOnce(new Error('db down'));
      await expect(service.sweepDeactivated()).resolves.toBeUndefined();
    });

    it('补扫（04:00 定时任务）：已注销账号的插件安装记录和新闻生成记录也被清除', async () => {
      const legacy = await seedUser('legacy@example.com', { status: 2 });

      await service.purgeDeactivated();

      expect(await count('plugin_installations', legacy)).toBe(0);
      expect(await count('plugin_ai_news_digests', legacy)).toBe(0);
    });

    it('补扫：已注销账号的连接、OAuth state 和飞书表位置也被清除', async () => {
      const legacy = await seedUser('legacy2@example.com', { status: 2 });

      await service.purgeDeactivated();

      expect(await count('plugin_connections', legacy)).toBe(0);
      expect(await count('plugin_oauth_states', legacy)).toBe(0);
      expect(await count('plugin_feishu_notes_targets', legacy)).toBe(0);
    });
  });

  // ---- 自建插件（Task 1.2 新增）----
  describe('自建插件数据清理', () => {
    it('Scenario 注销时一起清理：注销后 user_plugins / plugin_records / plugin_daily_content 里的数据全部删除，其他用户的不动', async () => {
      const id = await seedUser('recipe-a@example.com');
      const other = await seedUser('recipe-b@example.com');

      await service.purgeUser(id);

      expect(await count('user_plugins', id)).toBe(0);
      expect(await count('plugin_records', id)).toBe(0);
      expect(await count('plugin_daily_content', id)).toBe(0);
      expect(await count('user_plugins', other)).toBe(1);
      expect(await count('plugin_records', other)).toBe(1);
      expect(await count('plugin_daily_content', other)).toBe(1);
    });

    it('补扫：已注销账号的自建插件数据也被清除', async () => {
      const legacy = await seedUser('recipe-legacy@example.com', { status: 2 });

      await service.purgeDeactivated();

      expect(await count('user_plugins', legacy)).toBe(0);
      expect(await count('plugin_records', legacy)).toBe(0);
      expect(await count('plugin_daily_content', legacy)).toBe(0);
    });
  });
});
