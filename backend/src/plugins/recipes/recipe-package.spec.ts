import { describe, it, expect } from 'vitest';
import {
  checkRecipePackage, assignFieldKeys, newRecipeId, whenFromExample, withoutGeneratedWhen,
  RECIPE_COLORS, RECIPE_LIMITS,
} from './recipe-package';
import type { RecipePackage, RecipeFieldType } from './recipe-package';
import { MESSAGES } from '../../i18n/messages';

// ─── 合格样例（最小合法插件包）────────────────────────────────────────────────
const validZhPkg: RecipePackage = {
  version: 1,
  language: 'zh',
  name: '喝水打卡',
  icon: { glyph: '水', color: RECIPE_COLORS[0] },
  intro: '每天记录喝水次数',
  record: { fields: [{ key: 'f1', label: '杯数', type: 'number', unit: '杯' }] },
  abilities: [{ action: 'add_record', when: '用户说喝了水时' }],
  daily: undefined,
  page: { show: 'records' },
};

const validEnPkg: RecipePackage = {
  version: 1,
  language: 'en',
  name: 'Water log',
  icon: { glyph: 'W', color: RECIPE_COLORS[0] },
  intro: 'Track your daily water intake',
  record: { fields: [{ key: 'f1', label: 'Cups', type: 'number', unit: 'cups' }] },
  abilities: [{ action: 'add_record', when: 'When the user mentions drinking water' }],
  daily: undefined,
  page: { show: 'records' },
};

// ─── 合格样例通过 ─────────────────────────────────────────────────────────────

describe('checkRecipePackage: 合格样例', () => {
  it('zh 最小合法包通过检查', () => {
    const result = checkRecipePackage(validZhPkg, 'zh', 'zh');
    expect(result.ok).toBe(true);
  });

  it('en 最小合法包通过检查', () => {
    const result = checkRecipePackage(validEnPkg, 'en', 'en');
    expect(result.ok).toBe(true);
  });

  it('缺 version/language 时按参数补默认值后通过', () => {
    const raw = { ...validZhPkg };
    delete (raw as Record<string, unknown>).version;
    delete (raw as Record<string, unknown>).language;
    const result = checkRecipePackage(raw, 'zh', 'zh');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.pkg.version).toBe(1);
      expect(result.pkg.language).toBe('zh');
    }
  });

  it('通过时 record.fields 都带有 key', () => {
    const raw = {
      ...validZhPkg,
      record: { fields: [{ label: '杯数', type: 'number' as RecipeFieldType }] },
    };
    const result = checkRecipePackage(raw, 'zh', 'zh');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.pkg.record?.fields[0].key).toBe('f1');
    }
  });
});

// ─── 格式错误 ─────────────────────────────────────────────────────────────────

describe('checkRecipePackage: 格式错误', () => {
  it('传 null → recipe.invalid.format（zh）', () => {
    const result = checkRecipePackage(null, 'zh', 'zh');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues[0].reason).toContain('格式不对');
  });

  it('传 null → recipe.invalid.format（en）', () => {
    const result = checkRecipePackage(null, 'en', 'en');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues[0].reason).toContain('malformed');
  });

  it('缺必填字段 name → recipe.invalid.format', () => {
    const raw = { ...validZhPkg };
    delete (raw as Record<string, unknown>).name;
    const result = checkRecipePackage(raw, 'zh', 'zh');
    expect(result.ok).toBe(false);
  });
});

// ─── 名字规则 ─────────────────────────────────────────────────────────────────

describe('checkRecipePackage: 名字', () => {
  it('名字为空字符串 → 原因说还没写名字（zh）', () => {
    const result = checkRecipePackage({ ...validZhPkg, name: '' }, 'zh', 'zh');
    expect(result.issues).toEqual([{ path: 'name', reason: '还没写名字' }]);
  });

  it('名字为空字符串 → 原因说还没写名字（en）', () => {
    const result = checkRecipePackage({ ...validZhPkg, name: '' }, 'zh', 'en');
    expect(result.issues).toEqual([{ path: 'name', reason: 'Add a name' }]);
  });

  it('Scenario 名字只有空格：不合格，原因指出名字没有填', () => {
    const result = checkRecipePackage({ ...validZhPkg, name: '   ' }, 'zh', 'zh');
    expect(result.issues).toEqual([{ path: 'name', reason: '还没写名字' }]);
  });

  // ── Scenario: 名字太长 ────────────────────────────────────────────────────
  it('名字 13 个字符 → recipe.invalid.name，path=name（zh）', () => {
    const result = checkRecipePackage({ ...validZhPkg, name: 'a'.repeat(13) }, 'zh', 'zh');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const issue = result.issues.find(i => i.path === 'name');
      expect(issue).toBeDefined();
      expect(issue!.reason).toContain('12');
    }
  });

  it('名字 13 个字符 → recipe.invalid.name（en）', () => {
    const result = checkRecipePackage({ ...validZhPkg, name: 'a'.repeat(13) }, 'zh', 'en');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const issue = result.issues.find(i => i.path === 'name');
      expect(issue!.reason).toContain('12');
    }
  });

  it('名字恰好 12 个字符 → 通过', () => {
    const result = checkRecipePackage({ ...validZhPkg, name: 'a'.repeat(12) }, 'zh', 'zh');
    expect(result.ok).toBe(true);
  });
});

// ─── 图标规则 ─────────────────────────────────────────────────────────────────

