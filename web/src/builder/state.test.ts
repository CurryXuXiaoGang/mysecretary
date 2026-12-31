import { describe, expect, it } from 'vitest';
import { Draft, Plan, PlanStage, readDraft, readPlan, writeDraft } from './draft';
import { infoOf, pushupPlan } from './fixtures';
import { addPlan } from './flow';
import { Act, atEntry, editing, issuesNow, isDirty, packageOf, progressOf, reduce, startNew, State, stepFor, triedFor } from './state';

const info = infoOf();
const run = (s: State, ...acts: Act[]) => acts.reduce((x, a) => reduce(x, a, info), s);
const purpose = (kind: string) => info.purposes.find((p) => p.kind === kind)!;
const pick = (kind: string): Act => ({ type: 'choose', purpose: purpose(kind) });
const edit = (change: (d: Draft) => Draft): Act => ({ type: 'edit', change });
const name = (value: string) => edit((d) => ({ ...d, name: value }));
const next: Act = { type: 'next' }, back: Act = { type: 'back' };
const at = (s: State) => s.step;

describe('一步一步走', () => {
  it.each([['log', 6], ['daily', 4], ['write', 4], ['inbox', 3], ['remind', 4], ['practice', 4]] as const)('%s 一共 %d 步，走到头再一步步退回第一步，填过的都在', (kind, total) => {
    const plan: Act[] = kind === 'practice' ? [{ type: 'ownPlan' }, back] : []; // 有了计划才有第 3 步
    let s = run(startNew('zh'), pick(kind), ...plan, name('我的'));
    expect(progressOf(s)).toEqual([2, total]);
    for (let i = 3; i <= total; i++) { s = run(s, next); expect(progressOf(s)).toEqual([i, total]); }
    expect(at(s)).toBe('result');
    for (let i = total - 1; i >= 2; i--) s = run(s, back);
    expect([progressOf(s), atEntry(s)]).toEqual([[2, total], false]);
    s = run(s, back);
    expect([at(s), atEntry(s), progressOf(s)]).toEqual([null, true, null]);
    expect(run(s, pick(kind)).works[s.exampleId].draft.name).toBe('我的');
  });
  it('再选同一类，停在上次那个例子；选另一类从头开始，再选回来也从头', () => {
    const s = run(startNew('zh'), pick('log'), { type: 'example', id: 'weight' }, name('称重'), back, pick('log'));
    expect([s.exampleId, s.works.weight.draft.name]).toEqual(['weight', '称重']);
    const other = run(s, back, pick('write'), back, pick('log'));
    expect([other.exampleId, other.works.water.draft.name, 'weight' in other.works]).toEqual(['water', '喝水记录', false]);
  });
  it('在例子之间切换，各自改过的都还在', () => {
    const s = run(startNew('zh'), pick('write'), name('我的周报'), { type: 'example', id: 'translate' }, name('我的翻译'), { type: 'example', id: 'report' });
    expect([s.works.report.draft.name, s.works.translate.draft.name]).toEqual(['我的周报', '我的翻译']);
  });
  it('改名字，没碰过的图标和问的那句跟着变', () => {
    const s = run(startNew('zh'), pick('log'), { type: 'example', id: 'custom' }, name('俯卧撑'));
    expect(s.works.custom.draft).toMatchObject({ glyph: '俯' });
    expect(s.works.custom.draft.abilities[1].example).toBe('最近俯卧撑怎么样');
  });
});

