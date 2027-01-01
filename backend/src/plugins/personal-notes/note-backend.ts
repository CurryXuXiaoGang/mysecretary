// 「个人笔记」类插件背后那一家服务要做到的事。只记、搜、读，不改不删。
export interface Note { id: string; title: string; content: string; at: Date | null }

export interface NoteFolder { id: string; name: string }

/** 记到了哪：default 没选文件夹；chosen 在选的里；missing 选的没了、记在默认处；elsewhere 记下了但不在选的里，where 是对方说的位置 */
export type Saved = { folder: 'default' | 'chosen' | 'missing' } | { folder: 'elsewhere'; where?: string };

/** 一页文件夹；next 有值说明后面可能还有 */
export interface FolderPage { folders: NoteFolder[]; next?: string }

export interface NoteBackend {
  verify(key: string): Promise<void>;
  /** 写入请求发出以后结果不明（超时、断线、返回里看不出）抛 NoteUncertainError；别的错都表示没记下 */
  add(key: string, note: { title: string; content: string }, folder?: NoteFolder): Promise<Saved>;
  /** parentId 传 ROOT_FOLDER 是最上层 */
  folders(key: string, parentId: string, after?: string): Promise<FolderPage>;
  /** 这个编号下面列得出东西；对方说没有这个目录算 false，连不上照常抛错 */
  hasContent(key: string, folderId: string): Promise<boolean>;
  /** 一个文件夹里的笔记；只有前 withContent 篇带正文 */
  inFolder(key: string, folderId: string, withContent: number): Promise<Note[]>;
  /** 搜到的可能只有标题，content 是空串 */
  search(key: string, keyword: string): Promise<Note[]>;
  recent(key: string): Promise<Note[]>;
  read(key: string, id: string): Promise<Note>;
}

// 说明都是固定文字：对方的原话、密钥、笔记内容都不带出来
export const ROOT_FOLDER = '0';

export class NoteAuthError extends Error {
  constructor() { super('笔记服务不认这串密钥'); this.name = 'NoteAuthError'; }
}

export class NoteUnavailableError extends Error {
  /** refused：写入请求发出了、对方明确说没做成 */
  constructor(readonly refused = false) { super('笔记服务用不了'); this.name = 'NoteUnavailableError'; }
}

export class NoteUncertainError extends Error {
  constructor() { super('不确定记上没有'); this.name = 'NoteUncertainError'; }
}
