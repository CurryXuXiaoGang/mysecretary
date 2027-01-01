// 选文件夹用到的：列文件夹、存进指定文件夹、挪动、文件夹没了。假有道照真实工具列表的参数。
import { describe, it, expect, afterEach } from 'vitest';
import { z } from 'zod';
import { SdkMcpClient } from '../mcp/mcp-client';
import { startFakeMcp, type FakeMcp, type FakeTool } from '../testing/fake-mcp-server';
import { NoteUnavailableError, NoteUncertainError } from '../personal-notes/note-backend';
import { YoudaoBackend } from './youdao.backend';

const KEY = 'good-youdao-key-000';
let fake: FakeMcp | undefined;
const calls: Array<[string, Record<string, unknown>]> = [];

afterEach(async () => {
  calls.length = 0;
  await fake?.close();
  fake = undefined;
});

type Out = Awaited<ReturnType<FakeTool['handle']>>;
const tool = (name: string, args: z.ZodRawShape, out: (a: Record<string, any>) => Out | Promise<Out>): FakeTool =>
  ({ name, args, handle: (a) => { calls.push([name, a]); return out(a); } });
const json = (v: unknown): Out => ({ text: JSON.stringify(v) });
const dir = (id: string, name: string) => ({ id, name, dir: true, parentId: '0', version: 1 });
const file = (id: string, name: string) => ({ id, name, dir: false, parentId: '0', version: 1 });

const saveAny = (out: (a: Record<string, any>) => Out | Promise<Out>) => tool('createAnyNote',
  { title: z.string(), content: z.string(), type: z.string().optional(), parentId: z.string().optional() }, out);
const list = (pages: Record<string, unknown[][]>) => tool('listNotes', { parentId: z.string(), lastId: z.string().optional() }, (a) => {
  const of = pages[a.parentId];
  if (!of) return { isError: true, text: '目录不存在' };
  const at = a.lastId ? of.findIndex(p => (p.at(-1) as { id: string }).id === a.lastId) + 1 : 0;
  return json({ entries: of[at] ?? [] });
});
const move = (out: Out = json({ message: '移动成功' })) => tool('moveNote', { fileId: z.string(), targetParentId: z.string() }, () => out);
const read = () => tool('getNoteTextContent', { fileId: z.string() }, (a) => json({ fileId: a.fileId, content: `正文 ${a.fileId}` }));

async function backend(tools: FakeTool[], limit?: number) {
  fake = await startFakeMcp({ key: KEY, tools });
  return new YoudaoBackend(new SdkMcpClient(undefined, { timeoutMs: limit ?? 20_000, maxBytes: 1024 * 1024 }), fake.sseUrl);
}
const names = () => calls.map(c => c[0]);
const FOLDER = { id: 'd1', name: '工作' };
const note = { title: '周会', content: '内容' };

