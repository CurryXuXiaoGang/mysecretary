import { Lang } from '../i18n';

// 自建插件的草稿：读后端的插件包，改完再写回同样的形状。规则和手机 models/recipe_draft.dart 一样
export type FieldType = 'text' | 'number' | 'boolean' | 'choice';
export type Action = 'add_record' | 'show_recent' | 'ask_model' | 'suggest_tasks';
export type Daily = 'none' | 'pool' | 'model' | 'records_summary';
export type PageShow = 'none' | 'records' | 'pool' | 'text';

// id 只在这个页面里用：删掉中间一项时，后面几项的展开状态和红字跟着自己走
export type Field = { id: string; key?: string; label: string; type: FieldType; unit: string; latestOnly: boolean; options: string[] };
export type Ability = { id: string; action: Action; when: string; example: string; prompt: string; recentDays: number };
export type Practice = { id: string; title: string; timesPerWeek: number; minutes: number; howTo: string };
export type PlanStage = { id: string; name: string; weeks: number; outcome: string; practices: Practice[] };
export type Plan = { start: string; stages: PlanStage[] };
export type Draft = {
  name: string; glyph: string; color: string; intro: string;
  hasRecord: boolean; fields: Field[]; abilities: Ability[];
  daily: Daily; pool: string[]; poolOrder: 'sequential' | 'random'; dailyPrompt: string;
  page: PageShow; pageText: string;
  // 开没开和内容分开记：关掉再打开，改过的时间和话都还在；只有开着才发给后端
  remindOn: boolean; remindTimes: string[]; remindDays: number[]; remindText: string;
  plan: Plan | null; // null 是不要计划
};

type Json = Record<string, unknown>;
const text = (x: unknown) => (typeof x === 'string' ? x : '');
const object = (x: unknown) => (typeof x === 'object' && x !== null ? x as Json : undefined);
// 存坏了的插件也要读得进来，才改得了、删得掉：不是这一种的都不要
const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const objects = (x: unknown) => list(x).map((v) => object(v) ?? {});
const texts = (x: unknown) => list(x).filter((v) => typeof v === 'string');
const numbers = (x: unknown) => list(x).filter((v) => typeof v === 'number');
const number = (x: unknown, or: number) => (typeof x === 'number' ? x : or);
const oneOf = <T extends string>(x: unknown, all: readonly T[], or: T) => (all.includes(x as T) ? x as T : or);

const newId = () => Math.random().toString(36).slice(2); // 只在页面里认是哪一项，不发出去
export const blankField = (): Field => ({ id: newId(), label: '', type: 'text', unit: '', latestOnly: false, options: [] });
export const blankAbility = (): Ability => ({ id: newId(), action: 'add_record', when: '', example: '', prompt: '', recentDays: 0 });
export const blankPractice = (): Practice => ({ id: newId(), title: '', timesPerWeek: 3, minutes: 20, howTo: '' });
export const blankStage = (): PlanStage => ({ id: newId(), name: '', weeks: 4, outcome: '', practices: [blankPractice()] });

// 插件包里的计划，和起草写回来的，是同一种写法。坏了的也至少有一段、一项，才有地方改
const some = <T>(all: T[], blank: () => T) => (all.length ? all : [blank()]);
export const readPlan = (json: Json): Plan => ({
  start: text(json.start),
  stages: some(objects(json.stages).map((s) => ({
    ...blankStage(), name: text(s.name), weeks: number(s.weeks, 4), outcome: text(s.outcome),
    practices: some(objects(s.practices).map((p) => ({
      ...blankPractice(), title: text(p.title), timesPerWeek: number(p.timesPerWeek, 3), minutes: number(p.minutes, 20), howTo: text(p.howTo),
    })), blankPractice),
  })), blankStage),
});

export function readDraft(json: unknown): Draft {
  const p = object(json) ?? {};
  const icon = object(p.icon), record = object(p.record), daily = object(p.daily), page = object(p.page), remind = object(p.remind), plan = object(p.plan);
  return {
    name: text(p.name), glyph: text(icon?.glyph), color: text(icon?.color) || '#7C3AED', intro: text(p.intro),
    hasRecord: record !== undefined,
    fields: objects(record?.fields).map((f) => ({
      ...blankField(), key: text(f.key) || undefined, label: text(f.label), type: oneOf(f.type, ['text', 'number', 'boolean', 'choice'], 'text'),
      unit: text(f.unit), latestOnly: f.agg === 'latest', options: texts(f.options),
    })),
    abilities: objects(p.abilities).map((a) => ({
      ...blankAbility(), action: oneOf(a.action, ['add_record', 'show_recent', 'ask_model', 'suggest_tasks'], 'add_record'),
      when: text(a.when), example: text(a.example), prompt: text(a.prompt), recentDays: typeof a.recentDays === 'number' ? a.recentDays : 0,
    })),
    daily: oneOf(daily?.source, ['pool', 'model', 'records_summary'], 'none' as Daily),
    pool: texts(daily?.pool), poolOrder: oneOf(daily?.order, ['sequential', 'random'], 'sequential'), dailyPrompt: text(daily?.prompt),
    page: oneOf(page?.show, ['records', 'pool', 'text'], 'none' as PageShow), pageText: text(page?.text),
    remindOn: remind !== undefined, remindTimes: texts(remind?.times), remindDays: numbers(remind?.days), remindText: text(remind?.text),
    plan: plan ? readPlan(plan) : null,
  };
}

