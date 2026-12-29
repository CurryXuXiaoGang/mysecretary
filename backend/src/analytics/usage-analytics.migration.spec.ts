import { describe, it, expect, afterAll, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { UsageDaily } from './entities/usage-daily.entity';
import { UsageEvent } from './entities/usage-event.entity';

const FILE = '2026-12-30-usage-analytics.sql';
const sql = () => readFileSync(join(__dirname, '../../migrations', FILE), 'utf8');
const ds: DataSource | null = await createTestDataSource([]);
const fromEntities: DataSource | null = await createTestDataSource([UsageEvent, UsageDaily]);

afterAll(async () => {
  await destroyTestDataSource(ds);
  await destroyTestDataSource(fromEntities);
});

describe.skipIf(!ds)(FILE, () => {
  beforeEach(async () => {
    await ds!.query('DROP TABLE IF EXISTS users, usage_events, usage_daily');
    await ds!.query('CREATE TABLE users (id bigint PRIMARY KEY)');
    await ds!.query('INSERT INTO users VALUES (7)');
  });

  it('老用户的开关是开', async () => {
    await ds!.query(sql());
    expect(await ds!.query('SELECT usage_stats FROM users')).toEqual([{ usage_stats: true }]);
  });

  it('可以重复执行，第二次不改变已有数据', async () => {
    await ds!.query(sql());
    await ds!.query('UPDATE users SET usage_stats = false');
    await ds!.query(`INSERT INTO usage_events (event_id, subject, name, occurred_at) VALUES (gen_random_uuid(), 's', 'app_open', now())`);
    await ds!.query(sql());
    expect(await ds!.query('SELECT usage_stats FROM users')).toEqual([{ usage_stats: false }]);
    expect(await ds!.query('SELECT props, received_at IS NOT NULL AS r FROM usage_events')).toEqual([{ props: {}, r: true }]);
  });

  it('两张表的列、索引名和实体一致，里面没有用户编号', async () => {
    await ds!.query(sql());
    const shape = async (d: DataSource) => ({
      columns: await d.query(
        `SELECT table_name, column_name, udt_name, character_maximum_length, is_nullable FROM information_schema.columns
          WHERE table_name IN ('usage_events', 'usage_daily') ORDER BY 1, 2`),
      indexes: await d.query(
        `SELECT indexname FROM pg_indexes WHERE tablename IN ('usage_events', 'usage_daily') AND indexname LIKE '%_idx' ORDER BY 1`),
    });
    const migrated = await shape(ds!);
    expect(migrated).toEqual(await shape(fromEntities!));
    expect(migrated.columns.map((c: { column_name: string }) => c.column_name)).not.toContain('user_id');
  });

  it('文件小于 5000 字节（admin-run-sql.sh 的上限约 5 KB）', () => {
    expect(Buffer.byteLength(sql())).toBeLessThan(5000);
  });
});
