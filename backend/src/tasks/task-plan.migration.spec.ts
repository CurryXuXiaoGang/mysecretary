import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';
import { User } from '../users/entities/user.entity';
import { Task } from './entities/task.entity';

vi.setConfig({ testTimeout: 30_000 });

const SQL = readFileSync(
  join(__dirname, '../../migrations/2026-12-23-task-plan.sql'),
  'utf8',
);
// createTestDataSource 用 synchronize:true 建出完整的 tasks 表（含 Task 实体当前定义的所有列）；
// beforeEach 把四列先删掉，让每个用例都从"迁移前"的状态开始运行 SQL。
const ds: DataSource | null = await createTestDataSource([User, Task]);

describe.skipIf(!ds)('2026-12-23-task-plan.sql', () => {
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  beforeEach(async () => {
    // 删掉四列（IF EXISTS：Task 实体尚未加这四列时为 no-op）
    await ds!.query('ALTER TABLE tasks DROP COLUMN IF EXISTS plan_id');
    await ds!.query('ALTER TABLE tasks DROP COLUMN IF EXISTS plan_start_stage');
    await ds!.query('ALTER TABLE tasks DROP COLUMN IF EXISTS plan_started_on');
    await ds!.query('ALTER TABLE tasks DROP COLUMN IF EXISTS plan_practice');
    // 清空数据，避免 FK 残留
    await ds!.query('TRUNCATE tasks, users RESTART IDENTITY CASCADE');
  });

  const colNames = async (): Promise<string[]> =>
    ((await ds!.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'tasks'`,
    )) as { column_name: string }[]).map((r) => r.column_name);

  it('四列都存在', async () => {
    await ds!.query(SQL);
    const cols = await colNames();
    expect(cols).toContain('plan_id');
    expect(cols).toContain('plan_start_stage');
    expect(cols).toContain('plan_started_on');
    expect(cols).toContain('plan_practice');
  });

  it('四列均为可空，可以不填这些字段插入任务', async () => {
    await ds!.query(SQL);
    const [{ id: userId }] = await ds!.query(
      `INSERT INTO users (email) VALUES ('plan-migrate@example.com') RETURNING id`,
    );
    await expect(
      ds!.query(
        `INSERT INTO tasks (user_id, level, title, period_start, period_end, status, source)
         VALUES ($1, 4, '测试任务', '2026-12-23', '2026-12-23', 1, 1)`,
        [userId],
      ),
    ).resolves.not.toThrow();
  });

  it('四列在 is_nullable 上全部是 YES', async () => {
    await ds!.query(SQL);
    const rows = (await ds!.query(
      `SELECT column_name, is_nullable FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'tasks'
         AND column_name IN ('plan_id','plan_start_stage','plan_started_on','plan_practice')`,
    )) as { column_name: string; is_nullable: string }[];
    expect(rows).toHaveLength(4);
    for (const r of rows) {
      expect(r.is_nullable).toBe('YES');
    }
  });

  it('连续执行两次不报错，已有数据不变', async () => {
    await ds!.query(SQL);
    const [{ id: userId }] = await ds!.query(
      `INSERT INTO users (email) VALUES ('idempotent@example.com') RETURNING id`,
    );
    await ds!.query(
      `INSERT INTO tasks (user_id, level, title, period_start, period_end, status, source, plan_id)
       VALUES ($1, 2, '幂等目标', '2026-12-01', '2026-12-31', 1, 1, 'plan-expression-12w')`,
      [userId],
    );
    // 第二次执行不报错
    await expect(ds!.query(SQL)).resolves.not.toThrow();
    // 已有数据不变
    const [{ n }] = await ds!.query(
      `SELECT count(*)::int AS n FROM tasks WHERE plan_id = 'plan-expression-12w'`,
    );
    expect(n).toBe(1);
  });
});
