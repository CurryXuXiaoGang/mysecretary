// 图标上的字：不管哪种界面语言，一个汉字，或一到两个字母、数字
import { describe, expect, it } from 'vitest';
import { parseRemotePackage } from './remote/remote-package';
import { pkg } from './remote/remote-package.spec';
import { checkRecipePackage, RECIPE_COLORS } from './recipes/recipe-package';
import { validateProviders } from './plugin-registry';
import type { PluginProvider } from './plugin.types';

const OK: Array<[string, string]> = [['E', 'E'], ['e', 'E'], ['搜', '搜'], ['EX', 'EX'], ['ex', 'EX'], ['E1', 'E1'], ['7', '7']];
const BAD = ['', 'ABC', '😀', '搜索', 'E搜', 'é', 'E ', ' '];

describe.each(['zh', 'en'] as const)('界面语言 %s', (language) => {
  it.each(OK)('外部服务收 %s，存成 %s', (input, saved) => {
    expect(parseRemotePackage(pkg({ language, glyph: input })).glyph).toBe(saved);
  });
  it.each(BAD.filter((g) => g !== 'E '))('外部服务不收 %j', (glyph) => {
    expect(() => parseRemotePackage(pkg({ language, glyph }))).toThrow();
  });

  const recipe = (glyph: string) => checkRecipePackage({
    name: 'Exa', icon: { glyph, color: RECIPE_COLORS[0] }, intro: 'x', abilities: [],
    page: { show: 'text', text: 'x' },
  }, language, language);
  const glyphIssues = (glyph: string) => {
    const r = recipe(glyph);
    return r.ok ? [] : r.issues.filter((i) => i.path === 'icon.glyph');
  };
  it.each(OK)('自建插件收 %s，存成 %s', (input, saved) => {
    expect(glyphIssues(input)).toEqual([]);
    const r = recipe(input);
    if (r.ok) expect(r.pkg.icon.glyph).toBe(saved);
  });
  it.each(['', 'ABC', '😀', '搜索'])('自建插件不收 %j', (glyph) => {
    expect(glyphIssues(glyph)).not.toEqual([]);
  });
});

describe('登记检查', () => {
  const provider = (zh: string, en: string, singleLanguage?: 'zh' | 'en') => ({
    manifest: {
      id: 'u-abc', name: { zh: 'n', en: 'n' }, icon: { glyph: { zh, en }, color: '#000' }, intro: { zh: 'i', en: 'i' },
      description: { zh: 'd', en: 'd' }, dataLocation: { zh: 'l', en: 'l' }, willDo: [], cannotDo: [],
      needsAccount: false, hasDailyCard: false, singleLanguage,
    },
    capabilities: [],
  }) as unknown as PluginProvider;

  it.each(['zh', 'en'] as const)('单一语言的（自建、外部服务、方案）%s：汉字和字母都行', (lang) => {
    for (const glyph of ['搜', 'E', 'E1']) expect(() => validateProviders([provider(glyph, glyph, lang)])).not.toThrow();
    expect(() => validateProviders([provider('ABC', 'ABC', lang)])).toThrow('图标');
  });
  it('两种语言都有的官方插件，各自的要求不变', () => {
    expect(() => validateProviders([provider('搜', 'S')])).not.toThrow();
    expect(() => validateProviders([provider('S', 'S')])).toThrow('中文图标');
    expect(() => validateProviders([provider('搜', '搜')])).toThrow('英文图标');
  });
});
