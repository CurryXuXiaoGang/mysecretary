import { z } from 'zod';

// ─────────────────────────── 常量和错误类 ─────────────────────────────

export const PLUGIN_LIMITS = {
  pageBlocks: 60, cardsPerList: 50, buttonsPerRow: 3, title: 80, text: 2000,
  tagsPerCard: 5, tagLength: 20, maxBytes: 64 * 1024, chatCardsPerMessage: 3,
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
};
export type PluginBlock =
  | { type: 'section'; title: string }
  /** copyable：App 在下面显示"复制"；不认识这个标记的旧版 App 照常显示文字 */
  | { type: 'text'; text: string; copyable?: boolean }
  | { type: 'card_list'; items: PluginCard[] }
  | { type: 'buttons'; buttons: { label: string; style: 'primary' | 'secondary'; action: PluginAction }[] }
  | { type: 'search'; placeholder: string; value?: string; action: PluginAction }
  | { type: 'input'; placeholder: string; multiline: boolean; submitLabel: string; action: PluginAction }
  | { type: 'empty'; title: string; body?: string }
  | { type: 'notice'; tone: 'info' | 'warning'; text: string };
export type PluginPage = { title: string; blocks: PluginBlock[] };
export type PluginChatCard = {
  title?: string;
  blocks: Extract<PluginBlock, { type: 'text' | 'card_list' | 'notice' }>[];
};
export type PluginActionResult = { page?: PluginPage; toast?: string };
export type PluginCardRecord = { pluginId: string; pluginName: string; card: PluginChatCard };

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
  .object({ type: z.literal('notice'), tone: z.enum(['info', 'warning']), text: z.string().max(PLUGIN_LIMITS.text) })
  .strip();

// 页面可用的全部八种积木
const blockSchema = z.discriminatedUnion('type', [
  sectionSchema, textSchema, cardListSchema, buttonsSchema,
  searchSchema, inputSchema, emptySchema, noticeSchema,
]);

// 聊天卡片只允许三种积木
const chatBlockSchema = z.discriminatedUnion('type', [textSchema, cardListSchema, noticeSchema]);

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