describe('列文件夹', () => {
  it('打开一层就翻到空页：文件夹取全，不留「看更多」', async () => {
    const b = await backend([list({ '0': [[dir('d1', '工作'), file('f1', '散页.md')], [file('f2', 'b')], [dir('d2', '读书')]] })]);
    expect(await b.folders(KEY, '0')).toEqual({ folders: [{ id: 'd1', name: '工作' }, { id: 'd2', name: '读书' }] });
    expect(calls.map(c => c[1].lastId)).toEqual([undefined, 'f1', 'f2', 'd2']);
  });

  it('超过上限页数才给 next，接着从那里翻', async () => {
    const pages = Array.from({ length: 7 }, (_, i) => [dir(`d${i}`, `夹${i}`)]);
    const b = await backend([list({ '0': pages })]);
    const first = await b.folders(KEY, '0');
    expect(first.folders.map(f => f.id)).toEqual(['d0', 'd1', 'd2', 'd3', 'd4']);
    expect(first.next).toBe('d4');
    expect(await b.folders(KEY, '0', first.next)).toEqual({ folders: [{ id: 'd5', name: '夹5' }, { id: 'd6', name: '夹6' }] });
  });

  it('对方不理 lastId、每次给同一页时不打转，也不重复', async () => {
    const b = await backend([tool('listNotes', { parentId: z.string() }, () => json({ entries: [dir('d1', '工作')] }))]);
    expect(await b.folders(KEY, '0')).toEqual({ folders: [{ id: 'd1', name: '工作' }] });
    expect(calls.length).toBeLessThanOrEqual(2);
  });

  it('文件夹不存在', async () => {
    const b = await backend([list({})]);
    await expect(b.folders(KEY, 'gone')).rejects.toBeInstanceOf(NoteUnavailableError);
  });

  it('文件夹里的笔记：只取前几篇的正文，标题去后缀', async () => {
    const b = await backend([list({ d1: [[dir('d9', '子'), file('a', '一.md'), file('b', '二.note'), file('c', '三')]] }), read()]);
    expect(await b.inFolder(KEY, 'd1', 2)).toEqual([
      { id: 'a', title: '一', content: '正文 a', at: null },
      { id: 'b', title: '二', content: '正文 b', at: null },
      { id: 'c', title: '三', content: '', at: null },
    ]);
  });
});

describe('记进选好的文件夹', () => {
  it.each([
    ['path 是文件夹', { fileId: 'n1', path: '我的资源/工作' }],
    ['parentPath', { fileId: 'n1', parentPath: '/工作/' }],
    ['path 带文件名', { fileId: 'n1', title: '周会.md', path: '工作/周会.md' }],
  ])('带上 parentId；返回位置对得上就不挪（%s）', async (_l, body) => {
    const b = await backend([saveAny(() => json(body)), move()]);
    expect(await b.add(KEY, note, FOLDER)).toEqual({ folder: 'chosen', id: 'n1' });
    expect(calls).toEqual([['createAnyNote', { title: '周会.md', type: 'md', content: '内容', parentId: 'd1' }]]);
  });

  it.each([
    ['落在别处', json({ fileId: 'n1', path: '收藏笔记' })],
    ['没给位置', json({ fileId: 'n1' })],
    ['只给一句话', { text: '保存成功，文件id为：n1' }],
  ])('对不上就把刚建的这一篇挪过去（%s）', async (_l, out) => {
    const b = await backend([saveAny(() => out), move()]);
    expect(await b.add(KEY, note, FOLDER)).toEqual({ folder: 'chosen', id: 'n1' });
    expect(calls.slice(1)).toEqual([['moveNote', { fileId: 'n1', targetParentId: 'd1' }]]);
  });

  // 没有 listNotes 可看时，挪不动就只能说记下了
  it.each([
    ['挪动报错', [move({ isError: true, text: '不行' })]],
    ['挪动返回失败', [move(json({ success: false, error: '不行' }))]],
    ['没有挪动这个工具', []],
  ])('挪不动照实说在哪（%s）', async (_l, extra) => {
    const empty = tool('listNotes', { parentId: z.string() }, () => json({ entries: [] }));
    const b = await backend([saveAny(() => json({ fileId: 'n1', path: '我的资源/收藏笔记' })), empty, ...extra]);
    expect(await b.add(KEY, note, FOLDER)).toEqual({ folder: 'elsewhere', where: '收藏笔记', id: 'n1' });
    expect(names().filter(n => n === 'createAnyNote')).toHaveLength(1);
  });

  it('挪动超时也算记下了，不算结果不明', async () => {
    const slow = tool('moveNote', { fileId: z.string(), targetParentId: z.string() }, () => new Promise(r => setTimeout(() => r({ text: 'ok' }), 5000)));
    const b = await backend([saveAny(() => json({ fileId: 'n1' })), slow], 1500);
    expect(await b.add(KEY, note, FOLDER)).toEqual({ folder: 'unknown', id: 'n1' });
  });

  it('返回里没有编号：不挪任何东西', async () => {
    const b = await backend([saveAny(() => ({ text: '保存完成' })), move()]);
    await expect(b.add(KEY, note, FOLDER)).rejects.toBeInstanceOf(NoteUncertainError);
    expect(names()).toEqual(['createAnyNote']);
  });

  it('没选文件夹：不带 parentId、不挪', async () => {
    const b = await backend([saveAny(() => json({ fileId: 'n1', path: '别处' })), move()]);
    expect(await b.add(KEY, note)).toEqual({ folder: 'default', id: 'n1' });
    expect(calls).toEqual([['createAnyNote', { title: '周会.md', type: 'md', content: '内容' }]]);
  });

  it.each([
    ['报错', { isError: true, text: '父目录不存在' }],
    ['返回失败码', json({ code: 500, error: 'parent not found' })],
  ])('文件夹没了（明确没存成，%s）：改存默认一次', async (_l, out) => {
    const b = await backend([saveAny(a => (a.parentId ? out : json({ fileId: 'n2' }))), move()]);
    expect(await b.add(KEY, note, FOLDER)).toEqual({ folder: 'missing', id: 'n2' });
    expect(calls.map(c => c[1].parentId)).toEqual(['d1', undefined]);
  });

  it('默认也存不进：照实报错，只试这两次', async () => {
    const b = await backend([saveAny(() => ({ isError: true, text: '服务忙' }))]);
    await expect(b.add(KEY, note, FOLDER)).rejects.toBeInstanceOf(NoteUnavailableError);
    expect(calls).toHaveLength(2);
  });

  it.each([
    ['超时', () => new Promise<Out>(r => setTimeout(() => r(json({ fileId: 'n1' })), 5000))],
    ['看不出结果', () => json({ message: '？' })],
  ])('结果不明（%s）不重试', async (_l, out) => {
    const b = await backend([saveAny(out)], 1500);
    await expect(b.add(KEY, note, FOLDER)).rejects.toBeInstanceOf(NoteUncertainError);
    expect(calls).toHaveLength(1);
  });

  it('只有不收 parentId 的创建工具时：照默认存，再挪过去', async () => {
    const b = await backend([tool('createNote', { title: z.string(), content: z.string() }, () => json({ fileId: 'n1' })), move()]);
    expect(await b.add(KEY, note, FOLDER)).toEqual({ folder: 'chosen', id: 'n1' });
    expect(names()).toEqual(['createNote', 'moveNote']);
  });
});

