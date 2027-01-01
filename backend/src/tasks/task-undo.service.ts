import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { lockPlans } from './task-lock';
import { taskStatusText } from './task-status';

export interface TaskChangeContext {
  userId: string;
  batchKey: string;
  sourceMessageId?: string | null;
}

export type TaskSnapshot = Record<string, unknown>;

export interface TaskChangeOperationInput {
  kind: 'create' | 'update' | 'delete';
  taskId: string;
  before?: TaskSnapshot | null;
  after?: TaskSnapshot | null;
  payload?: Record<string, unknown> | null;
}

export interface TaskBrief {
  id: string;
  title: string;
  date: string;
  startTime: string | null;
  endTime: string | null;
  status: string;
}

export interface UndoResult {
  done?: true;
  error?: string;
  batchCreatedAt?: string;
  reverted?: { created: number; updated: number; deleted: number };
  removedTasks?: TaskBrief[];
  restoredTasks?: TaskBrief[];
}

export interface TaskSubtreeSnapshot {
  task: TaskSnapshot;
  descendants: TaskSnapshot[];
}

const TASK_COLUMNS = [
  'id',
  'user_id',
  'parent_id',
  'level',
  'title',
  'description',
  'period_start',
  'period_end',
  'start_time',
  'end_time',
  'estimated_duration_min',
  'status',
  'source',
  'source_message_id',
  'synced_to_system_calendar',
  'last_synced_at',
  'created_at',
  'updated_at',
  'plan_id',
  'plan_start_stage',
  'plan_started_on',
  'plan_practice',
  'plan_schedule',
  'original_date',
  'postpone_count',
  'completed_at',
  'outcome_note',
  'auto_split',
  'goal_id',
  'goal_ids',
  'dropped_goal_ids',
] as const;

// 加这几列之前记下的快照里没有它们，而它们不能为空
const MISSING: Partial<Record<(typeof TASK_COLUMNS)[number], unknown>> = { postpone_count: 0, goal_ids: [], dropped_goal_ids: [] };

// 统一按文本取日期和时间，快照写回时不会因为时区换算把日期挪一天
function taskSelect(alias = ''): string {
  const p = alias ? `${alias}.` : '';
  return [
    `${p}id::text AS id`,
    `${p}user_id::text AS user_id`,
    `${p}parent_id::text AS parent_id`,
    `${p}level`,
    `${p}title`,
    `${p}description`,
    `${p}period_start::text AS period_start`,
    `${p}period_end::text AS period_end`,
    `${p}start_time::text AS start_time`,
    `${p}end_time::text AS end_time`,
    `${p}estimated_duration_min`,
    `${p}status`,
    `${p}source`,
    `${p}source_message_id::text AS source_message_id`,
    `${p}synced_to_system_calendar`,
    `${p}last_synced_at::text AS last_synced_at`,
    `${p}created_at::text AS created_at`,
    `${p}updated_at::text AS updated_at`,
    `${p}plan_id`,
    `${p}plan_start_stage`,
    `${p}plan_started_on::text AS plan_started_on`,
    `${p}plan_practice`,
    `${p}plan_schedule`,
    `${p}original_date::text AS original_date`,
    `${p}postpone_count`,
    `${p}completed_at::text AS completed_at`,
    `${p}outcome_note`,
    `${p}auto_split`,
    `${p}goal_id::text AS goal_id`,
    `${p}goal_ids::text[] AS goal_ids`,
    `${p}dropped_goal_ids::text[] AS dropped_goal_ids`,
  ].join(', ');
}

function briefFromSnapshot(snapshot: TaskSnapshot): TaskBrief {
  return {
    id: String(snapshot.id),
    title: String(snapshot.title ?? ''),
    date: String(snapshot.period_start ?? ''),
    startTime: (snapshot.start_time as string | null) ?? null,
    endTime: (snapshot.end_time as string | null) ?? null,
    status: taskStatusText(Number(snapshot.status)),
  };
}

function jsonParam(value: unknown): string | null {
  return value === undefined || value === null ? null : JSON.stringify(value);
}

@Injectable()
export class TaskUndoService {
  constructor(private readonly dataSource: DataSource) {}

  async snapshotTask(manager: EntityManager, taskId: string, userId: string): Promise<TaskSnapshot | null> {
    const rows = await manager.query(
      `SELECT ${taskSelect()} FROM tasks WHERE id = $1 AND user_id = $2`,
      [taskId, userId],
    );
    return rows[0] ?? null;
  }

