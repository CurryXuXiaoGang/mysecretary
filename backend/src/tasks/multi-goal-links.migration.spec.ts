import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { User } from '../users/entities/user.entity';
import { Task } from './entities/task.entity';
import { seedTask, seedUser, taskRow } from './testing/task-seeds';

vi.setConfig({ testTimeout: 30_000 });

const SQL = readFileSync(join(__dirname, '../../migrations/2027-01-04-multi-goal-links.sql'), 'utf8');
const ds: DataSource | null = await createTestDataSource([User, Task]);

const columns = () =>
  ds!.query(
    `SELECT column_name, udt_name, is_nullable, column_default FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'tasks' AND column_name IN ('goal_ids', 'dropped_goal_ids')
     ORDER BY column_name`,
  );
// 测试库是按实体建的表，趁用例还没改动它先记下来
const fromEntity = ds ? await columns() : [];

describe.skipIf(!ds)('2027-01-04-multi-goal-links.sql', () => {
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  // 删掉这两列，回到迁移之前的样子
  beforeEach(async () => {
    await ds!.query('ALTER TABLE tasks DROP COLUMN IF EXISTS goal_ids, DROP COLUMN IF EXISTS dropped_goal_ids');
    await ds!.query('TRUNCATE tasks, users RESTART IDENTITY CASCADE');
  });

  it('加两列，和实体定义一致；原来归着目标的回填进去，goal_id 不动', async () => {
    const user = await seedUser(ds!);
    const linked = await seedTask(ds!, user);
    const free = await seedTask(ds!, user);
    await ds!.query('UPDATE tasks SET goal_id = 7 WHERE id = $1', [linked.id]);

    await ds!.query(SQL);

    const column = (column_name: string) => ({ column_name, udt_name: '_int8', is_nullable: 'NO', column_default: "'{}'::bigint[]" });
    expect(await columns()).toEqual([column('dropped_goal_ids'), column('goal_ids')]);
    expect(fromEntity).toEqual(await columns());
    expect(await taskRow(ds!, linked.id)).toMatchObject({ goal_id: '7', goal_ids: ['7'], dropped_goal_ids: [] });
    expect(await taskRow(ds!, free.id)).toMatchObject({ goal_id: null, goal_ids: [] });
  });

  it('重复执行不报错，已经记下的几个目标不变；旧版本之后只写了 goal_id 的补上', async () => {
    await ds!.query(SQL);
    const user = await seedUser(ds!);
    const many = await seedTask(ds!, user);
    const old = await seedTask(ds!, user);
    await ds!.query("UPDATE tasks SET goal_id = 7, goal_ids = '{7,8}' WHERE id = $1", [many.id]);
    await ds!.query('UPDATE tasks SET goal_id = 9 WHERE id = $1', [old.id]);

    await ds!.query(SQL);

    expect((await taskRow(ds!, many.id)).goal_ids).toEqual(['7', '8']);
    expect((await taskRow(ds!, old.id)).goal_ids).toEqual(['9']);
  });
});
