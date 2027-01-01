import { z } from 'zod';

// ─────────────────────────── 常量和错误类 ─────────────────────────────

export const PLUGIN_LIMITS = {
  pageBlocks: 60, cardsPerList: 50, buttonsPerRow: 3, title: 80, text: 2000,
  tagsPerCard: 5, tagLength: 20, maxBytes: 64 * 1024, chatCardsPerMessage: 3,
  chartDays: 62, chartTicks: 6, chartValue: 24, chartNote: 120,
} as const;

export const APP_ACTIONS = ['app:open_detail'] as const;

export class PluginOutputError extends Error {
  constructor(public readonly reason: string) {
    super(`插件输出不合格：${reason}`);
    this.name = 'PluginOutputError';
  }
}

// ─────────────────────── TypeScript 类型（契约逐字）─────────────────────

export type PluginAction = { id: string; payload?: Record<string, unknown> };
export type PluginLink = { url: string; label?: string };
export type PluginCard = {
  title?: string; body?: string; meta?: string; tags?: string[];
  link?: PluginLink; action?: PluginAction;
  copy_text?: string;
  /** 正文先收成两行，点一下展开 */
  clamp?: boolean;
  /** false：这张卡片没有要复制的东西 */
  copyable?: boolean;
};
/**
 * 图。数和文字都由插件方算好、排好版，App 和网页版只负责画：
 * - line 折线、bar 一天一根柱子，要有刻度 ticks；month 是一行一周的格子，points 里 1 是做了、0 是没做
 * - value、suffix 是图上面的大字和后面的小字；unit 是每天那个数的单位，点到某一天时写在数后面
 */
export interface PluginChart {
  type: 'chart'; kind: 'line' | 'bar' | 'month';
  title?: string; value: string; suffix?: string; unit?: string; note?: string;
  /** YYYY-MM-DD，都含；points 只放有数的日子，从早到晚 */
  from: string; to: string;
  ticks?: number[];
  points: Array<{ day: string; value: number }>;
}
export type PluginBlock =
  | { type: 'section'; title: string }
  /** copyable：App 在下面显示"复制"；不认识这个标记的旧版 App 照常显示文字。false 是连网页悬停出来的那个也不要 */
  | { type: 'text'; text: string; copyable?: boolean }
  | { type: 'card_list'; items: PluginCard[] }
  | { type: 'buttons'; buttons: { label: string; style: 'primary' | 'secondary'; action: PluginAction }[] }
  | { type: 'search'; placeholder: string; value?: string; action: PluginAction }
  | { type: 'input'; placeholder: string; multiline: boolean; submitLabel: string; action: PluginAction }
  | { type: 'empty'; title: string; body?: string }
  | { type: 'notice'; tone: 'info' | 'warning'; text: string; copyable?: boolean }
  | PluginChart;
export type PluginPage = { title: string; blocks: PluginBlock[] };
export type PluginChatCard = {
  title?: string;
  blocks: Extract<PluginBlock, { type: 'text' | 'card_list' | 'notice' | 'chart' }>[];
};
export type PluginActionResult = { page?: PluginPage; toast?: string };
/**
 * 给用户看过的排法，跟着卡片存下来，他说行时照它排。只在服务端用，两端不认识、会忽略。
 * startDate 是用户说的开始日子；first 是卡片上写的第一次（改时间的是下一次）那天；moved 是写明改了时间、排不下的那几次，
 * to 是几点（分钟），null 是那天排不下；digest 是计划内容的摘要值，看过以后改没改过计划，比它就知道
 */
export interface PlanPreview {
  days: number[]; byUser: boolean; time: string; startStage: number; startDate: string | null; kind: 'start' | 'change' | 'again';
  first: string; moved: Array<{ date: string; to: number | null }>; digest: string;
}
export type PluginCardRecord = { pluginId: string; pluginName: string; card: PluginChatCard; plan?: PlanPreview };

// ─────────────────────────── zod 内部 schemas ────────────────────────────

// https: 链接校验（不转换值）
const httpsUrlSchema = z.string().superRefine((val, ctx) => {
  let u: URL;
  try {
    u = new URL(val);
  } catch {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: '不是有效的 URL' });
    return;
  }
  if (u.protocol !== 'https:') {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: '链接必须是 https:' });
  }
});

// 动作 id 中 app: 开头只允许清单里的值
const actionIdSchema = z.string().superRefine((id, ctx) => {
  if (id.startsWith('app:') && !(APP_ACTIONS as readonly string[]).includes(id)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: `app: 开头的动作编号只允许 ${APP_ACTIONS.join(', ')}`,
    });
  }
});

const actionSchema = z
  .object({ id: actionIdSchema, payload: z.record(z.string(), z.unknown()).optional() })
  .strip();

const linkSchema = z
  .object({ url: httpsUrlSchema, label: z.string().optional() })
  .strip();

const cardSchema = z
  .object({
    title: z.string().max(PLUGIN_LIMITS.title).optional(),
    body: z.string().max(PLUGIN_LIMITS.text).optional(),
    meta: z.string().optional(),
    tags: z.array(z.string().max(PLUGIN_LIMITS.tagLength)).max(PLUGIN_LIMITS.tagsPerCard).optional(),
    link: linkSchema.optional(),
    action: actionSchema.optional(),
    copy_text: z.string().max(PLUGIN_LIMITS.text).optional(),
    clamp: z.boolean().optional(),
    copyable: z.boolean().optional(),
  })
  .strip();

const sectionSchema = z
  .object({ type: z.literal('section'), title: z.string().max(PLUGIN_LIMITS.title) })
  .strip();
const textSchema = z
  .object({ type: z.literal('text'), text: z.string().max(PLUGIN_LIMITS.text), copyable: z.boolean().optional() })
  .strip();
