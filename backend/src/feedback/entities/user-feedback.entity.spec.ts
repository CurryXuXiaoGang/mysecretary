import { describe, it, expect, afterAll, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../../auth/testing/test-db';
import { FEEDBACK_COLUMNS } from '../testing/feedback-columns';
import { UserFeedback } from './user-feedback.entity';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([UserFeedback]);

describe.skipIf(!ds)('UserFeedback 实体', () => {
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  it('实体建出来的列与迁移一致（生产用迁移，本地和测试用实体，两边不能分叉）', async () => {
    const rows = (await ds!.query(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'user_feedback'`)) as { column_name: string }[];
    expect(rows.map((r) => r.column_name).sort()).toEqual([...FEEDBACK_COLUMNS].sort());
  });

  it('默认值与迁移一致：待同步、分类 bug、次数 0', async () => {
    const repo = ds!.getRepository(UserFeedback);
    const saved = await repo.save(repo.create({ userId: '1', content: 'hello' }));
    const row = await repo.findOneByOrFail({ id: saved.id });
    expect(row).toMatchObject({ userId: '1', status: 'pending', category: 'bug', attempts: 0, issueNumber: null });
    expect(row.nextAttemptAt).toBeInstanceOf(Date);
  });
});
