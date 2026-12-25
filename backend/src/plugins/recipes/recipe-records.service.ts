import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { t } from '../../i18n/messages';
import { RECIPE_LIMITS } from './recipe-package';
import type { Language } from '../../i18n/language';
import type { RecipeField } from './recipe-package';

export interface RecipeRecord {
  id: string;
  day: string;
  data: Record<string, unknown>;
  createdAt: Date;
}

/** 自己写好的内容哪天出的、第几轮的第几个（都从 0 起） */
export interface PoolContent {
  day: string;
  round: number;
  pos: number;
  settingsHash: string;
  body: string;
}

export class RecipeRecordError extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

export interface RecipeRecordBook {
  /** 按 fields 检查后写入；值按字段 key 存；空字段不存；超 5000 条、全部为空、类型不对时抛 RecipeRecordError */
  add(day: string, values: Record<string, unknown>, fields: RecipeField[], language: Language): Promise<RecipeRecord>;
  /** day >= fromDay 的记录，按 day 倒序、id 倒序，最多 limit 条 */
  recent(fromDay: string, limit: number): Promise<RecipeRecord[]>;
  count(): Promise<number>;
  get(id: string): Promise<RecipeRecord | null>;
  remove(id: string): Promise<boolean>;
  /** 删掉几条，按给的编号顺序返回删掉的；不是数字的、别人的、别的插件的编号当作没有 */
  removeMany(ids: string[]): Promise<RecipeRecord[]>;
  /** day 和 settingsHash 都对上才返回 body（body 可以是空串）；否则 null */
  dailyContent(day: string, settingsHash: string): Promise<string | null>;
  /** 存 AI 写的内容：upsert (user_id, plugin_id, day) */
  saveDailyContent(day: string, settingsHash: string, body: string): Promise<void>;
  /** 这几天（fromDay 起、beforeDay 之前）出过的内容，新的在前；没写出来的那天不算 */
  dailyTexts(fromDay: string, beforeDay: string): Promise<Array<{ day: string; text: string }>>;
  /** 自己写好的内容最近一次出到哪了（这一天或之前）；AI 写的那几天不算；从没出过是 null */
  lastPoolContent(onOrBefore: string): Promise<PoolContent | null>;
  /** 存自己写好的内容出到哪了：同样按天 upsert，两台手机同时存也只有一行 */
  savePoolContent(content: PoolContent): Promise<void>;
}

function toRecord(r: Record<string, unknown>): RecipeRecord {
  return {
    id: String(r.id),
    day: String(r.day),
    data: r.data as Record<string, unknown>,
    createdAt: new Date(r.created_at as string),
  };
}

/** TypeORM 的 postgres 驱动对 DELETE 返回 [行, 受影响行数]，这里取行 */
function deletedRows(result: unknown): Array<Record<string, unknown>> {
  const rows = Array.isArray(result) && Array.isArray(result[0]) ? result[0] : result;
  return Array.isArray(rows) ? rows : [];
}

@Injectable()
export class RecipeRecordsService {
  constructor(private readonly dataSource: DataSource) {}

