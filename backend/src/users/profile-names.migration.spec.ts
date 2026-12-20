import { describe, it, expect, afterAll, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';

const sqlOf = (name: string) => readFileSync(join(__dirname, '../../migrations', name), 'utf8');
const ds: DataSource | null = await createTestDataSource([]);

afterAll(async () => {
  await destroyTestDataSource(ds);
});

describe.skipIf(!ds)('2026-12-20-assistant-name.sql', () => {
  const FILE = '2026-12-20-assistant-name.sql';

  beforeEach(async () => {
    await ds!.query('DROP TABLE IF EXISTS users');
    await ds!.query('CREATE TABLE users (id bigserial PRIMARY KEY, email varchar(254))');
    await ds!.query(`INSERT INTO users (email) VALUES ('old@example.com')`);
  });

  const names = async () =>
    ((await ds!.query('SELECT assistant_name FROM users ORDER BY id')) as { assistant_name: string | null }[]).map(
      (r) => r.assistant_name,
    );

  it('老账号的秘书名字为空（使用默认名）', async () => {
    await ds!.query(sqlOf(FILE));
    expect(await names()).toEqual([null]);
  });

  it('可以重复执行：第二次不改变已有数据', async () => {
    await ds!.query(sqlOf(FILE));
    await ds!.query(`UPDATE users SET assistant_name = '阿福'`);
    await ds!.query(sqlOf(FILE));
    expect(await names()).toEqual(['阿福']);
  });

  it('文件小于 5000 字节（admin-run-sql.sh 的上限约 5 KB）', () => {
    expect(Buffer.byteLength(sqlOf(FILE))).toBeLessThan(5000);
  });
});

describe.skipIf(!ds)('2026-12-20-clear-auto-nicknames.sql', () => {
  const FILE = '2026-12-20-clear-auto-nicknames.sql';
  const longPrefix = 'a'.repeat(70);

  beforeEach(async () => {
    await ds!.query('DROP TABLE IF EXISTS users');
    await ds!.query(
      'CREATE TABLE users (id bigserial PRIMARY KEY, email varchar(254), nickname varchar(64), status smallint NOT NULL DEFAULT 1)',
    );
    await ds!.query(
      `INSERT INTO users (email, nickname, status) VALUES
         ('alice@example.com', 'alice', 1),
         ('bob@example.com', '鲍勃', 1),
         (NULL, '微信昵称', 1),
         (NULL, NULL, 2),
         ('${longPrefix}@example.com', '${'a'.repeat(64)}', 1)`,
    );
  });

  const nicknames = async () =>
    ((await ds!.query('SELECT nickname FROM users ORDER BY id')) as { nickname: string | null }[]).map((r) => r.nickname);

  it('只清掉等于邮箱前缀的昵称：改过的、旧微信账号的、已注销账号的都不动', async () => {
    await ds!.query(sqlOf(FILE));
    expect(await nicknames()).toEqual([null, '鲍勃', '微信昵称', null, null]);
  });

  it('可以重复执行：用户之后改的昵称不受影响', async () => {
    await ds!.query(sqlOf(FILE));
    await ds!.query(`UPDATE users SET nickname = '小红' WHERE email = 'alice@example.com'`);
    await ds!.query(sqlOf(FILE));
    expect(await nicknames()).toEqual(['小红', '鲍勃', '微信昵称', null, null]);
  });

  it('文件小于 5000 字节', () => {
    expect(Buffer.byteLength(sqlOf(FILE))).toBeLessThan(5000);
  });
});
