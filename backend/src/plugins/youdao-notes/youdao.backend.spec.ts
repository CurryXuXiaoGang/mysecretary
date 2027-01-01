import { describe, it, expect, vi, afterEach } from 'vitest';
import { Logger } from '@nestjs/common';
import { z } from 'zod';
import { SdkMcpClient } from '../mcp/mcp-client';
import { startFakeMcp, type FakeMcp, type FakeTool } from '../testing/fake-mcp-server';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { NoteAuthError, NoteUnavailableError, NoteUncertainError } from '../personal-notes/note-backend';
import { YoudaoBackend } from './youdao.backend';

const KEY = 'good-youdao-key-000';
let fake: FakeMcp | undefined;
const calls: Array<[string, Record<string, unknown>]> = [];

afterEach(async () => {
  vi.restoreAllMocks();
  calls.length = 0;
  await fake?.close();
  fake = undefined;
});

const tool = (name: string, args: z.ZodRawShape, out: () => ReturnType<FakeTool['handle']>): FakeTool =>
  ({ name, args, handle: (a) => { calls.push([name, a]); return out(); } });
const json = (value: unknown) => () => ({ text: JSON.stringify(value) });

// 「保存任意类型笔记」的英文工具名公开资料里没有，这里随便起一个，实现按参数认
const saveAny = (name = 'saveAnyNote') =>
  tool(name, { title: z.string(), type: z.string(), content: z.string() }, json({ fileId: 'f9' }));
const create = () => tool('createNote', { title: z.string(), content: z.string() }, json({ fileId: 'f0' }));
const clip = () => tool('clipWebPage', { title: z.string(), type: z.string(), content: z.string(), bodyHtml: z.string() }, json({}));

function tools(over: Partial<Record<'save' | 'create' | 'search' | 'read' | 'recent', FakeTool>> = {}): FakeTool[] {
  return Object.values({
    create: create(),
    save: saveAny(),
    search: tool('searchNotes', { keyword: z.string(), startIndex: z.number().optional() }, json({
      entries: [{ id: 'f1', name: '会议.md', dir: false }, { id: 'd1', name: '文件夹', dir: true }, { id: 'f2', name: '旧的.note', dir: false }], totalCount: 3,
    })),
    read: tool('getNoteTextContent', { fileId: z.string() }, json({ fileId: 'f1', content: '正文' })),
    recent: tool('getRecentFavoriteNotes', { limit: z.number().optional() }, json([
      { fileId: 'a', title: '旧.note', content: '旧文', createTime: 1_700_000_000_000 },
      { fileId: 'b', title: '新.md', content: '新文', collectTime: 1_800_000_000_000 },
    ])),
    ...over,
  });
}

async function backend(list: FakeTool[] = tools()) {
  await fake?.close();
  fake = await startFakeMcp({ key: KEY, tools: list });
  return new YoudaoBackend(new SdkMcpClient(), fake.sseUrl);
}