  // 删除任务前记下整棵子树：未完成的下级会被连带删除，已完成的下级会被解挂
  async captureTaskSubtree(manager: EntityManager, taskId: string, userId: string): Promise<TaskSubtreeSnapshot | null> {
    await this.detachLowerGoals(manager, userId);
    const task = await this.snapshotTask(manager, taskId, userId);
    if (!task) return null;
    const rows = await manager.query(
      `WITH RECURSIVE descendants AS (
        SELECT t.id, 1 AS depth FROM tasks t WHERE t.parent_id = $1 AND t.user_id = $2
        UNION ALL
        SELECT t.id, d.depth + 1 FROM tasks t JOIN descendants d ON t.parent_id = d.id WHERE t.user_id = $2
      )
      SELECT ${taskSelect('t')}, d.depth
      FROM tasks t JOIN descendants d ON t.id = d.id
      ORDER BY d.depth ASC, t.id ASC
      -- 快照也要锁住再读：不然记下的是打勾前的样子，撤销删除会把勾退掉
      FOR UPDATE OF t`,
      [taskId, userId],
    );
    const descendants = rows.map((row: Record<string, unknown>) => {
      const { depth: _depth, ...snapshot } = row;
      return snapshot;
    });
    return { task, descendants };
  }

  // 下级目标不跟着上级删。迁移以后还会有用 parent_id 挂着的（撤销写回的旧快照、发版窗口里旧版本建的），删之前改记到 goal_ids
  private async detachLowerGoals(manager: EntityManager, userId: string): Promise<void> {
    await manager.query(
      `UPDATE tasks c SET goal_ids = ARRAY[p.id], parent_id = NULL
       FROM tasks p
       WHERE c.parent_id = p.id AND c.user_id = $1 AND p.user_id = $1
         AND (CASE c.level WHEN 5 THEN 3 WHEN 2 THEN 2 WHEN 3 THEN 1 END)
           < (CASE p.level WHEN 1 THEN 4 WHEN 5 THEN 3 WHEN 2 THEN 2 END)`,
      [userId],
    );
  }

  // 删除任务及子树：任意深度的已完成后代保留并解除挂载，其余全删，挂在已完成后代下面的也删
  async deleteTaskSubtree(manager: EntityManager, taskId: string, userId: string): Promise<void> {
    await this.detachLowerGoals(manager, userId);
    // 全部后代要先一次取完：解挂以后就顺着 parent_id 找不到已完成后代下面的了
    const rows: Array<{ id: string; status: number }> = await manager.query(
      `WITH RECURSIVE descendants AS (
        SELECT id, status FROM tasks WHERE parent_id = $1 AND user_id = $2
        UNION ALL
        SELECT t.id, t.status FROM tasks t
        JOIN descendants d ON t.parent_id = d.id
        WHERE t.user_id = $2
      )
      -- 打勾不走每个用户那把锁：锁住再读，拿到的才是删的那一刻的状态
      SELECT id, status FROM tasks WHERE id IN (SELECT id FROM descendants) ORDER BY id FOR UPDATE`,
      [taskId, userId],
    );
    const done = rows.filter((row) => Number(row.status) === 2).map((row) => row.id);
    const rest = rows.filter((row) => Number(row.status) !== 2).map((row) => row.id);
    await manager.query('UPDATE tasks SET parent_id = NULL WHERE id = ANY($1::bigint[])', [done]);
    await manager.query('DELETE FROM tasks WHERE id = ANY($1::bigint[])', [rest]);
    await manager.query('DELETE FROM tasks WHERE id = $1 AND user_id = $2', [taskId, userId]);
  }

  // 一条条删掉，连同下面没做完的；给了 change 就记进这一批，撤销时一起回来
  async removeTasks(manager: EntityManager, taskIds: string[], userId: string, change?: TaskChangeContext): Promise<void> {
    for (const taskId of taskIds) {
      const tree = await this.captureTaskSubtree(manager, taskId, userId);
      await this.deleteTaskSubtree(manager, taskId, userId);
      if (change) await this.recordOperation(manager, change, { kind: 'delete', taskId, payload: { ...tree } });
    }
  }

