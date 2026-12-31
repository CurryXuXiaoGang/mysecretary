import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { checkRemoteUrl, createSafeFetch, isPublicAddress, UnsafeAddressError } from './safe-fetch';

const PUBLIC = { address: '93.184.216.34', family: 4 };

/** 假的 https.request：记下每次的参数，按给定的状态和内容回应 */
function fakeRequest(status = 200, chunks: string[] = ['ok'], headers: Record<string, string> = {}) {
  const calls: Array<{ url: URL; options: any; body: string }> = [];
  const request = vi.fn((url: URL, options: any, onResponse: (res: any) => void) => {
    const call = { url, options, body: '' };
    calls.push(call);
    const req: any = new EventEmitter();
    req.destroy = vi.fn();
    req.end = (body?: Buffer) => {
      call.body = body?.toString() ?? '';
      const res: any = Readable.from(chunks.map((c) => Buffer.from(c)));
      res.statusCode = status;
      res.headers = headers;
      queueMicrotask(() => onResponse(res));
    };
    return req;
  });
  return { request: request as any, calls };
}

describe('isPublicAddress', () => {
  it.each([
    '0.0.0.0', '10.1.2.3', '100.64.0.1', '127.0.0.1', '169.254.169.254', '169.254.170.2', '172.16.0.1', '172.31.255.255',
    '192.0.0.8', '192.168.1.1', '198.18.0.1', '224.0.0.1', '255.255.255.255',
    '::', '::1', 'fe80::1', 'fc00::1', 'fd00:ec2::254', 'ff02::1', '::ffff:10.0.0.1', '::ffff:169.254.169.254',
    '64:ff9b::a00:1', '2002:a00:1::1', '2001::1', '2001:db8::1', 'not-an-ip',
  ])('拦掉 %s', (ip) => expect(isPublicAddress(ip)).toBe(false));

  it.each(['93.184.216.34', '8.8.8.8', '172.32.0.1', '2606:4700::1111'])('放行 %s', (ip) => expect(isPublicAddress(ip)).toBe(true));
});

describe('checkRemoteUrl', () => {
  it.each([
    'http://example.com/mcp', 'ftp://example.com', 'https://user:pw@example.com/', 'https://example.com/mcp?key=abc',
    'https://example.com/#x', 'https://example.com:22/', 'https://localhost/', 'https://a.localhost/', 'https://db.internal/',
    'https://x.local/', 'https://127.0.0.1/', 'https://[::1]/', 'https://2130706433/', 'https://0x7f.1/', 'nonsense',
  ])('拒绝 %s', (url) => expect(() => checkRemoteUrl(url)).toThrow(UnsafeAddressError));

  it('接受公网 https 地址', () => {
    expect(checkRemoteUrl('https://notes.example.com:8443/mcp').hostname).toBe('notes.example.com');
  });
});

describe('createSafeFetch', () => {
  it('解析出内网地址时不建立连接', async () => {
    const { request, calls } = fakeRequest();
    const fetch = createSafeFetch({ resolve: async () => [PUBLIC, { address: '10.0.0.5', family: 4 }], request });
    await expect(fetch('https://evil.example.com/mcp')).rejects.toThrow(UnsafeAddressError);
    expect(calls).toHaveLength(0);
  });

  it('连接固定到检查过的地址，不让网络库自己再解析', async () => {
    const { request, calls } = fakeRequest();
    const fetch = createSafeFetch({ resolve: async () => [PUBLIC], request });
    await (await fetch('https://a.example.com/mcp', { method: 'POST', body: '{"a":1}', headers: { authorization: 'Bearer k' } })).text();
    const { options, body } = calls[0];
    const one = await new Promise((r) => options.lookup('a.example.com', {}, (_e: unknown, a: string, f: number) => r([a, f])));
    const all = await new Promise((r) => options.lookup('a.example.com', { all: true }, (_e: unknown, list: unknown) => r(list)));
    expect(one).toEqual(['93.184.216.34', 4]);
    expect(all).toEqual([PUBLIC]);
    expect(options.agent).toBe(false);
    expect(options.headers.authorization).toBe('Bearer k');
    expect(body).toBe('{"a":1}');
  });

  it('每次请求都重新解析：后来解析到内网就拦下', async () => {
    const { request, calls } = fakeRequest();
    const resolve = vi.fn().mockResolvedValueOnce([PUBLIC]).mockResolvedValue([{ address: '169.254.169.254', family: 4 }]);
    const fetch = createSafeFetch({ resolve, request });
    await (await fetch('https://a.example.com/mcp')).text();
    await expect(fetch('https://a.example.com/mcp')).rejects.toThrow(UnsafeAddressError);
    expect(calls).toHaveLength(1);
  });

  it.each([301, 302, 307, 308])('不跟随 %s 跳转', async (status) => {
    const { request, calls } = fakeRequest(status, [''], { location: 'https://10.0.0.1/' });
    const fetch = createSafeFetch({ resolve: async () => [PUBLIC], request });
    await expect(fetch('https://a.example.com/mcp')).rejects.toThrow(UnsafeAddressError);
    expect(calls).toHaveLength(1);
  });

  it('响应超过上限时读取中断', async () => {
    const { request } = fakeRequest(200, ['x'.repeat(200 * 1024), 'x'.repeat(100 * 1024)]);
    const fetch = createSafeFetch({ resolve: async () => [PUBLIC], request });
    await expect((await fetch('https://a.example.com/mcp')).text()).rejects.toThrow();
  });

  it('请求体太大不发', async () => {
    const { request, calls } = fakeRequest();
    const fetch = createSafeFetch({ resolve: async () => [PUBLIC], request });
    await expect(fetch('https://a.example.com/mcp', { method: 'POST', body: 'x'.repeat(40 * 1024) })).rejects.toThrow(UnsafeAddressError);
    expect(calls).toHaveLength(0);
  });

  it('超时后放弃（解析卡住也算）', async () => {
    const { request } = fakeRequest();
    const fetch = createSafeFetch({ resolve: () => new Promise(() => {}), request, timeoutMs: 20 });
    await expect(fetch('https://a.example.com/mcp')).rejects.toThrow();
  });

  it('错误信息里不带请求头和路径', async () => {
    const { request } = fakeRequest();
    const fetch = createSafeFetch({ resolve: async () => [{ address: '10.0.0.1', family: 4 }], request });
    const err = await fetch('https://a.example.com/secret-path', { headers: { authorization: 'Bearer sk-123' } }).catch((e) => e);
    expect(String(err)).not.toMatch(/sk-123|secret-path/);
  });
});
