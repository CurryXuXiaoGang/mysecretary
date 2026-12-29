import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { errorParts } from '../common/error.util';

// 下面的常量拼进 SQL，只能是写死的字面量
const TZ = `'Asia/Shanghai'`;
const RETENTION_DAYS = 180;
// 客户端的事件最多晚 7 天到，所以每次往回重算 7 天
const LATE_DAYS = 7;
// 时间比收到时最多偏 7 天（event-batch.ts 的 MAX_SKEW_MS）
const SKEW_DAYS = 7;
// 这么多天没用过再来，算新用户。固定往前看 140 天：汇总时最早要看 38 天前那批人，再往前的原始事件可能已经删了
const NEW_AFTER_DAYS = 140;

const dayStart = (day: string) => `((${day})::timestamp AT TIME ZONE ${TZ})`;

/*
 * 汇总 $1 到 $2（含）这几天，外加它们往前 30 天那几批新用户的留存。写进 usage_daily 的行：
 *   事件名                每个平台一行，没有平台的是 none，合计是 all
 *   _active               日活，同上分平台
 *   _active_7d / _30d     往前数 7 天、30 天（含当天）的去重人数，events 是人天
 *   _new                  这天首次出现的人数
 *   _kept_1d / 7d / 30d   这天首次出现的人里，第 1、7、30 天又来的人数；还没到那天的没有行
 * 「来过」只算有会话的事件：夜间任务、支付通知记的不算。
 * 和已有的行取大的：重复跑结果不变，迟到的事件补得进去，关开关或注销删掉的旧事件不会让汇总变少。
 */
const ROLLUP = `
  WITH ev AS MATERIALIZED (
    SELECT subject, name, COALESCE(platform, 'none') AS platform, session_id IS NOT NULL AS used,
           (occurred_at AT TIME ZONE ${TZ})::date AS day
      FROM usage_events
     WHERE occurred_at >= ${dayStart('$1::date - 30')} AND occurred_at < ${dayStart('$2::date + 1')}
  ), act AS MATERIALIZED (
    SELECT DISTINCT subject, day FROM ev WHERE used
  ), fresh AS MATERIALIZED (
    SELECT f.subject, f.day FROM (SELECT subject, min(day) AS day FROM act GROUP BY subject) f
     WHERE NOT EXISTS (
       SELECT 1 FROM usage_events e
        WHERE e.subject = f.subject AND e.session_id IS NOT NULL
          AND e.occurred_at >= ${dayStart(`f.day - ${NEW_AFTER_DAYS}`)} AND e.occurred_at < ${dayStart('f.day')})
  ), result (day, name, platform, events, users) AS (
    SELECT day, name, COALESCE(platform, 'all'), count(*), count(DISTINCT subject)
      FROM ev WHERE day >= $1::date GROUP BY GROUPING SETS ((day, name, platform), (day, name))
    UNION ALL
    SELECT day, '_active', COALESCE(platform, 'all'), count(*), count(DISTINCT subject)
      FROM ev WHERE used AND day >= $1::date GROUP BY GROUPING SETS ((day, platform), (day))
    UNION ALL
    SELECT d::date, '_active_' || n || 'd', 'all', count(*), count(DISTINCT a.subject)
      FROM generate_series($1::date, $2::date, interval '1 day') d CROSS JOIN (VALUES (7), (30)) w(n)
      JOIN act a ON a.day > d::date - n AND a.day <= d::date
     GROUP BY d, n
    UNION ALL
    SELECT day, '_new', 'all', count(*), count(*) FROM fresh GROUP BY day
    UNION ALL
    SELECT f.day, '_kept_' || n || 'd', 'all', count(a.subject), count(a.subject)
      FROM fresh f CROSS JOIN (VALUES (1), (7), (30)) w(n)
      LEFT JOIN act a ON a.subject = f.subject AND a.day = f.day + n
     WHERE f.day + n <= $2::date
     GROUP BY f.day, n
  )
  INSERT INTO usage_daily (day, name, platform, events, users)
  SELECT * FROM result ORDER BY 1, 2, 3
  ON CONFLICT (day, name, platform) DO UPDATE
    SET events = GREATEST(usage_daily.events, excluded.events), users = GREATEST(usage_daily.users, excluded.users)`;

/** 使用记录的每日汇总和过期删除。不看配置：功能关着，旧事件也要到期删掉 */
@Injectable()
export class UsageRollupService {
  private readonly logger = new Logger(UsageRollupService.name);

  constructor(private readonly dataSource: DataSource) {}

  // 两步各自兜住错误：汇总出错不能挡住到期删除
  @Cron('30 3 * * *', { timeZone: 'Asia/Shanghai' })
  async nightly(): Promise<void> {
    try {
      await this.rollup();
    } catch (err) {
      this.logger.error(`使用统计的每日汇总失败，下次会一起补上：${errorParts(err).message}`);
    }
    try {
      const deleted = await this.purgeExpired();
      if (deleted > 0) this.logger.log(`使用统计：删除了 ${deleted} 条满 ${RETENTION_DAYS} 天的事件`);
    } catch (err) {
      this.logger.error(`使用统计的过期删除失败：${errorParts(err).message}`);
    }
  }

  /** 汇总到昨天（北京时间）为止。从上次汇总到的那天往回退几天开始，所以漏跑的会一起补上 */
  async rollup(now = new Date()): Promise<void> {
    const [{ from, to }]: { from: string | null; to: string }[] = await this.dataSource.query(
      `SELECT to_day::text AS to, COALESCE(
                (SELECT max(day) - ${LATE_DAYS} FROM usage_daily),
                (SELECT (min(occurred_at) AT TIME ZONE ${TZ})::date FROM usage_events))::text AS from
         FROM (SELECT ($1::timestamptz AT TIME ZONE ${TZ})::date - 1 AS to_day) t`,
      [now],
    );
    if (from) await this.dataSource.query(ROLLUP, [from, to]);
  }

  /** 删满 180 天的原始事件，返回条数。手机时间可能偏快，所以发生和收到的时间取早的那个 */
  async purgeExpired(now = new Date()): Promise<number> {
    const [, affected] = await this.dataSource.query(
      `DELETE FROM usage_events
        WHERE occurred_at < $1::timestamptz - interval '${RETENTION_DAYS - SKEW_DAYS} days'
          AND LEAST(occurred_at, received_at) < $1::timestamptz - interval '${RETENTION_DAYS} days'`,
      [now],
    );
    return affected;
  }
}