  // 在任务改动的同一个事务里记一条操作；批次在第一次改动时懒创建
  async recordOperation(
    manager: EntityManager,
    context: TaskChangeContext,
    operation: TaskChangeOperationInput,
  ): Promise<void> {
    const batchRows = await manager.query(
      `INSERT INTO task_undo_batches (user_id, batch_key, source_message_id)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id, batch_key) DO UPDATE SET user_id = EXCLUDED.user_id
       RETURNING id`,
      [context.userId, context.batchKey, context.sourceMessageId ?? null],
    );
    const batchId = String(batchRows[0].id);
    await manager.query(
      `INSERT INTO task_undo_operations (batch_id, kind, task_id, before_state, after_state, payload)
       VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6::jsonb)`,
      [
        batchId,
        operation.kind,
        operation.taskId,
        jsonParam(operation.before),
        jsonParam(operation.after),
        jsonParam(operation.payload),
      ],
    );
  }

  async undoLastChange(userId: string, currentBatchKey?: string): Promise<UndoResult> {
    return this.dataSource.transaction(async (manager) => {
      // 挑批次之前就拿：不然看不到正在写的那一批，会越过它去撤更早的
      await lockPlans(manager, userId);
      const params: unknown[] = [userId];
      let exclude = '';
      if (currentBatchKey) {
        params.push(currentBatchKey);
        exclude = `AND b.batch_key <> $${params.length}`;
      }
      const batches = await manager.query(
        `SELECT b.id, b.created_at FROM task_undo_batches b
         WHERE b.user_id = $1 AND b.undone_at IS NULL ${exclude}
           AND EXISTS (SELECT 1 FROM task_undo_operations o WHERE o.batch_id = b.id)
         ORDER BY b.id DESC
         LIMIT 1
         FOR UPDATE`,
        params,
      );
      if (!batches.length) return { error: '没有可以撤销的修改' };

      const batchId = String(batches[0].id);
      const createdAt = batches[0].created_at;
      const batchCreatedAt = createdAt instanceof Date ? createdAt.toISOString() : new Date(String(createdAt)).toISOString();
      const operations = await manager.query(
        `SELECT id, kind, task_id::text AS task_id, before_state, after_state, payload
         FROM task_undo_operations
         WHERE batch_id = $1
         ORDER BY id DESC`,
        [batchId],
      );

      let created = 0;
      let updated = 0;
      let deleted = 0;
      const removedTasks: TaskBrief[] = [];
      const restoredTasks: TaskBrief[] = [];

      for (const operation of operations) {
        if (operation.kind === 'create') {
          // 新建的任务之后可能被夜间排期等外部路径挂上子任务；按删除任务的规则处理整棵子树，避免外键阻挡撤销
          await this.deleteTaskSubtree(manager, operation.task_id, userId);
          created++;
          if (operation.after_state) removedTasks.push(briefFromSnapshot(operation.after_state));
        } else if (operation.kind === 'update') {
          if (operation.before_state) {
            await this.restoreSnapshot(manager, operation.before_state);
            restoredTasks.push(briefFromSnapshot(operation.before_state));
          }
          updated++;
        } else if (operation.kind === 'delete') {
          const payload = (operation.payload ?? {}) as { task?: TaskSnapshot; descendants?: TaskSnapshot[] };
          if (payload.task) {
            await this.restoreSnapshot(manager, payload.task);
            restoredTasks.push(briefFromSnapshot(payload.task));
          }
          for (const descendant of payload.descendants ?? []) {
            await this.restoreSnapshot(manager, descendant);
            restoredTasks.push(briefFromSnapshot(descendant));
          }
          deleted++;
        }
      }

      await manager.query('UPDATE task_undo_batches SET undone_at = now() WHERE id = $1', [batchId]);
      return {
        done: true,
        batchCreatedAt,
        reverted: { created, updated, deleted },
        removedTasks,
        restoredTasks,
      };
    });
  }

  private async restoreSnapshot(manager: EntityManager, snapshot: TaskSnapshot): Promise<void> {
    const values = TASK_COLUMNS.map((column) => snapshot[column] ?? MISSING[column] ?? null);
    const placeholders = TASK_COLUMNS.map((_, index) => `$${index + 1}`).join(', ');
    const updates = TASK_COLUMNS.filter((column) => column !== 'id')
      .map((column) => `${column} = EXCLUDED.${column}`)
      .join(', ');
    await manager.query(
      `INSERT INTO tasks (${TASK_COLUMNS.join(', ')})
       VALUES (${placeholders})
       ON CONFLICT (id) DO UPDATE SET ${updates}
       WHERE tasks.user_id = EXCLUDED.user_id`,
      values,
    );
  }
}
