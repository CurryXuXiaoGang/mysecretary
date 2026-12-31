import { Key, Lang, tIn } from '../i18n';
import { Draft, Purpose } from './draft';
import { planWeeks, remindLine, startLine, weeklyTimes } from './flow';

// 替用户配好图标上的字、简介、「自己定」的两句话、到点问的那句和想开始时说的那句，随填的内容变；用户自己改过（包括清空）的那一处以后不再动。
// 规则和手机 builder_flow.dart 的 AutoFill 一样。整份能存成文字，刷新以后接着用
type Slot = 'glyph' | 'intro' | 'say' | 'ask' | 'remind' | 'start';
export type Auto = {
  purpose: Pick<Purpose, 'kind' | 'glyph'>; lang: Lang;
  example: Pick<Draft, 'name' | 'glyph' | 'intro' | 'daily'> & { item: string };
  filled: Partial<Record<Slot, string>>; // 还归我们管的几处，和上次填的内容
};

const itemOf = (d: Draft) => d.fields[0]?.label.trim() ?? '';
const actions = { say: 'add_record', ask: 'show_recent' } as const;
// 这句话属于哪一项本事；在「更多设置」里删掉或换了做法就没有了
const abilityAt = (d: Draft, slot: 'say' | 'ask') => d.abilities.findIndex((a) => a.action === actions[slot]);
const read = (d: Draft, slot: Slot) => (slot === 'say' || slot === 'ask' ? d.abilities[abilityAt(d, slot)]?.example
  : slot === 'start' ? d.plan?.start : d[slot === 'remind' ? 'remindText' : slot]);
const write = (d: Draft, slot: Slot, value: string): Draft => {
  if (slot === 'start') return { ...d, plan: { ...d.plan!, start: value } };
  if (slot !== 'say' && slot !== 'ask') return { ...d, [slot === 'remind' ? 'remindText' : slot]: value };
  const at = abilityAt(d, slot);
  return { ...d, abilities: d.abilities.map((a, i) => (i === at ? { ...a, example: value } : a)) };
};

function glyphOf({ example, lang, purpose }: Auto, name: string) {
  if (name === example.name && example.glyph) return example.glyph;
  return (lang === 'zh' ? /[\u4e00-\u9fff]/ : /[A-Za-z]/).exec(name)?.[0].toUpperCase() ?? purpose.glyph;
}
function introOf({ example, lang, purpose: { kind } }: Auto, d: Draft) {
  const item = itemOf(d);
  // 内容还是例子原来的：用例子的简介。「每天给我一条」换了内容从哪来也算改过
  if (example.intro && d.name.trim() === example.name && item === example.item && (kind !== 'daily' || d.daily === example.daily)) return example.intro;
  if (kind === 'practice') return planIntroOf(lang, d);
  const line: Record<typeof kind, Key> = {
    log: item ? 'pluginBuilderAutoIntroLog' : 'pluginBuilderAutoIntroLogEmpty', daily: d.daily === 'model' ? 'pluginBuilderAutoIntroDailyAi' : 'pluginBuilderAutoIntroDaily',
    write: 'pluginBuilderAutoIntroWrite', inbox: 'pluginBuilderAutoIntroInbox', remind: 'pluginBuilderAutoIntroRemind',
  };
  return tIn(lang, line[kind], { item });
}
// 一共几周、每周几次，各段不一样时写成 3–4；还没有计划时空着
function planIntroOf(lang: Lang, { plan }: Draft) {
  if (!plan) return '';
  const times = plan.stages.map(weeklyTimes), low = Math.min(...times), high = Math.max(...times);
  return tIn(lang, 'pluginBuilderAutoIntroPlan', { weeks: planWeeks(plan.stages), times: low === high ? low : `${low}–${high}` });
}
function sayOf(lang: Lang, d: Draft) {
  const item = itemOf(d);
  if (!item) return '';
  const { type, unit, options } = d.fields[0];
  if (type === 'number') return tIn(lang, 'pluginBuilderAutoSayNumber', { item, unit: unit.trim() }).trim();
  if (type === 'boolean') return tIn(lang, 'pluginBuilderAutoSayBoolean', { item });
  if (type === 'choice' && options.length) return tIn(lang, 'pluginBuilderAutoSayChoice', { item, option: options[0] });
  return tIn(lang, 'pluginBuilderAutoSayText', { item });
}
const valuesOf = (auto: Auto, d: Draft): Partial<Record<Slot, string>> => ({
  glyph: glyphOf(auto, d.name.trim()), intro: introOf(auto, d),
  ...(auto.purpose.kind === 'log' ? {
    say: sayOf(auto.lang, d), ask: d.name.trim() && tIn(auto.lang, 'pluginBuilderAutoAsk', { name: d.name.trim() }), remind: remindLine(d, auto.lang),
  } : auto.purpose.kind === 'practice' ? { start: startLine(d, auto.lang) } : {}),
});

// example 是例子原来的草稿。图标和简介总归我们管；别的几处，例子空着、或者写的正好和算出来的一样，才归我们管
export function startAuto({ kind, glyph }: Purpose, lang: Lang, example: Draft): Auto {
  const auto: Auto = {
    purpose: { kind, glyph }, lang, filled: {},
    example: { name: example.name, glyph: example.glyph, intro: example.intro, daily: example.daily, item: itemOf(example) },
  };
  for (const [slot, value] of Object.entries(valuesOf(auto, example)) as [Slot, string][]) {
    const own = read(example, slot) ?? '';
    if (slot === 'glyph' || slot === 'intro' || !own || own === value) auto.filled[slot] = own;
  }
  return auto;
}

// 编辑时，以前写好的都算用户自己写的；只有简介，存着的正好是按这份计划写的，才接着归我们管。lang 是插件的语言
export const editAuto = (d: Draft, lang: Lang): Auto | null => (d.plan && d.intro === planIntroOf(lang, d) ? {
  purpose: { kind: 'practice', glyph: '' }, lang, filled: { intro: d.intro },
  example: { name: '', glyph: '', intro: '', daily: 'none', item: '' }, // 没有例子的简介可用：名字没变时也按计划写
} : null);

// 草稿改了之后调用：和上次填的不一样，就是用户自己改过，以后不再管
export function applyAuto(draft: Draft, auto: Auto): { draft: Draft; auto: Auto } {
  const values = valuesOf(auto, draft);
  const filled: Auto['filled'] = {};
  let next = draft;
  for (const [slot, last] of Object.entries(auto.filled) as [Slot, string][]) {
    if (slot === 'start' && !draft.plan) { filled[slot] = last; continue; } // 「更多设置」里去掉了计划，还可能放回同一份：先不动，也不放手
    if (read(draft, slot) !== last) continue;
    filled[slot] = values[slot]!;
    next = write(next, slot, values[slot]!);
  }
  return { draft: next, auto: { ...auto, filled } };
}

// 计划换了一份之后调用。自己写的，想开始时说的那句归我们管、跟着名字变；AI 起草的给了一句，算用户写好的
export function planReplaced(draft: Draft, auto: Auto, byAi: boolean) {
  const { start: _, ...filled } = auto.filled;
  return applyAuto(draft, { ...auto, filled: byAi ? filled : { ...filled, start: draft.plan!.start } });
}
