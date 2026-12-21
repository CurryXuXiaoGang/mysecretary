import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';

vi.setConfig({ testTimeout: 30_000 });

const SQL = readFileSync(join(__dirname, '../../migrations/2026-12-21-plugins.sql'), 'utf8');
const ds: DataSource | null = await createTestDataSource([]);

describe.skipIf(!ds)('2026-12-21-plugins.sql', () => {
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  beforeEach(async () => {
    // 每次重置：删掉两张新表，重建最简版 chat_messages（不含 plugin_cards）
    await ds!.query('DROP TABLE IF EXISTS plugin_ai_news_digests');
    await ds!.query('DROP TABLE IF EXISTS plugin_installations');
    await ds!.query('DROP TABLE IF EXISTS chat_messages');
    await ds!.query(`
      CREATE TABLE chat_messages (
        id      bigserial PRIMARY KEY,
        user_id bigint    NOT NULL,
        role    smallint  NOT NULL,
        content text      NOT NULL
      )
    `);
  });

  const cols = async (table: string) =>
    ((await ds!.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = $1`,
      [table],
    )) as { column_name: string }[])
      .map((r) => r.column_name)
      .sort();

  it('建出 plugin_installations 的全部列', async () => {
    await ds!.query(SQL);
    const c = await cols('plugin_installations');
    expect(c).toEqual(['installed_at', 'plugin_id', 'user_id']);
  });

  it('plugin_installations 主键是 (user_id, plugin_id)', async () => {
    await ds!.query(SQL);
    // 不同组合可以共存
    await ds!.query(
      `INSERT INTO plugin_installations (user_id, plugin_id) VALUES (1,'ai-news'),(2,'ai-news'),(1,'other')`,
    );
    // 重复主键报错
    await expect(
      ds!.query(`INSERT INTO plugin_installations (user_id, plugin_id) VALUES (1,'ai-news')`),
    ).rejects.toThrow();
  });

  it('建出 plugin_ai_news_digests 的全部列', async () => {
    await ds!.query(SQL);
    const c = await cols('plugin_ai_news_digests');
    expect(c).toEqual([
      'claimed_at', 'digest_date', 'generated_at', 'items', 'output_tokens', 'status', 'user_id',
    ]);
  });

  it('plugin_ai_news_digests status CHECK 只允许 generating/ready/failed', async () => {
    await ds!.query(SQL);
    await ds!.query(
      `INSERT INTO plugin_ai_news_digests (user_id, digest_date, status) VALUES (1,'2026-12-21','generating')`,
    );
    await ds!.query(
      `INSERT INTO plugin_ai_news_digests (user_id, digest_date, status) VALUES (2,'2026-12-21','ready')`,
    );
    await ds!.query(
      `INSERT INTO plugin_ai_news_digests (user_id, digest_date, status) VALUES (3,'2026-12-21','failed')`,
    );
    await expect(
      ds!.query(
        `INSERT INTO plugin_ai_news_digests (user_id, digest_date, status) VALUES (4,'2026-12-21','invalid')`,
      ),
    ).rejects.toThrow(/chk_plugin_ai_news_digests_status/);
  });

  it('plugin_ai_news_digests 可空列默认为 null，claimed_at 自动赋值', async () => {
    await ds!.query(SQL);
    await ds!.query(
      `INSERT INTO plugin_ai_news_digests (user_id, digest_date, status) VALUES (1,'2026-12-21','generating')`,
    );
    const [row] = await ds!.query(
      `SELECT items, output_tokens, generated_at,
              claimed_at <= now() AS claimed_ok
       FROM plugin_ai_news_digests WHERE user_id = 1`,
    );
    expect(row.items).toBeNull();
    expect(row.output_tokens).toBeNull();
    expect(row.generated_at).toBeNull();
    expect(row.claimed_ok).toBe(true);
  });

  it('chat_messages 增加可空的 plugin_cards 列', async () => {
    await ds!.query(SQL);
    expect(await cols('chat_messages')).toContain('plugin_cards');
    // 不带 plugin_cards 的行仍然可以写入
    await ds!.query(`INSERT INTO chat_messages (user_id, role, content) VALUES (1, 1, 'hello')`);
    const [row] = await ds!.query('SELECT plugin_cards FROM chat_messages');
    expect(row.plugin_cards).toBeNull();
  });

  it('可以重复执行：第二次不改变已有数据', async () => {
    await ds!.query(SQL);
    await ds!.query(`INSERT INTO plugin_installations (user_id, plugin_id) VALUES (1,'ai-news')`);
    await ds!.query(SQL);
    const [{ n }] = await ds!.query(
      'SELECT count(*)::int AS n FROM plugin_installations',
    );
    expect(n).toBe(1);
  });

  it('文件小于 5000 字节', () => {
    expect(Buffer.byteLength(SQL, 'utf8')).toBeLessThan(5000);
  });
});
