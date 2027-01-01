// 有道云笔记：走有道开放平台的 MCP 服务。工具名和参数见 mopen.163.com/doc。
import { Logger } from '@nestjs/common';
import { cutText } from '../../common/text.util';
import { McpAuthError, McpUnavailableError, type McpResult, type McpSession, type McpSessionClient, type McpTool } from '../mcp/mcp-client';
import {
  NoteAuthError, NoteUnavailableError, NoteUncertainError,
  type FolderPage, type Note, type NoteBackend, type NoteFolder, type Saved,
} from '../personal-notes/note-backend';

const URL_DEFAULT = 'https://open.mail.163.com/api/ynote/mcp/sse';
const TITLE_MAX = 80;
const RECENT_LIMIT = 20;
const ID_MAX = 100;
// 列一层时接着往后翻到空页，最多翻这么几页
const LIST_PAGES = 5;
// 文件夹里的列表要一篇一篇读正文：同时读几篇，给列和读留的时间
const READ_AT_ONCE = 5;
const READ_BUDGET_MS = 10_000;
// 只认明确说密钥不对的话：认宽了会把好好的密钥删掉
const AUTH_FAILED = /\b10002\b|authentication|unauthorized|invalid[\s_-]*api[\s_-]*key/i;
// 按名字宽松认工具时的排除：改动已有内容的、管文件夹的，以及（读和搜时）一切写类的
const CHANGES = /update|delete|modify|remove|rename|move/i;
const CONTAINER = /folder|notebook|dir/i;
const WRITES = /create|save|add|write|upload|clip|update|delete|modify|remove|rename|move/i;
// 有道的标题里不能有这些半角符号，换成全角的，意思不变
const FULL_WIDTH: Record<string, string> = {
  '\\': '＼', '/': '／', ':': '：', '*': '＊', '?': '？', '"': '＂', '<': '＜', '>': '＞', '|': '｜',
};

type Kind = '超时' | '连不上' | '对方说没做成' | '返回看不懂' | '没有这个工具' | '密钥被拒';
/** 一次操作正在做哪一步、用哪个工具：失败时照它写日志 */
interface Trace { op: string; tool: string; started: number }

const why = <E extends Error>(err: E, kind: Kind): E => Object.assign(err, { why: kind });

function kindOf(err: unknown): Kind {
  const known = (err as { why?: Kind }).why;
  if (known) return known;
  if (err instanceof McpAuthError) return '密钥被拒';
  const reason = err instanceof McpUnavailableError ? err.reason : undefined;
  if (reason === 'timeout') return '超时';
  if (reason === 'rejected') return '对方说没做成';
  return reason === 'too_large' ? '返回看不懂' : '连不上';
}

const refusal = (text: string, writing = true): Error =>
  why(AUTH_FAILED.test(text) ? new NoteAuthError() : new NoteUnavailableError(writing), AUTH_FAILED.test(text) ? '密钥被拒' : '对方说没做成');

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