describe('更多设置和混着搭', () => {
  const result = () => run(startNew('zh'), pick('log'), next, next, next, next);
  it('从最后一步点进去，返回和「改好了」都回最后一步', () => {
    const more = run(result(), { type: 'more' });
    expect([at(more), progressOf(more), atEntry(more)]).toEqual(['more', null, false]);
    expect([at(run(more, back)), at(run(more, next))]).toEqual(['result', 'result']);
  });
  it('Scenario 混着搭：没有步数了，最后一步的上一步回到更多设置；改回来又有', () => {
    const mixed = run(result(), { type: 'more' }, edit((d) => ({ ...d, daily: 'model', dailyPrompt: '写一句' })), next);
    expect([at(mixed), progressOf(mixed), at(run(mixed, back)), at(run(mixed, back, back))]).toEqual(['result', null, 'more', null]);
    expect(progressOf(run(mixed, { type: 'more' }, edit((d) => ({ ...d, daily: 'records_summary' })), next))).toEqual([6, 6]);
  });
  it.each([['log', '新建'], ['log', '编辑'], ['daily', '编辑'], ['write', '编辑'], ['inbox', '编辑'], ['remind', '编辑'], ['practice', '新建'], ['practice', '编辑']] as const)('%s，%s：在更多设置里改成混着搭、又改回来，返回去最后一步，不会掉回「选用途」', (kind, how) => {
    const plan = kind === 'practice' ? readPlan(pushupPlan) : null;
    const begin = how === '新建' ? run(startNew('zh'), pick(kind)) : editing('u-1', { language: 'zh', ...writeDraft({ ...purpose(kind).examples[0].draft, plan }) }, false, 'zh', info);
    const entry = begin.step, last = Array.from({ length: 6 }).reduce<State>((x) => (at(x) === 'result' ? x : run(x, next)), begin);
    const { daily, dailyPrompt, page } = last.works[last.exampleId].draft;
    const mix = edit((d) => ({ ...d, daily: d.daily === 'model' ? 'records_summary' : 'model', dailyPrompt: '写一句' }));
    const more = run(last, { type: 'more' }, mix, next, back, edit((d) => ({ ...d, daily, dailyPrompt, page })));
    expect(at(more)).toBe('more');
    let s = run(more, back);
    expect([at(s), progressOf(s)]).toEqual(['result', progressOf(last)]);
    for (let i = 0; i < 6 && !atEntry(s) && at(s) !== entry; i++) s = run(s, back);
    expect(at(s)).toBe(entry);
  });
  it('「去改」到能改的那一步；进了更多设置的，返回回最后一步', () => {
    const s = result();
    expect([stepFor(s, 'name'), stepFor(s, 'plugins')]).toEqual(['logSetup', null]);
    expect(at(run(s, { type: 'fix', path: 'name' }))).toBe('logSetup');
    const more = run(s, { type: 'fix', path: 'abilities.0.when' });
    expect([at(more), at(run(more, back))]).toEqual(['more', 'result']);
  });
});

