import { describe, expect, it } from 'vitest';
import { Action, blankAbility, blankField, copyDraft, Draft, Field, PurposeKind, readDraft, writeDraft } from './draft';
import { addTime, EVERY_DAY, issuesOf, purposeOf, remindDays, Step, stepForPath, stepsOf, toggleDay, turnRemind, WORKDAYS } from './flow';
import { draftOf, exampleOf, infoOf } from './fixtures';

// 手机 plugin_builder_flow_test.dart 的用例，逐条搬过来，名字也一样
const info = infoOf();
// 这一步的问题，写成「哪一处 问题」；还没填的前面加「还差」
const issues = (step: Step, draft: Draft, lang: 'zh' | 'en' = 'zh') => issuesOf(step, draft, info.limits, lang)
  .map((i) => `${i.missing ? '还差 ' : ''}${i.path} ${i.problem}${i.max === undefined ? '' : ` ${i.max}`}`);
const first = (d: Draft, change: Partial<Field>): Draft => ({ ...d, fields: d.fields.map((f, i) => (i ? f : { ...f, ...change })) });
const ability = (d: Draft, at: number, change: object): Draft => ({ ...d, abilities: d.abilities.map((a, i) => (i === at ? { ...a, ...change } : a)) });
const does = (action: Action) => ({ ...blankAbility(), action });

describe('每类用途有哪几步', () => {
  it('Scenario 只问这一类需要的：帮我写东西后面只有三步', () => {
    expect(stepsOf('write')).toEqual(['writeSetup', 'writeTalk', 'result']);
    expect(stepsOf('log')).toEqual(['logSetup', 'logTalk', 'logDaily', 'logRemind', 'result']);
    expect(stepsOf('daily')).toEqual(['dailySetup', 'dailyContent', 'result']);
    expect(stepsOf('inbox')).toEqual(['inboxSetup', 'result']);
    expect(stepsOf('remind')).toEqual(['remindSetup', 'remindTime', 'result']);
  });
});

describe('认出是哪类用途', () => {
  it('每个例子都能认回自己的用途，中英文都是', () => {
    for (const lang of ['zh', 'en'] as const) for (const p of infoOf(lang).purposes) for (const e of p.examples) expect(purposeOf(e.draft), `${lang} ${e.id}`).toBe(p.kind);
  });
  it('用这几步能改出来的样子也认得：不看一眼、让 AI 每天现写', () => {
    expect(purposeOf(draftOf('log', 'water', { daily: 'none' }))).toBe('log');
    expect(purposeOf(draftOf('daily', 'line', { daily: 'model', page: 'none' }))).toBe('daily');
  });
  it('记东西开了提醒还是记东西', () => expect(purposeOf(draftOf('log', 'weight', { remindOn: true }))).toBe('log'));
  it('Scenario 混着搭的认不出', () => {
    const inbox = draftOf('inbox', 'inbox'), water = draftOf('log', 'water'), report = draftOf('write', 'report'), line = draftOf('daily', 'line');
    const mixed: Record<string, Draft> = {
      记东西又每天有AI写的卡片: { ...water, daily: 'model' }, 记东西但点开是一段说明: { ...water, page: 'text' }, 记东西但只会记: { ...water, abilities: water.abilities.slice(0, 1) },
      帮我写东西又带上记过的: { ...ability(report, 0, { recentDays: 7 }), hasRecord: true }, 帮我写东西有两种写法: { ...report, abilities: [...report.abilities, does('ask_model')] },
      每天给我一条但点开什么都没有: { ...line, page: 'none' }, 每天给我一条又会写东西: { ...line, abilities: [does('ask_model')] },
      收集箱记的是数字: first(inbox, { type: 'number' }), 收集箱每天有卡片: { ...inbox, daily: 'records_summary' }, 收集箱整理时不带存着的: ability(inbox, 1, { recentDays: 0 }),
      周报加了提醒: { ...report, remindOn: true }, 每天给我一条加了提醒: { ...line, remindOn: true }, 收集箱加了提醒: { ...inbox, remindOn: true },
      到点叫我又有每天的卡片: draftOf('remind', 'walk', { daily: 'model' }), 到点叫我把提醒关了: draftOf('remind', 'walk', { remindOn: false }), 什么都没有: readDraft({}),
    };
    for (const [what, d] of Object.entries(mixed)) expect(purposeOf(d), what).toBeNull();
  });
});

