// backend/src/plugins/recipes/user-plugins.service.spec.ts
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../../testing/test-db';
import { User } from '../../users/entities/user.entity';
import { UserPlugin } from './entities/user-plugin.entity';
import { PluginRecord } from './entities/plugin-record.entity';
import { PluginDailyContent } from './entities/plugin-daily-content.entity';
import { UserPluginsService } from './user-plugins.service';
import { RecipeRecordsService } from './recipe-records.service';
import type { RecipePackage } from './recipe-package';
import { testAnalytics } from '../../analytics/testing/analytics-stub';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([
  User, UserPlugin, PluginRecord, PluginDailyContent,
]);

// 最小合法插件包
const validPkg: RecipePackage = {
  version: 1,
  language: 'zh',
  name: '合法插件',
  icon: { glyph: '合', color: '#2563EB' },
  intro: '测试用合法插件',
  abilities: [{ action: 'add_record', when: '测试时' }],
  record: { fields: [{ key: 'f1', label: '值', type: 'text' }] },
};

function makeService(ds: DataSource): UserPluginsService {
  const repo = ds.getRepository(UserPlugin);
  const records = new RecipeRecordsService(ds);
  const credits = { hasBalance: vi.fn().mockResolvedValue(true), consume: vi.fn() } as any;
  const model = { invoke: vi.fn() } as any;
  const installations = { isInstalled: vi.fn().mockResolvedValue(true), install: vi.fn(), uninstall: vi.fn() } as any;
  const config = { get: vi.fn() } as any;
  return new UserPluginsService(repo, records, credits, model, installations, config, ds, testAnalytics());
}

describe.skipIf(!ds)('UserPluginsService 读取', () => {
  let userId: string;
  let otherUserId: string;
  let service: UserPluginsService;

  beforeEach(async () => {
    await ds!.query('TRUNCATE user_plugins, users RESTART IDENTITY CASCADE');
    const rows = await ds!.query(
      `INSERT INTO users (nickname) VALUES (NULL), (NULL) RETURNING id`,
    );
    userId = String(rows[0].id);
    otherUserId = String(rows[1].id);
    service = makeService(ds!);
  });

  afterAll(() => destroyTestDataSource(ds));

  // ─── Scenario: 一个坏了不影响别的 ─────────────────────────────────────────────

  it('Scenario 一个坏了不影响别的：providersFor 只返回合法插件', async () => {
    // 写入合法行
    await ds!.query(
      `INSERT INTO user_plugins (id, user_id, package) VALUES ('u-valid001', $1, $2)`,
      [userId, JSON.stringify(validPkg)],
    );
    // 写入不合法行（package 格式完全错误）
    await ds!.query(
      `INSERT INTO user_plugins (id, user_id, package) VALUES ('u-broken01', $1, $2)`,
      [userId, JSON.stringify({ foo: 'bar' })],
    );

    const providers = await service.providersFor(userId);
    expect(providers).toHaveLength(1);
    expect(providers[0].id).toBe('u-valid001');
  });

  it('Scenario 一个坏了不影响别的：listMine 返回两行，坏的 provider 为 null', async () => {
    await ds!.query(
      `INSERT INTO user_plugins (id, user_id, package) VALUES ('u-valid001', $1, $2)`,
      [userId, JSON.stringify(validPkg)],
    );
    await ds!.query(
      `INSERT INTO user_plugins (id, user_id, package) VALUES ('u-broken01', $1, $2)`,
      [userId, JSON.stringify({ foo: 'bar' })],
    );

    const rows = await service.listMine(userId);
    expect(rows).toHaveLength(2);

    const valid = rows.find(r => r.id === 'u-valid001')!;
    const broken = rows.find(r => r.id === 'u-broken01')!;

    expect(valid.provider).not.toBeNull();
    expect(broken.provider).toBeNull();
  });

  it('坏的插件包触发 logger.error（含插件编号）', async () => {
    await ds!.query(
      `INSERT INTO user_plugins (id, user_id, package) VALUES ('u-broken01', $1, $2)`,
      [userId, JSON.stringify({ foo: 'bar' })],
    );

    // Nest 的 Logger 直接写 stdout/stderr，不经过 console.error，所以盯 Logger.prototype.error
    const errorSpy = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    await service.listMine(userId);
    expect(errorSpy.mock.calls.some(args => String(args[0]).includes('u-broken01'))).toBe(true);
    errorSpy.mockRestore();
  });

  it('另一个用户的插件不出现在 providersFor 结果里', async () => {
    // otherUserId 有一个合法插件
    await ds!.query(
      `INSERT INTO user_plugins (id, user_id, package) VALUES ('u-other001', $1, $2)`,
      [otherUserId, JSON.stringify(validPkg)],
    );
    // userId 没有插件
    const providers = await service.providersFor(userId);
    expect(providers).toHaveLength(0);
  });

  it('listMine 按建的先后排', async () => {
    await ds!.query(
      `INSERT INTO user_plugins (id, user_id, package, created_at) VALUES ('u-second01', $1, $2, now()), ('u-first001', $1, $2, now() - interval '1 day')`,
      [userId, JSON.stringify(validPkg)],
    );
    expect((await service.listMine(userId)).map(r => r.id)).toEqual(['u-first001', 'u-second01']);
  });

  it('providerFor 只找到属于自己的插件', async () => {
    await ds!.query(
      `INSERT INTO user_plugins (id, user_id, package) VALUES ('u-valid001', $1, $2)`,
      [userId, JSON.stringify(validPkg)],
    );
    await ds!.query(
      `INSERT INTO user_plugins (id, user_id, package) VALUES ('u-other001', $1, $2)`,
      [otherUserId, JSON.stringify(validPkg)],
    );

    const mine = await service.providerFor('u-valid001', userId);
    expect(mine).not.toBeNull();
    expect(mine!.id).toBe('u-valid001');

    const notMine = await service.providerFor('u-other001', userId);
    expect(notMine).toBeNull();

    const notExist = await service.providerFor('u-notexist', userId);
    expect(notExist).toBeNull();
  });
});
