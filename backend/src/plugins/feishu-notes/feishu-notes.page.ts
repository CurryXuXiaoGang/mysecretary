import { cutText } from '../../common/text.util';
import type { Language } from '../../i18n/language';
import { t, type MessageKey } from '../../i18n/messages';
import type { FeishuNote } from './feishu.client';
import type { PluginUserContext } from '../plugin.types';
import { PLUGIN_LIMITS, type PluginBlock, type PluginPage } from '../plugin-output';

const CARD_BODY_MAX = 100;
// 带全文的笔记合计上限（UTF-8 字节）：整页 64 KB 里要给卡片本身留足位置
const COPY_TEXT_BUDGET_BYTES = 24 * 1024;

function text(key: string, language: Language): string {
  return t(`plugin.feishuNotes.${key}` as MessageKey, undefined, language);
}

// "2026-12-21" → "12月21日" (zh) or "Dec 21" (en)
function formatDateSection(isoDate: string, language: Language): string {
  if (isoDate === 'unknown') {
    return language === 'zh' ? '未知日期' : 'Unknown date';
  }
  const [year, month, day] = isoDate.split('-').map(Number);
  // Use UTC so the server's local timezone doesn't shift the date
  const d = new Date(Date.UTC(year, month - 1, day));
  if (language === 'zh') {
    return d.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', timeZone: 'UTC' });
  }
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

// HH:mm in user timezone (24-hour)
function formatTime(date: Date, timezone: string): string {
  return date.toLocaleTimeString('en-CA', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

// YYYY-MM-DD in user timezone (for grouping)
function isoDateKey(date: Date, timezone: string): string {
  return date.toLocaleDateString('en-CA', { timeZone: timezone });
}

/** 聊天卡片上的记录时间，按用户的时区：「12月24日 09:30」/「Dec 24 09:30」。插件页的日期在分组标题里，卡片只写时分 */
export function formatNoteTime(date: Date, timezone: string, language: Language): string {
  return `${formatDateSection(isoDateKey(date, timezone), language)} ${formatTime(date, timezone)}`;
}

// 笔记比卡片显示的长时带上全文供复制；notes 已按时间从新到旧排好，放不下的较旧笔记不带
function pickCopyTexts(notes: FeishuNote[]): Map<FeishuNote, string> {
  const picked = new Map<FeishuNote, string>();
  let usedBytes = 0;
  for (const note of notes) {
    if (note.content.length <= CARD_BODY_MAX) continue;
    const copyText = cutText(note.content, PLUGIN_LIMITS.text);
    const bytes = Buffer.byteLength(copyText, 'utf8');
    if (usedBytes + bytes > COPY_TEXT_BUDGET_BYTES) continue;
    picked.set(note, copyText);
    usedBytes += bytes;
  }
  return picked;
}

/** 一条笔记在卡片上的标题、正文和标签，插件页和聊天卡片共用。
 *  标题和标签可以直接在飞书里改，超过插件输出允许的长度时整页打不开、整张聊天卡片不显示，所以显示时截短 */
export function noteCardText(
  note: Pick<FeishuNote, 'title' | 'content' | 'tags'>,
  bodyMax: number,
): { title: string; body: string; tags: string[] } {
  return {
    title: cutText(note.title, PLUGIN_LIMITS.title),
    body: cutText(note.content, bodyMax),
    tags: note.tags.slice(0, PLUGIN_LIMITS.tagsPerCard).map((tag) => cutText(tag, PLUGIN_LIMITS.tagLength)),
  };
}

function noteToCard(
  note: FeishuNote,
  timezone: string,
  language: Language,
  tableUrl: string | undefined,
  copyText: string | undefined,
): Record<string, unknown> {
  const { title, body, tags } = noteCardText(note, CARD_BODY_MAX);
  const card: Record<string, unknown> = { title, body };
  if (copyText !== undefined) card.copy_text = copyText;
  if (tags.length > 0) card.tags = tags;
  if (note.recordedAt) card.meta = formatTime(note.recordedAt, timezone);
  if (tableUrl) card.link = { url: tableUrl, label: text('openInFeishu', language) };
  return card;
}

type DateGroup = { isoDate: string; notes: FeishuNote[] };

// 超限时并出来的那一组：isoDate 用这个占位值，标题显示「更早」
const EARLIER_GROUP = 'earlier';

// 一页最多放几组：整页积木不超过 PLUGIN_LIMITS.pageBlocks，「写一条」输入框占 1 个，每组占 2 个（组标题和笔记列表）
const MAX_GROUPS = Math.floor((PLUGIN_LIMITS.pageBlocks - 1) / 2);

function groupNotesByDate(notes: FeishuNote[], timezone: string): DateGroup[] {
  const groups = new Map<string, FeishuNote[]>();
  for (const note of notes) {
    const key = note.recordedAt ? isoDateKey(note.recordedAt, timezone) : 'unknown';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(note);
  }
  return [...groups.entries()]
    .sort((a, b) => {
      if (a[0] === 'unknown') return 1;
      if (b[0] === 'unknown') return -1;
      return b[0].localeCompare(a[0]);
    })
    .map(([isoDate, groupNotes]) => ({ isoDate, notes: groupNotes }));
}

// 分组超过一页放得下的数量时，保留最新的 MAX_GROUPS - 1 组，其余较早的（含记录时间未知的）并成一组「更早」，一条笔记都不丢
function capGroups(groups: DateGroup[]): DateGroup[] {
  if (groups.length <= MAX_GROUPS) return groups;
  const kept = groups.slice(0, MAX_GROUPS - 1);
  const earlier = groups.slice(MAX_GROUPS - 1).flatMap((g) => g.notes);
  return [...kept, { isoDate: EARLIER_GROUP, notes: earlier }];
}

export function buildNotConnectedPage(language: Language): PluginPage {
  return {
    title: text('title', language),
    blocks: [
      { type: 'notice', tone: 'info', text: text('notConnected', language) },
      {
        type: 'buttons',
        buttons: [{ label: text('connectButton', language), style: 'primary', action: { id: 'app:open_detail' } }],
      },
    ],
  };
}

export function buildNeedsReauthPage(language: Language): PluginPage {
  return {
    title: text('title', language),
    blocks: [
      { type: 'notice', tone: 'warning', text: text('needsReauth', language) },
      {
        type: 'buttons',
        buttons: [{ label: text('connectButton', language), style: 'primary', action: { id: 'app:open_detail' } }],
      },
    ],
  };
}

/** 点「记下」时才发现授权失效：这条没存上，换成这一页后输入框也没了，所以把写的全文带回去给用户复制 */
export function buildNotSavedReauthPage(content: string, language: Language): PluginPage {
  const { title, blocks: [warning, ...connect] } = buildNeedsReauthPage(language);
  // 不用 cutText：它把一个 emoji 算两个字，写满 2000 字又带 emoji 的会少掉结尾；提交和页面检查都只算一个
  const full = Array.from(content).slice(0, PLUGIN_LIMITS.text).join('');
  return {
    title,
    blocks: [
      warning,
      { type: 'text', text: text('notSavedCopy', language) },
      { type: 'text', text: full, copyable: true },
      ...connect,
    ],
  };
}

function noteInput(language: Language): PluginBlock {
  return {
    type: 'input',
    placeholder: text('inputPlaceholder', language),
    multiline: true,
    submitLabel: text('submitLabel', language),
    action: { id: 'add_note' },
  };
}

// 笔记列表没取到时用：说明原因，输入框留着，还能接着记
function inputWithWarning(key: 'unavailable' | 'tableMissing' | 'savedListFailed', language: Language): PluginPage {
  return {
    title: text('title', language),
    blocks: [noteInput(language), { type: 'notice', tone: 'warning', text: text(key, language) }],
  };
}

export function buildUnavailablePage(language: Language): PluginPage {
  return inputWithWarning('unavailable', language);
}

export function buildTableMissingPage(language: Language): PluginPage {
  return inputWithWarning('tableMissing', language);
}

/** 刚记下的一条已经存好，只是列表没取到。不能只说飞书不可用，会让人以为没存上，再记一遍 */
export function buildSavedListFailedPage(language: Language): PluginPage {
  return inputWithWarning('savedListFailed', language);
}

export function buildHomePage(
  ctx: PluginUserContext,
  notes: FeishuNote[],
  tableUrl?: string,
): PluginPage {
  if (notes.length === 0) {
    return {
      title: text('title', ctx.language),
      blocks: [
        noteInput(ctx.language),
        { type: 'empty', title: text('emptyState', ctx.language) },
      ],
    };
  }

  const groups = capGroups(groupNotesByDate(notes, ctx.timezone));
  // 按显示的先后分全文的额度：没有日期的笔记排在最后，取回来时在前面也不占前面笔记的
  const copyTexts = pickCopyTexts(groups.flatMap((group) => group.notes));
  const noteBlocks: unknown[] = [];
  for (const group of groups) {
    const sectionTitle = group.isoDate === EARLIER_GROUP
      ? text('earlier', ctx.language)
      : formatDateSection(group.isoDate, ctx.language);
    noteBlocks.push({ type: 'section', title: sectionTitle });
    noteBlocks.push({
      type: 'card_list',
      items: group.notes.map((n) => noteToCard(n, ctx.timezone, ctx.language, tableUrl, copyTexts.get(n))),
    });
  }

  return {
    title: text('title', ctx.language),
    blocks: [noteInput(ctx.language), ...noteBlocks] as PluginPage['blocks'],
  };
}
