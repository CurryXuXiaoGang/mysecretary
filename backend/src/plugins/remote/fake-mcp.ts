// 测试用的假 MCP 客户端
import type { McpClient, McpResult, McpTool, RemoteServer as McpServer } from './contracts';

export class FakeMcp implements McpClient {
  calls: Array<{ server: McpServer; name: string; args: Record<string, unknown> }> = [];
  tools: McpTool[] = [];
  result: McpResult = { isError: false, text: '找到 2 条' };
  fail: Error | null = null;

  async listTools(): Promise<McpTool[]> {
    if (this.fail) throw this.fail;
    return this.tools;
  }

  async callTool(server: McpServer, name: string, args: Record<string, unknown>): Promise<McpResult> {
    this.calls.push({ server, name, args });
    return this.result;
  }
}
