import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { buildRecipeManifest, recipeCapabilityNames, recipeCapabilityDescription } from './recipe-manifest';
import { RECIPE_TEXTS } from './recipe-texts';
import { validateProviders } from '../plugin-registry';
import { RECIPE_COLORS } from './recipe-package';
import type { RecipePackage, RecipeAbility } from './recipe-package';
import type { PluginProvider } from '../plugin.types';

// ─── fixtures ─────────────────────────────────────────────────────────────────

const addRecordAbility: RecipeAbility = { action: 'add_record', when: '用户说喝了水时' };

// Scenario: 生成"它会"
const poolDailyPkg: RecipePackage = {
  version: 1,
  language: 'zh',
  name: '喝水打卡',
  icon: { glyph: '水', color: RECIPE_COLORS[0] },
  intro: '每天记录喝水次数',
  record: { fields: [{ key: 'f1', label: '杯数', type: 'number' }] },
  abilities: [addRecordAbility],
  daily: { source: 'pool', pool: ['今天多喝水'], order: 'sequential' },
  page: undefined,
};

// Scenario: 用到模型时写明扣点
const askModelPkg: RecipePackage = {
  version: 1,
  language: 'zh',
  name: '问答助手',
  icon: { glyph: '问', color: RECIPE_COLORS[0] },
  intro: '按提示词回答',
  abilities: [{ action: 'ask_model', when: '用户问任何问题时', prompt: '根据材料回答' }],
  page: { show: 'text', text: '这是问答助手' },
};

// 通过 validateProviders 的测试用包（编号用自建插件的 u- 编号：validateProviders 不拦 u-，只有官方插件注册时才拦）
const validateTestPkg: RecipePackage = {
  version: 1,
  language: 'zh',
  name: '测试插件',
  icon: { glyph: '测', color: RECIPE_COLORS[0] },
  intro: '用于验证',
  abilities: [{ action: 'add_record', when: '测试时' }],
  record: { fields: [{ key: 'f1', label: '值', type: 'text' }] },
  page: { show: 'records' },
};

// ─── RECIPE_TEXTS 逐字校验 ────────────────────────────────────────────────────

describe('RECIPE_TEXTS: 固定文字逐字与规格一致', () => {
  it('willDo.add_record.zh', () => {
    expect(RECIPE_TEXTS.willDo.add_record.zh).toBe('{when}：记一条记录');
  });
  it('willDo.add_record.en', () => {
    expect(RECIPE_TEXTS.willDo.add_record.en).toBe('{when}: adds a record');
  });
  it('willDo.show_recent.zh', () => {
    expect(RECIPE_TEXTS.willDo.show_recent.zh).toBe('{when}：给你看最近的记录');
  });
  it('willDo.show_recent.en', () => {
    expect(RECIPE_TEXTS.willDo.show_recent.en).toBe('{when}: shows your recent records');
  });
  it('willDo.ask_model.zh', () => {
    expect(RECIPE_TEXTS.willDo.ask_model.zh).toBe('{when}：按你写的提示词写一段');
  });
  it('willDo.ask_model.en', () => {
    expect(RECIPE_TEXTS.willDo.ask_model.en).toBe('{when}: writes a reply from your prompt');
  });
  it('willDo.suggest_tasks.zh', () => {
    expect(RECIPE_TEXTS.willDo.suggest_tasks.zh).toBe('{when}：给出几条建议任务，你同意后才建');
  });
  it('willDo.suggest_tasks.en', () => {
    expect(RECIPE_TEXTS.willDo.suggest_tasks.en).toBe('{when}: suggests tasks and creates them only after you agree');
  });
  it('willDo.daily.zh', () => {
    expect(RECIPE_TEXTS.willDo.daily.zh).toBe('每天第一次打开聊天页时出一张卡片');
  });
  it('willDo.daily.en', () => {
    expect(RECIPE_TEXTS.willDo.daily.en).toBe('Shows a card the first time you open the chat each day');
  });
  it('cannotDo.tasksAndChat.zh', () => {
    expect(RECIPE_TEXTS.cannotDo.tasksAndChat.zh).toBe('你的任务和聊天记录');
  });
  it('cannotDo.tasksAndChat.en', () => {
    expect(RECIPE_TEXTS.cannotDo.tasksAndChat.en).toBe('Your tasks and chat history');
  });
  it('cannotDo.noTaskWithoutAgreement.zh', () => {
    expect(RECIPE_TEXTS.cannotDo.noTaskWithoutAgreement.zh).toBe('不经你同意不会建任何任务');
  });
  it('cannotDo.noTaskWithoutAgreement.en', () => {
    expect(RECIPE_TEXTS.cannotDo.noTaskWithoutAgreement.en).toBe('It never creates a task without your agreement');
  });
  it('dataLocation.withRecord.zh', () => {
    expect(RECIPE_TEXTS.dataLocation.withRecord.zh).toBe('你在这个插件里记下的内容存在你的账号里；删除插件时一起删除。');
  });
  it('dataLocation.withRecord.en', () => {
    expect(RECIPE_TEXTS.dataLocation.withRecord.en).toBe('What you record in this plugin is stored in your account and deleted along with the plugin.');
  });
  it('dataLocation.noRecord.zh', () => {
    expect(RECIPE_TEXTS.dataLocation.noRecord.zh).toBe('这个插件不保存你的数据。');
  });
  it('dataLocation.noRecord.en', () => {
    expect(RECIPE_TEXTS.dataLocation.noRecord.en).toBe("This plugin doesn't store any of your data.");
  });
  it('billing.zh', () => {
    expect(RECIPE_TEXTS.billing.zh).toBe('用模型写的内容按用量扣点，和聊天一样；记一条、看记录不扣点。');
  });
  it('billing.en', () => {
    expect(RECIPE_TEXTS.billing.en).toBe('Content written by the model is charged by usage, the same as chat. Adding and viewing records is free.');
  });
});