describe('编辑', () => {
  const pkg = (change: object = {}) => ({ version: 1, language: 'zh', ...writeDraft(infoOf().purposes[0].examples[1].draft), ...change });
  const recorded = { ...pkg(), record: { fields: [{ key: 'f1', label: '体重', type: 'number', unit: '公斤', agg: 'latest' }] } };
  const open = (p: object = recorded, hasRecords = true) => editing('u-1', p, hasRecords, 'en', info);
  it('Scenario 按用途打开：从第 2 步开始，在这一步返回就离开；插件的语言不跟界面', () => {
    const s = open();
    expect([at(s), atEntry(s), s.lang, progressOf(s)]).toEqual(['logSetup', true, 'zh', [2, 6]]);
    expect(atEntry(run(s, next))).toBe(false);
  });
  it('Scenario 混着搭过的插件：直接打开更多设置，返回就离开', () => {
    const s = open({ ...recorded, daily: { source: 'model', prompt: '写一句' } });
    expect([at(s), atEntry(s), at(run(s, next)), atEntry(run(s, next))]).toEqual(['more', true, 'result', false]);
  });
  it('语言认不出来的按界面的；改名字图标不跟着变', () => {
    expect(open(pkg({ language: 'fr' })).lang).toBe('en');
    expect(run(open(), name('跑步')).works[''].draft.glyph).toBe('重');
  });
  it('发出去的：什么都不改和取回来的一样，带着插件自己的语言', () => {
    const { version, ...rest } = recorded;
    expect(version).toBe(1);
    expect(packageOf(open())).toEqual(rest);
  });
  it('有记录的选项不能删；没有记录的随便改', () => {
    const choice = { ...recorded, record: { fields: [{ key: 'f1', label: '花在哪', type: 'choice', options: ['吃饭', '交通'] }] } };
    const drop = edit((d) => ({ ...d, fields: d.fields.map((f) => ({ ...f, options: ['吃饭', '看病'] })) }));
    expect(issuesNow(run(open(choice), drop), info).map((i) => i.problem)).toEqual(['optionLocked']);
    expect(issuesNow(run(open(choice, false), drop), info)).toEqual([]);
  });

  const when = { ...recorded, abilities: [{ action: 'add_record', when: '用户说称了体重时', example: '62.5' }, { action: 'show_recent', example: '最近' }] };
  const first = (s: State) => writeDraft(s.works[''].draft).abilities as Record<string, unknown>[];
  it('以前写过的「秘书什么时候用」：没碰的原样发；改了说法就不带；改回来又有', () => {
    const say = (text: string): Act => ({ type: 'say', index: 0, text });
    expect(first(open(when))[0].when).toBe('用户说称了体重时');
    expect(first(run(open(when), say('称了 62.5')))[0]).not.toHaveProperty('when');
    expect(first(run(open(when), say('称了 62.5'), say('62.5')))[0].when).toBe('用户说称了体重时');
  });
  it('换了做法又换回来：带几天、什么时候用都还是原来的；换成整理成任务默认带上存着的', () => {
    const p = { ...recorded, abilities: [{ action: 'ask_model', when: '要写时', example: '写一下', prompt: '写三句', recentDays: 14 }] };
    const does = (action: 'ask_model' | 'suggest_tasks' | 'add_record'): Act => ({ type: 'does', index: 0, action });
    expect(first(run(open(p), does('suggest_tasks')))[0]).toMatchObject({ recentDays: 31 });
    expect(first(run(open(p), does('add_record')))[0]).not.toHaveProperty('recentDays');
    expect(first(run(open(p), does('add_record'), does('ask_model')))[0]).toMatchObject({ recentDays: 14, when: '要写时' });
  });
});

