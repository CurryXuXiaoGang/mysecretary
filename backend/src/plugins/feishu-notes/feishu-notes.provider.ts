import type { EntityManager } from 'typeorm';
import { z } from 'zod';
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
} from '../plugin.types';
import type { FeishuClient, FeishuNote } from './feishu.client';
import type { FeishuNotesTargets } from './feishu-notes.targets';
import { FeishuNotesConnector } from './feishu-notes.connector';
import type { FeishuConfig } from './feishu.config';
import { buildNotConnectedPage, buildNeedsReauthPage, buildHomePage, buildUnavailablePage } from './feishu-notes.page';

// ── helpers ───────────────────────────────────────────────────────────────

function fn(
  key: Parameters<typeof t>[0],
  params?: Parameters<typeof t>[1],
  language: Language = 'zh',
): string {
  return t(key, params, language);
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

function toCardItems(notes: FeishuNote[]): Array<{
  title: string; body: string; tags: string[]; meta?: string;
}> {
  return notes.map(n => ({
    title: n.title,
    body:  n.content.slice(0, 200),
    tags:  n.tags,
    ...(n.recordedAt != null ? { meta: n.recordedAt.toISOString() } : {}),
  }));
}

// ── provider ──────────────────────────────────────────────────────────────

export class FeishuNotesProvider implements PluginProvider {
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
    ],
    cannotDo: [
      {
        zh: '你的日程、聊天记录和其他插件的数据',
        en: "Your schedule, chat history, or other plugins' data",
      },
      {
        zh: '你飞书里的其他文档和表格',
        en: 'Other documents and Bases in your Feishu',
      },
    ],
    needsAccount: true,
    hasDailyCard: false,
  };

  readonly account: PluginAccount;

  readonly capabilities: PluginCapability[];

  constructor(
    private readonly client: FeishuClient,
    private readonly targets: FeishuNotesTargets,
    private readonly cfg: FeishuConfig,
  ) {
    this.account = {
      serviceName: { zh: '飞书', en: 'Feishu' },
      connector:   new FeishuNotesConnector(client, targets),
    };

    this.capabilities = [
      // ── add_note ────────────────────────────────────────────────────────
      {
        name:        'add_note',
        description: { zh: '记一条笔记', en: 'Save a note' },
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
          const effectiveTitle = title ?? content.slice(0, 20);
          const accessToken = await ctx.account!.access.token();
          const target = (await this.targets.get(ctx.userId))!;

          await this.client.addNote(accessToken, target, {
            title:      effectiveTitle,
            content,
            tags,
            recordedAt: ctx.now,
            source:     '聊天',
          });

          const card = {
            title:  effectiveTitle.slice(0, 80),
            blocks: [
              {
                type:  'card_list' as const,
                items: [
                  {
                    title: effectiveTitle,
                    body:  content.slice(0, 100),
                    tags,
                    link:  {
                      url:   target.tableUrl,
                      label: fn('plugin.feishuNotes.openInFeishu', undefined, ctx.language),
                    },
                  },
                ],
              },
            ],
          };

          return { result: { saved: true, title: effectiveTitle, tags }, card };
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
          const accessToken = await ctx.account!.access.token();
          const target = (await this.targets.get(ctx.userId))!;
          const notes   = await this.client.searchNotes(accessToken, target, keyword, 10);

          if (notes.length === 0) {
            const msg = fn('plugin.feishuNotes.noSearchResults', undefined, ctx.language);
            return {
              result: { notes: [], message: msg },
              card:   { blocks: [{ type: 'text' as const, text: msg }] },
            };
          }

          return {
            result: { notes: toNoteResults(notes) },
            card:   { blocks: [{ type: 'card_list' as const, items: toCardItems(notes) }] },
          };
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
          const days        = (args as { days?: number }).days ?? 7;
          const accessToken = await ctx.account!.access.token();
          const target      = (await this.targets.get(ctx.userId))!;
          const fetched     = await this.client.recentNotes(accessToken, target, 50);

          const cutoff  = new Date(ctx.now.getTime() - days * 24 * 60 * 60 * 1000);
          const notes   = fetched
            .filter(n => n.recordedAt != null && n.recordedAt >= cutoff)
            .slice(0, 20);

          if (notes.length === 0) {
            const msg = fn('plugin.feishuNotes.noRecentNotes', { days }, ctx.language);
            return {
              result: { notes: [], message: msg },
              card:   { blocks: [{ type: 'text' as const, text: msg }] },
            };
          }

          return {
            result: { notes: toNoteResults(notes) },
            card:   { blocks: [{ type: 'card_list' as const, items: toCardItems(notes) }] },
          };
        },
      },
    ];
  }

  isAvailableTo(userId: string): boolean {
    return this.cfg.allowedUserIds.some(id => id === userId);
  }

  async getPage(ctx: PluginUserContext, _name: string): Promise<unknown> {
    const status = ctx.account?.status ?? 'none';
    if (status === 'none') return buildNotConnectedPage(ctx.language);
    if (status === 'needs_reauth') return buildNeedsReauthPage(ctx.language);

    const access = ctx.account!.access;
    const token = await access.token();
    const target = await this.targets.get(ctx.userId);
    if (!target) return buildHomePage(ctx, []);
    try {
      const notes = await this.client.recentNotes(token, target, 30);
      return buildHomePage(ctx, notes, target.tableUrl);
    } catch {
      return buildUnavailablePage(ctx.language);
    }
  }

  async handleAction(ctx: PluginUserContext, req: PluginActionRequest): Promise<unknown> {
    if (req.action !== 'add_note') return {};
    const content = req.text ?? '';
    const access = ctx.account!.access;
    const token = await access.token();
    const target = await this.targets.get(ctx.userId);
    if (!target) return { toast: t('plugin.feishuNotes.unavailable', undefined, ctx.language) };
    try {
      await this.client.addNote(token, target, {
        title: content.slice(0, 20),
        content,
        tags: [],
        recordedAt: ctx.now,
        source: '插件页',
      });
      const freshNotes = await this.client.recentNotes(token, target, 30);
      return {
        page: buildHomePage(ctx, freshNotes, target.tableUrl),
        toast: t('plugin.feishuNotes.saved', undefined, ctx.language),
      };
    } catch {
      return { toast: t('plugin.feishuNotes.unavailable', undefined, ctx.language) };
    }
  }

  async onUninstall(userId: string, manager: EntityManager): Promise<void> {
    await this.targets.deleteFor(userId, manager);
  }
}
