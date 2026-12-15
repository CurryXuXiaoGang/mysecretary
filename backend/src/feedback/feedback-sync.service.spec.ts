import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';
import { UserFeedback } from './entities/user-feedback.entity';
import { FeedbackSyncClient, FeedbackSyncError, FeedbackSyncRequest, FeedbackSyncResult } from './feedback-sync.client';
import { FeedbackSyncService, retryDelayMinutes } from './feedback-sync.service';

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

const secondsUntilNext = async (id: string) =>
  Number((await ds!.query('SELECT EXTRACT(EPOCH FROM (next_attempt_at - now()))::float8 AS secs FROM user_feedback WHERE id = $1', [id]))[0].secs);

describe('retryDelayMinutes（失败后的退避：1、2、4…最长 60 分钟）', () => {
  it.each([
    [1, 1],
    [2, 2],
    [3, 4],
    [4, 8],
    [7, 60],
    [20, 60],
  ])('第 %i 次失败后等 %i 分钟', (attempts, minutes) => {
    expect(retryDelayMinutes(attempts)).toBe(minutes);
  });
});

describe.skipIf(!ds)('FeedbackSyncService.syncOnce（结果回写）', () => {
  it.each(['created', 'exists'] as const)('Lambda 返回 %s：写回 Issue 编号和链接，状态改为已同步', async (status) => {
    const id = await seed();
    client.queue = [{ status, issueNumber: 7, issueUrl: 'https://github.com/o/r/issues/7' }];
    await service.syncOnce();
    expect(await row(id)).toMatchObject({ status: 'created', issue_number: 7, issue_url: 'https://github.com/o/r/issues/7', claimed_at: null });
    expect((await row(id)).synced_at).toBeInstanceOf(Date);
    expect((await row(id)).content).toBe('日历同步后少了三条任务'); // 库里的原文不会因为同步被改动（被扣留时运维人员靠它查看）
  });

  it('送去的请求里有这条反馈的全部字段', async () => {
    const id = await seed({ content: '助手回复变慢了' });
    await service.syncOnce();
    expect(client.calls).toHaveLength(1);
    expect(client.calls[0]).toMatchObject({ id, category: 'idea', content: '助手回复变慢了', platform: null, appVersion: null });
    expect(client.calls[0].createdAt).toBeInstanceOf(Date);
  });

  it('in_progress：回到待同步，一分钟后再试，次数不变', async () => {
    const id = await seed({ attempts: 2 });
    client.queue = [{ status: 'in_progress' }];
    await service.syncOnce();
    expect(await row(id)).toMatchObject({ status: 'pending', attempts: 2, claimed_at: null });
    const secs = await secondsUntilNext(id);
    expect(secs).toBeGreaterThan(30);
    expect(secs).toBeLessThan(90);
  });

  it('quota_exceeded：推迟到次日北京时间 00:00，次数不变', async () => {
    const id = await seed({ attempts: 2 });
    client.queue = [{ status: 'quota_exceeded' }];
    await service.syncOnce();
    const [{ expected }] = await ds!.query(`SELECT (date_trunc('day', now() AT TIME ZONE 'Asia/Shanghai') + interval '1 day') AT TIME ZONE 'Asia/Shanghai' AS expected`);
    const after = await row(id);
    expect(after).toMatchObject({ status: 'pending', attempts: 2, claimed_at: null });
    expect(after.next_attempt_at).toEqual(expected);
  });

  it.each([
    [0, 1],
    [3, 8],
    [10, 60],
  ])('失败：已失败 %i 次的反馈，次数加一，下次尝试在 %i 分钟后', async (before, minutes) => {
    const id = await seed({ attempts: before });
    client.queue = [new FeedbackSyncError('调用分诊处理程序失败（TimeoutError）')];
    await service.syncOnce();
    expect(await row(id)).toMatchObject({ status: 'pending', attempts: before + 1, claimed_at: null });
    const secs = await secondsUntilNext(id);
    expect(secs).toBeGreaterThan(minutes * 60 - 30);
    expect(secs).toBeLessThan(minutes * 60 + 5);
  });

  it('不认识的异常也当作失败，不会让这一轮中断', async () => {
    const first = await seed();
    const second = await seed();
    client.queue = [new Error('boom'), { status: 'created', issueNumber: 9, issueUrl: 'https://github.com/o/r/issues/9' }];
    await service.syncOnce();
    expect(await row(first)).toMatchObject({ status: 'pending', attempts: 1 });
    expect(await row(second)).toMatchObject({ status: 'created', issue_number: 9 });
  });

  it('回写时这一行已经被删除（用户注销）：不报错', async () => {
    const id = await seed();
    client.hook = async (req) => {
      await ds!.query('DELETE FROM user_feedback WHERE id = $1', [req.id]);
    };
    await expect(service.syncOnce()).resolves.toBeUndefined();
    expect(await row(id)).toBeUndefined();
  });

  it('没有配置同步目标时什么都不做', async () => {
    const id = await seed();
    client.enabled = false;
    await service.syncOnce();
    expect(client.calls).toHaveLength(0);
    expect(await row(id)).toMatchObject({ status: 'pending' });
  });

  it('不认识的返回状态当作失败：次数加一，行回到待同步，约一分钟后重试', async () => {
    const id = await seed();
    client.queue = [{ status: 'weird' } as never];
    await service.syncOnce();
    expect(await row(id)).toMatchObject({ status: 'pending', attempts: 1, claimed_at: null });
    const secs = await secondsUntilNext(id);
    expect(secs).toBeGreaterThan(30);
    expect(secs).toBeLessThan(90);
  });
});

