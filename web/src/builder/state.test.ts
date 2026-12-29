import { describe, expect, it } from 'vitest';
import { Draft, readDraft, writeDraft } from './draft';
import { infoOf } from './fixtures';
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
  it.each([['log', 6], ['daily', 4], ['write', 4], ['inbox', 3], ['remind', 4]] as const)('%s 一共 %d 步，走到头再一步步退回第一步，填过的都在', (kind, total) => {
    let s = run(startNew('zh'), pick(kind), name('我的'));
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
  it.each([['log', '新建'], ['log', '编辑'], ['daily', '编辑'], ['write', '编辑'], ['inbox', '编辑'], ['remind', '编辑']] as const)('%s，%s：在更多设置里改成混着搭、又改回来，返回去最后一步，不会掉回「选用途」', (kind, how) => {
    const begin = how === '新建' ? run(startNew('zh'), pick(kind)) : editing('u-1', { language: 'zh', ...writeDraft(purpose(kind).examples[0].draft) }, false, 'zh', info);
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

describe('改过没有', () => {
  it('刚选了用途、换了例子、来回走都不算；改了一个字算，改回来又不算', () => {
    let s = run(startNew('zh'), pick('log'), { type: 'example', id: 'custom' }, next, back);
    expect(isDirty(s)).toBe(false);
    s = run(s, name('跑'));
    expect(isDirty(s)).toBe(true);
    expect(isDirty(run(s, { type: 'example', id: 'water' })), '改过的例子不是现在这个也算').toBe(true);
    expect(isDirty(run(s, name('')))).toBe(false);
    expect(isDirty(run(startNew('zh'), pick('write'), { type: 'material', text: '写了点别的' })), '给它试写的内容也算').toBe(true);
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
