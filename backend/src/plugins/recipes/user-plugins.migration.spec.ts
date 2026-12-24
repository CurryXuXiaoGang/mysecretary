import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../../auth/testing/test-db';

vi.setConfig({ testTimeout: 30_000 });

// 文件不存在时 readFileSync 抛错，测试文件整体标红 —— RED 条件
const SQL = readFileSync(
  join(__dirname, '../../../migrations/2026-12-24-user-plugins.sql'),
  'utf8',
);
const POOL_SQL = readFileSync(
  join(__dirname, '../../../migrations/2026-12-25-plugin-daily-pool.sql'),
  'utf8',
);
const ds: DataSource | null = await createTestDataSource([]);

describe.skipIf(!ds)('2026-12-24-user-plugins.sql', () => {
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  beforeEach(async () => {
    await ds!.query('DROP TABLE IF EXISTS plugin_daily_content');
    await ds!.query('DROP TABLE IF EXISTS plugin_records');
    await ds!.query('DROP TABLE IF EXISTS user_plugins');
  });

  const cols = async (table: string) =>
    ((await ds!.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = $1`,
      [table],
    )) as { column_name: string }[])
      .map((r) => r.column_name)
      .sort();

  const indexExists = async (indexname: string) => {
    const rows = (await ds!.query(
      `SELECT indexname FROM pg_indexes WHERE indexname = $1`,
      [indexname],
    )) as { indexname: string }[];
    return rows.length > 0;
  };

  it('建出 user_plugins 的全部列', async () => {
    await ds!.query(SQL);
    expect(await cols('user_plugins')).toEqual([
      'created_at', 'id', 'package', 'updated_at', 'user_id',
    ]);
  });

  it('user_plugins 主键是 id，id 重复报错', async () => {
    await ds!.query(SQL);
    await ds!.query(
      `INSERT INTO user_plugins (id, user_id, package) VALUES ('u-abc12345', 1, '{}')`,
    );
    await expect(
      ds!.query(`INSERT INTO user_plugins (id, user_id, package) VALUES ('u-abc12345', 2, '{}')`),
    ).rejects.toThrow();
  });

  it('user_plugins 有 user_plugins_user_id_idx 索引', async () => {
    await ds!.query(SQL);
    expect(await indexExists('user_plugins_user_id_idx')).toBe(true);
  });

  it('建出 plugin_records 的全部列', async () => {
    await ds!.query(SQL);
    expect(await cols('plugin_records')).toEqual([
      'created_at', 'data', 'day', 'id', 'plugin_id', 'user_id',
    ]);
  });

  it('plugin_records 主键是 id（bigserial），有 plugin_records_user_plugin_day_idx 索引', async () => {
    await ds!.query(SQL);
    await ds!.query(
      `INSERT INTO plugin_records (user_id, plugin_id, day, data) VALUES (1, 'u-abc12345', '2026-12-24', '{}')`,
    );
    const [{ id }] = await ds!.query(`SELECT id FROM plugin_records`);
    expect(Number(id)).toBeGreaterThan(0);
    expect(await indexExists('plugin_records_user_plugin_day_idx')).toBe(true);
  });

  it('建出 plugin_daily_content 的全部列', async () => {
    await ds!.query(SQL);
    expect(await cols('plugin_daily_content')).toEqual([
      'body', 'created_at', 'day', 'plugin_id', 'settings_hash', 'user_id',
    ]);
  });

  it('plugin_daily_content 主键是 (user_id, plugin_id, day)，重复组合报错', async () => {
    await ds!.query(SQL);
    await ds!.query(
      `INSERT INTO plugin_daily_content (user_id, plugin_id, day, body, settings_hash)
       VALUES (1, 'u-abc12345', '2026-12-24', 'body', 'hash')`,
    );
    await expect(
      ds!.query(
        `INSERT INTO plugin_daily_content (user_id, plugin_id, day, body, settings_hash)
         VALUES (1, 'u-abc12345', '2026-12-24', 'body2', 'hash2')`,
      ),
    ).rejects.toThrow();
  });

  it('连续执行两次不报错，已有数据不变', async () => {
    await ds!.query(SQL);
    await ds!.query(
      `INSERT INTO user_plugins (id, user_id, package) VALUES ('u-idm12345', 1, '{"version":1}')`,
    );
    await expect(ds!.query(SQL)).resolves.not.toThrow();
    const [{ n }] = await ds!.query(
      `SELECT count(*)::int AS n FROM user_plugins WHERE id = 'u-idm12345'`,
    );
    expect(n).toBe(1);
  });

  it('2026-12-25-plugin-daily-pool.sql：加两列，连续执行两次不报错，原有的行还在、两列为空', async () => {
    await ds!.query(SQL);
    await ds!.query(
      `INSERT INTO plugin_daily_content (user_id, plugin_id, day, body, settings_hash)
       VALUES (1, 'u-abc12345', '2026-12-24', 'AI 写的', 'hash')`,
    );
    await ds!.query(POOL_SQL);
    await ds!.query(POOL_SQL);
    expect(await cols('plugin_daily_content')).toEqual([
      'body', 'created_at', 'day', 'plugin_id', 'pool_pos', 'pool_round', 'settings_hash', 'user_id',
    ]);
    expect(await ds!.query(
      `SELECT data_type, is_nullable FROM information_schema.columns
       WHERE table_name = 'plugin_daily_content' AND column_name LIKE 'pool_%'`,
    )).toEqual([{ data_type: 'integer', is_nullable: 'YES' }, { data_type: 'integer', is_nullable: 'YES' }]);
    const rows = await ds!.query(`SELECT body, pool_pos, pool_round FROM plugin_daily_content`);
    expect(rows).toEqual([{ body: 'AI 写的', pool_pos: null, pool_round: null }]);
  });
});
