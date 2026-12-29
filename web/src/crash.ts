import { record } from './analytics/usage';
import { ApiError } from './api';
import { pageTemplate } from './pageTemplate';

// 网页崩溃上报。只发类型名和堆栈位置，不发错误消息；上报自身的任何异常都吞掉。

interface Frame { fn?: string; file: string; line: number; col: number }
interface Report {
  platform: 'web';
  type: string;
  frames: Frame[];
  page: string;
  appVersion: string;
  occurredAt: string;
}

const QUEUE_KEY = 'crashQueue';
const MAX_QUEUE = 10;
const MAX_AGE = 7 * 24 * 3600_000;
const MAX_FRAMES = 30;
// 绕过 api.ts 的请求不会包成 ApiError，断网时各浏览器给的是这几种 TypeError
const NETWORK_MESSAGE = /^(Failed to fetch|NetworkError when attempting to fetch resource|Load failed|network error$)/;

const V8_FRAME = /^ {4}at (?:async )?(?:(.*?) \()?(https?:\/\/[^\s()]+):(\d+):(\d+)\)?$/;
const OTHER_FRAME = /^(?:([^@]*)@)?(https?:\/\/\S+):(\d+):(\d+)$/; // Firefox、Safari

function parseStack(error: Error): Frame[] {
  let stack = String(error.stack ?? '');
  // V8 的堆栈开头是「名字: 消息」；构造后才改 name 的，开头仍是 Error 一类
  const header = [`${error.name}:`, `${error.name}\n`].some((h) => stack.startsWith(h)) || /^\w*Error(:|\n|$)/.test(stack);
  const v8 = header || /^ {4}at /m.test(stack);
  // 先去掉消息，免得里面的内容被当成帧；对不上（消息后来被改过）就分不清哪些是帧，整条不要
  if (v8 && error.message) {
    if (!stack.includes(error.message)) return [];
    stack = stack.replace(error.message, () => '');
  }
  const frames: Frame[] = [];
  for (const text of stack.split('\n')) {
    const match = (v8 ? V8_FRAME : OTHER_FRAME).exec(text);
    if (!match) continue;
    const [, name = '', address, line, col] = match;
    const url = new URL(address);
    if (url.origin !== window.location.origin || !/^\/assets\/[A-Za-z0-9_-]+\.js$/.test(url.pathname)) continue;
    const fn = name.replace(/ /g, '_').replace(/[^A-Za-z0-9_.$<>#[\]-]/g, '').slice(0, 120);
    frames.push({ ...(fn && { fn }), file: url.pathname, line: Number(line), col: Number(col) });
    if (frames.length === MAX_FRAMES) break;
  }
  return frames;
}

function toReport(error: unknown): Report | null {
  // 没有堆栈的（字符串原因、图片加载失败）和接口错误、取消、超时、断网都不是程序错误
  if (!(error instanceof Error) || error instanceof ApiError) return null;
  if (error.name === 'AbortError' || error.name === 'TimeoutError') return null;
  if (error.name === 'TypeError' && NETWORK_MESSAGE.test(error.message)) return null;
  const frames = parseStack(error);
  if (!frames.length) return null; // 扩展、别的来源的脚本
  return {
    platform: 'web',
    type: String(error.name).replace(/[^A-Za-z0-9_.$<>]/g, '').slice(0, 80) || 'Error',
    frames,
    page: pageTemplate(window.location.pathname),
    appVersion: __APP_VERSION__,
    occurredAt: new Date().toISOString(),
  };
}

function readQueue(): Report[] {
  try {
    const list: Report[] = JSON.parse(localStorage.getItem(QUEUE_KEY) ?? '[]');
    return list.filter((r) => Date.now() - Date.parse(r?.occurredAt) <= MAX_AGE).slice(-MAX_QUEUE);
  } catch {
    return [];
  }
}

function writeQueue(list: Report[]): void {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(list.slice(-MAX_QUEUE)));
  } catch {
    // 存不进就只发这一次
  }
}

// 不走 api.ts：上报不能触发续期或跳登录页
async function send(report: Report): Promise<void> {
  const body = JSON.stringify(report);
  try {
    const res = await fetch('/api/client-errors', {
      // 同站请求默认带登录 Cookie；上报不许带账号信息
      method: 'POST', keepalive: true, credentials: 'omit', headers: { 'Content-Type': 'application/json' }, body,
    });
    // 收下了或明确拒绝才删；其余留到下次启动
    if (res.status === 204 || res.status === 400) writeQueue(readQueue().filter((r) => JSON.stringify(r) !== body));
  } catch {
    // 断网：留在队列里
  }
}

/** 挂全局监听并补发上次没发出去的；返回给 createRoot 的 onUncaughtError */
export function installCrashReporting(): (error: unknown) => void {
  const seen = new Set<string>();
  const capture = (error: unknown) => {
    try {
      const report = toReport(error);
      if (!report) return;
      const { file, line, col } = report.frames[0];
      // 带上列号：压缩后的代码很多处在同一行
      const key = `${report.type} ${file}:${line}:${col}`;
      if (seen.has(key)) return;
      seen.add(key);
      // 使用统计里只记出过错，不带任何细节，两边也不互相带编号
      record('app_error', { kind: 'js' });
      writeQueue([...readQueue(), report]);
      void send(report);
    } catch {
      // 不能让上报再产生错误
    }
  };
  window.addEventListener('error', (e) => capture(e.error));
  window.addEventListener('unhandledrejection', (e) => capture(e.reason));
  // 先写回：读队列时过滤掉的过期记录也要从本机删掉
  const pending = readQueue();
  writeQueue(pending);
  pending.forEach((report) => void send(report));
  return (error) => {
    console.error(error);
    capture(error);
  };
}
