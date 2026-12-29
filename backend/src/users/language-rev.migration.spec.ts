import { describe, it, expect, afterAll, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';

const FILE = '2026-12-31-language-rev.sql';
const sql = () => readFileSync(join(__dirname, '../../migrations', FILE), 'utf8');
const ds: DataSource | null = await createTestDataSource([]);

afterAll(async () => {
  await destroyTestDataSource(ds);
});

describe.skipIf(!ds)(FILE, () => {
  beforeEach(async () => {
    await ds!.query('DROP TABLE IF EXISTS users');
    await ds!.query(`CREATE TABLE users (id bigserial PRIMARY KEY, language varchar(5) NOT NULL DEFAULT 'zh')`);
    await ds!.query(`INSERT INTO users (language) VALUES ('en')`);
  });

  const rows = () => ds!.query('SELECT language, language_rev FROM users');

  it('老资料次数是 0，语言不变', async () => {
    await ds!.query(sql());
    expect(await rows()).toEqual([{ language: 'en', language_rev: 0 }]);
  });

  it('可以重复执行，第二次不改变已有数据', async () => {
    await ds!.query(sql());
    await ds!.query('UPDATE users SET language_rev = 3');
    await ds!.query(sql());
    expect(await rows()).toEqual([{ language: 'en', language_rev: 3 }]);
  });

  it('文件小于 5000 字节（admin-run-sql.sh 的上限约 5 KB）', () => {
    expect(Buffer.byteLength(sql())).toBeLessThan(5000);
  });
});
