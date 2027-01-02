// 迁移先于代码执行：重复执行不报错，旧版本写连接表的语句照常能用，表结构和实体一致
import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../../testing/test-db';
import { PluginAppFlow } from '../entities/plugin-app-flow.entity';
import { PluginConnection } from '../entities/plugin-connection.entity';

const ds: DataSource | null = await createTestDataSource([]);
const sql = (name: string) => readFileSync(join(__dirname, '../../../migrations', name), 'utf8');

describe.skipIf(!ds)('2027-01-06-feishu-own-app.sql', () => {
  beforeAll(async () => {
    await ds!.query(sql('2026-12-22-plugin-connections.sql'));
    await ds!.query(sql('2027-01-04-note-folder.sql'));
    await ds!.query(sql('2027-01-06-feishu-own-app.sql'));
    await ds!.query(sql('2027-01-06-feishu-own-app.sql'));
  });
  afterAll(async () => { await destroyTestDataSource(ds); });

  it('旧版本的写法照常能用，新列是空', async () => {
    await ds!.query(
      `INSERT INTO plugin_connections (user_id, plugin_id, status, access_token_enc, consented_at)
       VALUES (1, 'feishu-notes', 'connected', 'x', now())`,
    );
    const [row] = await ds!.query('SELECT app_id, app_secret_enc FROM plugin_connections');
    expect(row).toEqual({ app_id: null, app_secret_enc: null });
  });

  it.each([['plugin_app_flows', PluginAppFlow], ['plugin_connections', PluginConnection]] as const)('%s 的列和实体一致', async (table, entity) => {
    const { getMetadataArgsStorage } = await import('typeorm');
    const declared = getMetadataArgsStorage().columns
      .filter((c) => c.target === entity)
      .map((c) => c.options.name ?? c.propertyName)
      .sort();
    const actual: { column_name: string }[] = await ds!.query(
      'SELECT column_name FROM information_schema.columns WHERE table_name = $1', [table],
    );
    expect(actual.map((c) => c.column_name).sort()).toEqual(declared);
  });
});
