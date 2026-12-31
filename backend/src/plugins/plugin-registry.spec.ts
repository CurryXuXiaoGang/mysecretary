import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { PluginRegistry, validateProviders } from './plugin-registry';
import { FakePluginProvider, makeFakeCapability } from './testing/fake-plugin';
import type { PluginCapability } from './plugin.types';
import { AiNewsProvider } from './ai-news/ai-news.provider';
import { PluginNotFoundError } from './plugin-errors';

function makeCapability(name: string, description: string): PluginCapability {
  return {
    name,
    description: { zh: description, en: description },
    changesData: false,
    schema: z.object({}),
    invoke: async () => ({ result: {} }),
  };
}

describe('PluginRegistry 构造时校验登记表', () => {
  it('合法的登记表：能正常构造', () => {
    const a = new FakePluginProvider({ id: 'plugin-a', capabilities: [makeFakeCapability('do_thing', { result: {} })] });
    const b = new FakePluginProvider({ id: 'plugin-b' });
    expect(() => new PluginRegistry([a, b])).not.toThrow();
  });

  it('空登记表：能正常构造', () => {
    expect(() => new PluginRegistry([])).not.toThrow();
  });

  // ── 编号格式 ────────────────────────────────────────────────────────────

  it('插件编号含大写字母：抛 Error，消息含编号', () => {
    const p = new FakePluginProvider({ id: 'BadPlugin' });
    expect(() => new PluginRegistry([p])).toThrow(/BadPlugin/);
  });

  it('插件编号含下划线：抛 Error，消息含编号', () => {
    const p = new FakePluginProvider({ id: 'bad_plugin' });
    expect(() => new PluginRegistry([p])).toThrow(/bad_plugin/);
  });

  it('插件编号超过 40 字符：抛 Error', () => {
    const longId = 'a'.repeat(41);
    const p = new FakePluginProvider({ id: longId });
    expect(() => new PluginRegistry([p])).toThrow(new RegExp(longId));
  });

  it('插件编号为空字符串：抛 Error', () => {
    const p = new FakePluginProvider({ id: '' });
    expect(() => new PluginRegistry([p])).toThrow();
  });

  // ── 编号不重复 ───────────────────────────────────────────────────────────

  it('两个插件共享相同编号：抛 Error，消息含编号', () => {
    const a = new FakePluginProvider({ id: 'dup-id' });
    const b = new FakePluginProvider({ id: 'dup-id' });
    expect(() => new PluginRegistry([a, b])).toThrow(/dup-id/);
  });

  // ── 能力数量 ─────────────────────────────────────────────────────────────

  it('插件有 6 项能力：合法，不抛', () => {
    const caps = Array.from({ length: 6 }, (_, i) => makeCapability(`cap_${i}`, '说明'));
    const p = new FakePluginProvider({ id: 'six-caps', capabilities: caps });
    expect(() => new PluginRegistry([p])).not.toThrow();
  });

  it('插件有 7 项能力：抛 Error，消息含编号和上限', () => {
    const caps = Array.from({ length: 7 }, (_, i) => makeCapability(`cap_${i}`, '说明'));
    const p = new FakePluginProvider({ id: 'too-many', capabilities: caps });
    expect(() => new PluginRegistry([p])).toThrow(/too-many.*超过 6 项（当前 7 项）/);
  });

  // ── 能力名格式 ──────────────────────────────────────────────────────────

  it('能力名以数字开头：抛 Error，消息含插件编号', () => {
    const p = new FakePluginProvider({ id: 'my-plugin', capabilities: [makeCapability('1bad', '说明')] });
    expect(() => new PluginRegistry([p])).toThrow(/my-plugin/);
  });

  it('能力名含大写字母：抛 Error，消息含插件编号', () => {
    const p = new FakePluginProvider({ id: 'my-plugin2', capabilities: [makeCapability('Bad', '说明')] });
    expect(() => new PluginRegistry([p])).toThrow(/my-plugin2/);
  });

  it('能力名含连字符：抛 Error，消息含插件编号', () => {
    const p = new FakePluginProvider({ id: 'my-plugin3', capabilities: [makeCapability('bad-name', '说明')] });
    expect(() => new PluginRegistry([p])).toThrow(/my-plugin3/);
  });

  it('能力名超过 31 字符（含首字母）：抛 Error', () => {
    const longName = 'a' + 'b'.repeat(31); // 32 chars total
    const p = new FakePluginProvider({ id: 'my-plugin4', capabilities: [makeCapability(longName, '说明')] });
    expect(() => new PluginRegistry([p])).toThrow(/my-plugin4/);
  });

  it('能力名恰好 31 字符：合法，不抛', () => {
    const name = 'a' + 'b'.repeat(30); // 31 chars — a + 30 more
    const p = new FakePluginProvider({ id: 'my-plugin5', capabilities: [makeCapability(name, '说明')] });
    expect(() => new PluginRegistry([p])).not.toThrow();
  });

  // ── 能力说明长度 ─────────────────────────────────────────────────────────

  it('能力说明恰好 200 字：合法，不抛', () => {
    const desc = '字'.repeat(200);
    const p = new FakePluginProvider({ id: 'ok-desc', capabilities: [makeCapability('my_cap', desc)] });
    expect(() => new PluginRegistry([p])).not.toThrow();
  });

  it('能力说明 201 字：抛 Error，消息含插件编号', () => {
    const desc = '字'.repeat(201);
    const p = new FakePluginProvider({ id: 'long-desc', capabilities: [makeCapability('my_cap', desc)] });
    expect(() => new PluginRegistry([p])).toThrow(/long-desc/);
  });
});

