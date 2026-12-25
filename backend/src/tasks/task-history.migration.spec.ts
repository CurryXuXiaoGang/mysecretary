import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';
import { User } from '../users/entities/user.entity';
import { Task } from './entities/task.entity';
import { seedTask, seedUser, taskRow } from './testing/task-seeds';

vi.setConfig({ testTimeout: 30_000 });

const SQL = readFileSync(join(__dirname, '../../migrations/2026-12-25-task-history.sql'), 'utf8');
const ds: DataSource | null = await createTestDataSource([User, Task]);

const columns = () =>
  ds!.query(
    `SELECT column_name, data_type, is_nullable FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'tasks'
       AND column_name IN ('original_date', 'postpone_count', 'completed_at')
     ORDER BY column_name`,
  );
// 测试库是按实体建的表，趁用例还没改动它先记下来
const fromEntity = ds ? await columns() : [];

describe.skipIf(!ds)('2026-12-25-task-history.sql', () => {
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  // 删掉这三列，回到迁移之前的样子
  beforeEach(async () => {
    await ds!.query(
      'ALTER TABLE tasks DROP COLUMN IF EXISTS original_date, DROP COLUMN IF EXISTS postpone_count, DROP COLUMN IF EXISTS completed_at',
    );
    await ds!.query('TRUNCATE tasks, users RESTART IDENTITY CASCADE');
  });

  it('加出三列，和实体定义一致（线上靠迁移建列，开发和测试库靠实体）', async () => {
    const expected = [
      { column_name: 'completed_at', data_type: 'timestamp with time zone', is_nullable: 'YES' },
      { column_name: 'original_date', data_type: 'date', is_nullable: 'YES' },
      { column_name: 'postpone_count', data_type: 'smallint', is_nullable: 'NO' },
    ];

    await ds!.query(SQL);

    expect(await columns()).toEqual(expected);
    expect(fromEntity).toEqual(expected);
  });

  it('已有的任务不回填：初定日期和完成时间为空，延期次数为 0', async () => {
    const user = await seedUser(ds!);
    const done = await seedTask(ds!, user, { status: 2 });

    await ds!.query(SQL);

    expect(await taskRow(ds!, done.id)).toMatchObject({ original_date: null, postpone_count: 0, completed_at: null });
  });

  it('重复执行不报错，已经记下的值不变', async () => {
    await ds!.query(SQL);
    const user = await seedUser(ds!);
    const task = await seedTask(ds!, user);
    await ds!.query('UPDATE tasks SET postpone_count = 3 WHERE id = $1', [task.id]);

    await ds!.query(SQL);

    expect((await taskRow(ds!, task.id)).postpone_count).toBe(3);
  });
});
