import { describe, expect, it } from 'vitest';
import { recipePurposes, type RecipePurpose } from './recipe-purposes';
import { checkRecipePackage, RECIPE_COLORS } from './recipe-package';
import { PUSHUPS } from '../testing/pushups';
import type { Language } from '../../i18n/language';

const LANGUAGES: Language[] = ['zh', 'en'];
const purpose = (id: string, language: Language = 'zh'): RecipePurpose => recipePurposes(language).find(p => p.id === id)!;
const example = (purposeId: string, id: string, language: Language = 'zh') => purpose(purposeId, language).examples.find(e => e.id === id)!;

describe('recipePurposes：六类用途', () => {
  it('顺序、名字和说明与规格一致', () => {
    expect(recipePurposes('zh').map(p => [p.id, p.title, p.description])).toEqual([
      ['log', '记东西，回头看', '你说"刚喝了两杯水"，它记下来；想看时告诉你这周一共喝了多少'],
      ['daily', '每天给我一条', '每天打开聊天，先看到一句你喜欢的话'],
      ['write', '帮我写东西', '你说这周干了什么，它按你定的格式写成周报'],
      ['inbox', '先存着，回头再安排', '想到一件事，说一句先存着；有空了让秘书一起排进日程'],
      ['remind', '到点叫我', '到了时间手机响一声"起来走走"，只叫一声，不用回'],
      ['practice', '按周练习', '说一句想练什么，AI 起草几个星期的计划，你改好以后排进日程'],
    ]);
  });

  it('每类一种颜色，图标上的字合规（名字里取不出字时用它）', () => {
    for (const language of LANGUAGES) {
      const purposes = recipePurposes(language);
      expect(new Set(purposes.map(p => p.color)).size).toBe(6);
      for (const p of purposes) {
        expect(RECIPE_COLORS).toContain(p.color);
        expect(p.glyph).toMatch(language === 'zh' ? /^[一-鿿]$/ : /^[A-Z]{1,2}$/);
      }
    }
  });

  it('两种语言的用途和例子一一对应', () => {
    const shape = (language: Language) => recipePurposes(language).map(p => [p.id, p.color, p.examples.map(e => [
      e.id, e.draft.icon.color, e.draft.record?.fields.map(f => [f.type, f.agg]), e.draft.abilities.map(a => [a.action, a.recentDays]),
      e.draft.daily?.source, e.draft.page, e.draft.remind?.times, e.draft.remind?.days, e.ask !== undefined,
    ])]);
    expect(shape('en')).toEqual(shape('zh'));
  });
});

