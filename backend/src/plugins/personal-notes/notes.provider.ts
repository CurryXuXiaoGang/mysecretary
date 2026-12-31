import { Logger } from '@nestjs/common';
import { z } from 'zod';
import { cutText } from '../../common/text.util';
import { errorKind } from '../../common/error.util';
import { t, type MessageKey } from '../../i18n/messages';
import { formatNoteTime } from '../feishu-notes/feishu-notes.page';
import { TEST_ACCOUNT_NOTE_PREFIX } from '../feishu-notes/feishu-notes.provider';
import { ReauthRequiredError } from '../plugin-errors';
import { PLUGIN_LIMITS, type PluginBlock, type PluginPage } from '../plugin-output';
import type {
  CapabilityResult, KeyConnector, Localized, PluginAccount, PluginActionRequest, PluginAudience,
  PluginCapability, PluginManifest, PluginProvider, PluginUserContext,
} from '../plugin.types';
import { NoteAuthError, NoteUncertainError, type Note, type NoteBackend } from './note-backend';

export interface NotesPluginSpec {
  manifest: Omit<PluginManifest, 'needsAccount' | 'hasDailyCard'>;
  serviceName: Localized;
  guide: KeyConnector['guide'];
  descriptions: { add: Localized; search: Localized; recent: Localized; read: Localized };
  /** 插件页列表的小标题、没有笔记时的话：各家"最近"的意思不一样 */
  recentHeading: Localized;
  noRecent: Localized;
}

const CONTENT_MAX = 2000;
const MODEL_LIST_MAX = 10;
const MODEL_ITEM_MAX = 200;
const MODEL_NOTE_MAX = 4000;
const CHAT_LIST_MAX = 3;
const CHAT_BODY_MAX = 200;
const PAGE_LIST_MAX = 20;
const PAGE_BODY_MAX = 100;
// 插件页带全文的笔记合计上限（UTF-8 字节）：整页 64 KB 里要给卡片本身留足位置
const PAGE_COPY_BUDGET_BYTES = 24 * 1024;
// 记下以后刷新列表最多等这么久：写入本身可能已经用掉 20 秒，整个动作要在插件运行时的 30 秒之内返回
const LIST_AFTER_SAVE_MS = 5_000;

/** error 有值就是没办成 */
type Failure = 'auth' | 'down' | 'unsure';
type Outcome<T> = { value?: T; error?: Failure };
const CHAT_FAILURE: Record<Failure, string> = { auth: 'chatNeedsReauth', down: 'chatUnavailable', unsure: 'chatUncertain' };

export class NotesProvider implements PluginProvider {
  private readonly logger = new Logger(NotesProvider.name);
  readonly savesNotes = true;
  readonly manifest: PluginManifest;
  readonly account: PluginAccount;
  readonly capabilities: PluginCapability[];

  constructor(
    private readonly spec: NotesPluginSpec,
    private readonly backend: NoteBackend,
    private readonly allowedUserIds: string[],
  ) {
    this.manifest = { ...spec.manifest, needsAccount: true, hasDailyCard: false };
    this.account = {
      serviceName: spec.serviceName,
      connector: {
        kind: 'key',
        guide: spec.guide,
        verify: async (_ctx, key) => {
          try {
            await backend.verify(key);
          } catch (err) {
            if (err instanceof NoteAuthError) throw new ReauthRequiredError();
            throw err;
          }
        },
      },
    };
    this.capabilities = [
      {
        name: 'add_note',
        description: spec.descriptions.add,
        changesData: true,
        schema: z.object({ content: z.string().min(1).max(CONTENT_MAX), title: z.string().max(30).optional() }),
        invoke: (ctx, args) => this.addNote(ctx, args as { content: string; title?: string }),
      },
      {
        name: 'search_notes',
        description: spec.descriptions.search,
        changesData: false,
        schema: z.object({ keyword: z.string().min(1).max(50) }),
        invoke: async (ctx, args) => {
          const found = await this.call(ctx, key => this.backend.search(key, (args as { keyword: string }).keyword));
          return this.listResult(ctx, found, this.text(ctx, 'noSearchResults'));
        },
      },
      {
        name: 'recent_notes',
        description: spec.descriptions.recent,
        changesData: false,
        schema: z.object({}),
        invoke: async (ctx) => {
          const found = await this.call(ctx, key => this.backend.recent(key));
          return this.listResult(ctx, found, spec.noRecent[ctx.language]);
        },
      },
      {
        name: 'read_note',
        description: spec.descriptions.read,
        changesData: false,
        schema: z.object({ note_id: z.string().min(1).max(100) }),
        invoke: (ctx, args) => this.readNote(ctx, (args as { note_id: string }).note_id),
      },
    ];
  }

  isAvailableTo(audience: PluginAudience): boolean {
    return this.allowedUserIds.includes(audience.userId);
  }