describe('checkRecipePackage: 图标', () => {
  it('zh 包图标非汉字 → recipe.invalid.glyphZh（zh）', () => {
    const result = checkRecipePackage({ ...validZhPkg, icon: { glyph: 'AB', color: RECIPE_COLORS[0] } }, 'zh', 'zh');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const issue = result.issues.find(i => i.path === 'icon.glyph');
      expect(issue!.reason).toContain('汉字');
    }
  });

  it('zh 包图标非汉字 → recipe.invalid.glyphZh（en）', () => {
    const result = checkRecipePackage({ ...validZhPkg, icon: { glyph: 'AB', color: RECIPE_COLORS[0] } }, 'zh', 'en');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const issue = result.issues.find(i => i.path === 'icon.glyph');
      expect(issue!.reason).toContain('Chinese character');
    }
  });

  it('en 包图标非大写字母 → recipe.invalid.glyphEn（zh）', () => {
    const result = checkRecipePackage({ ...validEnPkg, icon: { glyph: 'abc', color: RECIPE_COLORS[0] } }, 'en', 'zh');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const issue = result.issues.find(i => i.path === 'icon.glyph');
      expect(issue!.reason).toContain('大写字母');
    }
  });

  it('颜色不在 RECIPE_COLORS → recipe.invalid.color（zh）', () => {
    const result = checkRecipePackage({ ...validZhPkg, icon: { glyph: '水', color: '#000000' } }, 'zh', 'zh');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const issue = result.issues.find(i => i.path === 'icon.color');
      expect(issue!.reason).toContain('8');
    }
  });

  it('颜色不在 RECIPE_COLORS → recipe.invalid.color（en）', () => {
    const result = checkRecipePackage({ ...validZhPkg, icon: { glyph: '水', color: '#000000' } }, 'zh', 'en');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const issue = result.issues.find(i => i.path === 'icon.color');
      expect(issue!.reason).toContain('8');
    }
  });
});

// ─── 简介规则 ─────────────────────────────────────────────────────────────────

describe('checkRecipePackage: 简介', () => {
  it('zh 简介 31 字 → recipe.invalid.intro（zh）', () => {
    const result = checkRecipePackage({ ...validZhPkg, intro: '字'.repeat(31) }, 'zh', 'zh');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const issue = result.issues.find(i => i.path === 'intro');
      expect(issue!.reason).toContain('30');
    }
  });

  it('en 简介 81 字符 → recipe.invalid.intro（en）', () => {
    const result = checkRecipePackage({ ...validEnPkg, intro: 'a'.repeat(81) }, 'en', 'en');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const issue = result.issues.find(i => i.path === 'intro');
      expect(issue!.reason).toContain('80');
    }
  });

  it('简介为空 → recipe.invalid.intro', () => {
    const result = checkRecipePackage({ ...validZhPkg, intro: '' }, 'zh', 'zh');
    expect(result.ok).toBe(false);
  });
});

// ─── 记录本规则 ───────────────────────────────────────────────────────────────

describe('checkRecipePackage: 记录本字段', () => {
  it('字段为空数组 → 原因说还没写每次记什么（zh）', () => {
    const result = checkRecipePackage({ ...validZhPkg, record: { fields: [] } }, 'zh', 'zh');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const issue = result.issues.find(i => i.path === 'record.fields');
      expect(issue!.reason).toBe('还没写每次记什么');
    }
  });

  it('字段超过 6 个 → recipe.invalid.fieldCount', () => {
    const fields = Array.from({ length: 7 }, (_, i) => ({ label: `字段${i}`, type: 'text' as RecipeFieldType }));
    const result = checkRecipePackage({ ...validZhPkg, record: { fields } }, 'zh', 'zh');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.find(i => i.path === 'record.fields')).toBeDefined();
    }
  });

  it('字段名超过 8 字符 → recipe.invalid.fieldLabel', () => {
    const fields = [{ label: '字'.repeat(9), type: 'text' as RecipeFieldType }];
    const result = checkRecipePackage({ ...validZhPkg, record: { fields } }, 'zh', 'zh');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const issue = result.issues.find(i => i.path === 'record.fields.0.label');
      expect(issue!.reason).toContain('8');
    }
  });

  it('字段名重复 → recipe.invalid.fieldDuplicate（zh）', () => {
    const fields = [
      { label: '杯数', type: 'number' as RecipeFieldType },
      { label: '杯数', type: 'text' as RecipeFieldType },
    ];
    const result = checkRecipePackage({ ...validZhPkg, record: { fields } }, 'zh', 'zh');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const issue = result.issues.find(i => i.path === 'record.fields.1.label');
      expect(issue!.reason).toContain('杯数');
    }
  });

  it('字段名重复 → recipe.invalid.fieldDuplicate（en）', () => {
    const fields = [
      { label: 'Cups', type: 'number' as RecipeFieldType },
      { label: 'Cups', type: 'text' as RecipeFieldType },
    ];
    const result = checkRecipePackage({ ...validEnPkg, record: { fields } }, 'en', 'en');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const issue = result.issues.find(i => i.path === 'record.fields.1.label');
      expect(issue!.reason).toContain('Cups');
    }
  });

  it('非数字字段有单位 → recipe.invalid.unit', () => {
    const fields = [{ label: '备注', type: 'text' as RecipeFieldType, unit: '字' }];
    const result = checkRecipePackage({ ...validZhPkg, record: { fields } }, 'zh', 'zh');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.find(i => i.path === 'record.fields.0.unit')).toBeDefined();
    }
  });

  it('数字字段单位超 4 字符 → recipe.invalid.unit', () => {
    const fields = [{ label: '数量', type: 'number' as RecipeFieldType, unit: '12345' }];
    const result = checkRecipePackage({ ...validZhPkg, record: { fields } }, 'zh', 'zh');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.find(i => i.path === 'record.fields.0.unit')).toBeDefined();
    }
  });

  it('选项字段少于 2 个选项 → recipe.invalid.optionCount', () => {
    const fields = [{ label: '类型', type: 'choice' as RecipeFieldType, options: ['仅一个'] }];
    const result = checkRecipePackage({ ...validZhPkg, record: { fields } }, 'zh', 'zh');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.find(i => i.path === 'record.fields.0.options')).toBeDefined();
    }
  });

  it('选项字段超 6 个选项 → recipe.invalid.optionCount', () => {
    const opts = Array.from({ length: 7 }, (_, i) => `选项${i}`);
    const fields = [{ label: '类型', type: 'choice' as RecipeFieldType, options: opts }];
    const result = checkRecipePackage({ ...validZhPkg, record: { fields } }, 'zh', 'zh');
    expect(result.ok).toBe(false);
  });

  it('选项名超 8 字符或重复 → recipe.invalid.optionLabel', () => {
    const fields = [{ label: '类型', type: 'choice' as RecipeFieldType, options: ['字'.repeat(9), '选项二'] }];
    const result = checkRecipePackage({ ...validZhPkg, record: { fields } }, 'zh', 'zh');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.find(i => i.path === 'record.fields.0.options')).toBeDefined();
    }
  });
});

