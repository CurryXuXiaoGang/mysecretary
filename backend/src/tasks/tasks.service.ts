import { randomUUID } from 'crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, EntityManager, In, MoreThanOrEqual } from 'typeorm';
import { AnalyticsService } from '../analytics/analytics.service';
import { addDays, clockIn } from '../common/clock.util';
import { dateToCN, todayCN } from '../common/date.util';
import { Task } from './entities/task.entity';
import { TaskChangeContext, TaskUndoService, UndoResult } from './task-undo.service';
import { TaskUpdateError, taskNotFound } from './task-errors';
import { bySize, GOAL_LEVELS, goalRank, isGoal, isSplit } from './goal-levels';
import { cleanNote, withTaskHistory } from './task-history';
import { lockPlanRows, lockPlans } from './task-lock';
import { isUpcomingPractice } from './task-plan.service';
import { buildMonthlyReview, buildReviewGoals, MAX_GOALS, toReviewGoal } from './monthly-review';
import type { GoalOutcome, MonthlyReview, ReviewGoal, ReviewGoals } from './monthly-review';
import { requirePeriod, shiftPeriod, VIEW_RANK } from './review-period';
import type { Period, ReviewView } from './review-period';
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

// 列到期目标时列到视图这一级为止，之前、以后到期只列这一级
const listedLevels = (view: ReviewView): number[] => GOAL_LEVELS.filter((level) => goalRank(level) <= VIEW_RANK[view]);

// 目标详情最多列几条归到它的事
const MAX_LINKED = 20;

type GoalBrief = Pick<Task, 'id' | 'title' | 'level'> & { outcome?: 'achieved' | 'missed' };
// 标过结果的带上是哪一种：选目标时要写在后面
const OUTCOMES: Record<number, 'achieved' | 'missed'> = { 2: 'achieved', 4: 'missed' };
const goalBrief = ({ id, title, level, status }: GoalBrief & { status?: number }): GoalBrief => ({
  id: String(id), title, level: Number(level), ...(OUTCOMES[Number(status)] ? { outcome: OUTCOMES[Number(status)] } : {}),
});

/** 任务详情页多返回的：日级任务有 goal、goalOptions，目标有 split、outcome、practices、linked */
export interface TaskDetailExtras {
  goal?: (GoalBrief & { from: 'split' | 'link' }) | null;
  goalOptions?: GoalBrief[];
  split?: boolean;
  outcome?: GoalOutcome;
  practices?: number;
  linked?: { total: number; done: number; tasks: Array<Pick<Task, 'id' | 'title' | 'periodStart' | 'status'>> };
}

export type PeriodReview = { view: ReviewView; period: string; start: string; end: string; previous: string | null; next: string | null }
  & MonthlyReview & ReviewGoals
  & { overdueGoals: ReviewGoal[]; overdueCount: number; laterGoals: ReviewGoal[]; laterCount: number };

export interface TurnChanges {
  created: number;
  updated: number;
  deleted: number;
  undone: boolean;
}

// 改了这几样算改期
const SCHEDULE_FIELDS: ReadonlyArray<keyof Task> = ['periodStart', 'periodEnd', 'startTime', 'endTime'];

// 比排的日子晚几天，早了是负数。时区来自用户资料，写错了的算不出来，不带这一项
function daysFromPlan(periodStart: string, timezone?: string): { days_from_plan?: number } {
  try {
    return { days_from_plan: Math.round((Date.parse(todayCN(timezone)) - Date.parse(periodStart)) / 86_400_000) };
  } catch {
    return {};
  }
}

