import { describe, it, expect, vi, afterEach } from 'vitest';
import { Logger } from '@nestjs/common';
import { NoteAuthError, NoteUnavailableError, NoteUncertainError } from '../personal-notes/note-backend';
import { YinxiangBackend } from './yinxiang.backend';

const KEY = 'S=s1:U=2:E=3:C=4:P=5:A=en-devtoken:V=2:H=secret';
const ok = (data: unknown) => ({ status: { code: 8200, msg: '请求处理成功' }, data });
const bad = (code: number, msg = '') => ({ status: { code, msg } });
const BOOKS = ok({ noteBookList: [{ guid: 'b1', name: '工作' }, { guid: 'b2', name: '读书', stack: '项目' }] });
const AUTH = bad(8403, 'Invalid authToken');

type Reply = unknown | ((body: any) => unknown);
/** 按接口名回话；返回 Response 原样给，抛错当网络错 */
function setup(routes: Record<string, Reply>, timeoutMs?: number) {
  const calls: Array<{ op: string; body: any; init: RequestInit; url: string }> = [];
  const fetcher = vi.fn(async (url: string, init: RequestInit) => {
    const op = url.split('/').pop()!;
    const body = JSON.parse(String(init.body));
    calls.push({ op, body, init, url });
    const route = routes[op];
    const reply = typeof route === 'function' ? await route(body) : route;
    return reply instanceof Response ? reply : new Response(JSON.stringify(reply));
  });
  return { backend: new YinxiangBackend(fetcher as unknown as typeof fetch, timeoutMs), calls };
}
const ops = (calls: Array<{ op: string }>) => calls.map(c => c.op);
const NOTE = { title: '周报', content: '第一行\n第二行' };

afterEach(() => vi.restoreAllMocks());

describe('连接时核对令牌', () => {
  it('列一次笔记本；地址写死、令牌在 auth 头、不跟跳转', async () => {
    const t = setup({ listNoteBooks: BOOKS });
    await t.backend.verify(KEY);
    expect(t.calls[0].url).toBe('https://app.yinxiang.com/third/ai-chat-note/grpc-api/search/listNoteBooks');
    expect(t.calls[0].init).toMatchObject({ method: 'POST', redirect: 'manual', headers: { auth: KEY, 'Content-Type': 'application/json' } });
    expect(t.calls[0].body).toEqual({ source: 'skill' });
  });

  it('对方说令牌无效 → NoteAuthError；别的失败不算令牌错', async () => {
    await expect(setup({ listNoteBooks: AUTH }).backend.verify(KEY)).rejects.toBeInstanceOf(NoteAuthError);
    await expect(setup({ listNoteBooks: new Response('', { status: 401 }) }).backend.verify(KEY)).rejects.toBeInstanceOf(NoteAuthError);
    for (const reply of [bad(500), new Response('', { status: 502 }), new Response('<html>'), {}]) {
      await expect(setup({ listNoteBooks: reply }).backend.verify(KEY)).rejects.toBeInstanceOf(NoteUnavailableError);
    }
  });
});