// ─── 本事规则 ─────────────────────────────────────────────────────────────────

describe('checkRecipePackage: 本事', () => {
  it('超过 3 项本事 → recipe.invalid.abilityCount（zh）', () => {
    const abilities = Array.from({ length: 4 }, () => ({ action: 'add_record' as const, when: '测试' }));
    const result = checkRecipePackage({ ...validZhPkg, abilities }, 'zh', 'zh');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const issue = result.issues.find(i => i.path === 'abilities');
      expect(issue!.reason).toContain('3');
    }
  });

  it('"什么时候用"超 60 字 → recipe.invalid.when', () => {
    const abilities = [{ action: 'add_record' as const, when: '字'.repeat(61) }];
    const result = checkRecipePackage({ ...validZhPkg, abilities }, 'zh', 'zh');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.find(i => i.path === 'abilities.0.when')).toBeDefined();
    }
  });

  it('"什么时候用"为空 → recipe.invalid.when', () => {
    const abilities = [{ action: 'add_record' as const, when: '' }];
    const result = checkRecipePackage({ ...validZhPkg, abilities }, 'zh', 'zh');
    expect(result.ok).toBe(false);
  });

  it('例句超 30 字 → recipe.invalid.example', () => {
    const abilities = [{ action: 'add_record' as const, when: '测试', example: '字'.repeat(31) }];
    const result = checkRecipePackage({ ...validZhPkg, abilities }, 'zh', 'zh');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.find(i => i.path === 'abilities.0.example')).toBeDefined();
    }
  });

  it('ask_model 没有 prompt → recipe.invalid.prompt', () => {
    const abilities = [{ action: 'ask_model' as const, when: '测试' }];
    const result = checkRecipePackage({ ...validZhPkg, abilities, record: undefined }, 'zh', 'zh');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.find(i => i.path === 'abilities.0.prompt')).toBeDefined();
    }
  });

  it('ask_model prompt 超 500 字 → recipe.invalid.prompt', () => {
    const abilities = [{ action: 'ask_model' as const, when: '测试', prompt: '字'.repeat(501) }];
    const result = checkRecipePackage({ ...validZhPkg, abilities, record: undefined }, 'zh', 'zh');
    expect(result.ok).toBe(false);
  });

  it('suggest_tasks recentDays 超 31 → recipe.invalid.recentDays', () => {
    const abilities = [{ action: 'suggest_tasks' as const, when: '测试', prompt: '提示', recentDays: 32 }];
    const result = checkRecipePackage({ ...validZhPkg, abilities }, 'zh', 'zh');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.find(i => i.path === 'abilities.0.recentDays')).toBeDefined();
    }
  });

  // ── Scenario: 记一条但没有记录本 ───────────────────────────────────────────
  it('Scenario 记一条但没有记录本：原因说要先写好记什么（zh）', () => {
    const pkg = {
      ...validZhPkg,
      record: undefined,
      abilities: [{ action: 'add_record' as const, when: '用户说完成了' }],
    };
    const result = checkRecipePackage(pkg, 'zh', 'zh');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const issue = result.issues.find(i => i.path === 'abilities.0.action');
      expect(issue).toBeDefined();
      expect(issue!.reason).toBe('"记一条"要先写好每次记什么');
    }
  });

  it('add_record 但无记录本 → 原因说要先写好记什么（en）', () => {
    const pkg = {
      ...validZhPkg,
      record: undefined,
      abilities: [{ action: 'add_record' as const, when: 'when user says done' }],
    };
    const result = checkRecipePackage(pkg, 'zh', 'en');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const issue = result.issues.find(i => i.path === 'abilities.0.action');
      expect(issue!.reason).toBe('"Save a record" needs to know what to save first');
    }
  });

  it('show_recent 但无记录本 → recipe.invalid.needsRecord（zh），写明是哪一项', () => {
    const pkg = {
      ...validZhPkg,
      record: undefined,
      abilities: [{ action: 'show_recent' as const, when: '用户问时' }],
    };
    const result = checkRecipePackage(pkg, 'zh', 'zh');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const issue = result.issues.find(i => i.path === 'abilities.0.action');
      expect(issue!.reason).toBe('"告诉我最近的"要先写好每次记什么');
    }
  });

  it('suggest_tasks recentDays > 0 但无记录本 → recipe.invalid.needsRecord（zh），写明是哪一项', () => {
    const pkg = {
      ...validZhPkg,
      record: undefined,
      abilities: [{ action: 'suggest_tasks' as const, when: '测试', prompt: '提示词', recentDays: 7 }],
    };
    const result = checkRecipePackage(pkg, 'zh', 'zh');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const issue = result.issues.find(i => i.path === 'abilities.0.recentDays');
      expect(issue!.reason).toBe('"带上记过的内容"要先写好每次记什么');
    }
  });
});

// ─── 每日卡片规则 ─────────────────────────────────────────────────────────────