  async getPage(ctx: PluginUserContext): Promise<PluginPage> {
    const status = ctx.account?.status ?? 'none';
    if (status === 'none') return this.connectPage(ctx, 'info', this.text(ctx, 'notConnected'));
    if (status === 'needs_reauth') return this.reauthPage(ctx);
    const found = await this.call(ctx, key => this.backend.recent(key));
    if (!found.error) return this.homePage(ctx, found.value);
    return found.error === 'auth' ? this.reauthPage(ctx) : this.listFailedPage(ctx, 'listFailed');
  }

  async handleAction(ctx: PluginUserContext, req: PluginActionRequest): Promise<unknown> {
    if (req.action !== 'add_note') return {};
    const content = req.text ?? '';
    if (!content.trim()) return { toast: this.text(ctx, 'emptyContent'), failed: true };
    // 和两端输入框、页面检查一样，一个 emoji 只算一个字
    if (Array.from(content).length > CONTENT_MAX) return { toast: this.text(ctx, 'tooLong'), failed: true };

    const saved = await this.call(ctx, key => this.backend.add(key, { title: this.titleFor(ctx, content), content }));
    if (saved.error === 'unsure') {
      return { page: this.uncertainPage(ctx, content), toast: this.text(ctx, 'uncertain'), failed: true };
    }
    if (saved.error) {
      return saved.error === 'auth'
        ? { page: this.notSavedPage(ctx, content), failed: true }
        : { toast: this.text(ctx, 'toastUnavailable'), failed: true };
    }
    const toast = this.text(ctx, 'saved');
    const found = await this.recentAfterSave(ctx);
    // 两端收到新页面才清空输入框，只给提示的话写的字还在，容易再记一遍
    if (!found.error) return { page: this.homePage(ctx, found.value), toast };
    return { page: found.error === 'auth' ? this.reauthPage(ctx) : this.listFailedPage(ctx, 'savedListFailed'), toast };
  }

