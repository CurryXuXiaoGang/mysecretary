// 印象笔记（国内版）：走「印象笔记 SKILL」的 HTTPS 接口，令牌由用户在 app.yinxiang.com/third/skills-oauth/ 自己生成。
// 没有公开的正式文档，字段名认得宽一些；认不出时只记字段名，照那行日志改。
import { Logger } from '@nestjs/common';
import { cutText } from '../../common/text.util';
import {
  NoteAuthError, NoteUnavailableError, NoteUncertainError,
  type FolderPage, type Note, type NoteBackend, type NoteFolder, type Saved,
} from '../personal-notes/note-backend';

// 地址写死：令牌只发给这一个域名
const BASE = 'https://app.yinxiang.com/third/';
const SEARCH = 'ai-chat-note/grpc-api/search/';
const CREATE = 'third-party-note-service/restful/v1/createNoteFromMCP';
// 一次操作（可能连发几个请求）的总时限，短于插件运行时的 30 秒
const TIMEOUT_MS = 20_000;
// 记一条分两步：查笔记本、写入（连带失败后的核实），合计不超过上面那个总时限
const PRECHECK_MS = 6_000;
const WRITE_MS = 14_000;
const MAX_BYTES = 1024 * 1024;
const TITLE_MAX = 80;
const ID_MAX = 100;
const RECENT_DAYS = 30;
const RECENT_LIMIT = 20;
const READ_AT_ONCE = 5;
const READ_BUDGET_MS = 10_000;
// 对方的状态码：8403 令牌无效，1107 没有匹配的笔记
const AUTH_CODE = '8403';
const EMPTY_CODE = '1107';
const OK_CODES = ['0', '200', '8200'];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
/** 太长的编号不认（截短就是另一篇了） */
const asId = (v: unknown): string => {
  const id = typeof v === 'number' && Number.isFinite(v) ? String(v) : str(v);
  return id.length <= ID_MAX ? id : '';
};
const codeOf = (body: Obj): string => {
  const code = isObj(body.status) ? body.status.code : body.code;
  return code === undefined || code === null ? '' : String(code);
};
const cleanTitle = (v: string): string => cutText(v.replace(/\s+/g, ' ').trim(), TITLE_MAX);
const timeOf = (e: Obj): Date | null => {
  const time = Number(e.updateTime ?? e.updated ?? e.createTime ?? e.created);
  return time > 0 ? new Date(time) : null;
};

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', amp: '&' };