describe('YoudaoBackend', () => {
  it('记：按参数认「保存任意类型笔记」，不认带 bodyHtml 的；密钥放在 x-api-key', async () => {
    const b = await backend([clip(), create(), saveAny('whatever')]);
    await b.add(KEY, { title: '10:30 开会', content: '内容' });
    expect(calls).toEqual([['whatever', { title: '10：30 开会.md', type: 'md', content: '内容' }]]);
    expect(fake!.seen[0].headers['x-api-key']).toBe(KEY);
  });

  it('没有那个工具才退回 createNote，标题不带后缀', async () => {
    const b = await backend([clip(), create()]);
    await b.add(KEY, { title: '10:30 开会', content: '内容' });
    expect(calls).toEqual([['createNote', { title: '10：30 开会', content: '内容' }]]);
  });

  it.each([[true, 77, '.md'], [false, 80, '']] as const)('标题：半角换全角，连后缀最多 80 字（任意类型=%s）', async (any, keep, suffix) => {
    const b = await backend([any ? saveAny() : create()]);
    await b.add(KEY, { title: 'a\\b/c:d*e?f"g<h>i|j' + 'x'.repeat(100), content: 'c' });
    const title = calls[0][1].title as string;
    expect(title).toBe(('a＼b／c：d＊e？f＂g＜h＞i｜j' + 'x'.repeat(100)).slice(0, keep) + suffix);
    expect(title).toHaveLength(80);
  });

  it('搜：丢掉文件夹，标题去掉后缀', async () => {
    const b = await backend();
    await expect(b.search(KEY, '会')).resolves.toEqual([
      { id: 'f1', title: '会议', content: '', at: null }, { id: 'f2', title: '旧的', content: '', at: null },
    ]);
    expect(calls).toEqual([['searchNotes', { keyword: '会', startIndex: 0 }]]);
  });

  it('最近收藏：按时间从新到旧', async () => {
    const b = await backend();
    const notes = await b.recent(KEY);
    expect(notes.map(n => n.id)).toEqual(['b', 'a']);
    expect(notes[0]).toEqual({ id: 'b', title: '新', content: '新文', at: new Date(1_800_000_000_000) });
    expect(calls).toEqual([['getRecentFavoriteNotes', { limit: 20 }]]);
  });

  it('读；外面包一层 data、用 structured 也认', async () => {
    const b = await backend();
    await expect(b.read(KEY, 'f1')).resolves.toEqual({ id: 'f1', title: '', content: '正文', at: null });
    const wrapped = await backend(tools({
      read: tool('getNoteTextContent', { fileId: z.string() }, () => ({ structured: { data: { fileId: 'f1', content: '包着的' } } })),
      recent: tool('getRecentFavoriteNotes', {}, json({ data: [{ fileId: 'a', title: 't', content: 'c' }] })),
    }));
    await expect(wrapped.read(KEY, 'f1')).resolves.toMatchObject({ content: '包着的' });
    await expect(wrapped.recent(KEY)).resolves.toEqual([{ id: 'a', title: 't', content: 'c', at: null }]);
  });

  it('工具改了名字也能认；读的参数名照 inputSchema', async () => {
    const b = await backend([
      tool('youdao_get_note_text_content', { noteId: z.string() }, json({ content: '正文' })),
    ]);
    await expect(b.read(KEY, 'f9')).resolves.toMatchObject({ id: 'f9', content: '正文' });
    expect(calls).toEqual([['youdao_get_note_text_content', { noteId: 'f9' }]]);
  });

  it('找不到对应的工具 → NoteUnavailableError', async () => {
    const b = await backend([tool('somethingElse', {}, json({}))]);
    await expect(b.search(KEY, 'x')).rejects.toBeInstanceOf(NoteUnavailableError);
    await expect(b.add(KEY, { title: 't', content: 'c' })).rejects.toBeInstanceOf(NoteUnavailableError);
  });

  it('看不懂的返回：NoteUnavailableError，日志只记字段名', async () => {
    const logged: string[] = [];
    vi.spyOn(Logger.prototype, 'warn').mockImplementation((m: unknown) => { logged.push(String(m)); });
    const b = await backend(tools({ search: tool('searchNotes', { keyword: z.string() }, json({ rows: '秘密内容', total: 1 })) }));
    await expect(b.search(KEY, 'x')).rejects.toBeInstanceOf(NoteUnavailableError);
    expect(logged.join('')).toContain('rows');
    expect(logged.join('')).not.toContain('秘密内容');
    const notJson = await backend(tools({ search: tool('searchNotes', { keyword: z.string() }, () => ({ text: '秘密内容' })) }));
    await expect(notJson.search(KEY, 'x')).rejects.toBeInstanceOf(NoteUnavailableError);
    expect(logged.join('')).not.toContain('秘密内容');
  });

  it.each([
    ['{"code":10002,"msg":"x"}', NoteAuthError], ['authentication failed', NoteAuthError], ['401 Unauthorized', NoteAuthError], ['Invalid API Key', NoteAuthError],
    ['server busy', NoteUnavailableError], ['author not found', NoteUnavailableError], ['id 2100025 missing', NoteUnavailableError],
  ])('isError %s', async (text, type) => {
    const b = await backend([tool('createNote', { title: z.string(), content: z.string() }, () => ({ text, isError: true }))]);
    await expect(b.add(KEY, { title: 't', content: 'c' })).rejects.toBeInstanceOf(type);
  });

  it('密钥不对 → NoteAuthError；连不上 → NoteUnavailableError', async () => {
    const b = await backend();
    await expect(b.verify('wrong-key-000000')).rejects.toBeInstanceOf(NoteAuthError);
    const url = fake!.sseUrl;
    await fake!.close();
    fake = undefined;
    await expect(new YoudaoBackend(new SdkMcpClient(), url).verify(KEY)).rejects.toBeInstanceOf(NoteUnavailableError);
  });

  it('核对：取一条最近的；日志记工具名和参数名、类型、是否必填，不含任何值', async () => {
    const logged: string[] = [];
    vi.spyOn(Logger.prototype, 'log').mockImplementation((m: unknown) => { logged.push(String(m)); });
    const b = await backend();
    await b.verify(KEY);
    expect(calls).toEqual([['getRecentFavoriteNotes', { limit: 1 }]]);
    const all = logged.join('');
    expect(all).toContain('createNote(title:string!,content:string!)');
    expect(all).toContain('searchNotes(keyword:string!,startIndex:number)');
    for (const secret of [KEY, '旧文', '新文']) expect(all).not.toContain(secret);
  });
});

