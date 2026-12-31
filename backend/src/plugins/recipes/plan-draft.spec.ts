import { inspect } from 'util';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AIMessageChunk } from '@langchain/core/messages';
import type { Language } from '../../i18n/language';
import { streamed } from '../../review-advice/testing/model-stub';
import { PUSHUPS } from '../testing/pushups';
import { draftPlan, PLAN_DRAFT_RULES, tidyPlan, type PlanDraft } from './plan-draft';
import type { RecipeModel } from './recipe-model';
import { checkRecipePackage } from './recipe-package';

const long = (n: number) => '字'.repeat(n);
const practice = (over: object = {}) => ({ title: '跪姿俯卧撑', timesPerWeek: 3, minutes: 20, ...over });
const stage = (over: object = {}) => ({ name: '打基础', weeks: 4, outcome: '一次能做 15 个跪姿的', practices: [practice()], ...over });
const planOf = (...stages: unknown[]) => ({ name: '俯卧撑', start: '开始练俯卧撑', stages });
/** 三段，每一处都合格 */
const GOOD = { name: PUSHUPS.name, ...PUSHUPS.plan! };

describe('tidyPlan：把模型写的整理成合格的', () => {
  const zh = (raw: unknown) => tidyPlan(raw, 'zh')!;

  it('本来就合格的一字不动，多余的键去掉', () => {
    const stages = GOOD.stages.map((s) => ({ ...s, id: 1, practices: s.practices.map((p) => ({ ...p, code: 's1p1' })) }));
    expect(zh({ ...GOOD, note: '加油', stages })).toStrictEqual(GOOD);
  });

  it('Scenario 写回来的数超出范围：一段 16 周、每次 180 分钟，变成 12 周、每次 120 分钟', () => {
    const [first] = zh(planOf(stage({ weeks: 16, practices: [practice({ minutes: 180 })] }))).stages;
    expect([first.weeks, first.practices[0].minutes]).toEqual([12, 120]);
  });

  // 没写、认不出是几的，用自己写时的缺省：4 周、3 次、20 分钟
  it.each<[string, (value: unknown) => unknown, (draft: PlanDraft) => number, Array<[unknown, number]>]>([
    ['几周', (weeks) => planOf(stage({ weeks })), (d) => d.stages[0].weeks,
      [[-3, 1], [0, 1], [1, 1], [2.4, 2], [12, 12], [13, 12], ['6', 6], ['6 周', 6], [null, 4], [undefined, 4], ['几周', 4]]],
    ['每周几次', (timesPerWeek) => planOf(stage({ practices: [practice({ timesPerWeek })] })), (d) => d.stages[0].practices[0].timesPerWeek,
      [[0, 1], [1, 1], [2.6, 3], [7, 7], [8, 7], ['5 次', 5], [null, 3], [undefined, 3]]],
    ['每次几分钟', (minutes) => planOf(stage({ practices: [practice({ minutes })] })), (d) => d.stages[0].practices[0].minutes,
      [[0, 5], [3, 5], [5, 5], [22, 20], [23, 25], [120, 120], [123, 120], ['30 分钟', 30], [null, 20], [undefined, 20]]],
  ])('%s：取整、取到范围里，分钟取 5 的倍数', (_what, raw, read, cases) => {
    expect(cases.map(([value]) => [value, read(zh(raw(value)))])).toEqual(cases);
  });

  it.each<[string, (text: string) => object, (draft: PlanDraft) => string | undefined, number, number]>([
    ['名字', (name) => ({ ...GOOD, name }), (d) => d.name, 12, 12],
    ['段的名字', (name) => planOf(stage({ name })), (d) => d.stages[0].name, 8, 20],
    ['练到什么程度', (outcome) => planOf(stage({ outcome })), (d) => d.stages[0].outcome, 60, 120],
    ['练什么', (title) => planOf(stage({ practices: [practice({ title })] })), (d) => d.stages[0].practices[0].title, 20, 40],
    ['怎么练', (howTo) => planOf(stage({ practices: [practice({ howTo })] })), (d) => d.stages[0].practices[0].howTo, 150, 300],
  ])('%s：去掉首尾空格，太长的截短，中英文各一套上限', (_what, raw, read, zhMax, enMax) => {
    for (const [language, max] of [['zh', zhMax], ['en', enMax]] as const) {
      const fits = 'a'.repeat(max);
      expect(read(tidyPlan(raw(` ${fits}\n`), language)!), language).toBe(fits);
      expect(read(tidyPlan(raw(`${fits}b`), language)!), language).toBe(fits);
    }
  });

  it('开始的话太长的用现成的那句，不截半句，中英文一样；刚好 30 个字符的留着', () => {
    const start = (said: string, language: Language) => tidyPlan({ ...GOOD, name: language === 'zh' ? '俯卧撑' : 'Spanish', start: said }, language)!.start;
    expect([start(` ${long(30)}\n`, 'zh'), start(long(31), 'zh')]).toEqual([long(30), '开始练俯卧撑']);
    expect([start('a'.repeat(30), 'en'), start('Start learning Spanish vocabulary', 'en')]).toEqual(['a'.repeat(30), 'Start Spanish']);
  });

  it('英文太长的在空格处截，不从单词中间断；第一个词就超长的才硬截', () => {
    const name = (said: string) => tidyPlan(planOf(stage({ name: said })), 'en')!.stages[0].name;
    expect(['Build a strong foundation', 'Build a strong stair climb', 'Electroencephalographically fit'].map(name))
      .toEqual(['Build a strong', 'Build a strong stair', 'Electroencephalograp']);
  });

  it('截短时不留半个 emoji，也不留截出来的空格', () => {
    expect(zh({ ...GOOD, name: `${long(11)}💧` }).name).toBe(long(11));
    expect(zh({ ...GOOD, name: `${long(11)} 俯卧撑` }).name).toBe(long(11));
  });

  it('去掉空字符和半个 emoji，它们写不进库；完整的 emoji 留着，只有这些的当没写', () => {
    const bad = '\uDE00\u0000\uD83D';
    const practices = [practice({ title: `跪姿${bad}俯卧撑`, howTo: `膝盖着地${bad}` }), practice({ title: bad })];
    expect(zh({ name: `${bad}俯卧撑💪`, start: `开始${bad}练`, stages: [stage({ name: `打基${bad}础`, outcome: `能做${bad} 15 个`, practices })] })).toStrictEqual({
      name: '俯卧撑💪', start: '开始练', stages: [stage({ outcome: '能做 15 个', practices: [practice({ howTo: '膝盖着地' })] })],
    });
  });

  it('没写怎么练的不带这个键', () => {
    for (const howTo of [undefined, null, ' ']) expect(zh(planOf(stage({ practices: [practice({ howTo })] }))).stages[0].practices[0]).toStrictEqual(practice());
  });

  it('一段一周超过 7 次：从最后一项减，减到 0 的去掉', () => {
    const times = (...all: number[]) => zh(planOf(stage({ practices: all.map((n) => practice({ timesPerWeek: n })) }))).stages[0].practices.map((p) => p.timesPerWeek);
    expect([times(4, 3), times(5, 3), times(3, 3, 3), times(5, 5, 5), times(7, 1)]).toEqual([[4, 3], [5, 2], [3, 3, 1], [5, 2], [7]]);
  });

  it('一共超过 52 周：从最后一段减，减到 0 的去掉', () => {
    const weeks = (...all: number[]) => zh(planOf(...all.map((n) => stage({ weeks: n })))).stages.map((s) => s.weeks);
    expect([weeks(12, 12, 12, 12, 4), weeks(12, 12, 12, 12, 5), weeks(12, 12, 12, 12, 3, 3), weeks(12, 12, 12, 12, 12, 12)])
      .toEqual([[12, 12, 12, 12, 4], [12, 12, 12, 12, 4], [12, 12, 12, 12, 3, 1], [12, 12, 12, 12, 4]]);
  });

  it('多出来的练习和段去掉；没有名字的练习、没有练习的段先去掉，不占位子', () => {
    const once = (title: unknown) => practice({ title, timesPerWeek: 1 });
    const titles = (...practices: unknown[]) => zh(planOf(stage({ practices }))).stages[0].practices.map((p) => p.title);
    expect(titles(...['一', '二', '三', '四'].map(once))).toEqual(['一', '二', '三']);
    expect(titles(once(' '), once(undefined), once(5), null, '跑步', ...['一', '二', '三'].map(once))).toEqual(['一', '二', '三']);

    const week = (name: string, over = {}) => stage({ name, weeks: 1, ...over });
    const names = (...stages: unknown[]) => zh(planOf(...stages)).stages.map((s) => s.name);
    const seven = ['一', '二', '三', '四', '五', '六', '七'].map((n) => week(n));
    expect(names(...seven)).toEqual(['一', '二', '三', '四', '五', '六']);
    expect(names(week('空的', { practices: [] }), week('没写练什么', { practices: [once('')] }), null, ...seven.slice(1))).toEqual(['二', '三', '四', '五', '六', '七']);
  });

  it('段名、练到什么程度没写的给一句现成的，第几段按留下来的先后算', () => {
    const blank = stage({ name: ' ', outcome: undefined });
    const filled = (language: Language) => tidyPlan(planOf(stage({ practices: [] }), blank, blank), language)!.stages.map((s) => [s.name, s.outcome]);
    expect(filled('zh')).toEqual([['第 1 段', '能坚持下来'], ['第 2 段', '能坚持下来']]);
    expect(filled('en')).toEqual([['Part 1', 'Keep it up'], ['Part 2', 'Keep it up']]);
  });

  it('名字没写的用第一项练习的名字截短，开始的话没写的按名字拼；名字以"练"开头的不说两个练', () => {
    const spoken = (raw: object, language: Language = 'zh') => { const d = tidyPlan({ ...GOOD, start: '', ...raw }, language)!; return [d.name, d.start]; };
    expect(spoken({})).toEqual(['俯卧撑', '开始练俯卧撑']);
    expect(spoken({ name: '练字' })).toEqual(['练字', '开始练字']);
    expect(spoken({ name: ' ', stages: [stage({ practices: [practice({ title: `跪姿俯卧撑${long(10)}` })] })] })).toEqual([`跪姿俯卧撑${long(7)}`, `开始练跪姿俯卧撑${long(7)}`]);
    expect(spoken({ name: 'Push-ups' }, 'en')).toEqual(['Push-ups', 'Start Push-ups']);
  });

  it.each([
    null, '计划', 3, [[]], {}, { stages: null }, { stages: '三段' }, planOf(), planOf(null, '打基础', 3), planOf(stage({ practices: undefined })), planOf(stage({ practices: '俯卧撑' })),
    planOf(stage({ practices: [null, '俯卧撑', practice({ title: ' ' }), practice({ title: 5 })] })),
  ])('一项练习都整理不出来是 null：%j', (raw) => {
    expect(tidyPlan(raw, 'zh')).toBeNull();
  });

  it('乱写的 500 份：只要有一项写了名字的练习就整理得出来，而且能直接存', () => {
    let seed = 1;
    const pick = <T>(...all: T[]) => all[(seed = (seed * 48271) % 2147483647) % all.length];
    const junk = () => pick<unknown>(undefined, null, '', ' ', 'x', long(400), `${long(7)}💧${long(50)}`, -5, 0, 2.5, 7, 99, '3', '3 次', [], {}, true);
    const some = (one: () => unknown) => Array.from({ length: pick(0, 1, 2, 3, 5, 9) }, one);
    const written = (p: { title: unknown }) => typeof p.title === 'string' && p.title.trim() !== '';
    let drafted = 0;
    for (let i = 0; i < 500; i++) {
      const language = pick<Language>('zh', 'en');
      const stages = some(() => ({
        name: junk(), weeks: junk(), outcome: junk(), practices: some(() => ({ title: junk(), timesPerWeek: junk(), minutes: junk(), howTo: junk() })),
      })) as Array<{ practices: Array<{ title: unknown }> }>;
      const draft = tidyPlan({ name: junk(), start: junk(), stages }, language);
      expect(!!draft, JSON.stringify(stages)).toBe(stages.some((s) => s.practices.some(written)));
      if (!draft) continue;
      drafted++;
      const { name, ...plan } = draft;
      const icon = { ...PUSHUPS.icon, glyph: language === 'zh' ? '练' : 'P' };
      expect(checkRecipePackage({ ...PUSHUPS, language, icon, name, plan }, language, 'zh')).toEqual({ ok: true, pkg: { ...PUSHUPS, language, icon, name, plan } });
    }
    expect(drafted).toBeGreaterThan(200);
  });
});