describe('放对没有，以列目录为准', () => {
  const inside = (ids: () => string[]) => tool('listNotes', { parentId: z.string(), lastId: z.string().optional() },
    (a) => json({ entries: a.lastId ? [] : ids().map(id => file(id, `${id}.md`)) }));

  it.each([
    ['没给位置', { fileId: 'n1' }],
    ['给的是编号', { fileId: 'n1', path: 'd1' }],
  ])('已经在选的文件夹里就不挪（%s）', async (_l, body) => {
    const b = await backend([saveAny(() => json(body)), inside(() => ['n1']), move()]);
    expect(await b.add(KEY, note, FOLDER)).toEqual({ folder: 'chosen', id: 'n1' });
    expect(names()).not.toContain('moveNote');
  });

  it('不在里面才挪', async () => {
    const b = await backend([saveAny(() => json({ fileId: 'n1' })), inside(() => []), move()]);
    expect(await b.add(KEY, note, FOLDER)).toEqual({ folder: 'chosen', id: 'n1' });
    expect(names()).toEqual(['createAnyNote', 'listNotes', 'moveNote']);
  });

  it('要翻页才看得到也算在里面', async () => {
    const paged = list({ d1: [[file('a', 'a')], [file('n1', 'n1')]] });
    const b = await backend([saveAny(() => json({ fileId: 'n1' })), paged, move()]);
    expect(await b.add(KEY, note, FOLDER)).toEqual({ folder: 'chosen', id: 'n1' });
    expect(names()).not.toContain('moveNote');
  });

  it('挪失败了再看一次，看到了就是放对了', async () => {
    let seen = 0;
    const b = await backend([saveAny(() => json({ fileId: 'n1' })), inside(() => (seen++ ? ['n1'] : [])), move({ isError: true, text: '已在目标目录' })]);
    expect(await b.add(KEY, note, FOLDER)).toEqual({ folder: 'chosen', id: 'n1' });
  });

  it('挪失败、再看还是没有：才说没放进去', async () => {
    const b = await backend([saveAny(() => json({ fileId: 'n1', path: '收藏笔记' })), inside(() => []), move({ isError: true, text: '不行' })]);
    expect(await b.add(KEY, note, FOLDER)).toEqual({ folder: 'elsewhere', where: '收藏笔记', id: 'n1' });
  });

  it('看也看不出来：只说记下了，不猜位置', async () => {
    const broken = tool('listNotes', { parentId: z.string() }, () => ({ isError: true, text: '服务忙' }));
    const b = await backend([saveAny(() => json({ fileId: 'n1', path: '收藏笔记' })), broken, move({ isError: true, text: '不行' })]);
    expect(await b.add(KEY, note, FOLDER)).toEqual({ folder: 'unknown', id: 'n1' });
    expect(names().filter(n => n === 'createAnyNote')).toHaveLength(1);
  });

  it('刚记的那篇的编号带回来', async () => {
    const b = await backend([saveAny(() => json({ fileId: 'n1', path: '工作' }))]);
    expect(await b.add(KEY, note, FOLDER)).toEqual({ folder: 'chosen', id: 'n1' });
  });
});

