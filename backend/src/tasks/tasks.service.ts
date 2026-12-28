import { randomUUID } from 'crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, In } from 'typeorm';
import { Task } from './entities/task.entity';
import { TaskChangeContext, TaskUndoService, UndoResult } from './task-undo.service';
import { taskNotFound } from './task-errors';
import { withTaskHistory } from './task-history';
import { buildMonthlyReview, shiftMonth } from './monthly-review';
import type { MonthlyReview } from './monthly-review';
import {
  PAGE_CONTEXT_MAX_DESCRIPTION,
  PAGE_CONTEXT_MAX_TASKS,
  PageContextRequest,
  PageContextTaskBrief,
  ResolvedPageContext,
} from './page-context';
import { t } from '../i18n/messages';

// 任务最初定在哪天：延期过的看初定日期
const FIRST_DATE = 'COALESCE(t.original_date, t.period_start)';

export interface TurnChanges {
  created: number;
  updated: number;
  deleted: number;
  undone: boolean;
}

@Injectable()
export class TasksService {
  constructor(
    @InjectRepository(Task)
    private readonly taskRepo: Repository<Task>,
    private readonly dataSource: DataSource,
    private readonly taskUndoService: TaskUndoService,
  ) {}

  async getTodayTasks(userId: string, date: string): Promise<Task[]> {
    return this.taskRepo.find({
      where: { userId, level: 4, periodStart: date },
      order: { startTime: 'ASC' },
    });
  }

  async getTasksByDate(userId: string, date: string): Promise<Task[]> {
    return this.taskRepo.find({
      where: { userId, level: 4, periodStart: date },
      order: { startTime: 'ASC' },
    });
  }

  async getCalendarMarks(userId: string, month: string): Promise<Record<string, number>> {
    const [year, mon] = month.split('-');
    const startDate = `${year}-${mon}-01`;
    const lastDay = new Date(parseInt(year), parseInt(mon), 0).getDate();
    const endDate = `${year}-${mon}-${String(lastDay).padStart(2, '0')}`;

    const tasks = await this.taskRepo
      .createQueryBuilder('t')
      .select("to_char(t.period_start, 'YYYY-MM-DD')", 'date')
      .addSelect('COUNT(*)', 'count')
      .where('t.user_id = :userId', { userId })
      .andWhere('t.level = 4')
      .andWhere('t.period_start BETWEEN :startDate AND :endDate', { startDate, endDate })
      .andWhere('t.status != 3')
      .groupBy('t.period_start')
      .getRawMany();

    const marks: Record<string, number> = {};
    for (const row of tasks) {
      marks[row.date] = parseInt(row.count);
    }
    return marks;
  }

  // 一个月的复盘；month 和 today 都按用户时区算好传进来
  async getMonthlyReview(
    userId: string,
    month: string,
    today: string,
  ): Promise<{ month: string; previousMonth: string | null; nextMonth: string | null } & MonthlyReview> {
    const monthStart = `${month}-01`;
    const nextMonth = shiftMonth(month, 1);
    const daily = () => this.taskRepo.createQueryBuilder('t').where('t.user_id = :userId AND t.level = 4 AND t.status != 3', { userId });
    const [tasks, hasEarlier] = await Promise.all([
      daily()
        .select(['t.id', 't.title', 't.periodStart', 't.startTime', 't.status', 't.originalDate', 't.postponeCount'])
        .andWhere(`${FIRST_DATE} >= :monthStart AND ${FIRST_DATE} < :monthEnd`, { monthStart, monthEnd: `${nextMonth}-01` })
        .orderBy('t.id', 'ASC')
        .getMany(),
      daily().andWhere(`${FIRST_DATE} < :monthStart`, { monthStart }).getExists(),
    ]);
    return {
      month,
      previousMonth: hasEarlier ? shiftMonth(month, -1) : null,
      nextMonth: month < today.slice(0, 7) ? nextMonth : null,
      ...buildMonthlyReview(tasks, today),
    };
  }