  private async recentAfterSave(ctx: PluginUserContext): Promise<Outcome<Note[]>> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<Outcome<Note[]>>(resolve => {
      timer = setTimeout(() => resolve({ error: 'down' }), LIST_AFTER_SAVE_MS);
    });
    try {
      return await Promise.race([this.call(ctx, key => this.backend.recent(key)), late]);
    } finally {
      clearTimeout(timer);
    }
  }

  // 笔记只在对方账号里，卸载时这边没有要删的
  async onUninstall(): Promise<void> {}

  // ── 聊天 ────────────────────────────────────────────────────────────────

  private async addNote(ctx: PluginUserContext, { content, title }: { content: string; title?: string }): Promise<CapabilityResult> {
    const saved = this.titleFor(ctx, content, title);
    const done = await this.call(ctx, key => this.backend.add(key, { title: saved, content }));
    if (done.error) return this.failure(ctx, done.error);
    return {
      result: { saved: true, title: saved },
      card: { blocks: [{ type: 'card_list', items: [this.card(ctx, { id: '', title: saved, content, at: null }, CHAT_BODY_MAX, true)] }] },
    };
  }

  private listResult(ctx: PluginUserContext, found: Outcome<Note[]>, emptyMessage: string): CapabilityResult {
    if (found.error) return this.failure(ctx, found.error);
    const notes = found.value;
    if (notes.length === 0) {
      return { result: { notes: [], message: emptyMessage }, card: { blocks: [{ type: 'text', text: emptyMessage }] } };
    }
    const more = notes.length - CHAT_LIST_MAX;
    return {
      result: {
        notice: this.text(ctx, 'notice'),
        notes: notes.slice(0, MODEL_LIST_MAX).map(n => ({
          id: n.id,
          title: n.title,
          // 没有正文就明说，不给一个空的 content 让模型当成读过了
          ...(n.content
            ? { content: cutText(n.content, MODEL_ITEM_MAX), ...(n.content.length > MODEL_ITEM_MAX ? { truncated: true } : {}) }
            : { only_title: this.text(ctx, 'onlyTitle') }),
          ...(n.at ? { recordedAt: n.at.toISOString() } : {}),
        })),
      },
      card: {
        blocks: [
          { type: 'card_list', items: notes.slice(0, CHAT_LIST_MAX).map(n => this.card(ctx, n, CHAT_BODY_MAX, n.content.length > CHAT_BODY_MAX)) },
          ...(more > 0 ? [{ type: 'text', text: this.text(ctx, 'moreInPlugin', { count: more }) }] : []),
        ],
      },
    };
  }

  private async readNote(ctx: PluginUserContext, id: string): Promise<CapabilityResult> {
    const found = await this.call(ctx, key => this.backend.read(key, id));
    if (found.error) return this.failure(ctx, found.error);
    const note = found.value;
    return {
      result: {
        notice: this.text(ctx, 'notice'),
        id: note.id,
        ...(note.title ? { title: note.title } : {}),
        content: cutText(note.content, MODEL_NOTE_MAX),
        truncated: note.content.length > MODEL_NOTE_MAX,
      },
      card: { blocks: [{ type: 'card_list', items: [this.card(ctx, note, CHAT_BODY_MAX, note.content.length > CHAT_BODY_MAX)] }] },
    };
  }

  private failure(ctx: PluginUserContext, error: Failure): CapabilityResult {
    return { result: { error: this.text(ctx, CHAT_FAILURE[error]) } };
  }

  // ── 调对方 ──────────────────────────────────────────────────────────────

  /** 取密钥、调一次对方，把失败归成"要重新连接"、"暂时用不了"和"不确定记上没有"三种 */
  private async call<T>(ctx: PluginUserContext, work: (key: string) => Promise<T>): Promise<Outcome<T>> {
    const access = ctx.account?.access;
    if (!access) return { error: 'auth' };
    try {
      return { value: await work(await access.token()) };
    } catch (err) {
      if (err instanceof NoteAuthError) {
        await access.invalidate();
        return { error: 'auth' };
      }
      if (err instanceof ReauthRequiredError) return { error: 'auth' };
      // 只记错误种类：原话里可能带着密钥或笔记内容
      this.logger.warn(`插件 ${this.manifest.id} 调用失败：${errorKind(err)}`);
      return { error: err instanceof NoteUncertainError ? 'unsure' : 'down' };
    }
  }

  // ── 文字和页面 ──────────────────────────────────────────────────────────

  private text(ctx: PluginUserContext, key: string, params: Record<string, string | number> = {}): string {
    return t(`plugin.notes.${key}` as MessageKey, { name: this.spec.serviceName[ctx.language], ...params }, ctx.language);
  }

  private titleFor(ctx: PluginUserContext, content: string, title?: string): string {
    const base = title || cutText(content, 20);
    return ctx.isTestAccount ? `${TEST_ACCOUNT_NOTE_PREFIX}${base}` : base;
  }

  private card(ctx: PluginUserContext, note: Note, bodyMax: number, withCopy: boolean) {
    return {
      title: cutText(note.title || this.text(ctx, 'untitled'), PLUGIN_LIMITS.title),
      body: cutText(note.content, bodyMax),
      ...(note.at ? { meta: formatNoteTime(note.at, ctx.timezone, ctx.language) } : {}),
      ...(withCopy && note.content ? { copy_text: cutText(note.content, PLUGIN_LIMITS.text) } : {}),
    };
  }

  private input(ctx: PluginUserContext): PluginBlock {
    return {
      type: 'input',
      placeholder: this.text(ctx, 'inputPlaceholder'),
      multiline: true,
      submitLabel: this.text(ctx, 'submitLabel'),
      action: { id: 'add_note' },
    };
  }

  private page(ctx: PluginUserContext, blocks: PluginBlock[]): PluginPage {
    return { title: this.manifest.name[ctx.language], blocks };
  }

  private homePage(ctx: PluginUserContext, notes: Note[]): PluginPage {
    if (notes.length === 0) {
      return this.page(ctx, [this.input(ctx), { type: 'empty', title: this.spec.noRecent[ctx.language] }]);
    }
    let usedBytes = 0;
    const items = notes.slice(0, PAGE_LIST_MAX).map(n => {
      const bytes = Buffer.byteLength(cutText(n.content, PLUGIN_LIMITS.text), 'utf8');
      const withCopy = n.content.length > PAGE_BODY_MAX && usedBytes + bytes <= PAGE_COPY_BUDGET_BYTES;
      if (withCopy) usedBytes += bytes;
      return this.card(ctx, n, PAGE_BODY_MAX, withCopy);
    });
    return this.page(ctx, [
      this.input(ctx),
      { type: 'section', title: this.spec.recentHeading[ctx.language] },
      { type: 'card_list', items },
    ]);
  }

  private listFailedPage(ctx: PluginUserContext, key: 'listFailed' | 'savedListFailed'): PluginPage {
    return this.page(ctx, [this.input(ctx), { type: 'notice', tone: 'warning', text: this.text(ctx, key) }]);
  }

  private connectPage(ctx: PluginUserContext, tone: 'info' | 'warning', message: string): PluginPage {
    return this.page(ctx, [
      { type: 'notice', tone, text: message },
      { type: 'buttons', buttons: [{ label: this.text(ctx, 'connectButton'), style: 'primary', action: { id: 'app:open_detail' } }] },
    ]);
  }

  private reauthPage(ctx: PluginUserContext): PluginPage {
    return this.connectPage(ctx, 'warning', this.text(ctx, 'needsReauth'));
  }

  /** 不确定记上没有：不放输入框，免得顺手再记一遍；写的全文带回去 */
  private uncertainPage(ctx: PluginUserContext, content: string): PluginPage {
    return this.page(ctx, [
      { type: 'notice', tone: 'warning', text: this.text(ctx, 'uncertain') },
      { type: 'text', text: this.text(ctx, 'uncertainCopy') },
      { type: 'text', text: content, copyable: true },
    ]);
  }

  /** 点「记下」时才发现密钥失效：换成这一页后输入框也没了，所以把写的全文带回去给用户复制 */
  private notSavedPage(ctx: PluginUserContext, content: string): PluginPage {
    const { title, blocks: [warning, buttons] } = this.reauthPage(ctx);
    return {
      title,
      blocks: [
        warning,
        { type: 'text', text: this.text(ctx, 'notSavedCopy') },
        { type: 'text', text: content, copyable: true },
        buttons,
      ],
    };
  }
}
