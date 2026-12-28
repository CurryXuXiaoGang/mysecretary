import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ApiError } from './api';
import { installCrashReporting } from './crash';

const origin = window.location.origin;
const asset = `${origin}/assets/index-AbC123_x.js`;
const fetchMock = vi.fn();
const add = window.addEventListener.bind(window);
let listeners: [string, EventListenerOrEventListenerObject][] = [];

const status = (code: number) => async () => new Response(null, { status: code });
const settle = () => new Promise((r) => setTimeout(r, 0));
const queue = () => JSON.parse(localStorage.getItem('crashQueue') ?? '[]');
const bodies = () => fetchMock.mock.calls.map((c) => JSON.parse(c[1].body));

function failure(stack: string, name = 'TypeError', message = 'boom'): Error {
  const error = new Error(message);
  error.name = name;
  error.stack = stack;
  return error;
}
const at = (line: number, col = 5) => failure(`TypeError: boom\n    at run (${asset}:${line}:${col})`);
const throwError = (error: unknown) => window.dispatchEvent(new ErrorEvent('error', { error }));
const reject = (reason: unknown) => window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason }));
const queued = (line: number, occurredAt = new Date().toISOString()) => ({
  platform: 'web', type: 'Error', frames: [{ file: '/assets/a.js', line, col: 1 }], page: '/', appVersion: '2026.1.1', occurredAt,
});

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  listeners = [];
  vi.spyOn(window, 'addEventListener').mockImplementation((type: string, fn: EventListenerOrEventListenerObject) => {
    listeners.push([type, fn]);
    add(type, fn);
  });
  fetchMock.mockReset();
  fetchMock.mockImplementation(status(204));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  for (const [type, fn] of listeners) window.removeEventListener(type, fn);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('堆栈解析和上报内容', () => {
  it('Chrome 格式', async () => {
    installCrashReporting();
    window.history.replaceState(null, '', '/task/8f2c1a?from=chat');
    throwError(failure([
      'TypeError: boom',
      `    at Object.render [as draw] (${asset}:1:200)`,
      `    at ${asset}:2:3`,
      `    at async load (${asset}:4:5)`,
      `    at new <anonymous> (${asset}:6:7)`,
      '    at ext (chrome-extension://abc/assets/x.js:1:1)',
      '    at cdn (https://cdn.example.com/assets/x.js:1:1)',
      `    at other (${origin}/vendor/x.js:1:1)`,
    ].join('\n')));
    await settle();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/client-errors');
    expect(init).toMatchObject({ method: 'POST', keepalive: true, credentials: 'omit', headers: { 'Content-Type': 'application/json' } });
    const file = '/assets/index-AbC123_x.js';
    expect(bodies()[0]).toEqual({
      platform: 'web',
      type: 'TypeError',
      frames: [
        { fn: 'Object.render_[as_draw]', file, line: 1, col: 200 },
        { file, line: 2, col: 3 },
        { fn: 'load', file, line: 4, col: 5 },
        { fn: 'new_<anonymous>', file, line: 6, col: 7 },
      ],
      page: '/task/:id',
      appVersion: expect.stringMatching(/^\d{4}\.\d{1,2}\.\d{1,2}$/),
      occurredAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/),
    });
  });

  it('Firefox 和 Safari 格式', async () => {
    installCrashReporting();
    reject(failure([`render/<@${asset}:1:2`, `@${asset}:3:4`, `global code@${asset}:5:6`, `${asset}:7:8`, '[native code]', ''].join('\n')));
    await settle();
    const file = '/assets/index-AbC123_x.js';
    expect(bodies()[0].frames).toEqual([
      { fn: 'render<', file, line: 1, col: 2 },
      { file, line: 3, col: 4 },
      { fn: 'global_code', file, line: 5, col: 6 },
      { file, line: 7, col: 8 },
    ]);
  });

  it('请求体里没有错误消息原文，哪怕消息长得像堆栈', async () => {
    installCrashReporting();
    const message = `我的体检报告\n    at secretchat (${asset}:9:9)\nsecret@${asset}:8:8`;
    throwError(failure(`SyntaxError: ${message}\n    at parse (${asset}:1:2)`, 'SyntaxError', message));
    await settle();
    const body = fetchMock.mock.calls[0][1].body;
    expect(body).not.toContain('体检');
    expect(body).not.toContain('secret');
    expect(bodies()[0].frames).toHaveLength(1);
  });

  it('抛出后改过消息、堆栈里对不上时整条丢弃', async () => {
    installCrashReporting();
    const error = failure(`Error: 原消息\n    at secretchat (${asset}:9:9)\n    at run (${asset}:1:2)`, 'Error', '改过的消息');
    throwError(error);
    await settle();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('一个帧都没有的 V8 堆栈，消息里的行不按 Firefox 解析', async () => {
    installCrashReporting();
    const message = `x\nsecretchat@${asset}:8:8`;
    throwError(failure(`TypeError: ${message}`, 'TypeError', message));
    // 构造之后才改 name 的自定义错误，堆栈开头还是 Error
    throwError(failure(`Error: ${message}`, 'ChatError', message));
    await settle();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('类型名和函数名清洗到接口接受的字符和长度，最多 30 帧', async () => {
    installCrashReporting();
    const lines = Array.from({ length: 40 }, (_, i) => `    at ${'f'.repeat(200)} (${asset}:${i + 1}:1)`);
    throwError(failure(['坏了 : boom', ...lines].join('\n'), '坏了 '));
    await settle();
    expect(bodies()[0].type).toBe('Error');
    expect(bodies()[0].frames).toHaveLength(30);
    expect(bodies()[0].frames[0].fn).toHaveLength(120);
  });

  it('渲染错误：上报，并保留控制台输出', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const onUncaughtError = installCrashReporting();
    const error = at(1);
    onUncaughtError(error);
    await settle();
    expect(log).toHaveBeenCalledWith(error);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('不上报', () => {
  it('接口错误、取消、超时、断网、没有堆栈的拒绝、资源加载失败、非本站脚本', async () => {
    installCrashReporting();
    const api = new ApiError(500, 'x');
    api.stack = `ApiError: x\n    at run (${asset}:1:1)`;
    reject(api);
    reject(failure(`    at run (${asset}:2:1)`, 'AbortError'));
    reject(failure(`    at run (${asset}:3:1)`, 'TimeoutError'));
    for (const [i, message] of ['Failed to fetch', 'NetworkError when attempting to fetch resource.', 'Load failed', 'network error'].entries()) {
      reject(failure(`TypeError: ${message}\n    at run (${asset}:${4 + i}:1)`, 'TypeError', message));
    }
    reject('字符串原因');
    reject({ stack: `    at run (${asset}:8:1)` });
    reject(undefined);
    window.dispatchEvent(new Event('error'));
    throwError(undefined);
    throwError(failure('    at x (chrome-extension://abc/content.js:1:1)'));
    throwError(failure(''));
    await settle();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(queue()).toEqual([]);
  });

  it('同一处只发一次；同一行不同列是两处', async () => {
    installCrashReporting();
    for (let i = 0; i < 100; i++) throwError(at(1));
    throwError(at(1, 900));
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('本机队列', () => {
  it('先存后发；204 和 400 删除', async () => {
    installCrashReporting();
    let stored = 0;
    fetchMock.mockImplementation(async () => { stored = queue().length; return new Response(null, { status: 204 }); });
    throwError(at(1));
    await settle();
    expect(stored).toBe(1);
    expect(queue()).toEqual([]);
    fetchMock.mockImplementation(status(400));
    throwError(at(2));
    await settle();
    expect(queue()).toEqual([]);
  });

  it('离线、429、500 保留，下次启动补发，带当时的版本和时间', async () => {
    installCrashReporting();
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    fetchMock.mockImplementationOnce(status(429));
    fetchMock.mockImplementationOnce(status(500));
    throwError(at(1));
    throwError(at(2));
    throwError(at(3));
    await settle();
    expect(queue()).toHaveLength(3);
    const saved = queue();
    fetchMock.mockClear();
    installCrashReporting();
    await settle();
    expect(bodies()).toEqual(saved);
    expect(queue()).toEqual([]);
  });

  it('最多 10 条，超过 7 天丢弃', async () => {
    fetchMock.mockImplementation(status(500));
    const old = new Date(Date.now() - 8 * 24 * 3600_000).toISOString();
    localStorage.setItem('crashQueue', JSON.stringify([queued(99, old), queued(1)]));
    installCrashReporting();
    await settle();
    expect(bodies().map((b) => b.frames[0].line)).toEqual([1]);
    for (let i = 2; i <= 12; i++) throwError(at(i));
    await settle();
    expect(queue()).toHaveLength(10);
    expect(queue()[0].frames[0].line).toBe(3);
  });

  it('启动时把超过 7 天的从本机删掉', () => {
    const old = new Date(Date.now() - 8 * 24 * 3600_000).toISOString();
    localStorage.setItem('crashQueue', JSON.stringify([queued(99, old)]));
    installCrashReporting();
    expect(queue()).toEqual([]);
  });

  it('队列内容坏了不影响上报', async () => {
    localStorage.setItem('crashQueue', '{oops');
    installCrashReporting();
    throwError(at(1));
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    localStorage.setItem('crashQueue', '[null,1]');
    expect(() => installCrashReporting()).not.toThrow();
  });
});

describe('上报自身出错', () => {
  it('存不进本机时照样发，不往外抛', async () => {
    const onUncaughtError = installCrashReporting();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    expect(() => onUncaughtError(at(1))).not.toThrow();
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('读堆栈抛错、发送同步抛错都不外泄', async () => {
    const onUncaughtError = installCrashReporting();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const bad = new Error('x');
    Object.defineProperty(bad, 'stack', { get: () => { throw new Error('nope'); } });
    expect(() => onUncaughtError(bad)).not.toThrow();
    fetchMock.mockImplementation(() => { throw new Error('sync'); });
    expect(() => onUncaughtError(at(1))).not.toThrow();
    await settle();
    expect(queue()).toHaveLength(1);
  });
});