// ─── Scenario: 生成"它会" ──────────────────────────────────────────────────────

describe('buildRecipeManifest: Scenario 生成"它会"', () => {
  it('"它会"两行：记一条 + 每日卡片；详细说明不含扣点文字', () => {
    const manifest = buildRecipeManifest('recipe-water', poolDailyPkg);
    expect(manifest.willDo).toHaveLength(2);
    expect(manifest.willDo[0].zh).toBe('用户说喝了水时：记一条记录');
    expect(manifest.willDo[0].en).toBe('用户说喝了水时: adds a record');
    expect(manifest.willDo[1].zh).toBe(RECIPE_TEXTS.willDo.daily.zh);
    expect(manifest.willDo[1].en).toBe(RECIPE_TEXTS.willDo.daily.en);
    expect(manifest.description.zh).not.toContain('扣点');
    expect(manifest.description.en).not.toContain('charged');
  });
});

// ─── Scenario: 用到模型时写明扣点 ────────────────────────────────────────────

describe('buildRecipeManifest: Scenario 用到模型时写明扣点', () => {
  it('let模型写：description 含扣点说明', () => {
    const manifest = buildRecipeManifest('recipe-qa', askModelPkg);
    expect(manifest.description.zh).toContain('按提示词回答');
    expect(manifest.description.zh).toContain(RECIPE_TEXTS.billing.zh);
    expect(manifest.description.en).toContain(RECIPE_TEXTS.billing.en);
  });

  it('suggest_tasks 也触发扣点说明', () => {
    const pkg: RecipePackage = {
      ...validateTestPkg,
      abilities: [{ action: 'suggest_tasks', when: '测试', prompt: '提示词' }],
      record: { fields: [{ key: 'f1', label: '内容', type: 'text' }] },
    };
    const manifest = buildRecipeManifest('recipe-suggest', pkg);
    expect(manifest.description.zh).toContain(RECIPE_TEXTS.billing.zh);
  });

  it('只有内容池每日卡片不触发扣点', () => {
    const manifest = buildRecipeManifest('recipe-pool', poolDailyPkg);
    expect(manifest.description.zh).not.toContain(RECIPE_TEXTS.billing.zh);
  });

  it('模型写的每日卡片触发扣点', () => {
    const pkg: RecipePackage = {
      ...validateTestPkg,
      record: undefined,
      abilities: [],
      daily: { source: 'model', prompt: '写一句话' },
      page: { show: 'text', text: '说明' },
    };
    const manifest = buildRecipeManifest('recipe-daily-model', pkg);
    expect(manifest.description.zh).toContain(RECIPE_TEXTS.billing.zh);
  });
});

// ─── buildRecipeManifest: 其他字段 ────────────────────────────────────────────

describe('buildRecipeManifest: manifest 结构', () => {
  it('kind=recipe，singleLanguage=zh，needsAccount=false', () => {
    const manifest = buildRecipeManifest('recipe-water', poolDailyPkg);
    expect(manifest.kind).toBe('recipe');
    expect(manifest.singleLanguage).toBe('zh');
    expect(manifest.needsAccount).toBe(false);
  });

  it('hasDailyCard=true 当包有 daily', () => {
    const manifest = buildRecipeManifest('recipe-water', poolDailyPkg);
    expect(manifest.hasDailyCard).toBe(true);
  });

  it('hasDailyCard=false 当包无 daily', () => {
    const manifest = buildRecipeManifest('recipe-qa', askModelPkg);
    expect(manifest.hasDailyCard).toBe(false);
  });

  it('name/intro/icon.glyph 两个语言槽都填插件包里的同一份文字', () => {
    const manifest = buildRecipeManifest('recipe-water', poolDailyPkg);
    expect(manifest.name.zh).toBe('喝水打卡');
    expect(manifest.name.en).toBe('喝水打卡');
    expect(manifest.intro.zh).toBe('每天记录喝水次数');
    expect(manifest.intro.en).toBe('每天记录喝水次数');
    expect(manifest.icon.glyph.zh).toBe('水');
    expect(manifest.icon.glyph.en).toBe('水');
  });

  it('有记录本 → dataLocation = withRecord', () => {
    const manifest = buildRecipeManifest('recipe-water', poolDailyPkg);
    expect(manifest.dataLocation.zh).toBe(RECIPE_TEXTS.dataLocation.withRecord.zh);
  });

  it('无记录本 → dataLocation = noRecord', () => {
    const manifest = buildRecipeManifest('recipe-qa', askModelPkg);
    expect(manifest.dataLocation.zh).toBe(RECIPE_TEXTS.dataLocation.noRecord.zh);
  });

  it('有 suggest_tasks → cannotDo 有两项', () => {
    const pkg: RecipePackage = {
      ...validateTestPkg,
      record: { fields: [{ key: 'f1', label: '内容', type: 'text' }] },
      abilities: [{ action: 'suggest_tasks', when: '整理时', prompt: '提示词' }],
      page: { show: 'records' },
    };
    const manifest = buildRecipeManifest('recipe-s', pkg);
    expect(manifest.cannotDo).toHaveLength(2);
    expect(manifest.cannotDo[1].zh).toBe(RECIPE_TEXTS.cannotDo.noTaskWithoutAgreement.zh);
  });

  it('无 suggest_tasks → cannotDo 只有一项', () => {
    const manifest = buildRecipeManifest('recipe-water', poolDailyPkg);
    expect(manifest.cannotDo).toHaveLength(1);
  });
});

