// 访问用户填的地址只走这里。MCP 客户端拿它当 fetch 用，换掉默认的请求层
import { lookup as dnsLookup } from 'node:dns/promises';
import { request as httpsRequest } from 'node:https';
import { BlockList, isIP } from 'node:net';
import { Readable } from 'node:stream';

export const FETCH_LIMITS = { timeoutMs: 10_000, responseBytes: 256 * 1024, requestBytes: 32 * 1024 } as const;
const PORTS = ['', '443', '8443'];
const PRIVATE_NAME = /(^|\.)(localhost|local|internal|home\.arpa)\.?$/i;

/** 地址不许访问。message 里只写原因，不带地址、请求头 */
export class UnsafeAddressError extends Error {
  constructor(reason: string) {
    super(`这个地址不能访问：${reason}`);
    this.name = 'UnsafeAddressError';
  }
}

const blockedV4 = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) blockedV4.addSubnet(net, prefix, 'ipv4');

// IPv6 反过来：只放行全球单播，再去掉里面能指回 IPv4 和保留的几段
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
const blockedV6 = new BlockList();
blockedV6.addSubnet('2001::', 23, 'ipv6');
blockedV6.addSubnet('2001:db8::', 32, 'ipv6');
blockedV6.addSubnet('2002::', 16, 'ipv6');

export function isPublicAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) return !blockedV4.check(ip, 'ipv4');
  if (family === 6) return globalV6.check(ip, 'ipv6') && !blockedV6.check(ip, 'ipv6');
  return false;
}

/** 每个请求都过这一道（不解析）；WHATWG URL 会把 2130706433、0x7f.1 这类写法归成点分十进制 */
function checkFetchUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UnsafeAddressError('不是有效的网址');
  }
  if (url.protocol !== 'https:') throw new UnsafeAddressError('只支持 https');
  if (url.username || url.password) throw new UnsafeAddressError('地址里不能带用户名和密码');
  if (!PORTS.includes(url.port)) throw new UnsafeAddressError('端口只能是 443 或 8443');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (PRIVATE_NAME.test(host) || (isIP(host) && !isPublicAddress(host))) throw new UnsafeAddressError('不是公网地址');
  return url;
}

/** 用户填的、存进插件包的地址再严一些：不带问号、井号后面的部分。请求时对方给的地址（旧式 SSE）可以带 */
export function checkRemoteUrl(raw: string): URL {
  const url = checkFetchUrl(raw);
  if (url.search || url.hash) throw new UnsafeAddressError('地址里不能带问号或井号后面的部分，密钥请填在密钥框里');
  return url;
}

export type Resolve = (hostname: string) => Promise<Array<{ address: string; family: number }>>;

export interface SafeFetchOptions {
  resolve?: Resolve;
  request?: typeof httpsRequest;
  timeoutMs?: number;
  /** 写在网址参数里的密钥，只拼给 origin 这一个站 */
  query?: { name: string; value: string };
  origin?: string;
}

export function createSafeFetch(options: SafeFetchOptions = {}): typeof fetch {
  const resolve: Resolve = options.resolve ?? ((host) => dnsLookup(host, { all: true, verbatim: true }));
  const request = options.request ?? httpsRequest;
  const timeoutMs = options.timeoutMs ?? FETCH_LIMITS.timeoutMs;

  return async (input: Parameters<typeof fetch>[0], init: NonNullable<Parameters<typeof fetch>[1]> = {}) => {
    const url = checkFetchUrl(input instanceof Request ? input.url : String(input));
    if (options.query && url.origin === options.origin) url.searchParams.set(options.query.name, options.query.value);
    const body = init.body == null ? undefined : Buffer.from(init.body as string);
    if (body && body.length > FETCH_LIMITS.requestBytes) throw new UnsafeAddressError('发出的内容太大');
    const signal = AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(init.signal ? [init.signal] : [])]);
    const aborted = new Promise<never>((_, reject) => {
      if (signal.aborted) reject(signal.reason);
      else signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
    aborted.catch(() => {});

    const host = url.hostname.replace(/^\[|\]$/g, '');
    const addresses = isIP(host) ? [{ address: host, family: isIP(host) }] : await Promise.race([resolve(host), aborted]);
    if (addresses.length === 0 || !addresses.every((a) => isPublicAddress(a.address))) {
      throw new UnsafeAddressError('不是公网地址');
    }
    const [pinned] = addresses;

    const headers = Object.fromEntries(new Headers(init.headers));
    if (body) headers['content-length'] = String(body.length);

    const res = await Promise.race([
      new Promise<import('node:http').IncomingMessage>((done, fail) => {
        const req = request(url, {
          method: init.method ?? 'GET',
          headers,
          agent: false, // 不复用连接：每次都按这次解析的结果连
          signal,
          // 连的就是刚才检查过的地址，两次解析之间变了也没用
          lookup: (_host: string, opts: { all?: boolean }, cb: (...args: any[]) => void) =>
            opts?.all ? cb(null, [pinned]) : cb(null, pinned.address, pinned.family),
        }, done);
        req.on('error', fail);
        req.end(body);
      }),
      aborted,
    ]);

    const status = res.statusCode ?? 0;
    if (status >= 300 && status < 400) {
      res.destroy();
      throw new UnsafeAddressError('对方返回了跳转，不跟随');
    }

    let size = 0;
    const limited = Readable.from((async function* () {
      for await (const chunk of res) {
        size += (chunk as Buffer).length;
        if (size > FETCH_LIMITS.responseBytes) throw new Error('返回的内容太大');
        yield chunk;
      }
    })());
    signal.addEventListener('abort', () => limited.destroy(new Error('超时')), { once: true });

    const responseHeaders = new Headers();
    for (const [key, value] of Object.entries(res.headers)) {
      for (const v of Array.isArray(value) ? value : [value]) if (v !== undefined) responseHeaders.append(key, v);
    }
    const empty = [101, 204, 205, 304].includes(status);
    if (empty) res.resume();
    return new Response(empty ? null : (Readable.toWeb(limited) as ReadableStream), { status, headers: responseHeaders });
  };
}
