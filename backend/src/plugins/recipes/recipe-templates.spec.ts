import { describe, it, expect } from 'vitest';
import { recipeTemplates } from './recipe-templates';
import { checkRecipePackage, RECIPE_COLORS, RECIPE_LIMITS } from './recipe-package';
import type { RecipePackage, RecipeFieldType } from './recipe-package';

// ─── 顺序和编号 ───────────────────────────────────────────────────────────────

describe('recipeTemplates: 顺序和编号', () => {
  it('zh 顺序固定：checkin, log, daily_line, qa, inbox, blank', () => {
    const ids = recipeTemplates('zh').map(t => t.id);
    expect(ids).toEqual(['checkin', 'log', 'daily_line', 'qa', 'inbox', 'blank']);
  });

  it('en 顺序固定：checkin, log, daily_line, qa, inbox, blank', () => {
    const ids = recipeTemplates('en').map(t => t.id);
    expect(ids).toEqual(['checkin', 'log', 'daily_line', 'qa', 'inbox', 'blank']);
  });
});

// ─── Scenario: 选了打卡本（checkin 预填内容与规格一致）────────────────────────

describe('recipeTemplates: checkin 预填内容与规格一致', () => {
  it('zh checkin 标题、字段、本事、每日卡片、插件页', () => {
    const checkin = recipeTemplates('zh').find(t => t.id === 'checkin')!;
    expect(checkin.title).toBe('打卡本');
    expect(checkin.description).toBe('每天打个卡，看连续几天');
    const { draft } = checkin;
    // draft 基础字段为空（让用户填）
    expect(draft.name).toBe('');
    expect(draft.intro).toBe('');
    expect(draft.icon.glyph).toBe('');
    expect(draft.icon.color).toBe(RECIPE_COLORS[0]);
    // 记录本
    expect(draft.record?.fields).toHaveLength(2);
    expect(draft.record?.fields[0]).toMatchObject({ key: 'f1', label: '完成', type: 'boolean' });
    expect(draft.record?.fields[1]).toMatchObject({ key: 'f2', label: '备注', type: 'text' });
    // 本事
    expect(draft.abilities).toHaveLength(2);
    expect(draft.abilities[0]).toMatchObject({
      action: 'add_record',
      when: '用户说完成了、要打卡时',
      example: '今天的打卡完成了',
    });
    expect(draft.abilities[1]).toMatchObject({
      action: 'show_recent',
      when: '用户问最近打卡情况时',
      example: '最近打卡怎么样',
    });
    // 每日卡片和插件页
    expect(draft.daily).toEqual({ source: 'records_summary' });
    expect(draft.page).toEqual({ show: 'records' });
  });

  it('en checkin 标题、字段、本事与规格一致', () => {
    const checkin = recipeTemplates('en').find(t => t.id === 'checkin')!;
    expect(checkin.title).toBe('Check-in book');
    expect(checkin.description).toBe('Check in each day and see your streak');
    const { draft } = checkin;
    expect(draft.record?.fields[0]).toMatchObject({ key: 'f1', label: 'Done', type: 'boolean' });
    expect(draft.record?.fields[1]).toMatchObject({ key: 'f2', label: 'Note', type: 'text' });
    expect(draft.abilities[0]).toMatchObject({
      action: 'add_record',
      when: 'When the user says they did it or wants to check in',
      example: 'Done for today',
    });
    expect(draft.abilities[1]).toMatchObject({
      action: 'show_recent',
      when: 'When the user asks how their check-ins are going',
      example: 'How are my check-ins going?',
    });
    expect(draft.daily).toEqual({ source: 'records_summary' });
    expect(draft.page).toEqual({ show: 'records' });
  });
});

// ─── inbox 预填内容（规格里最复杂的一项）──────────────────────────────────────

describe('recipeTemplates: inbox 预填内容', () => {
  it('zh inbox suggest_tasks 有 recentDays=31 和预填提示词', () => {
    const inbox = recipeTemplates('zh').find(t => t.id === 'inbox')!;
    const suggestAbility = inbox.draft.abilities.find(a => a.action === 'suggest_tasks');
    expect(suggestAbility).toBeDefined();
    expect(suggestAbility!.recentDays).toBe(31);
    expect(suggestAbility!.prompt).toBe('把这些零散的事整理成可以执行的任务，每条一个简短的标题');
    expect(suggestAbility!.when).toBe('用户说整理收集箱、把收集的事排进日程时');
    expect(suggestAbility!.example).toBe('把收集箱整理一下');
  });

  it('en inbox suggest_tasks 有 recentDays=31 和预填提示词', () => {
    const inbox = recipeTemplates('en').find(t => t.id === 'inbox')!;
    const suggestAbility = inbox.draft.abilities.find(a => a.action === 'suggest_tasks');
    expect(suggestAbility!.prompt).toBe('Turn these scattered notes into doable tasks, each with a short title');
    expect(suggestAbility!.recentDays).toBe(31);
  });
});

// ─── 每个模板（除 blank）填上空白后通过 checkRecipePackage ───────────────────

