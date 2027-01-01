// 连外面的 MCP 服务。协议用官方 SDK，这里只管：超时、大小上限、不跟跳转、把失败归成两类。
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js';

export interface McpServer { url: string; transport: 'sse' | 'http'; headers?: Record<string, string> }
export interface McpTool { name: string; description: string; inputSchema: Record<string, unknown>; readOnly?: boolean }
export interface McpResult { isError: boolean; text: string; structured?: unknown }
export interface McpClient {
  listTools(server: McpServer): Promise<McpTool[]>;
  callTool(server: McpServer, name: string, args: Record<string, unknown>): Promise<McpResult>;
}

/** 一条连接上的操作 */
export interface McpSession {
  listTools(): Promise<McpTool[]>;
  callTool(name: string, args: Record<string, unknown>): Promise<McpResult>;
}
export interface McpSessionClient extends McpClient {
  /** 一条连接里做几件事，共用一个总时限。run 里抛的错会变成 McpUnavailableError，要区分就在外面记 */
  withSession<T>(server: McpServer, run: (session: McpSession) => Promise<T>): Promise<T>;
}

// 两种错误的说明都是固定文字：对方回的原文、请求头里的密钥都不带出来，所以可以直接进日志
/** 对方明确说密钥不对（401、403） */
export class McpAuthError extends Error {
  constructor() { super('MCP 服务拒绝了密钥'); this.name = 'McpAuthError'; }
}

/** 连不上、超时、太大、格式不对 */
export class McpUnavailableError extends Error {
  /** rejected：对方用协议里的错误回了话（不认这个工具、参数不对等） */
  constructor(readonly reason: 'timeout' | 'too_large' | 'http' | 'protocol' | 'rejected', status?: number) {
    super(`MCP 服务用不了：${reason}${status ? ` ${status}` : ''}`);
    this.name = 'McpUnavailableError';
  }
}

export interface McpLimits { timeoutMs: number; maxBytes: number }

const DEFAULT_LIMITS: McpLimits = { timeoutMs: 20_000, maxBytes: 1024 * 1024 };
const MAX_TOOL_PAGES = 10;

export class SdkMcpClient implements McpSessionClient {
  /**
   * @param fetchImpl 真正发请求的那一层。要对地址做检查（比如用户自己填的服务地址）就换掉它：抛错即算连不上
   */
  constructor(
    private readonly fetchImpl: typeof fetch = (input, init) => fetch(input, init),
    private readonly limits: McpLimits = DEFAULT_LIMITS,
  ) {}

  listTools(server: McpServer): Promise<McpTool[]> {
    return this.withSession(server, session => session.listTools());
  }

  callTool(server: McpServer, name: string, args: Record<string, unknown>): Promise<McpResult> {
    return this.withSession(server, session => session.callTool(name, args));
  }

  withSession<T>(server: McpServer, run: (session: McpSession) => Promise<T>): Promise<T> {
    return this.session(server, (client, options, cause) => {
      // 单个调用抛出来的也是归好类的：run 里要按种类记日志
      const named = <R>(work: Promise<R>): Promise<R> => work.catch((err: unknown) => { throw cause(err); });
      return run({
        listTools: () => named(this.listOn(client, options)),
        callTool: (name, args) => named(this.callOn(client, options, name, args)),
      });
    });
  }

  private async listOn(client: Client, options: { timeout: number }): Promise<McpTool[]> {
    const tools: McpTool[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_TOOL_PAGES; page++) {
      const result = await client.listTools(cursor ? { cursor } : {}, options);
      for (const t of result.tools) {
        const readOnly = t.annotations?.readOnlyHint;
        tools.push({
          name: t.name,
          description: t.description ?? '',
          inputSchema: t.inputSchema as Record<string, unknown>,
          ...(readOnly === undefined ? {} : { readOnly }),
        });
      }
      cursor = result.nextCursor;
      if (!cursor) break;
    }
    return tools;
  }

  private async callOn(
    client: Client, options: { timeout: number }, name: string, args: Record<string, unknown>,
  ): Promise<McpResult> {
    const result = await client.callTool({ name, arguments: args }, undefined, options);
    const content = (result.content ?? []) as Array<{ type: string; text?: string }>;
    return {
      isError: result.isError === true,
      text: content.filter(c => c.type === 'text').map(c => c.text ?? '').join('\n'),
      ...(result.structuredContent === undefined ? {} : { structured: result.structuredContent }),
    };
  }

  // 一次调用连一次、用完就断：不留长连接，密钥不在内存里多待
  private async session<T>(
    server: McpServer,
    run: (client: Client, options: { timeout: number }, cause: (err: unknown) => Error) => Promise<T>,
  ): Promise<T> {
    const abort = new AbortController();
    let failure: McpAuthError | McpUnavailableError | undefined;
    let fail!: (err: McpAuthError | McpUnavailableError) => void;
    // 旧式 SSE 的读取流出错后会自己重连、请求干等到超时，所以能当场认定的失败从这里直接结束
    const failed = new Promise<never>((_, reject) => {
      fail = (err) => { failure ??= err; reject(failure); };
    });
    failed.catch(() => {});

    let received = 0;
    const guarded = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const signal = init?.signal ? AbortSignal.any([init.signal, abort.signal]) : abort.signal;
      // 不跟跳转：请求头里有密钥，不能发到别的地址去
      const res = await this.fetchImpl(input, { ...init, redirect: 'manual', signal });
      if (res.status === 401 || res.status === 403) fail(new McpAuthError());
      else if (res.status >= 300 && res.status < 400) fail(new McpUnavailableError('http', res.status));
      // 405 是新式 HTTP 服务对"开一条推送流"的正常回答
      else if (res.status >= 400 && res.status !== 405) fail(new McpUnavailableError('http', res.status));
      if (!res.body) return res;
      const counted = res.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
        transform: (chunk, controller) => {
          received += chunk.byteLength;
          if (received > this.limits.maxBytes) {
            const err = new McpUnavailableError('too_large');
            fail(err);
            controller.error(err);
            return;
          }
          controller.enqueue(chunk);
        },
      }));
      return new Response(counted, { status: res.status, statusText: res.statusText, headers: res.headers });
    }) as typeof fetch;

    const client = new Client({ name: 'mysecretary', version: '1.0.0' });
    // 时限到了也走 failed：之后连接被关掉，正在等的调用要能知道原因是超时
    const timer = setTimeout(() => fail(new McpUnavailableError('timeout')), this.limits.timeoutMs);
    const cause = (err: unknown): Error => {
      if (failure) return failure;
      if (err instanceof McpUnavailableError) return err;
      if (err instanceof McpError) {
        if (err.code === ErrorCode.RequestTimeout) return new McpUnavailableError('timeout');
        if (err.code !== ErrorCode.ConnectionClosed) return new McpUnavailableError('rejected');
      }
      return new McpUnavailableError('protocol');
    };

    const work = (async () => {
      const url = new URL(server.url);
      const options = { requestInit: { headers: server.headers ?? {} }, fetch: guarded };
      const transport = server.transport === 'sse'
        ? new SSEClientTransport(url, options)
        : new StreamableHTTPClientTransport(url, options);
      const request = { timeout: this.limits.timeoutMs };
      await client.connect(transport, request);
      return run(client, request, cause);
    })();
    work.catch(() => {});

    try {
      return await Promise.race([work, failed]);
    } catch (err) {
      throw cause(err);
    } finally {
      clearTimeout(timer);
      await client.close().catch(() => {});
      abort.abort();
    }
  }
}