describe('checkRecipePackage: 每日卡片', () => {
  it('内容池为空 → recipe.invalid.pool', () => {
    const pkg = { ...validZhPkg, abilities: [], daily: { source: 'pool' as const, pool: [], order: 'sequential' as const } };
    const result = checkRecipePackage(pkg, 'zh', 'zh');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.find(i => i.path === 'daily.pool')).toBeDefined();
    }
  });

  it('内容池超 100 条 → recipe.invalid.pool', () => {
    const pool = Array.from({ length: 101 }, (_, i) => `第${i}条`);
    const pkg = { ...validZhPkg, abilities: [], daily: { source: 'pool' as const, pool, order: 'sequential' as const } };
    const result = checkRecipePackage(pkg, 'zh', 'zh');
    expect(result.ok).toBe(false);
  });

  it('内容池某条超 200 字 → recipe.invalid.poolItem', () => {
    const pool = ['字'.repeat(201)];
    const pkg = { ...validZhPkg, abilities: [], daily: { source: 'pool' as const, pool, order: 'sequential' as const } };
    const result = checkRecipePackage(pkg, 'zh', 'zh');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.find(i => i.path === 'daily.pool.0')).toBeDefined();
    }
  });

  it('模型写的每日卡片无 prompt → recipe.invalid.prompt', () => {
    const pkg = { ...validZhPkg, abilities: [], daily: { source: 'model' as const, prompt: '' } };
    const result = checkRecipePackage(pkg, 'zh', 'zh');
    expect(result.ok).toBe(false);
  });

  it('records_summary 但无记录本 → recipe.invalid.needsRecord（zh），写明是哪一项', () => {
    const pkg = { ...validZhPkg, record: undefined, abilities: [], daily: { source: 'records_summary' as const } };
    const result = checkRecipePackage(pkg, 'zh', 'zh');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const issue = result.issues.find(i => i.path === 'daily.source');
      expect(issue!.reason).toBe('"昨天和这周的数"要先写好每次记什么');
    }
  });
});

// ─── 插件页规则 ───────────────────────────────────────────────────────────────

describe('checkRecipePackage: 插件页', () => {
  it('page.show=records 但无记录本 → recipe.invalid.needsRecord（zh），写明是哪一项', () => {
    const pkg = {
      ...validZhPkg,
      record: undefined,
      abilities: [{ action: 'ask_model' as const, when: '测试', prompt: '提示词' }],
      page: { show: 'records' as const },
    };
    const result = checkRecipePackage(pkg, 'zh', 'zh');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const issue = result.issues.find(i => i.path === 'page.show');
      expect(issue!.reason).toBe('"点开看到记过的内容"要先写好每次记什么');
    }
  });

  it('page.show=pool 但 daily 不是 pool → recipe.invalid.pagePool（zh）', () => {
    const pkg = {
      ...validZhPkg,
      abilities: [],
      daily: { source: 'model' as const, prompt: '提示词' },
      page: { show: 'pool' as const },
    };
    const result = checkRecipePackage(pkg, 'zh', 'zh');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const issue = result.issues.find(i => i.path === 'page.show');
      expect(issue!.reason).toBe('要在点开插件时看到写好的内容，每天那张卡片也得用写好的内容');
    }
  });

  it('page.show=pool 但 daily 不是 pool → recipe.invalid.pagePool（en）', () => {
    const pkg = {
      ...validEnPkg,
      abilities: [],
      daily: { source: 'model' as const, prompt: 'prompt' },
      page: { show: 'pool' as const },
    };
    const result = checkRecipePackage(pkg, 'en', 'en');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const issue = result.issues.find(i => i.path === 'page.show');
      expect(issue!.reason).toBe('To see your lines when you open it, the daily card has to use them too');
    }
  });

  it('page.show=text 且 text 为空 → recipe.invalid.pageText', () => {
    const pkg = { ...validZhPkg, page: { show: 'text' as const, text: '' } };
    const result = checkRecipePackage(pkg, 'zh', 'zh');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.find(i => i.path === 'page.text')).toBeDefined();
    }
  });

  it('page.show=text 且 text 超 500 字 → recipe.invalid.pageText', () => {
    const pkg = { ...validZhPkg, page: { show: 'text' as const, text: '字'.repeat(501) } };
    const result = checkRecipePackage(pkg, 'zh', 'zh');
    expect(result.ok).toBe(false);
  });
});

// ─── Scenario: 什么都没有 ─────────────────────────────────────────────────────

describe('checkRecipePackage: 至少要有一样', () => {
  it('Scenario 什么都没有：原因说这几样里至少要有一样（zh）', () => {
    const pkg = {
      ...validZhPkg,
      record: undefined,
      abilities: [],
      daily: undefined,
      page: undefined,
    };
    const result = checkRecipePackage(pkg, 'zh', 'zh');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const issue = result.issues.find(i => i.path === '');
      expect(issue).toBeDefined();
      expect(issue!.reason).toBe('秘书会做的事、每天一张卡片、点开看到的内容、到点提醒、练习计划，至少要有一样');
    }
  });

  it('abilities=[]、无 daily、无 page → recipe.invalid.empty（en）', () => {
    const pkg = {
      ...validZhPkg,
      record: undefined,
      abilities: [],
      daily: undefined,
      page: undefined,
    };
    const result = checkRecipePackage(pkg, 'zh', 'en');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const issue = result.issues.find(i => i.path === '');
      expect(issue!.reason).toBe('Add at least one: something your secretary does, a daily card, something to see when you open it, a reminder, or a practice plan');
    }
  });
});

// ─── 英文原因（msgLang = 'en'）────────────────────────────────────────────────