  // 聊天框附带的「用户此刻正在看什么」：只读当前用户自己的数据，任务不存在和不属于当前用户时结果完全相同
  async resolvePageContext(userId: string, request: PageContextRequest): Promise<ResolvedPageContext> {
    const brief = (task: Task): PageContextTaskBrief => ({
      id: String(task.id),
      title: task.title,
      startTime: task.startTime ? task.startTime.slice(0, 5) : null,
      endTime: task.endTime ? task.endTime.slice(0, 5) : null,
      estimatedDurationMin: task.estimatedDurationMin ?? null,
      status: task.status,
    });

    if (request.type === 'calendar') {
      const date = String(request.date);
      const all = await this.taskRepo.find({
        where: { userId, level: 4, periodStart: date },
        order: { startTime: 'ASC', id: 'ASC' },
      });
      const shown = all.slice(0, PAGE_CONTEXT_MAX_TASKS);
      return { kind: 'calendar', date, tasks: shown.map(brief), omitted: all.length - shown.length };
    }

    const task = await this.taskRepo.findOne({ where: { id: String(request.taskId), userId } });
    if (!task) return { kind: 'task-missing' };
    // getAncestorChain 返回的是原始数据库行（下划线列名），类型标成 Task[] 并不准确
    const chain = (await this.getAncestorChain(String(task.id))) as unknown as Array<Record<string, unknown>>;
    const ancestors = chain
      .filter((row) => String(row.id) !== String(task.id) && String(row.user_id) === String(userId))
      .map((row) => ({ level: Number(row.level), title: String(row.title) }));
    const characters = Array.from(task.description ?? '');
    const truncated = characters.length > PAGE_CONTEXT_MAX_DESCRIPTION;
    return {
      kind: 'task',
      task: {
        ...brief(task),
        level: task.level,
        periodStart: task.periodStart,
        periodEnd: task.periodEnd,
        description: task.description ? characters.slice(0, PAGE_CONTEXT_MAX_DESCRIPTION).join('') : null,
        descriptionTruncated: truncated,
      },
      ancestors,
    };
  }

  async getTaskById(userId: string, taskId: string): Promise<Task & { ancestors?: Task[] }> {
    const task = await this.taskRepo.findOne({ where: { id: taskId, userId } });
    if (!task) return null;

    const ancestors = await this.getAncestorChain(taskId);
    return { ...task, ancestors };
  }

  // 聊天回合结束时取任务的最终状态出卡片；删掉的自然取不到
  async getTasksByIds(userId: string, ids: string[]): Promise<Task[]> {
    if (ids.length === 0) return [];
    return this.taskRepo.find({ where: { userId, id: In(ids) } });
  }

  // 按触发改动的用户消息统计这一轮实际做了什么，聊天历史里带给模型
  async summarizeChanges(userId: string, sourceMessageIds: string[]): Promise<Map<string, TurnChanges>> {
    if (sourceMessageIds.length === 0) return new Map();
    const rows = await this.dataSource.query(
      `SELECT b.source_message_id::text AS id,
         COUNT(DISTINCT o.task_id) FILTER (WHERE o.kind = 'create')::int AS created,
         COUNT(DISTINCT o.task_id) FILTER (WHERE o.kind = 'update' AND NOT EXISTS (
           SELECT 1 FROM task_undo_operations c
           WHERE c.batch_id = o.batch_id AND c.kind = 'create' AND c.task_id = o.task_id))::int AS updated,
         COUNT(DISTINCT o.task_id) FILTER (WHERE o.kind = 'delete')::int AS deleted,
         bool_and(b.undone_at IS NOT NULL) AS undone
       FROM task_undo_batches b JOIN task_undo_operations o ON o.batch_id = b.id
       WHERE b.user_id = $1 AND b.source_message_id = ANY($2::bigint[])
       GROUP BY b.source_message_id`,
      [userId, sourceMessageIds],
    );
    return new Map(rows.map(({ id, ...changes }: TurnChanges & { id: string }) => [id, changes]));
  }

  async getAncestorChain(taskId: string): Promise<Task[]> {
    const result = await this.dataSource.query(
      `WITH RECURSIVE ancestor_chain AS (
        SELECT * FROM tasks WHERE id = $1
        UNION ALL
        SELECT t.* FROM tasks t
        JOIN ancestor_chain a ON t.id = a.parent_id
      )
      SELECT * FROM ancestor_chain ORDER BY level ASC`,
      [taskId],
    );
    return result;
  }

  async getHierarchy(userId: string, year: number) {
    const startDate = `${year}-01-01`;
    const endDate = `${year}-12-31`;
    return this.taskRepo
      .createQueryBuilder('t')
      .where('t.user_id = :userId', { userId })
      .andWhere('t.level IN (1, 2, 3)')
      .andWhere('t.period_start BETWEEN :startDate AND :endDate', { startDate, endDate })
      .orderBy('t.level', 'ASC')
      .addOrderBy('t.period_start', 'ASC')
      .getMany();
  }

