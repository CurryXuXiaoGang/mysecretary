import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { User } from '../users/entities/user.entity';
import { Task } from '../tasks/entities/task.entity';
import { seedTask, seedUser, taskRow } from '../tasks/testing/task-seeds';
import { ReviewAdvice } from './entities/review-advice.entity';

vi.setConfig({ testTimeout: 30_000 });

const SQL = readFileSync(join(__dirname, '../../migrations/2026-12-31-review-goals-advice.sql'), 'utf8');
const ds: DataSource | null = await createTestDataSource([User, Task, ReviewAdvice]);

const columns = () =>
  ds!.query(
    `SELECT table_name, column_name, data_type, character_maximum_length, is_nullable FROM information_schema.columns
     WHERE table_schema = 'public'
       AND (table_name = 'review_advices' OR (table_name = 'tasks' AND column_name = 'outcome_note'))
     ORDER BY table_name, column_name`,
  );
const primaryKey = () => ds!.query(`SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conrelid = 'review_advices'::regclass AND contype = 'p'`);
// 测试库是按实体建的表，趁用例还没改动它先记下来
const fromEntity = ds ? await columns() : [];
const keyFromEntity = ds ? await primaryKey() : [];

const insertAdvice = (userId: string, month: string, body: string) =>
  ds!.query('INSERT INTO review_advices (user_id, month, body) VALUES ($1, $2, $3)', [userId, month, body]);

describe.skipIf(!ds)('2026-12-31-review-goals-advice.sql', () => {
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  // 删掉这一列和这张表，回到迁移之前的样子
  beforeEach(async () => {
    await ds!.query('ALTER TABLE tasks DROP COLUMN IF EXISTS outcome_note');
    await ds!.query('DROP TABLE IF EXISTS review_advices');
    await ds!.query('TRUNCATE tasks, users RESTART IDENTITY CASCADE');
  });

  it('加出原因一列、建出建议表，和实体定义一致（线上靠迁移建列，开发和测试库靠实体）', async () => {
    const column = (table_name: string, column_name: string, data_type: string, length: number | null, nullable: boolean) =>
      ({ table_name, column_name, data_type, character_maximum_length: length, is_nullable: nullable ? 'YES' : 'NO' });
    const expected = [
      column('review_advices', 'body', 'text', null, true),
      column('review_advices', 'claimed_at', 'timestamp with time zone', null, true),
      column('review_advices', 'data_hash', 'character varying', 64, true),
      column('review_advices', 'month', 'character varying', 7, false),
      column('review_advices', 'user_id', 'bigint', null, false),
      column('review_advices', 'written_at', 'timestamp with time zone', null, true),
      column('tasks', 'outcome_note', 'character varying', 200, true),
    ];

    await ds!.query(SQL);

    expect(await columns()).toEqual(expected);
    expect(fromEntity).toEqual(expected);
  });

  it('建议表的主键都是用户加月份：占位靠它判断同一个月有没有人在写', async () => {
    const expected = [{ def: 'PRIMARY KEY (user_id, month)' }];

    await ds!.query(SQL);

    expect(await primaryKey()).toEqual(expected);
    expect(keyFromEntity).toEqual(expected);
  });

  it('重复执行不报错，已经存着的不变', async () => {
    await ds!.query(SQL);
    const userId = await seedUser(ds!);
    const goal = await seedTask(ds!, userId, { level: 2 });
    await ds!.query('UPDATE tasks SET status = 4, outcome_note = $2 WHERE id = $1', [goal.id, '出差太多']);
    await insertAdvice(userId, '2026-12', '少排一点');

    await ds!.query(SQL);

    expect((await taskRow(ds!, goal.id)).outcome_note).toBe('出差太多');
    expect(await ds!.query('SELECT body FROM review_advices')).toEqual([{ body: '少排一点' }]);
  });

  it('同一个人同一个月只有一份，换个月或换个人可以再存', async () => {
    await ds!.query(SQL);
    await insertAdvice('1', '2026-12', '第一份');

    await expect(insertAdvice('1', '2026-12', '第二份')).rejects.toThrow(/duplicate key/);
    await insertAdvice('1', '2027-01', '下个月');
    await insertAdvice('2', '2026-12', '别人的');

    expect(await ds!.query('SELECT count(*)::int AS n FROM review_advices')).toEqual([{ n: 3 }]);
  });
});
