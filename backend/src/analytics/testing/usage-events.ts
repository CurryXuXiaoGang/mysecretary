import { DataSource } from 'typeorm';

export interface UsageFixture {
  /** 直接写进 subject，测试里当人名用 */
  who: string;
  /** 字符串按北京时间 */
  at: string | Date;
  name?: string;
  platform?: string | null;
  session?: string | null;
  seq?: number | null;
  props?: Record<string, unknown>;
  received?: Date;
}

export const TEST_SESSION = '0b0e7b1c-52a4-4c5e-9d7b-3f4f7a1c2d3e';

/** 造一批使用记录；缺省是安卓上有会话的 app_open */
export async function insertUsage(ds: DataSource, rows: UsageFixture[]): Promise<void> {
  for (const r of rows) {
    await ds.query(
      `INSERT INTO usage_events (event_id, subject, name, occurred_at, received_at, platform, app_version, language, session_id, seq, props)
       VALUES (gen_random_uuid(), $1, $2, $3, COALESCE($4, now()), $5, '1.0.0', 'zh', $6, $7, $8)`,
      [
        r.who, r.name ?? 'app_open', typeof r.at === 'string' ? new Date(`${r.at}+08:00`) : r.at, r.received ?? null,
        r.platform === undefined ? 'android' : r.platform, r.session === undefined ? TEST_SESSION : r.session, r.seq ?? null, r.props ?? {},
      ],
    );
  }
}
