// 协调会话提的四处改动、真的 MCP 客户端、市场的可选方法
import { createServer, type Server } from 'node:http';
import { request as httpRequest } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { SafeMcpClient } from './safe-mcp';
import { effectiveReadOnly, findSecretInPath, parseRemotePackage, RemotePackageError, sameEndpoint } from './remote-package';
import { pkg, tool } from './remote-package.spec';
import { RemoteKind } from './remote-kind';
import { RemoteProvider } from './remote.provider';
import { checkRemoteUrl } from './safe-fetch';

const reasonOf = (raw: unknown): string => {
  try {
    parseRemotePackage(raw);
    return 'ok';
  } catch (err) {
    return (err as RemotePackageError).reason;
  }
};
const unmarked = (over: object = {}) => ({ name: 'open_note', description: '打开一篇', inputSchema: { type: 'object', properties: {} }, ...over });

const newKind = () => new RemoteKind({
  installedProvider: (id: string, p: never) => new RemoteProvider(id, p, {} as never),
} as never, undefined as never);

describe('对方没标只读的功能，用户可以标成只是查', () => {
  it('没标的：用户标了算只读，没标算会改数据', () => {
    expect(effectiveReadOnly(unmarked())).toBe(false);
    expect(effectiveReadOnly(unmarked({ markedReadOnly: true }))).toBe(true);
    expect(effectiveReadOnly(tool())).toBe(true);
  });
  it('对方明确说会改数据的，不让标', () => {
    expect(reasonOf(pkg({ tools: [unmarked({ readOnly: false, markedReadOnly: true })] }))).toBe('mark');
  });
  it('审核材料看得到是用户标的', () => {
    const facts = newKind().reviewFacts(parseRemotePackage(pkg({ tools: [unmarked({ markedReadOnly: true })] })));
    expect(JSON.stringify(facts)).toContain('用户标成只查');
  });
});

describe('密钥写在网址参数里', () => {
  it('地址里带问号的整条网址被拒，原因单独说', () => {
    expect(reasonOf(pkg({ url: 'https://mcp.amap.com/mcp?key=abc' }))).toBe('query');
  });
  it('参数名合格才行', () => {
    expect(reasonOf(pkg({ auth: { type: 'query', param: 'ak' } }))).toBe('ok');
    expect(reasonOf(pkg({ auth: { type: 'query', param: 'a&b' } }))).not.toBe('ok');
  });
});

describe('路径里像密钥的不让接', () => {
  it.each([
    'https://mcp.zapier.com/api/mcp/s/NDk2YjM4ZjEtNzQ0Mi00Zjc5/mcp',
    'https://a.example.com/s/550e8400-e29b-41d4-a716-446655440000/mcp',
    'https://a.example.com/t/deadbeefdeadbeef01/mcp',
    'https://a.example.com/k/abc123def456ghi789jkl012',
    'https://a.example.com/sk-proj_Ab3dEf6hIj9lMn2pQr5t/mcp',
  ])('拒绝 %s', (url) => {
    expect(findSecretInPath(new URL(url).pathname)).toBe(true);
    expect(reasonOf(pkg({ url }))).toBe('pathkey');
  });
  it.each([
    'https://a.example.com/mcp', 'https://a.example.com/api/v2/mcp/streamable-http', 'https://a.example.com/my-notes-service-2/mcp',
    'https://a.example.com/model-context-protocol/sse',
  ])('放行 %s', (url) => expect(reasonOf(pkg({ url }))).toBe('ok'));
});

describe('市场的可选方法', () => {
  const kind = newKind();
  const v1 = parseRemotePackage(pkg());
  it('新版地址、密钥方式必须和旧版一模一样', () => {
    expect(() => kind.checkUpgrade(v1, parseRemotePackage(pkg({ name: '改了名' })))).not.toThrow();
    for (const over of [{ url: 'https://notes.example.org/mcp' }, { url: 'https://notes.example.com/mcp2' }, { auth: { type: 'query', param: 'k' } }]) {
      expect(() => kind.checkUpgrade(v1, parseRemotePackage(pkg(over)))).toThrow();
    }
    expect(sameEndpoint(v1, v1)).toBe(true);
  });
  it('下架：只留名字和图标，没有对方的说明，也不再访问对方', async () => {
    const retired = kind.parse(kind.retire(v1));
    expect(JSON.stringify(retired)).not.toContain('按关键词找笔记');
    expect(retired).toMatchObject({ name: '我的笔记', glyph: '记', retired: true });
    const provider = kind.toProvider('r-x', retired);
    expect(provider.capabilities).toEqual([]);
    const page = await provider.getPage({ userId: 'u', timezone: 'Asia/Shanghai', language: 'zh', now: new Date() }, 'home');
    expect(JSON.stringify(page)).toContain('下架');
  });
});