// 手机 plugin_builder_provider_test.dart「按周练习」里不用发请求的几条，名字也一样；发请求、断开的在页面的测试里
describe('按周练习', () => {
  const start = (...acts: Act[]) => run(startNew('zh'), pick('practice'), ...acts);
  const now = (s: State) => s.works[s.exampleId];
  const says = (s: State) => now(s).draft.plan?.start;
  const problems = (s: State) => issuesNow(s, info).map((i) => i.problem);
  const example = (id: string): Act => ({ type: 'example', id });
  const wish = (text: string): Act => ({ type: 'material', text });
  const own: Act = { type: 'ownPlan' }, more: Act = { type: 'more' };
  const drafted = (exampleId = 'pushups', plan: { name: string; start: string; stages: object[] } = { name: '俯卧撑', ...pushupPlan }): Act => ({ type: 'drafted', exampleId, plan });
  const failed = (exampleId = 'pushups'): Act => ({ type: 'drafted', exampleId, reason: '点数不够' });
  const plan = (change: (p: Plan) => Partial<Plan>) => edit((d) => ({ ...d, plan: { ...d.plan!, ...change(d.plan!) } }));
  const stage = (i: number, change: Partial<PlanStage>) => plan(({ stages }) => ({ stages: stages.map((x, at) => (at === i ? { ...x, ...change } : x)) }));
  const noPlan = edit((d) => ({ ...d, plan: null })), addBack = edit((d) => addPlan(d, 'zh'));

  it('选了按周练习，先问想练什么：例子的话已经填好，还没有计划就不能往下走', () => {
    const s = start();
    expect([at(s), progressOf(s), s.exampleId, now(s).material, problems(s)]).toEqual(['planWish', [2, 4], 'pushups', '12 周练好俯卧撑。现在一次只能做 5 个，每周能练 3 次，每次 20 分钟', ['planMissing']]);
  });
  it('Scenario 一句话起草：写好就进第 3 步，名字、每一段和说法都填好', () => {
    const s = start(drafted());
    expect([at(s), progressOf(s), s.visit, now(s).byAi, problems(s)]).toEqual(['planStages', [3, 4], start().visit + 1, true, []]);
    expect(now(s).draft).toMatchObject({ name: '俯卧撑', glyph: '俯', color: '#DB2777', intro: '一共 12 周，每周 3 次', plan: pushupPlan });
  });
  it('Scenario 按周练习一共四步：起草好什么都不改，一路点到最后一步；那段话不跟着存', () => {
    const s = start(wish('练胸'), drafted(), next);
    expect([at(s), progressOf(s), now(s).material]).toEqual(['result', [4, 4], '练胸']);
    expect(packageOf(s)).toEqual({ language: 'zh', name: '俯卧撑', icon: { glyph: '俯', color: '#DB2777' }, intro: '一共 12 周，每周 3 次', abilities: [], plan: pushupPlan });
  });
  it('Scenario 没起草出来：说明原因，写的那段话还在，能再试；改了那段话、起草好了、改成自己写了，就不再显示原因', () => {
    const s = start(wish('跑 5 公里'), failed());
    expect([at(s), now(s).draftError, now(s).material, now(s).draft.plan]).toEqual(['planWish', '点数不够', '跑 5 公里', null]);
    for (const then of [wish('跑 10 公里'), drafted(), own]) expect(now(run(s, then)).draftError, then.type).toBeUndefined();
  });
  it('Scenario 已经有一份再起草：没起草出来时原来那份不动；写好的把名字、说法、每一段整个换掉', () => {
    const mine = start(drafted(), name('俯卧撑计划'), plan(({ stages }) => ({ start: '开练', stages: stages.slice(1) })), back);
    expect([at(mine), problems(mine)], '有计划了，不起草也能往下走').toEqual(['planWish', []]);
    const lost = run(mine, failed());
    expect([at(lost), now(lost).draft, now(lost).byAi]).toEqual(['planWish', now(mine).draft, true]);
    const run5k = { name: '跑步', start: '开始跑步', stages: [{ name: '热身', weeks: 2, outcome: '不喘', practices: [{ title: '慢跑', timesPerWeek: 2, minutes: 30 }] }] };
    const s = run(lost, drafted('pushups', run5k));
    expect([at(s), writeDraft(now(s).draft)]).toMatchObject(['planStages', { name: '跑步', icon: { glyph: '跑' }, intro: '一共 2 周，每周 2 次', plan: { start: '开始跑步', stages: run5k.stages } }]);
    const looks = { glyph: '撑', color: '#059669', intro: '练胸' };
    expect(now(run(mine, edit((d) => ({ ...d, ...looks })), drafted('pushups', run5k))).draft, '自己改过的图标、颜色和简介不动').toMatchObject({ name: '跑步', ...looks });
  });
  it('起草到一半退回第一步，再选按周练习：那段话还在，也没有原因', () => {
    const s = start(wish('跑 5 公里'), back, pick('practice'));
    expect([at(s), now(s).material, now(s).draftError]).toEqual(['planWish', '跑 5 公里', undefined]);
  });
  it('写的时候换去看别的例子：写好的放在点的那个例子上，不把人带走；各个例子的话和计划都留着', () => {
    const there = start(example('running'), wish('跑 10 公里'), drafted());
    expect([at(there), there.exampleId, now(there).draft.plan]).toEqual(['planWish', 'running', null]);
    const s = run(there, example('pushups'));
    expect([at(s), now(s).draft.name, now(s).draft.intro, now(s).byAi, problems(s)]).toEqual(['planWish', '俯卧撑', '一共 12 周，每周 3 次', true, []]);
    expect(now(run(s, example('running')))).toMatchObject({ material: '跑 10 公里', draft: { name: '' } });
  });
  it('写的时候换去看别的例子：没起草出来的原因也在点的那个例子上', () => {
    const s = start(example('running'), failed());
    expect([now(s).draftError, now(run(s, example('pushups'))).draftError]).toEqual([undefined, '点数不够']);
  });
  it('等结果的时候换了用途：晚到的计划不出错，也不会放进别的用途里', () => {
    const s = start(example('own'), back, pick('write'), example('own')); // 两类都有叫 own 的例子
    for (const late of [drafted('own'), drafted('pushups'), failed('own')]) expect(run(s, late)).toBe(s);
  });
  it('Scenario 自己写：不用 AI，第 3 步里只有空的一段；写了名字，说法就好了；一路点到最后一步', () => {
    const s = start(own);
    expect([at(s), progressOf(s), now(s).byAi, now(s).draft.plan!.stages.map((x) => [x.name, x.practices.length])]).toEqual(['planStages', [3, 4], false, [['', 1]]]);
    const done = run(s, name('练字'), plan(({ stages: [x] }) => ({ stages: [{ ...x, name: '基本笔画', outcome: '横平竖直', practices: [{ ...x.practices[0], title: '临帖一页' }] }] })));
    expect([says(done), problems(done), at(run(done, next))]).toEqual(['开始练字', [], 'result']);
    expect([says(run(done, name('写字'))), says(start(drafted(), name('写字')))], '自己写的跟着名字变，起草时给的不变').toEqual(['开始练写字', '开始练俯卧撑']);
  });
  it('Scenario 改到一半刷新：还在第 3 步，改过的每一段都在；自己写的说法接着跟着名字变', () => {
    const refresh = (s: State): State => JSON.parse(JSON.stringify(s));
    const s = refresh(start(drafted(), plan(({ stages }) => ({ stages: stages.map((x, i) => (i === 1 ? { ...x, practices: [{ ...x.practices[0], timesPerWeek: 4 }] } : x)) }))));
    expect([at(s), now(s).draft.plan!.stages.map((x) => x.practices[0].timesPerWeek), now(s).draft.intro]).toEqual(['planStages', [3, 4, 3], '一共 12 周，每周 3–4 次']);
    expect(says(run(refresh(start(own, name('引体'))), name('引体向上')))).toBe('开始练引体向上');
  });
  it('新建时在「更多设置」里去掉计划：再往回是「想练什么」，不会停在没有计划可改的那一步', () => {
    const last = start(drafted(), next, more, noPlan, back), s = run(last, back);
    expect([at(last), progressOf(last), stepFor(last, 'name')]).toEqual(['result', [4, 4], 'more']);
    expect([at(s), progressOf(s), problems(s)]).toEqual(['planWish', [2, 4], ['planMissing']]);
    const mine = run(s, own);
    expect([at(mine), now(mine).byAi, says(mine)], '名字还是刚才那个').toEqual(['planStages', false, '开始练俯卧撑']);
    expect(says(run(mine, name('俯卧撑进阶')))).toBe('开始练俯卧撑进阶');
  });
  it('在「更多设置」里换成自己写的一份：不再说是 AI 写的', () => expect(now(start(drafted(), next, more, noPlan, addBack)).byAi).toBe(false));
  it('Scenario 点错了不要这份计划：没离开这一页又放回去，什么都和去掉之前一样，AI 写的仍算 AI 写的；刷新过也一样', () => {
    const filled = plan(({ stages: [x] }) => ({ stages: [{ ...x, name: '入门', outcome: '拉 1 个', practices: [{ ...x.practices[0], title: '悬垂' }] }] }));
    const putBack = (s: State) => run(s, edit((d) => ({ ...d, plan: s.removed! })));
    for (const before of [start(drafted(), stage(1, { weeks: 2 }), next, more), start(own, name('引体'), filled, next, more)]) {
      const gone = run(before, noPlan);
      expect([now(gone).draft.plan, now(gone).draft.intro]).toEqual([null, '']);
      for (const s of [putBack(gone), putBack(JSON.parse(JSON.stringify(gone)))]) expect(now(s)).toEqual(now(before));
    }
    const mine = putBack(run(start(own, name('引体'), filled, next, more), noPlan));
    expect([now(mine).byAi, says(run(mine, name('引体向上')))], '自己写的那份，说法接着跟着名字变').toEqual([false, '开始练引体向上']);
  });
  it('去掉计划以后离开过「更多设置」：不再留着，再加就是新的一份，算自己写的', () => {
    const s = run(start(drafted(), next, more, noPlan), back, more);
    expect(s.removed).toBeUndefined();
    expect(now(run(s, addBack)).byAi).toBe(false);
  });

  const pkg = { version: 1, language: 'zh', name: '俯卧撑', icon: { glyph: '俯', color: '#DB2777' }, intro: '一共 12 周，每周 3 次', abilities: [], plan: pushupPlan };
  const open = (change: object = {}) => editing('u-1', { ...pkg, ...change }, false, 'en', info);
  it('编辑只有计划的插件：从改计划那一步开始，3/4、4/4，在这一步返回就离开；不说是 AI 写的', () => {
    const s = open(), last = run(s, next);
    expect([at(s), progressOf(s), atEntry(s), !now(s).byAi, problems(s)]).toEqual(['planStages', [3, 4], true, true, []]);
    expect([at(last), progressOf(last), atEntry(last)]).toEqual(['result', [4, 4], false]);
    for (const act of [back, { type: 'fix', path: 'plan.stages.1.name' }, { type: 'fix', path: 'name' }] as Act[]) expect(at(run(last, act))).toBe('planStages');
    const { version, ...rest } = pkg;
    expect([version, packageOf(s)]).toEqual([1, rest]);
    expect(says(run(s, name('引体'))), '以前写好的不跟着名字变').toBe('开始练俯卧撑');
  });
  it('Scenario 编辑时改短了计划：存着的简介正好是按原来的计划写的，跟着周数和次数变，刷新以后也是；图标、开始时说的话照旧不动', () => {
    const intro = (s: State) => now(s).draft.intro;
    const s = run(open(), stage(0, { weeks: 2 }));
    expect(packageOf(s), '存出去的就是新的').toMatchObject({ name: '俯卧撑', intro: '一共 10 周，每周 3 次' });
    const refreshed: State = JSON.parse(JSON.stringify(s)), practices = [{ ...now(s).draft.plan!.stages[1].practices[0], timesPerWeek: 4 }];
    const renamed = run(refreshed, name('引体'), stage(1, { practices }));
    expect([intro(renamed), now(renamed).draft.glyph, says(renamed)]).toEqual(['一共 10 周，每周 3–4 次', '俯', '开始练俯卧撑']);
    // 混着搭过、直接打开更多设置的也一样
    const mixed = run(open({ remind: { times: ['20:00'], days: [1], text: '该练了' } }), stage(2, { weeks: 1 }));
    expect([at(mixed), intro(mixed)]).toEqual(['more', '一共 9 周，每周 3 次']);
    // 按插件自己的语言算，界面是什么语言都一样
    expect(intro(run(open({ language: 'en', intro: '12 weeks, 3× a week' }), stage(0, { weeks: 2 })))).toBe('10 weeks, 3× a week');
  });
  it('编辑时简介是用户自己写的，或者打开以后改过：改了计划也不动', () => {
    for (const mine of ['每天练胸', '一共 12 周，每周 3 次！', '12 weeks, 3× a week']) expect(now(run(open({ intro: mine }), stage(0, { weeks: 2 }))).draft.intro, mine).toBe(mine);
    const s = run(open(), edit((d) => ({ ...d, intro: '练胸' })), stage(0, { weeks: 2 }), edit((d) => ({ ...d, intro: '一共 10 周，每周 3 次' })), stage(0, { weeks: 4 }));
    expect(now(s).draft.intro, '改过一次就算自己写的').toBe('一共 10 周，每周 3 次');
  });
  it('编辑前就有计划的记着：可能已经排进日程了；新建的、编辑时才加的都不算', () => {
    expect([open().planned, run(open(), next, more, noPlan, addBack).planned]).toEqual([true, true]);
    const without = editing('u-1', { ...pkg, plan: undefined, remind: { times: ['20:00'], days: [1], text: '该练了' } }, false, 'zh', info);
    expect([start(drafted()).planned, without.planned, run(without, addBack).planned]).toEqual([false, false, false]);
  });
  it('编辑计划以外还有别的插件：直接打开更多设置', () => {
    const s = open({ remind: { times: ['20:00'], days: [1], text: '该练了' } });
    expect([at(s), atEntry(s), now(s).draft.plan!.stages.length]).toEqual(['more', true, 3]);
  });
  it('编辑时在「更多设置」里去掉计划：不再算按周练习，只用「更多设置」改；什么都没有时存不了', () => {
    const none = run(open(), next, more, noPlan), last = run(none, back), s = run(last, back);
    expect([now(none).draft.intro, problems(none)], '简介也清空，请用户自己写').toEqual(['', ['intro', 'nothing']]);
    expect([at(last), progressOf(last), stepFor(last, 'name'), at(s), atEntry(s)]).toEqual(['result', null, 'more', 'more', true]);
    expect(progressOf(run(s, addBack, next)), '加回来又算').toEqual([4, 4]);
  });
});

