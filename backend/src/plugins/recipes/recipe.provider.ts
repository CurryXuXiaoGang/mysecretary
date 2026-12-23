// backend/src/plugins/recipes/recipe.provider.ts
import { createHash } from 'crypto';
import { z } from 'zod';
import type { EntityManager } from 'typeorm';
import type { Language } from '../../i18n/language';
import type { CreditService } from '../../billing/credit.service';
import { dateToCN } from '../../common/date.util';
import { t } from '../../i18n/messages';
import { validateChatCard } from '../plugin-output';
import {
  buildRecipeManifest, recipeCapabilityNames, recipeCapabilityDescription,
} from './recipe-manifest';
import { RECIPE_LIMITS, type RecipePackage, type RecipeField, type RecipeDaily } from './recipe-package';
import type { AuthorPromptOutput, RecipeModel } from './recipe-model';
import { runAuthorPrompt, parseSuggestions } from './recipe-model';
import type { RecipeRecordsService, RecipeRecordBook } from './recipe-records.service';
import { RecipeRecordError } from './recipe-records.service';
import type {
  PluginProvider, PluginCapability, PluginManifest, PluginUserContext,
  PluginActionRequest, PluginAudience,
} from '../plugin.types';
import type { PluginActionResult, PluginChatCard, PluginPage } from '../plugin-output';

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

/** FNV-1a 32 位，输入 `${pluginId}|${day}` UTF-8 */
export function poolIndexFor(pluginId: string, day: string, size: number): number {
  const bytes = Buffer.from(`${pluginId}|${day}`, 'utf8');
  let hash = 2166136261; // FNV offset basis
  for (const byte of bytes) {
    hash ^= byte;
    hash = Math.imul(hash, 16777619);
    hash >>>= 0;
  }
  return hash % size;
}

function subDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) - n * 86400000).toISOString().slice(0, 10);
}

// 辅助：获取 YYYY-MM-DD 对应那一周的周一日期
function getMondayDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  const utcMs = Date.UTC(y, m - 1, d);
  const dow = new Date(utcMs).getUTCDay(); // 0=Sun
  const daysFromMon = dow === 0 ? 6 : dow - 1;
  return new Date(utcMs - daysFromMon * 86400000).toISOString().slice(0, 10);
}

function dataToLabels(data: Record<string, unknown>, fields: RecipeField[]): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const f of fields) {
    if (data[f.key] !== undefined) result[f.label] = data[f.key];
  }
  return result;
}

function formatItems(data: Record<string, unknown>, fields: RecipeField[], language: Language): string {
  const sep = language === 'zh' ? '，' : ', ';
  return fields
    .filter(f => data[f.key] !== undefined)
    .map(f => {
      const val = data[f.key];
      const displayVal =
        typeof val === 'boolean'
          ? t(val ? 'recipe.yes' : 'recipe.no', {}, language)
          : String(val);
      return `${f.label} ${displayVal}${f.unit ?? ''}`;
    })
    .join(sep);
}

// ── RecipeProvider ────────────────────────────────────────────────────────────

export class RecipeProvider implements PluginProvider {
  readonly manifest: PluginManifest;
  readonly capabilities: PluginCapability[];
  /** 只在插件包有每日卡片时由构造函数赋值；没有时是 undefined，运行时的 dailyCards 会跳过 */
  readonly dailyCard?: (ctx: PluginUserContext) => Promise<PluginChatCard>;

