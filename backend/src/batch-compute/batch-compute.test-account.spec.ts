import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { User } from '../users/entities/user.entity';
import { Task } from '../tasks/entities/task.entity';
import { BatchComputeLog } from './entities/batch-compute-log.entity';
import { BatchComputeService } from './batch-compute.service';
import { testAnalytics } from '../analytics/testing/analytics-stub';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([User, Task, BatchComputeLog]);

describe.skipIf(!ds)('夜间批量排期：不处理测试账户', () => {
  let service: BatchComputeService;

  beforeEach(async () => {
    vi.restoreAllMocks();
    await ds!.query('TRUNCATE batch_compute_logs, tasks, users RESTART IDENTITY CASCADE');
    service = new BatchComputeService(
      ds!.getRepository(User),
      ds!.getRepository(Task),
      ds!.getRepository(BatchComputeLog),
      { llm: { invoke: vi.fn() } } as never,
      testAnalytics(),
      null,
      null,
      null,
      null,
    );
  });
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  it('runBatchCompute 只处理普通账户：测试账户一次也不处理，也不写运行日志', async () => {
    await ds!.query(`INSERT INTO users (nickname) VALUES (NULL)`);
    await ds!.query(`INSERT INTO users (is_test, nickname) VALUES (true, '测试账户')`);
    const spy = vi.spyOn(service, 'runForUser').mockResolvedValue(undefined);

    await service.runBatchCompute();

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0]).toMatchObject({ isTest: false });
    const logs = await ds!.query('SELECT count(*)::int AS n FROM batch_compute_logs');
    expect(logs[0].n).toBe(0);
  });
});