describe('改过没有', () => {
  it('刚选了用途、换了例子、来回走都不算；改了一个字算，改回来又不算', () => {
    let s = run(startNew('zh'), pick('log'), { type: 'example', id: 'custom' }, next, back);
    expect(isDirty(s)).toBe(false);
    s = run(s, name('跑'));
    expect(isDirty(s)).toBe(true);
    expect(isDirty(run(s, { type: 'example', id: 'water' })), '改过的例子不是现在这个也算').toBe(true);
    expect(isDirty(run(s, name('')))).toBe(false);
    expect(isDirty(run(startNew('zh'), pick('write'), { type: 'material', text: '写了点别的' })), '给它试写的内容也算').toBe(true);
    const plan = run(startNew('zh'), pick('practice'));
    expect([isDirty(plan), isDirty(run(plan, { type: 'material', text: '练字' })), isDirty(run(plan, { type: 'ownPlan' }))], '按周练习：看看不算，改了那段话、有了计划都算').toEqual([false, true, true]);
  });
});

describe('试写', () => {
  const written: Act = { type: 'tried', exampleId: 'report', prompt: '写三段', material: '改了登录页', text: '本周完成……' };
  it('结果记在点的那个例子上；要求改了就不再用，改回来又有；没写出来的原因也一样', () => {
    const start = run(startNew('zh'), pick('write'), edit((d) => ({ ...d, abilities: d.abilities.map((a) => ({ ...a, prompt: '写三段' })) })), { type: 'example', id: 'email' }, written);
    expect(triedFor(start, '写三段')).toBeUndefined();
    const s = run(start, { type: 'example', id: 'report' });
    expect(triedFor(s, ' 写三段 ')?.text).toBe('本周完成……');
    expect(triedFor(s, '写两段')).toBeUndefined();
    const failed = run(s, { type: 'tried', exampleId: 'report', prompt: '写两段', material: '', reason: '这次没写出来' });
    expect([failed.works.report.failed?.reason, triedFor(failed, '写两段'), triedFor(failed, '写三段')?.text]).toEqual(['这次没写出来', undefined, '本周完成……']);
  });
  it('同一句要求写出来过，再试一次没写出来：上次写好的还在；又写出来了，原因就没了', () => {
    const s = run(startNew('zh'), pick('write'), written, { ...written, text: undefined, reason: '点数不够' });
    expect([triedFor(s, '写三段')?.text, s.works.report.failed?.reason]).toEqual(['本周完成……', '点数不够']);
    expect(run(s, written).works.report.failed).toBeUndefined();
  });
  it('等结果的时候换了用途：晚到的结果不出错，也不会显示在别的用途上', () => {
    const s = run(startNew('zh'), pick('write'), { type: 'example', id: 'own' }, back, pick('remind'), { type: 'example', id: 'own' });
    const late = run(s, { ...written, exampleId: 'own' }, { ...written, exampleId: 'report' });
    expect([Object.keys(late.works), triedFor(late, '')]).toEqual([Object.keys(s.works), undefined]);
  });
});

it('整份状态能存成文字再读回来，接着填', () => {
  const s = run(startNew('zh'), pick('log'), { type: 'example', id: 'custom' }, name('俯卧撑'), next);
  const back2: State = JSON.parse(JSON.stringify(s));
  expect(back2).toEqual(s);
  expect(run(back2, back, name('跑步')).works.custom.draft.glyph).toBe('跑');
  expect(readDraft(packageOf(back2)).name).toBe('俯卧撑');
});