  /** 绑定 (userId, pluginId) 的句柄；所有查询都带这两个条件 */
  bookFor(userId: string, pluginId: string): RecipeRecordBook {
    const ds = this.dataSource;
    // pos、round 为空表示这一天是 AI 写的
    const upsertDaily = async (day: string, settingsHash: string, body: string, pos: number | null, round: number | null) => {
      await ds.query(
        `INSERT INTO plugin_daily_content (user_id, plugin_id, day, body, settings_hash, pool_pos, pool_round)
         VALUES ($1, $2, $3::date, $4, $5, $6, $7)
         ON CONFLICT (user_id, plugin_id, day)
         DO UPDATE SET body = EXCLUDED.body, settings_hash = EXCLUDED.settings_hash,
                       pool_pos = EXCLUDED.pool_pos, pool_round = EXCLUDED.pool_round, created_at = now()`,
        [userId, pluginId, day, body, settingsHash, pos, round],
      );
    };

    return {
      async add(day, values, fields, language) {
        // 1. 检查总量
        const [{ n }] = await ds.query(
          'SELECT count(*)::int AS n FROM plugin_records WHERE user_id = $1 AND plugin_id = $2',
          [userId, pluginId],
        ) as [{ n: number }];
        if (n >= RECIPE_LIMITS.records) {
          throw new RecipeRecordError(t('recipe.record.full', { max: RECIPE_LIMITS.records }, language));
        }

        // 2. 校验并归一化各字段值
        const data: Record<string, unknown> = {};
        for (const field of fields) {
          const rawVal = values[field.key];
          if (rawVal === undefined || rawVal === null || rawVal === '') continue;

          if (field.type === 'choice') {
            const str = String(rawVal);
            if (!field.options?.includes(str)) {
              const sep = language === 'zh' ? '、' : ', ';
              throw new RecipeRecordError(
                t('recipe.record.badChoice', { label: field.label, options: (field.options ?? []).join(sep) }, language),
              );
            }
            data[field.key] = str;
          } else if (field.type === 'boolean') {
            data[field.key] = rawVal === true || rawVal === 'true' || rawVal === 1 || rawVal === '1';
          } else if (field.type === 'number') {
            const num = Number(rawVal);
            // Infinity 存进 JSON 会变成 null，和 NaN 一样当成不对
            if (!Number.isFinite(num)) {
              throw new RecipeRecordError(t('recipe.record.badValue', { label: field.label }, language));
            }
            data[field.key] = num;
          } else {
            // text
            const str = String(rawVal);
            if (str.length > RECIPE_LIMITS.textValue) {
              throw new RecipeRecordError(
                t('recipe.record.tooLong', { label: field.label, max: RECIPE_LIMITS.textValue }, language),
              );
            }
            data[field.key] = str;
          }
        }

        if (Object.keys(data).length === 0) {
          throw new RecipeRecordError(t('recipe.record.empty', {}, language));
        }

        // 3. 写入
        const rows = await ds.query(
          `INSERT INTO plugin_records (user_id, plugin_id, day, data)
           VALUES ($1, $2, $3::date, $4)
           RETURNING id, day::text, data, created_at`,
          [userId, pluginId, day, JSON.stringify(data)],
        ) as Array<Record<string, unknown>>;
        return toRecord(rows[0]);
      },

      async recent(fromDay, limit) {
        const rows = await ds.query(
          `SELECT id, day::text, data, created_at
           FROM plugin_records
           WHERE user_id = $1 AND plugin_id = $2 AND day >= $3::date
           ORDER BY day DESC, id DESC
           LIMIT $4`,
          [userId, pluginId, fromDay, limit],
        ) as Array<Record<string, unknown>>;
        return rows.map(toRecord);
      },

      async count() {
        const [{ n }] = await ds.query(
          'SELECT count(*)::int AS n FROM plugin_records WHERE user_id = $1 AND plugin_id = $2',
          [userId, pluginId],
        ) as [{ n: number }];
        return n;
      },

      async get(id) {
        const rows = await ds.query(
          `SELECT id, day::text, data, created_at
           FROM plugin_records
           WHERE id = $1 AND user_id = $2 AND plugin_id = $3`,
          [id, userId, pluginId],
        ) as Array<Record<string, unknown>>;
        return rows.length > 0 ? toRecord(rows[0]) : null;
      },

      async remove(id) {
        // RETURNING 回来的行数就是删掉的条数，不依赖驱动怎么报"受影响行数"
        const result = await ds.query(
          'DELETE FROM plugin_records WHERE id = $1 AND user_id = $2 AND plugin_id = $3 RETURNING id',
          [id, userId, pluginId],
        ) as unknown;
        return deletedRows(result).length > 0;
      },

      async removeMany(ids) {
        // 按文字比编号：不是数字或太大的编号只是对不上，不会让整条语句报错
        const result = await ds.query(
          `DELETE FROM plugin_records
           WHERE user_id = $1 AND plugin_id = $2 AND id::text = ANY($3)
           RETURNING id, day::text, data, created_at`,
          [userId, pluginId, ids],
        ) as unknown;
        const removed = deletedRows(result).map(toRecord);
        return [...new Set(ids)].flatMap(id => removed.filter(r => r.id === id));
      },

      async dailyContent(day, settingsHash) {
        const rows = await ds.query(
          `SELECT body, settings_hash
           FROM plugin_daily_content
           WHERE user_id = $1 AND plugin_id = $2 AND day = $3::date`,
          [userId, pluginId, day],
        ) as Array<{ body: unknown; settings_hash: unknown }>;
        if (rows.length === 0) return null;
        const r = rows[0];
        if (r.settings_hash !== settingsHash) return null;
        return r.body as string;
      },

      saveDailyContent: (day, settingsHash, body) => upsertDaily(day, settingsHash, body, null, null),

      async dailyTexts(fromDay, beforeDay) {
        return await ds.query(
          `SELECT day::text, body AS text
           FROM plugin_daily_content
           WHERE user_id = $1 AND plugin_id = $2 AND day >= $3::date AND day < $4::date AND body <> ''
           ORDER BY day DESC`,
          [userId, pluginId, fromDay, beforeDay],
        ) as Array<{ day: string; text: string }>;
      },

      async lastPoolContent(onOrBefore) {
        const rows = await ds.query(
          `SELECT day::text, pool_round, pool_pos, settings_hash, body
           FROM plugin_daily_content
           WHERE user_id = $1 AND plugin_id = $2 AND day <= $3::date AND pool_pos IS NOT NULL
           ORDER BY day DESC
           LIMIT 1`,
          [userId, pluginId, onOrBefore],
        ) as Array<{ day: string; pool_round: number; pool_pos: number; settings_hash: string; body: string }>;
        const r = rows[0];
        return r ? { day: r.day, round: r.pool_round, pos: r.pool_pos, settingsHash: r.settings_hash, body: r.body } : null;
      },

      savePoolContent: ({ day, round, pos, settingsHash, body }) => upsertDaily(day, settingsHash, body, pos, round),
    };
  }

  /** 删这个插件的全部记录和每日内容缓存；传 manager 时在同一个事务里（卸载、删除插件时用） */
  async clear(userId: string, pluginId: string, manager?: EntityManager): Promise<void> {
    const executor = manager ?? this.dataSource;
    await executor.query(
      'DELETE FROM plugin_records WHERE user_id = $1 AND plugin_id = $2',
      [userId, pluginId],
    );
    await executor.query(
      'DELETE FROM plugin_daily_content WHERE user_id = $1 AND plugin_id = $2',
      [userId, pluginId],
    );
  }
}
