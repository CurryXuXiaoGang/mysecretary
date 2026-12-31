import { randomBytes } from 'crypto';
import { z } from 'zod';
import type { Language } from '../../i18n/language';
import { t } from '../../i18n/messages';
import type { MessageKey } from '../../i18n/messages';
import type { PluginReminder } from '../plugin.types';
import { planIssues, type RecipePlan } from './recipe-plan';

// ─── 常量 ────────────────────────────────────────────────────────────────────

export const RECIPE_LIMITS = {
  plugins: 20, name: 12, introZh: 30, introEn: 80,
  fields: 6, fieldLabel: 8, unit: 4, options: 6, optionLabel: 8, textValue: 200,
  abilities: 3, when: 60, example: 30, prompt: 500, recentDays: 31,
  pool: 100, poolItem: 200, pageText: 500,
  records: 5000, backfillDays: 30, material: 2000, writeOutput: 2000,
  suggestions: 10, suggestionTitle: 60, durationMin: 5, durationMax: 480,
  recentMaxDays: 31, recentDefaultDays: 7,
  remindTimes: 6, remindText: 100,
  planStages: 6, planPractices: 3, planStageWeeks: 12, planTotalWeeks: 52, planTimes: 7, planMinutesMin: 5, planMinutesMax: 120,
  planStageNameZh: 8, planStageNameEn: 20, planOutcomeZh: 60, planOutcomeEn: 120, planPracticeZh: 20, planPracticeEn: 40,
  planHowToZh: 150, planHowToEn: 300, planWish: 300,
} as const;

export const RECIPE_COLORS = [
  '#7C3AED', '#2563EB', '#0891B2', '#059669',
  '#D97706', '#DC2626', '#DB2777', '#4B5563',
] as const;

// ─── 类型定义 ─────────────────────────────────────────────────────────────────

export type RecipeFieldType = 'text' | 'number' | 'boolean' | 'choice';

export interface RecipeField {
  key: string;
  label: string;
  type: RecipeFieldType;
  unit?: string;
  /** 数字怎么汇总：加起来（不写就是它），或者只看最近一次 */
  agg?: 'sum' | 'latest';
  options?: string[];
}

export type RecipeAction = 'add_record' | 'show_recent' | 'ask_model' | 'suggest_tasks';

export interface RecipeAbility {
  action: RecipeAction;
  when: string;
  example?: string;
  prompt?: string;
  recentDays?: number;
}

export type RecipeDaily =
  | { source: 'pool'; pool: string[]; order: 'sequential' | 'random' }
  | { source: 'model'; prompt: string }
  | { source: 'records_summary' };

export type RecipePage =
  | { show: 'records' }
  | { show: 'pool' }
  | { show: 'text'; text: string };

export interface RecipePackage {
  version: 1;
  language: Language;
  name: string;
  icon: { glyph: string; color: string };
  intro: string;
  record?: { fields: RecipeField[] };
  abilities: RecipeAbility[];
  daily?: RecipeDaily;
  page?: RecipePage;
  remind?: PluginReminder;
  plan?: RecipePlan;
}

export interface RecipeIssue { path: string; reason: string }
// 后端没开 strictNullChecks，按 ok 收窄不了原来的联合；两个分支各带一个可选的 undefined 属性后 check.issues / check.pkg 不用断言就能用
export type RecipeCheck =
  | { ok: true; pkg: RecipePackage; issues?: undefined }
  | { ok: false; issues: RecipeIssue[]; pkg?: undefined };

// ─── 内部辅助 ─────────────────────────────────────────────────────────────────

const HAN_RE = /^[一-鿿]$/;
const EN_GLYPH_RE = /^[A-Z]{1,2}$/;

const FIELD_KEY_RE = /^f\d{1,2}$/;

// 首尾空格在解析时就去掉，后面的长度、重名检查和存库的都是去掉之后的
const trimmed = z.string().trim();

