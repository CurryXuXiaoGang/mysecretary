import { Logger } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { z } from 'zod';
import { cutText } from '../../common/text.util';
import { t } from '../../i18n/messages';
import type { Language } from '../../i18n/language';
import type {
  PluginProvider,
  PluginCapability,
  PluginManifest,
  PluginUserContext,
  CapabilityResult,
  PluginActionRequest,
  PluginAccount,
  PluginAudience,
} from '../plugin.types';
import type { FeishuClient, FeishuNote } from './feishu.client';
import type { FeishuAppClient } from './feishu-app.client';
import type { FeishuNotesTargets } from './feishu-notes.targets';
import { FeishuNotesConnector } from './feishu-notes.connector';
import type { FeishuConfig } from './feishu.config';
import {
  buildNotConnectedPage, buildNeedsReauthPage, buildNotSavedReauthPage, buildHomePage,
  buildTableMissingPage, buildUnavailablePage, buildSavedListFailedPage, formatNoteTime, noteCardText,
} from './feishu-notes.page';
import {
  FeishuAuthError,
  FeishuError,
  FeishuTableMissingError,
} from './feishu.errors';
import { ReauthRequiredError } from '../plugin-errors';
import { PLUGIN_LIMITS } from '../plugin-output';

// ── helpers ───────────────────────────────────────────────────────────────

function fn(
  key: Parameters<typeof t>[0],
  params?: Parameters<typeof t>[1],
  language: Language = 'zh',
): string {
  return t(key, params, language);
}

// 测试账户写进飞书的笔记，标题前面加这个前缀，免得和真实笔记混在一起；固定中文，与界面语言无关
export const TEST_ACCOUNT_NOTE_PREFIX = '【测试账户添加】';

function withTestPrefix(title: string, isTestAccount: boolean | undefined): string {
  return isTestAccount ? `${TEST_ACCOUNT_NOTE_PREFIX}${title}` : title;
}

/** 从 ctx.account 安全地取 token；缺失或 ReauthRequiredError → null */
async function safeToken(ctx: PluginUserContext): Promise<string | null> {
  if (!ctx.account) return null;
  try {
    return await ctx.account.access.token();
  } catch (err) {
    if (err instanceof ReauthRequiredError) return null;
    throw err;
  }
}

function toNoteResults(notes: FeishuNote[]): Array<{
  title: string; content: string; tags: string[]; recordedAt: string | null;
}> {
  return notes.map(n => ({
    title:      n.title,
    content:    n.content.slice(0, 200),
    tags:       n.tags,
    recordedAt: n.recordedAt?.toISOString() ?? null,
  }));
}

const CHAT_CARD_BODY_MAX = 200;

function toCardItems(notes: FeishuNote[], ctx: PluginUserContext): Array<{
  title: string; body: string; tags: string[]; meta?: string; copy_text?: string;
}> {
  return notes.map(n => ({
    ...noteCardText(n, CHAT_CARD_BODY_MAX),
    ...(n.recordedAt != null ? { meta: formatNoteTime(n.recordedAt, ctx.timezone, ctx.language) } : {}),
    ...(n.content.length > CHAT_CARD_BODY_MAX ? { copy_text: cutText(n.content, PLUGIN_LIMITS.text) } : {}),
  }));
}

/** 聊天里的笔记列表只列最新几条，多的到插件页看；交给模型的结果不截 */
const CHAT_LIST_MAX = 3;

function chatListCard(notes: FeishuNote[], ctx: PluginUserContext) {
  const more = notes.length - CHAT_LIST_MAX;
  return {
    blocks: [
      { type: 'card_list' as const, items: toCardItems(notes.slice(0, CHAT_LIST_MAX), ctx) },
      ...(more > 0
        ? [{ type: 'text' as const, text: fn('plugin.feishuNotes.moreInPlugin', { count: more }, ctx.language) }]
        : []),
    ],
  };
}

// ── provider ──────────────────────────────────────────────────────────────

export class FeishuNotesProvider implements PluginProvider {
  private readonly logger = new Logger(FeishuNotesProvider.name);