describe('每一步的检查：没填的', () => {
  it('例子原样时每一步都没有问题', () => {
    const all: [PurposeKind, string][] = [['log', 'water'], ['log', 'weight'], ['log', 'spending'], ['log', 'checkin'], ['write', 'report'], ['write', 'email'],
      ['write', 'translate'], ['inbox', 'inbox'], ['log', 'after-work'], ['remind', 'walk'], ['remind', 'drink']];
    for (const [kind, id] of all) for (const step of [...stepsOf(kind), 'more'] as Step[]) expect(issues(step, draftOf(kind, id)), `${id} ${step}`).toEqual([]);
  });
  it('记东西：名字、要记的名字、两句话', () => {
    const d = draftOf('log', 'custom', { intro: '说一句，就记下' });
    expect(issues('logSetup', d)).toEqual(['还差 name name', '还差 record.fields.0.label fieldLabel']);
    expect(issues('logTalk', d)).toEqual(['还差 abilities.0.example talk', '还差 abilities.1.example talk']);
    expect(issues('logSetup', { ...d, fields: [], name: '俯卧撑' })).toEqual(['还差 record.fields fields']);
  });
  it('选项一个没写也算还差', () => expect(issues('logSetup', first(draftOf('log', 'water'), { type: 'choice' }))).toEqual(['还差 record.fields.0.options options']));
  it('每天给我一条：一条都没写；让 AI 写时没写要求', () => {
    expect(issues('dailyContent', draftOf('daily', 'line'))).toEqual(['还差 daily.pool pool']);
    expect(issues('dailyContent', draftOf('daily', 'line', { daily: 'model' }))).toEqual(['还差 daily.prompt prompt']);
  });
  it('帮我写东西：要求和怎么说', () => {
    const d = draftOf('write', 'own', { name: '翻译', intro: '翻译' });
    expect(issues('writeSetup', d)).toEqual(['还差 abilities.0.prompt prompt']);
    expect(issues('writeTalk', d)).toEqual(['还差 abilities.0.example talk']);
  });
  it('提醒：没选时间、没选哪几天、没写话；关着就不查', () => {
    const d = draftOf('log', 'weight', { remindOn: true, remindTimes: [], remindDays: [], remindText: ' ' });
    for (const step of ['logRemind', 'more'] as Step[]) expect(issues(step, d), step).toEqual(['还差 remind.times remindTime', '还差 remind.days remindDay', '还差 remind.text remindText']);
    expect(issues('logRemind', { ...d, remindOn: false })).toEqual([]);
  });
  it('到点叫我：名字和说的话在一步，时间在下一步', () => {
    const d = draftOf('remind', 'own', { intro: '到点叫你一声', remindTimes: [] });
    expect(issues('remindSetup', d)).toEqual(['还差 name name', '还差 remind.text remindText']);
    expect(issues('remindTime', d)).toEqual(['还差 remind.times remindTime']);
  });
  it('简介或图标清空了', () => expect(issues('logSetup', draftOf('log', 'water', { intro: ' ', glyph: '' }))).toEqual(['还差 icon.glyph glyph', '还差 intro intro']));
});