describe('PluginRegistry 校验中英文两份登记表文字', () => {
  it('每日AI新闻的登记表能通过校验', () => {
    expect(() => new PluginRegistry([new AiNewsProvider({} as never, {} as never)])).not.toThrow();
  });

  it('缺英文简介：抛错，消息里写明缺少英文简介', () => {
    const p = new FakePluginProvider({ id: 'no-en', manifest: { intro: { zh: '简介', en: '' } } });
    expect(() => new PluginRegistry([p])).toThrow(/no-en.*缺少英文简介/);
  });

  it('缺中文名字：抛错，消息里写明缺少中文名字', () => {
    const p = new FakePluginProvider({ id: 'no-zh', manifest: { name: { zh: ' ', en: 'Name' } } });
    expect(() => new PluginRegistry([p])).toThrow(/缺少中文名字/);
  });

  it('"它会"的某一条缺英文：抛错，消息里写明是"它会"', () => {
    const p = new FakePluginProvider({ id: 'will-do', manifest: { willDo: [{ zh: '做事', en: '' }] } });
    expect(() => new PluginRegistry([p])).toThrow(/缺少英文"它会"第 1 条/);
  });

  it('中文简介 31 字：抛错', () => {
    const p = new FakePluginProvider({ id: 'long-zh', manifest: { intro: { zh: '字'.repeat(31), en: 'ok' } } });
    expect(() => new PluginRegistry([p])).toThrow(/中文简介超过 30 字/);
  });

  it('英文简介 81 个字符：抛错；80 个字符：通过', () => {
    const bad = new FakePluginProvider({ id: 'long-en', manifest: { intro: { zh: '简介', en: 'a'.repeat(81) } } });
    const ok = new FakePluginProvider({ id: 'ok-en', manifest: { intro: { zh: '简介', en: 'a'.repeat(80) } } });
    expect(() => new PluginRegistry([bad])).toThrow(/英文简介超过 80 个字符/);
    expect(() => new PluginRegistry([ok])).not.toThrow();
  });

  it('图标上的字：中文不是一个汉字时抛错', () => {
    const p = new FakePluginProvider({ id: 'glyph-zh', manifest: { icon: { glyph: { zh: 'AB', en: 'AB' }, color: '#000000' } } });
    expect(() => new PluginRegistry([p])).toThrow(/中文图标上的字必须是一个汉字/);
  });

  it('图标上的字：英文不是一到两个大写字母时抛错', () => {
    const p = new FakePluginProvider({ id: 'glyph-en', manifest: { icon: { glyph: { zh: '智', en: 'abc' }, color: '#000000' } } });
    expect(() => new PluginRegistry([p])).toThrow(/英文图标上的字必须是一到两个大写字母/);
  });

  it('能力说明的英文超过 200 字：抛错', () => {
    const cap = { ...makeFakeCapability('do_thing', { result: {} }), description: { zh: '说明', en: 'a'.repeat(201) } };
    const p = new FakePluginProvider({ id: 'cap-en', capabilities: [cap] });
    expect(() => new PluginRegistry([p])).toThrow(/英文说明超过 200 字/);
  });
});

