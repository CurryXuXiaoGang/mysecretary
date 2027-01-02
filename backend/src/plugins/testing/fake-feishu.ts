// 假飞书：一键建应用、设备码授权、令牌、撤销、多维表格。只听 127.0.0.1，零依赖。
// 测试里：const fake = await startFakeFeishu(); fake.next.app = 'ok';
// 走查时：node backend/src/plugins/testing/fake-feishu.ts 8900
//   后端配置 feishu.base_url 和 feishu.accounts_url 都指到 http://127.0.0.1:8900
//   curl -X POST http://127.0.0.1:8900/_fake -d '{"app":"ok"}'   让第 1 步通过（"auth":"ok" 让第 2 步通过）
//   curl http://127.0.0.1:8900/_fake                             看现在的设置和收到过的请求
// 给出的链接是 feishu.cn 的样子（两端只认这个域名），点开没有用，靠上面的 curl 代替“在飞书里点确认”。
import { createServer, type IncomingMessage } from 'node:http';

export type FakeOutcome =
  | 'ok' | 'pending' | 'slow_down' | 'denied' | 'expired' | 'lark' | 'down'
  | '21001_code' | '21001_oauth' | '21001_object'
  | 'approval' | 'gone' | 'no_scope' | 'no_refresh' | 'revoked' | 'no_renew' | 'strange';

export interface FakeNext {
  /** 建多维表格的请求故意慢这么多毫秒 */
  baseDelayMs?: number;
  /** 第 1、2 步轮询的回答故意慢这么多毫秒 */
  pollDelayMs?: number;
  begin: FakeOutcome; // 建应用的开始请求
  app: FakeOutcome; // 第 1 步轮询
  deviceAuth: FakeOutcome; // 要第 2 步链接
  auth: FakeOutcome; // 第 2 步轮询
  refresh: FakeOutcome;
  revoke: FakeOutcome;
  bitable: FakeOutcome;
}

export interface FakeCall { method: string; path: string; form: Record<string, string>; body: unknown; auth: string }

const DEFAULTS: FakeNext = { begin: 'ok', app: 'pending', deviceAuth: 'ok', auth: 'pending', refresh: 'ok', revoke: 'ok', bitable: 'ok' };

/** 错误说明里故意带上密钥和链接，检查后端会不会原样记进日志或返回 */
const LEAK = 'FAKELEAK see https://open.feishu.cn/x?secret=FAKELEAK';

function failure(outcome: FakeOutcome): [number, unknown] | null {
  switch (outcome) {
    case '21001_code': return [400, { code: 21001, msg: `Access denied due to platform policy. ${LEAK}` }];
    case '21001_oauth': return [400, { error: 'access_denied', code: 21001, error_description: `requested scope is blocked by data security policy ${LEAK}` }];
    case '21001_object': return [400, { error: { code: 21001, message: `Access denied due to platform policy ${LEAK}` } }];
    case 'pending': return [400, { error: 'authorization_pending' }];
    case 'slow_down': return [400, { error: 'slow_down' }];
    case 'denied': return [400, { error: 'access_denied' }];
    case 'expired': return [400, { error: 'expired_token' }];
    case 'approval': return [400, { code: 20010, msg: `The user does not have permission to use this app. ${LEAK}` }];
    case 'gone': return [400, { code: 20048, msg: `The specified app does not exist. ${LEAK}` }];
    case 'revoked': return [400, { code: 20064, error: 'invalid_grant', msg: `The refresh token has been revoked. ${LEAK}` }];
    case 'no_renew': return [400, { code: 20074, error: 'invalid_request', msg: LEAK }];
    case 'strange': return [400, { code: 12345, error: 'weird_thing', msg: LEAK }];
    case 'down': return [502, { msg: `bad gateway ${LEAK}` }];
    default: return null;
  }
}

