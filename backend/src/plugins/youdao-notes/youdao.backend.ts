// 有道云笔记：走有道开放平台的 MCP 服务。工具名和参数见 mopen.163.com/doc。
import { Logger } from '@nestjs/common';
import { cutText } from '../../common/text.util';
import { McpAuthError, type McpClient, type McpResult, type McpServer, type McpTool } from '../mcp/mcp-client';
import { NoteAuthError, NoteUnavailableError, type Note, type NoteBackend } from '../personal-notes/note-backend';

const URL_DEFAULT = 'https://open.mail.163.com/api/ynote/mcp/sse';
const TITLE_MAX = 80;
const RECENT_LIMIT = 20;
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
const shownTitle = (v: unknown): string => str(v).replace(/\.(md|note)$/i, '');

const properties = (tool: McpTool): Obj => (isObj(tool.inputSchema.properties) ? tool.inputSchema.properties : {});

export class YoudaoBackend implements NoteBackend {
  private readonly logger = new Logger(YoudaoBackend.name);

  constructor(private readonly mcp: McpClient, private readonly url: string = URL_DEFAULT) {}

  async verify(key: string): Promise<void> {
    const tools = await this.tools(key);
    await this.recentWith(key, tools, 1);
    // 只记工具名和参数的名字、类型、是否必填：对方改了接口时照这个改
    const shape = tools.map(tool => {
      const required = Array.isArray(tool.inputSchema.required) ? tool.inputSchema.required : [];
      const params = Object.entries(properties(tool))
        .map(([name, def]) => `${name}:${str((def as Obj | null)?.type) || '?'}${required.includes(name) ? '!' : ''}`);
      return `${tool.name}(${params.join(',')})`;
    });
    this.logger.log(`有道的工具：${shape.join('; ')}`);
  }

  async add(key: string, note: { title: string; content: string }): Promise<void> {
    const tools = await this.tools(key);
    // 「保存任意类型笔记」存到收藏笔记里，「最近收藏」才列得到。公开资料里没有它的英文名，按参数认
    const save = tools.find(tool => {
      const p = properties(tool);
      return 'title' in p && 'type' in p && 'content' in p && !('bodyHtml' in p);
    });
    if (save) {
      const title = `${safeTitle(note.title, TITLE_MAX - '.md'.length)}.md`;
      await this.call(key, save, { title, type: 'md', content: note.content });
      return;
    }
    const create = this.find(tools, 'createNote', /create.*note/i);
    await this.call(key, create, { title: safeTitle(note.title, TITLE_MAX), content: note.content });
  }

  async search(key: string, keyword: string): Promise<Note[]> {
    const tool = this.find(await this.tools(key), 'searchNotes', /search.*note/i);
    const result = await this.call(key, tool, { keyword, startIndex: 0 });
    const { entries } = this.parse(result, (v): v is { entries: unknown[] } => isObj(v) && Array.isArray(v.entries));
    return entries
      .filter((e): e is Obj => isObj(e) && e.dir !== true && str(e.id) !== '')
      .map(e => ({ id: str(e.id), title: shownTitle(e.name), content: '', at: null }));
  }

  async recent(key: string): Promise<Note[]> {
    return this.recentWith(key, await this.tools(key), RECENT_LIMIT);
  }

  async read(key: string, id: string): Promise<Note> {
    const tool = this.find(await this.tools(key), 'getNoteTextContent', /get.*note.*content/i);
    const param = ['fileId', 'noteId', 'id'].find(name => name in properties(tool)) ?? 'fileId';
    const result = await this.call(key, tool, { [param]: id });
    const { content } = this.parse(result, (v): v is { content: string } => isObj(v) && typeof v.content === 'string');
    return { id, title: '', content, at: null };
  }

  private async recentWith(key: string, tools: McpTool[], limit: number): Promise<Note[]> {
    const tool = this.find(tools, 'getRecentFavoriteNotes', /recent.*(favorite|note)/i);
    const result = await this.call(key, tool, { limit });
    const list = this.parse(result, (v): v is unknown[] => Array.isArray(v));
    return list
      .filter((e): e is Obj => isObj(e) && str(e.fileId) !== '')
      .map(e => {
        const time = Number(e.createTime ?? e.collectTime);
        return { id: str(e.fileId), title: shownTitle(e.title), content: str(e.content), at: time > 0 ? new Date(time) : null };
      })
      .sort((a, b) => (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0));
  }

  private server(key: string): McpServer {
    return { url: this.url, transport: 'sse', headers: { 'x-api-key': key } };
  }

  private async tools(key: string): Promise<McpTool[]> {
    try {
      return await this.mcp.listTools(this.server(key));
    } catch (err) {
      throw err instanceof McpAuthError ? new NoteAuthError() : new NoteUnavailableError();
    }
  }

  private find(tools: McpTool[], name: string, loose: RegExp): McpTool {
    const tool = tools.find(x => x.name === name) ?? tools.find(x => loose.test(x.name));
    if (!tool) {
      this.logger.warn(`有道的工具列表里没有 ${name}`);
      throw new NoteUnavailableError();
    }
    return tool;
  }

  private async call(key: string, tool: McpTool, args: Record<string, unknown>): Promise<McpResult> {
    let result: McpResult;
    try {
      result = await this.mcp.callTool(this.server(key), tool.name, args);
    } catch (err) {
      throw err instanceof McpAuthError ? new NoteAuthError() : new NoteUnavailableError();
    }
    if (result.isError) throw /10002|auth/i.test(result.text) ? new NoteAuthError() : new NoteUnavailableError();
    return result;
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