describe('记一条', () => {
  it('没选笔记本：直接记', async () => {
    const t = setup({ createNoteFromMCP: { code: 0, noteGuid: 'n1' } });
    expect(await t.backend.add(KEY, NOTE)).toEqual({ folder: 'default', id: 'n1' });
    expect(t.calls[0].body).toEqual({ source: 'skill', title: '周报', content: '第一行\n第二行' });
  });

  it('选了笔记本：先看它在不在，再带编号记', async () => {
    const t = setup({ listNoteBooks: BOOKS, createNoteFromMCP: { code: 0, noteGuid: 'n1' } });
    expect(await t.backend.add(KEY, NOTE, { id: 'b1', name: '工作' })).toEqual({ folder: 'chosen', id: 'n1' });
    expect(ops(t.calls)).toEqual(['listNoteBooks', 'createNoteFromMCP']);
    expect(t.calls[1].body.notebookGuid).toBe('b1');
  });

  it('选的笔记本没了：记到默认，只存一份', async () => {
    const t = setup({ listNoteBooks: BOOKS, createNoteFromMCP: { code: 0, noteGuid: 'n1' } });
    expect(await t.backend.add(KEY, NOTE, { id: 'gone', name: '旧' })).toEqual({ folder: 'missing', id: 'n1' });
    expect(ops(t.calls)).toEqual(['listNoteBooks', 'createNoteFromMCP']);
    expect(t.calls[1].body).not.toHaveProperty('notebookGuid');
  });

  it('标题去掉换行、最多 80 字', async () => {
    const t = setup({ createNoteFromMCP: { code: 0, noteGuid: 'n1' } });
    await t.backend.add(KEY, { title: `甲\n乙${'长'.repeat(100)}`, content: 'x' });
    expect(t.calls[0].body.title).toHaveLength(80);
    expect(t.calls[0].body.title.startsWith('甲 乙')).toBe(true);
  });

  it('记失败且令牌无效 → NoteAuthError（记的接口不明说，靠笔记本列表核实）', async () => {
    const t = setup({ createNoteFromMCP: { code: 10002, message: '', noteGuid: '' }, listNoteBooks: AUTH });
    await expect(t.backend.add(KEY, NOTE)).rejects.toBeInstanceOf(NoteAuthError);
  });

  it('记失败但令牌是好的 → 没记成，不作废令牌、不重试', async () => {
    const t = setup({ createNoteFromMCP: { code: 10002, message: '' }, listNoteBooks: BOOKS });
    await expect(t.backend.add(KEY, NOTE)).rejects.toBeInstanceOf(NoteUnavailableError);
    expect(ops(t.calls).filter(o => o === 'createNoteFromMCP')).toHaveLength(1);
  });

  it('请求发出后结果不明 → NoteUncertainError，只发一次', async () => {
    const replies: Reply[] = [
      () => { throw new Error('socket hang up'); },
      new Response('', { status: 502 }),
      new Response('<html>'),
      {},
    ];
    for (const createNoteFromMCP of replies) {
      const t = setup({ createNoteFromMCP });
      await expect(t.backend.add(KEY, NOTE)).rejects.toBeInstanceOf(NoteUncertainError);
      expect(t.calls).toHaveLength(1);
    }
  });

  it('超时 → 不确定', async () => {
    const hang = (_url: string, init: RequestInit) =>
      new Promise<Response>((_, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason)));
    const backend = new YinxiangBackend(hang as unknown as typeof fetch, 20);
    await expect(backend.add(KEY, NOTE)).rejects.toBeInstanceOf(NoteUncertainError);
  });

  it('记之前查笔记本就失败 → 没记，不发写入', async () => {
    const t = setup({ listNoteBooks: new Response('', { status: 500 }) });
    await expect(t.backend.add(KEY, NOTE, { id: 'b1', name: '工作' })).rejects.toBeInstanceOf(NoteUnavailableError);
    expect(ops(t.calls)).toEqual(['listNoteBooks']);
  });
});

describe('笔记本列表', () => {
  it('带分组名', async () => {
    const t = setup({ listNoteBooks: BOOKS });
    expect(await t.backend.folders(KEY, '0')).toEqual({ folders: [{ id: 'b1', name: '工作' }, { id: 'b2', name: '项目 / 读书' }] });
  });

  it('返回里没有列表 → 看不懂', async () => {
    await expect(setup({ listNoteBooks: ok({}) }).backend.folders(KEY, '0')).rejects.toBeInstanceOf(NoteUnavailableError);
  });
});

const LIST = ok({ total: 3, noteDetailList: [
  { noteGuid: 'a', noteTitle: '旧', content: '', createTime: 1_700_000_000_000 },
  { noteGuid: 'b', noteTitle: '新', content: '', createTime: '1800000000000' },
  { noteTitle: '没编号' },
] });
const ENML = '<?xml version="1.0"?><!DOCTYPE en-note SYSTEM "x"><en-note><div>第一行</div><div>A &amp; B<br/>&lt;c&gt;</div><en-media type="image/png" hash="1"/></en-note>';
const DETAIL = (body: any) => ok({ dataDetail: { noteGuid: body.guid, noteTitle: `标题${body.guid}`, content: ENML } });

