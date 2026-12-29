import { describe, it, expect } from 'vitest';
import { PluginRegistry } from './plugin-registry';
import { PluginNotFoundError } from './plugin-errors';
import { FakePluginProvider } from './testing/fake-plugin';
import type { PluginAudience } from './plugin.types';
import type { TestAccountOwners } from '../test-account/test-account-owners';

const ownersOf = (...ids: string[]) => ({ all: () => ids, includes: (id: string) => ids.includes(id) }) as unknown as TestAccountOwners;
const listed = (...allowed: string[]) => (audience: PluginAudience) => allowed.includes(audience.userId);
const audience = (userId: string, language: 'zh' | 'en' = 'zh'): PluginAudience => ({ userId, language });
const idsFor = (registry: PluginRegistry, userId: string, isTest: boolean, language: 'zh' | 'en' = 'zh') =>
  registry.availableTo(audience(userId, language), isTest).map((p) => p.manifest.id);

describe('PluginRegistry：测试账户能看到主人名单里任一人能看到的插件', () => {
  it('主人在插件的名单里：测试账户能看到，名单外的普通用户看不到', () => {
    const feishu = new FakePluginProvider({ id: 'feishu-like', isAvailableToFn: listed('10') });
    const registry = new PluginRegistry([feishu], ownersOf('10', '11'));
    expect(idsFor(registry, '999', true)).toEqual(['feishu-like']);
    expect(idsFor(registry, '999', false)).toEqual([]);
    expect(idsFor(registry, '10', false)).toEqual(['feishu-like']);
  });

  it('插件对所有人关闭（名单为空）：测试账户也看不到', () => {
    const closed = new FakePluginProvider({ id: 'closed', isAvailableToFn: listed() });
    const registry = new PluginRegistry([closed], ownersOf('10'));
    expect(idsFor(registry, '999', true)).toEqual([]);
  });

  it('主人都不在插件的名单里：测试账户看不到', () => {
    const other = new FakePluginProvider({ id: 'other', isAvailableToFn: listed('99') });
    const registry = new PluginRegistry([other], ownersOf('10', '11'));
    expect(idsFor(registry, '999', true)).toEqual([]);
  });

  it('没有名单限制的插件：测试账户和普通账户看到的一样', () => {
    const open = Object.assign(new FakePluginProvider({ id: 'open' }), { isAvailableTo: undefined });
    const registry = new PluginRegistry([open], ownersOf('10'));
    expect(idsFor(registry, '999', true)).toEqual(['open']);
    expect(idsFor(registry, '999', false)).toEqual(['open']);
  });

  it('没有注入主人名单：测试账户看不到按名单放行的插件', () => {
    const feishu = new FakePluginProvider({ id: 'feishu-like', isAvailableToFn: listed('10') });
    expect(idsFor(new PluginRegistry([feishu]), '999', true)).toEqual([]);
  });

  it('按语言放行的插件（拆解方案）：测试账户按自己的语言判断，和主人的编号无关', () => {
    const englishOnly = new FakePluginProvider({ id: 'plan-en', isAvailableToFn: (a: PluginAudience) => a.language === 'en' });
    const registry = new PluginRegistry([englishOnly], ownersOf('10'));
    expect(idsFor(registry, '999', true, 'en')).toEqual(['plan-en']);
    expect(idsFor(registry, '999', true, 'zh')).toEqual([]);
  });

  it('测试账户按名单换成主人编号时，它自己"用过"的记录保留', () => {
    const used = new FakePluginProvider({ id: 'plan-zh', isAvailableToFn: (a: PluginAudience) => a.usedPluginIds?.has('plan-zh') === true });
    const registry = new PluginRegistry([used], ownersOf('10'));
    const mine = { ...audience('999', 'en'), usedPluginIds: new Set(['plan-zh']) };
    expect(registry.availableTo(mine, true).map((p) => p.manifest.id)).toEqual(['plan-zh']);
  });

  it('getAvailable：对测试账户可见时返回，不可见时抛 PluginNotFoundError', () => {
    const feishu = new FakePluginProvider({ id: 'feishu-like', isAvailableToFn: listed('10') });
    const registry = new PluginRegistry([feishu], ownersOf('10'));
    expect(registry.getAvailable('feishu-like', audience('999'), true).manifest.id).toBe('feishu-like');
    expect(() => registry.getAvailable('feishu-like', audience('999'), false)).toThrow(PluginNotFoundError);
  });
});
