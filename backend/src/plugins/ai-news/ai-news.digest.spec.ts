import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { types } from 'pg';
import { createTestDataSource, destroyTestDataSource } from '../../auth/testing/test-db';
import { User } from '../../users/entities/user.entity';
import { AiNewsDigest } from './entities/ai-news-digest.entity';
import { AiNewsDigestStore, type AiNewsItem } from './ai-news.digest';

// pg 默认把 date 列解析成 Date 对象；配置成直接返回 YYYY-MM-DD 字符串，让断言可读
types.setTypeParser(1082, (val: string) => val);

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([User, AiNewsDigest]);

describe.skipIf(!ds)('AiNewsDigestStore（真实数据库）', () => {
  let store: AiNewsDigestStore;

  // 插入一个测试用户，邮箱随机避免冲突
  async function seedUser(): Promise<string> {
    const rows = await ds!.query(
      `INSERT INTO users (email) VALUES ($1) RETURNING id`,
      [`u-${Math.random().toString(36).slice(2, 10)}@test.example`],
    );
    return String(rows[0].id);
  }

  async function getRow(userId: string): Promise<Record<string, unknown> | null> {
    const rows = await ds!.query('SELECT * FROM plugin_ai_news_digests WHERE user_id = $1', [userId]);
    return rows[0] ?? null;
  }

  beforeEach(async () => {
    await ds!.query('TRUNCATE plugin_ai_news_digests, users RESTART IDENTITY CASCADE');
    store = new AiNewsDigestStore(ds!);
  });

  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  it('同时两次抢占：只有一次返回 true，表里只有一行', async () => {
    const userId = await seedUser();

    const [r1, r2] = await Promise.all([
      store.claim(userId, '2026-12-20'),
      store.claim(userId, '2026-12-20'),
    ]);

    expect([r1, r2].filter(Boolean)).toHaveLength(1);
    const rows = await ds!.query('SELECT * FROM plugin_ai_news_digests WHERE user_id = $1', [userId]);
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('generating');
  });

  it('ready 当天不能再抢', async () => {
    const userId = await seedUser();
    await store.claim(userId, '2026-12-20');
    await store.markReady(userId, '2026-12-20', [], 0);

    const result = await store.claim(userId, '2026-12-20');

    expect(result).toBe(false);
    expect((await getRow(userId))!.status).toBe('ready');
  });

  it('failed 可以重新抢，状态变回 generating', async () => {
    const userId = await seedUser();
    await store.claim(userId, '2026-12-20');
    await store.markFailed(userId, '2026-12-20');

    const result = await store.claim(userId, '2026-12-20');

    expect(result).toBe(true);
    expect((await getRow(userId))!.status).toBe('generating');
  });

  it('generating 超过 2 分钟可以重新抢', async () => {
    const userId = await seedUser();
    await store.claim(userId, '2026-12-20');
    // 直接把 claimed_at 改成 3 分钟前，模拟卡住的生成进程
    await ds!.query(
      `UPDATE plugin_ai_news_digests SET claimed_at = now() - interval '3 minutes' WHERE user_id = $1`,
      [userId],
    );

    const result = await store.claim(userId, '2026-12-20');

    expect(result).toBe(true);
    // claimed_at 被重置到 now()
    const row = await getRow(userId);
    const diff = Date.now() - new Date(row!.claimed_at as string).getTime();
    expect(diff).toBeLessThan(5000);
  });

  it('generating 未超过 2 分钟不能重新抢', async () => {
    const userId = await seedUser();
    await store.claim(userId, '2026-12-20');

    const result = await store.claim(userId, '2026-12-20');

    expect(result).toBe(false);
  });

  it('换日后覆盖旧的一份：旧日期的数据被清除', async () => {
    const userId = await seedUser();
    await store.claim(userId, '2026-12-20');
    const items: AiNewsItem[] = [{ title: '旧新闻', why: '值得关注', source: '测试媒体', link: 'https://example.com' }];
    await store.markReady(userId, '2026-12-20', items, 300);

    const result = await store.claim(userId, '2026-12-21');

    expect(result).toBe(true);
    const row = await getRow(userId);
    expect(row!.digest_date).toBe('2026-12-21');
    expect(row!.status).toBe('generating');
    expect(row!.items).toBeNull();
    expect(row!.output_tokens).toBeNull();
    expect(row!.generated_at).toBeNull();
  });

  it('get 返回当前行的完整 DigestRow', async () => {
    const userId = await seedUser();
    expect(await store.get(userId)).toBeNull();

    await store.claim(userId, '2026-12-20');
    const row = await store.get(userId);

    expect(row).not.toBeNull();
    expect(row!.userId).toBe(userId);
    expect(row!.digestDate).toBe('2026-12-20');
    expect(row!.status).toBe('generating');
    expect(row!.items).toBeNull();
    expect(row!.outputTokens).toBeNull();
    expect(row!.generatedAt).toBeNull();
    expect(row!.claimedAt).toBeInstanceOf(Date);
  });

  it('markReady 写入 items、outputTokens 和 generatedAt', async () => {
    const userId = await seedUser();
    await store.claim(userId, '2026-12-20');
    const items: AiNewsItem[] = [
      { title: 'AI 大模型新突破', why: '首次超越人类专家评估标准', source: '科技评论', link: 'https://techreview.example.com/ai-break' },
    ];

    await store.markReady(userId, '2026-12-20', items, 450);

    const row = await store.get(userId);
    expect(row!.status).toBe('ready');
    expect(row!.items).toEqual(items);
    expect(row!.outputTokens).toBe(450);
    expect(row!.generatedAt).toBeInstanceOf(Date);
  });

  it('markFailed 把状态改成 failed，不影响 items 和 outputTokens', async () => {
    const userId = await seedUser();
    await store.claim(userId, '2026-12-20');

    await store.markFailed(userId, '2026-12-20');

    const row = await store.get(userId);
    expect(row!.status).toBe('failed');
    expect(row!.items).toBeNull();
  });

  it('deleteFor 删除该用户的记录，不影响其他用户', async () => {
    const a = await seedUser();
    const b = await seedUser();
    await store.claim(a, '2026-12-20');
    await store.claim(b, '2026-12-20');

    await ds!.transaction(async (manager) => {
      await store.deleteFor(a, manager);
    });

    expect(await store.get(a)).toBeNull();
    expect(await store.get(b)).not.toBeNull();
  });

  it('deleteFor 在事务回滚时不删除数据', async () => {
    const userId = await seedUser();
    await store.claim(userId, '2026-12-20');

    await expect(
      ds!.transaction(async (manager) => {
        await store.deleteFor(userId, manager);
        throw new Error('回滚');
      }),
    ).rejects.toThrow('回滚');

    expect(await store.get(userId)).not.toBeNull();
  });
});