// ─── recipeCapabilityNames ─────────────────────────────────────────────────────

describe('recipeCapabilityNames', () => {
  it('不重复做法按做法名', () => {
    const pkg: RecipePackage = {
      ...poolDailyPkg,
      abilities: [
        { action: 'add_record', when: 'a' },
        { action: 'show_recent', when: 'b' },
      ],
    };
    expect(recipeCapabilityNames(pkg)).toEqual(['add_record', 'show_recent']);
  });

  it('同一做法第二次加 _2', () => {
    const pkg: RecipePackage = {
      ...poolDailyPkg,
      abilities: [
        { action: 'add_record', when: 'a' },
        { action: 'add_record', when: 'b' },
      ],
    };
    expect(recipeCapabilityNames(pkg)).toEqual(['add_record', 'add_record_2']);
  });

  it('同一做法第三次加 _3', () => {
    const pkg: RecipePackage = {
      ...poolDailyPkg,
      abilities: [
        { action: 'ask_model', when: 'a', prompt: 'p' },
        { action: 'ask_model', when: 'b', prompt: 'p' },
        { action: 'ask_model', when: 'c', prompt: 'p' },
      ],
    };
    expect(recipeCapabilityNames(pkg)).toEqual(['ask_model', 'ask_model_2', 'ask_model_3']);
  });
});

// ─── recipeCapabilityDescription ──────────────────────────────────────────────

describe('recipeCapabilityDescription', () => {
  it('zh: when + 冒号 + 固定说明', () => {
    const desc = recipeCapabilityDescription({ action: 'add_record', when: '用户说喝了水时' });
    expect(desc.zh).toBe('用户说喝了水时：把用户说的记进这个插件的记录本，字段按用户的话填');
  });

  it('en: when + colon + 固定说明', () => {
    const desc = recipeCapabilityDescription({ action: 'add_record', when: '用户说喝了水时' });
    expect(desc.en).toBe("用户说喝了水时: Saves what the user said into this plugin's record book, filling the fields from their words");
  });

  it('60 字 when 下所有做法描述 ≤ 200', () => {
    const longWhen = '字'.repeat(60);
    const actions: Array<RecipeAbility['action']> = ['add_record', 'show_recent', 'ask_model', 'suggest_tasks'];
    for (const action of actions) {
      const ability: RecipeAbility = action === 'ask_model' || action === 'suggest_tasks'
        ? { action, when: longWhen, prompt: '提示词' }
        : { action, when: longWhen };
      const desc = recipeCapabilityDescription(ability);
      expect(desc.zh.length, `${action} zh desc`).toBeLessThanOrEqual(200);
      expect(desc.en.length, `${action} en desc`).toBeLessThanOrEqual(200);
    }
  });
});

// ─── validateProviders: 生成的 manifest 通过 ──────────────────────────────────

describe('buildRecipeManifest 生成的 PluginManifest 通过 validateProviders', () => {
  it('buildRecipeManifest + capabilities 组成的 provider 通过 validateProviders（编号 u- 开头）', () => {
    const manifest = buildRecipeManifest('u-abc12345', validateTestPkg);
    const capabilities = recipeCapabilityNames(validateTestPkg).map((name, i) => ({
      name,
      description: recipeCapabilityDescription(validateTestPkg.abilities[i]),
      changesData: false,
      schema: z.object({}),
      invoke: async () => ({ result: {} }),
    }));
    const fakeProvider: PluginProvider = {
      manifest,
      capabilities,
      async getPage() { return {}; },
      async handleAction() { return {}; },
      async onUninstall() {},
    };
    expect(() => validateProviders([fakeProvider])).not.toThrow();
  });
});
