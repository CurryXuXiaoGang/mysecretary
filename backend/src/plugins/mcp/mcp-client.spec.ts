import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { z } from 'zod';
import { startFakeMcp, type FakeMcp, type FakeTool } from '../testing/fake-mcp-server';
import { McpAuthError, McpUnavailableError, SdkMcpClient, type McpServer } from './mcp-client';

const KEY = 'secret-key-1234567890';

const TOOLS: FakeTool[] = [
  { name: 'echo', description: '原样返回', args: { text: z.string() }, readOnly: true, handle: a => ({ text: String(a.text), structured: { got: a.text } }) },
  { name: 'fail', handle: () => ({ text: '办不了', isError: true }) },
  { name: 'huge', handle: () => ({ text: 'x'.repeat(200_000) }) },
  { name: 'slow', handle: () => new Promise(resolve => setTimeout(() => resolve({ text: 'late' }), 3000)) },
];

let fake: FakeMcp;
const plain: Server[] = [];

beforeAll(async () => { fake = await startFakeMcp({ key: KEY, tools: TOOLS }); });
afterAll(async () => {
  await fake.close();
  for (const s of plain) { s.closeAllConnections(); s.close(); }
});

async function rawServer(handler: Parameters<typeof createServer>[1]): Promise<string> {
  const s = createServer(handler as never);
  plain.push(s);
  await new Promise<void>(r => s.listen(0, '127.0.0.1', r));
  return `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
}

const client = new SdkMcpClient(undefined, { timeoutMs: 1500, maxBytes: 100_000 });
const headers = { 'x-api-key': KEY };

describe.each(['sse', 'http'] as const)('MCP 客户端（%s）', (transport) => {
  const server = (): McpServer => ({ url: transport === 'sse' ? fake.sseUrl : fake.httpUrl, transport, headers });

  it('列出工具：名字、说明、参数格式、是否只读', async () => {
    const tools = await client.listTools(server());
    const echo = tools.find(t => t.name === 'echo')!;
    expect(echo.description).toBe('原样返回');
    expect(echo.readOnly).toBe(true);
    expect(echo.inputSchema).toMatchObject({ type: 'object', properties: { text: { type: 'string' } } });
    expect(tools.find(t => t.name === 'fail')!.readOnly).toBeUndefined();
  });

  it('调工具：返回文字和结构化内容，带上了请求头', async () => {
    fake.seen.length = 0;
    const out = await client.callTool(server(), 'echo', { text: '你好' });
    expect(out).toEqual({ isError: false, text: '你好', structured: { got: '你好' } });
    expect(fake.seen.length).toBeGreaterThan(0);
    expect(fake.seen.every(r => r.headers['x-api-key'] === KEY)).toBe(true);
  });

  it('工具自己报错时 isError 为 true', async () => {
    await expect(client.callTool(server(), 'fail', {})).resolves.toMatchObject({ isError: true, text: '办不了' });
  });

  it('密钥不对抛 McpAuthError，错误里没有密钥', async () => {
    const bad = { ...server(), headers: { 'x-api-key': 'wrong-key-abcdefg' } };
    const err = await client.listTools(bad).then(() => null, (e: unknown) => e);
    expect(err).toBeInstanceOf(McpAuthError);
    expect(String((err as Error).message)).not.toContain('wrong-key');
  });

  it('太大抛 McpUnavailableError', async () => {
    await expect(client.callTool(server(), 'huge', {})).rejects.toBeInstanceOf(McpUnavailableError);
  });

  it('超时抛 McpUnavailableError', async () => {
    await expect(client.callTool(server(), 'slow', {})).rejects.toBeInstanceOf(McpUnavailableError);
  }, 15_000);

  it('对方回 500 抛 McpUnavailableError', async () => {
    const url = await rawServer((_req, res) => { res.writeHead(500).end('boom'); });
    await expect(client.listTools({ url, transport, headers })).rejects.toBeInstanceOf(McpUnavailableError);
  });

  it('格式不对抛 McpUnavailableError', async () => {
    const url = await rawServer((_req, res) => { res.writeHead(200, { 'content-type': 'text/html' }).end('<html>拦截页</html>'); });
    await expect(client.listTools({ url, transport, headers })).rejects.toBeInstanceOf(McpUnavailableError);
  });

  it('连不上抛 McpUnavailableError', async () => {
    await expect(client.listTools({ url: 'http://127.0.0.1:1/x', transport, headers })).rejects.toBeInstanceOf(McpUnavailableError);
  });

  it('不跟着跳转走，密钥不会发到别处', async () => {
    const hits: string[] = [];
    const elsewhere = await rawServer((req, res) => { hits.push(String(req.headers['x-api-key'])); res.writeHead(200).end(); });
    const url = await rawServer((_req, res) => { res.writeHead(307, { location: elsewhere }).end(); });
    await expect(client.listTools({ url, transport, headers })).rejects.toBeInstanceOf(McpUnavailableError);
    expect(hits).toEqual([]);
  });
});

describe('真正发请求的那一层可以替换', () => {
  it('所有请求都走传入的 fetch', async () => {
    const urls: string[] = [];
    const spy: typeof fetch = (input, init) => { urls.push(String(input)); return fetch(input, init); };
    await new SdkMcpClient(spy).listTools({ url: fake.sseUrl, transport: 'sse', headers });
    expect(urls.some(u => u.endsWith('/sse'))).toBe(true);
    expect(urls.some(u => u.includes('/messages'))).toBe(true);
  });

  it('传入的 fetch 抛错（比如地址检查不通过）算连不上', async () => {
    const blocked: typeof fetch = async () => { throw new Error('blocked'); };
    await expect(new SdkMcpClient(blocked).listTools({ url: fake.httpUrl, transport: 'http', headers }))
      .rejects.toBeInstanceOf(McpUnavailableError);
  });
});