// 只管"形状"（类型、枚举值）；长度、数量、互相依赖的规则在 checkRecipePackage 里逐条查，好给出具体原因
const fieldSchema = z.object({
  key: z.string().optional(),
  label: trimmed,
  type: z.enum(['text', 'number', 'boolean', 'choice']),
  unit: trimmed.optional(),
  agg: z.enum(['sum', 'latest']).optional(),
  options: z.array(trimmed).optional(),
});

const abilitySchema = z.object({
  action: z.enum(['add_record', 'show_recent', 'ask_model', 'suggest_tasks']),
  when: trimmed.optional(),
  example: trimmed.optional(),
  prompt: trimmed.optional(),
  recentDays: z.number().optional(),
});

const dailySchema = z.discriminatedUnion('source', [
  z.object({
    source: z.literal('pool'),
    // 只有空格的行当作没有这一行：以前的表单会把它们存进来，那些插件要照常能用
    pool: z.array(trimmed).transform(lines => lines.filter(line => line !== '')),
    order: z.enum(['sequential', 'random']),
  }),
  z.object({ source: z.literal('model'), prompt: trimmed }),
  z.object({ source: z.literal('records_summary') }),
]);

const pageSchema = z.discriminatedUnion('show', [
  z.object({ show: z.literal('records') }),
  z.object({ show: z.literal('pool') }),
  z.object({ show: z.literal('text'), text: trimmed }),
]);

const remindSchema = z.object({
  times: z.array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)),
  days: z.array(z.number().int().min(1).max(7)),
  text: trimmed,
});

const planSchema = z.object({
  start: trimmed,
  stages: z.array(z.object({
    name: trimmed,
    weeks: z.number().int(),
    outcome: trimmed,
    practices: z.array(
      z.object({ title: trimmed, timesPerWeek: z.number().int(), minutes: z.number().int(), howTo: trimmed.optional() })
        // 没写怎么练的不留空的键
        .transform(({ howTo, ...rest }) => (howTo ? { ...rest, howTo } : rest)),
    ),
  })),
});

const rawSchema = z.object({
  version: z.literal(1),
  language: z.enum(['zh', 'en']),
  name: trimmed,
  icon: z.object({ glyph: trimmed, color: trimmed }),
  intro: trimmed,
  record: z.object({ fields: z.array(fieldSchema) }).optional(),
  abilities: z.array(abilitySchema),
  daily: dailySchema.optional(),
  page: pageSchema.optional(),
  remind: remindSchema.optional(),
  plan: planSchema.optional(),
});

function msg(key: MessageKey, params: Record<string, string | number>, lang: Language): string {
  return t(key, params, lang);
}

// ─── "什么时候用" ──────────────────────────────────────────────────────────────

/** 只写了例句时的"什么时候用"：句式只在后端有这一份，按插件包的语言 */
export function whenFromExample(example: string, language: Language): string {
  return language === 'zh' ? `用户说类似"${example}"的话时` : `When the user says e.g. "${example}"`;
}

/** 给表单看的插件包：按例句生成的"什么时候用"去掉，用户改了例句，保存时重新生成；自己写过的原样留着 */
export function withoutGeneratedWhen(raw: unknown): unknown {
  const abilities = (raw as { abilities?: unknown } | null)?.abilities;
  if (!Array.isArray(abilities)) return raw;
  return {
    ...(raw as object),
    abilities: abilities.map((a: Partial<RecipeAbility> | null) => {
      const example = a?.example;
      if (!example || !(['zh', 'en'] as const).some(lang => a.when === whenFromExample(example, lang))) return a;
      const { when: _generated, ...rest } = a;
      return rest;
    }),
  };
}

/** 说哪句话就会记：第一个写了例句的"记一条"；都没写是 undefined */
export function saveExample(pkg: RecipePackage): string | undefined {
  return pkg.abilities.find(a => a.action === 'add_record' && a.example)?.example;
}

// ─── checkRecipePackage ───────────────────────────────────────────────────────

