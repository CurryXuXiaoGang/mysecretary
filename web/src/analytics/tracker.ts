import { getLang } from '../i18n';
import { cleanProps, EventName, PAGES } from './events';
import { clearQueues, pruneQueues, QueuedEvent, readQueue, writeQueue } from './queue';

/** 发一批，返回 HTTP 状态码；网络不通时抛异常。keepalive：页面正在离开 */
export type UsageSender = (body: string, keepalive: boolean) => Promise<number>;

type Options = {
  send: UsageSender;
  /** 现在不能发（正在用测试账户：这时发出去会算到测试账户头上） */
  blocked: () => boolean;
  version: string;
};

const SEND_AT = 20;
const BATCH = 100;
const INTERVAL = 30_000;
const SESSION_GAP = 30 * 60_000;
const MAX_HELD = 20;
// 最近一次在这个浏览器里登录的账号。登录状态在 Cookie 里、各标签页共用，和它不一致的页面不能发自己的队列
const ACCOUNT_KEY = 'usageAccount';

/** 使用统计：把界面动作记成事件，存在本机再成批发。只在生产构建创建。自身的任何异常都吞掉，不影响界面和业务 */
export class UsageTracker {
  private session = crypto.randomUUID();
  private seq = 0;
  private account: string | null = null;
  private on = true;
  private held: QueuedEvent[] = []; // 登录之前发生、登录之后仍然有用的
  private page: string | null = null;
  private shownAt = Date.now();
  private hiddenAt: number | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private sending = false;
  private failed = false; // 上次没发成：等定时器，不要每记一条就试一次
  private readonly options: Options;

  constructor(options: Options) {
    this.options = options;
  }

  get headers(): Record<string, string> {
    return { 'X-Session-Id': this.session, 'X-Client-Platform': 'web', 'X-App-Version': this.options.version };
  }

  start(): void {
    document.addEventListener('visibilitychange', this.visibility);
    this.quietly(pruneQueues);
    this.record('app_open', { source: 'web', cold: true });
  }

  stop(): void {
    document.removeEventListener('visibilitychange', this.visibility);
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  /** 现在登录的是谁；没登录是 null。on 为假时（关掉了开关、测试账户）什么都不记，没发的也清掉 */
  setAccount(id: string | null, on: boolean): void {
    this.quietly(() => {
      if (id !== this.account) {
        if (this.account !== null) this.newSession(); // 会话编号不能把两个账号连起来
        this.account = id;
      }
      this.on = on;
      if (id === null) return;
      if (on) localStorage.setItem(ACCOUNT_KEY, id);
      else localStorage.removeItem(ACCOUNT_KEY);
      const held = this.held;
      this.held = [];
      if (!on) writeQueue(id, []);
      else held.forEach((e) => this.add(e));
    });
  }

  record(name: EventName, props: Record<string, unknown> = {}): void {
    this.quietly(() => {
      // 没登录时只留打开和出错
      if (this.account === null ? name !== 'app_open' && name !== 'app_error' : !this.on) return;
      this.add({
        id: crypto.randomUUID(), name, at: new Date().toISOString(), session: this.session, seq: this.seq++,
        props: cleanProps(name, props),
      });
    });
  }

  /** 换到了哪一页（路由模板）。不在清单里的不记 */
  pageChanged(template: string): void {
    if (template === this.page || !PAGES.includes(template)) return;
    const from = this.page;
    this.page = template;
    this.record('screen_view', { screen: template, from });
  }

  /** 用户点了退出登录、还没退：把剩下的连同「退出」发掉，不等结果 */
  signingOut(): void {
    this.record('signed_out');
    this.quietly(() => {
      const events = this.account === null ? [] : readQueue(this.account).slice(-BATCH);
      if (events.length && this.maySend()) void this.options.send(this.body(events), true).catch(() => {});
    });
  }

  /** 退出登录、注销、续期被拒以后，本机不再留任何账号的记录 */
  forgetAll(): void {
    this.quietly(() => {
      clearQueues();
      localStorage.removeItem(ACCOUNT_KEY);
    });
  }

  private add(event: QueuedEvent): void {
    if (this.account === null) {
      const again = event.name === 'app_open' && this.held.some((e) => e.name === 'app_open');
      if (!again && this.held.length < MAX_HELD) this.held.push(event);
      return;
    }
    if (!this.on) return;
    const queue = [...readQueue(this.account), event];
    writeQueue(this.account, queue);
    if (queue.length >= SEND_AT && !this.failed) void this.send();
    else this.schedule();
  }

  private readonly visibility = () => this.quietly(() => {
    const now = Date.now();
    if (document.visibilityState === 'hidden') {
      if (this.hiddenAt !== null) return;
      this.record('app_background', { duration_s: Math.max(0, Math.floor((now - this.shownAt) / 1000)) });
      this.hiddenAt = now;
      void this.send(true);
      return;
    }
    if (this.hiddenAt === null) return;
    // 离开期间可能在别处换了账号：等一个发送间隔再发，让页面先把资料读回来
    clearTimeout(this.timer);
    this.timer = undefined;
    this.failed = true;
    this.schedule();
    const newVisit = now - this.hiddenAt > SESSION_GAP;
    this.hiddenAt = null;
    this.shownAt = now;
    if (newVisit) {
      this.newSession();
      if (this.account !== null) writeQueue(this.account, readQueue(this.account));
    }
    this.record('app_open', { source: 'web', cold: false });
    if (newVisit && this.page !== null) this.record('screen_view', { screen: this.page });
  });

  private newSession(): void {
    this.session = crypto.randomUUID();
    this.seq = 0;
    this.held = [];
  }

  private schedule(): void {
    this.timer ??= setTimeout(() => {
      this.timer = undefined;
      void this.send();
    }, INTERVAL);
  }

  private maySend(): boolean {
    return !this.options.blocked() && localStorage.getItem(ACCOUNT_KEY) === this.account;
  }

  private body(events: QueuedEvent[]): string {
    return JSON.stringify({ platform: 'web', appVersion: this.options.version, language: getLang(), events });
  }

  private async send(keepalive = false): Promise<void> {
    const account = this.account;
    // 隐藏着的页面只在离开的那一刻发（keepalive）
    if (this.sending || account === null || (!keepalive && document.visibilityState === 'hidden')) return;
    this.sending = true;
    clearTimeout(this.timer);
    this.timer = undefined;
    let delivered = false;
    try {
      let queue = readQueue(account);
      // 等回应的时候可能退出或换了账号，每一批都重新核对
      while (queue.length && account === this.account && this.maySend()) {
        delivered = false;
        const events = queue.slice(0, BATCH);
        const status = await this.options.send(this.body(events), keepalive);
        // 收下了或明确拒绝才删；其余留着再发
        if (status !== 204 && status !== 400) break;
        const done = new Set(events.map((e) => e.id));
        queue = readQueue(account).filter((e) => !done.has(e.id));
        writeQueue(account, queue);
        delivered = true;
        if (queue.length < SEND_AT) break;
      }
    } catch {
      // 断网：留在队列里
    }
    this.sending = false;
    this.failed = !delivered;
    this.quietly(() => { if (this.account !== null && readQueue(this.account).length) this.schedule(); });
  }

  private quietly(action: () => void): void {
    try {
      action();
    } catch {
      // 记不成就不记
    }
  }
}