describe('文件夹里的列表', () => {
  it('第一页全是下级文件夹时接着翻', async () => {
    const b = await backend([list({ d1: [[dir('x', '子一')], [dir('y', '子二')], [file('a', '一.md')]] }), read()]);
    expect((await b.inFolder(KEY, 'd1', 5)).map(n => n.id)).toEqual(['a']);
  });

  it.each([
    ['按时间', [{ id: 'a', createTime: 1 }, { id: 'b', createTime: 3 }, { id: 'c', createTime: 2 }], ['b', 'c', 'a']],
    ['没有时间按 version', [{ id: 'a', version: 5 }, { id: 'b', version: 9 }, { id: 'c', version: 7 }], ['b', 'c', 'a']],
    ['都没有照原样', [{ id: 'a' }, { id: 'b' }, { id: 'c' }], ['a', 'b', 'c']],
  ])('排序：%s', async (_l, entries, want) => {
    const b = await backend([list({ d1: [entries.map(e => ({ name: e.id, dir: false, ...e }))] }), read()]);
    expect((await b.inFolder(KEY, 'd1', 0)).map(n => n.id)).toEqual(want);
  });

  it('新的在后面几页时也排到前面', async () => {
    const old = Array.from({ length: 25 }, (_, i) => ({ ...file(`o${i}`, `o${i}`), version: 1 }));
    const b = await backend([list({ d1: [old, [{ ...file('new', 'new'), version: 9 }]] }), read()]);
    expect((await b.inFolder(KEY, 'd1', 0))[0].id).toBe('new');
  });

  it('假有道每次调用拖 300 毫秒，整个列表 2 秒内出来', async () => {
    const slow = <T>(v: T) => new Promise<T>(r => setTimeout(() => r(v), 300));
    const b = await backend([
      tool('listNotes', { parentId: z.string(), lastId: z.string().optional() },
        (a) => slow(json({ entries: a.lastId ? [] : Array.from({ length: 12 }, (_, i) => file(`n${i}`, `n${i}`)) }))),
      tool('getNoteTextContent', { fileId: z.string() }, (a) => slow(json({ content: a.fileId }))),
    ]);
    const started = Date.now();
    const notes = await b.inFolder(KEY, 'd1', 10);
    expect(Date.now() - started).toBeLessThan(2000);
    expect(notes.slice(0, 10).map(n => n.content)).toEqual(Array.from({ length: 10 }, (_, i) => `n${i}`));
  });
});
