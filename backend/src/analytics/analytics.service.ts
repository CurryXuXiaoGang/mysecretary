import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, randomUUID } from 'crypto';
import { DataSource, EntityManager } from 'typeorm';
import { errorParts } from '../common/error.util';
import { currentLanguage } from '../i18n/language-context';
import { currentClient } from './client-context';
import type { EventBatch } from './event-batch';
import { cleanProps, EVENTS, EventName, EventProps, isEventName } from './event-manifest';

interface Row {
  event_id: string;
  name: EventName;
  occurred_at: Date;
  platform: string | null;
  app_version: string | null;
  language: string | null;
  session_id: string | null;
  seq: number | null;
  props: EventProps;
}

// 开关、测试账户、注销状态和写入在同一条语句里判断。FOR SHARE 和关开关、注销时改 users 的那一行互相等，
// 所以关掉或注销之后不会再冒出一条
const INSERT = `
  INSERT INTO usage_events (event_id, subject, name, occurred_at, platform, app_version, language, session_id, seq, props)
  SELECT e.event_id, $2, e.name, e.occurred_at, e.platform, e.app_version, COALESCE(e.language, u.language), e.session_id, e.seq, e.props
    FROM users u
   CROSS JOIN jsonb_to_recordset($3::jsonb) AS e(event_id uuid, name text, occurred_at timestamptz, platform text,
              app_version text, language text, session_id uuid, seq int, props jsonb)
   WHERE u.id = $1 AND u.usage_stats AND NOT u.is_test AND u.status = 1
     FOR SHARE OF u
  ON CONFLICT (event_id) DO NOTHING`;

/** 使用记录唯一的写入口。没配 analytics.subject_key 时整个功能关闭 */
@Injectable()
export class AnalyticsService {
  private readonly logger = new Logger(AnalyticsService.name);
  private readonly key: string;

  constructor(config: ConfigService, private readonly dataSource: DataSource) {
    this.key = String(config.get<unknown>('analytics.subject_key') ?? '').trim();
  }

  /**
   * 记一条后端事件。业务事务提交之后调用；从不抛错，失败只打 WARN，所以可以 `void` 着不等。
   * 时间、会话、平台在调用的那一刻取。
   */
  async record(user: string | { id: string }, name: EventName, props: EventProps = {}): Promise<void> {
    if (!this.recording()) return;
    try {
      if (!isEventName(name) || EVENTS[name].by !== 'server') {
        this.logger.warn(`使用统计：${name} 不是后端记的事件，没有记`);
        return;
      }
      const { props: clean, dropped } = cleanProps(name, props);
      if (dropped.length > 0) this.logger.warn(`使用统计：${name} 的字段 ${dropped.join('、')} 不在清单里或取值不合规，没有记这几个字段`);
      const client = currentClient();
      await this.insert(typeof user === 'string' ? user : user.id, [{
        event_id: randomUUID(),
        name,
        occurred_at: new Date(),
        platform: client?.platform ?? null,
        app_version: client?.appVersion ?? null,
        // 不在请求里时留空，写入时取用户资料里的语言
        language: client ? currentLanguage() : null,
        session_id: client?.sessionId ?? null,
        seq: null,
        props: clean,
      }]);
    } catch (err) {
      this.logger.warn(`使用统计：${name} 没有记上：${errorParts(err).message}`);
    }
  }

  /** 存客户端发来的一批；写不进去会抛错，让客户端留着再发 */
  async ingest(userId: string, batch: EventBatch): Promise<void> {
    if (!this.recording() || batch.events.length === 0) return;
    await this.insert(userId, batch.events.map((e) => ({
      event_id: e.id,
      name: e.name,
      occurred_at: e.at,
      platform: batch.platform,
      app_version: batch.appVersion,
      language: batch.language,
      session_id: e.session,
      seq: e.seq,
      props: e.props,
    })));
  }

  /** 删这些账号的全部原始事件，返回条数。没配密钥时算不出摘要，什么也不做 */
  async deleteFor(userIds: string[], em: EntityManager): Promise<number> {
    if (!this.key || userIds.length === 0) return 0;
    const [, affected] = await em.query('DELETE FROM usage_events WHERE subject = ANY($1)', [userIds.map((id) => this.subjectOf(id))]);
    return affected;
  }

  private recording(): boolean {
    return this.key !== '' && !currentClient()?.usageOff;
  }

  private subjectOf(userId: string): string {
    return createHmac('sha256', this.key).update(String(userId)).digest('hex');
  }

  private async insert(userId: string, rows: Row[]): Promise<void> {
    await this.dataSource.transaction(async (em) => {
      // 万一有人在还没提交的事务里等着记，互相等也只等 2 秒
      await em.query(`SET LOCAL lock_timeout = '2s'`);
      await em.query(INSERT, [userId, this.subjectOf(userId), JSON.stringify(rows)]);
    });
  }
}
