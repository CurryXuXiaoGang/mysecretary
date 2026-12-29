import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { AnalyticsService } from '../analytics.service';
import type { ClientPlatform } from '../client-context';
import { cleanProps, EventName, EventProps } from '../event-manifest';

export const TEST_SUBJECT_KEY = 'test-subject-key-0123456789abcdef';

/** 接真库的写入口；不传密钥就是没配（功能关闭，也用不到库） */
export const testAnalytics = (ds?: DataSource, key?: string, enabled?: unknown) =>
  new AnalyticsService(new ConfigService({ analytics: { subject_key: key, enabled } }), ds);

/** 只关心别的功能的测试用：功能关闭的写入口 */
export const analyticsOff = (ds?: DataSource) => ({ provide: AnalyticsService, useValue: testAnalytics(ds) });

/** 写入口替身：照清单检查字段，记下每一条。不合规的字段会以 dropped 出现在 props 里，断言就对不上 */
export class RecordedAnalytics {
  events: Array<{ user: string; name: EventName; props: Record<string, unknown>; platform?: ClientPlatform }> = [];

  async record(user: string | { id: string }, name: EventName, props: EventProps = {}, platform?: ClientPlatform): Promise<void> {
    const clean = cleanProps(name, props);
    this.events.push({
      user: String(typeof user === 'string' ? user : user.id),
      name,
      props: clean.dropped.length > 0 ? { ...clean.props, dropped: clean.dropped } : clean.props,
      ...(platform ? { platform } : {}),
    });
  }

  async deleteFor(): Promise<number> {
    return 0;
  }

  of(name: EventName): Array<Record<string, unknown>> {
    return this.events.filter((e) => e.name === name).map((e) => e.props);
  }

  /** [事件名, 字段]，按记下的先后 */
  list(): Array<[EventName, Record<string, unknown>]> {
    return this.events.map((e) => [e.name, e.props]);
  }

  asService(): AnalyticsService {
    return this as unknown as AnalyticsService;
  }
}