describe.skipIf(!ds)('FeedbackSyncService.abandonStale（满 24 小时放弃）', () => {
  it('从提交起超过 24 小时仍待同步的反馈标为失败，写一条 ERROR 日志，日志里有编号、没有正文', async () => {
    const errorLog = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const old = await seed({ ageHours: 25, content: '这段正文绝对不能出现在日志里' });
    const fresh = await seed({ ageHours: 23 });

    await service.abandonStale();

    expect(await row(old)).toMatchObject({ status: 'failed', claimed_at: null });
    expect(await row(fresh)).toMatchObject({ status: 'pending' });
    expect(errorLog).toHaveBeenCalledTimes(1);
    const message = String(errorLog.mock.calls[0][0]);
    expect(message).toContain(old);
    expect(message).not.toContain('绝对不能出现');
  });

  it('同步中的：取走已超过 10 分钟的算中断，也放弃；刚取走的不动', async () => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const stuck = await seed({ ageHours: 25, status: 'syncing', claimedMinutesAgo: 30 });
    const inFlight = await seed({ ageHours: 25, status: 'syncing', claimedMinutesAgo: 1 });
    await service.abandonStale();
    expect((await row(stuck)).status).toBe('failed');
    expect((await row(inFlight)).status).toBe('syncing');
  });

  it('已同步的旧记录不动，没有可放弃的时不写 ERROR', async () => {
    const errorLog = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const done = await seed({ ageHours: 48, status: 'created' });
    await service.abandonStale();
    expect((await row(done)).status).toBe('created');
    expect(errorLog).not.toHaveBeenCalled();
  });

  it('syncOnce 先放弃再取行：超过 24 小时的不会再被送去同步', async () => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const old = await seed({ ageHours: 25 });
    await service.syncOnce();
    expect(client.calls).toHaveLength(0);
    expect((await row(old)).status).toBe('failed');
  });
});

describe.skipIf(!ds)('FeedbackSyncService.tick（定时任务）', () => {
  it('每分钟由定时任务调用', () => {
    const options = Reflect.getMetadata('SCHEDULE_CRON_OPTIONS', FeedbackSyncService.prototype.tick);
    expect(options.cronTime).toBe(CronExpression.EVERY_MINUTE);
  });

  it('没有配置同步目标时，反馈放了 25 小时也还是待同步，没有 ERROR 日志，没有调用', async () => {
    const errorLog = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const id = await seed({ ageHours: 25 });
    client.enabled = false;
    await service.tick();
    expect(await row(id)).toMatchObject({ status: 'pending' });
    expect(errorLog).not.toHaveBeenCalled();
    expect(client.calls).toHaveLength(0);
  });

  it('上一轮没结束时，下一轮直接跳过', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const syncOnce = vi.spyOn(service, 'syncOnce').mockImplementation(() => gate);
    const first = service.tick();
    await service.tick();
    expect(syncOnce).toHaveBeenCalledTimes(1);
    release();
    await first;
    await service.tick();
    expect(syncOnce).toHaveBeenCalledTimes(2);
  });

  it('一轮出错不会抛出来（否则调度器会把它当未处理的异常），只记一条 WARN，下一轮照常', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const syncOnce = vi.spyOn(service, 'syncOnce').mockRejectedValueOnce(new Error('db down'));
    await expect(service.tick()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    await service.tick();
    expect(syncOnce).toHaveBeenCalledTimes(2);
  });
});

const leaksText = (haystack: string, secret: string): boolean => {
  for (let i = 0; i + 8 <= secret.length; i++) if (haystack.includes(secret.slice(i, i + 8))) return true;
  return false;
};

describe.skipIf(!ds)('已被注销清除的反馈不再送去同步', () => {
  it('同一批里，前一条同步期间后一条被删除：后一条不会被送去开 Issue', async () => {
    const first = await seed();
    const second = await seed();
    client.hook = async (req) => {
      if (req.id === first) await ds!.query('DELETE FROM user_feedback WHERE id = $1', [second]);
    };
    await service.syncOnce();
    expect(client.calls.map((c) => c.id)).toEqual([first]);
    expect(await row(second)).toBeUndefined();
  });

  it('取走之前就被删除的行，不会出现在取行结果里', async () => {
    const id = await seed();
    await ds!.query('DELETE FROM user_feedback WHERE id = $1', [id]);
    expect(await service.claimBatch()).toHaveLength(0);
  });
});

describe.skipIf(!ds)('同步任务的日志里没有反馈正文', () => {
  it('成功、失败、额度用完、放弃四条路径的日志都只有编号和状态', async () => {
    const content = '助手把周会安排到了凌晨三点钟，而且只有我一个人';
    const spies = (['log', 'warn', 'error', 'debug', 'verbose'] as const).map((m) => vi.spyOn(Logger.prototype, m).mockImplementation(() => undefined));
    await seed({ content });
    await seed({ content });
    await seed({ content });
    await seed({ content, ageHours: 25 });
    client.queue = [
      { status: 'created', issueNumber: 7, issueUrl: 'https://github.com/o/r/issues/7' },
      new FeedbackSyncError('调用分诊处理程序失败（TimeoutError）'),
      { status: 'quota_exceeded' },
    ];

    await service.syncOnce();

    const printed = spies.flatMap((s) => s.mock.calls).map((args) => args.map(String).join(' ')).join('\n');
    for (const expected of ['已同步为 Issue #7', '同步失败（第 1 次）', '名额用完', '同步放弃']) expect(printed).toContain(expected);
    expect(leaksText(printed, content)).toBe(false);
  });
});
