import { Lang, tIn } from '../i18n';
import { Action, blankStage, Daily, Draft, Field, PlanStage, PurposeKind } from './draft';

// 新建、编辑插件的流程：每类用途有哪几步、每一步查什么、按结构认出是哪类用途。都是纯函数，规则和手机 builder_flow.dart 一样

// 第一步「选用途」不在里面；more 是「更多设置」那一页
export type Step = 'logSetup' | 'logTalk' | 'logDaily' | 'logRemind' | 'dailySetup' | 'dailyContent' | 'writeSetup' | 'writeTalk'
  | 'inboxSetup' | 'remindSetup' | 'remindTime' | 'planWish' | 'planStages' | 'result' | 'more';
const STEPS: Record<PurposeKind, Step[]> = {
  log: ['logSetup', 'logTalk', 'logDaily', 'logRemind', 'result'], daily: ['dailySetup', 'dailyContent', 'result'],
  write: ['writeSetup', 'writeTalk', 'result'], inbox: ['inboxSetup', 'result'], remind: ['remindSetup', 'remindTime', 'result'],
  practice: ['planWish', 'planStages', 'result'],
};
export const stepsOf = (kind: PurposeKind): Step[] => STEPS[kind];

// 这几步表达不了的（混着搭过的）返回 null，用「更多设置」改
export function purposeOf(d: Draft): PurposeKind | null {
  const does = (...want: Action[]) => d.abilities.length === want.length && d.abilities.every((a, i) => a.action === want[i]);
  const daily = (...ok: Daily[]) => ok.includes(d.daily);
  const showsRecords = d.hasRecord && d.page === 'records';
  const bare = !d.hasRecord && does() && daily('none') && d.page === 'none'; // 计划和提醒之外什么都没有
  if (d.plan) return bare && !d.remindOn ? 'practice' : null;
  if (showsRecords && does('add_record', 'show_recent') && daily('none', 'records_summary')) return 'log';
  if (d.remindOn) return bare ? 'remind' : null;
  if (showsRecords && does('add_record', 'suggest_tasks') && d.abilities[1].recentDays > 0
    && d.fields.length === 1 && d.fields[0].type === 'text' && daily('none')) return 'inbox';
  if (d.hasRecord) return null;
  if (does('ask_model') && daily('none') && d.page === 'none') return 'write';
  return does() && ((daily('pool') && d.page === 'pool') || (daily('model') && d.page === 'none')) ? 'daily' : null;
}

export type Problem = 'name' | 'glyph' | 'intro' | 'fields' | 'saves' | 'fieldLabel' | 'options' | 'talk' | 'prompt' | 'pool' | 'pageText' | 'nothing'
  | 'tooLong' | 'duplicate' | 'tooMany' | 'tooFewOptions' | 'tooManyOptions' | 'optionTooLong' | 'optionDuplicate' | 'optionLocked' | 'tooManyLines'
  | 'lineTooLong' | 'tooManyAbilities' | 'pagePool' | 'remindTime' | 'remindDay' | 'remindText' | 'tooManyTimes'
  | 'planMissing' | 'planStageName' | 'planPractice' | 'planOutcome' | 'planTooOften' | 'planTooLong';
// path 和后端 issues 的写法一样，比如 record.fields.0.label。missing：还没填，写在按钮上方；否则是填得不对，标在那一处下面
export type Issue = { path: string; problem: Problem; missing: boolean; max?: number };

