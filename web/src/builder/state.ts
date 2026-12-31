import { Lang } from '../i18n';
import { applyAuto, Auto, editAuto, planReplaced, startAuto } from './autofill';
import { Action, BuilderInfo, Draft, Field, Plan, Purpose, readDraft, readPlan, startExample, writeDraft } from './draft';
import { addPlan, Issue, issuesOf, purposeOf, Step, stepForPath, stepsOf } from './flow';

// 新建、编辑一个插件的全部状态，能存成文字：刷新、去登录再回来，从这里接着填。规则和手机 builder_controller.dart 一样
type Tried = { prompt: string; material: string; text?: string; reason?: string }; // text 是写出来的，reason 是没写出来的原因
type Work = {
  draft: Draft; auto: Auto | null; // 编辑时，以前写好的都算用户自己写的：没有代填，或者只管按计划写的那句简介
  material: string; // 试写时给它的内容；按周练习的是「想练什么」那段话
  start: string; // 一开始的样子，用来认出改过没有
  tried?: Tried; failed?: Tried;
  byAi?: boolean; // 这份计划是 AI 起草的
  draftError?: string; // 上一次没起草出来的原因
};
export type State = {
  pluginId: string | null; lang: Lang; // 插件的语言：新建时是选的那个例子的语言，编辑时是插件自己的
  recorded: Field[]; // 已经有记录的插件，编辑前要记的几项：不能删、不能改类型，选项只能加
  reminded: boolean; // 编辑前就设了提醒：关掉、删掉时，手机要等下次打开 App 才停
  planned: boolean; // 编辑前就有计划：练习可能已经排进日程了
  before: { action: Action; example: string; when: string; recentDays: number; id: string }[]; // 编辑前的每项本事，改了又改回来时用
  purpose: Purpose | null; works: Record<string, Work>; exampleId: string; // 各个例子改到什么样都留着
  step: Step | null; // null 是第一步「选用途」
  detour: boolean; // 从最后一步点进「更多设置」：返回时回最后一步
  visit: number; // 每换一步加一：取来的样子只给那一次用
  removed?: Plan; // 「更多设置」里刚去掉的那份计划：点错了再加，还是它。离开这一页就不留了
};
export type Act =
  | { type: 'choose'; purpose: Purpose } | { type: 'example'; id: string } | { type: 'edit'; change: (d: Draft) => Draft }
  | { type: 'say'; index: number; text: string } | { type: 'does'; index: number; action: Action } | { type: 'material'; text: string }
  | { type: 'next' } | { type: 'back' } | { type: 'more' } | { type: 'fix'; path: string }
  | ({ type: 'tried'; exampleId: string } & Tried)
  | { type: 'ownPlan' } | { type: 'drafted'; exampleId: string; plan?: { name: string; start: string; stages: unknown[] }; reason?: string };

const look = (draft: Draft, material: string) => JSON.stringify([writeDraft(draft), material]);
const work = (draft: Draft, auto: Auto | null, material: string): Work => ({ draft, auto, material, start: look(draft, material) });

export const startNew = (lang: Lang): State =>
  ({ pluginId: null, lang, recorded: [], reminded: false, planned: false, before: [], purpose: null, works: {}, exampleId: '', step: null, detour: false, visit: 0 });

// 认得出是哪类用途就从那一类的第 2 步开始，认不出的直接打开「更多设置」
export function editing(pluginId: string, pkg: unknown, hasRecords: boolean, uiLang: Lang, info: BuilderInfo): State {
  const draft = readDraft(pkg), language = (pkg as { language?: unknown } | null)?.language, kind = purposeOf(draft);
  const lang = language === 'zh' || language === 'en' ? language : uiLang;
  const s: State = {
    ...startNew(lang), pluginId, recorded: hasRecords ? draft.fields : [], reminded: draft.remindOn, planned: draft.plan !== null,
    before: draft.abilities.map(({ id, action, example, when, recentDays }) => ({ id, action, example, when, recentDays })),
    purpose: info.purposes.find((p) => p.kind === kind) ?? null, works: { '': work(draft, editAuto(draft, lang), '') },
  };
  return { ...s, step: steps(s)[0] };
}

export const current = (s: State) => s.works[s.exampleId];
// 现在的内容还能用这一类的几步改；混着搭过的只能用「更多设置」改
const kindNow = (s: State) => {
  const kind = s.purpose?.kind, draft = s.works[s.exampleId]?.draft;
  if (!kind || !draft) return null;
  // 新建按周练习先问想练什么，那时还没有计划：当作有了来认。编辑时没有那一步，去掉了计划只能在「更多设置」里加回来
  const plan = draft.plan ?? (kind === 'practice' && s.pluginId === null ? { start: '', stages: [] } : null);
  return purposeOf({ ...draft, plan }) === kind ? kind : null;
};
// 现在走得到的几步：编辑时不再起草，没有「想练什么」；没有计划时，没有改计划那一步
const steps = (s: State): Step[] => {
  const kind = kindNow(s);
  if (!kind) return ['more', 'result'];
  const skip = s.pluginId !== null ? 'planWish' : current(s).draft.plan ? null : 'planStages';
  return stepsOf(kind).filter((x) => x !== skip);
};
// 第几步、一共几步；第一步、「更多设置」和混着搭过的没有
export const progressOf = (s: State): [number, number] | null => {
  const kind = kindNow(s), all = kind ? stepsOf(kind) : [];
  return kind && s.step !== null && s.step !== 'more' ? [all.indexOf(s.step) + 2, all.length + 1] : null;
};
// 在开头那一步，再返回就离开这一页：新建是第一步，编辑是打开时的那一步
export const atEntry = (s: State) => (s.pluginId === null ? s.step === null : !s.detour && s.step === steps(s)[0]);
export const issuesNow = (s: State, info: BuilderInfo): Issue[] => (s.step === null ? [] : issuesOf(s.step, current(s).draft, info.limits, s.lang, s.recorded));
// 该回哪一步改；那一步现在走不到的，去「更多设置」
export const stepFor = (s: State, path: string) => {
  const step = stepForPath(kindNow(s), path);
  return step === null || steps(s).includes(step) ? step : 'more';
};
export const isDirty = (s: State) => Object.values(s.works).some((w) => look(w.draft, w.material) !== w.start);
// 发给后端的：带上插件自己的语言，界面是别的语言时，检查还按插件的来
export const packageOf = (s: State, change: Partial<Draft> = {}) => ({ language: s.lang, ...writeDraft({ ...current(s).draft, ...change }) });
// 试写写出来的。要求改了就不再用，改回一模一样的又有；后来再试没写出来，上次写好的也还在
export const triedFor = (s: State, prompt: string): Tried | undefined => {
  const { tried } = current(s);
  return tried?.prompt === prompt.trim() ? tried : undefined;
};

