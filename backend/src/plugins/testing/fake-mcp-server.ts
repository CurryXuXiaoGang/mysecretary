// 测试用的假 MCP 服务：旧式 SSE 和新式 Streamable HTTP 各一个入口，用官方 SDK 的服务端实现协议。
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { McpServer as SdkServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';

export interface FakeTool {
  name: string;
  description?: string;
  args?: z.ZodRawShape;
  readOnly?: boolean;
  /** key 是这条连接带的密钥：要按账户分开存数据时用 */
  handle(args: Record<string, unknown>, key?: string): { text?: string; structured?: Record<string, unknown>; isError?: boolean } | Promise<{ text?: string; structured?: Record<string, unknown>; isError?: boolean }>;
}

export interface FakeMcp {
  sseUrl: string;
  httpUrl: string;
  /** 只接受这个密钥（x-api-key），别的回 401；null 表示不检查 */
  key: string | null;
  tools: FakeTool[];
  /** 收到的请求头，按顺序 */
  seen: Array<{ method: string; url: string; headers: IncomingMessage['headers'] }>;
  close(): Promise<void>;
}

function buildServer(fake: FakeMcp, key?: string): SdkServer {
  const server = new SdkServer({ name: 'fake', version: '1.0.0' });
  for (const tool of fake.tools) {
    server.registerTool(
      tool.name,
      {
        description: tool.description ?? tool.name,
        inputSchema: tool.args ?? {},
        ...(tool.readOnly === undefined ? {} : { annotations: { readOnlyHint: tool.readOnly } }),
      },
      (async (args: Record<string, unknown>) => {
        const out = await tool.handle(args, key);
        return {
          content: [{ type: 'text' as const, text: out.text ?? '' }],
          ...(out.structured ? { structuredContent: out.structured } : {}),
          ...(out.isError ? { isError: true } : {}),
        };
      }) as never,
    );
  }
  return server;
}

export async function startFakeMcp(options: { key?: string | null; tools?: FakeTool[] } = {}): Promise<FakeMcp> {
  const sessions = new Map<string, SSEServerTransport>();
  const fake: FakeMcp = {
    sseUrl: '', httpUrl: '',
    key: options.key === undefined ? null : options.key,
    tools: options.tools ?? [],
    seen: [],
    close: async () => {},
  };
  const http = createServer((req: IncomingMessage, res: ServerResponse) => {
    void (async () => {
      const url = new URL(req.url ?? '/', 'http://localhost');
      fake.seen.push({ method: req.method ?? '', url: url.pathname, headers: req.headers });
      if (fake.key !== null && req.headers['x-api-key'] !== fake.key) {
        res.writeHead(401, { 'content-type': 'application/json' }).end('{"desc":"invalid key"}');
        return;
      }
      if (url.pathname === '/sse' && req.method === 'GET') {
        const transport = new SSEServerTransport('/messages', res);
        sessions.set(transport.sessionId, transport);
        res.on('close', () => sessions.delete(transport.sessionId));
        await buildServer(fake, req.headers['x-api-key'] as string | undefined).connect(transport);
        return;
      }
      if (url.pathname === '/messages' && req.method === 'POST') {
        await sessions.get(url.searchParams.get('sessionId') ?? '')?.handlePostMessage(req, res);
        return;
      }
      if (url.pathname === '/mcp') {
        if (req.method !== 'POST') { res.writeHead(405).end(); return; }
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
        await buildServer(fake, req.headers['x-api-key'] as string | undefined).connect(transport);
        await transport.handleRequest(req, res);
        return;
      }
      res.writeHead(404).end();
    })().catch(() => { if (!res.headersSent) res.writeHead(500); res.end(); });
  });
  await new Promise<void>(resolve => http.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  fake.sseUrl = `${base}/sse`;
  fake.httpUrl = `${base}/mcp`;
  fake.close = async () => {
    http.closeAllConnections();
    await new Promise<void>(resolve => http.close(() => resolve()));
  };
  return fake;
}