describe('每一步的检查：不对的', () => {
  it('Scenario 输入时提示超长：名字第 13 个字', () => expect(issues('logSetup', draftOf('log', 'water', { name: '一二三四五六七八九十一二三' }))).toEqual(['name tooLong 12']));
  it('超长：简介、要记的名字、单位、两句话、要求；首尾空格不算', () => {
    const d = first(draftOf('log', 'water', { name: '  喝水记录  ', intro: '字'.repeat(31) }), { label: '字'.repeat(9), unit: '一二三四五' });
    expect(issues('logSetup', d)).toEqual(['intro tooLong 30', 'record.fields.0.label tooLong 8', 'record.fields.0.unit tooLong 4']);
    expect(issues('logTalk', ability(d, 0, { example: '字'.repeat(31) }))).toEqual(['abilities.0.example tooLong 30']);
    expect(issues('writeSetup', ability(draftOf('write', 'report'), 0, { prompt: '字'.repeat(501) }))).toEqual(['abilities.0.prompt tooLong 500']);
  });
  it('英文插件的简介最多 80 个字符，图标是一到两个大写字母', () => {
    expect(issues('logSetup', draftOf('log', 'water', { intro: 'a'.repeat(80) }, 'en'), 'en')).toEqual([]);
    expect(issues('logSetup', draftOf('log', 'water', { intro: 'a'.repeat(81), glyph: 'w' }, 'en'), 'en')).toEqual(['icon.glyph glyph', 'intro tooLong 80']);
  });
  it('重名、数量超过上限', () => {
    const d = draftOf('log', 'spending');
    expect(issues('logSetup', { ...d, fields: d.fields.map((f, i) => (i === 2 ? { ...f, label: '金额' } : f)) })).toEqual(['record.fields.2.label duplicate']);
    expect(issues('logSetup', { ...d, fields: Array.from({ length: 7 }, (_, i) => ({ ...blankField(), label: `第${i}项` })) })).toEqual(['record.fields tooMany 6']);
  });
  it('选项：太少、太多、太长、重复', () => {
    const d = draftOf('log', 'spending');
    const withOptions = (options: string[]) => issues('logSetup', { ...d, fields: d.fields.map((f, i) => (i === 1 ? { ...f, options } : f)) });
    expect(withOptions(['吃饭'])).toEqual(['record.fields.1.options tooFewOptions 6']);
    expect(withOptions(Array.from({ length: 7 }, (_, i) => `${i}`))).toEqual(['record.fields.1.options tooManyOptions 6']);
    expect(withOptions(['吃饭', '一二三四五六七八九'])).toEqual(['record.fields.1.options optionTooLong 8']);
    expect(withOptions(['吃饭', '吃饭'])).toEqual(['record.fields.1.options optionDuplicate']);
  });
  it('提醒：话太长、时间太多', () => {
    const d = draftOf('remind', 'walk', { remindText: '字'.repeat(101), remindTimes: Array.from({ length: 7 }, (_, i) => `0${i}:00`) });
    expect(issues('remindSetup', d)).toEqual(['remind.text tooLong 100']);
    expect(issues('remindTime', d)).toEqual(['remind.times tooManyTimes 6']);
  });
  it('自己写的内容：太多条、某一条太长', () => {
    expect(issues('dailyContent', draftOf('daily', 'line', { pool: Array(101).fill('一条') }))).toEqual(['daily.pool tooManyLines 100']);
    expect(issues('dailyContent', draftOf('daily', 'line', { pool: ['第一条', '字'.repeat(201)] }))).toEqual(['daily.pool.1 lineTooLong 200']);
  });
});

describe('更多设置：全部都查', () => {
  it('名字、内容、要求、说明一起查，每条都指到那一处', () => {
    expect(issues('more', ability(draftOf('log', 'water', { name: '', daily: 'model', page: 'text' }), 0, { example: '' })))
      .toEqual(['还差 name name', '还差 abilities.0.example talk', '还差 daily.prompt prompt', '还差 page.text pageText']);
  });
  it('超长：每天现写的要求、点开看的说明、以前写过的「秘书什么时候用」', () => {
    const d = ability(draftOf('log', 'water', { daily: 'model', dailyPrompt: '字'.repeat(501), page: 'text', pageText: '字'.repeat(501) }), 1, { when: '字'.repeat(61) });
    expect(issues('more', d)).toEqual(['abilities.1.when tooLong 60', 'daily.prompt tooLong 500', 'page.text tooLong 500']);
  });
  it('以前写过「秘书什么时候用」的旧插件，没有例句也可以', () => {
    const d = ability(draftOf('log', 'water'), 1, { example: '', when: '用户问最近喝了多少水时' });
    expect([issues('more', d), issues('logTalk', d)]).toEqual([[], []]);
  });
  it('要用到记过的内容，却没有要记的', () => {
    expect(issues('more', draftOf('log', 'water', { hasRecord: false, fields: [] })))
      .toEqual(['还差 abilities.0.action saves', '还差 abilities.1.action saves', '还差 daily.source saves', '还差 page.show saves']);
  });
  it('帮我写东西点错「要记东西」、勾了带最近的、又改回不记：还认得出是帮我写', () => {
    expect(purposeOf(ability(draftOf('write', 'report'), 0, { recentDays: 7 }))).toBe('write');
  });
  it('点开看写好的内容，每天那张却不是写好的内容；三样都没有', () => {
    expect(issues('more', draftOf('daily', 'line', { daily: 'none' }))).toEqual(['page.show pagePool']);
    const empty: Draft = { ...readDraft({}), name: '空的', glyph: '空', intro: '空的' };
    expect(issues('more', empty)).toEqual(['还差 abilities nothing']);
    expect(issues('more', { ...copyDraft(empty), remindOn: true, remindTimes: ['09:00'], remindDays: [1], remindText: '喝水' }), '只有提醒也算一样').toEqual([]);
    expect(issues('more', { ...empty, abilities: Array.from({ length: 4 }, () => ({ ...blankAbility(), when: '随时' })), hasRecord: true, fields: [{ ...blankField(), label: '事' }] }))
      .toEqual(['abilities tooManyAbilities 3']);
  });
});

