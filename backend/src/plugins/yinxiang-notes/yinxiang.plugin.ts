import type { NoteBackend } from '../personal-notes/note-backend';
import type { FolderStore } from '../personal-notes/note-folders';
import { NotesProvider, type NotesPluginSpec } from '../personal-notes/notes.provider';

const SPEC: NotesPluginSpec = {
  manifest: {
    id: 'yinxiang-notes',
    name: { zh: '印象笔记', en: 'Yinxiang Biji' },
    icon: { glyph: { zh: '印', en: 'YX' }, color: '#16A34A' },
    intro: { zh: '说一句就记进印象笔记（国内版）', en: 'Say it once and it is saved to Yinxiang Biji (Evernote China)' },
    description: {
      zh: '对秘书说"记到印象笔记……"，笔记就存进你自己的印象笔记，也能让秘书搜、读。只支持国内版会员账号。"看最近"：没选笔记本时是最近 30 天新建的，选了以后是那个笔记本里的。',
      en: 'Tell your assistant "save to Yinxiang…" and it goes into your own Yinxiang Biji; you can also ask it to search and read. Only paid accounts of the China edition work. "Recent" shows notes created in the last 30 days, or the notes in the notebook you chose.',
    },
    dataLocation: { zh: '笔记存在你自己的印象笔记账号里', en: 'Notes are stored in your own Yinxiang Biji account' },
    willDo: [
      { zh: '把你让它记的内容存成一篇印象笔记', en: 'Save what you ask it to note as a Yinxiang note' },
      { zh: '按你的要求搜、读你的印象笔记', en: 'Search and read your Yinxiang notes when you ask' },
    ],
    cannotDo: [
      { zh: '修改、移动、删除你的笔记', en: 'Edit, move or delete your notes' },
      { zh: '处理笔记里的图片和附件', en: 'Handle images or attachments in notes' },
    ],
  },
  serviceName: { zh: '印象笔记', en: 'Yinxiang Biji' },
  guide: {
    url: 'https://app.yinxiang.com/third/skills-oauth/',
    label: { zh: 'Token', en: 'token' },
    steps: [
      {
        zh: '只支持国内版印象笔记（yinxiang.com），而且要是会员账号；国际版 Evernote 用不了',
        en: 'Only the China edition (yinxiang.com) works, and you need to be a paying member; international Evernote accounts do not work',
      },
      {
        zh: '点下面的链接，登录印象笔记，点「生成新 Token」（手机上没跳回这一页的话，登录后再点一次链接）',
        en: 'Open the link below, sign in to Yinxiang and tap “生成新 Token” (if signing in does not bring you back to that page, open the link again)',
      },
      {
        zh: '当场把整串复制下来：离开那个页面就再也看不到了',
        en: 'Copy the whole string right away: it cannot be shown again after you leave that page',
      },
      { zh: '回到这里，粘贴到下面的框里，点「同意并连接印象笔记」', en: 'Come back, paste it into the box below and tap “Agree and connect Yinxiang Biji”' },
      {
        zh: '以后要撤销令牌，得在生成它的那个网页上操作；撤销会让以前生成的全部令牌失效，别的工具在用的也会断开',
        en: 'To revoke a token later, use the page where you created it; revoking disables every token you have generated before, so other tools using one will be disconnected too',
      },
    ],
  },
  descriptions: {
    add: {
      zh: '记一条笔记到用户的印象笔记。要记住的信息（想法、资料、别人说的话、清单）用这项；要做的事建任务，有日期时间直接建，用“记一下”又没说哪天先问；分不清就问放笔记还是日历。用户点名“记到印象笔记”一定用这项，有时间也一样；只说“记到笔记里”且只装了一个笔记插件时用这项。存进用户在插件页选好的笔记本，这里不能按名字指定笔记本：点名别的照常记，告诉他去插件页换，别说记到了那里。',
      en: 'Save info to Yinxiang Biji. To-dos are tasks (no date: ask). "Notes" -> only if one note app. Unsure -> ask. Can\'t pick a notebook by name: save anyway, say it\'s changed on the plugin page.',
    },
    search: {
      zh: '按关键词搜印象笔记。只返回标题，要看内容再用 read_note。',
      en: 'Search Yinxiang notes by keyword. Returns titles only; use read_note for the content.',
    },
    recent: {
      zh: '看最近的印象笔记：没选笔记本时是最近 30 天新建的，选了以后是那个笔记本里的。',
      en: 'Recent Yinxiang notes: created in the last 30 days, or those in the notebook the user chose.',
    },
    read: {
      zh: '按编号读一篇印象笔记的正文，编号来自搜索或最近笔记的结果。',
      en: 'Read one Yinxiang note by the id returned from search or recent.',
    },
  },
  recentHeading: { zh: '最近 30 天的笔记', en: 'Notes from the last 30 days' },
  noRecent: { zh: '最近 30 天没有新笔记', en: 'No new notes in the last 30 days' },
  wording: 'yinxiang',
  flatFolders: true,
};

export function yinxiangNotesProvider(backend: NoteBackend, allowedUserIds: string[], folders: FolderStore): NotesProvider {
  return new NotesProvider(SPEC, backend, allowedUserIds, folders);
}
