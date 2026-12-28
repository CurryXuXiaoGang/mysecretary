import { dateToCN } from '../common/date.util';

const HOUR_MS = 3_600_000;
const PER_IP_PER_HOUR = 20;
const TOTAL_PER_HOUR = 60;
const KINDS_PER_DAY = 5;

/** 客户端错误上报的限额，只在内存里，后端重启后清零 */
export class ClientErrorLimiter {
  // 最近一小时收下的上报。总量封顶 60 条，所以按 IP 数也只要扫这一个数组，不会无限变长
  private recent: { ip: string; at: number }[] = [];
  private day = '';
  private kinds = new Set<string>();

  constructor(private readonly now: () => number = Date.now) {}

  accept(ip: string): boolean {
    const at = this.now();
    this.recent = this.recent.filter((r) => at - r.at < HOUR_MS);
    if (this.recent.length >= TOTAL_PER_HOUR) return false;
    if (this.recent.filter((r) => r.ip === ip).length >= PER_IP_PER_HOUR) return false;
    this.recent.push({ ip, at });
    return true;
  }

  /** 这种错误今天（北京时间）能不能进分诊：每天最多 5 种 */
  admitToday(kind: string): boolean {
    const today = dateToCN(new Date(this.now()));
    if (today !== this.day) {
      this.day = today;
      this.kinds.clear();
    }
    if (this.kinds.has(kind)) return true;
    if (this.kinds.size >= KINDS_PER_DAY) return false;
    this.kinds.add(kind);
    return true;
  }
}