describe('PluginRegistry 要求每项能力声明会不会改动数据', () => {
  it('没有声明 changesData：抛错，消息里写明插件、能力和字段', () => {
    const cap = { ...makeFakeCapability('do_thing', { result: {} }) } as Record<string, unknown>;
    delete cap.changesData;
    const p = new FakePluginProvider({ id: 'no-flag', capabilities: [cap as never] });
    expect(() => new PluginRegistry([p])).toThrow(/no-flag.*do_thing.*changesData/);
  });

  it('声明为 true 或 false 都通过', () => {
    const a = new FakePluginProvider({ id: 'writes', capabilities: [makeFakeCapability('add_note', { result: {} }, true)] });
    const b = new FakePluginProvider({ id: 'reads', capabilities: [makeFakeCapability('search', { result: {} }, false)] });
    expect(() => new PluginRegistry([a, b])).not.toThrow();
  });
});

describe('PluginRegistry kind 和 singleLanguage', () => {
  it('kind=plan、singleLanguage=zh、只有中文字段：能注册', () => {
    const p = new FakePluginProvider({
      id: 'plan-zh',
      manifest: { kind: 'plan', singleLanguage: 'zh' },
    });
    expect(() => new PluginRegistry([p])).not.toThrow();
  });

  it('singleLanguage=zh、中文简介为空：抛错，消息写明缺少中文简介', () => {
    const p = new FakePluginProvider({
      id: 'plan-no-zh',
      manifest: { kind: 'plan', singleLanguage: 'zh', intro: { zh: '', en: '练好表达' } },
    });
    expect(() => new PluginRegistry([p])).toThrow(/plan-no-zh.*缺少中文简介/);
  });

  it('普通插件缺英文简介：仍然抛错', () => {
    const p = new FakePluginProvider({
      id: 'no-en-intro',
      manifest: { intro: { zh: '简介', en: '' } },
    });
    expect(() => new PluginRegistry([p])).toThrow(/缺少英文简介/);
  });

  // ── 区分性测试：以下用例在 singleLanguage bypass 被去掉时必然失败 ──────────

  it('singleLanguage=zh、英文图标字不合法（fake_glyph）：不抛错', () => {
    // 如果去掉 `if (!sl || sl === 'en')` 守卫，EN_GLYPH_RE 仍会检查 en glyph → 应该抛错
    const p = new FakePluginProvider({
      id: 'sl-zh-bad-en-glyph',
      manifest: {
        singleLanguage: 'zh',
        icon: { glyph: { zh: '练', en: 'fake_glyph' }, color: '#000000' },
      },
    });
    expect(() => new PluginRegistry([p])).not.toThrow();
  });

  it('singleLanguage=zh、英文简介超过 80 字符：不抛错', () => {
    // 如果去掉 `if (!sl || sl === 'en')` 守卫，en intro 长度仍会被检查 → 应该抛错
    const p = new FakePluginProvider({
      id: 'sl-zh-long-en-intro',
      manifest: {
        singleLanguage: 'zh',
        intro: { zh: '用于测试', en: 'a'.repeat(81) },
      },
    });
    expect(() => new PluginRegistry([p])).not.toThrow();
  });

  it('singleLanguage=zh、能力说明英文超过 200 字：不抛错', () => {
    // 如果 langs 不按 singleLanguage 过滤，en cap desc 仍会超限 → 应该抛错
    const cap = { ...makeFakeCapability('view_plan', { result: {} }), description: { zh: '说明', en: 'a'.repeat(201) } };
    const p = new FakePluginProvider({
      id: 'sl-zh-long-en-cap',
      manifest: { singleLanguage: 'zh' },
      capabilities: [cap],
    });
    expect(() => new PluginRegistry([p])).not.toThrow();
  });

  it('singleLanguage=en、中文图标字不合法（多字符 AB）：不抛错', () => {
    // 如果去掉 `if (!sl || sl === 'zh')` 守卫，HAN_CHAR_RE 仍会检查 zh glyph → 应该抛错
    const p = new FakePluginProvider({
      id: 'sl-en-bad-zh-glyph',
      manifest: {
        singleLanguage: 'en',
        icon: { glyph: { zh: 'AB', en: 'P' }, color: '#000000' },
      },
    });
    expect(() => new PluginRegistry([p])).not.toThrow();
  });

  it('singleLanguage=en、中文简介为空：不抛错', () => {
    // 如果 checkLocalized 不按 langs 过滤，zh='' 仍会被检查 → 应该抛错
    const p = new FakePluginProvider({
      id: 'sl-en-no-zh-intro',
      manifest: {
        singleLanguage: 'en',
        intro: { zh: '', en: 'Practice speaking every day' },
      },
    });
    expect(() => new PluginRegistry([p])).not.toThrow();
  });
});

