import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { AnalyticsService } from '../analytics/analytics.service';
import { todayCN } from '../common/date.util';
import { PluginRegistry } from '../plugins/plugin-registry';
import { stepText } from './step-text';

// 下面的常量拼进 SQL，只能是写死的字面量；外来的值一律走参数
const TZ = `'Asia/Shanghai'`;
const dayStart = (day: string) => `((${day})::timestamp AT TIME ZONE ${TZ})`;
const LOCAL = `occurred_at AT TIME ZONE ${TZ}`;

// 「常做的事」的种类（数据约定 2.7），顺序就是人数、次数相同时的顺序
const ACTIONS: [label: string, where: string][] = [
  ['聊天', `name = 'message_sent'`],
  ['语音输入', `name = 'message_sent' AND props->>'input' = 'voice'`],
  ['勾掉任务', `name = 'task_completion_toggled' AND props->>'done' = 'true'`],
  ['看日历', `name = 'calendar_viewed'`],
  ['看复盘', `name = 'review_viewed'`],
  ['用插件', `name = 'plugin_action' OR (name = 'tool_used' AND starts_with(props->>'tool', 'plugin_'))`],
];
const MAX_ACTIONS = 8;
const MAX_STEPS = 200;

type Usage = 'off' | 'none' | 'on';

function addDays(day: string, n: number): string {
  return new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);
}

