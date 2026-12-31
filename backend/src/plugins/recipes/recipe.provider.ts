// backend/src/plugins/recipes/recipe.provider.ts
import { createHash } from 'crypto';
import { Logger } from '@nestjs/common';
import { z } from 'zod';
import type { EntityManager } from 'typeorm';
import type { Language } from '../../i18n/language';
import type { CreditService } from '../../billing/credit.service';
import { dateToCN } from '../../common/date.util';
import { cutText } from '../../common/text.util';
import { t } from '../../i18n/messages';
import { planPageBlocks, planStageCards, planStagesForModel } from '../goal-plans/plan-pages';
import type { PracticePlan } from '../goal-plans/practice-plan';
import { PLUGIN_LIMITS, validateActionResult, validateChatCard, validatePage } from '../plugin-output';
import {
  buildRecipeManifest, recipeCapabilityNames, recipeCapabilityDescription, storedCapabilityDescription, viewPlanDescription,
} from './recipe-manifest';
import { chartKind, chartRecordsFrom, chartSentence, recipeCharts } from './recipe-chart';
import { remindLine } from './recipe-remind';
import { RECIPE_LIMITS, saveExample, type RecipePackage, type RecipeField, type RecipeDaily } from './recipe-package';
import { toPracticePlan } from './recipe-plan';
import type { AuthorPromptOutput, RecipeModel } from './recipe-model';
import { runAuthorPrompt, parseSuggestions } from './recipe-model';
import type { RecipeRecord, RecipeRecordsService, RecipeRecordBook } from './recipe-records.service';
import { RecipeRecordError } from './recipe-records.service';
import { latestOf, mondayOf, numbersOf, subDays, sumOf, summaryText } from './recipe-stats';
import type {
  PluginProvider, PluginCapability, PluginManifest, PluginUserContext,
  PluginActionRequest, PluginAudience,
} from '../plugin.types';
import type { PluginActionResult, PluginBlock, PluginChart, PluginChatCard, PluginPage } from '../plugin-output';

export interface RecipeDeps {
  records: RecipeRecordsService;
  credits: Pick<CreditService, 'hasBalance' | 'consume'>;
  model: RecipeModel;
}

// ── 辅助函数 ──────────────────────────────────────────────────────────────────

/** sha256(JSON.stringify(daily)) 十六进制，64 字符 */
export function dailySettingsHash(daily: RecipeDaily): string {
  return createHash('sha256').update(JSON.stringify(daily)).digest('hex');
}

/**
 * 打乱时第 round 轮（从 0 起）的顺序，返回第几条的下标：按编号和轮次算出来，不存，再算一次也一样。
 * 新一轮的第一条和上一轮最后一条相同时把头两条对调；只有两条时每轮用同一个顺序，不然换轮时会连着两次一样
 */
export function shuffledOrder(pluginId: string, round: number, size: number): number[] {
  const shuffle = (r: number) => Array.from({ length: size }, (_, i) => i)
    .map(i => ({ i, rank: createHash('sha256').update(`${pluginId}|${r}|${i}`).digest('hex') }))
    .sort((x, y) => (x.rank < y.rank ? -1 : 1))
    .map(x => x.i);
  if (size <= 2) return shuffle(0);
  const order = shuffle(round);
  if (round > 0 && order[0] === shuffle(round - 1)[size - 1]) [order[0], order[1]] = [order[1], order[0]];
  return order;
}

const logger = new Logger('RecipeProvider');

/** 比任何记录都早的合法日期，取"全部记录"时用（PostgreSQL 没有公元 0 年，'0000-01-01' 会报错） */
const FIRST_DAY = '1970-01-01';
/** 看最近、带给模型、列出还存着的、插件页最多各取这么多条 */
const LIST_LIMIT = 50;
/** 一次最多拿走几条 */
const REMOVE_LIMIT = 20;
/** "已拿走"卡片上每条最多显示几个字：20 条都写满也不超过整张卡片 64 KB 的上限（最多 20 × 400 × 6 字节，控制字符转义后占 6 个） */
const REMOVED_LINE_MAX = 400;

