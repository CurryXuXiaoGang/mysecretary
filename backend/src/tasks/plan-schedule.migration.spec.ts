import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { User } from '../users/entities/user.entity';
import { Task } from './entities/task.entity';
import { seedTask, seedUser, taskRow } from './testing/task-seeds';

vi.setConfig({ testTimeout: 30_000 });

const SQL = readFileSync(join(__dirname, '../../migrations/2027-01-01-plan-schedule.sql'), 'utf8');
const ds: DataSource | null = await createTestDataSource([User, Task]);

const column = () =>
  ds!.query(
    `SELECT data_type, is_nullable FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'tasks' AND column_name = 'plan_schedule'`,
  );
// 测试库是按实体建的表，趁用例还没改动它先记下来
const fromEntity = ds ? await column() : [];

describe.skipIf(!ds)('2027-01-01-plan-schedule.sql', () => {
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  // 删掉这一列，回到迁移之前的样子
  beforeEach(async () => {
    await ds!.query('ALTER TABLE tasks DROP COLUMN IF EXISTS plan_schedule');
    await ds!.query('TRUNCATE tasks, users RESTART IDENTITY CASCADE');
  });

  it('加出一列可空的 jsonb，和实体定义一致；已有的任务是空的', async () => {
    const task = await seedTask(ds!, await seedUser(ds!));

    await ds!.query(SQL);

    expect(await column()).toEqual([{ data_type: 'jsonb', is_nullable: 'YES' }]);
    expect(fromEntity).toEqual(await column());
    expect((await taskRow(ds!, task.id)).plan_schedule).toBeNull();
  });

  it('重复执行不报错，已经记下的值不变', async () => {
    await ds!.query(SQL);
    const task = await seedTask(ds!, await seedUser(ds!), { level: 2 });
    const agreed = { days: [1, 3, 5], byUser: false, time: '19:30', through: '2027-01-28', weeks: 12, preview: '48213' };
    await ds!.query('UPDATE tasks SET plan_schedule = $1 WHERE id = $2', [agreed, task.id]);

    await ds!.query(SQL);

    expect((await taskRow(ds!, task.id)).plan_schedule).toEqual(agreed);
  });
});
