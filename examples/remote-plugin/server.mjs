// 能接进「我的秘书」的最小服务：MCP 的 Streamable HTTP 传输，不依赖任何库，Node 18 以上直接跑。
//   API_KEY=换成一串随机字符 node server.mjs
// 对外必须是公网 https 地址，前面放一个反向代理或隧道。
import { createServer } from 'node:http';

const API_KEY = process.env.API_KEY; // 不设就是不用密钥
const PORT = Number(process.env.PORT ?? 8787);
const notes = ['周会纪要：下周发版', '读书笔记：《原则》第三章'];

const tools = [
  {
    name: 'search_notes',
    description: '按关键词找笔记',
    inputSchema: { type: 'object', properties: { query: { type: 'string', description: '关键词' } }, required: ['query'] },
    annotations: { readOnlyHint: true }, // 只读一定要标上，不标会按「会改数据」处理
  },
  {
    name: 'add_note',
    description: '新建一条笔记',
    inputSchema: { type: 'object', properties: { text: { type: 'string', description: '笔记内容' } }, required: ['text'] },
  },
];

function callTool(name, args = {}) {
  if (name === 'search_notes') {
    const found = notes.filter((n) => n.includes(String(args.query ?? '')));
    return { text: found.length ? found.join('\n') : '没有找到' };
  }
  if (name === 'add_note' && args.text) {
    notes.push(String(args.text));
    return { text: '记好了' };
  }
  return { text: '不认识的功能或缺参数', isError: true };
}

function handle({ method, params }) {
  if (method === 'initialize') {
    return { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'notes-example', version: '1.0.0' } };
  }
  if (method === 'tools/list') return { tools };
  if (method === 'tools/call') {
    const { text, isError = false } = callTool(params.name, params.arguments);
    return { content: [{ type: 'text', text }], isError };
  }
  if (method === 'ping') return {};
  return undefined;
}

createServer((req, res) => {
  if (API_KEY && req.headers.authorization !== `Bearer ${API_KEY}`) return res.writeHead(401).end();
  if (req.method !== 'POST') return res.writeHead(405, { allow: 'POST' }).end();
  let body = '';
  req.on('data', (chunk) => {
    body += chunk;
    if (body.length > 64 * 1024) req.destroy();
  });
  req.on('end', () => {
    let message;
    try {
      message = JSON.parse(body);
    } catch {
      return res.writeHead(400).end();
    }
    if (message.id === undefined) return res.writeHead(202).end(); // 通知不用回内容
    const result = handle(message);
    const reply = result === undefined ? { error: { code: -32601, message: 'method not found' } } : { result };
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id: message.id, ...reply }));
  });
}).listen(PORT, () => console.log(`http://localhost:${PORT}/`));
