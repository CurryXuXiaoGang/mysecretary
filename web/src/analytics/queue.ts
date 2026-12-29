// 一个账号在这个浏览器里还没发出去的使用记录：最多 1000 条、7 天。
// 每次都现读现写本地存储，不在内存里留一份：别的标签页清掉的（退出、关开关）不会被这一页写回去

export interface QueuedEvent {
  id: string;
  name: string;
  at: string;
  session: string;
  seq: number;
  props: Record<string, unknown>;
}

const PREFIX = 'usageQueue_';
const MAX = 1000;
const MAX_AGE = 7 * 24 * 3600_000;

export function readQueue(account: string): QueuedEvent[] {
  try {
    const list: QueuedEvent[] = JSON.parse(localStorage.getItem(PREFIX + account) ?? '[]');
    return list.filter((e) => Date.now() - Date.parse(e?.at) <= MAX_AGE);
  } catch {
    return [];
  }
}

export function writeQueue(account: string, list: QueuedEvent[]): void {
  try {
    if (list.length) localStorage.setItem(PREFIX + account, JSON.stringify(list.slice(-MAX)));
    else localStorage.removeItem(PREFIX + account);
  } catch {
    // 存不进就不记
  }
}

/** 启动时：超过 7 天的从本机删掉，别的账号留下的也删 */
export function pruneQueues(): void {
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith(PREFIX)) writeQueue(key.slice(PREFIX.length), readQueue(key.slice(PREFIX.length)));
  }
}

/** 退出、注销、续期被拒：所有账号没发出的都删掉 */
export function clearQueues(): void {
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith(PREFIX)) localStorage.removeItem(key);
  }
}