  constructor(
    readonly id: string,
    readonly ownerId: string,
    readonly pkg: RecipePackage,
    readonly createdAt: Date,
    private readonly deps: RecipeDeps,
  ) {
    this.manifest = buildRecipeManifest(id, pkg);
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
          description: recipeCapabilityDescription(ability),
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
          description: recipeCapabilityDescription(ability),
          changesData: false,
          schema: z.object({
            days: z.number().int().min(1).max(RECIPE_LIMITS.recentMaxDays).optional(),
          }),
          invoke: async (ctx, args) => {
            const book: RecipeRecordBook = deps.records.bookFor(ctx.userId, id);
            const today = dateToCN(ctx.now, ctx.timezone);
            const days = typeof args['days'] === 'number' ? args['days'] : RECIPE_LIMITS.recentDefaultDays;
            const fromDay = subDays(today, days - 1);
            const records = await book.recent(fromDay, 50);
            const numberFields = pkg.record!.fields.filter(f => f.type === 'number');

            // Per-day aggregation
            const dayMap = new Map<string, { count: number; sums: Record<string, number> }>();
            for (const rec of records) {
              if (!dayMap.has(rec.day)) {
                dayMap.set(rec.day, { count: 0, sums: {} });
              }
              const entry = dayMap.get(rec.day)!;
              entry.count++;
              for (const f of numberFields) {
                const v = Number(rec.data[f.key] ?? 0);
                entry.sums[f.label] = (entry.sums[f.label] ?? 0) + v;
              }
            }
            const daysArr = Array.from(dayMap.entries())
              .map(([day, { count, sums }]) => ({ day, count, sums }))
              .sort((a, b) => b.day.localeCompare(a.day));

            const recordsOut = records.map(r => ({
              day: r.day,
              values: dataToLabels(r.data, pkg.record!.fields),
            }));

            // Build card
            let card: PluginChatCard | undefined;
            if (daysArr.length === 0) {
              card = validateChatCard({
                blocks: [{ type: 'text', text: t('recipe.recent.none', {}, ctx.language) }],
              });
            } else {
              const items = daysArr.slice(0, 7).map(({ day, count, sums }) => {
                const sumParts = numberFields
                  .filter(f => sums[f.label] !== undefined)
                  .map(f => ` · ${f.label} ${sums[f.label]}${f.unit ?? ''}`)
                  .join('');
                return {
                  title: day.slice(5),
                  body: t('recipe.recent.day', { count }, ctx.language) + sumParts,
                };
              });
              card = validateChatCard({
                blocks: [
                  { type: 'card_list', items },
                  { type: 'text', text: t('recipe.recent.more', {}, ctx.language) },
                ],
              });
            }

            return { result: { days: daysArr, records: recordsOut }, card };
          },
        });
      } else if (action === 'ask_model') {
        caps.push({
          name: capName,
          description: recipeCapabilityDescription(ability),
          changesData: false,
          schema: z.object({ material: z.string().max(RECIPE_LIMITS.material) }),
          invoke: async (ctx, args) => {
            const ok = await deps.credits.hasBalance(ctx.userId);
            if (!ok) return { result: { error: t('recipe.noCredits', {}, ctx.language) } };

            const material = args['material'] as string;
            let recentRecords: Array<{ day: string; data: Record<string, unknown> }> | undefined;
            if ((ability.recentDays ?? 0) > 0 && pkg.record) {
              const book: RecipeRecordBook = deps.records.bookFor(ctx.userId, id);
              const today = dateToCN(ctx.now, ctx.timezone);
              const fromDay = subDays(today, (ability.recentDays ?? 1) - 1);
              recentRecords = (await book.recent(fromDay, 50)).map(r => ({ day: r.day, data: r.data }));
            }
            let output;
            try {
              output = await runAuthorPrompt(
                deps.model,
                { mode: 'write', prompt: ability.prompt!, material, records: recentRecords },
                pkg.language,
              );
            } catch {
              return { result: { error: t('recipe.modelFailed', {}, ctx.language) } };
            }
            const text = output.text.slice(0, RECIPE_LIMITS.writeOutput);
            await deps.credits.consume(ctx.userId, output.outputTokens);
            const card = validateChatCard({ title: pkg.name, blocks: [{ type: 'text', text }] });
            return { result: { text }, card };
          },
        });
      } else if (action === 'suggest_tasks') {
        caps.push({
          name: capName,
          description: recipeCapabilityDescription(ability),
          changesData: false,
          schema: z.object({ material: z.string().max(RECIPE_LIMITS.material) }),
          invoke: async (ctx, args) => {
            const ok = await deps.credits.hasBalance(ctx.userId);
            if (!ok) return { result: { error: t('recipe.noCredits', {}, ctx.language) } };

            const material = args['material'] as string;
            const today = dateToCN(ctx.now, ctx.timezone);
            let recentRecords: Array<{ day: string; data: Record<string, unknown> }> | undefined;
            if ((ability.recentDays ?? 0) > 0 && pkg.record) {
              const book: RecipeRecordBook = deps.records.bookFor(ctx.userId, id);
              const fromDay = subDays(today, (ability.recentDays ?? 1) - 1);
              recentRecords = (await book.recent(fromDay, 50)).map(r => ({ day: r.day, data: r.data }));
            }
            let output;
            try {
              output = await runAuthorPrompt(
                deps.model,
                { mode: 'suggest', prompt: ability.prompt!, material, records: recentRecords },
                pkg.language,
              );
            } catch {
              return { result: { error: t('recipe.modelFailed', {}, ctx.language) } };
            }
            const suggestions = parseSuggestions(output.text, today);
            await deps.credits.consume(ctx.userId, output.outputTokens);
            if (suggestions.length === 0) {
              return { result: { suggestions: [], note: t('recipe.suggest.none', {}, ctx.language) } };
            }
            const cardItems = suggestions.map(s => {
              const parts: string[] = [];
              if (s.date) parts.push(s.date);
              if (s.startTime) parts.push(s.startTime);
              if (s.durationMin) parts.push(t('recipe.suggest.minutes', { n: s.durationMin }, ctx.language));
              return { title: s.title, body: parts.join(' · ') || undefined };
            });
            const card = validateChatCard({ title: pkg.name, blocks: [{ type: 'card_list', items: cardItems }] });
            return { result: { suggestions, note: t('recipe.suggest.note', {}, ctx.language) }, card };
          },
        });
      }
    }
    return caps;
  }

  private async makeDailyCard(ctx: PluginUserContext, daily: RecipeDaily): Promise<PluginChatCard> {
    const { pkg, id, deps } = this;
    const today = dateToCN(ctx.now, ctx.timezone);

    if (daily.source === 'pool') {
      const { pool, order } = daily;
      let idx: number;
      if (order === 'sequential') {
        const createdDay = dateToCN(this.createdAt, ctx.timezone);
        const [cy, cm, cd] = createdDay.split('-').map(Number);
        const [ty, tm, td] = today.split('-').map(Number);
        const diffMs = Date.UTC(ty, tm - 1, td) - Date.UTC(cy, cm - 1, cd);
        const dayIndex = Math.max(0, Math.round(diffMs / 86400000));
        idx = dayIndex % pool.length;
      } else {
        idx = poolIndexFor(id, today, pool.length);
      }
      return { title: pkg.name, blocks: [{ type: 'text', text: pool[idx] }] };
    }

    if (daily.source === 'model') {
      const book: RecipeRecordBook = deps.records.bookFor(ctx.userId, id);
      const hash = dailySettingsHash(daily);
      const cached = await book.dailyContent(today, hash);
      if (cached !== null) {
        if (cached === '') {
          return { blocks: [{ type: 'notice', tone: 'warning', text: t('recipe.daily.failed', {}, ctx.language) }] };
        }
        return { title: pkg.name, blocks: [{ type: 'text', text: cached }] };
      }

      const ok = await deps.credits.hasBalance(ctx.userId);
      if (!ok) {
        await book.saveDailyContent(today, hash, '');
        return { blocks: [{ type: 'notice', tone: 'warning', text: t('recipe.daily.failed', {}, ctx.language) }] };
      }

      // 只有模型调用失败（含 25 秒超时）才算"今天没写出来"；存正文和扣点出错照常往上抛，不吞成失败提示
      let output: AuthorPromptOutput;
      try {
        output = await runAuthorPrompt(
          deps.model,
          { mode: 'write', prompt: daily.prompt, material: '' },
          pkg.language,
        );
      } catch {
        await book.saveDailyContent(today, hash, '');
        return { blocks: [{ type: 'notice', tone: 'warning', text: t('recipe.daily.failed', {}, ctx.language) }] };
      }
      const text = output.text.slice(0, RECIPE_LIMITS.writeOutput);
      await book.saveDailyContent(today, hash, text);
      await deps.credits.consume(ctx.userId, output.outputTokens);
      return { title: pkg.name, blocks: [{ type: 'text', text }] };
    }

    // 剩下的只有记录本汇总（插件包检查保证它一定有记录本）
    {
      const fields = pkg.record?.fields ?? [];
      const book: RecipeRecordBook = deps.records.bookFor(ctx.userId, id);
      const monday = getMondayDate(today);
      // 本周（周一起）的记录：今天条数、数字字段今天和本周合计
      const weekRecords = await book.recent(monday, RECIPE_LIMITS.records);
      // 是/否字段的连续天数最多往前看 366 天
      const farBack = subDays(today, 365);
      const longRecords = fields.some(f => f.type === 'boolean')
        ? await book.recent(farBack, RECIPE_LIMITS.records)
        : [];

      const todayRecords = weekRecords.filter(r => r.day === today);
      const lines: string[] = [
        t('recipe.summary.today', { count: todayRecords.length }, ctx.language),
      ];

      for (const f of fields) {
        if (f.type === 'number') {
          const todaySum = todayRecords.reduce((acc, r) => acc + Number(r.data[f.key] ?? 0), 0);
          const weekSum = weekRecords.reduce((acc, r) => acc + Number(r.data[f.key] ?? 0), 0);
          lines.push(t('recipe.summary.number', {
            label: f.label,
            today: todaySum,
            week: weekSum,
            unit: f.unit ?? '',
          }, ctx.language));
        } else if (f.type === 'boolean') {
          const trueDays = new Set(
            longRecords.filter(r => r.data[f.key] === true).map(r => r.day),
          );
          const todayHasTrue = trueDays.has(today);
          let streak = 0;
          let cur = todayHasTrue ? today : subDays(today, 1);
          while (trueDays.has(cur)) {
            streak++;
            cur = subDays(cur, 1);
          }
          lines.push(t('recipe.summary.streak', { label: f.label, days: streak }, ctx.language));
        }
      }

      return { title: pkg.name, blocks: [{ type: 'text', text: lines.join('\n') }] };
    }
  }

  // Task 4.5 用完整实现替换下面三个存根

  async getPage(_ctx: PluginUserContext, _name: string): Promise<PluginPage> {
    // 存根：Task 4.5 实现
    return { title: this.pkg.name, blocks: [{ type: 'text', text: this.pkg.intro }] };
  }

  async handleAction(_ctx: PluginUserContext, _req: PluginActionRequest): Promise<PluginActionResult> {
    // 存根：Task 4.5 实现
    return {};
  }

  async onUninstall(_userId: string, _manager: EntityManager): Promise<void> {
    // 存根：Task 4.5 实现
  }
}