export function checkRecipePackage(
  raw: unknown,
  packageLanguage: Language,
  messageLanguage: Language,
): RecipeCheck {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, issues: [{ path: '', reason: msg('recipe.invalid.format', {}, messageLanguage) }] };
  }

  // Apply defaults for missing version/language without mutating caller's object
  const withDefaults: Record<string, unknown> = {
    version: 1,
    language: packageLanguage,
    ...(raw as Record<string, unknown>),
  };

  const parsed = rawSchema.safeParse(withDefaults);
  if (!parsed.success) {
    // zod 4：error.issues；每个形状问题报出它的位置，原因统一是"格式不对"
    const reason = msg('recipe.invalid.format', {}, messageLanguage);
    return { ok: false, issues: parsed.error.issues.map(i => ({ path: i.path.join('.'), reason })) };
  }

  const data = parsed.data;
  const lang: Language = data.language;
  const issues: RecipeIssue[] = [];

  function addIssue(path: string, key: MessageKey, params: Record<string, string | number> = {}): void {
    issues.push({ path, reason: msg(key, params, messageLanguage) });
  }

  function needsRecordError(path: string, whatKey: MessageKey): void {
    addIssue(path, 'recipe.invalid.needsRecord', {
      what: msg(whatKey, {}, messageLanguage),
    });
  }

  // 没填和太长分开说；n 是第几项、第几条（从 1 起），用不到的文字不管它
  function checkText(path: string, value: string | undefined, max: number, missing: MessageKey, tooLong: MessageKey, n = 1): void {
    if (!value) addIssue(path, missing, { n });
    else if (value.length > max) addIssue(path, tooLong, { max, n });
  }

  // name
  checkText('name', data.name, RECIPE_LIMITS.name, 'recipe.missing.name', 'recipe.invalid.name');

  // icon.glyph
  if (lang === 'zh' && !HAN_RE.test(data.icon.glyph)) {
    addIssue('icon.glyph', 'recipe.invalid.glyphZh');
  }
  if (lang === 'en' && !EN_GLYPH_RE.test(data.icon.glyph)) {
    addIssue('icon.glyph', 'recipe.invalid.glyphEn');
  }

  // icon.color
  if (!(RECIPE_COLORS as readonly string[]).includes(data.icon.color)) {
    addIssue('icon.color', 'recipe.invalid.color');
  }

  // intro
  const maxIntro = lang === 'zh' ? RECIPE_LIMITS.introZh : RECIPE_LIMITS.introEn;
  checkText('intro', data.intro, maxIntro, 'recipe.missing.intro', 'recipe.invalid.intro');

  // record fields
  const hasRecord = !!data.record;
  if (data.record) {
    const { fields } = data.record;
    if (fields.length === 0) {
      addIssue('record.fields', 'recipe.missing.fields');
    } else if (fields.length > RECIPE_LIMITS.fields) {
      addIssue('record.fields', 'recipe.invalid.fieldCount', { max: RECIPE_LIMITS.fields });
    } else {
      const seenLabels = new Set<string>();
      for (let i = 0; i < fields.length; i++) {
        const f = fields[i];
        const fpath = `record.fields.${i}`;
        checkText(`${fpath}.label`, f.label, RECIPE_LIMITS.fieldLabel, 'recipe.missing.fieldLabel', 'recipe.invalid.fieldLabel', i + 1);
        if (f.label && seenLabels.has(f.label)) {
          addIssue(`${fpath}.label`, 'recipe.invalid.fieldDuplicate', { label: f.label });
        }
        seenLabels.add(f.label);

        if (f.type === 'number') {
          if (f.unit !== undefined && f.unit !== '' && f.unit.length > RECIPE_LIMITS.unit) {
            addIssue(`${fpath}.unit`, 'recipe.invalid.unit', { max: RECIPE_LIMITS.unit });
          }
        } else {
          if (f.unit !== undefined && f.unit !== '') {
            addIssue(`${fpath}.unit`, 'recipe.invalid.unit', { max: RECIPE_LIMITS.unit });
          }
        }

        if (f.type === 'choice') {
          const opts = f.options ?? [];
          if (opts.length < 2 || opts.length > RECIPE_LIMITS.options) {
            addIssue(`${fpath}.options`, 'recipe.invalid.optionCount', { max: RECIPE_LIMITS.options });
          } else {
            const seenOpts = new Set<string>();
            for (const [j, opt] of opts.entries()) {
              checkText(`${fpath}.options`, opt, RECIPE_LIMITS.optionLabel, 'recipe.missing.optionLabel', 'recipe.invalid.optionLabel', j + 1);
              if (opt && seenOpts.has(opt)) addIssue(`${fpath}.options`, 'recipe.invalid.optionDuplicate', { label: opt });
              seenOpts.add(opt);
            }
          }
        }
      }
    }
  }

  // abilities
  if (data.abilities.length > RECIPE_LIMITS.abilities) {
    addIssue('abilities', 'recipe.invalid.abilityCount', { max: RECIPE_LIMITS.abilities });
  } else {
    for (let i = 0; i < data.abilities.length; i++) {
      const a = data.abilities[i];
      const apath = `abilities.${i}`;

      const when = a.when ?? '';
      const ex = a.example ?? '';
      // 两样至少要有一样；只有例句时"什么时候用"由例句生成，见下面整理插件包的地方
      if (!when && !ex) {
        addIssue(`${apath}.example`, 'recipe.missing.example');
      }
      if (when.length > RECIPE_LIMITS.when) {
        addIssue(`${apath}.when`, 'recipe.invalid.when', { max: RECIPE_LIMITS.when });
      }
      if (ex.length > RECIPE_LIMITS.example) {
        addIssue(`${apath}.example`, 'recipe.invalid.example', { max: RECIPE_LIMITS.example });
      }

      if (a.action === 'ask_model' || a.action === 'suggest_tasks') {
        checkText(`${apath}.prompt`, a.prompt, RECIPE_LIMITS.prompt, 'recipe.missing.prompt', 'recipe.invalid.prompt');
        const rd = a.recentDays ?? 0;
        if (!Number.isInteger(rd) || rd < 0 || rd > RECIPE_LIMITS.recentDays) {
          addIssue(`${apath}.recentDays`, 'recipe.invalid.recentDays', { max: RECIPE_LIMITS.recentDays });
        } else if (rd > 0 && !hasRecord) {
          needsRecordError(`${apath}.recentDays`, 'recipe.feature.recentRecords');
        }
      }

      if ((a.action === 'add_record' || a.action === 'show_recent') && !hasRecord) {
        needsRecordError(
          `${apath}.action`,
          `recipe.action.${a.action}` as MessageKey,
        );
      }
    }
  }

  // daily
  if (data.daily) {
    const d = data.daily;
    if (d.source === 'pool') {
      // 只报第一条不合格的
      const long = d.pool.findIndex(line => line.length > RECIPE_LIMITS.poolItem);
      if (d.pool.length === 0) {
        addIssue('daily.pool', 'recipe.missing.pool');
      } else if (d.pool.length > RECIPE_LIMITS.pool) {
        addIssue('daily.pool', 'recipe.invalid.pool', { max: RECIPE_LIMITS.pool });
      } else if (long >= 0) {
        addIssue(`daily.pool.${long}`, 'recipe.invalid.poolItem', { max: RECIPE_LIMITS.poolItem, n: long + 1 });
      }
    } else if (d.source === 'model') {
      checkText('daily.prompt', d.prompt, RECIPE_LIMITS.prompt, 'recipe.missing.prompt', 'recipe.invalid.prompt');
    } else if (d.source === 'records_summary') {
      if (!hasRecord) {
        needsRecordError('daily.source', 'recipe.feature.recordsSummary');
      }
    }
  }

  // page
  if (data.page) {
    const p = data.page;
    if (p.show === 'records') {
      if (!hasRecord) {
        needsRecordError('page.show', 'recipe.feature.pageRecords');
      }
    } else if (p.show === 'pool') {
      if (!data.daily || data.daily.source !== 'pool') {
        addIssue('page.show', 'recipe.invalid.pagePool');
      }
    } else if (p.show === 'text') {
      checkText('page.text', p.text, RECIPE_LIMITS.pageText, 'recipe.missing.pageText', 'recipe.invalid.pageText');
    }
  }

  // remind：重复的时间和星期几只留一个，排好序；数量按去掉重复以后的算
  const remind = data.remind && {
    times: [...new Set(data.remind.times)].sort(),
    days: [...new Set(data.remind.days)].sort(),
    text: data.remind.text,
  };
  if (remind) {
    if (remind.times.length === 0) addIssue('remind.times', 'recipe.missing.remindTime');
    else if (remind.times.length > RECIPE_LIMITS.remindTimes) {
      addIssue('remind.times', 'recipe.invalid.remindTimes', { max: RECIPE_LIMITS.remindTimes });
    }
    if (remind.days.length === 0) addIssue('remind.days', 'recipe.missing.remindDay');
    checkText('remind.text', remind.text, RECIPE_LIMITS.remindText, 'recipe.missing.remindText', 'recipe.invalid.remindText');
  }

  // plan
  if (data.plan) planIssues(data.plan, lang, addIssue);

  // empty check: at least one of abilities / daily / page / remind / plan
  if (data.abilities.length === 0 && !data.daily && !data.page && !remind && !data.plan) {
    addIssue('', 'recipe.invalid.empty');
  }

  if (issues.length > 0) {
    return { ok: false, issues };
  }

  // 整理成干净的插件包：存进库里的就是这一份（多余的键在 zod 解析时已经去掉）
  const record = data.record
    ? {
        fields: assignFieldKeys(data.record.fields).map((f): RecipeField => ({
          key: f.key,
          label: f.label,
          type: f.type,
          ...(f.type === 'number' && f.unit ? { unit: f.unit } : {}),
          ...(f.type === 'number' && f.agg ? { agg: f.agg } : {}),
          ...(f.type === 'choice' ? { options: f.options } : {}),
        })),
      }
    : undefined;

  const abilities = data.abilities.map((a): RecipeAbility => {
    const usesPrompt = a.action === 'ask_model' || a.action === 'suggest_tasks';
    return {
      action: a.action,
      when: a.when || whenFromExample(a.example ?? '', lang),
      ...(a.example ? { example: a.example } : {}),
      ...(usesPrompt ? { prompt: a.prompt } : {}),
      ...(usesPrompt && a.recentDays ? { recentDays: a.recentDays } : {}),
    };
  });

  const pkg: RecipePackage = {
    version: 1,
    language: lang,
    name: data.name,
    icon: { glyph: data.icon.glyph, color: data.icon.color },
    intro: data.intro,
    ...(record ? { record } : {}),
    abilities,
    ...(data.daily ? { daily: data.daily as RecipeDaily } : {}),
    ...(data.page ? { page: data.page as RecipePage } : {}),
    ...(remind ? { remind } : {}),
    ...(data.plan ? { plan: data.plan } : {}),
  };

  return { ok: true, pkg };
}

