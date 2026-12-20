import { describe, it, expect, afterAll, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';

const SQL = readFileSync(join(__dirname, '../../migrations/2026-12-19-legal-language.sql'), 'utf8');
const ds: DataSource | null = await createTestDataSource([]);

describe.skipIf(!ds)('2026-12-19-legal-language.sql', () => {
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    await ds!.query('DROP TABLE IF EXISTS legal_documents');
  });

  const createTable = async () => {
    await ds!.query('CREATE TABLE legal_documents (id serial PRIMARY KEY, type varchar(10), version varchar(20), is_active boolean)');
    await ds!.query(`INSERT INTO legal_documents (type, version, is_active) VALUES ('terms', '2026-12-03', true)`);
  };
  const languages = async () =>
    ((await ds!.query('SELECT language FROM legal_documents ORDER BY id')) as { language: string }[]).map((r) => r.language);

  it('已有文档都落在 zh', async () => {
    await createTable();
    await ds!.query(SQL);
    expect(await languages()).toEqual(['zh']);
  });

  it('可以重复执行：不改变已有数据', async () => {
    await createTable();
    await ds!.query(SQL);
    await ds!.query(`UPDATE legal_documents SET language = 'en'`);
    await ds!.query(SQL);
    expect(await languages()).toEqual(['en']);
  });

  it('表不存在时什么都不做，不报错（迁移目录里没有这张表的建表 SQL）', async () => {
    // TypeORM query() returns undefined for BEGIN/DO/COMMIT blocks (no rows);
    // just await — the test fails if the promise rejects.
    await ds!.query(SQL);
  });

  it('只接受 zh 和 en', async () => {
    await createTable();
    await ds!.query(SQL);
    await expect(ds!.query(`UPDATE legal_documents SET language = 'fr'`)).rejects.toThrow(/chk_legal_documents_language/);
  });

  it('文件小于 5000 字节', () => {
    expect(Buffer.byteLength(SQL)).toBeLessThan(5000);
  });
});
