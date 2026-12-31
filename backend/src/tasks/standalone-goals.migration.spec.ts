import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { User } from '../users/entities/user.entity';
import { Task } from './entities/task.entity';
import { seedTask, seedUser, taskRow } from './testing/task-seeds';

vi.setConfig({ testTimeout: 30_000 });

const SQL = readFileSync(join(__dirname, '../../migrations/2027-01-02-standalone-goals.sql'), 'utf8');
const ds: DataSource | null = await createTestDataSource([User, Task]);

const columns = () =>
  ds!.query(
    `SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'tasks' AND column_name IN ('auto_split', 'goal_id')
     ORDER BY column_name`,
  );
const foreignKeys = () =>
  ds!.query(
    `SELECT 1 FROM information_schema.key_column_usage k JOIN information_schema.table_constraints c USING (constraint_name)
     WHERE c.constraint_type = 'FOREIGN KEY' AND k.table_name = 'tasks' AND k.column_name = 'goal_id'`,
  );
// 测试库是按实体建的表，趁用例还没改动它先记下来
const fromEntity = ds ? await columns() : [];

describe.skipIf(!ds)('2027-01-02-standalone-goals.sql', () => {
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  // 删掉这两列，回到迁移之前的样子
  beforeEach(async () => {
    await ds!.query('ALTER TABLE tasks DROP COLUMN IF EXISTS auto_split, DROP COLUMN IF EXISTS goal_id');
    await ds!.query('TRUNCATE tasks, users RESTART IDENTITY CASCADE');
  });

  it('加出两列可空的，和实体定义一致，归属不建外键；已有的任务是空的', async () => {
    const goal = await seedTask(ds!, await seedUser(ds!), { level: 2 });

    await ds!.query(SQL);

    expect(await columns()).toEqual([
      { column_name: 'auto_split', data_type: 'boolean', is_nullable: 'YES', column_default: null },
      { column_name: 'goal_id', data_type: 'bigint', is_nullable: 'YES', column_default: null },
    ]);
    expect(fromEntity).toEqual(await columns());
    expect(await foreignKeys()).toEqual([]);
    expect(await taskRow(ds!, goal.id)).toMatchObject({ auto_split: null, goal_id: null, title: '任务' });
  });

  it('重复执行不报错，已经记下的值不变', async () => {
    await ds!.query(SQL);
    const task = await seedTask(ds!, await seedUser(ds!), { level: 2 });
    await ds!.query('UPDATE tasks SET auto_split = false, goal_id = 7 WHERE id = $1', [task.id]);

    await ds!.query(SQL);

    expect(await taskRow(ds!, task.id)).toMatchObject({ auto_split: false, goal_id: '7' });
  });
});
