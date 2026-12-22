import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';

vi.setConfig({ testTimeout: 30_000 });

const SQL = readFileSync(join(__dirname, '../../migrations/2026-12-22-plugin-connections.sql'), 'utf8');
const ds: DataSource | null = await createTestDataSource([]);

describe.skipIf(!ds)('2026-12-22-plugin-connections.sql', () => {
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  beforeEach(async () => {
    await ds!.query('DROP TABLE IF EXISTS plugin_feishu_notes_targets');
    await ds!.query('DROP TABLE IF EXISTS plugin_oauth_states');
    await ds!.query('DROP TABLE IF EXISTS plugin_connections');
  });

  const cols = async (table: string) =>
    ((await ds!.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = $1`,
      [table],
    )) as { column_name: string }[])
      .map((r) => r.column_name)
      .sort();

  it('建出 plugin_connections 的全部列', async () => {
    await ds!.query(SQL);
    const c = await cols('plugin_connections');
    expect(c).toEqual([
      'access_expires_at', 'access_token_enc', 'consented_at', 'created_at',
      'plugin_id', 'refresh_expires_at', 'refresh_token_enc', 'scopes',
      'status', 'updated_at', 'user_id',
    ]);
  });

  it('plugin_connections 主键是 (user_id, plugin_id)', async () => {
    await ds!.query(SQL);
    await ds!.query(
      `INSERT INTO plugin_connections (user_id, plugin_id, status, consented_at)
       VALUES (1,'feishu-notes','connected',now()),
              (2,'feishu-notes','connected',now()),
              (1,'other-plugin','connected',now())`,
    );
    await expect(
      ds!.query(
        `INSERT INTO plugin_connections (user_id, plugin_id, status, consented_at)
         VALUES (1,'feishu-notes','connected',now())`,
      ),
    ).rejects.toThrow();
  });

  it('plugin_connections status CHECK 只允许 connected/needs_reauth', async () => {
    await ds!.query(SQL);
    await ds!.query(
      `INSERT INTO plugin_connections (user_id, plugin_id, status, consented_at) VALUES (1,'p','connected',now())`,
    );
    await ds!.query(
      `INSERT INTO plugin_connections (user_id, plugin_id, status, consented_at) VALUES (2,'p','needs_reauth',now())`,
    );
    await expect(
      ds!.query(
        `INSERT INTO plugin_connections (user_id, plugin_id, status, consented_at) VALUES (3,'p','invalid',now())`,
      ),
    ).rejects.toThrow(/chk_plugin_connections_status/);
  });

  it('建出 plugin_oauth_states 的全部列', async () => {
    await ds!.query(SQL);
    const c = await cols('plugin_oauth_states');
    expect(c).toEqual([
      'code_verifier', 'consented_at', 'created_at', 'expires_at', 'plugin_id', 'state', 'user_id',
    ]);
  });

  it('plugin_oauth_states 主键是 state，重复 state 报错', async () => {
    await ds!.query(SQL);
    await ds!.query(
      `INSERT INTO plugin_oauth_states (state, user_id, plugin_id, code_verifier, consented_at, expires_at)
       VALUES ('s1', 1, 'feishu-notes', 'cv1', now(), now() + interval '10 min')`,
    );
    await expect(
      ds!.query(
        `INSERT INTO plugin_oauth_states (state, user_id, plugin_id, code_verifier, consented_at, expires_at)
         VALUES ('s1', 2, 'feishu-notes', 'cv2', now(), now() + interval '10 min')`,
      ),
    ).rejects.toThrow();
  });

  it('plugin_oauth_states 有 user_id 索引 idx_plugin_oauth_states_user_id', async () => {
    await ds!.query(SQL);
    const rows = (await ds!.query(
      `SELECT indexname FROM pg_indexes
       WHERE tablename = 'plugin_oauth_states'
         AND indexname = 'idx_plugin_oauth_states_user_id'`,
    )) as { indexname: string }[];
    expect(rows.length).toBe(1);
  });

  it('建出 plugin_feishu_notes_targets 的全部列', async () => {
    await ds!.query(SQL);
    const c = await cols('plugin_feishu_notes_targets');
    expect(c).toEqual(['app_token', 'created_at', 'table_id', 'table_url', 'updated_at', 'user_id']);
  });

  it('plugin_feishu_notes_targets 主键是 user_id', async () => {
    await ds!.query(SQL);
    await ds!.query(
      `INSERT INTO plugin_feishu_notes_targets (user_id, app_token, table_id, table_url)
       VALUES (1, 'at1', 'ti1', 'https://example.com/1')`,
    );
    await expect(
      ds!.query(
        `INSERT INTO plugin_feishu_notes_targets (user_id, app_token, table_id, table_url)
         VALUES (1, 'at2', 'ti2', 'https://example.com/2')`,
      ),
    ).rejects.toThrow();
  });

  it('可以重复执行：第二次不改变已有数据', async () => {
    await ds!.query(SQL);
    await ds!.query(
      `INSERT INTO plugin_connections (user_id, plugin_id, status, consented_at)
       VALUES (1, 'feishu-notes', 'connected', now())`,
    );
    await ds!.query(SQL);
    const [{ n }] = await ds!.query(
      'SELECT count(*)::int AS n FROM plugin_connections',
    );
    expect(n).toBe(1);
  });

  it('文件小于 5000 字节', () => {
    expect(Buffer.byteLength(SQL, 'utf8')).toBeLessThan(5000);
  });
});
