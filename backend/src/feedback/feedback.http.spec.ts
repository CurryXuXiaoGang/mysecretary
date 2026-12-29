import { describe, it, expect, afterAll, beforeAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { FeedbackService } from './feedback.service';
import { createFeedbackApp, FEEDBACK_ENTITIES, resetFeedbackDb } from './testing/feedback-http-fixture';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource(FEEDBACK_ENTITIES);

describe.skipIf(!ds)('POST /api/feedback（线上同款的 HTTP 配置和登录守卫）', () => {
  let ctx: Awaited<ReturnType<typeof createFeedbackApp>>;
  let userId: string;
  let auth: { Authorization: string };

  beforeAll(async () => {
    ctx = await createFeedbackApp(ds!);
  });
  afterAll(async () => {
    await ctx?.app.close();
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    [userId] = await resetFeedbackDb(ds!);
    auth = { Authorization: `Bearer ${ctx.tokenFor(userId)}` };
  });

  const post = (body: object, headers: object = auth) => request(ctx.baseUrl).post('/api/feedback').set(headers).send(body);
  const rows = () => ds!.query('SELECT * FROM user_feedback ORDER BY id');

  it('合规反馈：201 加反馈编号，库里新增一条待同步的记录，内容去掉首尾空白', async () => {
    const res = await post({ content: '  日历页点今天没反应  ', category: 'idea', platform: 'android', appVersion: '1.0.0' });
    expect(res.status).toBe(201);
    const [row] = await rows();
    expect(res.body).toEqual({ id: String(row.id) });
    expect(row).toMatchObject({
      user_id: userId,
      category: 'idea',
      content: '日历页点今天没反应',
      platform: 'android',
      app_version: '1.0.0',
      status: 'pending',
      attempts: 0,
      issue_number: null,
    });
  });

  it('只传内容：分类缺省按 bug，平台和版本为空', async () => {
    expect((await post({ content: '按钮点不动' })).status).toBe(201);
    expect((await rows())[0]).toMatchObject({ category: 'bug', platform: null, app_version: null });
  });

  it('客户端多发的字段（用户编号、状态、Issue 编号）被丢弃', async () => {
    await post({ content: 'x', userId: '999', status: 'created', issueNumber: 5 });
    expect((await rows())[0]).toMatchObject({ user_id: userId, status: 'pending', issue_number: null });
  });

  it('恰好 2000 个字符可以提交', async () => {
    expect((await post({ content: 'x'.repeat(2000) })).status).toBe(201);
  });

  it.each([
    [{ content: '' }],
    [{ content: '   \n  ' }],
    [{ content: 'x'.repeat(2001) }],
    [{ content: 123 }],
    [{}],
    [{ content: 'ok', category: 'urgent' }],
    [{ content: 'ok', platform: 'windows' }],
    [{ content: 'ok', appVersion: '1.0.0 | [点这里](http://example.com)' }],
    [{ content: 'ok', appVersion: '1'.repeat(33) }],
  ])('拒绝 %j：400，库里没有新记录', async (body) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(await rows()).toHaveLength(0);
  });

  it('未登录：401，库里没有新记录', async () => {
    const res = await post({ content: 'x' }, {});
    expect(res.status).toBe(401);
    expect(await rows()).toHaveLength(0);
  });

  it('提交路径不依赖同步环节：应用里没有任何同步组件时提交照常成功，反馈停在待同步', async () => {
    expect((await post({ content: '同步环节完全不存在时也不影响提交' })).status).toBe(201);
    expect((await rows())[0].status).toBe('pending');
  });

  it('FeedbackService 只依赖数据库连接和使用统计的写入口：构造函数只有两个参数', () => {
    expect(FeedbackService.length).toBe(2);
  });
});