describe('真的 MCP 客户端走地址检查', () => {
  let server: Server | undefined;
  afterEach(() => { server?.closeAllConnections(); server?.close(); });

  /** 用本机的假服务器顶替：解析结果当成公网地址，实际连到本机 */
  async function clientFor(handler: Parameters<typeof createServer>[1], seen: string[]) {
    server = createServer(handler);
    await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done));
    const { port } = server.address() as { port: number };
    return new SafeMcpClient({
      resolve: async () => [{ address: '93.184.216.34', family: 4 }],
      request: ((url: URL, options: any, cb: any) => {
        seen.push(url.pathname + url.search);
        const { lookup: _lookup, ...rest } = options;
        return httpRequest({ ...rest, host: '127.0.0.1', port, path: url.pathname + url.search }, cb);
      }) as never,
    });
  }

  const reply = (message: any) => {
    if (message.method === 'initialize') {
      return { protocolVersion: message.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 's', version: '1' } };
    }
    if (message.method === 'tools/list') {
      return { tools: [{ name: 'find', description: 'd', inputSchema: { type: 'object', properties: {} } }] };
    }
    return { content: [{ type: 'text', text: '好' }] };
  };
  const body = (req: NodeJS.ReadableStream) => new Promise<any>((done) => {
    let text = '';
    req.on('data', (c) => (text += c));
    req.on('end', () => done(JSON.parse(text)));
  });

  it('旧式 SSE：流一直开着也能边收边用；地址参数里的密钥发请求时才拼上', async () => {
    const seen: string[] = [];
    let stream: import('node:http').ServerResponse | undefined;
    const client = await clientFor(async (req, res) => {
      if (req.method === 'GET') {
        stream = res;
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.write('event: endpoint\ndata: /messages?session=1\n\n');
        return;
      }
      const message = await body(req);
      res.writeHead(202).end();
      if (message.id !== undefined) stream!.write(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: message.id, result: reply(message) })}\n\n`);
    }, seen);
    const tools = await client.listTools({ url: 'https://a.example.com/sse', transport: 'sse', query: { name: 'ak', value: 'sk-1' } });
    expect(tools.map((t) => t.name)).toEqual(['find']);
    expect(seen[0]).toBe('/sse?ak=sk-1');
    expect(seen[1]).toBe('/messages?session=1&ak=sk-1');
  });

  it('新式 HTTP：能列、能调；密钥不对报 McpAuthError，报错里没有密钥', async () => {
    const seen: string[] = [];
    const client = await clientFor(async (req, res) => {
      if (req.headers.authorization !== 'Bearer good') return void res.writeHead(401).end();
      if (req.method !== 'POST') return void res.writeHead(405).end();
      const message = await body(req);
      if (message.id === undefined) return void res.writeHead(202).end();
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id: message.id, result: reply(message) }));
    }, seen);
    const at = { url: 'https://a.example.com/mcp', transport: 'http' as const };
    expect((await client.callTool({ ...at, headers: { authorization: 'Bearer good' } }, 'find', {})).text).toBe('好');
    const err = await client.listTools({ ...at, headers: { authorization: 'Bearer sk-bad' } }).catch((e) => e);
    expect(err.name).toBe('McpAuthError');
    expect(String(err)).not.toContain('sk-bad');
  });

  it('对方回 200 加一段不是 MCP 的内容（密钥错时高德、滴滴这样）：按连不上报', async () => {
    const client = await clientFor((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' }).end('{"status":"0","info":"INVALID_USER_KEY"}');
    }, []);
    await expect(client.listTools({ url: 'https://a.example.com/mcp', transport: 'http', query: { name: 'key', value: 'wrong-key' } }))
      .rejects.toMatchObject({ name: 'McpUnavailableError' });
  });

  it('解析到内网的地址连不上', async () => {
    const client = new SafeMcpClient({ resolve: async () => [{ address: '10.0.0.1', family: 4 }] });
    await expect(client.listTools({ url: 'https://a.example.com/mcp', transport: 'http' })).rejects.toThrow('MCP');
    expect(() => checkRemoteUrl('https://a.example.com/mcp?x=1')).toThrow();
  });
});
