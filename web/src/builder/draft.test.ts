import { describe, expect, it } from 'vitest';
import { Ability, blankAbility, blankField, copyDraft, Field, readDraft, readInfo, startExample, writeDraft } from './draft';
import { builderJson, draftOf } from './fixtures';

// 手机 plugin_models_test.dart 里草稿和 BuilderInfo 的用例，逐条搬过来
const water = {
  name: '喝水记录', icon: { glyph: '水', color: '#2563EB' }, intro: '每天记一记',
  record: { fields: [{ key: 'f1', label: '杯数', type: 'number', unit: '杯' }] },
  abilities: [{ action: 'add_record', when: '用户说喝了水时', example: '刚喝了两杯水' }, { action: 'show_recent', when: '问最近', recentDays: 7 }],
  daily: { source: 'records_summary' }, page: { show: 'records' },
};

describe('草稿的读', () => {
  it('要记的、两项本事、昨天和这周的数、记过的内容', () => {
    const d = readDraft(water);
    expect(d).toMatchObject({ name: '喝水记录', glyph: '水', color: '#2563EB', hasRecord: true, daily: 'records_summary', page: 'records' });
    expect(d.fields).toMatchObject([{ key: 'f1', label: '杯数', type: 'number', unit: '杯' }]);
    expect(d.abilities).toMatchObject([{ action: 'add_record', example: '刚喝了两杯水' }, { action: 'show_recent', recentDays: 7 }]);
  });
  it('自己写好的一批', () => {
    const d = readDraft({ name: '每日一句', icon: { glyph: '日', color: '#7C3AED' }, intro: '…', abilities: [],
      daily: { source: 'pool', pool: ['第一句', '第二句'], order: 'random' }, page: { show: 'pool' } });
    expect(d).toMatchObject({ daily: 'pool', pool: ['第一句', '第二句'], poolOrder: 'random', page: 'pool' });
  });
  it('缺的都有默认；不认识的做法、类型、每天那张、点开看的，和手机一样处理', () => {
    expect(readDraft({ name: '', icon: { glyph: '', color: '#7C3AED' }, intro: '' })).toMatchObject({
      hasRecord: false, fields: [], abilities: [], daily: 'none', page: 'none', remindOn: false });
    const odd = readDraft({ name: '怪', record: { fields: [{ label: '几', type: 'emoji' }] }, abilities: [{ action: 'fly' }], daily: { source: 'moon' }, page: { show: 'sky' } });
    expect(odd).toMatchObject({ fields: [{ type: 'text' }], abilities: [{ action: 'add_record' }], daily: 'none', page: 'none', color: '#7C3AED' });
  });
  it('有提醒就是开着', () => {
    const remind = { times: ['17:30'], days: [1, 2, 3, 4, 5], text: '今天怎么样？' };
    const d = readDraft({ name: '下班三问', remind });
    expect(d).toMatchObject({ remindOn: true, remindTimes: ['17:30'], remindDays: [1, 2, 3, 4, 5], remindText: '今天怎么样？' });
    expect(writeDraft(d).remind).toEqual(remind);
    expect(writeDraft({ ...d, remindOn: false })).not.toHaveProperty('remind');
    expect(readDraft({ name: '喝水' }).remindOn).toBe(false);
  });
});

