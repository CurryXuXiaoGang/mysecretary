import { describe, it, expect, afterAll, beforeAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';
import { createFeedbackApp, FEEDBACK_ENTITIES, resetFeedbackDb } from './testing/feedback-http-fixture';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource(FEEDBACK_ENTITIES);

describe.skipIf(!ds)('每个用户每天最多提交 5 条反馈', () => {
  let ctx: Awaited<ReturnType<typeof createFeedbackApp>>;
  let userA: string;
  let userB: string;

  beforeAll(async () => {
    ctx = await createFeedbackApp(ds!);
  });
  afterAll(async () => {
    await ctx?.app.close();
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    [userA, userB] = await resetFeedbackDb(ds!);
  });

  const as = (userId: string) => ({ Authorization: `Bearer ${ctx.tokenFor(userId)}` });
  const post = (userId: string, body: object) => request(ctx.baseUrl).post('/api/feedback').set(as(userId)).send(body);
  const count = async (userId: string) => Number((await ds!.query('SELECT count(*)::int AS n FROM user_feedback WHERE user_id = $1', [userId]))[0].n);
  const submitMany = async (userId: string, n: number) => {
    for (let i = 0; i < n; i++) expect((await post(userId, { content: `第 ${i} 条` })).status).toBe(201);
  };

  it('第 6 条被拒绝：429 加中文提示，库里仍是 5 条', async () => {
    await submitMany(userA, 5);
    const res = await post(userA, { content: '第 6 条' });
    expect(res.status).toBe(429);
    expect(res.body).toMatchObject({ statusCode: 429, message: '今天提交次数已达上限，请明天再试' });
    expect(await count(userA)).toBe(5);
  });

  it('额度按用户独立：A 用完不影响 B', async () => {
    await submitMany(userA, 5);
    expect((await post(userB, { content: 'B 的第 1 条' })).status).toBe(201);
  });

  it('北京时间进入下一天后恢复（把已有的记录挪到前一天）', async () => {
    await submitMany(userA, 5);
    await ds!.query(`UPDATE user_feedback SET created_at = created_at - interval '1 day' WHERE user_id = $1`, [userA]);
    expect((await post(userA, { content: '新的一天' })).status).toBe(201);
  });

  it('被 400 拒绝的提交不占额度', async () => {
    for (const body of [{ content: '' }, { content: 'ok', category: 'urgent' }, { content: 'x'.repeat(2001) }]) {
      expect((await post(userA, body)).status).toBe(400);
    }
    await submitMany(userA, 5);
  });

  it('并发发出 10 个请求，恰好成功 5 个', async () => {
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => post(userA, { content: `并发 ${i}` })));
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 201, 201, 201, 201, 429, 429, 429, 429, 429]);
    expect(await count(userA)).toBe(5);
  });
});