  readonly manifest: PluginManifest = {
    id:   'feishu-notes',
    name: { zh: '飞书笔记', en: 'Feishu Notes' },
    icon: { glyph: { zh: '笔', en: 'FN' }, color: '#3370FF' },
    intro: {
      zh: '说一句就记下，存进你的飞书',
      en: 'Say it once and it is saved to your Feishu',
    },
    description: {
      zh: '对秘书说"记一下……"，笔记就存进你自己飞书里的多维表格，在 App 里也能翻看。',
      en: 'Tell your assistant "note this…" and it is saved to a Base in your own Feishu, which you can also browse in the app.',
    },
    dataLocation: {
      zh: '笔记存在你自己飞书里的「我的秘书笔记」多维表格',
      en: 'Notes are stored in the "My Secretary Notes" Base in your own Feishu',
    },
    willDo: [
      {
        zh: '把你让它记的内容写进这张表',
        en: 'Write what you ask it to note into that Base',
      },
      {
        zh: '读这张表里的笔记，用来列出和搜索',
        en: 'Read notes from that Base to list and search them',
      },
      {
        zh: '在你的飞书里建一个只给你用的应用',
        en: 'Create an app in your Feishu that is just for you',
      },
    ],
    cannotDo: [
      {
        zh: '你的日程、聊天记录和其他插件的数据',
        en: "Your schedule, chat history, or other plugins' data",
      },
      {
        zh: '你飞书里多维表格以外的文档、消息和日历',
        en: 'Documents other than Bases, messages and calendars in your Feishu',
      },
    ],
    needsAccount: true,
    hasDailyCard: false,
  };

  readonly account: PluginAccount;
  readonly savesNotes = true;

  readonly capabilities: PluginCapability[];

