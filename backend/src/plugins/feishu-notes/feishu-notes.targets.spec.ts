import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../../auth/testing/test-db';
import { FeishuNotesTarget } from './entities/feishu-notes-target.entity';
import { FeishuNotesTargets } from './feishu-notes.targets';

vi.setConfig({ testTimeout: 30_000 });

// plugin_feishu_notes_targets has no FK to users; synchronize: true creates it from the entity.
const ds: DataSource | null = await createTestDataSource([FeishuNotesTarget]);

describe.skipIf(!ds)('FeishuNotesTargets（真实数据库）', () => {
  let targets: FeishuNotesTargets;

  beforeEach(async () => {
    await ds!.query('TRUNCATE plugin_feishu_notes_targets RESTART IDENTITY');
    targets = new FeishuNotesTargets(ds!);
  });

  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  it('get：表里没有记录时返回 null', async () => {
    const result = await targets.get('42');
    expect(result).toBeNull();
  });

  it('save + get：存入后能取回，字段名转为驼峰', async () => {
    await targets.save('1', {
      appToken: 'token-abc',
      tableId: 'tbl-123',
      tableUrl: 'https://example.com/table',
    });
    const result = await targets.get('1');
    expect(result).toEqual({
      appToken: 'token-abc',
      tableId: 'tbl-123',
      tableUrl: 'https://example.com/table',
    });
  });

  it('save：再次存同一 userId 是 upsert，更新字段，不报主键冲突', async () => {
    await targets.save('1', { appToken: 'old', tableId: 'tbl-old', tableUrl: 'https://old.example.com' });
    await targets.save('1', { appToken: 'new', tableId: 'tbl-new', tableUrl: 'https://new.example.com' });
    const result = await targets.get('1');
    expect(result).toEqual({
      appToken: 'new',
      tableId: 'tbl-new',
      tableUrl: 'https://new.example.com',
    });
  });

  it('save upsert 不影响其他用户的行', async () => {
    await targets.save('1', { appToken: 'a', tableId: 'ta', tableUrl: 'https://a.example.com' });
    await targets.save('2', { appToken: 'b', tableId: 'tb', tableUrl: 'https://b.example.com' });
    await targets.save('1', { appToken: 'a2', tableId: 'ta2', tableUrl: 'https://a2.example.com' });
    const r2 = await targets.get('2');
    expect(r2?.appToken).toBe('b');
  });

  it('deleteFor：在事务里删除指定用户的行，不影响其他用户', async () => {
    await targets.save('1', { appToken: 'a', tableId: 'ta', tableUrl: 'https://a.example.com' });
    await targets.save('2', { appToken: 'b', tableId: 'tb', tableUrl: 'https://b.example.com' });

    await ds!.transaction(async (manager) => {
      await targets.deleteFor('1', manager);
    });

    expect(await targets.get('1')).toBeNull();
    expect(await targets.get('2')).not.toBeNull();
  });

  it('deleteFor：用户不存在时幂等（不抛错）', async () => {
    await ds!.transaction(async (manager) => {
      await expect(targets.deleteFor('999', manager)).resolves.toBeUndefined();
    });
  });
});
