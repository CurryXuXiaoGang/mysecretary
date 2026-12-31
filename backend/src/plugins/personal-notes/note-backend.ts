// 「个人笔记」类插件背后那一家服务要做到的事。只记、搜、读，不改不删。
export interface Note { id: string; title: string; content: string; at: Date | null }

export interface NoteBackend {
  verify(key: string): Promise<void>;
  /** 写入请求发出以后结果不明（超时、断线、返回里看不出）抛 NoteUncertainError；别的错都表示没记下 */
  add(key: string, note: { title: string; content: string }): Promise<void>;
  /** 搜到的可能只有标题，content 是空串 */
  search(key: string, keyword: string): Promise<Note[]>;
  recent(key: string): Promise<Note[]>;
  read(key: string, id: string): Promise<Note>;
}

// 说明都是固定文字：对方的原话、密钥、笔记内容都不带出来
export class NoteAuthError extends Error {
  constructor() { super('笔记服务不认这串密钥'); this.name = 'NoteAuthError'; }
}

export class NoteUnavailableError extends Error {
  constructor() { super('笔记服务用不了'); this.name = 'NoteUnavailableError'; }
}

export class NoteUncertainError extends Error {
  constructor() { super('不确定记上没有'); this.name = 'NoteUncertainError'; }
}