  constructor(
    private readonly client: FeishuClient,
    private readonly targets: FeishuNotesTargets,
    private readonly cfg: FeishuConfig,
    apps?: FeishuAppClient,
  ) {
    this.account = {
      serviceName: { zh: '飞书', en: 'Feishu' },
      connector:   new FeishuNotesConnector(client, targets, apps),
    };

    this.capabilities = [
      // ── add_note ────────────────────────────────────────────────────────
      {
        name:        'add_note',
        // 记笔记还是建任务写在这里而不是系统提示词：只有装了飞书笔记的人才需要这条分界
        description: {
          zh: '记一条笔记，存进用户的飞书。按内容分，不看有没有说“记一下”：要记住的信息（想法、资料、别人说的话、清单）用这项；要去做的事建任务，说了日期或时间直接建，用“记一下”“帮我记”又没说哪天，先问哪天做再建（时长照旧自己估）；点名“记到飞书”，或只装一个笔记插件时说“记到笔记里”，就用这项，有时间也一样；分不清先问放笔记还是日历。直接让排日程（如“这周健身三次”）照旧自己排。',
          en: 'Save info to remember to Feishu. To-dos are tasks: dated -> create_task; no date -> ask when. "To Feishu", or "to notes" if one note plugin -> this, even if dated. Unclear -> ask: note or calendar?',
        },
        changesData: true,
        schema: z.object({
          content: z.string().min(1).max(2000),
          title:   z.string().max(30).optional(),
          tags:    z.array(z.string().max(10)).max(5).optional(),
        }),
        invoke: async (ctx: PluginUserContext, args: Record<string, unknown>): Promise<CapabilityResult> => {
          const { content, title, tags = [] } = args as {
            content: string; title?: string; tags?: string[];
          };
          const lang = ctx.language;

          // 1. 凭证检查
          const accessToken = await safeToken(ctx);
          if (accessToken === null) {
            return { result: { error: fn('plugin.feishuNotes.needsReauth', undefined, lang) } };
          }

          const noteArgs = {
            title:      withTestPrefix(title ?? cutText(content, 20), ctx.isTestAccount),
            content,
            tags,
            recordedAt: ctx.now,
            source:     '聊天' as const,
          };

          // 2. 写入（必要时建表）
          try {
            const { target, rebuilt } = await this.writeNote(accessToken, ctx.userId, noteArgs);
            const effectiveTitle = noteArgs.title;
            const cardText = noteCardText(noteArgs, 100);
            const card = {
              title:  cardText.title,
              blocks: [
                {
                  type:  'card_list' as const,
                  items: [
                    {
                      ...cardText,
                      // 笔记比卡片显示的长时带上全文供复制；add_note 收的笔记本来就 ≤ 2000 字
                      ...(content.length > 100 ? { copy_text: content } : {}),
                      link:  {
                        url:   target.tableUrl,
                        label: fn('plugin.feishuNotes.openInFeishu', undefined, lang),
                      },
                    },
                  ],
                },
              ],
            };
            const result: Record<string, unknown> = { saved: true, title: effectiveTitle, tags };
            if (rebuilt) {
              result.notice = fn('plugin.feishuNotes.tableRebuilt', undefined, lang);
            }
            return { result, card };
          } catch (err) {
            if (err instanceof FeishuAuthError) {
              await ctx.account?.access.invalidate();
              return { result: { error: fn('plugin.feishuNotes.needsReauth', undefined, lang) } };
            }
            return { result: { error: fn('plugin.feishuNotes.unavailable', undefined, lang) } };
          }
        },
      },

      // ── search_notes ─────────────────────────────────────────────────────
      {
        name:        'search_notes',
        description: { zh: '搜笔记', en: 'Search notes' },
        changesData: false,
        schema: z.object({
          keyword: z.string().min(1).max(50),
        }),
        invoke: async (ctx: PluginUserContext, args: Record<string, unknown>): Promise<CapabilityResult> => {
          const { keyword } = args as { keyword: string };
          const lang = ctx.language;

          // 1. 凭证检查
          const accessToken = await safeToken(ctx);
          if (accessToken === null) {
            return { result: { error: fn('plugin.feishuNotes.needsReauth', undefined, lang) } };
          }

          // 2. 表位置检查（搜索不建表）
          const target = await this.targets.get(ctx.userId);
          if (!target) {
            const msg = fn('plugin.feishuNotes.tableMissing', undefined, lang);
            return {
              result: { notes: [], message: msg },
              card:   { blocks: [{ type: 'text' as const, text: msg }] },
            };
          }

          try {
            const notes = await this.client.searchNotes(accessToken, target, keyword, 10);
            if (notes.length === 0) {
              const msg = fn('plugin.feishuNotes.noSearchResults', undefined, lang);
              return {
                result: { notes: [], message: msg },
                card:   { blocks: [{ type: 'text' as const, text: msg }] },
              };
            }
            return {
              result: { notes: toNoteResults(notes) },
              card:   chatListCard(notes, ctx),
            };
          } catch (err) {
            if (err instanceof FeishuAuthError) {
              await ctx.account?.access.invalidate();
              return { result: { error: fn('plugin.feishuNotes.needsReauth', undefined, lang) } };
            }
            if (err instanceof FeishuTableMissingError) {
              const msg = fn('plugin.feishuNotes.tableMissing', undefined, lang);
              return {
                result: { notes: [], message: msg },
                card:   { blocks: [{ type: 'text' as const, text: msg }] },
              };
            }
            return { result: { error: fn('plugin.feishuNotes.unavailable', undefined, lang) } };
          }
        },
      },

      // ── recent_notes ──────────────────────────────────────────────────────
      {
        name:        'recent_notes',
        description: { zh: '看最近的笔记', en: 'Recent notes' },
        changesData: false,
        schema: z.object({
          days: z.number().int().min(1).max(30).optional(),
        }),
        invoke: async (ctx: PluginUserContext, args: Record<string, unknown>): Promise<CapabilityResult> => {
          const days = (args as { days?: number }).days ?? 7;
          const lang = ctx.language;

          // 1. 凭证检查
          const accessToken = await safeToken(ctx);
          if (accessToken === null) {
            return { result: { error: fn('plugin.feishuNotes.needsReauth', undefined, lang) } };
          }

          // 2. 表位置检查（看最近不建表）
          const target = await this.targets.get(ctx.userId);
          if (!target) {
            const msg = fn('plugin.feishuNotes.tableMissing', undefined, lang);
            return {
              result: { notes: [], message: msg },
              card:   { blocks: [{ type: 'text' as const, text: msg }] },
            };
          }

          try {
            const fetched = await this.client.recentNotes(accessToken, target, 50);
            const cutoff = new Date(ctx.now.getTime() - days * 24 * 60 * 60 * 1000);
            const notes = fetched
              .filter(n => n.recordedAt != null && n.recordedAt >= cutoff)
              .slice(0, 20);

            if (notes.length === 0) {
              const msg = fn('plugin.feishuNotes.noRecentNotes', { days }, lang);
              return {
                result: { notes: [], message: msg },
                card:   { blocks: [{ type: 'text' as const, text: msg }] },
              };
            }
            return {
              result: { notes: toNoteResults(notes) },
              card:   chatListCard(notes, ctx),
            };
          } catch (err) {
            if (err instanceof FeishuAuthError) {
              await ctx.account?.access.invalidate();
              return { result: { error: fn('plugin.feishuNotes.needsReauth', undefined, lang) } };
            }
            if (err instanceof FeishuTableMissingError) {
              const msg = fn('plugin.feishuNotes.tableMissing', undefined, lang);
              return {
                result: { notes: [], message: msg },
                card:   { blocks: [{ type: 'text' as const, text: msg }] },
              };
            }
            return { result: { error: fn('plugin.feishuNotes.unavailable', undefined, lang) } };
          }
        },
      },
    ];
  }