describe('recipePurposes：例子与规格一致', () => {
  it('例子的编号、图标上的字和一句话简介', () => {
    const rows = (language: Language) => recipePurposes(language).flatMap(p => p.examples.map(e => [e.id, e.draft.icon.glyph, e.draft.intro]));
    const written = '按你的要求写，写好直接用';
    expect(rows('zh')).toEqual([
      ['water', '水', '喝水，说一句就记下'], ['weight', '重', '体重，说一句就记下'], ['spending', '账', '花了多少，说一句就记下'],
      ['checkin', '卡', '打卡，说一句就记下'], ['after-work', '下', '一天三句，说一次就记下'], ['custom', '记', ''],
      ['line', '句', '每天给你一条'],
      ['report', '周', written], ['email', '邮', written], ['translate', '译', written], ['own', '写', ''],
      ['inbox', '收', '先存着，有空再安排'],
      ['walk', '起', '到点叫你一声'], ['drink', '喝', '到点叫你一声'], ['own', '叫', ''],
      ['pushups', '练', ''], ['running', '练', ''], ['words', '练', ''], ['own', '练', ''],
    ]);
  });

  it('记东西：喝水、体重、记账、打卡、下班三问、自己定', () => {
    const rows = purpose('log').examples.map(({ label, draft }) => ({
      label, name: draft.name, fields: draft.record!.fields, say: draft.abilities.map(a => [a.action, a.example]),
      daily: draft.daily, page: draft.page,
    }));
    const says = (add: string, recent: string) => [['add_record', add], ['show_recent', recent]];
    const summary = { source: 'records_summary' };
    const page = { show: 'records' };
    expect(rows).toEqual([
      { label: '喝水', name: '喝水记录', fields: [{ label: '杯数', type: 'number', unit: '杯', agg: 'sum' }], say: says('刚喝了两杯水', '这周喝了多少水'), daily: summary, page },
      { label: '体重', name: '体重记录', fields: [{ label: '体重', type: 'number', unit: '公斤', agg: 'latest' }], say: says('今天早上 62.5 公斤', '最近体重怎么样'), daily: undefined, page },
      { label: '记账', name: '记账本', fields: [
        { label: '金额', type: 'number', unit: '元', agg: 'sum' },
        { label: '花在哪', type: 'choice', options: ['吃饭', '交通', '购物', '其他'] },
        { label: '备注', type: 'text' },
      ], say: says('午饭花了 35 块', '这周花了多少钱'), daily: summary, page },
      { label: '打卡', name: '打卡本', fields: [{ label: '完成', type: 'boolean' }, { label: '备注', type: 'text' }], say: says('今天的打卡完成了', '最近打卡怎么样'), daily: summary, page },
      { label: '下班三问', name: '下班三问', fields: ['满意的事', '卡住的地方', '明天先做'].map(label => ({ label, type: 'text' })),
        say: says('登录页上线了；测试环境老是挂；明天先写周报', '最近下班三问写了什么'), daily: undefined, page },
      { label: '自己定', name: '', fields: [{ label: '', type: 'text' }], say: says('', ''), daily: summary, page },
    ]);
  });

  it('记东西的提醒：现成的例子各带一句到点问的话，默认不开；只有"下班三问"一开始就有提醒', () => {
    expect(purpose('log').examples.map(e => [e.id, e.ask])).toEqual([
      ['water', '今天喝了几杯水？'], ['weight', '今天体重多少？'], ['spending', '今天花了多少钱？'], ['checkin', '今天打卡了吗？'],
      ['after-work', undefined], ['custom', undefined],
    ]);
    expect(purpose('log').examples.filter(e => e.draft.remind).map(e => [e.id, e.draft.remind])).toEqual([
      ['after-work', { times: ['17:30'], days: [1, 2, 3, 4, 5], text: '今天最满意的一件事？\n卡在哪了？\n明天先做什么？' }],
    ]);
  });

  it('到点叫我：起来走走、喝口水、自己写；只有提醒，不记东西，秘书不多出能力', () => {
    const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7];
    expect(purpose('remind').examples.map(({ label, draft }) => [label, draft.name, draft.remind])).toEqual([
      ['起来走走', '起来走走', { times: ['10:00', '15:00'], days: [1, 2, 3, 4, 5], text: '坐了好久，起来走走' }],
      ['喝口水', '喝口水', { times: ['09:00', '11:00', '14:00', '16:00', '20:00'], days: EVERY_DAY, text: '喝口水，歇一下眼睛' }],
      ['自己写', '', { times: ['09:00'], days: EVERY_DAY, text: '' }],
    ]);
    for (const language of LANGUAGES) {
      for (const { draft } of purpose('remind', language).examples) {
        expect([draft.abilities, draft.record, draft.daily, draft.page]).toEqual([[], undefined, undefined, undefined]);
      }
    }
  });

  it('帮我写东西：周报、回邮件、翻译、自己写；前三个有一段试写用的内容', () => {
    expect(purpose('write').examples.map(({ label, draft }) => [label, draft.name, draft.abilities[0].prompt, draft.abilities[0].example])).toEqual([
      ['周报', '周报助手', '写成三段：本周完成、遇到的问题、下周计划。语气正式，300 字以内。', '帮我把这周写成周报'],
      ['回邮件', '邮件助手', '按我说的意思写一封回信，语气礼貌、简短，开头称呼对方，结尾不用署名。', '帮我回一封邮件'],
      ['翻译', '翻译助手', '把我给的内容翻译成英文，自然、口语化，只给译文。', '帮我翻译成英文'],
      ['自己写', '', '', ''],
    ]);
    expect(example('write', 'report').sample).toBe('改了登录页，修了两个 bug，和产品对了下周需求');
    expect(example('write', 'translate', 'en').draft.abilities[0]).toMatchObject({
      example: 'Translate this to English',
      prompt: 'Translate what I give you into English, natural and conversational. Give only the translation.',
    });
    for (const language of LANGUAGES) {
      expect(purpose('write', language).examples.map(e => e.sample !== '')).toEqual([true, true, true, false]);
      for (const { draft } of purpose('write', language).examples) {
        expect([draft.abilities.length, draft.record, draft.daily, draft.page]).toEqual([1, undefined, undefined, undefined]);
      }
    }
  });

  it('每天给我一条：每日一句，自己写好一批，按顺序，插件页全部列出', () => {
    expect(purpose('daily').examples.map(e => e.draft)).toEqual([{
      name: '每日一句', intro: '每天给你一条', icon: { glyph: '句', color: purpose('daily').color },
      abilities: [], daily: { source: 'pool', pool: [], order: 'sequential' }, page: { show: 'pool' },
    }]);
  });

  it('先存着：收集箱，一个文字字段，记一条和建议任务（带上还存着的）', () => {
    const { draft } = example('inbox', 'inbox');
    expect(draft.name).toBe('收集箱');
    expect(draft.record).toEqual({ fields: [{ label: '内容', type: 'text' }] });
    expect(draft.abilities.map(a => [a.action, a.example])).toEqual([
      ['add_record', '先记下来：周五前交报销单'], ['suggest_tasks', '把收集箱整理一下'],
    ]);
    expect(draft.abilities[1].recentDays).toBeGreaterThan(0);
    expect(draft.page).toEqual({ show: 'records' });
    expect(draft.daily).toBeUndefined();
  });

  it('按周练习：每个例子只有一句想练什么；名字、简介和计划起草好才有，草稿里不带', () => {
    expect(purpose('practice').examples.map(e => [e.label, e.sample])).toEqual([
      ['俯卧撑', '12 周练好俯卧撑。现在一次只能做 5 个，每周能练 3 次，每次 20 分钟'],
      ['跑步', '8 周能连续跑 5 公里。现在跑 1 公里就喘，每周能跑 3 次，每次 40 分钟'],
      ['背单词', '10 周背完四级词汇。现在认识一半左右，每周能背 5 次，每次 30 分钟'],
      ['自己写', ''],
    ]);
    expect(purpose('practice', 'en').examples.map(e => [e.label, e.sample])).toEqual([
      ['Push-ups', 'Get good at push-ups in 12 weeks. I can do 5 in a row now and can train 3 times a week, 20 minutes each'],
      ['Running', "Run 5 km without stopping in 8 weeks. I'm out of breath after 1 km now and can run 3 times a week, 40 minutes each"],
      ['Vocabulary', 'Learn the 1,000 most common Spanish words in 10 weeks. I know about half already and can study 5 times a week, 30 minutes each'],
      ['My own', ''],
    ]);
    for (const language of LANGUAGES) {
      const { glyph, color, examples } = purpose('practice', language);
      for (const { draft } of examples) expect(draft).toEqual({ name: '', intro: '', icon: { glyph, color }, abilities: [] });
    }
  });
});

