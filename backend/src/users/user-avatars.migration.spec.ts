import { describe, it, expect, afterAll, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';

const FILE = '2026-12-26-user-avatars.sql';
const sql = () => readFileSync(join(__dirname, '../../migrations', FILE), 'utf8');
const ds: DataSource | null = await createTestDataSource([]);

afterAll(async () => {
  await destroyTestDataSource(ds);
});

describe.skipIf(!ds)(FILE, () => {
  beforeEach(async () => {
    await ds!.query('DROP TABLE IF EXISTS users');
    await ds!.query('CREATE TABLE users (id bigserial PRIMARY KEY, email varchar(254))');
    await ds!.query(`INSERT INTO users (email) VALUES ('old@example.com')`);
  });

  const rows = () => ds!.query('SELECT assistant_avatar, user_avatar FROM users');

  it('老账号两列都是 NULL', async () => {
    await ds!.query(sql());
    expect(await rows()).toEqual([{ assistant_avatar: null, user_avatar: null }]);
  });

  it('可以重复执行，第二次不改变已有数据', async () => {
    await ds!.query(sql());
    await ds!.query(`UPDATE users SET assistant_avatar = 'line_1', user_avatar = 'owner_2'`);
    await ds!.query(sql());
    expect(await rows()).toEqual([{ assistant_avatar: 'line_1', user_avatar: 'owner_2' }]);
  });

  it('文件小于 5000 字节（admin-run-sql.sh 的上限约 5 KB）', () => {
    expect(Buffer.byteLength(sql())).toBeLessThan(5000);
  });
});
