import { describe, it, expect, afterAll, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';

const SQL = readFileSync(join(__dirname, '../../migrations/2026-12-19-user-language.sql'), 'utf8');
const ds: DataSource | null = await createTestDataSource([]);

describe.skipIf(!ds)('2026-12-19-user-language.sql', () => {
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    await ds!.query('DROP TABLE IF EXISTS users');
    await ds!.query('CREATE TABLE users (id bigserial PRIMARY KEY, email varchar(254))');
    await ds!.query(`INSERT INTO users (email) VALUES ('old@example.com')`);
  });

  const languages = async () =>
    ((await ds!.query('SELECT language FROM users ORDER BY id')) as { language: string }[]).map((r) => r.language);

  it('老账号落在默认值 zh', async () => {
    await ds!.query(SQL);
    expect(await languages()).toEqual(['zh']);
  });

  it('可以重复执行：第二次不改变已有数据', async () => {
    await ds!.query(SQL);
    await ds!.query(`UPDATE users SET language = 'en'`);
    await ds!.query(SQL);
    expect(await languages()).toEqual(['en']);
  });

  it('只接受 zh 和 en', async () => {
    await ds!.query(SQL);
    await expect(ds!.query(`UPDATE users SET language = 'fr'`)).rejects.toThrow(/chk_users_language/);
  });

  it('文件小于 5000 字节（admin-run-sql.sh 的上限约 5 KB）', () => {
    expect(Buffer.byteLength(SQL)).toBeLessThan(5000);
  });
});
