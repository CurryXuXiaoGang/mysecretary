import { describe, it, expect, afterAll, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';

const FILE = '2026-12-27-login-split.sql';
const sql = () => readFileSync(join(__dirname, '../../migrations', FILE), 'utf8');
const ds: DataSource | null = await createTestDataSource([]);

afterAll(async () => {
  await destroyTestDataSource(ds);
});

describe.skipIf(!ds)(FILE, () => {
  beforeEach(async () => {
    await ds!.query('DROP TABLE IF EXISTS users');
    await ds!.query(`CREATE TABLE users (id bigserial PRIMARY KEY, email varchar(254), status smallint NOT NULL DEFAULT 1,
      is_test boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())`);
    await ds!.query(`INSERT INTO users (email) VALUES ('old@example.com')`);
    await ds!.query(`INSERT INTO users (is_test) VALUES (true)`);
  });

  const rows = () => ds!.query('SELECT status, is_test, onboarded_at IS NOT NULL AS onboarded FROM users ORDER BY id');

  it('老账号记为已完成基础设置，旧测试账户停用保留', async () => {
    await ds!.query(sql());
    expect(await rows()).toEqual([
      { status: 1, is_test: false, onboarded: true },
      { status: 2, is_test: false, onboarded: true },
    ]);
  });

  it('重复执行不把之后建的账号记为已完成，也不动编号 0 的测试账户', async () => {
    await ds!.query(sql());
    await ds!.query(`INSERT INTO users (email) VALUES ('new@example.com')`);
    await ds!.query(`INSERT INTO users (id, is_test) VALUES (0, true)`);
    await ds!.query(sql());
    expect(await ds!.query('SELECT onboarded_at FROM users WHERE email = $1', ['new@example.com'])).toEqual([{ onboarded_at: null }]);
    expect(await ds!.query('SELECT status, is_test FROM users WHERE id = 0')).toEqual([{ status: 1, is_test: true }]);
  });

  it('文件小于 5000 字节（admin-run-sql.sh 的上限约 5 KB）', () => {
    expect(Buffer.byteLength(sql())).toBeLessThan(5000);
  });
});