describe('checkRecipePackage: 英文原因（en）', () => {
  it.each<[string, unknown, string, string]>([
    [
      'fieldLabel',
      { ...validZhPkg, record: { fields: [{ label: '字'.repeat(9), type: 'text' as RecipeFieldType }] } },
      'record.fields.0.label',
      'The name of item 1 is too long: 8 characters at most',
    ],
    [
      'unit',
      { ...validZhPkg, record: { fields: [{ label: '数量', type: 'number' as RecipeFieldType, unit: '12345' }] } },
      'record.fields.0.unit',
      'Units can be at most 4 characters',
    ],
    [
      'optionCount',
      { ...validZhPkg, record: { fields: [{ label: '类型', type: 'choice' as RecipeFieldType, options: ['仅一个'] }] } },
      'record.fields.0.options',
      'Options need 2–6 choices',
    ],
    [
      'optionLabel',
      { ...validZhPkg, record: { fields: [{ label: '类型', type: 'choice' as RecipeFieldType, options: ['字'.repeat(9), '选项二'] }] } },
      'record.fields.0.options',
      'Option 1 is too long: 8 characters at most',
    ],
    [
      'optionDuplicate',
      { ...validZhPkg, record: { fields: [{ label: '类型', type: 'choice' as RecipeFieldType, options: ['甲', '甲'] }] } },
      'record.fields.0.options',
      'Two options are both called "甲"',
    ],
    [
      'when',
      { ...validZhPkg, abilities: [{ action: 'add_record' as const, when: '字'.repeat(61) }] },
      'abilities.0.when',
      '"When your secretary uses it" can be at most 60 characters',
    ],
    [
      'example',
      { ...validZhPkg, abilities: [{ action: 'add_record' as const, when: '测试', example: '字'.repeat(31) }] },
      'abilities.0.example',
      'What you say to your secretary can be at most 30 characters',
    ],
    [
      'prompt',
      { ...validZhPkg, record: undefined, abilities: [{ action: 'ask_model' as const, when: '测试', prompt: '字'.repeat(501) }] },
      'abilities.0.prompt',
      'What you ask AI to write can be at most 500 characters',
    ],
    [
      'recentDays',
      { ...validZhPkg, abilities: [{ action: 'suggest_tasks' as const, when: '测试', prompt: '提示', recentDays: 32 }] },
      'abilities.0.recentDays',
      'Record days must be between 0 and 31',
    ],
    [
      'pool',
      { ...validZhPkg, abilities: [], daily: { source: 'pool' as const, pool: Array.from({ length: 101 }, () => '一条'), order: 'sequential' as const } },
      'daily.pool',
      'You can add at most 100 lines',
    ],
    [
      'poolItem',
      { ...validZhPkg, abilities: [], daily: { source: 'pool' as const, pool: ['字'.repeat(201)], order: 'sequential' as const } },
      'daily.pool.0',
      'Line 1 is too long: 200 characters at most',
    ],
    [
      'pageText',
      { ...validZhPkg, page: { show: 'text' as const, text: '字'.repeat(501) } },
      'page.text',
      'The text you see when you open it can be at most 500 characters',
    ],
    [
      'fieldCount',
      { ...validZhPkg, record: { fields: Array.from({ length: 7 }, (_, i) => ({ label: `第${i}项`, type: 'text' as RecipeFieldType })) } },
      'record.fields',
      'You can save at most 6 things each time',
    ],
    [
      'abilityCount',
      { ...validZhPkg, abilities: Array.from({ length: 4 }, () => ({ action: 'add_record' as const, when: '测试' })) },
      'abilities',
      'Your secretary can do at most 3 things with it',
    ],
    [
      'needsRecord (daily.source=records_summary)',
      { ...validZhPkg, record: undefined, abilities: [], daily: { source: 'records_summary' as const } },
      'daily.source',
      '"Yesterday\'s and this week\'s numbers" needs to know what to save first',
    ],
  ])('规则 %s：英文原因', (_, pkg, path, expected) => {
    const result = checkRecipePackage(pkg, 'zh', 'en');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const issue = result.issues.find(i => i.path === path);
      expect(issue).toBeDefined();
      expect(issue!.reason).toBe(expected);
    }
  });
});

// ─── 没填的和写太长的分开说 ───────────────────────────────────────────────────

describe('checkRecipePackage：没填的写明还差什么', () => {
  const daily = (extra: object) => ({ ...validZhPkg, abilities: [], page: undefined, daily: extra });
  it.each<[string, unknown, string, string]>([
    ['简介', { ...validZhPkg, intro: '' }, '还没写一句话简介', 'Add a one-line intro'],
    ['每次记什么', { ...validZhPkg, record: { fields: [] } }, '还没写每次记什么', 'Add what to save each time'],
    ['第 2 项的名字', { ...validZhPkg, record: { fields: [{ label: '杯数', type: 'number' }, { label: '', type: 'text' }] } }, '第 2 项还没写名字', 'Item 2 needs a name'],
    ['第 2 个选项', { ...validZhPkg, record: { fields: [{ label: '花在哪', type: 'choice', options: ['吃饭', '  '] }] } }, '第 2 个选项是空的', 'Option 2 is empty'],
    ['让 AI 写什么', { ...validZhPkg, abilities: [{ action: 'ask_model', when: '测试', prompt: '' }] }, '还没写想让 AI 写什么', 'Add what you want AI to write'],
    ['每天让 AI 写什么', daily({ source: 'model', prompt: '' }), '还没写想让 AI 写什么', 'Add what you want AI to write'],
    ['一条内容都没有', daily({ source: 'pool', pool: [], order: 'sequential' }), '还没写内容', 'Add at least one line'],
    ['点开看到的说明', { ...validZhPkg, page: { show: 'text', text: '' } }, '还没写点开插件看到的说明', 'Add the text to show when you open it'],
  ])('%s', (_, pkg, zh, en) => {
    expect(checkRecipePackage(pkg, 'zh', 'zh').issues?.map(i => i.reason)).toEqual([zh]);
    expect(checkRecipePackage(pkg, 'zh', 'en').issues?.map(i => i.reason)).toEqual([en]);
  });

  it.each<[string, unknown, string]>([
    ['名字', { ...validZhPkg, name: '字'.repeat(13) }, '名字最多 12 个字符'],
    ['简介', { ...validZhPkg, intro: '字'.repeat(31) }, '一句话简介最多 30 个字符'],
    ['一项的名字', { ...validZhPkg, record: { fields: [{ label: '字'.repeat(9), type: 'text' }] } }, '第 1 项的名字太长了，最多 8 个字符'],
    ['跟秘书说的话', { ...validZhPkg, abilities: [{ action: 'add_record', example: '字'.repeat(31) }] }, '跟秘书说的那句话最多 30 个字符'],
    ['让 AI 写什么', { ...validZhPkg, abilities: [{ action: 'ask_model', when: '测试', prompt: '字'.repeat(501) }] }, '想让 AI 写什么最多 500 个字符'],
    ['一条内容', daily({ source: 'pool', pool: ['第一条', '字'.repeat(201)], order: 'sequential' }), '第 2 条太长了，最多 200 个字符'],
  ])('写太长：%s', (_, pkg, zh) => {
    expect(checkRecipePackage(pkg, 'zh', 'zh').issues?.map(i => i.reason)).toContain(zh);
  });
});

