import { describe, it, expect, afterAll, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';

const FILE = '2026-12-28-drop-login-legacy.sql';
const sql = () => readFileSync(join(__dirname, '../../migrations', FILE), 'utf8');
const ds: DataSource | null = await createTestDataSource([]);

afterAll(async () => {
  await destroyTestDataSource(ds);
});

describe.skipIf(!ds)(FILE, () => {
  beforeEach(async () => {
    await ds!.query('DROP TABLE IF EXISTS users, auth_verification_codes, legal_documents');
    await ds!.query(`CREATE TABLE users (id bigserial PRIMARY KEY, email varchar(254) UNIQUE, password_hash varchar(255),
      password_updated_at timestamptz, failed_login_count smallint NOT NULL DEFAULT 0, locked_until timestamptz,
      wechat_unionid varchar(64) UNIQUE, wechat_openid varchar(64), terms_version varchar(20), terms_agreed_at timestamptz,
      nickname varchar(64), status smallint NOT NULL DEFAULT 1)`);
    await ds!.query('CREATE TABLE auth_verification_codes (id serial PRIMARY KEY, email varchar(254))');
    await ds!.query('CREATE TABLE legal_documents (id serial PRIMARY KEY, html_content text)');
    await ds!.query(`INSERT INTO users (email, password_hash, nickname) VALUES ('a@example.com', 'h', '甲')`);
  });

  const columns = async () =>
    (await ds!.query(
      "SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'users' ORDER BY column_name",
    )).map((r: { column_name: string }) => r.column_name);

  it('删掉身份列和两张旧表，其余资料不变；重复执行也成功', async () => {
    await ds!.query(sql());
    await ds!.query(sql());

    expect(await columns()).toEqual(['id', 'nickname', 'status']);
    expect(await ds!.query('SELECT id, nickname, status FROM users')).toEqual([{ id: '1', nickname: '甲', status: 1 }]);
    expect(await ds!.query("SELECT to_regclass('auth_verification_codes') AS codes, to_regclass('legal_documents') AS docs, to_regclass('users_id_seq') AS seq"))
      .toEqual([{ codes: null, docs: null, seq: null }]);
  });

  it('编号不再由数据库分配', async () => {
    await ds!.query(sql());

    await expect(ds!.query(`INSERT INTO users (nickname) VALUES ('乙')`)).rejects.toThrow(/null value in column "id"/);
  });

  it('文件小于 5000 字节（admin-run-sql.sh 的上限约 5 KB）', () => {
    expect(Buffer.byteLength(sql())).toBeLessThan(5000);
  });
});
