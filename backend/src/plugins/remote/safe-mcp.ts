// 真的 MCP 客户端，请求层换成 safeFetch
import { SdkMcpClient, type McpLimits } from '../mcp/mcp-client';
import type { McpClient, McpResult, McpTool, RemoteServer } from './contracts';
import { createSafeFetch, FETCH_LIMITS, type SafeFetchOptions } from './safe-fetch';

const LIMITS: McpLimits = { timeoutMs: FETCH_LIMITS.timeoutMs, maxBytes: FETCH_LIMITS.responseBytes };

export class SafeMcpClient implements McpClient {
  constructor(private readonly options: SafeFetchOptions = {}) {}

  // 每台服务器的参数密钥不同，一次调用造一个
  private client({ url, query }: RemoteServer): SdkMcpClient {
    const secret = query ? { query, origin: new URL(url).origin } : {};
    return new SdkMcpClient(createSafeFetch({ ...this.options, ...secret }), LIMITS);
  }

  listTools(server: RemoteServer): Promise<McpTool[]> {
    const { query: _query, ...plain } = server;
    return this.client(server).listTools(plain);
  }

  callTool(server: RemoteServer, name: string, args: Record<string, unknown>): Promise<McpResult> {
    const { query: _query, ...plain } = server;
    return this.client(server).callTool(plain, name, args);
  }
}
