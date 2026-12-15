import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';
import { UserFeedback } from './entities/user-feedback.entity';
import { FeedbackSyncClient, FeedbackSyncRequest, FeedbackSyncResult } from './feedback-sync.client';
import { FeedbackSyncService } from './feedback-sync.service';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([UserFeedback]);

// 假的同步目标：记下每次调用，按队列返回结果（队列空了就返回 created），hook 可以在调用中途做点事
class FakeSyncClient extends FeedbackSyncClient {
  enabled = true;
  calls: FeedbackSyncRequest[] = [];
  queue: Array<FeedbackSyncResult | Error> = [];
  hook?: (req: FeedbackSyncRequest) => Promise<void>;

  async sync(req: FeedbackSyncRequest): Promise<FeedbackSyncResult> {
    this.calls.push(req);
    await this.hook?.(req);
    const next = this.queue.shift();
    if (next instanceof Error) throw next;
    const n = 100 + Number(req.id);
    return next ?? { status: 'created', issueNumber: n, issueUrl: `https://github.com/o/r/issues/${n}` };
  }
}

interface Seed {
  status?: string;
  attempts?: number;
  ageHours?: number; // 提交到现在多久
  dueInMinutes?: number; // 下次可尝试的时间：负数表示已经到点
  claimedMinutesAgo?: number | null;
  content?: string;
  userId?: string;
}

async function seed(o: Seed = {}): Promise<string> {
  const rows = await ds!.query(
    `INSERT INTO user_feedback (user_id, category, content, status, attempts, created_at, next_attempt_at, claimed_at)
     VALUES ($1, 'idea', $2, $3, $4, now() - make_interval(hours => $5::int), now() + make_interval(mins => $6::int),
             CASE WHEN $7::int IS NULL THEN NULL ELSE now() - make_interval(mins => $7::int) END)
     RETURNING id`,
    [o.userId ?? '1', o.content ?? '日历同步后少了三条任务', o.status ?? 'pending', o.attempts ?? 0, o.ageHours ?? 0, o.dueInMinutes ?? -1, o.claimedMinutesAgo ?? null],
  );
  return String(rows[0].id);
}
const row = async (id: string) => (await ds!.query('SELECT * FROM user_feedback WHERE id = $1', [id]))[0];

let client: FakeSyncClient;
let service: FeedbackSyncService;

beforeEach(async () => {
  vi.restoreAllMocks();
  if (!ds) return;
  await ds.query('TRUNCATE user_feedback RESTART IDENTITY');
  client = new FakeSyncClient();
  service = new FeedbackSyncService(ds, client);
});
afterAll(async () => {
  await destroyTestDataSource(ds);
});

describe.skipIf(!ds)('FeedbackSyncService.claimBatch（取行）', () => {
  it('取走到点的待同步反馈，置为同步中并记下取走时间', async () => {
    const id = await seed();
    const claimed = await service.claimBatch();
    expect(claimed).toHaveLength(1);
    expect(claimed[0]).toMatchObject({ id, category: 'idea', content: '日历同步后少了三条任务', platform: null, appVersion: null, attempts: 0 });
    expect(claimed[0].createdAt).toBeInstanceOf(Date);
    expect(await row(id)).toMatchObject({ status: 'syncing' });
    expect((await row(id)).claimed_at).toBeInstanceOf(Date);
  });

  it('没到点的待同步、已同步、已放弃的都不取', async () => {
    await seed({ dueInMinutes: 10 });
    await seed({ status: 'created' });
    await seed({ status: 'failed' });
    expect(await service.claimBatch()).toHaveLength(0);
  });

  it('每轮最多 5 条，按编号顺序', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 7; i++) ids.push(await seed());
    expect((await service.claimBatch()).map((r) => r.id)).toEqual(ids.slice(0, 5));
    expect((await service.claimBatch()).map((r) => r.id)).toEqual(ids.slice(5));
  });

  it('同步中超过 10 分钟的被重新取走，没超过的不动', async () => {
    const stale = await seed({ status: 'syncing', claimedMinutesAgo: 11 });
    await seed({ status: 'syncing', claimedMinutesAgo: 2 });
    expect((await service.claimBatch()).map((r) => r.id)).toEqual([stale]);
  });

  it('从提交起超过 24 小时的不取（由放弃逻辑处理）', async () => {
    await seed({ ageHours: 25 });
    expect(await service.claimBatch()).toHaveLength(0);
  });

  it('两个实例同时取，互不重叠，合起来取完', async () => {
    for (let i = 0; i < 8; i++) await seed();
    const other = new FeedbackSyncService(ds!, client);
    const [a, b] = await Promise.all([service.claimBatch(), other.claimBatch()]);
    const ids = [...a, ...b].map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(8);
  });
});