function dataToLabels(data: Record<string, unknown>, fields: RecipeField[]): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const f of fields) {
    if (data[f.key] !== undefined) result[f.label] = data[f.key];
  }
  return result;
}

/** "2杯"；英文单位空一格："2 cups" */
function withUnit(value: string | number, unit = ''): string {
  return /^[a-z]/i.test(unit) ? `${value} ${unit}` : `${value}${unit}`;
}

function formatItems(data: Record<string, unknown>, fields: RecipeField[], language: Language): string {
  // 只有一个文字字段（比如收集箱）时，"内容 周五前交报销单"里的字段名是多余的
  if (fields.length === 1 && fields[0].type === 'text') return String(data[fields[0].key] ?? '');
  const sep = language === 'zh' ? '，' : ', ';
  return fields
    .filter(f => data[f.key] !== undefined)
    .map(f => {
      const val = data[f.key];
      const displayVal =
        typeof val === 'boolean'
          ? t(val ? 'recipe.yes' : 'recipe.no', {}, language)
          : withUnit(String(val), f.unit);
      return `${f.label} ${displayVal}`;
    })
    .join(sep);
}

/** 正在写的那几份。还没写完又来取（打开聊天、切走、再切回来）时等同一份，不再写一遍、不再扣点；后端只有一个实例，记在进程里就够 */
const writing = new Map<string, Promise<string>>();

function onlyOnce(key: string, write: () => Promise<string>): Promise<string> {
  const running = writing.get(key);
  if (running) return running;
  const job = write().finally(() => writing.delete(key));
  writing.set(key, job);
  return job;
}

// ── RecipeProvider ────────────────────────────────────────────────────────────

export class RecipeProvider implements PluginProvider {
  readonly manifest: PluginManifest;
  readonly capabilities: PluginCapability[];
  /** 只在插件包有每日卡片时由构造函数赋值；没有时是 undefined，运行时的 dailyCards 会跳过 */
  readonly dailyCard?: (ctx: PluginUserContext) => Promise<PluginChatCard>;
  /** 只在插件包有练习计划时有 */
  readonly practicePlan?: PracticePlan;

  constructor(
    readonly id: string,
    readonly ownerId: string,
    readonly pkg: RecipePackage,
    private readonly deps: RecipeDeps,
  ) {
    this.manifest = buildRecipeManifest(id, pkg);
    if (pkg.plan) this.practicePlan = toPracticePlan(id, pkg);
    this.capabilities = this._buildCapabilities();
    if (pkg.daily) {
      const daily = pkg.daily;
      this.dailyCard = ctx => this.makeDailyCard(ctx, daily);
    }
  }

  isAvailableTo(audience: PluginAudience): boolean {
    return audience.userId === this.ownerId;
  }

