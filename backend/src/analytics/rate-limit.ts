const WINDOW_MS = 60_000;
const PER_USER = 60;

/** 上报接口的限额：每个账号从第一次请求起每 60 秒 60 次。只在内存里，重启后清零 */
export class EventBatchLimiter {
  private readonly windows = new Map<string, { start: number; count: number }>();

  constructor(private readonly now: () => number = Date.now) {}

  get size(): number {
    return this.windows.size;
  }

  accept(userId: string): boolean {
    const at = this.now();
    let w = this.windows.get(userId);
    if (!w || at - w.start >= WINDOW_MS) {
      // 开新窗口时顺手清掉过期的，账号再多也只留最近一分钟的
      for (const [id, old] of this.windows) if (at - old.start >= WINDOW_MS) this.windows.delete(id);
      w = { start: at, count: 0 };
      this.windows.set(userId, w);
    }
    if (w.count >= PER_USER) return false;
    w.count += 1;
    return true;
  }
}
