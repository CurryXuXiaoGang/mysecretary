// 和笔记、市场两个变更约定的接口（任务 1、2、3 之间的初稿，一字不改地声明一份）。
// 那两个变更合进来后，这个文件换成从它们的文件里引用
import type { Localized, PluginProvider, PluginUserContext } from '../plugin.types';

export interface McpServer { url: string; transport: 'sse' | 'http'; headers?: Record<string, string> }
export interface McpTool { name: string; description: string; inputSchema: Record<string, unknown>; readOnly?: boolean }
export interface McpResult { isError: boolean; text: string; structured?: unknown }
export interface McpClient {
  listTools(server: McpServer): Promise<McpTool[]>;
  callTool(server: McpServer, name: string, args: Record<string, unknown>): Promise<McpResult>;
}
export class McpAuthError extends Error { constructor() { super('密钥不对'); this.name = 'McpAuthError'; } }
export class McpUnavailableError extends Error { constructor() { super('连不上'); this.name = 'McpUnavailableError'; } }
export const MCP_CLIENT = Symbol('MCP_CLIENT');

export interface KeyConnector {
  kind: 'key';
  guide: { url: string; steps: Localized[]; label: Localized };
  verify(ctx: PluginUserContext, key: string): Promise<void>;
}

export interface PackageKind<P = unknown> {
  readonly kind: 'recipe' | 'remote';
  parse(raw: unknown): P;
  toProvider(id: string, pkg: P): PluginProvider;
  reviewFacts(pkg: P): { label: Localized; text: string }[];
}