describe('checkRecipePackage：选项逐个说哪里不对', () => {
  const reasons = (options: string[]) => checkRecipePackage(
    { ...validZhPkg, record: { fields: [{ label: '花在哪', type: 'choice', options }] } }, 'zh', 'zh',
  ).issues?.map(i => [i.path, i.reason]);

  it('太长的说第几个、最多多少；重复的说是哪个；都指到这一项的选项', () => {
    expect(reasons(['吃饭', '一二三四五六七八九'])).toEqual([['record.fields.0.options', '第 2 个选项太长了，最多 8 个字符']]);
    expect(reasons(['吃饭', '交通', ' 吃饭'])).toEqual([['record.fields.0.options', '有两个选项都叫"吃饭"']]);
    expect(reasons(['', '吃饭', '一二三四五六七八九'])).toEqual([
      ['record.fields.0.options', '第 1 个选项是空的'], ['record.fields.0.options', '第 3 个选项太长了，最多 8 个字符'],
    ]);
  });
});

describe('checkRecipePackage：到点提醒', () => {
  const remind = { times: ['21:00'], days: [1, 2, 3, 4, 5, 6, 7], text: '今天体重多少？' };
  const withRemind = (extra: object) => ({ ...validZhPkg, remind: { ...remind, ...extra } });

  it('时间和星期几排好序、重复的只留一个；话去掉首尾空格，中间的换行留着', () => {
    const { ok, pkg } = checkRecipePackage(
      withRemind({ times: ['17:30', '09:05', '17:30'], days: [5, 1, 5], text: ' 今天最满意的一件事？\n卡在哪了？ ' }), 'zh', 'zh',
    );
    expect(ok).toBe(true);
    expect(pkg!.remind).toEqual({ times: ['09:05', '17:30'], days: [1, 5], text: '今天最满意的一件事？\n卡在哪了？' });
  });

  it('Scenario 只有到点提醒：没有秘书的本事、每日卡片和插件页也合格', () => {
    const result = checkRecipePackage(
      { ...validZhPkg, record: undefined, abilities: [], page: undefined, remind: { ...remind, times: ['10:00', '15:00'], text: '起来走走' } }, 'zh', 'zh',
    );
    expect(result.ok).toBe(true);
    expect(result.pkg).toMatchObject({ abilities: [], remind: { times: ['10:00', '15:00'], text: '起来走走' } });
  });

  it('正好 6 个时间、100 个字符合格', () => {
    const times = ['08:00', '10:00', '12:00', '14:00', '16:00', '23:59'];
    expect(checkRecipePackage(withRemind({ times, text: '字'.repeat(100) }), 'zh', 'zh').ok).toBe(true);
  });

  it.each<[string, object, string, string, string]>([
    ['Scenario 提醒没选时间', { times: [] }, 'remind.times', '还没选几点提醒', 'Pick at least one time for the reminder'],
    ['7 个时间', { times: ['01:00', '02:00', '03:00', '04:00', '05:00', '06:00', '07:00'] }, 'remind.times', '一天最多提醒 6 次', 'You can set at most 6 reminders a day'],
    ['没选哪几天', { days: [] }, 'remind.days', '还没选哪几天提醒', 'Pick at least one day for the reminder'],
    ['话只有空格', { text: '  ' }, 'remind.text', '还没写到时候说什么', 'Add what the reminder says'],
    ['话太长', { text: '字'.repeat(101) }, 'remind.text', '到时候说的话最多 100 个字符', 'What the reminder says can be at most 100 characters'],
  ])('%s：不合格，写明原因', (_, extra, path, zh, en) => {
    expect(checkRecipePackage(withRemind(extra), 'zh', 'zh').issues).toEqual([{ path, reason: zh }]);
    expect(checkRecipePackage(withRemind(extra), 'zh', 'en').issues).toEqual([{ path, reason: en }]);
  });

  it.each([{ times: ['9:00'] }, { times: ['24:00'] }, { times: ['12:60'] }, { times: '21:00' }, { days: [0] }, { days: [8] }, { days: [1.5] }])(
    '写法不对：%j 不合格', (extra) => {
      const { ok, issues } = checkRecipePackage(withRemind(extra), 'zh', 'zh');
      expect(ok).toBe(false);
      expect(issues![0]).toMatchObject({ path: expect.stringMatching(/^remind\./), reason: expect.stringContaining('格式不对') });
    },
  );

  it('没有提醒的插件包整理出来不多这个键', () => {
    expect('remind' in checkRecipePackage(validZhPkg, 'zh', 'zh').pkg!).toBe(false);
  });

  it('上限给 App 用', () => {
    expect(RECIPE_LIMITS).toMatchObject({ remindTimes: 6, remindText: 100 });
  });
});

describe('自建插件的文字用大白话', () => {
  const texts = Object.entries(MESSAGES).filter(([key]) => key.startsWith('recipe.'));

  it('中文没有内容池、提示词、记录本、插件页、模型；英文没有 pool、prompt、record book、plugin page、model', () => {
    expect(texts.length).toBeGreaterThan(50);
    for (const [key, { zh, en }] of texts) {
      expect(zh, key).not.toMatch(/内容池|提示词|记录本|插件页|模型/);
      expect(en, key).not.toMatch(/\bpools?\b|\bprompt|record book|plugin page|\bmodels?\b/i);
    }
  });
});

// ─── assignFieldKeys ──────────────────────────────────────────────────────────

