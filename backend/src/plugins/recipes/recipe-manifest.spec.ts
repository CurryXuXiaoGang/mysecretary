import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import {
  buildRecipeManifest, recipeCapabilityNames, recipeCapabilityDescription, storedCapabilityDescription, viewPlanDescription,
} from './recipe-manifest';
import { RECIPE_TEXTS } from './recipe-texts';
import { validateProviders } from '../plugin-registry';
import { RECIPE_COLORS, RECIPE_LIMITS } from './recipe-package';
import type { RecipePackage, RecipeAbility } from './recipe-package';
import type { PluginProvider } from '../plugin.types';
import { PUSHUPS } from '../testing/pushups';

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
  it('"它会"：有例句时', () => {
    expect(RECIPE_TEXTS.willDo.byExample).toEqual({
      add_record: { zh: '你说"{example}"，它就记一条', en: 'Say "{example}" and it saves a record' },
      show_recent: { zh: '你问"{example}"，它告诉你最近记了什么', en: 'Ask "{example}" and it tells you what you saved recently' },
      ask_model: { zh: '你说"{example}"，它按你的要求写', en: 'Say "{example}" and it writes what you asked for' },
      suggest_tasks: { zh: '你说"{example}"，它整理出几条任务，你同意后才建', en: 'Say "{example}" and it suggests tasks, created only after you agree' },
    });
  });

  it('"它会"：没有例句时，和每日卡片', () => {
    expect(RECIPE_TEXTS.willDo.byWhen).toEqual({
      add_record: { zh: '{when}：记一条', en: '{when}: saves a record' },
      show_recent: { zh: '{when}：告诉你最近记了什么', en: '{when}: tells you what you saved recently' },
      ask_model: { zh: '{when}：按你的要求写', en: '{when}: writes what you asked for' },
      suggest_tasks: { zh: '{when}：整理出几条任务，你同意后才建', en: '{when}: suggests tasks, created only after you agree' },
    });
    expect(RECIPE_TEXTS.willDo.daily).toEqual({
      zh: '每天第一次打开聊天时，给你一张卡片', en: 'Shows you a card the first time you open the chat each day',
    });
  });

  it('"它会"：练习计划两行', () => {
    expect(RECIPE_TEXTS.willDo.plan).toEqual([
      { zh: '你说"{start}"，它先给你看怎么排，你同意后才排进日程', en: 'Say "{start}" and it shows you the schedule first, added only after you agree' },
      { zh: '后面几周每晚接着排，还是那几天、那个时间', en: 'Every night it schedules the weeks ahead, same days and time' },
    ]);
  });

  it('"它碰不到"', () => {
    expect(RECIPE_TEXTS.cannotDo).toEqual({
      tasksAndChat: { zh: '你的任务和聊天记录', en: 'Your tasks and chat history' },
      chat: { zh: '你的聊天记录', en: 'Your chat history' },
      noTaskWithoutAgreement: { zh: '不经你同意不会建任何任务', en: 'It never creates a task without your agreement' },
    });
  });

  it('"数据存在哪"', () => {
    expect(RECIPE_TEXTS.dataLocation).toEqual({
      withPlan: {
        zh: '计划存在你的账号里，删除插件时一起删除；排好的练习是你自己的任务，会留着。',
        en: 'The plan is stored in your account and deleted along with the plugin. Scheduled practice is your own tasks and stays.',
      },
      withRecord: {
        zh: '你在这个插件里记下的内容存在你的账号里；删除插件时一起删除。',
        en: 'What you record in this plugin is stored in your account and deleted along with the plugin.',
      },
      noRecord: { zh: '这个插件不保存你的数据。', en: "This plugin doesn't store any of your data." },
    });
  });

  it('扣点说明', () => {
    expect(RECIPE_TEXTS.billing).toEqual({
      zh: '让 AI 写的内容按用量扣点，和聊天一样；记一条、看记录不扣点。',
      en: 'What AI writes is charged by usage, the same as chat. Saving and viewing records is free.',
    });
  });

  it('用户看得到的固定文字里没有内容池、提示词、记录本、插件页、模型这几个词（英文同样）', () => {
    const { willDo, cannotDo, dataLocation, billing } = RECIPE_TEXTS;
    const seen = JSON.stringify({ willDo, cannotDo, dataLocation, billing });
    expect(seen).not.toMatch(/内容池|提示词|记录本|插件页|模型|\bpools?\b|\bprompt|record book|plugin page|\bmodels?\b/i);
  });
});