// 这一步的全部问题；没有问题才能点下一步。lang 是插件的语言；recorded 是已经有记录的插件编辑前要记的几项，选项只能加
export function issuesOf(step: Step, d: Draft, limits: Record<string, number>, lang: Lang, recorded: Field[] = []): Issue[] {
  const out: Issue[] = [];
  const missing = (path: string, problem: Problem) => { out.push({ path, problem, missing: true }); };
  const wrong = (path: string, problem: Problem, limit?: string) => { out.push({ path, problem, missing: false, max: limit === undefined ? undefined : limits[limit] }); };
  const over = (count: number, limit: string) => count > (limits[limit] ?? count);
  const text = (path: string, value: string, limit: string, problem: Problem) => {
    if (!value.trim()) missing(path, problem);
    else if (over(value.trim().length, limit)) wrong(path, 'tooLong', limit);
  };

  const basics = () => {
    text('name', d.name, 'name', 'name');
    if (!d.glyph) missing('icon.glyph', 'glyph');
    else if (!(lang === 'zh' ? /^[\u4e00-\u9fff]$/ : /^[A-Z]{1,2}$/).test(d.glyph)) wrong('icon.glyph', 'glyph');
    text('intro', d.intro, lang === 'zh' ? 'introZh' : 'introEn', 'intro');
  };
  const options = (path: string, all: string[]) => {
    if (!all.length) missing(path, 'options');
    else if (all.length < 2) wrong(path, 'tooFewOptions', 'options');
    else if (over(all.length, 'options')) wrong(path, 'tooManyOptions', 'options');
    else if (all.some((o) => over(o.length, 'optionLabel'))) wrong(path, 'optionTooLong', 'optionLabel');
    else if (new Set(all).size < all.length) wrong(path, 'optionDuplicate');
  };
  const fields = () => {
    if (!d.hasRecord) return;
    if (!d.fields.length) return missing('record.fields', 'fields');
    if (over(d.fields.length, 'fields')) return wrong('record.fields', 'tooMany', 'fields');
    const seen = new Set<string>();
    d.fields.forEach((f, i) => {
      const path = `record.fields.${i}`, label = f.label.trim();
      text(`${path}.label`, f.label, 'fieldLabel', 'fieldLabel');
      if (label && seen.has(label)) wrong(`${path}.label`, 'duplicate');
      seen.add(label);
      if (f.type === 'number' && over(f.unit.trim().length, 'unit')) wrong(`${path}.unit`, 'tooLong', 'unit');
      if (f.type !== 'choice') return;
      const before = recorded.find((r) => f.key && r.key === f.key)?.options ?? [];
      if (before.every((o) => f.options.includes(o))) options(`${path}.options`, f.options);
      else wrong(`${path}.options`, 'optionLocked');
    });
  };
  // 以前建的插件写的是「秘书什么时候用」，没有例句也行
  const talkOf = (i: number) => { if (d.abilities[i].example.trim() || !d.abilities[i].when.trim()) text(`abilities.${i}.example`, d.abilities[i].example, 'example', 'talk'); };
  const promptOf = (i: number) => { if (['ask_model', 'suggest_tasks'].includes(d.abilities[i].action)) text(`abilities.${i}.prompt`, d.abilities[i].prompt, 'prompt', 'prompt'); };
  const talk = () => d.abilities.forEach((_, i) => talkOf(i));
  const prompts = () => d.abilities.forEach((_, i) => promptOf(i));
  const abilities = () => {
    if (over(d.abilities.length, 'abilities')) return wrong('abilities', 'tooManyAbilities', 'abilities');
    d.abilities.forEach((a, i) => {
      if (['add_record', 'show_recent'].includes(a.action) && !d.hasRecord) missing(`abilities.${i}.action`, 'saves');
      if (over(a.when.trim().length, 'when')) wrong(`abilities.${i}.when`, 'tooLong', 'when');
      talkOf(i);
      promptOf(i);
    });
  };
  const daily = () => {
    if (d.daily === 'records_summary' && !d.hasRecord) missing('daily.source', 'saves');
    if (d.daily === 'model') text('daily.prompt', d.dailyPrompt, 'prompt', 'prompt');
    if (d.daily !== 'pool') return;
    if (!d.pool.length) return missing('daily.pool', 'pool');
    if (over(d.pool.length, 'pool')) return wrong('daily.pool', 'tooManyLines', 'pool');
    const long = d.pool.findIndex((line) => over(line.length, 'poolItem'));
    if (long >= 0) wrong(`daily.pool.${long}`, 'lineTooLong', 'poolItem');
  };
  const page = () => {
    if (d.page === 'none' && !d.abilities.length && d.daily === 'none' && !d.remindOn && !d.plan) missing('abilities', 'nothing');
    if (d.page === 'records' && !d.hasRecord) missing('page.show', 'saves');
    if (d.page === 'pool' && d.daily !== 'pool') wrong('page.show', 'pagePool');
    if (d.page === 'text') text('page.text', d.pageText, 'pageText', 'pageText');
  };
  const remindWhen = () => {
    if (!d.remindOn) return;
    if (!d.remindTimes.length) missing('remind.times', 'remindTime');
    else if (over(d.remindTimes.length, 'remindTimes')) wrong('remind.times', 'tooManyTimes', 'remindTimes');
    if (!d.remindDays.length) missing('remind.days', 'remindDay');
  };
  const remindText = () => { if (d.remindOn) text('remind.text', d.remindText, 'remindText', 'remindText'); };
  const needPlan = () => { if (!d.plan) missing('plan', 'planMissing'); };
  const plan = () => {
    if (!d.plan) return;
    const { start, stages } = d.plan, inLang = (limit: string) => limit + (lang === 'zh' ? 'Zh' : 'En');
    stages.forEach((s, i) => {
      const path = `plan.stages.${i}`;
      text(`${path}.name`, s.name, inLang('planStageName'), 'planStageName');
      s.practices.forEach((p, j) => {
        text(`${path}.practices.${j}.title`, p.title, inLang('planPractice'), 'planPractice');
        if (over(p.howTo.trim().length, inLang('planHowTo'))) wrong(`${path}.practices.${j}.howTo`, 'tooLong', inLang('planHowTo'));
      });
      if (over(weeklyTimes(s), 'planTimes')) wrong(`${path}.practices`, 'planTooOften', 'planTimes');
      text(`${path}.outcome`, s.outcome, inLang('planOutcome'), 'planOutcome');
    });
    if (over(planWeeks(stages), 'planTotalWeeks')) wrong('plan.stages', 'planTooLong', 'planTotalWeeks');
    text('plan.start', start, 'example', 'talk');
  };

  const checks: Record<Step, (() => void)[]> = {
    logSetup: [basics, fields], logTalk: [talk], logDaily: [], logRemind: [remindWhen, remindText],
    dailySetup: [basics], dailyContent: [daily], writeSetup: [basics, prompts], writeTalk: [talk], inboxSetup: [basics, talk],
    remindSetup: [basics, remindText], remindTime: [remindWhen], planWish: [needPlan], planStages: [basics, plan], result: [],
    more: [basics, fields, abilities, daily, page, remindWhen, remindText, plan],
  };
  checks[step].forEach((check) => check());
  return out;
}

