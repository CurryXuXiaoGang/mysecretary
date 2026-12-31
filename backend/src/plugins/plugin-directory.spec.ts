import { describe, it, expect, vi } from 'vitest';
import { PluginDirectory } from './plugin-directory';
import { PluginRegistry } from './plugin-registry';
import { PluginNotFoundError } from './plugin-errors';
import { FakePluginProvider } from './testing/fake-plugin';
import { RecipeProvider, type RecipeDeps } from './recipes/recipe.provider';
import type { MinePluginRow, UserPluginsService } from './recipes/user-plugins.service';
import type { RecipePackage } from './recipes/recipe-package';
import type { TestAccountOwners } from '../test-account/test-account-owners';
import type { PluginInstallationsService } from './plugin-installations.service';
import type { PluginAudience } from './plugin.types';

const WATER: RecipePackage = {
  version: 1, language: 'zh', name: '喝水记录', icon: { glyph: '水', color: '#2563EB' }, intro: '每天记一记喝了几杯水',
  record: { fields: [{ key: 'f1', label: '杯数', type: 'number', unit: '杯' }] },
  abilities: [{ action: 'add_record', when: '用户说喝了水时' }],
};
// 这里只查找插件、不调用能力，依赖给替身即可
const DEPS = {
  records: {},
  credits: { hasBalance: async () => true, consume: async () => {} },
  model: { invoke: async () => { throw new Error('不该调用模型'); } },
} as unknown as RecipeDeps;

const OWNER = '1';
const OTHER = '2';
const official = new FakePluginProvider({ id: 'test-plugin' });
const mine = new RecipeProvider('u-abc12345', OWNER, WATER, DEPS);
const ROWS: MinePluginRow[] = [
  { id: 'u-abc12345', provider: mine, raw: WATER },
  { id: 'u-broken01', provider: null, raw: { name: '坏的' } },
];

// 谁都没用过任何官方插件
const NOTHING_USED = { usedIds: async () => new Set<string>(), storedIds: async () => new Set<string>() } as unknown as PluginInstallationsService;

// 按真服务的语义做的替身：只有主人能读到这几行；providerFor 按编号和主人查，读不出来的返回 null
function makeDirectory() {
  const stub = {
    listMine: vi.fn(async (userId: string) => (userId === OWNER ? ROWS : [])),
    providersFor: vi.fn(async (userId: string) =>
      userId === OWNER ? ROWS.flatMap(r => (r.provider ? [r.provider] : [])) : []),
    providerFor: vi.fn(async (id: string, userId: string) =>
      userId === OWNER ? ROWS.find(r => r.id === id)?.provider ?? null : null),
  };
  const directory = new PluginDirectory(new PluginRegistry([official]), stub as unknown as UserPluginsService, NOTHING_USED);
  return { directory, stub };
}