describe('recipePurposes：例子拿来就能用', () => {
  const issuesOf = (draft: object, language: Language) => checkRecipePackage(draft, language, language).issues?.map(i => i.path) ?? [];

  it.each(LANGUAGES)('%s：除了"自己定""自己写"，一个字不改就通过插件包检查（每天给我一条补上内容、按周练习起草好以后）', language => {
    const { name, intro, plan } = PUSHUPS;
    for (const p of recipePurposes(language)) {
      for (const { id, draft } of p.examples) {
        const filled = p.id === 'daily' ? { ...draft, daily: { source: 'pool', pool: ['先完成，再完美'], order: 'sequential' } }
          : p.id === 'practice' ? { ...draft, name, intro, plan } : draft;
        if (id !== 'custom' && id !== 'own') expect(issuesOf(filled, language), `${language} ${id}`).toEqual([]);
      }
    }
  });

  it.each(LANGUAGES)('%s：现成的例子加上它那句问话做提醒，也通过检查', language => {
    for (const { id, ask, draft } of purpose('log', language).examples.filter(e => e.ask)) {
      expect(issuesOf({ ...draft, remind: { times: ['21:00'], days: [1, 2, 3, 4, 5, 6, 7], text: ask } }, language), `${language} ${id}`).toEqual([]);
    }
  });

  it.each(LANGUAGES)('%s："自己定""自己写"只差空着的那几处', language => {
    expect(issuesOf(example('log', 'custom', language).draft, language))
      .toEqual(['name', 'intro', 'record.fields.0.label', 'abilities.0.example', 'abilities.1.example']);
    expect(issuesOf(example('write', 'own', language).draft, language)).toEqual(['name', 'intro', 'abilities.0.example', 'abilities.0.prompt']);
    expect(issuesOf(example('remind', 'own', language).draft, language)).toEqual(['name', 'intro', 'remind.text']);
    // 最后那个空的位置：还没有计划，等于一样都没选
    expect(issuesOf(example('practice', 'own', language).draft, language)).toEqual(['name', 'intro', '']);
  });

  it('用大白话：中文没有内容池、提示词、记录本、插件页、模型，英文没有 pool、prompt、record book、plugin page、model', () => {
    const texts = (language: Language) => recipePurposes(language).flatMap(p => [p.title, p.description, ...p.examples.flatMap(e => [
      e.label, e.sample, e.ask ?? '', e.draft.remind?.text ?? '', e.draft.name, e.draft.intro, ...e.draft.abilities.flatMap(a => [a.example, a.prompt ?? '']),
    ])]).join('\n');
    expect(texts('zh')).not.toMatch(/内容池|提示词|记录本|插件页|模型/);
    expect(texts('en')).not.toMatch(/\bpools?\b|\bprompt|record book|plugin page|\bmodels?\b/i);
    expect(texts('en')).not.toMatch(/[一-鿿]/);
  });
});
