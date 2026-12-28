import { describe, it, expect, afterAll, beforeAll, beforeEach } from 'vitest';
import { spawnSync } from 'child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { User } from '../users/entities/user.entity';
import { UsageDaily } from './entities/usage-daily.entity';
import { UsageEvent } from './entities/usage-event.entity';
import { TEST_SUBJECT_KEY, testAnalytics } from './testing/analytics-stub';
import { insertUsage, TEST_SESSION } from './testing/usage-events';
import { UsageRollupService } from './usage-rollup.service';

// 照线上的样子跑：deploy/lib/stats.sh 出 SQL，deploy/docker/admin/ 里的脚本查库、打印
const root = join(__dirname, '../../..');
const ds: DataSource | null = await createTestDataSource([User, UsageEvent, UsageDaily]);
const cn = (text: string) => new Date(`${text}+08:00`);

describe.skipIf(!ds)('deploy/stats.sh 的报表', () => {
  let dir: string;

  beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'stats-')); });
  beforeEach(async () => {
    await ds!.query('TRUNCATE usage_events, usage_daily, users');
    config(TEST_SUBJECT_KEY);
  });
  afterAll(async () => {
    rmSync(dir, { recursive: true, force: true });
    await destroyTestDataSource(ds);
  });

  const config = (key?: string) =>
    writeFileSync(join(dir, 'config.yaml'), JSON.stringify({ database: { url: (ds!.options as { url: string }).url }, analytics: { subject_key: key } }));

  const admin = (script: string, args: string[], env: Record<string, string> = {}) =>
    spawnSync(process.execPath, [join(root, 'deploy/docker/admin', script), ...args], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH, USER: process.env.USER, NODE_PATH: join(root, 'backend/node_modules'), CONFIG_PATH: join(dir, 'config.yaml'), TZ: 'Asia/Shanghai', ...env },
    });

  function report(...args: string[]): unknown[] {
    const built = spawnSync('bash', ['-c', '. "$0/deploy/lib/common.sh"; . "$0/deploy/lib/stats.sh"; stats_sql "$@"', root, ...args], { encoding: 'utf8' });
    expect(built.stderr).toBe('');
    const ran = admin('run-sql.js', [], { SQL_BASE64: Buffer.from(built.stdout).toString('base64') });
    expect(ran.stderr).toBe('');
    const [head, ...lines] = ran.stdout.trim().split('\n');
    expect(head).toMatch(/^SELECT \d+$/);
    return lines.map((l) => JSON.parse(l));
  }

  it('active：日活、周活、月活和分平台', async () => {
    await insertUsage(ds!, [
      { who: 'a', at: '2026-12-20T10:00' },
      { who: 'a', at: '2026-12-26T10:00' }, { who: 'a', at: '2026-12-26T11:00', platform: 'web' },
      { who: 'b', at: '2026-12-26T23:59' }, { who: 'b', at: '2026-12-26T02:00', name: 'overdue_moved', platform: null, session: null },
      { who: 'c', at: '2026-12-27T00:00', platform: 'ios' },
    ]);
    await new UsageRollupService(ds!).rollup(cn('2026-12-29T03:30'));
    expect(report('active', '2026-12-26', '2026-12-28')).toEqual([
      { 日期: '2026-12-26', 日活: 2, 周活: 2, 月活: 2, android: 2, ios: 0, web: 1 },
      { 日期: '2026-12-27', 日活: 1, 周活: 3, 月活: 3, android: 0, ios: 1, web: 0 },
      { 日期: '2026-12-28', 日活: 0, 周活: 3, 月活: 3, android: 0, ios: 0, web: 0 },
    ]);
  });

  it('retention：按首次出现那天分组', async () => {
    await insertUsage(ds!, [
      { who: 'a', at: '2026-11-20T10:00' }, { who: 'a', at: '2026-11-21T10:00' }, { who: 'a', at: '2026-11-27T10:00' }, { who: 'a', at: '2026-12-20T10:00' },
      { who: 'b', at: '2026-11-20T10:00' }, { who: 'b', at: '2026-11-21T10:00' },
      { who: 'c', at: '2026-11-20T10:00' },
      { who: 'd', at: '2026-12-27T10:00' },
    ]);
    await new UsageRollupService(ds!).rollup(cn('2026-12-29T03:30'));
    expect(report('retention', '2026-11-01', '2026-12-28')).toEqual([
      { 首次出现: '2026-11-20', 新用户: 3, 次日: '2（67%）', '7日': '1（33%）', '30日': '1（33%）' },
      { 首次出现: '2026-12-27', 新用户: 1, 次日: '0（0%）', '7日': '还没到', '30日': '还没到' },
    ]);
  });

  it('events：范围含起止两天（北京时间），多的在前', async () => {
    await insertUsage(ds!, [
      { who: 'a', at: '2026-12-25T23:59:59', name: 'message_sent' },
      { who: 'a', at: '2026-12-26T00:00', name: 'message_sent' }, { who: 'a', at: '2026-12-27T10:00', name: 'message_sent', platform: 'web' },
      { who: 'b', at: '2026-12-27T23:59:59', name: 'message_sent', platform: 'ios' },
      { who: 'b', at: '2026-12-27T02:00', name: 'overdue_moved', platform: null, session: null },
      { who: 'b', at: '2026-12-28T00:00', name: 'message_sent' },
    ]);
    expect(report('events', '2026-12-26', '2026-12-27')).toEqual([
      { 事件: 'message_sent', 次数: 3, 人数: 2, android: 1, ios: 1, web: 1, 没有平台: 0 },
      { 事件: 'overdue_moved', 次数: 1, 人数: 1, android: 0, ios: 0, web: 0, 没有平台: 1 },
    ]);
  });

  it('不写日期：到今天为止的 30 天', async () => {
    const ago = (days: number) => new Date(Date.now() - days * 86_400_000);
    await insertUsage(ds!, [{ who: 'a', at: ago(0) }, { who: 'a', at: ago(29) }, { who: 'a', at: ago(30) }]);
    expect(report('events')).toMatchObject([{ 事件: 'app_open', 次数: 2 }]);
  });

  it('funnel：按先后顺序走到每一步的人数', async () => {
    await insertUsage(ds!, [
      // a 走完三步；先付款后发消息的那次付款不算，后面那次才算
      { who: 'a', at: '2026-12-26T09:00', name: 'order_created' },
      { who: 'a', at: '2026-12-26T10:00', name: 'app_open' }, { who: 'a', at: '2026-12-26T10:01', name: 'message_sent' }, { who: 'a', at: '2026-12-27T10:00', name: 'order_created' },
      // b 停在第二步，顺序反着的付款不算
      { who: 'b', at: '2026-12-26T10:00', name: 'app_open' }, { who: 'b', at: '2026-12-26T10:30', name: 'order_created' }, { who: 'b', at: '2026-12-26T11:00', name: 'message_sent' },
      // c 没有第一步；d 的第二步在范围外
      { who: 'c', at: '2026-12-26T10:00', name: 'message_sent' },
      { who: 'd', at: '2026-12-27T10:00', name: 'app_open' }, { who: 'd', at: '2026-12-28T10:00', name: 'message_sent' },
      { who: 'e', at: '2026-12-27T10:00', name: 'app_open' },
    ]);
    expect(report('funnel', 'app_open,message_sent,order_created', '2026-12-26', '2026-12-27')).toEqual([
      { 步: 1, 事件: 'app_open', 人数: 4, '占上一步%': null, '占第一步%': 100 },
      { 步: 2, 事件: 'message_sent', 人数: 2, '占上一步%': 50, '占第一步%': 50 },
      { 步: 3, 事件: 'order_created', 人数: 1, '占上一步%': 50, '占第一步%': 25 },
    ]);
  });

  it('funnel：没有人的步骤是 0，不报错', () => {
    expect(report('funnel', 'app_open,message_sent')).toEqual([
      { 步: 1, 事件: 'app_open', 人数: 0, '占上一步%': null, '占第一步%': null },
      { 步: 2, 事件: 'message_sent', 人数: 0, '占上一步%': null, '占第一步%': null },
    ]);
  });

  it('hours：24 个钟点，按北京时间，不算后台记的', async () => {
    await insertUsage(ds!, [
      { who: 'a', at: '2026-12-26T00:10' }, { who: 'a', at: '2026-12-27T00:20' }, { who: 'b', at: '2026-12-27T00:30', name: 'screen_view' },
      { who: 'a', at: '2026-12-27T23:59' },
      { who: 'a', at: '2026-12-27T02:00', name: 'overdue_moved', platform: null, session: null },
    ]);
    const rows = report('hours', '2026-12-26', '2026-12-27') as Record<string, number>[];
    expect(rows).toHaveLength(24);
    expect(rows[0]).toEqual({ 点钟: 0, 人数: 2, 打开次数: 2 });
    expect(rows[2]).toEqual({ 点钟: 2, 人数: 0, 打开次数: 0 });
    expect(rows[23]).toEqual({ 点钟: 23, 人数: 1, 打开次数: 1 });
  });

  describe('path', () => {
    const path = (...args: string[]) => admin('usage-path.js', args);
    /** 用后端自己的写入口记，摘要的算法两边对不上这里就查不到 */
    const seed = async () => {
      await ds!.query(`INSERT INTO users (id, language) VALUES (7, 'zh'), (8, 'zh')`);
      const analytics = testAnalytics(ds!, TEST_SUBJECT_KEY);
      const client = (events: [string, string, number, Record<string, string | boolean>][]) => analytics.ingest('7', {
        platform: 'android', appVersion: '1.2.0', language: 'zh',
        events: events.map(([name, at, seq, props], i) => ({ id: `00000000-0000-4000-8000-00000000000${i}`, name: name as never, at: cn(at), session: TEST_SESSION, seq, props })),
      });
      await client([
        ['screen_view', '2026-12-28T10:00:00.500', 1, { screen: '/chat' }],
        ['app_open', '2026-12-28T10:00:00.500', 0, { cold: true, source: 'icon' }],
        ['app_background', '2026-12-29T00:00', 2, {}],
      ]);
      await analytics.record('7', 'change_undone');
      await analytics.record('8', 'change_undone');
    };

    it('按先后列出这个人的事件，时间是北京时间，不带别人的', async () => {
      await seed();
      const r = path('7', '2026-12-28', '2026-12-28');
      expect(r.stderr).toBe('');
      expect(r.status).toBe(0);
      expect(r.stdout.trim().split('\n')).toEqual([
        '2026-12-28 10:00:00.500  android 1.2.0  0b0e7b1c #0  app_open {"cold":true,"source":"icon"}',
        '2026-12-28 10:00:00.500  android 1.2.0  0b0e7b1c #1  screen_view {"screen":"/chat"}',
        '共 2 条',
      ]);
    });

    it('不写日期是最近 7 天；没有平台和会话的写 -', async () => {
      await seed();
      await ds!.query(`UPDATE usage_events SET occurred_at = now() - interval '8 days' WHERE name <> 'change_undone'`);
      const r = path('7');
      expect(r.stdout.trim().split('\n')).toHaveLength(2);
      expect(r.stdout).toMatch(/ {2}- - {2}- {2}change_undone\n共 1 条/);
    });

    it('太多时只列最早的 2000 条，并说明', async () => {
      await ds!.query(`INSERT INTO users (id, language) VALUES (7, 'zh')`);
      await testAnalytics(ds!, TEST_SUBJECT_KEY).record('7', 'change_undone');
      await ds!.query(`INSERT INTO usage_events (event_id, subject, name, occurred_at)
        SELECT gen_random_uuid(), subject, 'app_open', now() - interval '1 hour' FROM usage_events, generate_series(1, 2000)`);
      const lines = path('7').stdout.trim().split('\n');
      expect(lines).toHaveLength(2001);
      expect(lines[2000]).toContain('还有更多');
    });

    it('输出里没有密钥、摘要和账号编号', async () => {
      await ds!.query(`INSERT INTO users (id, language) VALUES (987654, 'zh')`);
      await testAnalytics(ds!, TEST_SUBJECT_KEY).record('987654', 'change_undone');
      const [{ subject }] = await ds!.query('SELECT subject FROM usage_events');
      const r = path('987654');
      expect(r.stdout).toContain('change_undone');
      for (const secret of [TEST_SUBJECT_KEY, subject, '987654']) expect(r.stdout + r.stderr).not.toContain(secret);
    });

    it('密钥两头的空白不影响', async () => {
      await seed();
      config(`  ${TEST_SUBJECT_KEY}\n`);
      expect(path('7', '2026-12-28', '2026-12-28').stdout).toContain('共 2 条');
    });

    it.each([undefined, '', 'short-key'])('密钥没配或太短（%j）：报错退出，不打印密钥', (key) => {
      config(key);
      const r = path('7');
      expect(r.status).toBe(1);
      expect(r.stderr).toContain('analytics.subject_key');
      if (key) expect(r.stderr).not.toContain(key);
    });

    it('配置读不出来：报错里没有配置的内容', () => {
      writeFileSync(join(dir, 'config.yaml'), `analytics:\n  subject_key: "${TEST_SUBJECT_KEY}\n bad: [`);
      const r = path('7');
      expect(r.status).toBe(1);
      expect(r.stdout + r.stderr).not.toContain(TEST_SUBJECT_KEY);
    });

    it.each([[[]], [['0']], [['07']], [['7 or 1=1']], [['7', "2026-12-01'"]], [['7', '2026-12-01', '2026-12-02', 'x']]])('参数不对（%j）就退出', (args) => {
      const r = path(...args);
      expect(r.status).toBe(1);
      expect(r.stderr).toContain('用法');
    });
  });
});