describe('PluginDirectory', () => {
  it('available：官方可用的加上自己的自建插件，读不出来的跳过；一次只读一次库', async () => {
    const { directory, stub } = makeDirectory();
    const ids = (await directory.available({ userId: OWNER, language: 'zh' })).map(p => p.manifest.id);
    expect(ids).toEqual(['test-plugin', 'u-abc12345']);
    expect(stub.providersFor).toHaveBeenCalledTimes(1);
  });

  it('getAvailable：官方编号交给登记处，自己的 u- 编号返回自建插件', async () => {
    const { directory } = makeDirectory();
    await expect(directory.getAvailable('test-plugin', { userId: OWNER, language: 'zh' })).resolves.toBe(official);
    await expect(directory.getAvailable('u-abc12345', { userId: OWNER, language: 'zh' })).resolves.toBe(mine);
  });

  it('Scenario 别人看不到：别人的、不存在的、读不出来的编号都抛 PluginNotFoundError，目录里也没有', async () => {
    const { directory } = makeDirectory();
    await expect(directory.getAvailable('u-abc12345', { userId: OTHER, language: 'zh' })).rejects.toBeInstanceOf(PluginNotFoundError);
    await expect(directory.getAvailable('u-nothere0', { userId: OWNER, language: 'zh' })).rejects.toBeInstanceOf(PluginNotFoundError);
    await expect(directory.getAvailable('u-broken01', { userId: OWNER, language: 'zh' })).rejects.toBeInstanceOf(PluginNotFoundError);
    const otherIds = (await directory.available({ userId: OTHER, language: 'zh' })).map(p => p.manifest.id);
    expect(otherIds).toEqual(['test-plugin']);
  });

  it('改了界面语言仍可用：中文插件包对英文界面的主人照样可用', async () => {
    const { directory } = makeDirectory();
    const en = { userId: OWNER, language: 'en' as const };
    expect((await directory.available(en)).map(p => p.manifest.id)).toContain('u-abc12345');
    await expect(directory.getAvailable('u-abc12345', en)).resolves.toBe(mine);
  });

  it('catalog：官方的 mine 为假；自建的 mine 为真，读不出来的也在（provider 为 null）；一次只读一次库', async () => {
    const { directory, stub } = makeDirectory();
    expect(await directory.catalog({ userId: OWNER, language: 'zh' })).toEqual([
      { id: 'test-plugin', provider: official, mine: false },
      { id: 'u-abc12345', provider: mine, mine: true, raw: WATER },
      { id: 'u-broken01', provider: null, mine: true, raw: { name: '坏的' } },
    ]);
    expect(stub.listMine).toHaveBeenCalledTimes(1);
  });

  it('用过的官方插件：三条路都把当前账户用过的编号交给插件判断；查自建插件不需要它', async () => {
    const usedOnly = new FakePluginProvider({ id: 'used-only', isAvailableToFn: (a: PluginAudience) => a.usedPluginIds?.has('used-only') === true });
    const installations = {
      usedIds: vi.fn(async (userId: string) => new Set(userId === OWNER ? ['used-only'] : [])),
      storedIds: async () => new Set<string>(),
    };
    const stub = {
      listMine: vi.fn(async () => []),
      providersFor: vi.fn(async () => []),
      providerFor: vi.fn(async () => mine),
    };
    const directory = new PluginDirectory(
      new PluginRegistry([usedOnly]),
      stub as unknown as UserPluginsService,
      installations as unknown as PluginInstallationsService,
    );
    const owner = { userId: OWNER, language: 'en' as const };
    expect((await directory.available(owner)).map(p => p.manifest.id)).toEqual(['used-only']);
    expect((await directory.catalog(owner)).map(i => i.id)).toEqual(['used-only']);
    await expect(directory.getAvailable('used-only', owner)).resolves.toBe(usedOnly);
    await expect(directory.getAvailable('used-only', { userId: OTHER, language: 'en' })).rejects.toBeInstanceOf(PluginNotFoundError);
    installations.usedIds.mockClear();
    await directory.getAvailable('u-abc12345', owner);
    expect(installations.usedIds).not.toHaveBeenCalled();
  });

  it('测试账户：官方插件按登记处的测试账户规则放行，自建插件只看测试账户自己的', async () => {
    const TEST = '3';
    const ownerOnly = new FakePluginProvider({ id: 'owner-only', isAvailableToFn: a => a.userId === OWNER });
    const owners = { all: () => [OWNER], includes: (id: string) => id === OWNER } as unknown as TestAccountOwners;
    const stub = {
      listMine: vi.fn(async () => []),
      providersFor: vi.fn(async () => []),
      providerFor: vi.fn(async () => null),
    };
    const directory = new PluginDirectory(new PluginRegistry([ownerOnly], owners), stub as unknown as UserPluginsService, NOTHING_USED);
    expect((await directory.available({ userId: TEST, language: 'zh' }, true)).map(p => p.manifest.id)).toEqual(['owner-only']);
    expect((await directory.available({ userId: TEST, language: 'zh' })).map(p => p.manifest.id)).toEqual([]);
    await expect(directory.getAvailable('owner-only', { userId: TEST, language: 'zh' }, true)).resolves.toBe(ownerOnly);
    expect((await directory.catalog({ userId: TEST, language: 'zh' }, true)).map(i => i.id)).toEqual(['owner-only']);
    // 自建插件仍按测试账户自己的编号查
    expect(stub.providersFor).toHaveBeenCalledWith(TEST);
    expect(stub.listMine).toHaveBeenCalledWith(TEST);
  });
});
