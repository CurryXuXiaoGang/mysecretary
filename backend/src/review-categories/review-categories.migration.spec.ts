import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { ReviewLabelClaim } from './entities/review-label-claim.entity';
import { ReviewLabel } from './entities/review-label.entity';

vi.setConfig({ testTimeout: 30_000 });

const SQL = readFileSync(join(__dirname, '../../migrations/2027-01-03-review-categories.sql'), 'utf8');
const ds: DataSource | null = await createTestDataSource([ReviewLabel, ReviewLabelClaim]);

const columns = () =>
  ds!.query(
    `SELECT table_name, column_name, data_type, character_maximum_length, is_nullable, column_default IS NOT NULL AS has_default
     FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name IN ('review_labels', 'review_label_claims')
     ORDER BY table_name, column_name`,
  );
const primaryKeys = () =>
  ds!.query(
    `SELECT conrelid::regclass::text AS "table", pg_get_constraintdef(oid) AS def FROM pg_constraint
     WHERE conrelid IN ('review_labels'::regclass, 'review_label_claims'::regclass) AND contype = 'p' ORDER BY 1`,
  );
// 测试库是按实体建的表，趁用例还没改动它先记下来
const fromEntity = ds ? await columns() : [];
const keysFromEntity = ds ? await primaryKeys() : [];

describe.skipIf(!ds)('2027-01-03-review-categories.sql', () => {
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  beforeEach(async () => {
    await ds!.query('DROP TABLE IF EXISTS review_labels, review_label_claims');
  });

  it('建出两张表，和实体定义一致（线上靠迁移建表，开发和测试库靠实体）', async () => {
    const column = (table_name: string, column_name: string, data_type: string, length: number | null = null, nullable = false, hasDefault = false) =>
      ({ table_name, column_name, data_type, character_maximum_length: length, is_nullable: nullable ? 'YES' : 'NO', has_default: hasDefault });
    const expected = [
      column('review_label_claims', 'claimed_at', 'timestamp with time zone'),
      column('review_label_claims', 'user_id', 'bigint'),
      column('review_labels', 'asked_goal_ids', 'jsonb', null, false, true),
      column('review_labels', 'by_user', 'boolean', null, false, true),
      column('review_labels', 'goal_ids', 'jsonb', null, false, true),
      column('review_labels', 'grown', 'boolean', null, false, true),
      column('review_labels', 'major', 'character varying', 20),
      column('review_labels', 'rejected_goal_ids', 'jsonb', null, false, true),
      column('review_labels', 'sub', 'character varying', 20, true),
      column('review_labels', 'title_hash', 'character varying', 64),
      column('review_labels', 'updated_at', 'timestamp with time zone', null, false, true),
      column('review_labels', 'user_id', 'bigint'),
    ];
    const keys = [
      { table: 'review_label_claims', def: 'PRIMARY KEY (user_id)' },
      { table: 'review_labels', def: 'PRIMARY KEY (user_id, title_hash)' },
    ];

    await ds!.query(SQL);

    expect(await columns()).toEqual(expected);
    expect(fromEntity).toEqual(expected);
    expect(await primaryKeys()).toEqual(keys);
    expect(keysFromEntity).toEqual(keys);
  });

  it('重复执行不报错，已经存着的不变', async () => {
    await ds!.query(SQL);
    await ds!.query(`INSERT INTO review_labels (user_id, title_hash, major) VALUES (1, 'a', 'health')`);

    await ds!.query(SQL);

    expect(await ds!.query('SELECT major, by_user, grown, goal_ids, asked_goal_ids, rejected_goal_ids FROM review_labels')).toEqual([
      { major: 'health', by_user: false, grown: false, goal_ids: [], asked_goal_ids: [], rejected_goal_ids: [] },
    ]);
  });
});