/** 填入 checkRecipePackage 需要的空白字段 */
function fillDraft(
  draft: ReturnType<typeof recipeTemplates>[number]['draft'],
  lang: 'zh' | 'en',
): Record<string, unknown> {
  const glyph = lang === 'zh' ? '测' : 'T';
  const baseName = lang === 'zh' ? '测试插件' : 'Test plugin';
  const baseIntro = lang === 'zh' ? '简介' : 'intro';

  // Deep-clone and fill blanks
  const filled: Record<string, unknown> = {
    ...draft,
    name: baseName,
    intro: baseIntro,
    icon: { glyph, color: draft.icon.color },
    version: 1,
    language: lang,
  };

  // Fill empty 'when' and 'prompt' in abilities
  const abilities = (draft.abilities as RecipePackage['abilities']).map(a => ({
    ...a,
    when: a.when !== '' ? a.when : (lang === 'zh' ? '用户需要时' : 'when user needs'),
    ...(
      (a.action === 'ask_model' || a.action === 'suggest_tasks') && !a.prompt
        ? { prompt: lang === 'zh' ? '处理材料' : 'process material' }
        : {}
    ),
  }));
  filled.abilities = abilities;

  // Fill empty pool
  if (draft.daily && (draft.daily as { source: string }).source === 'pool') {
    const d = draft.daily as { source: 'pool'; pool: string[]; order: string };
    if (d.pool.length === 0) {
      filled.daily = { ...d, pool: [lang === 'zh' ? '第一条内容' : 'First item'] };
    }
  }

  // Fill empty page text
  if (draft.page && (draft.page as { show: string }).show === 'text') {
    const p = draft.page as { show: 'text'; text: string };
    if (!p.text) {
      filled.page = { show: 'text', text: lang === 'zh' ? '说明文字' : 'description' };
    }
  }

  return filled;
}

describe('recipeTemplates: 除 blank 外每个模板填上空白后通过 checkRecipePackage', () => {
  for (const lang of ['zh', 'en'] as const) {
    for (const template of recipeTemplates(lang).filter(t => t.id !== 'blank')) {
      it(`${template.id} (${lang}) 填空后通过检查`, () => {
        const filled = fillDraft(template.draft, lang);
        const result = checkRecipePackage(filled, lang, lang);
        expect(
          result.ok,
          `${template.id} (${lang}) issues: ${result.ok ? '' : (result as { ok: false; issues: Array<{path: string; reason: string}> }).issues.map(i => `${i.path}: ${i.reason}`).join('; ')}`,
        ).toBe(true);
      });
    }
  }
});

// ─── blank 单独失败 ────────────────────────────────────────────────────────────

describe('recipeTemplates: blank 填上基本信息后仍因无内容而不合格', () => {
  it('zh blank → recipe.invalid.empty', () => {
    const blank = recipeTemplates('zh').find(t => t.id === 'blank')!;
    const filled = {
      ...blank.draft,
      name: '空白',
      intro: '空白插件',
      icon: { glyph: '空', color: blank.draft.icon.color },
      version: 1,
      language: 'zh' as const,
    };
    const result = checkRecipePackage(filled, 'zh', 'zh');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.some(i => i.path === '' && i.reason.includes('至少要有一样'))).toBe(true);
    }
  });

  it('en blank → recipe.invalid.empty（en）', () => {
    const blank = recipeTemplates('en').find(t => t.id === 'blank')!;
    const filled = {
      ...blank.draft,
      name: 'Blank',
      intro: 'blank plugin',
      icon: { glyph: 'B', color: blank.draft.icon.color },
      version: 1,
      language: 'en' as const,
    };
    const result = checkRecipePackage(filled, 'en', 'en');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.some(i => i.path === '' && i.reason.includes('ability'))).toBe(true);
    }
  });
});

// ─── 预填文字长度守卫 ─────────────────────────────────────────────────────────

describe('recipeTemplates: 预填文字长度在上限以内', () => {
  for (const lang of ['zh', 'en'] as const) {
    it(`${lang}：每个模板的非空 when / example / 字段名都在限制以内`, () => {
      for (const template of recipeTemplates(lang)) {
        for (let i = 0; i < template.draft.abilities.length; i++) {
          const a = template.draft.abilities[i];
          const loc = `${template.id}[${lang}].abilities[${i}]`;
          if (a.when !== '') {
            expect(a.when.length, `${loc}.when 超出 ${RECIPE_LIMITS.when}`).toBeLessThanOrEqual(RECIPE_LIMITS.when);
          }
          if (a.example && a.example !== '') {
            expect(a.example.length, `${loc}.example 超出 ${RECIPE_LIMITS.example}`).toBeLessThanOrEqual(RECIPE_LIMITS.example);
          }
        }
        if (template.draft.record) {
          for (let i = 0; i < template.draft.record.fields.length; i++) {
            const f = template.draft.record.fields[i];
            const loc = `${template.id}[${lang}].record.fields[${i}]`;
            expect(f.label.length, `${loc}.label 超出 ${RECIPE_LIMITS.fieldLabel}`).toBeLessThanOrEqual(RECIPE_LIMITS.fieldLabel);
          }
        }
      }
    });
  }
});