  async createTask(data: Partial<Task>, change?: TaskChangeContext): Promise<Task> {
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(Task);
      const task = await repo.save(repo.create(data));
      if (change) {
        const after = await this.taskUndoService.snapshotTask(manager, task.id, task.userId);
        await this.taskUndoService.recordOperation(manager, change, {
          kind: 'create',
          taskId: String(task.id),
          after,
        });
      }
      return task;
    });
  }

  async updateTask(taskId: string, userId: string, fields: Partial<Task>, change?: TaskChangeContext): Promise<Task | null> {
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(Task);
      const existing = await repo.findOne({ where: { id: taskId, userId } });
      if (!existing) return null;
      const before = change ? await this.taskUndoService.snapshotTask(manager, taskId, userId) : null;
      await repo.update({ id: taskId, userId }, withTaskHistory(fields));
      const updated = await repo.findOne({ where: { id: taskId, userId } });
      if (change) {
        const after = await this.taskUndoService.snapshotTask(manager, taskId, userId);
        await this.taskUndoService.recordOperation(manager, change, {
          kind: 'update',
          taskId: String(taskId),
          before,
          after,
        });
      }
      return updated;
    });
  }

  // 带条件的一次更新：聊天同时把任务取消（status=3）时，不会被覆盖成已完成
  async setDailyTaskCompletion(taskId: string, userId: string, completed: boolean): Promise<Task> {
    const result = await this.taskRepo.update(
      { id: taskId, userId, level: 4, status: In([1, 2]) },
      withTaskHistory({ status: completed ? 2 : 1 }),
    );
    const task = await this.taskRepo.findOne({ where: { id: taskId, userId } });
    if (!task) throw new NotFoundException(t('task.notFound'));
    if (result.affected) return task;
    throw new BadRequestException(task.level !== 4 ? t('task.onlyDayCheckable') : t('task.cancelledNotCheckable'));
  }

  async deleteTask(taskId: string, userId: string, change?: TaskChangeContext): Promise<boolean> {
    return this.dataSource.transaction(async (manager) => {
      const tree = await this.taskUndoService.captureTaskSubtree(manager, taskId, userId);
      if (!tree) return false;

      // 已完成的下级保留（parent_id 置 null），未完成的级联删除
      await this.taskUndoService.deleteTaskSubtree(manager, taskId, userId);
      if (change) {
        await this.taskUndoService.recordOperation(manager, change, {
          kind: 'delete',
          taskId: String(taskId),
          payload: { task: tree.task, descendants: tree.descendants },
        });
      }
      return true;
    });
  }

  // 用户在日历页或详情页直接删除一条日级任务：先对该行加锁再判断，并发的第二次删除会等到第一次提交后发现任务已经不在；
  // 删除记成单独的一批（没有来源消息），之后可以被「撤销上一次修改」恢复
  async deleteDailyTask(taskId: string, userId: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const locked: Array<{ level: number }> = await manager.query(
        'SELECT level FROM tasks WHERE id = $1 AND user_id = $2 FOR UPDATE',
        [taskId, userId],
      );
      if (locked.length === 0) throw taskNotFound();
      if (Number(locked[0].level) !== 4) throw new BadRequestException(t('task.onlyDayDeletable'));

      const tree = await this.taskUndoService.captureTaskSubtree(manager, taskId, userId);
      if (!tree) throw taskNotFound();
      await this.taskUndoService.deleteTaskSubtree(manager, taskId, userId);
      await this.taskUndoService.recordOperation(
        manager,
        { userId, batchKey: randomUUID(), sourceMessageId: null },
        { kind: 'delete', taskId: String(taskId), payload: { task: tree.task, descendants: tree.descendants } },
      );
    });
  }

  async undoLastChange(userId: string, currentBatchKey?: string): Promise<UndoResult> {
    return this.taskUndoService.undoLastChange(userId, currentBatchKey);
  }

  async getUpcomingDailyTasks(userId: string, startDate: string, endDate: string): Promise<Task[]> {
    return this.taskRepo.find({
      where: { userId, level: 4 },
      order: { periodStart: 'ASC', startTime: 'ASC' },
    }).then(tasks => tasks.filter(t =>
      t.periodStart >= startDate && t.periodStart <= endDate && t.status !== 3,
    ));
  }

  async getMonthTasks(userId: string, monthStart: string, monthEnd: string): Promise<Task[]> {
    return this.taskRepo
      .createQueryBuilder('t')
      .where('t.user_id = :userId', { userId })
      .andWhere('t.period_start <= :monthEnd', { monthEnd })
      .andWhere('t.period_end >= :monthStart', { monthStart })
      .orderBy('t.level', 'ASC')
      .addOrderBy('t.period_start', 'ASC')
      .getMany();
  }

  async findActiveGoalWithPlan(userId: string, planId: string): Promise<Task | null> {
    return this.taskRepo.findOne({
      where: { userId, planId, status: 1 },
    });
  }
}
