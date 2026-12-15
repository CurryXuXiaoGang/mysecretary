import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';
import { FEEDBACK_COLUMNS } from './testing/feedback-columns';

vi.setConfig({ testTimeout: 30_000 });

const SQL = readFileSync(join(__dirname, '../../migrations/2026-12-15-user-feedback.sql'), 'utf8');
const ds: DataSource | null = await createTestDataSource([]);

describe.skipIf(!ds)('2026-12-15-user-feedback.sql', () => {
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    await ds!.query('DROP TABLE IF EXISTS user_feedback');
  });

  const columns = async () =>
    ((await ds!.query(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'user_feedback'`)) as { column_name: string }[])
      .map((r) => r.column_name)
      .sort();
  const insert = (cols: string, vals: string) => ds!.query(`INSERT INTO user_feedback (user_id, ${cols}) VALUES (1, ${vals})`);

  it('建出约定的列和两个索引', async () => {
    await ds!.query(SQL);
    expect(await columns()).toEqual([...FEEDBACK_COLUMNS].sort());
    const indexes = ((await ds!.query(`SELECT indexname FROM pg_indexes WHERE tablename = 'user_feedback'`)) as { indexname: string }[]).map((r) => r.indexname);
    expect(indexes).toEqual(expect.arrayContaining(['idx_user_feedback_user_created', 'idx_user_feedback_sync']));
  });

  it('可以重复执行：第二次不改变已有数据', async () => {
    await ds!.query(SQL);
    await insert('content', `'hello'`);
    await ds!.query(SQL);
    expect(Number((await ds!.query('SELECT count(*)::int AS n FROM user_feedback'))[0].n)).toBe(1);
  });

  it('默认值：待同步、分类 bug、次数 0、马上可以尝试', async () => {
    await ds!.query(SQL);
    await insert('content', `'hello'`);
    const [row] = await ds!.query('SELECT status, category, attempts, next_attempt_at <= now() AS due, issue_number FROM user_feedback');
    expect(row).toEqual({ status: 'pending', category: 'bug', attempts: 0, due: true, issue_number: null });
  });

  it.each([
    ['分类不合法', `content, category`, `'x', 'urgent'`, /chk_user_feedback_category/],
    ['内容为空', `content`, `''`, /chk_user_feedback_content/],
    ['内容超过 2000 个字符', `content`, `repeat('x', 2001)`, /chk_user_feedback_content/],
    ['状态不合法', `content, status`, `'x', 'weird'`, /chk_user_feedback_status/],
  ])('CHECK 拒绝：%s', async (_name, cols, vals, message) => {
    await ds!.query(SQL);
    await expect(insert(cols, vals)).rejects.toThrow(message);
  });

  it('内容恰好 2000 个字符可以写入', async () => {
    await ds!.query(SQL);
    await insert('content', `repeat('x', 2000)`);
  });

  it('文件小于 5000 字节（admin-run-sql.sh 的上限约 5 KB）', () => {
    expect(Buffer.byteLength(SQL)).toBeLessThan(5000);
  });
});