describe('搜、看、读', () => {
  it('搜：只有标题；1107 是没有匹配', async () => {
    const t = setup({ searchNotesByFilter: LIST });
    const found = await t.backend.search(KEY, '周报');
    expect(found.map(n => [n.id, n.title, n.content])).toEqual([['b', '新', ''], ['a', '旧', '']]);
    expect(t.calls[0].body).toMatchObject({ source: 'skill', keyword: '周报', resultSpec: { includeContent: false, includeResources: false } });
    expect(await setup({ searchNotesByFilter: bad(1107) }).backend.search(KEY, 'x')).toEqual([]);
  });

  it('最近：30 天内新建的，逐篇读正文，去掉排版标记', async () => {
    const t = setup({ searchNotesByFilter: LIST, getNoteDetail: DETAIL });
    vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
    const notes = await t.backend.recent(KEY);
    expect(t.calls[0].body.startTime).toBe(1_800_000_000_000 - 30 * 24 * 3600_000);
    expect(notes.map(n => n.id)).toEqual(['b', 'a']);
    expect(notes[0].content).toBe('第一行\nA & B\n<c>');
    expect(notes[0].at).toEqual(new Date(1_800_000_000_000));
  });

  it('笔记本里的：按编号过滤，只读前几篇正文', async () => {
    const t = setup({ searchNotesByFilter: LIST, getNoteDetail: DETAIL });
    const notes = await t.backend.inFolder(KEY, 'b1', 1);
    expect(t.calls[0].body.notebookGuid).toBe('b1');
    expect(t.calls[0].body).not.toHaveProperty('startTime');
    expect(notes[0].content).not.toBe('');
    expect(notes[1].content).toBe('');
  });

  it('读正文失败：列表照给标题', async () => {
    const t = setup({ searchNotesByFilter: LIST, getNoteDetail: bad(500) });
    expect((await t.backend.recent(KEY)).map(n => [n.title, n.content])).toEqual([['新', ''], ['旧', '']]);
  });

  it('读一篇：Markdown 正文原样', async () => {
    const t = setup({ getNoteDetail: ok({ dataDetail: { noteTitle: '题', content: '# 标题\n- [ ] a < b' } }) });
    expect(await t.backend.read(KEY, 'g1')).toEqual({ id: 'g1', title: '题', content: '# 标题\n- [ ] a < b', at: null });
    expect(t.calls[0].body).toMatchObject({ guid: 'g1', resultSpec: { includeContent: true } });
  });

  it('返回太大 → 用不了', async () => {
    const t = setup({ getNoteDetail: new Response('x'.repeat(2 * 1024 * 1024)) });
    await expect(t.backend.read(KEY, 'g')).rejects.toBeInstanceOf(NoteUnavailableError);
  });
});

it('日志里没有令牌、内容、笔记本名和对方的原话', async () => {
  const lines: string[] = [];
  for (const level of ['log', 'warn', 'error'] as const) {
    vi.spyOn(Logger.prototype, level).mockImplementation((m: unknown) => { lines.push(String(m)); });
  }
  const leaky = { code: 10002, message: '正文泄漏' };
  await setup({ createNoteFromMCP: leaky, listNoteBooks: BOOKS }).backend.add(KEY, NOTE).catch(() => {});
  await setup({ listNoteBooks: bad(500, '对方原话') }).backend.folders(KEY, '0').catch(() => {});
  await setup({ getNoteDetail: ok({ 正文键: 1 }) }).backend.read(KEY, 'g').catch(() => {});
  expect(lines.join('\n')).toMatch(/10002/);
  expect(lines.join('\n')).not.toMatch(/secret|第一行|周报|工作|读书|正文泄漏|对方原话/);
});

it('查笔记本慢不占写入的时间：两步各有各的时限', async () => {
  const slow = (async (url: string, init: RequestInit) => {
    const list = url.endsWith('listNoteBooks');
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(resolve, list ? 60 : 90);
      init.signal!.addEventListener('abort', () => { clearTimeout(timer); reject(init.signal!.reason); });
    });
    return new Response(JSON.stringify(list ? BOOKS : { code: 0, noteGuid: 'n1' }));
  }) as unknown as typeof fetch;
  expect(await new YinxiangBackend(slow, 120).add(KEY, NOTE, { id: 'b1', name: '工作' })).toEqual({ folder: 'chosen', id: 'n1' });
});
