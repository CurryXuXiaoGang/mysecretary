// MCP 客户端来自笔记那个变更，「填密钥」和插件包接口在各自的文件里；这里只补外部服务插件多出来的部分
import type { McpClient as BaseClient, McpResult, McpServer, McpTool } from '../mcp/mcp-client';

export { McpAuthError, McpUnavailableError, type McpResult, type McpTool } from '../mcp/mcp-client';

/** query：写在网址参数里的密钥，只在发请求那一层拼上去，url、插件包和报错里都没有 */
export interface RemoteServer extends McpServer { query?: { name: string; value: string } }

export interface McpClient extends BaseClient {
  listTools(server: RemoteServer): Promise<McpTool[]>;
  callTool(server: RemoteServer, name: string, args: Record<string, unknown>): Promise<McpResult>;
}

export const MCP_CLIENT = Symbol('REMOTE_MCP_CLIENT');
