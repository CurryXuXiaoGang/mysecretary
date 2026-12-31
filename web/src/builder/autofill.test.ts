import { describe, expect, it } from 'vitest';
import { applyAuto, planReplaced, startAuto } from './autofill';
import { blankAbility, blankPractice, blankStage, Draft, Field, Plan, PurposeKind, readPlan, startExample, writeDraft } from './draft';
import { draftOf, exampleOf, infoOf, pushupPlan } from './fixtures';
import { addPlan, EVERY_DAY, issuesOf, stepsOf, turnRemind } from './flow';

// 手机 plugin_builder_flow_test.dart「能代填的先代填」，逐条搬过来，名字也一样
const issues = (step: Parameters<typeof issuesOf>[0], d: Draft, lang: 'zh' | 'en' = 'zh') => issuesOf(step, d, infoOf(lang).limits, lang).map((i) => `${i.path} ${i.problem}`);
const purpose = (kind: PurposeKind, lang: 'zh' | 'en' = 'zh') => infoOf(lang).purposes.find((p) => p.kind === kind)!;
// 从例子开始填，每改一次就代填一遍
function filler(kind: PurposeKind, id: string, lang: 'zh' | 'en' = 'zh', from = startExample(exampleOf(kind, id, lang))) {
  let state = applyAuto(from, startAuto(purpose(kind, lang), lang, startExample(exampleOf(kind, id, lang))));
  const edit = (change: Partial<Draft> | ((d: Draft) => Draft)) => {
    state = applyAuto(typeof change === 'function' ? change(state.draft) : { ...state.draft, ...change }, state.auto);
    return state.draft;
  };
  return { get draft() { return state.draft; }, edit, item: (change: Partial<Field>) => edit((d) => ({ ...d, fields: d.fields.map((f, i) => (i ? f : { ...f, ...change })) })) };
}
const examples = (d: Draft) => d.abilities.map((a) => a.example);