// ─── Scenario: 生成"它会" ──────────────────────────────────────────────────────

describe('buildRecipeManifest: Scenario 生成"它会"', () => {
  it('"它会"两行：记一条（用例句写）+ 每日卡片；详细说明不含扣点文字', () => {
    const manifest = buildRecipeManifest('recipe-water', {
      ...poolDailyPkg, abilities: [{ ...addRecordAbility, example: '刚喝了两杯水' }],
    });
    expect(manifest.willDo).toEqual([
      { zh: '你说"刚喝了两杯水"，它就记一条', en: 'Say "刚喝了两杯水" and it saves a record' },
      { zh: '每天第一次打开聊天时，给你一张卡片', en: 'Shows you a card the first time you open the chat each day' },
    ]);
    expect(manifest.description.zh).not.toContain('扣点');
    expect(manifest.description.en).not.toContain('charged');
  });

  it('Scenario 没有例句的旧插件：用"什么时候用"写', () => {
    const manifest = buildRecipeManifest('recipe-water', poolDailyPkg);
    expect(manifest.willDo[0]).toEqual({ zh: '用户说喝了水时：记一条', en: '用户说喝了水时: saves a record' });
  });

  it('例句、"什么时候用"里带 $ 这类特殊字符时原样写出来', () => {
    const byWhen = buildRecipeManifest('recipe-water', {
      ...poolDailyPkg, abilities: [{ ...addRecordAbility, when: '用户说花了 $& 时' }],
    });
    expect(byWhen.willDo[0].zh).toBe('用户说花了 $& 时：记一条');
    const manifest = buildRecipeManifest('recipe-water', {
      ...poolDailyPkg, abilities: [{ ...addRecordAbility, example: "午饭花了 $& $' 35" }],
    });
    expect(manifest.willDo[0].zh).toBe(`你说"午饭花了 $& $' 35"，它就记一条`);
  });
});

// ─── 到点提醒 ─────────────────────────────────────────────────────────────────

describe('buildRecipeManifest: 到点提醒', () => {
  const everyDay = { times: ['21:00'], days: [1, 2, 3, 4, 5, 6, 7], text: '今天体重多少？' };
  const remindOnly: RecipePackage = {
    version: 1, language: 'zh', name: '起来走走', icon: { glyph: '起', color: RECIPE_COLORS[2] }, intro: '到点叫你一声',
    abilities: [], remind: { times: ['10:00', '15:00'], days: [1, 2, 3, 4, 5], text: '起来走走' },
  };

  it('Scenario 写明几点提醒："它会"最后一行；登记内容带上提醒，App 按它安排通知', () => {
    const manifest = buildRecipeManifest('u-weight01', { ...poolDailyPkg, remind: everyDay });
    expect(manifest.willDo).toHaveLength(3);
    expect(manifest.willDo[2]).toEqual({ zh: '每天 21:00 手机提醒你："今天体重多少？"', en: 'Your phone reminds you every day at 21:00: "今天体重多少？"' });
    expect(manifest.reminder).toEqual(everyDay);
  });

  it('Scenario 工作日提醒两次', () => {
    expect(buildRecipeManifest('u-walk0001', remindOnly).willDo).toEqual([
      { zh: '工作日 10:00、15:00 手机提醒你："起来走走"', en: 'Your phone reminds you on weekdays at 10:00 and 15:00: "起来走走"' },
    ]);
  });

  it('没有提醒的登记内容里没有这一项', () => {
    expect(buildRecipeManifest('u-water001', poolDailyPkg).reminder).toBeUndefined();
  });

  it('只有提醒的插件通过登记检查，不给秘书增加能力', () => {
    const provider = { manifest: buildRecipeManifest('u-walk0001', remindOnly), capabilities: [] } as unknown as PluginProvider;
    expect(() => validateProviders([provider])).not.toThrow();
    expect(recipeCapabilityNames(remindOnly)).toEqual([]);
  });
});

