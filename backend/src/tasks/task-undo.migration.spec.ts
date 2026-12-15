import { describe, it, expect, afterAll, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';

const SQL = readFileSync(join(__dirname, '../../migrations/2026-12-15-task-undo.sql'), 'utf8');
const ds: DataSource | null = await createTestDataSource([]);

describe.skipIf(!ds)('2026-12-15-task-undo.sql', () => {
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    await ds!.query('DROP TABLE IF EXISTS task_undo_operations, task_undo_batches');
  });

  const tables = async () =>
    ((await ds!.query(`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name LIKE 'task_undo_%'`)) as { table_name: string }[])
      .map((r) => r.table_name)
      .sort();

  it('建出两张表、索引和级联外键', async () => {
    await ds!.query(SQL);
    expect(await tables()).toEqual(['task_undo_batches', 'task_undo_operations']);
    const indexes = ((await ds!.query(`SELECT indexname FROM pg_indexes WHERE tablename IN ('task_undo_batches', 'task_undo_operations')`)) as { indexname: string }[]).map((r) => r.indexname);
    expect(indexes).toEqual(expect.arrayContaining([
      'uq_task_undo_batches_user_key',
      'idx_task_undo_batches_user_latest',
      'idx_task_undo_operations_batch',
    ]));
    const batch = await ds!.query(`INSERT INTO task_undo_batches (user_id, batch_key) VALUES (1, 'k1') RETURNING id`);
    await ds!.query(`INSERT INTO task_undo_operations (batch_id, kind, task_id) VALUES ($1, 'create', 7)`, [batch[0].id]);
    await ds!.query('DELETE FROM task_undo_batches WHERE id = $1', [batch[0].id]);
    expect(Number((await ds!.query('SELECT count(*)::int AS n FROM task_undo_operations'))[0].n)).toBe(0);
  });

  it('可以重复执行：第二次不改变已有数据', async () => {
    await ds!.query(SQL);
    await ds!.query(`INSERT INTO task_undo_batches (user_id, batch_key) VALUES (1, 'k1')`);
    await ds!.query(SQL);
    expect(Number((await ds!.query('SELECT count(*)::int AS n FROM task_undo_batches'))[0].n)).toBe(1);
  });

  it('同一用户同一批次标识唯一', async () => {
    await ds!.query(SQL);
    await ds!.query(`INSERT INTO task_undo_batches (user_id, batch_key) VALUES (1, 'k1')`);
    await expect(ds!.query(`INSERT INTO task_undo_batches (user_id, batch_key) VALUES (1, 'k1')`)).rejects.toThrow(/uq_task_undo_batches_user_key/);
    await expect(ds!.query(`INSERT INTO task_undo_batches (user_id, batch_key) VALUES (2, 'k1')`)).resolves.toBeDefined();
  });

  it('文件小于 5000 字节（admin-run-sql.sh 的上限约 5 KB）', () => {
    expect(Buffer.byteLength(SQL)).toBeLessThan(5000);
  });
});