@Injectable()
export class OwnerInsightsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly analytics: AnalyticsService,
    private readonly registry: PluginRegistry,
  ) {}

  overview(days: number) {
    const to = addDays(todayCN(), -1);
    const from = addDays(to, 1 - days);
    return this.read(async (em) => {
      const daily: { date: string; users: number }[] = await em.query(
        `SELECT d::date::text AS date, COALESCE(u.users, 0)::int AS users
           FROM generate_series($1::date, $2::date, interval '1 day') d
           LEFT JOIN usage_daily u ON u.day = d::date AND u.name = '_active' AND u.platform = 'all'
          ORDER BY d`,
        [from, to],
      );
      const [rolled]: { week: number }[] = await em.query(
        `SELECT COALESCE(max(users), 0) AS week FROM usage_daily WHERE day = $1 AND name = '_active_7d' AND platform = 'all'`,
        [to],
      );
      // 汇总 03:30 才跑，在那之前昨天还没有行：按原始记录算一遍，和汇总一样取大的
      const [live]: { day: number; week: number }[] = await em.query(
        `SELECT count(DISTINCT subject) FILTER (WHERE occurred_at >= ${dayStart('$1::date')})::int AS day,
                count(DISTINCT subject)::int AS week
           FROM usage_events
          WHERE session_id IS NOT NULL
            AND occurred_at >= ${dayStart('$1::date - 6')} AND occurred_at < ${dayStart('$1::date + 1')}`,
        [to],
      );
      const yesterday = daily[daily.length - 1];
      yesterday.users = Math.max(yesterday.users, live.day);

      // 只算已经有 _kept_7d 行的那几批，分子分母是同一批人
      const [retention7d]: { kept: number; cohort: number }[] = await em.query(
        `SELECT COALESCE(sum(k.users), 0)::int AS kept, COALESCE(sum(n.users), 0)::int AS cohort
           FROM usage_daily n
           JOIN usage_daily k ON k.day = n.day AND k.name = '_kept_7d' AND k.platform = 'all'
          WHERE n.name = '_new' AND n.platform = 'all' AND n.day BETWEEN $1::date AND $2::date - 7`,
        [from, to],
      );

      const range = `occurred_at >= ${dayStart('$1::date')} AND occurred_at < ${dayStart('$2::date + 1')}`;
      const actions = (await this.actions(em, 'count(DISTINCT subject)', range, [from, to]))
        .map(([label, users]) => ({ label, users }));
      const hours: { weekday: number; hour: number; users: number }[] = await em.query(
        `SELECT extract(isodow FROM ${LOCAL})::int AS weekday, extract(hour FROM ${LOCAL})::int AS hour,
                count(DISTINCT subject)::int AS users
           FROM usage_events
          WHERE session_id IS NOT NULL AND ${range}
          GROUP BY 1, 2 ORDER BY 1, 2`,
        [from, to],
      );

      return {
        from, to,
        activeYesterday: yesterday.users,
        active7d: Math.max(rolled.week, live.week),
        retention7d, daily, actions, hours,
      };
    });
  }

  users(ids: string[]) {
    this.assertKey();
    const today = todayCN();
    return this.read(async (em) => {
      const states = await this.usageStates(em, ids);
      const on = ids.filter((id) => states.get(id) === 'on');
      const rows: { subject: string; days: number; messages: number }[] = await em.query(
        `SELECT subject,
                count(DISTINCT (${LOCAL})::date) FILTER (WHERE session_id IS NOT NULL AND recent)::int AS days,
                count(*) FILTER (WHERE name = 'message_sent' AND recent)::int AS messages
           FROM (SELECT *, occurred_at >= ${dayStart('$2::date - 29')} AND occurred_at < ${dayStart('$2::date + 1')} AS recent
                   FROM usage_events WHERE subject = ANY($1)) e
          GROUP BY subject`,
        [on.map((id) => this.subjectOf(id)), today],
      );
      const bySubject = new Map(rows.map((r) => [r.subject, r]));
      const value = (id: string) => {
        if (states.get(id) !== 'on') return { usage: states.get(id)! };
        const row = bySubject.get(this.subjectOf(id));
        return row ? { usage: 'on', activeDays: row.days, messages: row.messages } : { usage: 'none' };
      };
      return { users: Object.fromEntries(ids.map((id) => [id, value(id)])) };
    });
  }

  user(id: string) {
    this.assertKey();
    const subject = this.subjectOf(id);
    const today = todayCN();
    return this.read(async (em) => {
      const state = (await this.usageStates(em, [id])).get(id)!;
      if (state !== 'on') return { usage: state };
      const any: unknown[] = await em.query('SELECT 1 FROM usage_events WHERE subject = $1 LIMIT 1', [subject]);
      if (any.length === 0) return { usage: 'none' };

      // 近 30 天，含今天
      const mine = `subject = $1 AND occurred_at >= ${dayStart('$2::date - 29')} AND occurred_at < ${dayStart('$2::date + 1')}`;
      const params = [subject, today];
      const actions = (await this.actions(em, 'count(*)', mine, params)).map(([label, count]) => ({ label, count }));
      // 先按用过几天排，免得一天里连发很多消息就排第一
      const common: { hour: number }[] = await em.query(
        `SELECT extract(hour FROM ${LOCAL})::int AS hour FROM usage_events
          WHERE session_id IS NOT NULL AND ${mine}
          GROUP BY 1 ORDER BY count(DISTINCT (${LOCAL})::date) DESC, count(*) DESC, 1 LIMIT 3`,
        params,
      );
      const [totals]: { android: number; ios: number; web: number; text: number; voice: number; days: number }[] = await em.query(
        `SELECT count(DISTINCT session_id) FILTER (WHERE platform = 'android')::int AS android,
                count(DISTINCT session_id) FILTER (WHERE platform = 'ios')::int AS ios,
                count(DISTINCT session_id) FILTER (WHERE platform = 'web')::int AS web,
                count(*) FILTER (WHERE name = 'message_sent' AND props->>'input' = 'text')::int AS text,
                count(*) FILTER (WHERE name = 'message_sent' AND props->>'input' = 'voice')::int AS voice,
                count(DISTINCT (${LOCAL})::date) FILTER (WHERE session_id IS NOT NULL)::int AS days
           FROM usage_events WHERE ${mine}`,
        params,
      );
      const names = new Map(this.registry.all().map((p) => [p.manifest.id, p.manifest.name.zh]));
      const installed: { plugin_id: string }[] = await em.query(
        'SELECT plugin_id FROM plugin_installations WHERE user_id = $1 ORDER BY plugin_id',
        [id],
      );
      const builtin = installed.flatMap((r) => names.get(r.plugin_id) ?? []);
      // 近 7 天，含今天；进后台、扣点不是用户做的事。夜里排的任务按北京日期合成一条，在截 200 条之前合，免得挤掉别的
      const events: { name: string; props: Record<string, unknown>; platform: string | null; at: Date }[] = await em.query(
        `WITH e AS (
           SELECT name, props, platform, occurred_at, seq,
                  name = 'task_created' AND COALESCE(props->>'via', '') = 'nightly' AS nightly
             FROM usage_events
            WHERE subject = $1 AND name NOT IN ('app_background', 'credits_charged')
              AND occurred_at >= ${dayStart('$2::date - 6')} AND occurred_at < ${dayStart('$2::date + 1')}
         )
         SELECT name, props, platform, occurred_at AS at, seq FROM e WHERE NOT nightly
         UNION ALL
         SELECT 'task_created', jsonb_build_object('via', 'nightly', 'count', count(*)), NULL, max(occurred_at), NULL
           FROM e WHERE nightly GROUP BY (${LOCAL})::date
         ORDER BY at DESC, seq DESC NULLS LAST LIMIT ${MAX_STEPS + 1}`,
        params,
      );

      return {
        usage: 'on',
        actions,
        commonHours: common.map((r) => r.hour),
        platforms: { android: totals.android, ios: totals.ios, web: totals.web },
        inputs: { text: totals.text, voice: totals.voice },
        daysPerWeek: Math.round((totals.days * 7) / 30),
        plugins: { builtin, others: installed.length - builtin.length },
        steps: events.slice(0, MAX_STEPS).map((e) => ({
          at: e.at.toISOString(),
          text: stepText(e.name, e.props, e.platform, (pluginId) => names.get(pluginId)),
        })),
        stepsTruncated: events.length > MAX_STEPS,
      };
    });
  }

  // 一个请求只占一个连接，只读，语句超时：不能拖慢平时的聊天
  private read<T>(work: (em: EntityManager) => Promise<T>): Promise<T> {
    return this.dataSource.transaction('REPEATABLE READ', async (em) => {
      await em.query('SET TRANSACTION READ ONLY');
      await em.query(`SET LOCAL statement_timeout = '3s'`);
      return work(em);
    });
  }

  private async actions(em: EntityManager, count: string, where: string, params: unknown[]): Promise<[string, number][]> {
    const columns = ACTIONS.map(([, filter], i) => `${count} FILTER (WHERE ${filter})::int AS a${i}`).join(', ');
    const [row]: Record<string, number>[] = await em.query(`SELECT ${columns} FROM usage_events WHERE ${where}`, params);
    return ACTIONS.map(([label], i): [string, number] => [label, row[`a${i}`]])
      .filter(([, n]) => n > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_ACTIONS);
  }

  /** on 表示可以去查记录；账号不在、测试账户、已注销的是 none，关掉开关的是 off */
  private async usageStates(em: EntityManager, ids: string[]): Promise<Map<string, Usage>> {
    const rows: { id: string; usage_stats: boolean; is_test: boolean; status: number }[] = await em.query(
      'SELECT id::text AS id, usage_stats, is_test, status FROM users WHERE id = ANY($1::bigint[])',
      [ids],
    );
    const found = new Map(rows.map((r) => [r.id, r]));
    return new Map(ids.map((id): [string, Usage] => {
      const u = found.get(id);
      if (!u || u.is_test || u.status !== 1) return [id, 'none'];
      return [id, u.usage_stats ? 'on' : 'off'];
    }));
  }

  // 没配密钥算不出单个账号的记录
  private assertKey(): void {
    if (this.analytics.subjectFor('0') === null) throw new ServiceUnavailableException();
  }

  private subjectOf(id: string): string {
    return this.analytics.subjectFor(id)!;
  }
}
