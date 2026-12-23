import { describe, it, expect, afterAll, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';

const FILE = '2026-12-22-test-account.sql';
const sql = () => readFileSync(join(__dirname, '../../migrations', FILE), 'utf8');
const ds: DataSource | null = await createTestDataSource([]);

afterAll(async () => {
  await destroyTestDataSource(ds);
});

describe.skipIf(!ds)(FILE, () => {
  beforeEach(async () => {
    await ds!.query('DROP TABLE IF EXISTS users');
    await ds!.query('CREATE TABLE users (id bigserial PRIMARY KEY, email varchar(254))');
    await ds!.query(`INSERT INTO users (email) VALUES ('a@example.com'), ('b@example.com')`);
  });

  it('老账号的 is_test 都是 false', async () => {
    await ds!.query(sql());
    const rows = await ds!.query('SELECT is_test FROM users ORDER BY id');
    expect(rows.map((r: { is_test: boolean }) => r.is_test)).toEqual([false, false]);
  });

  it('全库至多一个测试账户：第二个 is_test 为真的行被数据库拒绝', async () => {
    await ds!.query(sql());
    await ds!.query('UPDATE users SET is_test = true WHERE id = 1');
    await expect(ds!.query('UPDATE users SET is_test = true WHERE id = 2')).rejects.toThrow(/uq_users_single_test_account/);
  });

  it('可以重复执行，第二次不改变已有数据', async () => {
    await ds!.query(sql());
    await ds!.query('UPDATE users SET is_test = true WHERE id = 1');
    await ds!.query(sql());
    const rows = await ds!.query('SELECT is_test FROM users ORDER BY id');
    expect(rows.map((r: { is_test: boolean }) => r.is_test)).toEqual([true, false]);
  });

  it('文件小于 5000 字节（admin-run-sql.sh 的上限约 5 KB）', () => {
    expect(Buffer.byteLength(sql())).toBeLessThan(5000);
  });
});