export function reduce(s: State, act: Act, info: BuilderInfo): State {
  const go = (step: Step | null, detour = false): State => ({ ...s, step, detour, visit: s.visit + 1, removed: undefined });
  const open = (from: State, purpose: Purpose, id: string): State => {
    if (from.works[id]) return { ...from, exampleId: id };
    const example = purpose.examples.find((e) => e.id === id)!, begin = startExample(example);
    const { draft, auto } = applyAuto(begin, startAuto(purpose, from.lang, begin));
    return { ...from, exampleId: id, works: { ...from.works, [id]: work(draft, auto, example.sample) } };
  };
  const set = (id: string, change: Partial<Work>): State => ({ ...s, works: { ...s.works, [id]: { ...s.works[id], ...change } } });
  // 改草稿都走这里：改完把还归我们管的几处代填一遍
  const edit = (change: (d: Draft) => Draft): State => {
    const { draft, auto, byAi } = current(s), next = change(draft);
    const added = !draft.plan && next.plan && next.plan !== s.removed; // 新加的一份是自己写的；放回刚去掉的那份，是谁写的还照旧
    return {
      ...set(s.exampleId, { ...(auto ? applyAuto(next, auto) : { draft: next }), byAi: byAi && !added }),
      removed: draft.plan && !next.plan ? draft.plan : s.removed,
    };
  };
  // 放进一份新的计划，看的还是这个例子就往下走
  const putPlan = (id: string, draft: Draft, byAi: boolean): State => {
    const next = set(id, { ...planReplaced(draft, s.works[id].auto!, byAi), byAi, draftError: undefined });
    return s.step === 'planWish' && s.exampleId === id ? { ...next, step: 'planStages', visit: s.visit + 1 } : next;
  };
  const ability = (index: number, change: (a: Draft['abilities'][number]) => Partial<Draft['abilities'][number]>) => edit((d) => ({
    ...d, abilities: d.abilities.map((a, i) => {
      if (i !== index) return a;
      const next = { ...a, ...change(a) }, was = s.before.find((b) => b.id === a.id);
      // 换了说法、换了做法，「秘书什么时候用」由后端按新的重写；改回原来的，原来写的也回来
      return { ...next, when: was?.action === next.action && was.example.trim() === next.example.trim() ? was.when : '' };
    }),
  }));

  switch (act.type) {
    case 'choose': { // 再选同一类保留填过的，选另一类从头开始
      const same = s.purpose?.kind === act.purpose.kind;
      const next = same ? s : open({ ...s, lang: info.lang, purpose: act.purpose, works: {} }, act.purpose, act.purpose.examples[0].id);
      return { ...next, step: steps(next)[0], detour: false, visit: s.visit + 1 };
    }
    case 'example': return open(s, s.purpose!, act.id);
    case 'edit': return edit(act.change);
    case 'say': return ability(act.index, () => ({ example: act.text }));
    case 'does': return ability(act.index, (a) => {
      const was = s.before.find((b) => b.id === a.id);
      // 整理成任务默认带上还存着的内容，不然整理不出什么
      return { action: act.action, recentDays: was?.action === act.action ? was.recentDays : act.action === 'suggest_tasks' ? info.limits.recentDays ?? 31 : 0 };
    });
    case 'material': return set(s.exampleId, { material: act.text, draftError: undefined });
    case 'next': return go(s.step === 'more' ? 'result' : steps(s)[steps(s).indexOf(s.step!) + 1]);
    case 'back': {
      const all = steps(s), i = all.indexOf(s.step!);
      // i 小于 0：在「更多设置」里混着搭过、又改回来，这一类的几步里没有「更多设置」。也回最后一步
      return go(s.detour || i < 0 ? 'result' : all[i - 1] ?? null);
    }
    case 'more': return go('more', true);
    case 'fix': { const step = stepFor(s, act.path); return step ? go(step, step === 'more') : s; }
    case 'tried': {
      const { exampleId, prompt, material, text, reason } = act;
      return s.works[exampleId] ? set(exampleId, reason === undefined ? { tried: { prompt, material, text }, failed: undefined } : { failed: { prompt, material, reason } }) : s;
    }
    case 'ownPlan': return putPlan(s.exampleId, addPlan(current(s).draft, s.lang), false);
    case 'drafted': {
      const { exampleId, plan, reason } = act, { draft } = s.works[exampleId] ?? {};
      if (!draft || s.purpose?.kind !== 'practice') return s; // 等的时候换了用途：别的几类也有叫 own 的例子
      return plan ? putPlan(exampleId, { ...draft, name: plan.name, plan: readPlan(plan) }, true) : set(exampleId, { draftError: reason });
    }
  }
}