// 后端返回的问题该回哪一步改。kind 是现在的内容属于哪类用途；返回 null 表示和填的内容无关（已经建满了）
export function stepForPath(kind: PurposeKind | null, path: string): Step | null {
  if (path === 'plugins') return null;
  if (kind === null) return 'more';
  if (kind === 'practice') return /^(name|intro|icon|plan)(\.|$)/.test(path) ? 'planStages' : 'more'; // 名字和图标也在改计划那一步
  if (path === 'name' || path === 'intro' || path.startsWith('icon.')) return stepsOf(kind)[0];
  const talk = /^abilities\..*\.example$/.test(path);
  if (kind === 'log') return path.startsWith('record.') ? 'logSetup' : talk ? 'logTalk' : path.startsWith('remind.') ? 'logRemind' : 'more';
  if (kind === 'daily') return path.startsWith('daily.') ? 'dailyContent' : 'more';
  if (kind === 'write') return path.endsWith('.prompt') ? 'writeSetup' : talk ? 'writeTalk' : 'more';
  if (kind === 'inbox') return talk ? 'inboxSetup' : 'more';
  return path === 'remind.text' ? 'remindSetup' : path.startsWith('remind.') ? 'remindTime' : 'more';
}

// 到点提醒
export const WORKDAYS = [1, 2, 3, 4, 5];
export const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7];
export const remindDays = (days: number[]) => (`${days}` === `${EVERY_DAY}` ? 'every' : `${days}` === `${WORKDAYS}` ? 'workdays' : 'custom');
export const inOrder = (all: string[]) => [...new Set(all)].sort();
export const addTime = (d: Draft, time: string): Draft => ({ ...d, remindTimes: inOrder([...d.remindTimes, time]) });
export const toggleDay = (d: Draft, day: number): Draft =>
  ({ ...d, remindDays: (d.remindDays.includes(day) ? d.remindDays.filter((x) => x !== day) : [...d.remindDays, day]).sort() });

// 到点问的那句，按要记的第一项写；不记东西、还没写记什么时是空的
export function remindLine(d: Draft, lang: Lang): string {
  const item = d.fields[0]?.label.trim();
  if (!item) return '';
  if (d.fields[0].type === 'number') return tIn(lang, 'pluginBuilderAutoRemindNumber', { item });
  if (d.fields[0].type === 'boolean') return tIn(lang, 'pluginBuilderAutoRemindBoolean', { item });
  return d.name.trim() && tIn(lang, 'pluginBuilderAutoRemind', { name: d.name.trim() });
}
// 第一次打开先填好每天 21:00，要记东西的再填好一句问话；关掉再打开，改过的都还在。lang 是插件的语言
export const turnRemind = (d: Draft, on: boolean, lang: Lang): Draft => (!on ? { ...d, remindOn: false } : {
  ...d, remindOn: true, remindTimes: d.remindTimes.length ? d.remindTimes : ['21:00'], remindDays: d.remindDays.length ? d.remindDays : [...EVERY_DAY],
  remindText: d.remindText.trim() ? d.remindText : remindLine(d, lang),
});

// 练习计划：一段里每周一共几次，几段一共几周
const sum = (all: number[]) => all.reduce((a, b) => a + b, 0);
export const weeklyTimes = (s: PlanStage) => sum(s.practices.map((p) => p.timesPerWeek));
export const planWeeks = (stages: PlanStage[]) => sum(stages.map((s) => s.weeks));
// 想开始时说的那句，按名字写；名字本来就以「练」开头的，不再多加一个「练」
export function startLine(d: Draft, lang: Lang): string {
  const name = d.name.trim();
  return name && tIn(lang, name.startsWith('练') ? 'pluginBuilderAutoPlanStartShort' : 'pluginBuilderAutoPlanStart', { name });
}
// 自己写一份：空的一段，想开始时说的那句先写好。lang 是插件的语言
export const addPlan = (d: Draft, lang: Lang): Draft => ({ ...d, plan: { start: startLine(d, lang), stages: [blankStage()] } });