describe('PluginRegistry 校验 needsAccount ⇔ account 一致性', () => {
  it('needsAccount: true 但 provider 没有 account 字段：抛错，消息含插件编号', () => {
    // FakePluginProvider 默认 needsAccount: false，需要覆盖 manifest
    const p = new FakePluginProvider({ id: 'needs-acct', manifest: { needsAccount: true } });
    // 此时 p.account 为 undefined，应该报错
    expect(() => new PluginRegistry([p])).toThrow(/needs-acct/);
  });

  it('needsAccount: false 但 provider 有 account 字段：抛错，消息含插件编号', () => {
    // 用 connector 选项（步骤 7 才会加到 FakePluginProvider）——这里先用手工对象测试注册器本身
    const fakeConnector = {
      authorizeUrl: () => 'https://example.com',
      exchangeCode: async () => ({ accessToken: 'a', refreshToken: 'r', accessExpiresAt: new Date(), refreshExpiresAt: null, scopes: null }),
      refresh: async () => ({ accessToken: 'a', refreshToken: 'r', accessExpiresAt: new Date(), refreshExpiresAt: null, scopes: null }),
      onConnected: async () => {},
    };
    const p = new FakePluginProvider({ id: 'has-acct' });
    // 手工把 account 注入到 provider 实例（manifest.needsAccount 仍为 false）
    (p as unknown as Record<string, unknown>).account = {
      serviceName: { zh: '测试', en: 'Test' },
      connector: fakeConnector,
    };
    expect(() => new PluginRegistry([p])).toThrow(/has-acct/);
  });

  it('needsAccount: true，account 合法（serviceName 中英文都有）：不抛', () => {
    const fakeConnector = {
      authorizeUrl: () => 'https://example.com',
      exchangeCode: async () => ({ accessToken: 'a', refreshToken: 'r', accessExpiresAt: new Date(), refreshExpiresAt: null, scopes: null }),
      refresh: async () => ({ accessToken: 'a', refreshToken: 'r', accessExpiresAt: new Date(), refreshExpiresAt: null, scopes: null }),
      onConnected: async () => {},
    };
    const p = new FakePluginProvider({ id: 'ok-acct', manifest: { needsAccount: true } });
    (p as unknown as Record<string, unknown>).account = {
      serviceName: { zh: '飞书', en: 'Feishu' },
      connector: fakeConnector,
    };
    expect(() => new PluginRegistry([p])).not.toThrow();
  });

  it('needsAccount: true，account.serviceName 缺英文：抛错，消息含插件编号', () => {
    const fakeConnector = {
      authorizeUrl: () => 'https://example.com',
      exchangeCode: async () => ({ accessToken: 'a', refreshToken: 'r', accessExpiresAt: new Date(), refreshExpiresAt: null, scopes: null }),
      refresh: async () => ({ accessToken: 'a', refreshToken: 'r', accessExpiresAt: new Date(), refreshExpiresAt: null, scopes: null }),
      onConnected: async () => {},
    };
    const p = new FakePluginProvider({ id: 'bad-svcname', manifest: { needsAccount: true } });
    (p as unknown as Record<string, unknown>).account = {
      serviceName: { zh: '飞书', en: '' },
      connector: fakeConnector,
    };
    expect(() => new PluginRegistry([p])).toThrow(/bad-svcname/);
  });
});