/** 正文可能是 ENML（XHTML）或 Markdown：带标记的只留文字，不带的原样 */
export function plainText(content: string): string {
  if (!/<en-note[\s>/]|<div[\s>/]|<p[\s>/]|<br\s*\/?>/i.test(content)) return content;
  return content
    .replace(/<\?xml[^>]*>|<!DOCTYPE[^>]*>/gi, '')
    .replace(/<br\s*\/?>|<\/(div|p|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(lt|gt|quot|apos|nbsp|amp);/g, (_, name: string) => ENTITIES[name])
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

type Kind = '超时' | '连不上' | 'HTTP 出错' | '对方说没做成' | '返回看不懂' | '令牌被拒';

class CallError extends Error {
  constructor(readonly kind: Kind, readonly api: string, readonly code = '') {
    super(kind);
  }
}

export class YinxiangBackend implements NoteBackend {
  private readonly logger = new Logger(YinxiangBackend.name);

  constructor(private readonly fetcher: typeof fetch = fetch, private readonly timeoutMs = TIMEOUT_MS) {}

  async verify(key: string): Promise<void> {
    await this.run('连接', signal => this.notebooks(key, signal));
  }

  async add(key: string, note: { title: string; content: string }, folder?: NoteFolder): Promise<Saved> {
    // 选了笔记本：先看它还在不在（顺带在写入前发现令牌失效）。这一步失败就是没记。
    // 它和写入各算各的时限：共用一个的话，查得慢会让写入没发出去就报“不确定”
    const there = folder
      ? (await this.run('记前查笔记本', signal => this.notebooks(key, signal), PRECHECK_MS)).some(f => f.id === folder.id)
      : false;
    const started = Date.now();
    const signal = AbortSignal.timeout(Math.min(this.timeoutMs, WRITE_MS));
    let body: Obj;
    try {
      body = await this.post(key, CREATE, { title: cleanTitle(note.title), content: note.content, ...(there ? { notebookGuid: folder!.id } : {}) }, signal);
    } catch (err) {
      this.failed('记', err, started);
      if (err instanceof CallError && err.kind === '令牌被拒') throw new NoteAuthError();
      throw new NoteUncertainError();
    }
    const code = codeOf(body);
    if (code === '0' || (code === '' && asId(body.noteGuid) !== '')) {
      const id = asId(body.noteGuid);
      return { folder: !folder ? 'default' : there ? 'chosen' : 'missing', ...(id ? { id } : {}) };
    }
    // 没有状态码、也没有笔记编号：看不出记没记下
    if (code === '') {
      this.failed('记', new CallError('返回看不懂', 'createNoteFromMCP'), started);
      throw new NoteUncertainError();
    }
    this.failed('记', new CallError('对方说没做成', 'createNoteFromMCP', code), started);
    // 记的接口不说清为什么失败（10002 含义不明）：靠笔记本列表核实令牌，认宽了会把好令牌作废
    try {
      await this.notebooks(key, signal);
    } catch (err) {
      if (err instanceof CallError && err.kind === '令牌被拒') throw new NoteAuthError();
    }
    throw new NoteUnavailableError(true);
  }

  /** 印象笔记的笔记本只有一层：parentId 和翻页都用不上 */
  async folders(key: string): Promise<FolderPage> {
    return this.run('列笔记本', async signal => ({ folders: await this.notebooks(key, signal) }));
  }

  async inFolder(key: string, folderId: string, withContent: number): Promise<Note[]> {
    return this.latest(key, '列笔记本里的笔记', { notebookGuid: folderId }, withContent);
  }

  async recent(key: string): Promise<Note[]> {
    return this.latest(key, '看最近', { startTime: Date.now() - RECENT_DAYS * 24 * 3600_000 }, 10);
  }

  async search(key: string, keyword: string): Promise<Note[]> {
    return this.run('搜', signal => this.list(key, { keyword }, signal));
  }

  async read(key: string, id: string): Promise<Note> {
    return this.run('读', signal => this.detail(key, id, signal));
  }

  /** 列表不带正文：前几篇逐篇去读，读不出来的只有标题 */
  private async latest(key: string, op: string, filter: Obj, withContent: number): Promise<Note[]> {
    return this.run(op, async signal => {
      const started = Date.now();
      const notes = await this.list(key, filter, signal);
      const wanted = notes.slice(0, withContent);
      for (let at = 0; at < wanted.length && Date.now() - started < READ_BUDGET_MS && !signal.aborted; at += READ_AT_ONCE) {
        await Promise.all(wanted.slice(at, at + READ_AT_ONCE).map(async n => {
          try {
            n.content = (await this.detail(key, n.id, signal)).content;
          } catch (err) {
            this.failed('读', err, started);
          }
        }));
      }
      return notes;
    });
  }

  private async list(key: string, filter: Obj, signal: AbortSignal): Promise<Note[]> {
    const api = 'searchNotesByFilter';
    const body = await this.post(key, SEARCH + api, { ...filter, resultSpec: spec(false) }, signal);
    if (codeOf(body) === EMPTY_CODE) return [];
    return this.entries(body, api, 'noteDetailList')
      .filter(e => asId(e.noteGuid) !== '')
      .map(e => ({ id: asId(e.noteGuid), title: cleanTitle(str(e.noteTitle)), content: '', at: timeOf(e) }))
      // 对方不保证新的在前；没给时间的照原样
      .sort((a, b) => (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0))
      .slice(0, RECENT_LIMIT);
  }

  private async detail(key: string, id: string, signal: AbortSignal): Promise<Note> {
    const api = 'getNoteDetail';
    const body = await this.post(key, SEARCH + api, { guid: id, resultSpec: spec(true) }, signal);
    this.checkCode(body, api);
    const data = isObj(body.data) ? body.data : {};
    const note = isObj(data.dataDetail) ? data.dataDetail : data;
    if (typeof note.content !== 'string') throw this.unreadable(api, note);
    return { id, title: cleanTitle(str(note.noteTitle)), content: plainText(note.content), at: timeOf(note) };
  }

  private async notebooks(key: string, signal: AbortSignal): Promise<NoteFolder[]> {
    const api = 'listNoteBooks';
    const body = await this.post(key, SEARCH + api, {}, signal);
    return this.entries(body, api, 'noteBookList').flatMap(e => {
      const id = asId(e.guid ?? e.notebookGuid);
      const name = str(e.name ?? e.notebookName);
      const stack = str(e.stack);
      return id ? [{ id, name: cutText(stack ? `${stack} / ${name}` : name, TITLE_MAX) }] : [];
    });
  }

  private entries(body: Obj, api: string, field: string): Obj[] {
    this.checkCode(body, api);
    const data = isObj(body.data) ? body.data : {};
    const list = data[field];
    if (!Array.isArray(list)) throw this.unreadable(api, data);
    return list.filter(isObj);
  }

  private checkCode(body: Obj, api: string): void {
    const code = codeOf(body);
    if (!OK_CODES.includes(code)) throw new CallError(code === '' ? '返回看不懂' : '对方说没做成', api, code);
  }

  private unreadable(api: string, at: Obj): CallError {
    // 只记字段名，值可能是笔记内容
    this.logger.warn(`印象笔记返回的内容看不懂：${api}，字段 ${Object.keys(at).slice(0, 20).map(k => cutText(k, 40)).join(',')}`);
    return new CallError('返回看不懂', api);
  }

  /** 发一个请求，返回解析好的对象；令牌无效在这里统一认 */
  private async post(key: string, path: string, body: Obj, signal: AbortSignal): Promise<Obj> {
    const api = path.slice(path.lastIndexOf('/') + 1);
    let text: string;
    try {
      const res = await this.fetcher(BASE + path, {
        method: 'POST',
        redirect: 'manual',
        signal,
        headers: { auth: key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, source: 'skill' }),
      });
      if (!res.ok) {
        await res.body?.cancel();
        throw new CallError(res.status === 401 || res.status === 403 ? '令牌被拒' : 'HTTP 出错', api, String(res.status));
      }
      text = await readCapped(res, api);
    } catch (err) {
      if (err instanceof CallError) throw err;
      throw new CallError(signal.aborted ? '超时' : '连不上', api);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new CallError('返回看不懂', api);
    }
    if (!isObj(parsed)) throw new CallError('返回看不懂', api);
    if (codeOf(parsed) === AUTH_CODE) throw new CallError('令牌被拒', api, AUTH_CODE);
    return parsed;
  }

  /** 读类操作的出错归类；写入结果不明在 add 里单独处理 */
  private async run<T>(op: string, work: (signal: AbortSignal) => Promise<T>, limitMs = TIMEOUT_MS): Promise<T> {
    const started = Date.now();
    try {
      return await work(AbortSignal.timeout(Math.min(this.timeoutMs, limitMs)));
    } catch (err) {
      this.failed(op, err, started);
      if (err instanceof CallError && err.kind === '令牌被拒') throw new NoteAuthError();
      throw new NoteUnavailableError();
    }
  }

  // 只写我们自己定的词、接口名、数字代码和耗时：对方的原话、令牌、笔记内容、笔记本名一个字都不写
  private failed(op: string, err: unknown, started: number): void {
    const known = err instanceof CallError ? err : undefined;
    const code = /^\d{1,10}$/.test(known?.code ?? '') ? ` ${known!.code}` : '';
    this.logger.warn(`印象笔记「${op}」失败：接口 ${known?.api ?? '无'}，${known?.kind ?? '出错'}${code}，${Date.now() - started} 毫秒`);
  }
}

const spec = (includeContent: boolean) => ({ includeContent, includeResources: false, includeTags: false, includeResourceContent: false });

async function readCapped(res: Response, api: string): Promise<string> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of res.body ?? []) {
    size += chunk.byteLength;
    if (size > MAX_BYTES) throw new CallError('返回看不懂', api);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}
