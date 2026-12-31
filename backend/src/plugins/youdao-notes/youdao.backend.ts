// 有道云笔记：走有道开放平台的 MCP 服务。工具名和参数见 mopen.163.com/doc。
import { Logger } from '@nestjs/common';
import { cutText } from '../../common/text.util';
import { McpAuthError, type McpResult, type McpSession, type McpSessionClient, type McpTool } from '../mcp/mcp-client';
import {
  NoteAuthError, NoteUnavailableError, NoteUncertainError, type Note, type NoteBackend,
} from '../personal-notes/note-backend';

const URL_DEFAULT = 'https://open.mail.163.com/api/ynote/mcp/sse';
const TITLE_MAX = 80;
const RECENT_LIMIT = 20;
const ID_MAX = 100;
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

/** 没有标错但返回体里写着失败的，也不能当记下了 */
function checkSaved(result: McpResult, needsFileId: boolean): void {
  const payload = jsonOf(result);
  const bodies = [payload, isObj(payload) ? payload.data : undefined].filter(isObj);
  for (const body of bodies) {
    const code = body.code ?? (isObj(body.status) ? body.status.code : undefined);
    const failed = (code !== undefined && code !== null && !['0', '200'].includes(String(code))) || !!body.error;
    if (failed) throw AUTH_FAILED.test(JSON.stringify({ code, error: body.error })) ? new NoteAuthError() : new NoteUnavailableError();
  }
  if (needsFileId && !bodies.some(body => asId(body.fileId) !== '')) throw new NoteUncertainError();
}

export class YoudaoBackend implements NoteBackend {
  private readonly logger = new Logger(YoudaoBackend.name);

  constructor(private readonly mcp: McpSessionClient, private readonly url: string = URL_DEFAULT) {}

  async verify(key: string): Promise<void> {
    let tools: McpTool[] = [];
    const result = await this.session(key, async session => {
      tools = await session.listTools();
      return this.callRecent(session, tools, 1);
    });
    this.recentFrom(result);
    // 只记工具名和参数的名字、类型、是否必填：对方改了接口时照这个改。名字是对方给的，截长
    const shape = tools.slice(0, 30).map(tool => {
      const required = requiredOf(tool);
      const params = Object.entries(properties(tool)).slice(0, 20)
        .map(([name, def]) => `${cutText(name, 40)}:${cutText(str((def as Obj | null)?.type), 20) || '?'}${required.includes(name) ? '!' : ''}`);
      return `${cutText(tool.name, 40)}(${params.join(',')})`;
    });
    this.logger.log(`有道的工具：${shape.join('; ')}`);
  }

  async add(key: string, note: { title: string; content: string }): Promise<void> {
    let sent = false;
    let anyType = false;
    const result = await this.session(key, async session => {
      const tools = await session.listTools();
      // 「保存任意类型笔记」存到收藏笔记里，「最近收藏」才列得到。公开资料里没有它的英文名，按参数认
      const save = tools.find(tool => {
        const p = properties(tool);
        return 'title' in p && 'type' in p && 'content' in p && !('bodyHtml' in p) && canSaveWith(tool, ['title', 'type', 'content']);
      });
      anyType = !!save;
      const tool = save ?? this.find(tools, 'createNote', /create.*note/i, x => canSaveWith(x, ['title', 'content']));
      const args = save
        ? { title: `${safeTitle(note.title, TITLE_MAX - '.md'.length)}.md`, type: 'md', content: note.content }
        : { title: safeTitle(note.title, TITLE_MAX), content: note.content };
      sent = true;
      return session.callTool(tool.name, args);
    }, () => sent);
    this.checkError(result);
    checkSaved(result, anyType);
  }

  async search(key: string, keyword: string): Promise<Note[]> {
    const result = await this.session(key, async session => {
      const tool = this.reader(await session.listTools(), 'searchNotes', /search.*note/i);
      return session.callTool(tool.name, { keyword, startIndex: 0 });
    });
    this.checkError(result);
    const { entries } = this.parse(result, (v): v is { entries: unknown[] } => isObj(v) && Array.isArray(v.entries));
    return entries
      .filter((e): e is Obj => isObj(e) && e.dir !== true && asId(e.id) !== '')
      .map(e => ({ id: asId(e.id), title: shownTitle(e.name), content: '', at: null }));
  }

  async recent(key: string): Promise<Note[]> {
    return this.recentFrom(await this.session(key, async session =>
      this.callRecent(session, await session.listTools(), RECENT_LIMIT)));
  }

  async read(key: string, id: string): Promise<Note> {
    const result = await this.session(key, async session => {
      const tool = this.reader(await session.listTools(), 'getNoteTextContent', /get.*note.*content/i);
      const param = ['fileId', 'noteId', 'id'].find(name => name in properties(tool)) ?? 'fileId';
      const type = str((properties(tool)[param] as Obj | undefined)?.type);
      const numeric = (type === 'number' || type === 'integer') && /^\d{1,15}$/.test(id);
      return session.callTool(tool.name, { [param]: numeric ? Number(id) : id });
    });
    this.checkError(result);
    const { content } = this.parse(result, (v): v is { content: string } => isObj(v) && typeof v.content === 'string');
    return { id, title: '', content, at: null };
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
  private async session(key: string, run: (session: McpSession) => Promise<McpResult>, sent = () => false): Promise<McpResult> {
    try {
      return await this.mcp.withSession({ url: this.url, transport: 'sse', headers: { 'x-api-key': key } }, run);
    } catch (err) {
      if (err instanceof McpAuthError) throw new NoteAuthError();
      throw sent() ? new NoteUncertainError() : new NoteUnavailableError();
    }
  }

  private checkError(result: McpResult): void {
    if (result.isError) throw AUTH_FAILED.test(result.text) ? new NoteAuthError() : new NoteUnavailableError();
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
      throw new NoteUnavailableError();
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
        throw new NoteUnavailableError();
      }
    }
    if (fits(payload)) return payload;
    if (isObj(payload) && fits(payload.data)) return payload.data;
    // 只记字段名，值可能是笔记内容
    const keys = (v: unknown) => (isObj(v) ? Object.keys(v).slice(0, 20).map(k => k.slice(0, 40)).join(',') : typeof v);
    this.logger.warn(`有道返回的内容看不懂：字段 ${keys(payload)}${isObj(payload) && 'data' in payload ? `；data 里 ${keys(payload.data)}` : ''}`);
    throw new NoteUnavailableError();
  }
}
