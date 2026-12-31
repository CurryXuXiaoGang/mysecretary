// 给开发者的最小例子：真的起起来，用线上同一套客户端列功能、调用
import { spawn, type ChildProcess } from 'node:child_process';
import { request as httpRequest } from 'node:http';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SafeMcpClient } from './safe-mcp';

const PORT = 18000 + (process.pid % 1000);
let child: ChildProcess;

beforeAll(async () => {
  child = spawn(process.execPath, [join(__dirname, '../../../../examples/remote-plugin/server.mjs')], {
    env: { ...process.env, PORT: String(PORT), API_KEY: 'example-key' },
  });
  await new Promise<void>((done) => child.stdout!.once('data', () => done()));
}, 20_000);
afterAll(() => { child?.kill(); });

// 例子跑在本机，解析结果当成公网地址
const client = new SafeMcpClient({
  resolve: async () => [{ address: '93.184.216.34', family: 4 }],
  request: ((url: URL, options: Record<string, unknown>, cb: never) => {
    const { lookup: _lookup, ...rest } = options;
    return httpRequest({ ...rest, host: '127.0.0.1', port: PORT, path: url.pathname }, cb);
  }) as never,
});
const server = { url: 'https://example.com/', transport: 'http' as const, headers: { authorization: 'Bearer example-key' } };

describe('examples/remote-plugin', () => {
  it('能列功能，只读的标出来了', async () => {
    const tools = await client.listTools(server);
    expect(tools.map((t) => [t.name, t.readOnly])).toEqual([['search_notes', true], ['add_note', undefined]]);
  });
  it('能调用', async () => {
    expect((await client.callTool(server, 'search_notes', { query: '周会' })).text).toContain('周会纪要');
  });
  it('密钥不对', async () => {
    await expect(client.listTools({ ...server, headers: { authorization: 'Bearer nope-nope' } })).rejects.toMatchObject({ name: 'McpAuthError' });
  });
});
