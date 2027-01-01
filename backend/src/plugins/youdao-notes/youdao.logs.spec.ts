// 失败时日志要能看出：哪个操作、哪个工具、哪种失败、多少毫秒；不能带对方原话、密钥、内容、文件夹名
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { Logger } from '@nestjs/common';
import { z } from 'zod';
import { SdkMcpClient } from '../mcp/mcp-client';
import { startFakeMcp, type FakeMcp, type FakeTool } from '../testing/fake-mcp-server';
import { YoudaoBackend } from './youdao.backend';

const KEY = 'good-youdao-key-000';
const SECRET = '对方原话-绝不能进日志';
const FOLDER = { id: 'd1', name: '秘密文件夹' };
const note = { title: '秘密标题', content: '秘密内容' };
let fake: FakeMcp | undefined;
let logged: string[] = [];

beforeEach(() => {
  logged = [];
  for (const level of ['log', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(Logger.prototype, level).mockImplementation((...args: unknown[]) => { logged.push(args.join(' ')); });
  }
});
afterEach(async () => {
  vi.restoreAllMocks();
  await fake?.close();
  fake = undefined;
});

type Out = Awaited<ReturnType<FakeTool['handle']>>;
const tool = (name: string, args: z.ZodRawShape, out: (a: Record<string, any>) => Out | Promise<Out>): FakeTool => ({ name, args, handle: out });
const json = (v: unknown): Out => ({ text: JSON.stringify(v) });
const refused = (): Out => ({ isError: true, text: SECRET });
const garbled = (): Out => ({ text: SECRET });
const hang = () => new Promise<Out>(r => setTimeout(() => r(json({})), 5000));

const save = (out: (a: Record<string, any>) => Out | Promise<Out>) => tool('createAnyNote',
  { title: z.string(), content: z.string(), type: z.string().optional(), parentId: z.string().optional() }, out);
const list = (out: () => Out | Promise<Out>) => tool('listNotes', { parentId: z.string(), lastId: z.string().optional() }, out);
const search = (out: () => Out | Promise<Out>) => tool('searchNotes', { keyword: z.string(), startIndex: z.number().optional() }, out);
const read = (out: () => Out | Promise<Out>) => tool('getNoteTextContent', { fileId: z.string() }, out);
const recent = (out: () => Out | Promise<Out>) => tool('getRecentFavoriteNotes', { limit: z.number().optional() }, out);
const move = (out: () => Out | Promise<Out>) => tool('moveNote', { fileId: z.string(), targetParentId: z.string() }, out);

async function backend(tools: FakeTool[]) {
  fake = await startFakeMcp({ key: KEY, tools });
  return new YoudaoBackend(new SdkMcpClient(undefined, { timeoutMs: 1500, maxBytes: 1024 * 1024 }), fake.sseUrl);
}
const line = (op: string, toolName: string, kind: string) =>
  new RegExp(`有道「${op}」失败：工具 ${toolName}，${kind}，\\d+ 毫秒`);
const expectLine = (re: RegExp) => {
  expect(logged.join('\n')).toMatch(re);
  for (const secret of [KEY, SECRET, '秘密', 'd1']) expect(logged.join('\n')).not.toContain(secret);
};

describe('有道失败日志', () => {
  it.each([
    ['对方说没做成', refused], ['返回看不懂', garbled], ['超时', hang],
  ] as const)('记：%s', async (kind, out) => {
    const b = await backend([save(out)]);
    await expect(b.add(KEY, note)).rejects.toThrow();
    expectLine(line('记', 'createAnyNote', kind));
  });

  it.each([
    ['搜', 'searchNotes', search, (b: YoudaoBackend) => b.search(KEY, '秘密')],
    ['列文件夹', 'listNotes', list, (b: YoudaoBackend) => b.folders(KEY, 'd1')],
    ['列文件夹里的笔记', 'listNotes', list, (b: YoudaoBackend) => b.inFolder(KEY, 'd1', 5)],
    ['读', 'getNoteTextContent', read, (b: YoudaoBackend) => b.read(KEY, 'n1')],
    ['看最近', 'getRecentFavoriteNotes', recent, (b: YoudaoBackend) => b.recent(KEY)],
  ] as const)('%s', async (op, name, make, run) => {
    const b = await backend([make(refused)]);
    await expect(run(b)).rejects.toThrow();
    expectLine(line(op, name, '对方说没做成'));
  });

  it('没有这个工具', async () => {
    const b = await backend([read(refused)]);
    await expect(b.search(KEY, 'x')).rejects.toThrow();
    expectLine(line('搜', '无', '没有这个工具'));
  });

  it('连不上', async () => {
    const b = new YoudaoBackend(new SdkMcpClient(), 'http://127.0.0.1:1/sse');
    await expect(b.search(KEY, 'x')).rejects.toThrow();
    expectLine(line('搜', '无', '连不上'));
  });

  it.each([
    ['对方说没做成', refused], ['超时', hang],
  ] as const)('挪：%s（这条还是记下了）', async (kind, out) => {
    const b = await backend([save(() => json({ fileId: 'n1' })), list(() => json({ entries: [] })), move(out)]);
    await b.add(KEY, note, FOLDER);
    expectLine(line('挪', 'moveNote', kind));
  });

  it('读不出正文不影响列表，但留一条日志', async () => {
    const entries = () => json({ entries: [{ id: 'n1', name: 'a.md', dir: false }] });
    const b = await backend([tool('listNotes', { parentId: z.string(), lastId: z.string().optional() },
      (a) => (a.lastId ? json({ entries: [] }) : entries())), read(refused)]);
    await expect(b.inFolder(KEY, 'd1', 5)).resolves.toHaveLength(1);
    expectLine(line('读', 'getNoteTextContent', '对方说没做成'));
  });

  it('成功时不写失败日志', async () => {
    const b = await backend([search(() => json({ entries: [] }))]);
    await b.search(KEY, 'x');
    expect(logged.join('')).not.toContain('失败');
  });
});