const quick = () => new SdkMcpClient(undefined, { timeoutMs: 1500, maxBytes: 100_000 });
const never = () => new Promise<never>(() => {});
const note = { title: 't', content: 'c' };
const connections = () => fake!.seen.filter(r => r.method === 'GET' && r.url === '/sse').length;

describe('YoudaoBackend：写入发出之后出事，不能说没记下', () => {
  it.each([['保存任意类型笔记', saveAny], ['createNote', create]] as const)('%s 超时 → NoteUncertainError', async (_label, make) => {
    const slow = { ...make(), handle: never };
    await backend([slow]);
    await expect(new YoudaoBackend(quick(), fake!.sseUrl).add(KEY, note)).rejects.toBeInstanceOf(NoteUncertainError);
  });

  it('还没发出写入就失败的照旧是没记下：连接一直没反应', async () => {
    const silent = createServer((_req, res) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write(':\n\n'); });
    await new Promise<void>(resolve => silent.listen(0, '127.0.0.1', resolve));
    try {
      const url = `http://127.0.0.1:${(silent.address() as AddressInfo).port}/sse`;
      await expect(new YoudaoBackend(quick(), url).add(KEY, note)).rejects.toBeInstanceOf(NoteUnavailableError);
    } finally {
      silent.closeAllConnections();
      silent.close();
    }
  });

  it('一次操作只连一次，列工具和调用共用一个总时限', async () => {
    const b = await backend();
    await b.add(KEY, note);
    expect(connections()).toBe(1);
    await b.search(KEY, 'x');
    await b.read(KEY, 'f1');
    await b.recent(KEY);
    await b.verify(KEY);
    expect(connections()).toBe(5);
  });
});

describe('YoudaoBackend：写入结果要检查', () => {
  const saving = (out: () => ReturnType<FakeTool['handle']>) =>
    backend([{ ...saveAny(), handle: out }]);
  const creating = (out: () => ReturnType<FakeTool['handle']>) =>
    backend([{ ...create(), handle: out }]);

  it.each([
    [{ code: 500, msg: 'x' }, NoteUnavailableError],
    [{ fileId: 'f', code: '1001' }, NoteUnavailableError],
    [{ fileId: 'f', error: 'quota' }, NoteUnavailableError],
    [{ data: { error: 'quota' } }, NoteUnavailableError],
    [{ status: { code: 10002 } }, NoteAuthError],
  ])('返回体带失败结果码或 error：%j', async (body, type) => {
    for (const make of [saving, creating]) {
      const b = await make(json(body));
      await expect(b.add(KEY, note)).rejects.toBeInstanceOf(type);
    }
  });

  it.each([{ fileId: 'f' }, { fileId: 7 }, { data: { fileId: 'f' } }, { code: 0, fileId: 'f' }, { code: 200, data: { fileId: 'f' }, error: null }])(
    '成功：%j', async (body) => {
      const b = await saving(json(body));
      await expect(b.add(KEY, note)).resolves.toMatchObject({ folder: 'default' });
    });

  it.each(['{}', '{"code":0}', 'ok'])('保存任意类型笔记没给 fileId → 不确定：%s', async (text) => {
    const b = await saving(() => ({ text }));
    await expect(b.add(KEY, note)).rejects.toBeInstanceOf(NoteUncertainError);
  });

  it.each(['笔记创建成功', '{}', '{"code":0}'])('createNote 的成功提示照认：%s', async (text) => {
    const b = await creating(() => ({ text }));
    await expect(b.add(KEY, note)).resolves.toMatchObject({ folder: 'default' });
  });
});