// ─── 练习计划 ─────────────────────────────────────────────────────────────────

describe('buildRecipeManifest: 练习计划', () => {
  const record = { fields: [{ key: 'f1', label: '个数', type: 'number' as const }] };
  const remind = { times: ['21:00'], days: [1, 2, 3, 4, 5, 6, 7], text: '今天练了吗？' };

  it('Scenario 练习计划写成两行："它会"只有这两行；碰不到的是聊天记录，不经同意不建任务；说明里没有扣点', () => {
    const manifest = buildRecipeManifest('u-pushups1', PUSHUPS);
    expect(manifest.willDo).toEqual([
      { zh: '你说"开始练俯卧撑"，它先给你看怎么排，你同意后才排进日程', en: 'Say "开始练俯卧撑" and it shows you the schedule first, added only after you agree' },
      { zh: '后面几周每晚接着排，还是那几天、那个时间', en: 'Every night it schedules the weeks ahead, same days and time' },
    ]);
    expect(manifest.cannotDo).toEqual([
      { zh: '你的聊天记录', en: 'Your chat history' }, { zh: '不经你同意不会建任何任务', en: 'It never creates a task without your agreement' },
    ]);
    expect(manifest.dataLocation).toEqual({
      zh: '计划存在你的账号里，删除插件时一起删除；排好的练习是你自己的任务，会留着。',
      en: 'The plan is stored in your account and deleted along with the plugin. Scheduled practice is your own tasks and stays.',
    });
    expect(manifest.description).toEqual({ zh: '一共 12 周，每周 3 次', en: '一共 12 周，每周 3 次' });
  });

  it('还有别的积木时：计划的两行排在最前；数据存在哪先写计划，再写记下的内容', () => {
    const manifest = buildRecipeManifest('u-pushups1', {
      ...PUSHUPS, record, remind, daily: { source: 'records_summary' },
      abilities: [{ action: 'add_record', when: '用户说做了几个时', example: '今天做了 12 个' }, { action: 'suggest_tasks', when: '用户说整理时', prompt: '整理' }],
    });
    expect(manifest.willDo.map(x => x.zh)).toEqual([
      '你说"开始练俯卧撑"，它先给你看怎么排，你同意后才排进日程', '后面几周每晚接着排，还是那几天、那个时间',
      '你说"今天做了 12 个"，它就记一条', '用户说整理时：整理出几条任务，你同意后才建', '每天第一次打开聊天时，给你一张卡片', '每天 21:00 手机提醒你："今天练了吗？"',
    ]);
    expect(manifest.cannotDo.map(x => x.zh)).toEqual(['你的聊天记录', '不经你同意不会建任何任务']);
    expect(manifest.dataLocation).toEqual({
      zh: '计划存在你的账号里，删除插件时一起删除；排好的练习是你自己的任务，会留着。你在这个插件里记下的内容存在你的账号里；删除插件时一起删除。',
      en: 'The plan is stored in your account and deleted along with the plugin. Scheduled practice is your own tasks and stays. What you record in this plugin is stored in your account and deleted along with the plugin.',
    });
    expect(manifest.description.zh).toContain('扣点');
  });

  it('Scenario 只有计划的插件算方案：类别是 plan；多了任何一样别的，类别还是 recipe。都标明有计划', () => {
    const kindOf = (extra: Partial<RecipePackage>) => {
      const { kind, hasPlan } = buildRecipeManifest('u-pushups1', { ...PUSHUPS, ...extra });
      return { kind, hasPlan };
    };
    expect(kindOf({})).toEqual({ kind: 'plan', hasPlan: true });
    const more: Array<Partial<RecipePackage>> = [
      { record }, { remind }, { page: { show: 'text', text: '说明' } }, { daily: { source: 'model', prompt: '写一句' } }, { abilities: [{ action: 'ask_model', when: '用户问时', prompt: '回答' }] },
    ];
    for (const extra of more) expect(kindOf(extra), Object.keys(extra)[0]).toEqual({ kind: 'recipe', hasPlan: true });
    expect(kindOf({ plan: undefined, remind })).toEqual({ kind: 'recipe', hasPlan: false });
  });

  it('有练习计划的：登记内容带着开始时说的那句，没有计划的没有这一项', () => {
    expect(buildRecipeManifest('u-pushups1', PUSHUPS).planStart).toBe('开始练俯卧撑');
    expect(buildRecipeManifest('u-pushups1', { ...PUSHUPS, plan: undefined })).not.toHaveProperty('planStart');
  });

  it('开始的话里带 $ 这类特殊字符时原样写出来', () => {
    const plan = { ...PUSHUPS.plan!, start: "练 $& $' 吧" };
    expect(buildRecipeManifest('u-pushups1', { ...PUSHUPS, plan }).willDo[0].zh).toBe(`你说"练 $& $' 吧"，它先给你看怎么排，你同意后才排进日程`);
  });
});