// 此 describe 依赖 Task 2.2 的签名变更；测试前 availableTo 仍接收 string，这里传 object 会 TS 报错
describe('PluginRegistry availableTo 和 getAvailable 按 audience 过滤', () => {
  const makeZhPlan = (id: string) =>
    new FakePluginProvider({
      id,
      manifest: { kind: 'plan' as const, singleLanguage: 'zh' as const },
      isAvailableToFn: (audience) => audience.language === 'zh',
    });

  it('zh 用户能看到 singleLanguage=zh 的方案插件', () => {
    const registry = new PluginRegistry([makeZhPlan('plan-a')]);
    const result = registry.availableTo({ userId: 'u1', language: 'zh' });
    expect(result.map(p => p.manifest.id)).toContain('plan-a');
  });

  it('en 用户看不到 singleLanguage=zh 的方案插件', () => {
    const registry = new PluginRegistry([makeZhPlan('plan-b')]);
    const result = registry.availableTo({ userId: 'u1', language: 'en' });
    expect(result.map(p => p.manifest.id)).not.toContain('plan-b');
  });

  it('en 用户调 getAvailable 拿 zh 方案：抛 PluginNotFoundError', () => {
    const registry = new PluginRegistry([makeZhPlan('plan-c')]);
    expect(() => registry.getAvailable('plan-c', { userId: 'u1', language: 'en' }))
      .toThrow(PluginNotFoundError);
  });
});

// ── Task 2.2 新增：u- 开头留给自建插件 ─────────────────────────────────────────
describe('PluginRegistry 拒绝 u- 开头的官方插件编号', () => {
  it('编号以 u- 开头：PluginRegistry 构造抛 Error，消息含编号和"留给用户自建"', () => {
    const p = new FakePluginProvider({ id: 'u-abcdefgh' });
    expect(() => new PluginRegistry([p])).toThrow(/u-abcdefgh/);
    expect(() => new PluginRegistry([p])).toThrow(/u- 开头留给用户自建插件/);
  });

  it('validateProviders 单独调用时不拦 u- 开头（自建插件新建时要用它）', () => {
    const p = new FakePluginProvider({ id: 'u-abcdefgh' });
    expect(() => validateProviders([p])).not.toThrow();
  });

  it('其他编号照旧：validateProviders 仍拒绝不合格的编号', () => {
    const p = new FakePluginProvider({ id: 'Bad_ID' });
    expect(() => validateProviders([p])).toThrow(/编号不合格/);
  });
});