describe('YoudaoBackend：认工具要收紧', () => {
  const full = { title: z.string(), type: z.string(), content: z.string() };

  it('改、删、挪的工具和必填参数多出来的，都不当保存', async () => {
    const b = await backend([
      tool('updateNote', full, json({ fileId: 'x' })),
      tool('deleteAndSave', full, json({ fileId: 'x' })),
      tool('saveIntoFolder', { ...full, folderId: z.string() }, json({ fileId: 'x' })),
      tool('renameNote', full, json({ fileId: 'x' })),
      tool('saveAnyNote', { ...full, parentId: z.string().optional() }, json({ fileId: 'x' })),
    ]);
    await b.add(KEY, note);
    expect(calls.map(c => c[0])).toEqual(['saveAnyNote']);
  });

  it('createNotebook 之类不当成记笔记', async () => {
    const b = await backend([
      tool('createNotebook', { title: z.string() }, json({})),
      tool('create_note_folder', { title: z.string() }, json({})),
      tool('createNoteDir', { title: z.string() }, json({})),
      tool('updateOrCreateNote', { title: z.string(), content: z.string() }, json({})),
      tool('createNoteWithTag', { title: z.string(), content: z.string(), tag: z.string() }, json({})),
    ]);
    await expect(b.add(KEY, note)).rejects.toBeInstanceOf(NoteUnavailableError);
    expect(calls).toEqual([]);
  });

  it('读、搜、最近的宽松匹配不会认到写类工具', async () => {
    const b = await backend([
      tool('deleteSearchNote', { keyword: z.string() }, json({ entries: [] })),
      tool('updateAndGetNoteContent', { fileId: z.string() }, json({ content: 'c' })),
      tool('removeRecentNote', {}, json([])),
    ]);
    await expect(b.search(KEY, 'x')).rejects.toBeInstanceOf(NoteUnavailableError);
    await expect(b.read(KEY, 'f')).rejects.toBeInstanceOf(NoteUnavailableError);
    await expect(b.recent(KEY)).rejects.toBeInstanceOf(NoteUnavailableError);
    expect(calls).toEqual([]);
  });
});

describe('YoudaoBackend：对方给的值要限长、数字编号要认', () => {
  it('标题截 80 字，数字编号转字符串，太长的编号丢掉', async () => {
    const long = '长'.repeat(200);
    const b = await backend(tools({
      search: tool('searchNotes', { keyword: z.string() }, json({ entries: [{ id: 12, name: long }, { id: 'x'.repeat(101), name: 'n' }] })),
      recent: tool('getRecentFavoriteNotes', {}, json([{ fileId: 34, title: long, content: '' }, { fileId: 'x'.repeat(101), title: 'n' }])),
    }));
    await expect(b.search(KEY, 'x')).resolves.toEqual([{ id: '12', title: '长'.repeat(80), content: '', at: null }]);
    await expect(b.recent(KEY)).resolves.toEqual([{ id: '34', title: '长'.repeat(80), content: '', at: null }]);
  });

  it('读的参数要数字时传数字', async () => {
    const b = await backend([tool('getNoteTextContent', { fileId: z.number() }, json({ content: 'c' }))]);
    await b.read(KEY, '34');
    expect(calls).toEqual([['getNoteTextContent', { fileId: 34 }]]);
  });

  it('日志里对方给的工具名、参数名截长', async () => {
    const logged: string[] = [];
    vi.spyOn(Logger.prototype, 'log').mockImplementation((m: unknown) => { logged.push(String(m)); });
    const b = await backend(tools({ save: tool('n'.repeat(100), { ['p'.repeat(100)]: z.string() }, json({})) }));
    await b.verify(KEY);
    expect(logged.join('')).toContain('n'.repeat(40));
    expect(logged.join('')).not.toContain('n'.repeat(41));
    expect(logged.join('')).not.toContain('p'.repeat(41));
  });
});
