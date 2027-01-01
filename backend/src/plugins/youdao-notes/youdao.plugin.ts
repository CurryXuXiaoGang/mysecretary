import type { NoteBackend } from '../personal-notes/note-backend';
import type { FolderStore } from '../personal-notes/note-folders';
import { NotesProvider, type NotesPluginSpec } from '../personal-notes/notes.provider';

const SPEC: NotesPluginSpec = {
  manifest: {
    id: 'youdao-notes',
    name: { zh: '有道云笔记', en: 'Youdao Note' },
    icon: { glyph: { zh: '有', en: 'YD' }, color: '#D9362B' },
    intro: { zh: '说一句就记进有道云笔记', en: 'Say it once and it is saved to Youdao Note' },
    description: {
      zh: '对秘书说"记到有道……"，笔记就存进你自己的有道云笔记，也能让秘书搜、读。"看最近"：没选文件夹时是最近收藏的，选了以后是那个文件夹里的。',
      en: 'Tell your assistant "save to Youdao…" and it goes into your own Youdao Note; you can also ask it to search and read. "Recent" shows your recently favorited notes, or the notes in the folder you chose.',
    },
    dataLocation: { zh: '笔记存在你自己的有道云笔记账号里', en: 'Notes are stored in your own Youdao Note account' },
    willDo: [
      { zh: '把你让它记的内容存成一篇有道笔记', en: 'Save what you ask it to note as a Youdao note' },
      { zh: '按你的要求搜、读你的有道笔记', en: 'Search and read your Youdao notes when you ask' },
    ],
    cannotDo: [
      { zh: '修改、删除你的笔记；移动只限把刚记的那篇挪进你选的文件夹', en: 'Edit or delete your notes; it only moves a note it just saved into your chosen folder' },
      { zh: '处理笔记里的图片和附件', en: 'Handle images or attachments in notes' },
    ],
  },
  serviceName: { zh: '有道云笔记', en: 'Youdao Note' },
  guide: {
    url: 'https://mopen.163.com/',
    label: { zh: 'API Key', en: 'API Key' },
    steps: [
      {
        zh: '先在有道云笔记里绑定手机号（用微信、邮箱注册的账号尤其要看一下，绑过就跳过）',
        en: 'First link a phone number to your Youdao Note account (check this if you signed up with WeChat or email; skip if already linked)',
      },
      {
        zh: '点下面的链接打开网易智能开发者平台，用同一个手机号登录（换别的手机号，读不到你的笔记）',
        en: 'Open the NetEase developer platform with the link below and sign in with that same phone number (another number cannot reach your notes)',
      },
      { zh: '在那个平台上创建一个 API Key，把整串复制下来', en: 'Create an API Key on that platform and copy the whole string' },
      { zh: '回到这里，粘贴到下面的框里，点「同意并连接有道云笔记」', en: 'Come back, paste it into the box below and tap “Agree and connect Youdao Note”' },
    ],
  },
  descriptions: {
    // 记笔记还是建任务写在这里而不是系统提示词：只有装了笔记插件的人才需要这条分界
    add: {
      zh: '记一条笔记到用户的有道云笔记。要记住的信息（想法、资料、别人说的话、清单）用这项；要做的事建任务，有日期时间直接建，用“记一下”又没说哪天先问；分不清就问放笔记还是日历。用户点名“记到有道”一定用这项，有时间也一样；只说“记到笔记里”且只装了一个笔记插件时用这项。存进用户在插件页选好的文件夹，这里不能按名字指定文件夹：点名别的照常记，告诉他去插件页换，别说记到了那里。',
      en: 'Save info to Youdao. To-dos are tasks (no date: ask). "Notes" -> only if one note app. Unsure -> ask. Can\'t pick a folder by name: save anyway, say it\'s changed on the plugin page.',
    },
    search: {
      zh: '按关键词搜有道云笔记。只返回标题，要看内容再用 read_note。',
      en: 'Search Youdao notes by keyword. Returns titles only; use read_note for the content.',
    },
    recent: {
      zh: '看最近的有道笔记：没选文件夹时是最近收藏的，选了以后是那个文件夹里的。',
      en: 'Recent Youdao notes: recently favorited ones, or those in the folder the user chose.',
    },
    read: {
      zh: '按编号读一篇有道笔记的正文，编号来自搜索或最近收藏的结果。',
      en: 'Read one Youdao note by the id returned from search or recent.',
    },
  },
  recentHeading: { zh: '最近收藏的笔记', en: 'Recent favorites' },
  noRecent: { zh: '没有最近收藏的笔记', en: 'No recent favorite notes' },
};

export function youdaoNotesProvider(backend: NoteBackend, allowedUserIds: string[], folders: FolderStore): NotesProvider {
  return new NotesProvider(SPEC, backend, allowedUserIds, folders);
}