describe('有记录时', () => {
  it('原来的选项少了一个或改了：不对；只加没有问题；新加的项不管', () => {
    const recorded = [{ ...blankField(), key: 'f1', label: '花在哪', type: 'choice' as const, options: ['吃饭', '交通'] }];
    const check = (options: string[]) => issuesOf('logSetup', draftOf('log', 'water', { fields: [
      { ...recorded[0], options }, { ...blankField(), label: '和谁', type: 'choice', options: ['家人', '同事'] }] }), info.limits, 'zh', recorded).map((i) => `${i.path} ${i.problem}`);
    expect(check(['吃饭', '交通', '看病'])).toEqual([]);
    expect(check(['交通', '吃饭'])).toEqual([]);
    expect(check(['吃饭', '看病'])).toEqual(['record.fields.0.options optionLocked']);
  });
});

describe('按 path 找到能改的那一步', () => {
  it('Scenario 后端发现的问题能直接去改：名字回到填名字的那一步', () => {
    expect((['log', 'daily', 'write', 'inbox', 'remind'] as const).map((k) => stepForPath(k, 'name'))).toEqual(['logSetup', 'dailySetup', 'writeSetup', 'inboxSetup', 'remindSetup']);
    for (const path of ['intro', 'icon.glyph', 'icon.color']) expect(stepForPath('log', path)).toBe('logSetup');
  });
  it.each<[PurposeKind | null, string, Step | null]>([
    ['log', 'record.fields.0.label', 'logSetup'], ['log', 'abilities.1.example', 'logTalk'], ['write', 'abilities.0.prompt', 'writeSetup'], ['write', 'abilities.0.example', 'writeTalk'],
    ['daily', 'daily.pool.3', 'dailyContent'], ['daily', 'daily.prompt', 'dailyContent'], ['inbox', 'abilities.0.example', 'inboxSetup'],
    ['log', 'remind.text', 'logRemind'], ['log', 'remind.times', 'logRemind'], ['remind', 'remind.text', 'remindSetup'], ['remind', 'remind.days', 'remindTime'], ['write', 'remind.text', 'more'],
    ['inbox', 'record.fields.0.label', 'more'], ['log', 'abilities.0.when', 'more'], ['inbox', 'abilities.1.prompt', 'more'], ['daily', 'page.show', 'more'], [null, 'name', 'more'],
    ['log', 'plugins', null], ['log', '', 'more'],
  ])('%s 的 %s 去 %s', (kind, path, step) => expect(stepForPath(kind, path)).toBe(step));
});

it('时间按先后排、不重复；哪几天写成每天、工作日或者自己选', () => {
  let d = addTime(addTime(draftOf('remind', 'walk'), '09:30'), '15:00');
  expect(d.remindTimes).toEqual(['09:30', '10:00', '15:00']);
  d = toggleDay(toggleDay(d, 3), 7);
  expect(d.remindDays).toEqual([1, 2, 4, 5, 7]);
  expect([EVERY_DAY, WORKDAYS, [], [1, 3]].map(remindDays)).toEqual(['every', 'workdays', 'custom', 'custom']);
});

describe('第一次打开提醒先填好', () => {
  it('每天 21:00 和一句问话，给早就建好的体重插件加提醒也是；改过再关再开，改过的还在', () => {
    const d = turnRemind(draftOf('log', 'weight'), true, 'zh');
    expect(d).toMatchObject({ remindOn: true, remindTimes: ['21:00'], remindDays: EVERY_DAY, remindText: '今天体重多少？' });
    const mine = { ...d, remindTimes: ['22:00'], remindDays: [6], remindText: '称了吗？' };
    expect(turnRemind(turnRemind(mine, false, 'zh'), true, 'zh')).toEqual(mine);
  });
  it('问话用插件自己的语言写', () => expect(turnRemind(draftOf('log', 'weight', {}, 'en'), true, 'en').remindText).toBe('Weight today?'));
  it('例子自带的时间不动', () => {
    expect(turnRemind(turnRemind(draftOf('log', 'after-work'), false, 'zh'), true, 'zh')).toMatchObject({ remindTimes: ['17:30'], remindDays: WORKDAYS });
  });
  it('周报没有现成的问话，等用户写', () => expect(issues('more', turnRemind(draftOf('write', 'report'), true, 'zh'))).toEqual(['还差 remind.text remindText']));
});

it('不改原来那一份：每个改草稿的函数都给新的', () => {
  const d = Object.freeze(draftOf('log', 'weight'));
  const before = JSON.stringify(writeDraft(d));
  addTime(d, '09:00'); toggleDay(d, 1); turnRemind(d, true, 'zh');
  expect(JSON.stringify(writeDraft(d))).toBe(before);
  expect(exampleOf('log', 'weight').draft.remindTimes).toEqual([]);
});