export async function startFakeFeishu(port = 0) {
  const next: FakeNext = { ...DEFAULTS };
  const calls: FakeCall[] = [];
  const issued: string[] = []; // 发出去过的全部密钥和令牌
  const tables = new Map<string, Array<{ table_id: string; name: string }>>();
  const bases = new Map<string, Array<{ record_id: string; fields: Record<string, unknown> }>>();
  let seq = 0;
  const make = (prefix: string) => {
    const value = `${prefix}FAKELEAK${String(++seq).padStart(6, '0')}`;
    issued.push(value);
    return value;
  };
  const tokens = () => ({
    access_token: make('u-'),
    ...(next.auth === 'no_refresh' ? {} : { refresh_token: make('ur-'), refresh_token_expires_in: 604800 }),
    expires_in: 7200,
    scope: next.auth === 'no_scope' ? 'offline_access auth:user.id:read' : 'bitable:app offline_access auth:user.id:read',
  });

  const route = (method: string, path: string, form: Record<string, string>, body: any): [number, unknown] => {
    if (path === '/oauth/v1/app/registration') {
      if (form.action === 'begin') {
        const failed = failure(next.begin);
        if (failed) return failed;
        return [200, { device_code: make('dc-'), user_code: 'FAKE-0001', verification_uri_complete: `https://open.feishu.cn/page/launcher?user_code=FAKE-${++seq}`, expire_in: 3600, interval: 5 }];
      }
      if (next.app === 'lark') return [200, { user_info: { open_id: make('ou_'), tenant_brand: 'lark' } }];
      return failure(next.app) ?? [200, { client_id: make('cli_'), client_secret: make('sec-'), user_info: { open_id: make('ou_'), tenant_brand: 'feishu' } }];
    }
    if (path === '/oauth/v1/device_authorization') {
      return failure(next.deviceAuth) ?? [200, { device_code: make('dc-'), user_code: 'FAKE-0002', verification_uri_complete: `https://accounts.feishu.cn/oauth/v1/device/verify?flow_id=f${++seq}`, expires_in: 600, interval: 5 }];
    }
    if (path === '/oauth/v3/token') {
      const outcome = form.grant_type === 'refresh_token' ? next.refresh : next.auth;
      return failure(outcome) ?? [200, tokens()];
    }
    // 老连接用的接口
    if (path === '/open-apis/authen/v2/oauth/token') return failure(next.refresh) ?? [200, { code: 0, ...tokens() }];
    if (path === '/oauth/v1/revoke') return failure(next.revoke) ?? [200, {}];
    if (path.startsWith('/open-apis/bitable/v1/apps')) {
      const failed = failure(next.bitable);
      if (failed) return failed;
      if (path === '/open-apis/bitable/v1/apps') {
        const token = make('bas');
        bases.set(token, []);
        return [200, { code: 0, data: { app: { app_token: token, default_table_id: make('tbl'), url: `https://fake.feishu.cn/base/${token}` } } }];
      }
      const records = bases.get(path.split('/')[5]);
      if (!records) return [403, { code: 91403, msg: 'Forbidden' }];
      if (path.endsWith('/tables')) {
        const appToken = path.split('/')[5];
        const list = tables.get(appToken) ?? [];
        tables.set(appToken, list);
        if (method === 'GET') return [200, { code: 0, data: { items: list } }];
        const table = { table_id: make('tbl'), name: body.table.name as string };
        list.push(table);
        return [200, { code: 0, data: { table_id: table.table_id } }];
      }
      if (path.endsWith('/records')) {
        const record = { record_id: make('rec'), fields: body.fields };
        records.unshift(record);
        return [200, { code: 0, data: { record } }];
      }
      if (path.endsWith('/records/search')) {
        const word = body.filter?.conditions?.[0]?.value?.[0];
        return [200, { code: 0, data: { items: word ? records.filter((r) => JSON.stringify(r.fields).includes(word)) : records } }];
      }
      return [200, { code: 0, data: {} }];
    }
    return [404, { code: 404, msg: 'not found' }];
  };

  const read = (req: IncomingMessage) => new Promise<string>((resolve) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => resolve(raw));
  });

  const server = createServer(async (req, res) => {
    const raw = await read(req);
    const path = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
    let status = 200;
    let json: unknown;
    if (path === '/_fake') {
      if (req.method === 'POST') Object.assign(next, JSON.parse(raw || '{}'));
      json = { next, calls: calls.map((c) => `${c.method} ${c.path} ${c.form.action ?? c.form.grant_type ?? ''}`.trim()) };
    } else {
      const isForm = (req.headers['content-type'] ?? '').includes('x-www-form-urlencoded');
      const form = isForm ? Object.fromEntries(new URLSearchParams(raw)) : {};
      const body = !isForm && raw ? JSON.parse(raw) : undefined;
      calls.push({ method: req.method ?? '', path, form, body, auth: req.headers.authorization ?? '' });
      const delay = req.method === 'POST' && path === '/open-apis/bitable/v1/apps' ? next.baseDelayMs
        : form.action === 'poll' || form.grant_type?.endsWith('device_code') ? next.pollDelayMs : 0;
      [status, json] = route(req.method ?? '', path, form, body);
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    }
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(json));
  });
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  const address = server.address() as { port: number };

  return {
    url: `http://127.0.0.1:${address.port}`,
    next,
    calls,
    issued,
    renameTables(name: string) {
      for (const list of tables.values()) for (const table of list) table.name = name;
    },
    reset() {
      Object.assign(next, DEFAULTS, { baseDelayMs: 0, pollDelayMs: 0 });
      calls.length = 0;
    },
    close: () => new Promise<void>((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    }),
  };
}

if (process.argv[1]?.endsWith('fake-feishu.ts')) {
  void startFakeFeishu(Number(process.argv[2] ?? 8900)).then((fake) => console.log(`假飞书在 ${fake.url}`));
}