it('Scenario 给体重开提醒：例子的问话先放好，还没开就不发', () => {
  const { draft } = filler('log', 'weight');
  expect([draft.remindOn, draft.remindText, 'remind' in writeDraft(draft)]).toEqual([false, '今天体重多少？', false]);
  expect(writeDraft(turnRemind(draft, true, 'zh')).remind).toEqual({ times: ['21:00'], days: EVERY_DAY, text: '今天体重多少？' });
});
it('Scenario 提醒的话跟着第一项变：自己改过之后不再变', () => {
  const f = filler('log', 'custom');
  expect(f.item({ label: '个数', type: 'number' }).remindText).toBe('今天个数多少？');
  expect(f.item({ label: '俯卧撑', type: 'number' }).remindText).toBe('今天俯卧撑多少？');
  expect(f.item({ label: '早起', type: 'boolean' }).remindText).toBe('今天早起了吗？');
  f.edit({ name: '心情本' });
  expect(f.item({ label: '心情', type: 'text' }).remindText).toBe('该记心情本了，说一句就行');
  f.edit({ remindText: '起了没？' });
  expect(f.item({ label: '起床', type: 'boolean' }).remindText).toBe('起了没？');
});
it('例子写好的问话和说法一样，一直留着', () => {
  for (const [id, text] of [['water', '今天喝了几杯水？'], ['after-work', '今天最满意的一件事？\n卡在哪了？\n明天先做什么？']]) {
    const f = filler('log', id);
    f.edit({ name: '我的本子' });
    expect(f.item({ label: '别的' }).remindText).toBe(text);
  }
});
it('到点叫我：简介写好，说的话等用户写；没有名字时图标用「叫」', () => {
  expect(filler('remind', 'own').draft).toMatchObject({ glyph: '叫', intro: '到点叫你一声', remindText: '' });
});
it('Scenario 只写了名字和一项：图标、简介、两句话都写好，每一步都没有问题', () => {
  const f = filler('log', 'custom');
  expect([f.draft.glyph, f.draft.intro, ...examples(f.draft)], '名字和要记的都没写时，两句话先空着').toEqual(['记', '说一句，就记下', '', '']);
  f.edit({ name: '俯卧撑' });
  const d = f.item({ label: '个数', type: 'number', unit: '个' });
  expect([d.glyph, d.intro, ...examples(d)]).toEqual(['俯', '说一句，就记下个数', '记一下个数 10个', '最近俯卧撑怎么样']);
  for (const step of stepsOf('log')) expect(issues(step, d), step).toEqual([]);
});
it('「是/否」的提示照着填，替用户写好的话是通顺的', () => expect(examples(filler('log', 'custom').item({ label: '早起', type: 'boolean' }))[0]).toBe('记一下，早起了'));
it('「记的时候」按第一项的类型写', () => {
  const say = (change: Partial<Field>) => examples(filler('log', 'custom').item({ label: '打卡', ...change }))[0];
  expect([say({ type: 'text' }), say({ type: 'boolean' }), say({ type: 'choice', options: ['早上', '晚上'] }), say({ type: 'number' })])
    .toEqual(['记一下打卡', '记一下，打卡了', '记一下打卡：早上', '记一下打卡 10']);
});
it('英文插件用英文写，图标取第一个字母', () => {
  const f = filler('log', 'custom', 'en');
  f.edit({ name: 'push-ups' });
  const d = f.item({ label: 'Reps', type: 'number' });
  expect([d.glyph, d.intro, ...examples(d)]).toEqual(['P', 'Say it and your Reps is saved', 'Log Reps: 10', "How's push-ups lately?"]);
});
it('Scenario 改过的不再自动变：图标改成「撑」，再改名字也不动；清空了也算改过', () => {
  const f = filler('log', 'custom');
  f.edit({ name: '俯卧撑' });
  expect(examples(f.item({ label: '个数' }))[0]).toBe('记一下个数');
  f.edit((d) => ({ ...d, glyph: '撑', abilities: d.abilities.map((a, i) => (i ? a : { ...a, example: '' })) }));
  f.edit({ name: '仰卧起坐' });
  const d = f.item({ label: '次数' });
  expect([d.glyph, ...examples(d)], '没碰过的还跟着变').toEqual(['撑', '', '最近仰卧起坐怎么样']);
});
it('「更多设置」里删掉一项、换了做法：不出错，剩下的那句照样跟着变', () => {
  const f = filler('log', 'custom');
  f.edit((d) => ({ ...d, name: '俯卧撑', abilities: d.abilities.slice(1) }));
  expect(examples(f.draft)).toEqual(['最近俯卧撑怎么样']);
  f.edit((d) => ({ ...d, abilities: [{ ...d.abilities[0], action: 'ask_model' }] }));
  expect(examples(f.edit({ name: '仰卧起坐' })), '换成让 AI 写之后不再替他写').toEqual(['最近俯卧撑怎么样']);
  expect(f.edit({ name: '跑步', abilities: [] }).abilities).toEqual([]);
  expect(examples(f.edit({ abilities: [{ ...blankAbility(), action: 'show_recent' }] })), '再加回来的也不管').toEqual(['']);
});
it('例子自带的图标和简介：名字和第一项没改时先不动，改了就照新内容写；说法一直留着', () => {
  const f = filler('log', 'water');
  const look = () => [f.draft.glyph, f.draft.intro];
  f.item({ unit: '毫升' });
  expect(look()).toEqual(['水', '喝水，说一句就记下']);
  f.edit({ name: '俯卧撑' });
  f.item({ label: '个数' });
  expect(look(), '不能还写着喝水').toEqual(['俯', '说一句，就记下个数']);
  expect(examples(f.draft)[0]).toBe('刚喝了两杯水');
  expect(f.edit({ name: '' }).glyph, '名字里没有字时用这一类自己的字').toBe('记');
  f.edit({ name: '喝水记录' });
  f.item({ label: '杯数' });
  expect(look(), '改回来还是原来的').toEqual(['水', '喝水，说一句就记下']);
  f.edit({ intro: '多喝水，少生病' });
  expect(f.edit({ name: '喝水本' }).intro, '自己写过的不动').toBe('多喝水，少生病');
});
it('例子的简介以后端给的为准：每一类没改过内容时都不换成网页里那句', () => {
  for (const p of infoOf().purposes) {
    const example = { ...startExample(p.examples[0]), intro: '后端新写的一句' };
    expect(applyAuto(example, startAuto(p, 'zh', example)).draft.intro, p.kind).toBe('后端新写的一句');
  }
});
it('每天给我一条：换成让 AI 写，简介跟着换；换回来也换回来', () => {
  const f = filler('daily', 'line');
  expect(f.edit({ daily: 'model' }).intro).toBe('每天由 AI 写一条');
  expect(f.edit({ daily: 'pool' }).intro).toBe('每天给你一条');
});
describe('能代填的先代填：按周练习', () => {
  // 点了一个例子，还没有计划；own 是点了「自己写」，drafted 是 AI 起草好了一份
  function planner(lang: 'zh' | 'en' = 'zh') {
    const example = startExample(exampleOf('practice', 'own', lang));
    let state = applyAuto(example, startAuto(purpose('practice', lang), lang, example));
    const to = (next: typeof state) => { state = next; return state.draft; };
    const edit = (change: Partial<Draft>) => to(applyAuto({ ...state.draft, ...change }, state.auto));
    return {
      get draft() { return state.draft; }, edit, rename: (name: string) => edit({ name }).plan!.start,
      plan: (change: (p: Plan) => Partial<Plan>) => edit({ plan: { ...state.draft.plan!, ...change(state.draft.plan!) } }),
      own: () => to(planReplaced(addPlan(state.draft, lang), state.auto, false)),
      drafted: (name: string, start: string) => to(planReplaced({ ...state.draft, name, plan: { ...readPlan(pushupPlan), start } }, state.auto, true)),
    };
  }
  it('还没有计划：图标用「练」，简介和说法先空着', () => expect(planner().draft).toMatchObject({ glyph: '练', intro: '', plan: null }));
  it('Scenario 开始的那句话已经写好：自己写的跟着名字变，自己改过（包括清空）之后不再变', () => {
    for (const mine of ['练起来', '']) {
      const f = planner();
      expect(f.own().plan!.start, '还没有名字，先空着').toBe('');
      expect([f.rename('引体'), f.rename('引体向上 ')]).toEqual(['开始练引体', '开始练引体向上']);
      f.plan(() => ({ start: mine }));
      expect(f.rename('俯卧撑')).toBe(mine);
    }
  });
  it('Scenario 自己写：名字「练字」，说法是「开始练字」，不多写一个「练」', () => {
    const f = planner();
    f.own();
    expect(f.rename('练字')).toBe('开始练字');
    const d = f.plan(({ stages: [s] }) => ({ stages: [{ ...s, name: '基本笔画', outcome: '横平竖直', practices: [{ ...s.practices[0], title: '临帖一页' }] }] }));
    for (const step of stepsOf('practice')) expect(issues(step, d), step).toEqual([]);
  });
  it('AI 起草的用它给的说法，改名字也不动；正好和我们会写的一样，也不动', () => {
    const f = planner();
    f.drafted('背单词', '开始背单词');
    expect(f.rename('背四级单词')).toBe('开始背单词');
    const mine = planner();
    mine.own();
    mine.rename('俯卧撑');
    mine.drafted('俯卧撑', '开始练俯卧撑');
    expect(mine.rename('俯卧撑进阶')).toBe('开始练俯卧撑');
  });
  it('图标跟着名字；简介按段算：Scenario 改短一段，周数跟着变；各段次数不同写成 3–4', () => {
    const f = planner();
    expect(f.drafted('俯卧撑', '开始练俯卧撑')).toMatchObject({ glyph: '俯', intro: '一共 12 周，每周 3 次' });
    const stage = (at: number, change: object) => f.plan(({ stages }) => ({ stages: stages.map((s, i) => (i === at ? { ...s, ...change } : s)) })).intro;
    const times = (...all: number[]) => ({ practices: all.map((timesPerWeek) => ({ ...blankPractice(), timesPerWeek })) });
    expect(stage(0, { weeks: 2 })).toBe('一共 10 周，每周 3 次');
    expect(stage(1, times(4))).toBe('一共 10 周，每周 3–4 次');
    expect(stage(2, times(3, 2)), '一段里几项加起来算').toBe('一共 10 周，每周 3–5 次');
    f.edit({ intro: '练就完了' });
    expect(stage(0, { weeks: 4 }), '自己写过的不动').toBe('练就完了');
  });
  it('英文插件用英文写', () => {
    const f = planner('en');
    f.own();
    expect([f.rename('guitar'), f.draft.glyph, f.draft.intro]).toEqual(['Start guitar', 'G', '4 weeks, 3× a week']);
  });
  it('代填的都不超过上限：名字最长、一共 52 周', () => {
    for (const lang of ['zh', 'en'] as const) {
      const f = planner(lang);
      f.own();
      f.edit({ name: (lang === 'zh' ? '字' : 'n').repeat(12) });
      const d = f.plan(() => ({ stages: [12, 12, 12, 12, 4].map((weeks) => ({ ...blankStage(), weeks, name: '1', outcome: '1', practices: [{ ...blankPractice(), title: '1', timesPerWeek: weeks / 2 + 1 }] })) }));
      expect([d.intro, issues('planStages', d, lang)]).toEqual([lang === 'zh' ? '一共 52 周，每周 3–7 次' : '52 weeks, 3–7× a week', []]);
    }
  });
  it('在「更多设置」里去掉计划不出错；再加一份空的，说法按名字先写好一次', () => {
    const f = planner();
    f.drafted('俯卧撑', '练起来');
    expect(f.edit({ plan: null }).intro).toBe('');
    expect(f.edit(addPlan(f.draft, 'zh'))).toMatchObject({ intro: '一共 4 周，每周 3 次', plan: { start: '开始练俯卧撑', stages: [{ name: '' }] } });
  });
  it('去掉计划又放回同一份：说法还归我们管的，接着跟着名字变；自己改过的还是不动', () => {
    for (const [mine, then] of [['开始练引体', '开始练引体向上'], ['练起来', '练起来']]) {
      const f = planner();
      f.own();
      f.rename('引体');
      const { plan } = f.plan(() => ({ start: mine }));
      f.edit({ plan: null });
      f.edit({ plan });
      expect(f.rename('引体向上'), mine).toBe(then);
    }
  });
});
describe('代填的都不超过上限', () => {
  it('自己写：简介按用途写一句；中文取最长', () => {
    expect(filler('write', 'own').draft.intro).toBe('按你的要求写，写好直接用');
    const f = filler('log', 'custom');
    f.edit({ name: '字'.repeat(12) });
    const d = f.item({ label: '字'.repeat(8), type: 'choice', options: ['选'.repeat(8), '二'] });
    for (const step of stepsOf('log')) expect(issues(step, d), step).toEqual([]);
  });
  it('英文取最长', () => {
    const f = filler('log', 'custom', 'en');
    f.edit({ name: 'n'.repeat(12) });
    const d = turnRemind(f.item({ label: 'L'.repeat(8), type: 'choice', options: ['o'.repeat(8), 'p'] }), true, 'en');
    for (const step of ['logTalk', 'logSetup', 'logRemind'] as const) expect(issues(step, d, 'en'), step).toEqual([]);
  });
});
it('状态能存成文字再读回来，接着代填；改过的那一处还是不动', () => {
  const start = startAuto(purpose('log'), 'zh', startExample(exampleOf('log', 'custom')));
  const first = applyAuto(draftOf('log', 'custom', { name: '俯卧撑' }), start);
  const saved = JSON.parse(JSON.stringify(applyAuto({ ...first.draft, intro: '练胸' }, first.auto)));
  expect(applyAuto({ ...saved.draft, name: '跑步' }, saved.auto).draft).toMatchObject({ glyph: '跑', intro: '练胸' });
});
