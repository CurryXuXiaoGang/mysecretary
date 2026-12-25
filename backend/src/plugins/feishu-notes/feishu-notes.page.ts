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

// 笔记比卡片显示的长时带上全文供复制；notes 已按时间从新到旧排好，放不下的较旧笔记不带
function pickCopyTexts(notes: FeishuNote[]): Map<FeishuNote, string> {
  const picked = new Map<FeishuNote, string>();
  let usedBytes = 0;
  for (const note of notes) {
    if (note.content.length <= CARD_BODY_MAX) continue;
    const copyText = note.content.slice(0, PLUGIN_LIMITS.text);
    const bytes = Buffer.byteLength(copyText, 'utf8');
    if (usedBytes + bytes > COPY_TEXT_BUDGET_BYTES) continue;
    picked.set(note, copyText);
    usedBytes += bytes;
  }
  return picked;
}

function noteToCard(
  note: FeishuNote,
  timezone: string,
  language: Language,
  tableUrl: string | undefined,
  copyText: string | undefined,
): Record<string, unknown> {
  const card: Record<string, unknown> = {
    title: note.title,
    body: note.content.slice(0, CARD_BODY_MAX),
  };
  if (copyText !== undefined) card.copy_text = copyText;
  if (note.tags.length > 0) card.tags = note.tags;
  if (note.recordedAt) card.meta = formatTime(note.recordedAt, timezone);
  if (tableUrl) card.link = { url: tableUrl, label: text('openInFeishu', language) };
  return card;
}

type DateGroup = { isoDate: string; notes: FeishuNote[] };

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
function inputWithWarning(key: 'unavailable' | 'tableMissing', language: Language): PluginPage {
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

  const copyTexts = pickCopyTexts(notes);
  const groups = groupNotesByDate(notes, ctx.timezone);
  const noteBlocks: unknown[] = [];
  for (const group of groups) {
    noteBlocks.push({ type: 'section', title: formatDateSection(group.isoDate, ctx.language) });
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