function safeTitle(title: string, max: number): string {
  return cutText(title.replace(/\s+/g, ' ').replace(/[\\/:*?"<>|]/g, c => FULL_WIDTH[c]), max);
}

/** 给用户和模型看的标题不带文件后缀 */
const shownTitle = (v: unknown): string => cutText(str(v).replace(/\.(md|note)$/i, ''), TITLE_MAX);

/** 编号可能是数字；太长的不认（截短就是另一篇了） */
function asId(v: unknown): string {
  const id = typeof v === 'number' && Number.isFinite(v) ? String(v) : str(v);
  return id.length <= ID_MAX ? id : '';
}

const properties = (tool: McpTool): Obj => (isObj(tool.inputSchema.properties) ? tool.inputSchema.properties : {});
const requiredOf = (tool: McpTool): unknown[] => (Array.isArray(tool.inputSchema.required) ? tool.inputSchema.required : []);
const requiresOnly = (tool: McpTool, names: string[]): boolean => requiredOf(tool).every(name => names.includes(name as string));
const canSaveWith = (tool: McpTool, names: string[]): boolean =>
  !CHANGES.test(tool.name) && !CONTAINER.test(tool.name) && requiresOnly(tool, names);

function jsonOf(result: McpResult): unknown {
  if (result.structured !== undefined) return result.structured;
  try {
    return JSON.parse(result.text);
  } catch {
    return undefined;
  }
}

const timeOf = (entry: Obj): Date | null => {
  const time = Number(entry.createTime ?? entry.updateTime ?? entry.modifyTime ?? entry.collectTime);
  return time > 0 ? new Date(time) : null;
};

/** 对方不保证新的在前：有时间按时间，没有按 version 从大到小，都没有照原样 */
function newestFirst(entries: Obj[]): Obj[] {
  const by = (value: (e: Obj) => number) => [...entries].sort((a, b) => value(b) - value(a));
  if (entries.some(e => timeOf(e))) return by(e => timeOf(e)?.getTime() ?? 0);
  if (entries.some(e => Number(e.version) > 0)) return by(e => Number(e.version) || 0);
  return entries;
}

/** 返回的位置里最后一段文件夹名；path 可能带着文件名 */
function placeOf(body: Obj, fileTitle: string): string | undefined {
  const parts = str(body.parentPath || body.path).split('/').filter(Boolean);
  const last = parts[parts.length - 1];
  if (last && shownTitle(last) === shownTitle(fileTitle)) parts.pop();
  return parts[parts.length - 1];
}

/** 保存返回的编号和位置。编号只从这次的返回里取：要挪也只挪这一篇 */
function savedNote(result: McpResult): { fileId: string; body: Obj } {
  const payload = jsonOf(result);
  const bodies = [payload, isObj(payload) ? payload.data : undefined].filter(isObj);
  const body = bodies.find(b => asId(b.fileId) !== '') ?? {};
  const said = /文件id为[：:]\s*([A-Za-z0-9_-]+)/i.exec(result.text)?.[1];
  return { fileId: asId(body.fileId) || asId(said), body };
}

/** 没有标错但返回体里写着失败的，也不能当记下了 */
function checkSaved(result: McpResult, needsFileId: boolean): void {
  const payload = jsonOf(result);
  const bodies = [payload, isObj(payload) ? payload.data : undefined].filter(isObj);
  for (const body of bodies) {
    const code = body.code ?? (isObj(body.status) ? body.status.code : undefined);
    const failed = (code !== undefined && code !== null && !['0', '200'].includes(String(code))) || !!body.error || body.success === false;
    if (failed) throw refusal(JSON.stringify({ code, error: body.error }));
  }
  if (needsFileId && savedNote(result).fileId === '') throw why(new NoteUncertainError(), '返回看不懂');
}

export class YoudaoBackend implements NoteBackend {
  private readonly logger = new Logger(YoudaoBackend.name);

  constructor(private readonly mcp: McpSessionClient, private readonly url: string = URL_DEFAULT) {}

  async verify(key: string): Promise<void> {
    let tools: McpTool[] = [];
    await this.session(key, '连接', async session => {
      tools = await session.listTools();
      return this.recentFrom(await this.callRecent(session, tools, 1));
    });
    // 只记工具名和参数的名字、类型、是否必填：对方改了接口时照这个改。名字是对方给的，截长
    const shape = tools.slice(0, 30).map(tool => {
      const required = requiredOf(tool);
      const params = Object.entries(properties(tool)).slice(0, 20)
        .map(([name, def]) => `${cutText(name, 40)}:${cutText(str((def as Obj | null)?.type), 20) || '?'}${required.includes(name) ? '!' : ''}`);
      return `${cutText(tool.name, 40)}(${params.join(',')})`;
    });
    this.logger.log(`有道的工具：${shape.join('; ')}`);
  }

  /**
   * 对方明确说没存成（不是结果不明）且选了文件夹时，多半是文件夹没了：不带文件夹再存一次。
   * 结果不明一律不重试，否则可能记两遍
   */
  async add(key: string, note: { title: string; content: string }, folder?: NoteFolder): Promise<Saved> {
    try {
      return await this.save(key, note, folder);
    } catch (err) {
      if (!folder || !(err instanceof NoteUnavailableError) || !err.refused) throw err;
      const { id } = await this.save(key, note);
      return { folder: 'missing', ...(id ? { id } : {}) };
    }
  }

  private async save(key: string, note: { title: string; content: string }, folder?: NoteFolder): Promise<Saved> {
    let sent = false;
    // 保存一旦确认成功就记在这里：之后挪动出什么错，这条都是记下了
    let saved: Saved | undefined;
    const run = async (session: McpSession, trace: Trace): Promise<Saved> => {
      const tools = await session.listTools();
      // 「保存任意类型笔记」存到收藏笔记里，「最近收藏」才列得到。公开资料里没有它的英文名，按参数认
      const anyType = tools.find(tool => {
        const p = properties(tool);
        return 'title' in p && 'type' in p && 'content' in p && !('bodyHtml' in p) && canSaveWith(tool, ['title', 'type', 'content']);
      });
      const tool = anyType ?? this.find(tools, 'createNote', /create.*note/i, x => canSaveWith(x, ['title', 'content']));
      const title = anyType ? `${safeTitle(note.title, TITLE_MAX - '.md'.length)}.md` : safeTitle(note.title, TITLE_MAX);
      const into = folder && 'parentId' in properties(tool) ? { parentId: folder.id } : {};
      sent = true;
      const result = await session.callTool(tool.name, { title, ...(anyType ? { type: 'md' } : {}), content: note.content, ...into });
      this.checkError(result, true);
      checkSaved(result, !!anyType);
      const { fileId, body } = savedNote(result);
      const id = fileId ? { id: fileId } : {};
      if (!folder) return (saved = { folder: 'default', ...id });

      const place = placeOf(body, title);
      if ('parentId' in into && place === folder.name) return (saved = { folder: 'chosen', ...id });
      // 返回的位置对不上或没有，不代表放错了（可能没给，也可能给的是编号）：以列目录为准
      saved = { folder: 'unknown', ...id };
      if (!fileId) return saved;
      trace.op = '挪';
      let there = await this.isIn(session, trace, tools, folder.id, fileId);
      if (there) return (saved = { folder: 'chosen', ...id });
      // 只认这个名字，编号只用这次返回的：绝不挪别的笔记
      const move = tools.find(x => x.name === 'moveNote');
      if (move) {
        try {
          const moved = await session.callTool(move.name, { fileId, targetParentId: folder.id });
          this.checkError(moved, true);
          checkSaved(moved, false);
          return (saved = { folder: 'chosen', ...id });
        } catch (err) {
          this.failed(trace, err);
        }
        there = await this.isIn(session, trace, tools, folder.id, fileId);
        if (there) return (saved = { folder: 'chosen', ...id });
      }
      // 看不出来就只说记下了，不猜位置
      if (there === false) saved = { folder: 'elsewhere', ...(place ? { where: cutText(place, TITLE_MAX) } : {}), ...id };
      return saved;
    };
    try {
      return await this.session(key, '记', run, () => sent);
    } catch (err) {
      if (saved) return saved;
      throw err;
    }
  }

  /** 一次翻到头（最多 LIST_PAGES 页）才给界面；超过了才带 next，界面上才有「看更多」 */
  async folders(key: string, parentId: string, after?: string): Promise<FolderPage> {
    return this.session(key, '列文件夹', async session => {
      const tool = this.reader(await session.listTools(), 'listNotes', /list.*note/i);
      const folders: NoteFolder[] = [];
      let cursor = after;
      for (let page = 0; page < LIST_PAGES; page++) {
        const entries = await this.listIn(session, tool, parentId, cursor);
        const last = asId(entries[entries.length - 1]?.id);
        // 空页，或者对方不理翻页又给了同一页
        if (!last || last === cursor) return { folders };
        for (const e of entries) {
          const id = asId(e.id);
          if (e.dir === true && id !== '' && !folders.some(f => f.id === id)) folders.push({ id, name: cutText(str(e.name), TITLE_MAX) });
        }
        cursor = last;
      }
      return { folders, next: cursor };
    });
  }

  async inFolder(key: string, folderId: string, withContent: number): Promise<Note[]> {
    const started = Date.now();
    let notes: Note[] = [];
    let listed = false;
    try {
      return await this.session(key, '列文件夹里的笔记', async (session, trace) => {
        const tools = await session.listTools();
        const entries = await this.allIn(session, this.reader(tools, 'listNotes', /list.*note/i), folderId);
        notes = newestFirst(entries.filter(e => e.dir !== true && asId(e.id) !== ''))
          .slice(0, RECENT_LIMIT)
          .map(e => ({ id: asId(e.id), title: shownTitle(e.name), content: '', at: timeOf(e) }));
        listed = true;
        const read = this.reader(tools, 'getNoteTextContent', /get.*note.*content/i);
        const wanted = notes.slice(0, withContent);
        trace.op = '读';
        for (let at = 0; at < wanted.length && Date.now() - started < READ_BUDGET_MS; at += READ_AT_ONCE) {
          await Promise.all(wanted.slice(at, at + READ_AT_ONCE).map(async n => {
            const result = await session.callTool(read.name, { fileId: n.id });
            // 一篇读不出来（比如格式不支持）只让它没有正文
            if (result.isError) this.failed({ ...trace, tool: read.name }, refusal(result.text, false));
            else n.content = str((jsonOf(result) as Obj | undefined)?.content);
          }));
        }
        return notes;
      });
    } catch (err) {
      // 列表拿到了、读正文时超时或出错：有标题比什么都没有强
      if (listed && !(err instanceof NoteAuthError)) return notes;
      throw err;
    }
  }

  /** 一个文件夹里的全部条目：一页页翻，空页或对方又给同一页就到头 */
  private async allIn(session: McpSession, tool: McpTool, parentId: string): Promise<Obj[]> {
    const all: Obj[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < LIST_PAGES; page++) {
      const entries = await this.listIn(session, tool, parentId, cursor);
      const last = asId(entries[entries.length - 1]?.id);
      if (!last || last === cursor) break;
      all.push(...entries);
      cursor = last;
    }
    return all;
  }

  /** 这一篇在不在文件夹里；看不出来返回 undefined */
  private async isIn(session: McpSession, trace: Trace, tools: McpTool[], folderId: string, fileId: string): Promise<boolean | undefined> {
    try {
      const tool = this.reader(tools, 'listNotes', /list.*note/i);
      let cursor: string | undefined;
      for (let page = 0; page < LIST_PAGES; page++) {
        const entries = await this.listIn(session, tool, folderId, cursor);
        if (entries.some(e => asId(e.id) === fileId)) return true;
        const last = asId(entries[entries.length - 1]?.id);
        if (!last || last === cursor) return false;
        cursor = last;
      }
      return undefined;
    } catch (err) {
      this.failed(trace, err);
      return undefined;
    }
  }

  private async listIn(session: McpSession, tool: McpTool, parentId: string, after?: string): Promise<Obj[]> {
    const result = await session.callTool(tool.name, { parentId, ...(after ? { lastId: after } : {}) });
    this.checkError(result);
    return this.listOf(result);
  }

  private listOf(result: McpResult): Obj[] {
    return this.parse(result, (v): v is { entries: unknown[] } => isObj(v) && Array.isArray(v.entries)).entries.filter(isObj);
  }

  async search(key: string, keyword: string): Promise<Note[]> {
    return this.session(key, '搜', async session => {
      const tool = this.reader(await session.listTools(), 'searchNotes', /search.*note/i);
      const result = await session.callTool(tool.name, { keyword, startIndex: 0 });
      this.checkError(result);
      return this.listOf(result)
        .filter(e => e.dir !== true && asId(e.id) !== '')
        .map(e => ({ id: asId(e.id), title: shownTitle(e.name), content: '', at: null }));
    });
  }

  async recent(key: string): Promise<Note[]> {
    return this.session(key, '看最近', async session =>
      this.recentFrom(await this.callRecent(session, await session.listTools(), RECENT_LIMIT)));
  }

  async read(key: string, id: string): Promise<Note> {
    return this.session(key, '读', async session => {
      const tool = this.reader(await session.listTools(), 'getNoteTextContent', /get.*note.*content/i);
      const param = ['fileId', 'noteId', 'id'].find(name => name in properties(tool)) ?? 'fileId';
      const type = str((properties(tool)[param] as Obj | undefined)?.type);
      const numeric = (type === 'number' || type === 'integer') && /^\d{1,15}$/.test(id);
      const result = await session.callTool(tool.name, { [param]: numeric ? Number(id) : id });
      this.checkError(result);
      const { content } = this.parse(result, (v): v is { content: string } => isObj(v) && typeof v.content === 'string');
      return { id, title: '', content, at: null };
    });
  }

  private callRecent(session: McpSession, tools: McpTool[], limit: number): Promise<McpResult> {
    return session.callTool(this.reader(tools, 'getRecentFavoriteNotes', /recent.*(favorite|note)/i).name, { limit });
  }

  private recentFrom(result: McpResult): Note[] {
    this.checkError(result);
    const list = this.parse(result, (v): v is unknown[] => Array.isArray(v));
    return list
      .filter((e): e is Obj => isObj(e) && asId(e.fileId) !== '')
      .map(e => {
        const time = Number(e.createTime ?? e.collectTime);
        return { id: asId(e.fileId), title: shownTitle(e.title), content: str(e.content), at: time > 0 ? new Date(time) : null };
      })
      .sort((a, b) => (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0));
  }

  /**
   * 一次操作一条连接，列工具和调用共用客户端的总时限（默认 20 秒，短于插件运行时的 30 秒）。
   * sent 返回 true 表示写入请求已经发出：这之后出的错说不准对方记下没有
   */
  private async session<T>(
    key: string, op: string, run: (session: McpSession, trace: Trace) => Promise<T>, sent = () => false,
  ): Promise<T> {
    const trace: Trace = { op, tool: '无', started: Date.now() };
    let own: Error | undefined;
    try {
      return await this.mcp.withSession({ url: this.url, transport: 'sse', headers: { 'x-api-key': key } }, async (session) => {
        const traced: McpSession = {
          listTools: () => session.listTools(),
          callTool: (name, args) => {
            trace.tool = name;
            return session.callTool(name, args);
          },
        };
        try {
          return await run(traced, trace);
        } catch (err) {
          if (err instanceof NoteAuthError || err instanceof NoteUncertainError || err instanceof NoteUnavailableError) own = err;
          throw err;
        }
      });
    } catch (err) {
      this.failed(trace, own ?? err);
      if (err instanceof McpAuthError) throw new NoteAuthError();
      if (own) throw own;
      throw sent() ? new NoteUncertainError() : new NoteUnavailableError();
    }
  }

  // 只写我们自己定的词、工具名和耗时：对方的原话、密钥、笔记内容、文件夹名一个字都不写
  private failed(trace: Trace, err: unknown): void {
    this.logger.warn(`有道「${trace.op}」失败：工具 ${cutText(trace.tool, 40)}，${kindOf(err)}，${Date.now() - trace.started} 毫秒`);
  }

  private checkError(result: McpResult, writing = false): void {
    if (result.isError) throw refusal(result.text, writing);
  }

  private reader(tools: McpTool[], name: string, loose: RegExp): McpTool {
    return this.find(tools, name, loose, tool => !WRITES.test(tool.name));
  }

  /** 精确名优先，再按正则宽松认；两种认法都要过 fits */
  private find(tools: McpTool[], name: string, loose: RegExp, fits: (tool: McpTool) => boolean): McpTool {
    const tool = tools.find(x => x.name === name && fits(x))
      ?? tools.find(x => loose.test(x.name) && fits(x));
    if (!tool) {
      this.logger.warn(`有道的工具列表里没有 ${name}`);
      throw why(new NoteUnavailableError(), '没有这个工具');
    }
    return tool;
  }
  /** 解析从宽：结构化结果优先，否则按 JSON 读文字；外面包一层 data 也认 */
  private parse<T>(result: McpResult, fits: (v: unknown) => v is T): T {
    let payload = result.structured;
    if (payload === undefined) {
      try {
        payload = JSON.parse(result.text);
      } catch {
        this.logger.warn('有道返回的不是 JSON');
        throw why(new NoteUnavailableError(), '返回看不懂');
      }
    }
    if (fits(payload)) return payload;
    if (isObj(payload) && fits(payload.data)) return payload.data;
    // 只记字段名，值可能是笔记内容
    const keys = (v: unknown) => (isObj(v) ? Object.keys(v).slice(0, 20).map(k => k.slice(0, 40)).join(',') : typeof v);
    this.logger.warn(`有道返回的内容看不懂：字段 ${keys(payload)}${isObj(payload) && 'data' in payload ? `；data 里 ${keys(payload.data)}` : ''}`);
    throw why(new NoteUnavailableError(), '返回看不懂');
  }
}