@Injectable()
export class TasksService {
  constructor(
    @InjectRepository(Task)
    private readonly taskRepo: Repository<Task>,
    private readonly dataSource: DataSource,
    private readonly taskUndoService: TaskUndoService,
    private readonly analytics: AnalyticsService,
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

  // 没有取消的年、季、月、周目标
  private reviewGoals(userId: string) {
    return this.taskRepo.createQueryBuilder('t').where('t.user_id = :userId AND t.level IN (:...levels) AND t.status != 3', { userId, levels: GOAL_LEVELS });
  }

  // 这些级别里到期日符合条件的目标，大的在前，同级到期早的在前
  private async goalsDue(userId: string, levels: number[], due: string, params: object): Promise<Task[]> {
    const goals = await this.reviewGoals(userId)
      .select(['t.id', 't.title', 't.level', 't.periodStart', 't.periodEnd', 't.status', 't.outcomeNote', 't.autoSplit', 't.planSchedule'])
      .andWhere(`t.level IN (:...due) AND ${due}`, { due: levels, ...params })
      .orderBy('t.period_end', 'ASC')
      .addOrderBy('t.id', 'ASC')
      .getMany();
    return goals.sort(bySize);
  }

  private goalsIn(userId: string, { view, start, end }: Period) {
    return this.goalsDue(userId, listedLevels(view), 't.period_end BETWEEN :start AND :end', { start, end });
  }

  // 照计划排的目标还有几次没到钟点的练习，记成没做到会一起删掉（见 endPlanEarly）
  private async practiceCounts(userId: string, goals: Task[], today: string, timezone?: string): Promise<Map<string, number>> {
    const ids = goals.filter((goal) => goal.planSchedule).map((goal) => goal.id);
    const counts = new Map<string, number>();
    if (ids.length === 0) return counts;
    const clock = clockIn(new Date(), timezone || 'Asia/Shanghai');
    for (const task of await this.taskRepo.find({ where: { userId, parentId: In(ids), status: 1 } })) {
      if (isUpcomingPractice(task, { today, clock })) counts.set(task.parentId, (counts.get(task.parentId) ?? 0) + 1);
    }
    return counts;
  }

  // 这一期到期的目标和它们的结果
  async getReviewGoals(userId: string, periodKey: string, today: string, timezone?: string): Promise<ReviewGoals> {
    const goals = await this.goalsIn(userId, requirePeriod(periodKey));
    return buildReviewGoals(goals, today, await this.practiceCounts(userId, goals.slice(0, MAX_GOALS), today, timezone));
  }

  // 之前到期还没结果的、以后到期的：只在看当前这一期时有，只列和视图同级的
  private async otherGoals(userId: string, { view, start, end }: Period, today: string, timezone?: string) {
    const levels = listedLevels(view).filter((level) => goalRank(level) === VIEW_RANK[view]);
    const current = start <= today && today <= end;
    const [overdue, later] = current
      ? await Promise.all([
          this.goalsDue(userId, levels, 't.period_end < :start AND t.status = 1', { start }),
          this.goalsDue(userId, levels, 't.period_end > :end', { end }),
        ])
      : [[], []];
    const shown = (goals: Task[]) => goals.slice(0, MAX_GOALS);
    const practices = await this.practiceCounts(userId, [...shown(overdue), ...shown(later)], today, timezone);
    const list = (goals: Task[]) => shown(goals).map((goal) => toReviewGoal(goal, today, practices.get(goal.id) ?? 0));
    return { overdueGoals: list(overdue), overdueCount: overdue.length, laterGoals: list(later), laterCount: later.length };
  }

  // 一期（周、月、季、年）的复盘；periodKey 是周期编号，today 按用户时区算好传进来
  async getMonthlyReview(userId: string, periodKey: string, today: string, timezone?: string): Promise<PeriodReview> {
    const period = requirePeriod(periodKey);
    const { view, key, start, end } = period;
    const daily = () => this.taskRepo.createQueryBuilder('t').where('t.user_id = :userId AND t.level = 4 AND t.status != 3', { userId });
    const [tasks, hasEarlierTask, hasEarlierGoal, goals, others] = await Promise.all([
      daily()
        .select(['t.id', 't.title', 't.periodStart', 't.startTime', 't.status', 't.originalDate', 't.postponeCount'])
        .andWhere(`${FIRST_DATE} BETWEEN :start AND :end`, { start, end })
        .orderBy('t.id', 'ASC')
        .getMany(),
      daily().andWhere(`${FIRST_DATE} < :start`, { start }).getExists(),
      this.reviewGoals(userId).andWhere('t.level IN (:...due) AND t.period_end < :start', { due: listedLevels(view), start }).getExists(),
      this.getReviewGoals(userId, key, today, timezone),
      this.otherGoals(userId, period, today, timezone),
    ]);
    return {
      view,
      period: key,
      start,
      end,
      previous: hasEarlierTask || hasEarlierGoal ? shiftPeriod(period, -1).key : null,
      next: end < today ? shiftPeriod(period, 1).key : null,
      ...buildMonthlyReview(tasks, today),
      ...goals,
      ...others,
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
    const chain = (await this.getAncestorChain(userId, String(task.id))) as unknown as Array<Record<string, unknown>>;
    const ancestors = chain
      .filter((row) => String(row.id) !== String(task.id))
      .map((row) => ({ level: Number(row.level), title: String(row.title) }));
    const characters = Array.from(task.description ?? '');
    const truncated = characters.length > PAGE_CONTEXT_MAX_DESCRIPTION;
    // 日级任务：带上归属目标的标题（隐私政策只带标题）
    let goalTitle: string | null = null;
    if (task.level === 4 && task.goalId) {
      const goal = await this.taskRepo.findOne({ where: { id: task.goalId, userId } });
      goalTitle = goal?.title ?? null;
    }
    return {
      kind: 'task',
      task: {
        ...brief(task),
        level: task.level,
        periodStart: task.periodStart,
        periodEnd: task.periodEnd,
        description: task.description ? characters.slice(0, PAGE_CONTEXT_MAX_DESCRIPTION).join('') : null,
        descriptionTruncated: truncated,
        ...(task.level === 4 ? { goalTitle } : {}),
        ...(isGoal(task.level) ? { autoSplit: task.autoSplit } : {}),
      },
      ancestors,
    };
  }

  async getTaskById(userId: string, taskId: string): Promise<Task & { ancestors?: Task[]; planStopped?: boolean }> {
    const task = await this.taskRepo.findOne({ where: { id: taskId, userId } });
    if (!task) return null;

    const ancestors = await this.getAncestorChain(userId, taskId);
    return { ...task, ancestors, ...(await this.planStopped([task, ...ancestors]) ? { planStopped: true } : {}) };
  }

  /** 这个任务（或它上面的目标）照着市场插件里的计划练，而那份计划停用了：审核下架、作者注销、新版去掉了计划 */
  private async planStopped(chain: Task[]): Promise<boolean> {
    // 上面那串目标是直接查出来的行，列名是 plan_id
    const planId = chain.map((t) => t.planId ?? (t as unknown as { plan_id?: string | null }).plan_id).find((id) => id?.startsWith('m-'));
    if (!planId) return false;
    const usable = await this.taskRepo.query(
      `SELECT 1 FROM market_plugins WHERE id = $1 AND state <> 'blocked' AND jsonb_exists(package, 'plan')`, [planId],
    );
    return usable.length === 0;
  }

  // 详情页：任务本身和上级链，再加归属或归到它的事
  async getTaskDetail(userId: string, taskId: string, timezone?: string): Promise<(Task & { ancestors?: Task[] } & TaskDetailExtras) | null> {
    const task = await this.getTaskById(userId, taskId);
    if (!task) return null;
    if (task.level === 4) return { ...task, ...(await this.goalOfDaily(userId, task)) };
    if (!isGoal(task.level)) return task;
    return { ...task, ...(await this.goalDetail(userId, task, timezone)) };
  }

  private async goalOfDaily(userId: string, task: Task & { ancestors?: Task[] }): Promise<TaskDetailExtras> {
    if (task.parentId) {
      // ancestors 是原始数据库行（下划线列名），大的在前：最后一个目标就是最近的那个
      const rows = (task.ancestors ?? []) as unknown as GoalBrief[];
      const goal = rows.filter((row) => isGoal(Number(row.level))).pop();
      return { goal: goal ? { ...goalBrief(goal), from: 'split' } : null, goalOptions: [] };
    }
    // 目标删了 goalId 还留着，连不上就是没归
    const linked = task.goalId
      ? await this.taskRepo.findOne({ where: { id: task.goalId, userId, level: In(GOAL_LEVELS) } })
      : null;
    // 现在的日期和最初安排的日期，包含任一个的都算；标过结果的也能归
    const covering = await this.reviewGoals(userId)
      .andWhere('(t.period_start <= :date AND t.period_end >= :date OR t.period_start <= :first AND t.period_end >= :first)', {
        date: task.periodStart, first: task.originalDate ?? task.periodStart,
      })
      .orderBy('t.period_end', 'ASC')
      .addOrderBy('t.id', 'ASC')
      .getMany();
    const options = linked && !covering.some((goal) => goal.id === linked.id) ? [...covering, linked] : covering;
    return {
      goal: linked ? { ...goalBrief(linked), from: 'link' } : null,
      goalOptions: options.sort(bySize).map(goalBrief),
    };
  }

  private async goalDetail(userId: string, goal: Task, timezone?: string): Promise<TaskDetailExtras> {
    const today = todayCN(timezone);
    const practices = await this.practiceCounts(userId, [goal], today, timezone);
    const { split, outcome, practices: count } = toReviewGoal(goal, today, practices.get(goal.id) ?? 0);
    // 从它拆出来的和归到它的日级任务，不含取消的
    const where = [{ parentId: goal.id }, { goalId: goal.id }].map((of) => ({ ...of, userId, level: 4, status: In([1, 2]) }));
    const [[tasks, total], done] = await Promise.all([
      this.taskRepo.findAndCount({
        select: { id: true, title: true, periodStart: true, status: true },
        where,
        order: { periodStart: 'DESC', startTime: 'DESC', id: 'DESC' },
        take: MAX_LINKED,
      }),
      this.taskRepo.count({ where: where.map((of) => ({ ...of, status: 2 })) }),
    ]);
    return {
      split,
      outcome,
      practices: count,
      linked: { total, done, tasks: tasks.map(({ id, title, periodStart, status }) => ({ id, title, periodStart, status })) },
    };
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

  async getAncestorChain(userId: string, taskId: string): Promise<Task[]> {
    const result = await this.dataSource.query(
      `WITH RECURSIVE ancestor_chain AS (
        SELECT * FROM tasks WHERE id = $1 AND user_id = $2
        UNION ALL
        SELECT t.* FROM tasks t
        JOIN ancestor_chain a ON t.id = a.parent_id AND t.user_id = $2
      )
      SELECT * FROM ancestor_chain`,
      [taskId, userId],
    );
    return result.sort(bySize);
  }

  async getHierarchy(userId: string, year: number) {
    const startDate = `${year}-01-01`;
    const endDate = `${year}-12-31`;
    const goals = await this.taskRepo
      .createQueryBuilder('t')
      .where('t.user_id = :userId', { userId })
      .andWhere('t.level IN (:...levels)', { levels: GOAL_LEVELS })
      .andWhere('t.period_start BETWEEN :startDate AND :endDate', { startDate, endDate })
      .orderBy('t.period_start', 'ASC')
      .getMany();
    return goals.sort(bySize);
  }

  async createTask(data: Partial<Task>, change?: TaskChangeContext): Promise<Task> {
    const created = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(Task);
      const task = await repo.save(repo.create(await this.placeUnderGoal(manager, data)));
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
    // 只有聊天会走到这里；照练习计划排的走 TaskPlanService，在那边记
    void this.analytics.record(created.userId, 'task_created', { level: created.level, via: 'chat' });
    return created;
  }

  // 归属只记在不是从目标拆出来的日级任务上。挂到不拆的目标下面等于把它拆了，所以改记成归属
  private async placeUnderGoal(manager: EntityManager, data: Partial<Task>): Promise<Partial<Task>> {
    const daily = data.level === 4;
    if (data.goalId) {
      if (!daily || data.parentId) throw new TaskUpdateError('task.badGoal');
      await this.requireGoal(manager, data.userId, data.goalId);
    }
    // 上级得是自己的任务：编号是模型给的
    let parent: Task | null = null;
    if (data.parentId) {
      parent = /^\d{1,18}$/.test(data.parentId) ? await manager.getRepository(Task).findOne({ where: { id: data.parentId, userId: data.userId } }) : null;
      if (!parent) throw new TaskUpdateError('task.badParent');
    }
    if (!daily) return data;

    const task = { ...data, autoSplit: null };
    if (!parent || !isGoal(parent.level) || isSplit(parent)) return task;
    await this.requireGoal(manager, task.userId, parent.id);
    return { ...task, parentId: null, goalId: parent.id };
  }

  // 自己的、没有取消的目标；keep 是已经归着的那个，取消了也能原样留着。编号是模型或客户端给的，不像编号的不拿去查
  private async requireGoal(manager: EntityManager, userId: string, goalId: string, keep?: string | null): Promise<void> {
    const goal = /^\d{1,18}$/.test(goalId) ? await manager.getRepository(Task).findOne({ where: { id: goalId, userId } }) : null;
    if (!goal || !isGoal(goal.level) || (goal.status === 3 && goal.id !== keep)) throw new TaskUpdateError('task.badGoal');
  }

  // 改成不拆：从这个目标拆出来的、今天及以后还没打勾的删掉。归过来的（goal_id）不动。返回删掉几条
  private async removeSplitTasks(
    manager: EntityManager, goal: Task, change?: TaskChangeContext, timezone?: string,
  ): Promise<number> {
    const today = dateToCN(new Date(), timezone || 'Asia/Shanghai');
    const open = await manager.getRepository(Task).find({
      where: { userId: goal.userId, parentId: goal.id, level: 4, status: 1, periodStart: MoreThanOrEqual(today) },
      order: { id: 'ASC' },
      // 打勾不走每个用户那把锁：正在打的等它写完，打上了的就不在这里面了
      lock: { mode: 'pessimistic_write' },
    });
    await this.taskUndoService.removeTasks(manager, open.map((task) => task.id), goal.userId, change);
    return open.length;
  }

  /** practicesRemoved：照计划排的目标提前结束，一起删掉了几次练习；没有就不带。splitRemoved：改成不拆时删掉几条，只有改成不拆才带 */
  async updateTask(
    taskId: string, userId: string, fields: Partial<Task>, change?: TaskChangeContext, timezone?: string,
    // 页面上的操作：不记使用统计，取消了的目标不能记结果，什么都没变的不记撤销批次
    { fromPage = false } = {},
  ): Promise<(Task & { practicesRemoved?: number; splitRemoved?: number }) | null> {
    let previous: Task;
    let untouched = false;
    const updated = await this.dataSource.transaction(async (manager) => {
      // 正在照计划排的等它写完再读：不然记下的是它写之前的样子，撤销时会把目标上说好的钟点也退回去
      await lockPlans(manager, userId);
      // 打勾不走那把锁：锁住这一行再读，不然记下的是打勾前的样子，撤销时会把勾退掉
      await manager.query('SELECT 1 FROM tasks WHERE id = $1 AND user_id = $2 FOR UPDATE', [taskId, userId]);
      const repo = manager.getRepository(Task);
      const existing = await repo.findOne({ where: { id: taskId, userId } });
      if (!existing) return null;
      previous = existing;
      if (fromPage && fields.status !== undefined && existing.status === 3) throw new TaskUpdateError('task.cancelledGoalNoOutcome');
      // 写不进去的不能当成功返回，否则秘书会对用户说办好了
      if (fields.status === 4 && existing.level === 4) throw new TaskUpdateError('task.onlyGoalMissed');
      if (fields.status === undefined && fields.outcomeNote?.trim() && existing.status !== 4) {
        throw new TaskUpdateError('task.noteNeedsMissed');
      }
      if (fields.autoSplit !== undefined && existing.level === 4) throw new TaskUpdateError('task.onlyGoalSplit');
      if (fields.autoSplit === false && existing.planSchedule) throw new TaskUpdateError('task.planAlwaysSplit');
      // 清归属而本来就没归着、同时还改别的：当没传，不让整次修改失败
      if (fields.goalId === null && !existing.goalId && Object.keys(fields).length > 1) {
        const { goalId: _, ...rest } = fields;
        fields = rest;
      }
      if (fields.goalId !== undefined) {
        if (existing.level === 4 && existing.parentId) {
          const chain = await this.getAncestorChain(userId, taskId);
          const source = chain.filter((row) => isGoal(Number(row.level))).pop();
          if (source) throw new TaskUpdateError('task.goalSplitFrom', { title: source.title });
        }
        if (existing.level !== 4 || existing.parentId) throw new TaskUpdateError('task.goalNotLinkable');
        if (fields.goalId !== null) await this.requireGoal(manager, userId, fields.goalId, existing.goalId);
      }
      if (fromPage && this.sameAs(existing, fields)) {
        untouched = true;
        return existing;
      }
      const set = withTaskHistory(fields);
      if (Object.keys(set).length === 0) throw new TaskUpdateError('task.nothingToChange');
      const before = change ? await this.taskUndoService.snapshotTask(manager, taskId, userId) : null;
      await repo.update({ id: taskId, userId }, set);
      const saved = await repo.findOne({ where: { id: taskId, userId } });
      const practicesRemoved = existing.planSchedule ? await this.endPlanEarly(manager, existing, saved, fields.status, change, timezone) : 0;
      const splitRemoved = fields.autoSplit === false ? await this.removeSplitTasks(manager, saved, change, timezone) : undefined;
      if (change) {
        const after = await this.taskUndoService.snapshotTask(manager, taskId, userId);
        await this.taskUndoService.recordOperation(manager, change, {
          kind: 'update',
          taskId: String(taskId),
          before,
          after,
        });
      }
      return Object.assign(saved, practicesRemoved > 0 && { practicesRemoved }, splitRemoved !== undefined && { splitRemoved });
    });
    if (updated && !fromPage && !untouched) this.recordUpdate(previous, updated, Object.keys(fields) as Array<keyof Task>, timezone);
    return updated;
  }

  // 页面只改这三样。原因没给是不动它，给 null 是清掉
  private sameAs(task: Task, { status, outcomeNote, goalId }: Partial<Task>): boolean {
    return (status === undefined || status === task.status)
      && (outcomeNote === undefined || cleanNote(outcomeNote) === (task.outcomeNote ?? ''))
      && (goalId === undefined || goalId === task.goalId);
  }

  // 页面上记目标的结果。层级建了就不变，在事务外看一眼够了
  async setGoalOutcome(taskId: string, userId: string, status: number, note?: string, timezone?: string): Promise<void> {
    const task = await this.taskRepo.findOne({ select: { id: true, level: true }, where: { id: taskId, userId } });
    if (!task) throw taskNotFound();
    if (!isGoal(task.level)) throw new BadRequestException(t('task.onlyGoalOutcome'));
    // 原因只跟着没做到；没给（或给 null）是保留，给了空的是清掉
    const outcomeNote = status !== 4 || note == null ? undefined : cleanNote(note) || null;
    await this.pageUpdate(taskId, userId, { status, outcomeNote }, timezone);
  }

  // 页面上给日级任务选目标，goalId 是 null 表示不归
  async setTaskGoal(taskId: string, userId: string, goalId: string | null, timezone?: string): Promise<void> {
    await this.pageUpdate(taskId, userId, { goalId }, timezone);
  }

  // 认可猜的目标：一批任务归到同一个目标，记成一批撤销记录。有一件不合适就整批不改
  async setTasksGoal(taskIds: string[], userId: string, goalId: string): Promise<void> {
    const change = { userId, batchKey: randomUUID(), sourceMessageId: null };
    await this.withLinkable(taskIds, userId, goalId, async (manager, tasks) => {
      for (const task of tasks) {
        if (task.goalId === goalId) continue;
        const before = await this.taskUndoService.snapshotTask(manager, task.id, userId);
        await manager.getRepository(Task).update({ id: task.id, userId }, { goalId });
        const after = await this.taskUndoService.snapshotTask(manager, task.id, userId);
        await this.taskUndoService.recordOperation(manager, change, { kind: 'update', taskId: String(task.id), before, after });
      }
    });
  }

  // 只查能不能归到这个目标，返回这些任务的标题
  async checkTasksGoal(taskIds: string[], userId: string, goalId: string): Promise<string[]> {
    return this.withLinkable(taskIds, userId, goalId, async (_manager, tasks) => tasks.map((task) => task.title));
  }

  // 都得是自己的、没有上级的日级任务，目标是自己的没取消的目标；在同一个事务里做 fn
  private async withLinkable<T>(
    taskIds: string[], userId: string, goalId: string, fn: (manager: EntityManager, tasks: Task[]) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.dataSource.transaction(async (manager) => {
        // 和 updateTask 一样：先拿每个用户那把锁，再锁住行读
        await lockPlans(manager, userId);
        const tasks = await manager.getRepository(Task).find({
          where: { userId, id: In(taskIds) }, order: { id: 'ASC' }, lock: { mode: 'pessimistic_write' },
        });
        if (tasks.length !== taskIds.length) throw taskNotFound();
        if (tasks.some((task) => task.level !== 4 || task.parentId)) throw new TaskUpdateError('task.goalNotLinkable');
        await this.requireGoal(manager, userId, goalId);
        return fn(manager, tasks);
      });
    } catch (err: unknown) {
      if (err instanceof TaskUpdateError) throw new BadRequestException(t(err.key, err.params));
      throw err;
    }
  }

  // 页面上的修改：单独记成一批（没有来源消息），之后可以被「撤销上一次修改」还原
  private async pageUpdate(taskId: string, userId: string, fields: Partial<Task>, timezone?: string): Promise<void> {
    const change = { userId, batchKey: randomUUID(), sourceMessageId: null };
    try {
      if (!(await this.updateTask(taskId, userId, fields, change, timezone, { fromPage: true }))) throw taskNotFound();
    } catch (err: unknown) {
      if (err instanceof TaskUpdateError) throw new BadRequestException(t(err.key, err.params));
      throw err;
    }
  }

  // 照计划排的目标提前结束了，后面的练习一起删掉：最后一天往前改的，删那天以后的；取消、没做到的，删还没到钟点的。
  // 标成完成的不删：秘书认错一次，后面的就全没了。排到哪天也退回去，以后又接着练，夜里才接得上。返回删掉几次
  private async endPlanEarly(
    manager: EntityManager, before: Task, saved: Task, status: number | undefined, change?: TaskChangeContext, timezone?: string,
  ): Promise<number> {
    const now = new Date(), zone = timezone || 'Asia/Shanghai', today = dateToCN(now, zone);
    // 练到哪天为止，两样一起改的取早的。看的是存进去以后的日子：模型写的可能少个 0
    const [last] = [
      ...(status === 3 || status === 4 ? [addDays(today, -1)] : []),
      ...(saved.periodEnd < before.periodEnd ? [saved.periodEnd] : []),
    ].sort();
    if (!last) return 0;

    const { id, userId } = saved, { through } = before.planSchedule, repo = manager.getRepository(Task);
    saved.planSchedule = { ...before.planSchedule, through: through < last ? through : last };
    await repo.update(id, { planSchedule: saved.planSchedule });
    await lockPlanRows(manager, userId);
    const practices = await repo.find({ where: { userId, parentId: id }, order: { id: 'ASC' } });
    const late = practices.filter((task) => task.periodStart > last && isUpcomingPractice(task, { today, clock: clockIn(now, zone) }));
    await this.taskUndoService.removeTasks(manager, late.map((task) => task.id), userId, change);
    return late.length;
  }

  // 日级任务在未完成和已完成之间变，算勾选；其余的变化合成一条修改。值没变的不记
  private recordUpdate(before: Task, after: Task, fields: Array<keyof Task>, timezone?: string): void {
    const changed = fields.filter((f) => before[f] !== after[f]);
    const toggled = changed.includes('status') && after.level === 4 && before.status !== 3 && after.status !== 3;
    if (toggled) this.recordToggle(after, timezone);
    const rest = toggled ? changed.filter((f) => f !== 'status') : changed;
    if (rest.length === 0) return;
    const rescheduled = rest.some((f) => SCHEDULE_FIELDS.includes(f));
    void this.analytics.record(after.userId, 'task_changed', { level: after.level, change: rescheduled ? 'rescheduled' : 'edited', via: 'chat' });
  }

  private recordToggle(task: Task, timezone?: string): void {
    void this.analytics.record(task.userId, 'task_completion_toggled', { done: task.status === 2, ...daysFromPlan(task.periodStart, timezone) });
  }

  // 带条件的一次更新：聊天同时把任务取消（status=3）时，不会被覆盖成已完成
  async setDailyTaskCompletion(taskId: string, userId: string, completed: boolean, timezone?: string): Promise<Task> {
    // 原来就是这个状态的（重试、连点）照样返回成功，只是不再记一次
    const before = await this.taskRepo.findOne({ select: { id: true, status: true }, where: { id: taskId, userId } });
    const result = await this.taskRepo.update(
      { id: taskId, userId, level: 4, status: In([1, 2]) },
      withTaskHistory({ status: completed ? 2 : 1 }),
    );
    const task = await this.taskRepo.findOne({ where: { id: taskId, userId } });
    if (!task) throw new NotFoundException(t('task.notFound'));
    if (result.affected) {
      if (before && before.status !== task.status) this.recordToggle(task, timezone);
      return task;
    }
    throw new BadRequestException(task.level !== 4 ? t('task.onlyDayCheckable') : t('task.cancelledNotCheckable'));
  }

  async deleteTask(taskId: string, userId: string, change?: TaskChangeContext): Promise<boolean> {
    const deleted = await this.dataSource.transaction(async (manager) => {
      // 正在照计划排的等它写完：不然刚建的练习还挂在目标下面，目标删不掉
      await lockPlans(manager, userId);
      // 打勾不走这把锁：先锁住要删的这一行再记快照，不然同时打的勾撤销以后就丢了
      await manager.query('SELECT 1 FROM tasks WHERE id = $1 AND user_id = $2 FOR UPDATE', [taskId, userId]);
      const tree = await this.taskUndoService.captureTaskSubtree(manager, taskId, userId);
      if (!tree) return null;

      // 已完成的下级保留（parent_id 置 null），未完成的级联删除
      await this.taskUndoService.deleteTaskSubtree(manager, taskId, userId);
      if (change) {
        await this.taskUndoService.recordOperation(manager, change, {
          kind: 'delete',
          taskId: String(taskId),
          payload: { task: tree.task, descendants: tree.descendants },
        });
      }
      return tree.task;
    });
    if (!deleted) return false;
    void this.analytics.record(userId, 'task_deleted', { level: Number(deleted.level), via: 'chat' });
    return true;
  }

  // 用户在日历页或详情页直接删除一条日级任务：先对该行加锁再判断，并发的第二次删除会等到第一次提交后发现任务已经不在；
  // 删除记成单独的一批（没有来源消息），之后可以被「撤销上一次修改」恢复
  async deleteDailyTask(taskId: string, userId: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      // 和撤销排队：不然同时来的撤销看不到这次删除，会去撤更早的，之后再撤又把删掉的放回来
      await lockPlans(manager, userId);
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
    void this.analytics.record(userId, 'task_deleted', { level: 4, via: 'page' });
  }

  async undoLastChange(userId: string, currentBatchKey?: string): Promise<UndoResult> {
    const result = await this.taskUndoService.undoLastChange(userId, currentBatchKey);
    if (result.done) void this.analytics.record(userId, 'change_undone');
    return result;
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
    const tasks = await this.taskRepo
      .createQueryBuilder('t')
      .where('t.user_id = :userId', { userId })
      .andWhere('t.period_start <= :monthEnd', { monthEnd })
      .andWhere('t.period_end >= :monthStart', { monthStart })
      .orderBy('t.period_start', 'ASC')
      .getMany();
    // 日级任务不是目标，排在所有目标后面
    return tasks.sort(bySize);
  }
}