describe('草稿的写', () => {
  it('没有例句的不发例句；不带 version 和 language', () => {
    const j = writeDraft(readDraft({ ...water, abilities: [{ action: 'add_record', when: '用户说喝了水时' }] }));
    expect(j).toMatchObject({ name: '喝水记录', icon: { glyph: '水' }, record: { fields: [{}] }, daily: { source: 'records_summary' }, page: { show: 'records' } });
    expect(j.abilities).toEqual([{ action: 'add_record', when: '用户说喝了水时' }]);
    expect(j).not.toHaveProperty('version');
    expect(j).not.toHaveProperty('language');
  });
  it('单位只跟数字走，选项只跟选项走，带着 key：换过类型留下的旧值不发', () => {
    const d = readDraft({ name: '记录', icon: { glyph: '记', color: '#2563EB' }, intro: '…', abilities: [], record: { fields: [
      { key: 'f1', label: '杯数', type: 'number', unit: '杯', agg: 'latest' }, { key: 'f2', label: '餐次', type: 'choice', options: ['早', '晚'] }] } });
    const fields = [{ ...d.fields[0], type: 'text' as const }, { ...d.fields[1], type: 'boolean' as const }];
    expect(writeDraft({ ...d, fields }).record).toEqual({ fields: [{ key: 'f1', label: '杯数', type: 'text' }, { key: 'f2', label: '餐次', type: 'boolean' }] });
    expect(d.fields[0].unit).toBe('杯'); // 换回来还在
  });
  it('不记东西就没有 record', () => expect(writeDraft(readDraft({ name: '空的' }))).not.toHaveProperty('record'));
  it('只看最近一次：读得出、发得回；没标明的是加起来，发的时候不写', () => {
    const agg = (value?: string) => readDraft({ ...water, record: { fields: [{ key: 'f1', label: '体重', type: 'number', unit: '公斤', ...(value ? { agg: value } : {}) }] } });
    const out = (value?: string) => (writeDraft(agg(value)).record as { fields: object[] }).fields[0];
    expect(agg('latest').fields[0].latestOnly).toBe(true);
    expect(out('latest')).toEqual({ key: 'f1', label: '体重', type: 'number', unit: '公斤', agg: 'latest' });
    expect([agg().fields[0].latestOnly, agg('sum').fields[0].latestOnly]).toEqual([false, false]);
    expect(out()).not.toHaveProperty('agg');
  });
  it('没有「什么时候用」时不发，用户以前自己写过的照发', () => {
    const only = (a: Partial<Ability>) => (writeDraft({ ...readDraft(water), abilities: [{ ...blankAbility(), ...a }] }).abilities as object[])[0];
    expect(only({ example: '今天早上 62.5 公斤' })).toEqual({ action: 'add_record', example: '今天早上 62.5 公斤' });
    expect(only({ when: '用户说体重时' })).toEqual({ action: 'add_record', when: '用户说体重时' });
  });
  it('不记东西时，勾着的「带上记过的」不发；改回来还在', () => {
    const d = draftOf('inbox', 'inbox', { hasRecord: false, page: 'none' });
    const abilities = d.abilities.slice(1);
    expect((writeDraft({ ...d, abilities }).abilities as object[])[0]).not.toHaveProperty('recentDays');
    expect((writeDraft({ ...d, abilities, hasRecord: true }).abilities as object[])[0]).toMatchObject({ recentDays: 31 });
  });
  it('什么都不改就保存：每个例子、旧插件、带提醒的，发出去的和取回来的一样', () => {
    // 和后端给的原文比。默认值不发：加起来、空着的说法和要求
    const lean = (x: unknown) => JSON.parse(JSON.stringify(x, (k, v) => ((k === 'agg' && v === 'sum') || ((k === 'example' || k === 'prompt') && v === '') ? undefined : v)));
    type Raw = { purposes: { examples: { id: string; draft: object }[] }[] };
    const raw = [builderJson.zh, builderJson.en].flatMap((x) => (x as unknown as Raw).purposes.flatMap((p) => p.examples));
    expect(raw).toHaveLength(30);
    for (const e of raw) expect(writeDraft(copyDraft(readDraft(e.draft))), e.id).toEqual(lean(e.draft));
    const full = { ...water, page: { show: 'text', text: '给自己看的' }, daily: { source: 'model', prompt: '写一句' }, remind: { times: ['09:00', '21:00'], days: [6, 7], text: '几杯？\n够不够？' } };
    expect(writeDraft(readDraft(full))).toEqual(full);
    const pool = { ...water, daily: { source: 'pool', pool: ['一', '二'], order: 'sequential' }, page: { show: 'pool' } };
    expect(writeDraft(readDraft(pool))).toEqual(pool);
  });
});

describe('每一项有自己的编号', () => {
  it('读出来的、新加的、抄一份的都不重复；编号不发出去', () => {
    const d = readDraft({ ...water, record: { fields: [{ label: '一' }, { label: '二' }] } });
    const ids = [...d.fields, blankField(), blankField(), ...copyDraft(d).fields].map((f: Field) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(JSON.stringify(writeDraft(d))).not.toContain('"id"');
  });
});

describe('新建插件要的信息', () => {
  const purpose = (id: string) => ({ id, title: '记东西，回头看', description: '你说一句，它记下来', glyph: '记', color: '#2563EB',
    examples: [{ id: 'water', label: '喝水', sample: '', draft: { name: '喝水记录', icon: { glyph: '水', color: '#2563EB' }, intro: '…', abilities: [] } }] });
  it('用途、例子、颜色和上限', () => {
    const info = readInfo({ canCreate: true, purposes: [purpose('log')], colors: ['#7C3AED', '#2563EB'], limits: { name: 12, fields: 6 } }, 'zh');
    expect(info).toMatchObject({ lang: 'zh', canCreate: true, colors: ['#7C3AED', '#2563EB'], limits: { name: 12 },
      purposes: [{ kind: 'log', title: '记东西，回头看', glyph: '记', examples: [{ id: 'water', label: '喝水', sample: '', draft: { name: '喝水记录' } }] }] });
  });
  it('Scenario App 不认识的用途：跳过，不报错', () => {
    const info = readInfo({ canCreate: true, purposes: [{ id: 'someday', schedule: '以后才有的东西' }, purpose('write'), purpose('inbox')], colors: [], limits: {} }, 'zh');
    expect(info.purposes.map((p) => p.kind)).toEqual(['write', 'inbox']);
  });
  it('例子的问话：先放进草稿，提醒还是关着；例子自己不变', () => {
    const [e] = readInfo({ canCreate: true, colors: [], limits: {}, purposes: [{ ...purpose('log'), examples: [{ id: 'w', label: '体重', ask: '今天体重多少？', draft: { name: '体重记录' } }] }] }, 'zh').purposes[0].examples;
    expect(startExample(e)).toMatchObject({ remindOn: false, remindText: '今天体重多少？' });
    expect(e.draft.remindText).toBe('');
  });
  it('没有 purposes 的按不能新建处理', () => {
    expect(readInfo({ canCreate: true, colors: [], limits: {} }, 'zh')).toMatchObject({ canCreate: false, purposes: [] });
  });
});