// ─── assignFieldKeys ──────────────────────────────────────────────────────────

// 按 key 认字段：改名不换 key，记录按 key 存值，所以改名不影响旧记录
export function assignFieldKeys<F extends { key?: string }>(
  fields: F[],
  existing?: Array<{ key: string }>,
): Array<F & { key: string }> {
  const existingKeys = new Set(existing?.map(f => f.key) ?? []);
  const taken = new Set<string>();
  const keepable = (key: string | undefined): key is string =>
    !!key && FIELD_KEY_RE.test(key) && !taken.has(key) && (!existing || existingKeys.has(key));

  // 先认出能保留的 key，再给其余字段分配，免得新分配的 key 抢了后面字段要保留的 key
  const kept = fields.map(f => {
    if (keepable(f.key)) {
      taken.add(f.key);
      return f.key;
    }
    return null;
  });
  return fields.map((f, i) => {
    let key = kept[i];
    if (key === null) {
      let n = 1;
      while (taken.has(`f${n}`) || existingKeys.has(`f${n}`)) n++;
      key = `f${n}`;
      taken.add(key);
    }
    return { ...f, key };
  });
}

// ─── newRecipeId ──────────────────────────────────────────────────────────────

const ID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';

export function newRecipeId(): string {
  const bytes = randomBytes(8);
  let suffix = '';
  for (let i = 0; i < 8; i++) {
    suffix += ID_CHARS[bytes[i] % 36];
  }
  return `u-${suffix}`;
}