  /**
   * 写一条笔记（必要时建表）：
   * - 若 targets 里没有表位置，或 addNote 抛 FeishuTableMissingError，则先建表再重试一次。
   * - 返回最终使用的 target 和是否重建了表。
   * - 除 FeishuAuthError / FeishuRateLimitError / FeishuUnavailableError 外，其他异常都转为 FeishuUnavailableError 抛出。
   */
  private async writeNote(
    accessToken: string,
    userId: string,
    noteArgs: { title: string; content: string; tags: string[]; recordedAt: Date; source: '聊天' | '插件页' },
  ): Promise<{ target: { appToken: string; tableId: string; tableUrl: string }; rebuilt: boolean }> {
    const existingTarget = await this.targets.get(userId);

    const rebuild = async (): Promise<{ appToken: string; tableId: string; tableUrl: string }> => {
      const base = await this.client.createNotesBase(accessToken);
      const newTarget = { appToken: base.appToken, tableId: base.tableId, tableUrl: base.url };
      await this.targets.save(userId, newTarget);
      return newTarget;
    };

    if (!existingTarget) {
      // 完全没有表位置：先建表
      const newTarget = await rebuild();
      await this.client.addNote(accessToken, newTarget, noteArgs);
      return { target: newTarget, rebuilt: true };
    }

    // 有表位置：先尝试写入
    try {
      await this.client.addNote(accessToken, existingTarget, noteArgs);
      return { target: existingTarget, rebuilt: false };
    } catch (err) {
      if (err instanceof FeishuTableMissingError) {
        // 表被删了：建新表，重试一次
        const newTarget = await rebuild();
        await this.client.addNote(accessToken, newTarget, noteArgs);
        return { target: newTarget, rebuilt: true };
      }
      throw err;
    }
  }

  isAvailableTo(audience: PluginAudience): boolean {
    return this.cfg.allowedUserIds.some(id => id === '*' || id === audience.userId);
  }

  async getPage(ctx: PluginUserContext, _name: string): Promise<unknown> {
    const status = ctx.account?.status ?? 'none';
    if (status === 'none') return buildNotConnectedPage(ctx.language);
    if (status === 'needs_reauth') return buildNeedsReauthPage(ctx.language);

    const access = ctx.account!.access;
    let token: string;
    try {
      token = await access.token();
    } catch (err) {
      if (err instanceof ReauthRequiredError) return buildNeedsReauthPage(ctx.language);
      throw err;
    }
    const target = await this.targets.get(ctx.userId);
    if (!target) return buildHomePage(ctx, []);

    try {
      const notes = await this.client.recentNotes(token, target, 30);
      return buildHomePage(ctx, notes, target.tableUrl);
    } catch (err) {
      if (err instanceof FeishuAuthError) {
        await ctx.account?.access.invalidate();
        return buildNeedsReauthPage(ctx.language);
      }
      if (err instanceof FeishuTableMissingError) return buildTableMissingPage(ctx.language);
      // FeishuRateLimitError, FeishuUnavailableError, other
      return buildUnavailablePage(ctx.language);
    }
  }

  async handleAction(ctx: PluginUserContext, req: PluginActionRequest): Promise<unknown> {
    if (req.action !== 'add_note') return {};
    const content = req.text ?? '';

    // 授权失效（含缺失 account）→ 返回需要重连页，带上这条没存上的全文
    const notSaved = () => ({ page: buildNotSavedReauthPage(content, ctx.language), failed: true });
    if (!ctx.account) return notSaved();
    const access = ctx.account.access;

    let token: string;
    try {
      token = await access.token();
    } catch (err) {
      if (err instanceof ReauthRequiredError) return notSaved();
      throw err;
    }

    const noteArgs = {
      title: withTestPrefix(cutText(content, 20), ctx.isTestAccount),
      content,
      tags: [] as string[],
      recordedAt: ctx.now,
      source: '插件页' as const,
    };

    let actualTarget: { appToken: string; tableId: string; tableUrl: string } = { appToken: '', tableId: '', tableUrl: '' };
    let toast = t('plugin.feishuNotes.saved', undefined, ctx.language);

    try {
      const { target, rebuilt } = await this.writeNote(token, ctx.userId, noteArgs);
      actualTarget = target;
      if (rebuilt) {
        toast = t('plugin.feishuNotes.tableRebuilt', undefined, ctx.language);
      }
    } catch (err) {
      if (err instanceof FeishuAuthError) {
        await access.invalidate();
        return notSaved();
      }
      return { toast: t('plugin.feishuNotes.unavailable', undefined, ctx.language), failed: true };
    }

    try {
      const freshNotes = await this.client.recentNotes(token, actualTarget, 30);
      return {
        page: buildHomePage(ctx, freshNotes, actualTarget.tableUrl),
        toast,
      };
    } catch (err) {
      // 飞书错误类的说明是固定文字；JSON 解析错误的说明会引用一小段原文，可能就是笔记内容，只写名字
      const reason = err instanceof FeishuError ? `${err.name}: ${err.message}` : (err as Error).name;
      this.logger.warn(`笔记已存，取最近笔记失败：${reason}`);
      // 两端收到新页面才清空输入框，只给提示的话写的字还在，容易再记一遍
      return { page: buildSavedListFailedPage(ctx.language), toast };
    }
  }

  async onUninstall(userId: string, manager: EntityManager): Promise<void> {
    await this.targets.deleteFor(userId, manager);
  }
}