const cardListSchema = z
  .object({ type: z.literal('card_list'), items: z.array(cardSchema).max(PLUGIN_LIMITS.cardsPerList) })
  .strip();
const buttonsSchema = z
  .object({
    type: z.literal('buttons'),
    buttons: z
      .array(
        z.object({ label: z.string(), style: z.enum(['primary', 'secondary']), action: actionSchema }).strip(),
      )
      .min(1)
      .max(PLUGIN_LIMITS.buttonsPerRow),
  })
  .strip();
const searchSchema = z
  .object({
    type: z.literal('search'),
    placeholder: z.string(),
    value: z.string().optional(),
    action: actionSchema,
  })
  .strip();
const inputSchema = z
  .object({
    type: z.literal('input'),
    placeholder: z.string(),
    multiline: z.boolean(),
    submitLabel: z.string(),
    action: actionSchema,
  })
  .strip();
const emptySchema = z
  .object({ type: z.literal('empty'), title: z.string().max(PLUGIN_LIMITS.title), body: z.string().max(PLUGIN_LIMITS.text).optional() })
  .strip();
const noticeSchema = z
  .object({ type: z.literal('notice'), tone: z.enum(['info', 'warning']), text: z.string().max(PLUGIN_LIMITS.text), copyable: z.boolean().optional() })
  .strip();

/** 日历上真有这一天的 YYYY-MM-DD */
const daySchema = z.iso.date('日期要写成 YYYY-MM-DD');

const chartSchema = z
  .object({
    type: z.literal('chart'),
    kind: z.enum(['line', 'bar', 'month']),
    title: z.string().max(PLUGIN_LIMITS.title).optional(),
    value: z.string().max(PLUGIN_LIMITS.chartValue),
    suffix: z.string().max(PLUGIN_LIMITS.chartValue).optional(),
    unit: z.string().max(PLUGIN_LIMITS.chartValue).optional(),
    note: z.string().max(PLUGIN_LIMITS.chartNote).optional(),
    from: daySchema,
    to: daySchema,
    ticks: z.array(z.number()).min(2).max(PLUGIN_LIMITS.chartTicks).optional(),
    points: z.array(z.object({ day: daySchema, value: z.number() }).strip()),
  })
  .strip()
  .superRefine(({ kind, from, to, ticks, points }, ctx) => {
    const wrong = (message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, message });
    // 写法固定的日期按文字比就是按先后比
    const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
    if (!(days >= 1 && days <= PLUGIN_LIMITS.chartDays)) wrong(`图要画 1 到 ${PLUGIN_LIMITS.chartDays} 天`);
    if (points.some(p => p.day < from || p.day > to)) wrong('图里的日期不在起止日期之间');
    if (points.some((p, i) => i > 0 && p.day <= points[i - 1].day)) wrong('图里的日期要从早到晚，一天一个数');
    if (kind === 'month') {
      if (ticks) wrong('格子没有刻度');
      if (points.some(p => p.value !== 0 && p.value !== 1)) wrong('格子里的数只能是 0 或 1');
      return;
    }
    if (!ticks) return wrong('折线和柱子要有刻度');
    if (ticks.some((v, i) => i > 0 && v <= ticks[i - 1])) wrong('刻度要从小到大');
    if (points.some(p => p.value < ticks[0] || p.value > ticks[ticks.length - 1])) wrong('刻度没有包住所有的数');
  });

// 页面可用的全部九种积木
const blockSchema = z.discriminatedUnion('type', [
  sectionSchema, textSchema, cardListSchema, buttonsSchema,
  searchSchema, inputSchema, emptySchema, noticeSchema, chartSchema,
]);

// 聊天卡片只允许四种积木
const chatBlockSchema = z.discriminatedUnion('type', [textSchema, cardListSchema, noticeSchema, chartSchema]);

const pageSchema = z
  .object({
    title: z.string().max(PLUGIN_LIMITS.title),
    blocks: z.array(blockSchema).max(PLUGIN_LIMITS.pageBlocks),
  })
  .strip();

const chatCardSchema = z
  .object({ title: z.string().max(PLUGIN_LIMITS.title).optional(), blocks: z.array(chatBlockSchema) })
  .strip();

const actionResultSchema = z
  .object({ page: pageSchema.optional(), toast: z.string().optional() })
  .strip();

// ─────────────────────── 解析辅助 ────────────────────────────────────────

function checkBytes(parsed: unknown): void {
  const bytes = Buffer.byteLength(JSON.stringify(parsed), 'utf8');
  if (bytes > PLUGIN_LIMITS.maxBytes) {
    throw new PluginOutputError(
      `整体超过 ${PLUGIN_LIMITS.maxBytes} 字节（实际 ${bytes} 字节）`,
    );
  }
}

function runParse<S extends z.ZodTypeAny>(schema: S, raw: unknown): z.infer<S> {
  const result = schema.safeParse(raw);
  if (!result.success) {
    const msg = result.error.issues[0]?.message ?? '格式不合格';
    throw new PluginOutputError(msg);
  }
  checkBytes(result.data);
  return result.data as z.infer<S>;
}

// ─────────────────────── 对外导出函数 ───────────────────────────────────

/** 检查页面说明书，不合格抛 PluginOutputError */
export function validatePage(raw: unknown): PluginPage {
  return runParse(pageSchema, raw) as unknown as PluginPage;
}

/** 检查动作返回结果，不合格抛 PluginOutputError */
export function validateActionResult(raw: unknown): PluginActionResult {
  return runParse(actionResultSchema, raw) as unknown as PluginActionResult;
}

/** 检查聊天卡片，不合格抛 PluginOutputError */
export function validateChatCard(raw: unknown): PluginChatCard {
  return runParse(chatCardSchema, raw) as unknown as PluginChatCard;
}