  private _buildCapabilities(): PluginCapability[] {
    const { pkg, id, deps } = this;
    const names = recipeCapabilityNames(pkg);
    const caps: PluginCapability[] = [];

    for (const ability of pkg.abilities) {
      const action = ability.action;
      // 每项本事正好生成一项能力，所以 caps.length 就是这项本事的序号
      const capName = names[caps.length];

      if (action === 'add_record') {
        const shape: Record<string, z.ZodTypeAny> = {};
        for (const f of pkg.record!.fields) {
          let s: z.ZodTypeAny;
          if (f.type === 'text') s = z.string().max(RECIPE_LIMITS.textValue);
          else if (f.type === 'number') s = z.number();
          else if (f.type === 'boolean') s = z.boolean();
          else s = z.enum(f.options as [string, ...string[]]);
          shape[f.key] = s.optional().describe(`${f.label}${f.unit ? '（' + f.unit + '）' : ''}${f.options ? '：' + f.options.join('/') : ''}`);
        }
        // 只给模型看的说明跟插件包的语言走（英文插件的工具说明里不夹中文）
        shape['date'] = z.string().optional().describe(
          pkg.language === 'zh'
            ? `记录属于哪一天，YYYY-MM-DD，只能是今天或之前 ${RECIPE_LIMITS.backfillDays} 天内；不填就是今天`
            : `The day this record belongs to, YYYY-MM-DD, today or within the last ${RECIPE_LIMITS.backfillDays} days; leave empty for today`,
        );
        caps.push({
          name: capName,
          description: recipeCapabilityDescription(pkg, ability),
          changesData: true,
          schema: z.object(shape),
          invoke: async (ctx, args) => {
            const book: RecipeRecordBook = deps.records.bookFor(ctx.userId, id);
            const today = dateToCN(ctx.now, ctx.timezone);
            const day = typeof args['date'] === 'string' && args['date'] !== '' ? args['date'] : today;
            // 日期只能是今天或之前 30 天内（YYYY-MM-DD 字符串可以直接比大小）
            if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > today || day < subDays(today, RECIPE_LIMITS.backfillDays)) {
              return { result: { error: t('recipe.record.badDate', { max: RECIPE_LIMITS.backfillDays }, ctx.language) } };
            }
            const values: Record<string, unknown> = {};
            for (const f of pkg.record!.fields) {
              if (args[f.key] !== undefined) values[f.key] = args[f.key];
            }
            try {
              const record = await book.add(day, values, pkg.record!.fields, ctx.language);
              const items = formatItems(record.data, pkg.record!.fields, ctx.language);
              const card = validateChatCard({
                title: pkg.name,
                blocks: [{ type: 'text', text: t('recipe.saved', { items }, ctx.language) }],
              });
              return {
                result: { saved: { day: record.day, values: dataToLabels(record.data, pkg.record!.fields) } },
                card,
              };
            } catch (err) {
              if (err instanceof RecipeRecordError) {
                return { result: { error: (err as RecipeRecordError).reason } };
              }
              throw err;
            }
          },
        });
      } else if (action === 'show_recent') {
        caps.push({
          name: capName,
          description: recipeCapabilityDescription(pkg, ability),
          changesData: false,
          schema: z.object({
            days: z.number().int().min(1).max(RECIPE_LIMITS.recentMaxDays).optional().describe(
              pkg.language === 'zh'
                ? `看最近几天的，含今天；不填是 ${RECIPE_LIMITS.recentDefaultDays}。问"这周""上周"的不用管这个，看结果里的 thisWeek、lastWeek`
                : `How many days to look back, today included; ${RECIPE_LIMITS.recentDefaultDays} if omitted. For "this week" or "last week" use thisWeek or lastWeek in the result`,
            ),
          }),
          invoke: async (ctx, args) => {
            const book: RecipeRecordBook = deps.records.bookFor(ctx.userId, id);
            const today = dateToCN(ctx.now, ctx.timezone);
            const days = typeof args['days'] === 'number' ? args['days'] : RECIPE_LIMITS.recentDefaultDays;
            const fromDay = subDays(today, days - 1);
            // 条数和合计按这几天的全部记录算，列出来的才限 50 条。
            // "这周""上周"从周一算起，和每日汇总一样：最近 7 天跨着两周，秘书拿它答哪一周都不对
            const monday = mondayOf(today);
            const lastMonday = subDays(monday, 7);
            // 图可能要看得更早，一次取够
            const starts = [fromDay, lastMonday, chartRecordsFrom(pkg.record!.fields, today, days) ?? fromDay];
            const all = await book.recent(starts.sort()[0], RECIPE_LIMITS.records);
            const records = all.filter(r => r.day >= fromDay);
            const numberFields = pkg.record!.fields.filter(f => f.type === 'number');
            const sumFields = numberFields.filter(f => f.agg !== 'latest');
            const latestFields = numberFields.filter(f => f.agg === 'latest');

            const daysArr = [...new Set(records.map(r => r.day))].map(day => {
              const ofDay = records.filter(r => r.day === day);
              return {
                day,
                count: ofDay.length,
                ...(sumFields.length > 0 ? { sums: numbersOf(sumFields, ofDay, sumOf) } : {}),
                ...(latestFields.length > 0 ? { latest: numbersOf(latestFields, ofDay, latestOf) } : {}),
              };
            });
            const totalsOf = (of: RecipeRecord[]) => {
              const totals = numbersOf(sumFields, of, sumOf);
              return Object.keys(totals).length > 0 ? { totals } : {};
            };
            const weekOf = (from: string, to: string) => {
              const ofWeek = all.filter(r => r.day >= from && r.day <= to);
              return { from, to, count: ofWeek.length, ...totalsOf(ofWeek) };
            };

            const recordsOut = records.slice(0, LIST_LIMIT).map(r => ({
              day: r.day,
              values: dataToLabels(r.data, pkg.record!.fields),
            }));

            // 有图就不再逐天列：点图上的某一天就看得到那天的数
            const charts = recipeCharts(id, pkg.record!.fields, all, today, ctx.language, days);
            let card: PluginChatCard | undefined;
            if (charts.length > 0) {
              card = validateChatCard({ blocks: [...charts, { type: 'text', text: t('recipe.recent.more', {}, ctx.language) }] });
            } else if (daysArr.length === 0) {
              card = validateChatCard({
                blocks: [{ type: 'text', text: t('recipe.recent.none', {}, ctx.language) }],
              });
            } else {
              const items = daysArr.slice(0, 7).map(({ day, count, sums, latest }) => {
                const numbers: Record<string, number> = { ...sums, ...latest };
                const parts = numberFields
                  .filter(f => numbers[f.label] !== undefined)
                  .map(f => ` · ${f.label} ${withUnit(numbers[f.label], f.unit)}`)
                  .join('');
                return {
                  title: day.slice(5),
                  body: t('recipe.recent.day', { count }, ctx.language) + parts,
                };
              });
              card = validateChatCard({
                blocks: [
                  { type: 'card_list', items },
                  { type: 'text', text: t('recipe.recent.more', {}, ctx.language) },
                ],
              });
            }

            return {
              result: {
                from: fromDay, to: today, days: daysArr, ...totalsOf(records),
                thisWeek: weekOf(monday, today),
                lastWeek: weekOf(lastMonday, subDays(monday, 1)),
                records: recordsOut,
                // 秘书看不到图：把图上写的字也给它，免得文字说"最近没有记录"、图上写着 62.4 公斤
                ...(charts.length > 0
                  ? { chart: charts.map(c => chartSentence(c, ctx.language)), note: t('recipe.recent.chartNote', {}, ctx.language) }
                  : pkg.record!.fields.some(f => chartKind(f) !== null) ? { note: t('recipe.recent.noChart', {}, ctx.language) } : {}),
              },
              card,
            };
          },
        });
      } else if (action === 'ask_model') {
        caps.push({
          name: capName,
          description: recipeCapabilityDescription(pkg, ability),
          changesData: false,
          delivers: true,
          schema: z.object({ material: z.string().max(RECIPE_LIMITS.material) }),
          invoke: async (ctx, args) => {
            const ok = await deps.credits.hasBalance(ctx.userId);
            if (!ok) return { result: { error: t('recipe.noCredits', {}, ctx.language) } };

            const material = args['material'] as string;
            const today = dateToCN(ctx.now, ctx.timezone);
            const records = ability.recentDays
              ? await this.recordsForModel(ctx, subDays(today, ability.recentDays - 1), LIST_LIMIT)
              : undefined;
            let output;
            try {
              output = await runAuthorPrompt(
                deps.model,
                { mode: 'write', prompt: ability.prompt!, material, today, records },
                pkg.language,
              );
            } catch {
              return { result: { error: t('recipe.modelFailed', {}, ctx.language) } };
            }
            const { text } = output;
            await deps.credits.consume(ctx.userId, output.outputTokens, 'plugin');
            const card = validateChatCard({ title: pkg.name, blocks: [{ type: 'text', text, copyable: true }] });
            return { result: { text, note: t('recipe.ask.note', {}, ctx.language) }, card };
          },
        });
      } else if (action === 'suggest_tasks') {
        caps.push({
          name: capName,
          description: recipeCapabilityDescription(pkg, ability),
          changesData: false,
          schema: z.object({ material: z.string().max(RECIPE_LIMITS.material).optional() }),
          invoke: async (ctx, args) => {
            const ok = await deps.credits.hasBalance(ctx.userId);
            if (!ok) return { result: { error: t('recipe.noCredits', {}, ctx.language) } };

            const material = (args['material'] as string | undefined) ?? '';
            const today = dateToCN(ctx.now, ctx.timezone);
            // 选了带记录就带上还存着的全部，不管是哪天记的：拿走了的已经不在，剩下的都该列。多取一条好知道还有没有更早的
            const stored = ability.recentDays ? await this.recordsForModel(ctx, FIRST_DAY, LIST_LIMIT + 1) : [];
            let output;
            try {
              output = await runAuthorPrompt(
                deps.model,
                { mode: 'suggest', prompt: ability.prompt!, material, today, records: stored.slice(0, LIST_LIMIT) },
                pkg.language,
              );
            } catch {
              return { result: { error: t('recipe.modelFailed', {}, ctx.language) } };
            }
            const all = parseSuggestions(output.text, today);
            const suggestions = all.slice(0, RECIPE_LIMITS.suggestions);
            // 模型只要求给 10 条（每条都写会超时）：给满了，存着的又不止这些、或者用户当场说了一串，就可能还有没列的
            const full = suggestions.length === RECIPE_LIMITS.suggestions;
            const more = all.length > suggestions.length || (full && (stored.length > suggestions.length || material.trim() !== ''));
            await deps.credits.consume(ctx.userId, output.outputTokens, 'plugin');
            // 不附卡片：秘书下一轮只看得到自己写过的文字，建议得写在回复里
            const note = [
              t(suggestions.length > 0 ? 'recipe.suggest.note' : 'recipe.suggest.none', {}, ctx.language),
              ...(more ? [t('recipe.suggest.rest', {}, ctx.language)] : []),
              ...(stored.length > LIST_LIMIT ? [t('recipe.suggest.more', { max: LIST_LIMIT }, ctx.language)] : []),
            ].join(ctx.language === 'zh' ? '；' : '. ');
            return { result: { suggestions, note } };
          },
        });
      }
    }
    if (pkg.record && pkg.abilities.some(a => a.action === 'suggest_tasks')) caps.push(...this.storedCapabilities());
    if (this.practicePlan) caps.push(this.viewPlanCapability(this.practicePlan));
    return caps;
  }

  /** 有练习计划时自动多的一项：看计划里练什么、怎么练 */
  private viewPlanCapability(plan: PracticePlan): PluginCapability {
    return {
      name: 'view_plan',
      description: viewPlanDescription(plan.start),
      changesData: false,
      schema: z.object({}),
      invoke: async () => ({
        result: { planId: plan.id, name: plan.name, stages: planStagesForModel(plan) },
        card: { title: plan.name, blocks: [{ type: 'card_list', items: planStageCards(plan, false) }] },
      }),
    };
  }

  /** 收集箱自动多的两项：列出还存着的（带编号）、按编号拿走几条。秘书到下一轮就不记得编号了，所以要先列再拿 */
  private storedCapabilities(): PluginCapability[] {
    const { pkg, id, deps } = this;
    const fields = pkg.record!.fields;
    return [
      {
        name: 'list_records',
        description: storedCapabilityDescription(pkg, 'list_records'),
        changesData: false,
        schema: z.object({}),
        invoke: async ctx => {
          const book = deps.records.bookFor(ctx.userId, id);
          const records = await book.recent(FIRST_DAY, LIST_LIMIT);
          return {
            result: {
              total: await book.count(),
              records: records.map(r => ({ id: r.id, day: r.day, values: dataToLabels(r.data, fields) })),
            },
          };
        },
      },
      {
        name: 'remove_records',
        description: storedCapabilityDescription(pkg, 'remove_records'),
        changesData: true,
        schema: z.object({ ids: z.array(z.string()).min(1).max(REMOVE_LIMIT) }),
        invoke: async (ctx, args) => {
          const ids = args['ids'] as string[];
          const removed = await deps.records.bookFor(ctx.userId, id).removeMany(ids);
          if (removed.length === 0) return { result: { error: t('recipe.remove.none', {}, ctx.language) } };
          const notFound = ids.filter(x => !removed.some(r => r.id === x));
          return {
            result: {
              removed: removed.map(r => ({ day: r.day, values: dataToLabels(r.data, fields) })),
              ...(notFound.length > 0 ? { notFound, note: t('recipe.remove.notFound', {}, ctx.language) } : {}),
            },
            card: this.removedCard(removed.map(r => formatItems(r.data, fields, ctx.language)), ctx.language),
          };
        },
      },
    ];
  }

  /**
   * "已拿走"卡片：只有一条时写在一行里，几条时一条一行。这时记录已经删掉了，卡片一定要放得下：每条最多显示
   * REMOVED_LINE_MAX 个字（全文在交给秘书的结果里），一个文字积木最多 2000 字，放不下就接着放下一个
   */
  private removedCard(items: string[], language: Language): PluginChatCard {
    const lines = items.map(s => (s.length > REMOVED_LINE_MAX ? `${cutText(s, REMOVED_LINE_MAX - 1)}…` : s));
    const all = lines.length === 1 ? [t('recipe.removed', { items: lines[0] }, language)] : [t('recipe.removed', { items: '' }, language).trimEnd(), ...lines];
    const texts: string[] = [];
    for (const line of all) {
      const last = texts[texts.length - 1];
      if (last !== undefined && last.length + 1 + line.length <= PLUGIN_LIMITS.text) texts[texts.length - 1] = `${last}\n${line}`;
      else texts.push(line);
    }
    return validateChatCard({ title: this.pkg.name, blocks: texts.map(text => ({ type: 'text', text })) });
  }

  /** 带给模型的记录：按字段名给，新的在前 */
  private async recordsForModel(
    ctx: PluginUserContext, fromDay: string, limit: number,
  ): Promise<Array<{ day: string; data: Record<string, unknown> }>> {
    const fields = this.pkg.record?.fields ?? [];
    const records = await this.deps.records.bookFor(ctx.userId, this.id).recent(fromDay, limit);
    return records.map(r => ({ day: r.day, data: dataToLabels(r.data, fields) }));
  }

  private async makeDailyCard(ctx: PluginUserContext, daily: RecipeDaily): Promise<PluginChatCard> {
    const { pkg, id, deps } = this;
    const today = dateToCN(ctx.now, ctx.timezone);

    if (daily.source === 'pool') {
      return { title: pkg.name, blocks: [{ type: 'text', text: await this.poolLine(ctx, daily, today) }] };
    }

    if (daily.source === 'model') {
      const hash = dailySettingsHash(daily);
      const text = await onlyOnce(`${ctx.userId}/${id}/${today}/${hash}`, () => this.writtenToday(ctx, daily.prompt, today, hash));
      return text === ''
        ? { blocks: [{ type: 'notice', tone: 'warning', text: t('recipe.daily.failed', {}, ctx.language) }] }
        : { title: pkg.name, blocks: [{ type: 'text', text, copyable: true }] };
    }

    // 剩下的只有记录本汇总（插件包检查保证它一定有记录本）。往前取一年：连续天数、好久没记的"最近一次"都用得上
    const records = await deps.records.bookFor(ctx.userId, id).recent(subDays(today, 365), RECIPE_LIMITS.records);
    return { title: pkg.name, blocks: [{ type: 'text', text: summaryText(pkg, records, today, ctx.language) }] };
  }

  /** AI 今天写的那一条：写过就用存好的，没写过就写、存、扣点。空的表示今天没写出来（余额不够、出错、超时、写了空的），当天不再试 */
  private async writtenToday(ctx: PluginUserContext, prompt: string, today: string, hash: string): Promise<string> {
    const { pkg, id, deps } = this;
    const book = deps.records.bookFor(ctx.userId, id);
    const saved = await book.dailyContent(today, hash);
    if (saved !== null) return saved;

    if (!(await deps.credits.hasBalance(ctx.userId))) {
      await book.saveDailyContent(today, hash, '');
      return '';
    }
    // 前 7 天写过的一起给，不然同样的要求每天写出来都很像
    const recent = await book.dailyTexts(subDays(today, 7), today);
    // 只有模型调用失败（含 25 秒超时）才算"今天没写出来"；存正文和扣点出错照常往上抛，不吞成失败提示
    let output: AuthorPromptOutput;
    try {
      output = await runAuthorPrompt(deps.model, { mode: 'write', prompt, material: '', today, recent }, pkg.language);
    } catch {
      await book.saveDailyContent(today, hash, '');
      return '';
    }
    await book.saveDailyContent(today, hash, output.text);
    await deps.credits.consume(ctx.userId, output.outputTokens, 'plugin');
    return output.text;
  }

  /** 自己写好的内容今天该出哪一条：接着上次往后一条，没打开的日子不算；同一天再取还是这一条 */
  private async poolLine(
    ctx: PluginUserContext, daily: Extract<RecipeDaily, { source: 'pool' }>, today: string,
  ): Promise<string> {
    const { pool, order } = daily;
    const book = this.deps.records.bookFor(ctx.userId, this.id);
    const settingsHash = dailySettingsHash(daily);
    const last = await book.lastPoolContent(today);
    if (last?.day === today && last.settingsHash === settingsHash) return last.body;

    type Place = { round: number; pos: number };
    const lineAt = ({ round, pos }: Place) => pool[order === 'random' ? shuffledOrder(this.id, round, pool.length)[pos] : pos];
    const after = ({ round, pos }: Place): Place => (pos + 1 < pool.length ? { round, pos: pos + 1 } : { round: round + 1, pos: 0 });
    let place: Place = { round: 0, pos: 0 };
    if (last?.day === today) {
      // 今天出过、之后改了内容：同一个位置，内容变短了就取最后一条
      place = { round: last.round, pos: Math.min(last.pos, pool.length - 1) };
    } else if (last) {
      place = after(last);
      // 打乱时加减过内容，这一轮的顺序会变：碰上刚出过的那条就再往后一条
      if (order === 'random' && pool.length > 1 && lineAt(place) === last.body) place = after(place);
    }
    const body = lineAt(place);
    await book.savePoolContent({ day: today, ...place, settingsHash, body });
    return body;
  }

  // 插件只有一页，name 是什么都返回这一页
  async getPage(ctx: PluginUserContext, _name: string): Promise<PluginPage> {
    return validatePage({ title: this.pkg.name, blocks: [...this.pageHead(ctx.language), ...await this.pageBody(ctx)] });
  }

  /** 插件页开头：一句话简介，可以怎么说（想开始练的那句在前，再是本事的例句），几点提醒，练习计划；没有的不写 */
  private pageHead(language: Language): PluginBlock[] {
    const { pkg, practicePlan } = this;
    const says = [pkg.plan?.start, ...pkg.abilities.map(a => a.example)].filter(Boolean);
    const examples = says.map(say => `"${say}"`).join(language === 'zh' ? '' : ' or ');
    return [
      { type: 'text', text: pkg.intro },
      ...(examples ? [{ type: 'text' as const, text: t('recipe.page.say', { examples }, language) }] : []),
      ...(pkg.remind ? [{ type: 'text' as const, text: remindLine(pkg.remind, language) }] : []),
      ...(practicePlan ? planPageBlocks(practicePlan) : []),
    ];
  }

  /** 记过的内容画成图；没有能画的、或者这段时间没记时是空的。图要的是一段时间的全部记录，和列表的 50 条分开取 */
  private async charts(ctx: PluginUserContext): Promise<PluginChart[]> {
    const fields = this.pkg.record?.fields ?? [];
    const today = dateToCN(ctx.now, ctx.timezone);
    const from = chartRecordsFrom(fields, today);
    if (from === null) return [];
    try {
      const records = await this.deps.records.bookFor(ctx.userId, this.id).recent(from, RECIPE_LIMITS.records);
      return recipeCharts(this.id, fields, records, today, ctx.language);
    } catch (err) {
      // 下面的列表已经取到了：没有图也让人看得到、删得掉
      logger.warn(`自建插件 ${this.id} 没取到画图要的记录：${(err as Error).name}`);
      return [];
    }
  }

  /** 插件页下面的内容：最近的记录（上面放图）、全部内容或一段说明；没选显示什么时是空的 */
  async pageBody(ctx: PluginUserContext): Promise<PluginBlock[]> {
    const { pkg, id, deps } = this;
    if (pkg.page?.show === 'records' && pkg.record) {
      const { fields } = pkg.record;
      const records = await deps.records.bookFor(ctx.userId, id).recent(FIRST_DAY, LIST_LIMIT);
      if (records.length === 0) {
        const example = saveExample(pkg);
        return [{
          type: 'empty',
          title: t('recipe.page.empty', {}, ctx.language),
          ...(example ? { body: t('recipe.page.emptyHint', { example }, ctx.language) } : {}),
        }];
      }
      return [...await this.charts(ctx), {
        type: 'card_list',
        items: records.map(rec => ({
          title: cutText(formatItems(rec.data, fields, ctx.language), PLUGIN_LIMITS.title),
          meta: rec.day,
          action: { id: 'pick_record', payload: { recordId: rec.id } },
        })),
      }];
    }
    if (pkg.page?.show === 'pool' && pkg.daily?.source === 'pool') {
      // 一个列表最多 50 项，内容最多 100 条，所以按 50 条一段分开放
      const { pool } = pkg.daily;
      const blocks: PluginBlock[] = [];
      for (let i = 0; i < pool.length; i += PLUGIN_LIMITS.cardsPerList) {
        blocks.push({ type: 'card_list', items: pool.slice(i, i + PLUGIN_LIMITS.cardsPerList).map(body => ({ body })) });
      }
      return blocks;
    }
    return pkg.page?.show === 'text' ? [{ type: 'text', text: pkg.page.text }] : [];
  }

  async handleAction(ctx: PluginUserContext, req: PluginActionRequest): Promise<PluginActionResult> {
    const { pkg, id, deps } = this;

    if (req.action === 'pick_record') {
      const recordId = req.payload?.['recordId'] as string | undefined;
      const book: RecipeRecordBook = deps.records.bookFor(ctx.userId, id);
      const record = recordId ? await book.get(recordId) : null;
      // 这条已经不在了，或者插件改成不列记录了：照现在的样子显示，不问要不要删
      if (!record || !pkg.record || pkg.page?.show !== 'records') return validateActionResult({ page: await this.getPage(ctx, 'home') });

      const items = formatItems(record.data, pkg.record.fields, ctx.language);
      const confirmText = `${t('recipe.page.deleteConfirm', {}, ctx.language)} ${items}`;
      const confirmBlocks: PluginBlock[] = [
        { type: 'notice', tone: 'warning', text: confirmText },
        {
          type: 'buttons',
          buttons: [
            {
              label: t('recipe.page.delete', {}, ctx.language),
              style: 'primary',
              action: { id: 'delete_record', payload: { recordId: record.id } },
            },
            {
              label: t('recipe.page.cancel', {}, ctx.language),
              style: 'secondary',
              action: { id: 'cancel' },
            },
          ],
        },
      ];
      // 确认放在点的那一条下面：把列表在它后面断开，往下翻了很远再点也看得到。它已经不在列表里时放在列表最前面
      const body = (await this.pageBody(ctx)).flatMap((block): PluginBlock[] => {
        if (block.type !== 'card_list') return [block];
        const after = block.items.findIndex(item => item.action?.payload?.['recordId'] === record.id) + 1;
        const listOf = (part: typeof block.items): PluginBlock[] => (part.length > 0 ? [{ ...block, items: part }] : []);
        return [...listOf(block.items.slice(0, after)), ...confirmBlocks, ...listOf(block.items.slice(after))];
      });
      return validateActionResult({
        page: validatePage({ title: pkg.name, blocks: [...this.pageHead(ctx.language), ...body] }),
      });
    }

    if (req.action === 'delete_record') {
      const recordId = req.payload?.['recordId'] as string | undefined;
      const book: RecipeRecordBook = deps.records.bookFor(ctx.userId, id);
      const deleted = recordId ? await book.remove(recordId) : false;
      return validateActionResult({
        page: await this.getPage(ctx, 'home'),
        ...(deleted ? { toast: t('recipe.page.deleted', {}, ctx.language) } : {}),
      });
    }

    return validateActionResult({ page: await this.getPage(ctx, 'home') });
  }

  async onUninstall(userId: string, manager: EntityManager): Promise<void> {
    await this.deps.records.clear(userId, this.id, manager);
  }
}