// 保存是整份替换：这里漏写一个键，用户存一次就丢一次
export function writeDraft(d: Draft): Json {
  return {
    name: d.name, icon: { glyph: d.glyph, color: d.color }, intro: d.intro,
    ...(d.hasRecord ? { record: { fields: d.fields.map(writeField) } } : {}),
    abilities: d.abilities.map((a) => ({
      action: a.action,
      ...(a.when ? { when: a.when } : {}), // 没有就不发，后端按例句写
      ...(a.example ? { example: a.example } : {}), ...(a.prompt ? { prompt: a.prompt } : {}),
      ...(d.hasRecord && a.recentDays > 0 ? { recentDays: a.recentDays } : {}),
    })),
    ...(d.daily === 'pool' ? { daily: { source: 'pool', pool: d.pool, order: d.poolOrder } } : {}),
    ...(d.daily === 'model' ? { daily: { source: 'model', prompt: d.dailyPrompt } } : {}),
    ...(d.daily === 'records_summary' ? { daily: { source: 'records_summary' } } : {}),
    ...(d.page === 'text' ? { page: { show: 'text', text: d.pageText } } : d.page === 'none' ? {} : { page: { show: d.page } }),
    ...(d.remindOn ? { remind: { times: d.remindTimes, days: d.remindDays, text: d.remindText } } : {}),
    ...(d.plan ? { plan: { start: d.plan.start, stages: d.plan.stages.map(writeStage) } } : {}),
  };
}
// 单位和汇总方式只属于数字，选项只属于选项：换过类型留下的旧值不发，后端会当成不合格
const writeField = (f: Field): Json => ({
  ...(f.key ? { key: f.key } : {}), label: f.label, type: f.type,
  ...(f.type === 'number' && f.unit ? { unit: f.unit } : {}), ...(f.type === 'number' && f.latestOnly ? { agg: 'latest' } : {}),
  ...(f.type === 'choice' ? { options: f.options } : {}),
});
const writeStage = ({ name, weeks, outcome, practices }: PlanStage): Json => ({
  name, weeks, outcome, practices: practices.map(({ title, timesPerWeek, minutes, howTo }) => ({ title, timesPerWeek, minutes, ...(howTo ? { howTo } : {}) })),
});
// 抄一份会发给后端的内容，每一项换新的编号
export const copyDraft = (d: Draft): Draft => readDraft(writeDraft(d));

// GET /plugins/builder
export type PurposeKind = 'log' | 'daily' | 'write' | 'inbox' | 'remind' | 'practice';
export type Example = { id: string; label: string; draft: Draft; sample: string; ask: string };
export type Purpose = { kind: PurposeKind; title: string; description: string; glyph: string; color: string; examples: Example[] };
// lang：这些文字和例子是什么语言的，照例子建出来的插件就是什么语言
export type BuilderInfo = { lang: Lang; canCreate: boolean; canRemote: boolean; purposes: Purpose[]; colors: string[]; limits: Record<string, number> };

const KINDS: readonly PurposeKind[] = ['log', 'daily', 'write', 'inbox', 'remind', 'practice'];
export function readInfo(json: unknown, lang: Lang): BuilderInfo {
  const p = object(json) ?? {};
  return {
    lang, canCreate: p.canCreate === true && Array.isArray(p.purposes), canRemote: p.canRemote === true,
    // 网页不认识的用途跳过：每一类有哪几步写在 flow.ts 里
    purposes: objects(p.purposes).filter((x) => KINDS.includes(x.id as PurposeKind)).map((x) => ({
      kind: x.id as PurposeKind, title: text(x.title), description: text(x.description), glyph: text(x.glyph), color: text(x.color),
      examples: objects(x.examples).map((e) => ({ id: text(e.id), label: text(e.label), draft: readDraft(e.draft), sample: text(e.sample), ask: text(e.ask) })),
    })),
    colors: texts(p.colors), limits: (object(p.limits) ?? {}) as Record<string, number>,
  };
}
// 从这个例子开始填：一份新的，问话先放好（提醒还是关着的，打开才用上）
export function startExample(e: Example): Draft {
  const d = copyDraft(e.draft);
  return d.remindOn ? d : { ...d, remindText: e.ask };
}