describe('assignFieldKeys：按 key 认字段，改名不换 key', () => {
  it('无 existing、字段都没带 key 时按 f1...fN 顺序赋 key', () => {
    const result = assignFieldKeys([
      { label: '完成', type: 'boolean' as RecipeFieldType },
      { label: '备注', type: 'text' as RecipeFieldType },
    ]);
    expect(result.map(f => f.key)).toEqual(['f1', 'f2']);
  });

  it('无 existing 时保留合格且不重复的 key，重复的和不合格的重新分配', () => {
    const result = assignFieldKeys([
      { key: 'f2', label: '甲', type: 'text' as RecipeFieldType },
      { key: 'f2', label: '乙', type: 'text' as RecipeFieldType },
      { key: 'x', label: '丙', type: 'text' as RecipeFieldType },
    ]);
    expect(result.map(f => f.key)).toEqual(['f2', 'f1', 'f3']);
  });

  it('带着 existing 里的 key 时保留（改了名字也保留），没带 key 的新字段分配没用过的 fN', () => {
    const existing = [
      { key: 'f1', label: '完成', type: 'boolean' as RecipeFieldType },
      { key: 'f2', label: '备注', type: 'text' as RecipeFieldType },
    ];
    const result = assignFieldKeys([
      { key: 'f1', label: '做完了', type: 'boolean' as RecipeFieldType },
      { key: 'f2', label: '备注', type: 'text' as RecipeFieldType },
      { label: '分数', type: 'number' as RecipeFieldType },
    ], existing);
    expect(result.map(f => f.key)).toEqual(['f1', 'f2', 'f3']);
    expect(result[0].label).toBe('做完了');
  });

  it('没带 key 的字段不会占用 existing 用过的 key（删掉的字段的 key 也不再用）', () => {
    const existing = [{ key: 'f1', label: '旧名', type: 'text' as RecipeFieldType }];
    const result = assignFieldKeys([{ label: '新名', type: 'text' as RecipeFieldType }], existing);
    expect(result[0].key).toBe('f2');
  });

  it('带的 key 不在 existing 里时不保留（客户端不能自己编 key）', () => {
    const existing = [{ key: 'f1', label: '杯数', type: 'number' as RecipeFieldType }];
    const result = assignFieldKeys([{ key: 'f5', label: '备注', type: 'text' as RecipeFieldType }], existing);
    expect(result[0].key).toBe('f2');
  });
});

describe('checkRecipePackage：格式和整理', () => {
  it('不认识的做法 → 不通过，path 指到那一项', () => {
    const result = checkRecipePackage({ ...validZhPkg, abilities: [{ action: 'delete_all', when: '随时' }] }, 'zh', 'zh');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues[0].path).toBe('abilities.0.action');
      expect(result.issues[0].reason).toBe('内容的格式不对，关掉这一页重新打开再试');
    }
  });

  it('不认识的字段类型 → 不通过', () => {
    const result = checkRecipePackage({ ...validZhPkg, record: { fields: [{ label: '日期', type: 'date' }] } }, 'zh', 'zh');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues[0].path).toBe('record.fields.0.type');
  });

  it('version 不是 1 → 不通过', () => {
    const result = checkRecipePackage({ ...validZhPkg, version: 2 }, 'zh', 'zh');
    expect(result.ok).toBe(false);
  });

  it('带上最近记录的天数不是整数 → recipe.invalid.recentDays', () => {
    const abilities = [{ action: 'suggest_tasks' as const, when: '测试', prompt: '提示', recentDays: 1.5 }];
    const result = checkRecipePackage({ ...validZhPkg, abilities }, 'zh', 'zh');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues.find(i => i.path === 'abilities.0.recentDays')).toBeDefined();
  });

  it('通过后整理：空例句去掉；记一条不留提示词；非数字字段不留单位；非选项字段不留选项；多余的键去掉', () => {
    const raw = {
      ...validZhPkg,
      extra: '不该存',
      record: { fields: [
        { label: '杯数', type: 'number', unit: '' },
        { label: '备注', type: 'text', options: ['a', 'b'] },
      ] },
      abilities: [{ action: 'add_record', when: '用户说喝了水时', example: '', prompt: '没用的提示词', recentDays: 3 }],
    };
    const result = checkRecipePackage(raw, 'zh', 'zh');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.pkg.abilities[0]).toEqual({ action: 'add_record', when: '用户说喝了水时' });
      expect(result.pkg.record!.fields).toEqual([
        { key: 'f1', label: '杯数', type: 'number' },
        { key: 'f2', label: '备注', type: 'text' },
      ]);
      expect(result.pkg).not.toHaveProperty('extra');
    }
  });
});

// ─── 只写例句、去空格、数字怎么汇总 ────────────────────────────────────────────

describe('checkRecipePackage：只写例句', () => {
  const check = (language: 'zh' | 'en', ability: Record<string, unknown>) => checkRecipePackage(
    { ...(language === 'zh' ? validZhPkg : validEnPkg), abilities: [{ action: 'add_record', ...ability }] },
    language, language,
  );

  it('Scenario 只写了例句：按例句生成"什么时候用"', () => {
    expect(check('zh', { example: '刚喝了两杯水' }).pkg?.abilities).toEqual([
      { action: 'add_record', when: '用户说类似"刚喝了两杯水"的话时', example: '刚喝了两杯水' },
    ]);
  });

  it('英文插件用英文句式', () => {
    expect(check('en', { example: 'Just had two cups' }).pkg?.abilities[0].when).toBe('When the user says e.g. "Just had two cups"');
  });

  it('自己写过"什么时候用"的不动', () => {
    expect(check('zh', { when: '用户说喝了水时', example: '刚喝了两杯水' }).pkg?.abilities[0].when).toBe('用户说喝了水时');
  });

  it('例句取最长时，生成的"什么时候用"也不超过 60 个字符', () => {
    const longest = '字'.repeat(RECIPE_LIMITS.example);
    for (const language of ['zh', 'en'] as const) {
      expect(whenFromExample(longest, language).length).toBeLessThanOrEqual(RECIPE_LIMITS.when);
    }
  });

  it('例句和"什么时候用"都没有：不合格，path 指到例句', () => {
    expect(check('zh', {}).issues).toEqual([{ path: 'abilities.0.example', reason: '还没写跟秘书说的那句话' }]);
    expect(check('zh', { when: ' ', example: ' ' }).issues).toEqual([{ path: 'abilities.0.example', reason: '还没写跟秘书说的那句话' }]);
    expect(check('en', {}).issues).toEqual([{ path: 'abilities.0.example', reason: "Add what you'll say to your secretary" }]);
  });
});

