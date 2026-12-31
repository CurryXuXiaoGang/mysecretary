import { describe, it, expect, afterAll, vi } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../../testing/test-db';
import { MarketPlugin } from './entities/market-plugin.entity';
import { MarketReport } from './entities/market-report.entity';

vi.setConfig({ testTimeout: 30_000 });

const SQL = readFileSync(join(__dirname, '../../../migrations/2027-01-03-plugin-market.sql'), 'utf8');
const ds: DataSource | null = await createTestDataSource([]);
const fromEntities: DataSource | null = await createTestDataSource([MarketPlugin, MarketReport]);
afterAll(async () => { await destroyTestDataSource(ds); await destroyTestDataSource(fromEntities); });

const columns = async (source: DataSource) => (await source.query(
  `SELECT table_name, column_name, data_type, character_maximum_length, is_nullable
     FROM information_schema.columns WHERE table_name LIKE 'market_%' ORDER BY 1, 2`,
));

describe.skipIf(!ds || !fromEntities)('2027-01-03-plugin-market.sql', () => {
  it('可以重复执行，建出的列和实体一致', async () => {
    await ds!.query(SQL);
    await ds!.query(SQL);
    expect(await columns(ds!)).toEqual(await columns(fromEntities!));
  });

  it('同一作者同一份原件只能有一行', async () => {
    await ds!.query(SQL);
    const insert = (id: string) => ds!.query(
      `INSERT INTO market_plugins (id, author_id, source_id, kind, name, icon) VALUES ($1, 1, 'u-aaaa', 'recipe', 'x', '{}')`, [id]);
    await insert('m-00000001');
    await expect(insert('m-00000002')).rejects.toThrow();
  });
});