// ─── Scenario: 用到模型时写明扣点 ────────────────────────────────────────────

describe('buildRecipeManifest: Scenario 用到模型时写明扣点', () => {
  it('让模型写：扣点说明在简介后面另起一段', () => {
    const manifest = buildRecipeManifest('recipe-qa', askModelPkg);
    expect(manifest.description.zh).toBe('按提示词回答\n\n让 AI 写的内容按用量扣点，和聊天一样；记一条、看记录不扣点。');
    expect(manifest.description.en).toBe('按提示词回答\n\nWhat AI writes is charged by usage, the same as chat. Saving and viewing records is free.');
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
  const pkgWith = (...abilities: RecipeAbility[]): RecipePackage => ({ ...validateTestPkg, abilities });

  it('"什么时候用" + 冒号 + 固定说明，中英文各一份', () => {
    const pkg = pkgWith(addRecordAbility);
    const desc = recipeCapabilityDescription(pkg, pkg.abilities[0]);
    expect(desc.zh).toBe('用户说喝了水时：把用户说的记进这个插件的记录本，字段按用户的话填');
    expect(desc.en).toBe("用户说喝了水时: Saves what the user said into this plugin's record book, filling the fields from their words");
  });

  it('"看最近"：能画图的写明会附图、要看走势时也用它；只记文字和选项的照旧', () => {
    const recent: RecipeAbility = { action: 'show_recent', when: '用户问最近记了什么时' };
    const describeWith = (...types: Array<'text' | 'number' | 'boolean' | 'choice'>) => recipeCapabilityDescription({
      ...pkgWith(recent),
      record: { fields: types.map((type, i) => ({ key: `f${i + 1}`, label: `第${i + 1}项`, type, ...(type === 'choice' ? { options: ['甲', '乙'] } : {}) })) },
    }, recent);
    const withChart = {
      zh: '用户问最近记了什么时：查这个插件记录本里最近几天的记录，有数可画时回复下方附走势图；用户要看变化、看走势、要图时也用它',
      en: "用户问最近记了什么时: Looks up this plugin's recent records; if any can be charted, a chart appears below the reply. Also use it when asked for a trend or chart",
    };
    expect(describeWith('text', 'number')).toEqual(withChart);
    expect(describeWith('boolean')).toEqual(withChart);
    expect(describeWith('text', 'choice')).toEqual({
      zh: '用户问最近记了什么时：查这个插件记录本里最近几天的记录',
      en: "用户问最近记了什么时: Looks up this plugin's records from the last few days",
    });
  });

  it('同时有"建议任务"时，"记一条"写明只存下来、不建任务；别的做法不变', () => {
    const suggest: RecipeAbility = { action: 'suggest_tasks', when: '用户说整理时', prompt: '整理' };
    const inbox = pkgWith(addRecordAbility, suggest);
    const saved = recipeCapabilityDescription(inbox, addRecordAbility);
    expect(saved.zh).toBe('用户说喝了水时：把用户说的记进这个插件的记录本，字段按用户的话填；这时只存下来，不要建任务');
    expect(saved.en).toBe("用户说喝了水时: Saves what the user said into this plugin's record book, filling its fields. Only save it here; don't create a task");
    expect(recipeCapabilityDescription(inbox, suggest)).toEqual(recipeCapabilityDescription(pkgWith(suggest), suggest));
  });

  it('例句和"什么时候用"都取最长时，中英文能力说明都不超过 200 个字符；英文固定说明不超过 138 个', () => {
    const longest = { when: '字'.repeat(RECIPE_LIMITS.when), example: '字'.repeat(RECIPE_LIMITS.example) };
    const inbox = pkgWith({ action: 'add_record', ...longest }, { action: 'suggest_tasks', ...longest, prompt: '整理' });
    const other = pkgWith({ action: 'add_record', ...longest }, { action: 'show_recent', ...longest }, { action: 'ask_model', ...longest, prompt: '写' });
    for (const pkg of [inbox, other]) {
      for (const ability of pkg.abilities) {
        const desc = recipeCapabilityDescription(pkg, ability);
        expect(desc.zh.length, `${ability.action} zh`).toBeLessThanOrEqual(200);
        expect(desc.en.length, `${ability.action} en`).toBeLessThanOrEqual(200);
      }
    }
    for (const [action, text] of Object.entries(RECIPE_TEXTS.capability)) {
      expect(text.en.length, action).toBeLessThanOrEqual(138);
    }
  });

  it('建议任务带着存着的内容时，说明写明会自动带上，免得秘书又列一遍当材料交进来', () => {
    const suggest = (recentDays?: number) => recipeCapabilityDescription(poolDailyPkg, {
      action: 'suggest_tasks', when: '用户说整理一下时', prompt: '整理成任务', ...(recentDays ? { recentDays } : {}),
    });
    expect(suggest(31).zh).toContain('存着的会自动带上');
    expect(suggest(31).en).toContain('included automatically');
    expect(suggest().zh).toContain('把材料交给这个插件');
  });

  it('拿走几条的说明：用户明说要删的都能删，只是别因为建了任务就把历史记录拿走', () => {
    const { zh, en } = storedCapabilityDescription(poolDailyPkg, 'remove_records');
    expect(zh).toContain('用户明说要删掉的');
    expect(zh).toContain('别因为建了任务就拿走运动、花销这类要留着看的记录');
    expect(en).toContain('any the user asks to delete');
  });

  it('自动多的两项能力的说明写着插件名，名字最长时也不超过 200 个字符', () => {
    const named = { ...validateTestPkg, name: '名'.repeat(RECIPE_LIMITS.name) };
    for (const name of ['list_records', 'remove_records'] as const) {
      const desc = storedCapabilityDescription(named, name);
      for (const text of [desc.zh, desc.en]) {
        expect(text).toContain(`"${named.name}"`);
        expect(text.length, name).toBeLessThanOrEqual(200);
      }
    }
  });
});

describe('viewPlanDescription：看计划的说明', () => {
  it('开始的那句话只用来认是哪份计划：问练什么、怎么练才用它看，要开始练直接用 preview_plan', () => {
    expect(viewPlanDescription('开始练俯卧撑')).toEqual({
      zh: '开始时说"开始练俯卧撑"的那份计划：用户问练什么、怎么练时用它看内容。要开始练直接用 preview_plan，不用先看',
      en: 'For the plan the user starts with "开始练俯卧撑": use it when they ask what to practice or how. To start, go straight to preview_plan; no need to look here first',
    });
  });

  it('开始的话取最长时，中英文都不超过 200 个字符', () => {
    const { zh, en } = viewPlanDescription('字'.repeat(RECIPE_LIMITS.example));
    expect(zh.length).toBeLessThanOrEqual(200);
    expect(en.length).toBeLessThanOrEqual(200);
  });
});

// ─── validateProviders: 生成的 manifest 通过 ──────────────────────────────────

describe('buildRecipeManifest 生成的 PluginManifest 通过 validateProviders', () => {
  it('buildRecipeManifest + capabilities 组成的 provider 通过 validateProviders（编号 u- 开头）', () => {
    const manifest = buildRecipeManifest('u-abc12345', validateTestPkg);
    const capabilities = recipeCapabilityNames(validateTestPkg).map((name, i) => ({
      name,
      description: recipeCapabilityDescription(validateTestPkg, validateTestPkg.abilities[i]),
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
