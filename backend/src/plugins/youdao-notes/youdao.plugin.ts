import type { NoteBackend } from '../personal-notes/note-backend';
import { NotesProvider, type NotesPluginSpec } from '../personal-notes/notes.provider';

const SPEC: NotesPluginSpec = {
  manifest: {
    id: 'youdao-notes',
    name: { zh: '有道云笔记', en: 'Youdao Note' },
    icon: { glyph: { zh: '有', en: 'YD' }, color: '#D9362B' },
    intro: { zh: '说一句就记进有道云笔记', en: 'Say it once and it is saved to Youdao Note' },
    description: {
      zh: '对秘书说"记到有道……"，笔记就存进你自己的有道云笔记，也能让秘书搜、读。"看最近"列的是有道里最近收藏的笔记。',
      en: 'Tell your assistant "save to Youdao…" and it goes into your own Youdao Note; you can also ask it to search and read. "Recent" lists the notes you recently saved to favorites in Youdao.',
    },
    dataLocation: { zh: '笔记存在你自己的有道云笔记账号里', en: 'Notes are stored in your own Youdao Note account' },
    willDo: [
      { zh: '把你让它记的内容存成一篇有道笔记', en: 'Save what you ask it to note as a Youdao note' },
      { zh: '按你的要求搜、读你的有道笔记', en: 'Search and read your Youdao notes when you ask' },
    ],
    cannotDo: [
      { zh: '修改或删除你的笔记', en: 'Edit or delete your notes' },
      { zh: '处理笔记里的图片和附件', en: 'Handle images or attachments in notes' },
    ],
  },
  serviceName: { zh: '有道云笔记', en: 'Youdao Note' },
  guide: {
    url: 'https://mopen.163.com/',
    label: { zh: 'API Key', en: 'API Key' },
    steps: [
      {
        zh: '用手机号登录网易智能开发者平台（要和有道云笔记账号绑定的手机号是同一个）',
        en: 'Sign in to the NetEase developer platform with your phone number (the same one linked to your Youdao Note account)',
      },
      { zh: '在平台里创建 API Key', en: 'Create an API Key on the platform' },
      { zh: '复制整串', en: 'Copy the whole key' },
      { zh: '回到这里粘贴', en: 'Come back and paste it here' },
    ],
  },
  descriptions: {
    // 记笔记还是建任务写在这里而不是系统提示词：只有装了笔记插件的人才需要这条分界
    add: {
      zh: '记一条笔记到用户的有道云笔记。要记住的信息（想法、资料、别人说的话、清单）用这项；要做的事建任务，有日期时间直接建，用“记一下”又没说哪天先问；分不清就问放笔记还是日历。用户点名“记到有道”一定用这项，有时间也一样；只说“记到笔记里”且只装了一个笔记插件时用这项。',
      en: 'Save facts or ideas to Youdao Note. To-dos are tasks: dated -> create_task; no date -> ask when. "Save to Youdao" -> this. "To notes" -> only if one note plugin. Unclear -> ask: note or calendar?',
    },
    search: {
      zh: '按关键词搜有道云笔记。只返回标题，要看内容再用 read_note。',
      en: 'Search Youdao notes by keyword. Returns titles only; use read_note for the content.',
    },
    recent: {
      zh: '看有道云笔记里最近收藏的笔记。',
      en: 'List the notes recently saved to favorites in Youdao Note.',
    },
    read: {
      zh: '按编号读一篇有道笔记的正文，编号来自搜索或最近收藏的结果。',
      en: 'Read one Youdao note by the id returned from search or recent.',
    },
  },
  recentHeading: { zh: '最近收藏的笔记', en: 'Recent favorites' },
  noRecent: { zh: '没有最近收藏的笔记', en: 'No recent favorite notes' },
};

export function youdaoNotesProvider(backend: NoteBackend, allowedUserIds: string[]): NotesProvider {
  return new NotesProvider(SPEC, backend, allowedUserIds);
}