describe('withoutGeneratedWhen：给表单看的插件包', () => {
  it('按例句生成的"什么时候用"去掉，自己写过的留着', () => {
    const generated = { action: 'add_record', when: whenFromExample('刚喝了两杯水', 'zh'), example: '刚喝了两杯水' };
    const generatedEn = { action: 'add_record', when: whenFromExample('Just had two cups', 'en'), example: 'Just had two cups' };
    const own = { action: 'show_recent', when: '用户问最近喝了多少水时', example: '这周喝了多少水' };
    expect(withoutGeneratedWhen({ name: '喝水记录', abilities: [generated, own, generatedEn] })).toEqual({
      name: '喝水记录',
      abilities: [{ action: 'add_record', example: '刚喝了两杯水' }, own, { action: 'add_record', example: 'Just had two cups' }],
    });
  });

  it('形状不对的插件包原样返回', () => {
    for (const raw of [null, 'x', { name: '坏了的' }, { abilities: [null, 1, { action: 'add_record' }] }]) {
      expect(withoutGeneratedWhen(raw)).toEqual(raw);
    }
  });
});

describe('checkRecipePackage：首尾空格', () => {
  it('所有文字的首尾空格都去掉', () => {
    const raw = {
      name: ' 喝水记录 ', icon: { glyph: ' 水 ', color: ` ${RECIPE_COLORS[0]} ` }, intro: ' 记喝水 ',
      record: { fields: [
        { label: ' 杯数 ', type: 'number', unit: ' 杯 ' },
        { label: ' 哪种 ', type: 'choice', options: [' 茶 ', ' 水 '] },
      ] },
      abilities: [{ action: 'ask_model', example: ' 写一句 ', prompt: ' 写短一点 ' }],
      daily: { source: 'pool', pool: [' 多喝水 '], order: 'sequential' },
      page: { show: 'text', text: ' 说明 ' },
    };
    expect(checkRecipePackage(raw, 'zh', 'zh').pkg).toEqual({
      version: 1, language: 'zh', name: '喝水记录', icon: { glyph: '水', color: RECIPE_COLORS[0] }, intro: '记喝水',
      record: { fields: [
        { key: 'f1', label: '杯数', type: 'number', unit: '杯' },
        { key: 'f2', label: '哪种', type: 'choice', options: ['茶', '水'] },
      ] },
      abilities: [{ action: 'ask_model', when: '用户说类似"写一句"的话时', example: '写一句', prompt: '写短一点' }],
      daily: { source: 'pool', pool: ['多喝水'], order: 'sequential' },
      page: { show: 'text', text: '说明' },
    });
  });

  it('只差空格的两个字段名算重复', () => {
    const fields = [{ label: '杯数', type: 'number' }, { label: ' 杯数', type: 'number' }];
    expect(checkRecipePackage({ ...validZhPkg, record: { fields } }, 'zh', 'zh').issues?.[0].path).toBe('record.fields.1.label');
  });

  it('写好的内容里只有空格的行当作没有：以前的表单会存进这种行，那些插件要照常能用；全是空行才算没填', () => {
    const daily = (pool: string[]) => checkRecipePackage({ ...validZhPkg, daily: { source: 'pool', pool, order: 'sequential' } }, 'zh', 'zh');
    expect(daily(['第一条', '  ', ' 第二条\r', ''])).toMatchObject({ ok: true, pkg: { daily: { pool: ['第一条', '第二条'] } } });
    expect(daily(['', '字'.repeat(201)]).issues?.[0].path).toBe('daily.pool.0');
    expect(daily([' ', '']).issues?.[0].path).toBe('daily.pool');
  });
});

describe('checkRecipePackage：数字怎么汇总', () => {
  const fieldsOf = (fields: unknown[]) => checkRecipePackage({ ...validZhPkg, record: { fields } }, 'zh', 'zh');

  it('数字字段可以标明只看最近一次或加起来；不标也合格', () => {
    const result = fieldsOf([
      { label: '体重', type: 'number', unit: '公斤', agg: 'latest' },
      { label: '杯数', type: 'number', agg: 'sum' },
      { label: '次数', type: 'number' },
    ]);
    expect(result.pkg?.record?.fields).toEqual([
      { key: 'f1', label: '体重', type: 'number', unit: '公斤', agg: 'latest' },
      { key: 'f2', label: '杯数', type: 'number', agg: 'sum' },
      { key: 'f3', label: '次数', type: 'number' },
    ]);
  });

  it('不是数字的字段不留这个标记；不认识的写法不合格', () => {
    expect(fieldsOf([{ label: '备注', type: 'text', agg: 'latest' }]).pkg?.record?.fields).toEqual([{ key: 'f1', label: '备注', type: 'text' }]);
    expect(fieldsOf([{ label: '体重', type: 'number', agg: 'average' }]).issues?.[0].path).toBe('record.fields.0.agg');
  });
});

// ─── newRecipeId ──────────────────────────────────────────────────────────────

describe('newRecipeId', () => {
  it('格式 u- + 8 个 [a-z0-9]', () => {
    const id = newRecipeId();
    expect(id).toMatch(/^u-[a-z0-9]{8}$/);
  });

  it('两次调用产生不同编号', () => {
    const ids = new Set(Array.from({ length: 20 }, () => newRecipeId()));
    expect(ids.size).toBeGreaterThan(1);
  });
});