describe('draftPlan：调一次模型', () => {
  const WISH = '12 周练好俯卧撑。现在一次只能做 5 个，每周能练 3 次，每次 20 分钟。膝盖有旧伤';
  type Said = AsyncIterable<AIMessageChunk>;
  type Stream = (messages: Array<{ getType(): string; content: string }>, options: { signal: AbortSignal }) => Promise<Said>;
  const modelOf = (stream: Stream) => {
    const spy = vi.fn(stream);
    return { stream: spy, model: { stream: spy } as unknown as RecipeModel };
  };
  const saying = (text: string, outputTokens?: number) => modelOf(async () => streamed(text, outputTokens));
  const stay = () => new AbortController().signal;
  const kindOf = (model: RecipeModel, signal = stay()) => draftPlan(model, WISH, 'zh', signal).then(() => '起草出来了', (err) => err.kind);

  afterEach(() => { vi.restoreAllMocks(); });

  it.each(['zh', 'en'] as const)('发给模型的正好两条：固定说明（插件的语言只决定用哪一份）和那段话本身，参数只有取消信号和最多再试两次（%s）', async (language) => {
    const { stream, model } = saying(JSON.stringify(GOOD));
    await draftPlan(model, WISH, language, stay());
    expect(stream).toHaveBeenCalledOnce();
    const [messages, options] = stream.mock.calls[0];
    expect(messages.map((m) => [m.getType(), m.content])).toEqual([['system', PLAN_DRAFT_RULES[language]], ['human', WISH]]);
    expect(options).toEqual({ signal: expect.any(AbortSignal), maxRetries: 2 });
  });

  it.each<[Language, RegExp, number[]]>([
    ['zh', /用中文写。$/, [12, 30, 6, 8, 12, 60, 3, 20, 5, 120, 150, 7, 52]],
    ['en', /Write in English\.$/, [12, 30, 6, 20, 12, 120, 3, 40, 5, 120, 300, 7, 52]],
  ])('固定说明（%s）：给的样子自己就合格，各项上限用这种语言的那一套', (language, ending, limits) => {
    const rules = PLAN_DRAFT_RULES[language];
    const sample = JSON.parse(rules.slice(rules.indexOf('{'), rules.lastIndexOf('}') + 1));
    expect(tidyPlan(sample, language)).toStrictEqual(sample);
    expect(rules).toMatch(ending);
    for (const limit of limits) expect(rules).toMatch(new RegExp(`(?<!\\d)${limit}(?!\\d)`));
    if (language === 'en') expect(rules).not.toMatch(/[一-鿿]/);
  });

  it('写回来的一块一块收齐，带代码围栏、前后有话都认得出；输出量用模型给的，没给、给的是 0 都按长度估', async () => {
    const text = JSON.stringify(GOOD);
    for (const said of [text, `\`\`\`json\n${text}\n\`\`\``, `好的，这是计划：\n${text}\n祝你顺利！`]) {
      expect(await draftPlan(saying(said, 1200).model, WISH, 'zh', stay())).toEqual({ draft: GOOD, outputTokens: 1200 });
    }
    for (const given of [undefined, 0]) expect((await draftPlan(saying(text, given).model, WISH, 'zh', stay())).outputTokens).toBe(Math.ceil(text.length / 2));
  });

  it('换成开着流式的供应商（Claude）也拼得对：正文几块分开来，用量在最后一块', async () => {
    const usage = (output: number) => ({ content: '', usage_metadata: { input_tokens: 0, output_tokens: output, total_tokens: output } });
    const { model } = modelOf(async () => (async function* () {
      yield new AIMessageChunk(usage(1));
      for (const piece of JSON.stringify(GOOD).match(/.{1,50}/g)!) yield new AIMessageChunk(piece);
      yield new AIMessageChunk({ ...usage(899), additional_kwargs: { stop_reason: 'end_turn' } });
    })());
    expect(await draftPlan(model, WISH, 'zh', stay())).toEqual({ draft: GOOD, outputTokens: 900 });
  });

  class RateLimitError extends Error {}
  const failing = () => Object.assign(new RateLimitError(WISH), { code: WISH, error: { message: WISH }, cause: new Error(WISH) });
  it.each<[string, Stream, string]>([
    ['不是 JSON', async () => streamed(`好的，${WISH}`), 'not-json'],
    ['写坏的 JSON，JSON.parse 的报错会带出这一段', async () => streamed('{"name": 膝盖有旧伤，慢慢练俯卧撑}'), 'not-json'],
    ['写了一半的 JSON', async () => streamed(`{"name":"俯卧撑","stages":[{"name":"${WISH}","practices":[{"title":"跪姿"}]`), 'not-json'],
    ['一个字都没写', async () => (async function* () {})(), 'not-json'],
    ['是 JSON，认不出任何练习', async () => streamed(JSON.stringify({ name: WISH, stages: [] })), 'unusable'],
    ['模型库一开始就抛错', async () => { throw failing(); }, 'RateLimitError'],
    ['模型库写到一半抛错', async () => (async function* () { yield new AIMessageChunk(WISH); throw failing(); })(), 'RateLimitError'],
    ['抛的不是错误', async () => { throw WISH; }, 'String'],
  ])('%s：只说种类，错误里找不到一个字原文', async (_what, stream, kind) => {
    const err = await draftPlan(modelOf(stream).model, WISH, 'zh', stay()).catch((e) => e);
    expect(err).toMatchObject({ name: 'PlanDraftError', kind });
    expect(inspect(err, { depth: null, showHidden: true })).not.toMatch(/膝盖有旧伤|俯卧撑/);
  });

  it('超过 50 秒：取消请求，说是超时；模型库不理会取消也不再等', async () => {
    const clock = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(clock.signal);
    const { stream, model } = modelOf(() => new Promise(() => {}));
    const kind = kindOf(model);
    clock.abort(new DOMException('aborted due to timeout', 'TimeoutError'));
    expect(await kind).toBe('timeout');
    expect(timeout.mock.calls).toEqual([[50_000]]);
    expect(stream.mock.calls[0][1].signal.aborted).toBe(true);
  }, 5_000);

  const aborted = (signal: AbortSignal) => new Promise<void>((resolve) => { signal.addEventListener('abort', () => resolve()); });
  it.each<[string, (signal: AbortSignal) => Said]>([
    ['抛错', async function* (signal) { yield new AIMessageChunk('{'); await aborted(signal); throw signal.reason; }],
    ['悄悄收尾，写好的都交回来了', async function* (signal) { yield* streamed(JSON.stringify(GOOD)); await aborted(signal); }],
    ['不理会', async function* () { yield new AIMessageChunk('{'); await new Promise(() => {}); }],
  ])('人走了：取消请求，不算起草出来；模型库这时%s，都一样', async (_what, said) => {
    const client = new AbortController();
    const { stream, model } = modelOf(async (_messages, { signal }) => said(signal));
    const kind = kindOf(model, client.signal);
    const [, { signal }] = stream.mock.calls[0];
    expect(signal.aborted).toBe(false);
    client.abort();
    expect(await kind).toBe('aborted');
    expect(signal.aborted).toBe(true);
  }, 5_000);

  it('开始之前人就走了：不调模型', async () => {
    const { stream, model } = saying(JSON.stringify(GOOD));
    expect(await kindOf(model, AbortSignal.abort())).toBe('aborted');
    expect(stream).not.toHaveBeenCalled();
  });
});
