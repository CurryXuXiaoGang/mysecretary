import { randomUUID } from 'crypto';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, EntityManager, In, MoreThanOrEqual, Raw } from 'typeorm';
import { AnalyticsService } from '../analytics/analytics.service';
import { addDays, clockIn } from '../common/clock.util';
import { dateToCN, todayCN } from '../common/date.util';
import { Task } from './entities/task.entity';
import { TaskChangeContext, TaskSnapshot, TaskSubtreeSnapshot, TaskUndoService, UndoResult } from './task-undo.service';
import { TaskUpdateError, taskNotFound } from './task-errors';
import { bySize, GOAL_LEVELS, goalRank, isGoal, isSplit } from './goal-levels';
import { countedGoals, linkedIds, MAX_GOALS_PER_TASK } from './goal-links';
import { buildGoalTree, upperIdOf, type GoalTree } from './goal-tree';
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

/** 日级任务算在的一个目标：from 是怎么算进来的；locked 是照计划排的练习不能去掉的那个 */
export type CountedGoal = GoalBrief & { from: 'split' | 'link'; locked?: true };

/** updateTask 能改的：任务的列，加上要算进、要去掉的目标 */
export type TaskFields = Partial<Task> & { addGoalIds?: string[]; removeGoalIds?: string[] };

/** 任务详情页多返回的：日级任务有 goals、goalOptions，目标有 split、outcome、practices、linked */
export interface TaskDetailExtras {
  goals?: CountedGoal[];
  goalOptions?: GoalBrief[];
  /** 目标算在哪个更大的目标里，和可以选的 */
  upperGoal?: GoalBrief | null;
  upperOptions?: GoalBrief[];
  split?: boolean;
  outcome?: GoalOutcome;
  practices?: number;
  linked?: { total: number; done: number; tasks: Array<Pick<Task, 'id' | 'title' | 'periodStart' | 'status'>> };
}

export type PeriodReview = { view: ReviewView; period: string; start: string; end: string; previous: string | null; next: string | null }
  & MonthlyReview & ReviewGoals
  & { overdueGoals: ReviewGoal[]; overdueCount: number; laterGoals: ReviewGoal[]; laterCount: number }
  & { current: boolean; future: boolean; goalTree: GoalTree };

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

  // 按层级列的目标：上下级要看全部没取消的目标才算得出来
  private async goalTree(userId: string, period: Period, today: string, timezone?: string, focus?: string): Promise<GoalTree> {
    const all = await this.reviewGoals(userId).getMany();
    return buildGoalTree(all, period, today, await this.practiceCounts(userId, all, today, timezone), focus);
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
  async getMonthlyReview(userId: string, periodKey: string, today: string, timezone?: string, focus?: string): Promise<PeriodReview> {
    const period = requirePeriod(periodKey);
    const { view, key, start, end } = period;
    const daily = () => this.taskRepo.createQueryBuilder('t').where('t.user_id = :userId AND t.level = 4 AND t.status != 3', { userId });
    const future = start > today;
    const [tasks, hasEarlierTask, hasEarlierGoal, goals, others, goalTree] = await Promise.all([
      daily()
        .select(['t.id', 't.title', 't.periodStart', 't.startTime', 't.status', 't.originalDate', 't.postponeCount'])
        .andWhere(`${FIRST_DATE} BETWEEN :start AND :end`, { start, end })
        .orderBy('t.id', 'ASC')
        .getMany(),
      daily().andWhere(`${FIRST_DATE} < :start`, { start }).getExists(),
      this.reviewGoals(userId).andWhere('t.level IN (:...due) AND t.period_end < :start', { due: listedLevels(view), start }).getExists(),
      this.getReviewGoals(userId, key, today, timezone),
      this.otherGoals(userId, period, today, timezone),
      this.goalTree(userId, period, today, timezone, focus),
    ]);
    return {
      view,
      period: key,
      start,
      end,
      // 从下级点过来的可能是还没到的那一期，得能翻回来
      previous: hasEarlierTask || hasEarlierGoal || future ? shiftPeriod(period, -1).key : null,
      next: end < today ? shiftPeriod(period, 1).key : null,
      ...buildMonthlyReview(tasks, today),
      ...goals,
      ...others,
      current: start <= today && today <= end,
      future,
      goalTree,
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
    const above = (await this.getAncestorChain(userId, String(task.id))).filter((row) => String(row.id) !== String(task.id));
    const ancestors = above.map((row) => ({ level: Number(row.level), title: String(row.title) }));
    const characters = Array.from(task.description ?? '');
    const truncated = characters.length > PAGE_CONTEXT_MAX_DESCRIPTION;
    // 带上算在的目标的标题（隐私政策只带标题）
    // 「上级」那一串里写过的不再写一遍
    const inChain = new Set(above.map((row) => String(row.id)));
    const goalTitles = ((await this.goalsOfTasks(userId, [task])).get(String(task.id)) ?? []).filter((goal) => !inChain.has(goal.id)).map((goal) => goal.title);
    return {
      kind: 'task',
      task: {
        ...brief(task),
        level: task.level,
        periodStart: task.periodStart,
        periodEnd: task.periodEnd,
        description: task.description ? characters.slice(0, PAGE_CONTEXT_MAX_DESCRIPTION).join('') : null,
        descriptionTruncated: truncated,
        ...(task.level === 4 || goalTitles.length > 0 ? { goalTitles } : {}),
        ...(isGoal(task.level) ? { autoSplit: task.autoSplit } : {}),
      },
      ancestors,
    };
  }

  async getTaskById(userId: string, taskId: string): Promise<Task & { ancestors?: Task[]; planStopped?: boolean }> {
    const task = await this.taskRepo.findOne({ where: { id: taskId, userId } });
    if (!task) return null;

    const { own, chain } = await this.chainOf(userId, taskId);
    // 停没停只看它自己和拆出它的那个目标：再往上的目标照什么计划练与它无关
    return { ...task, ancestors: chain, ...(await this.planStopped([task, ...own]) ? { planStopped: true } : {}) };
  }

  /** 这个任务（或拆出它的目标）照着市场插件里的计划练，而那份计划停用了：审核下架、作者注销、新版去掉了计划 */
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

  private async goalOfDaily(userId: string, task: Task): Promise<TaskDetailExtras> {
    const { source, linked } = (await countedGoals(this.dataSource.manager, userId, [task])).get(String(task.id))!;
    // 现在的日期和最初安排的日期，包含任一个的都算；标过结果的也能选
    const covering = await this.reviewGoals(userId)
      .andWhere('(t.period_start <= :date AND t.period_end >= :date OR t.period_start <= :first AND t.period_end >= :first)', {
        date: task.periodStart, first: task.originalDate ?? task.periodStart,
      })
      .orderBy('t.period_end', 'ASC')
      .addOrderBy('t.id', 'ASC')
      .getMany();
    // 已经算着的总在单子里，不管日期、取消没取消
    const mine = [...(source ? [source] : []), ...linked];
    const options = [...covering, ...mine.filter((goal) => !covering.some((other) => other.id === goal.id))];
    return {
      goals: [
        ...(source ? [{ ...goalBrief(source), from: 'split' as const, ...(task.planPractice ? { locked: true as const } : {}) }] : []),
        ...linked.map((goal) => ({ ...goalBrief(goal), from: 'link' as const })),
      ],
      goalOptions: options.sort(bySize).map(goalBrief),
    };
  }

  /** 这些任务各算在哪几个目标里：日级任务可以几个，拆出来的那个在前；目标最多一个更大的 */
  async goalsOfTasks(userId: string, tasks: Task[]): Promise<Map<string, Array<{ id: string; title: string }>>> {
    const counted = await countedGoals(this.dataSource.manager, userId, tasks.filter((task) => task.level === 4));
    const found = new Map([...counted].map(([id, { source, linked }]) =>
      [id, [...(source ? [source] : []), ...linked].map((goal) => ({ id: String(goal.id), title: goal.title }))]));
    const goals = tasks.filter((task) => isGoal(task.level));
    if (goals.length > 0) {
      const all = await this.reviewGoals(userId).getMany();
      const byId = new Map(all.map((goal) => [String(goal.id), goal]));
      for (const goal of goals) {
        const upper = byId.get(upperIdOf(goal, byId) as string);
        found.set(String(goal.id), upper ? [{ id: String(upper.id), title: upper.title }] : []);
      }
    }
    return found;
  }

  private async goalDetail(userId: string, goal: Task, timezone?: string): Promise<TaskDetailExtras> {
    const today = todayCN(timezone);
    const practices = await this.practiceCounts(userId, [goal], today, timezone);
    const { split, outcome, practices: count } = toReviewGoal(goal, today, practices.get(goal.id) ?? 0);
    // 算在这个目标里的日级任务（拆出来的，含隔了几层任务的，和归过来的），不含取消的
    const under: Array<{ id: string }> = await this.dataSource.query(
      `WITH RECURSIVE under AS (
        SELECT id FROM tasks WHERE parent_id = $1 AND user_id = $2 AND level = 4
        UNION
        SELECT t.id FROM tasks t JOIN under u ON t.parent_id = u.id WHERE t.user_id = $2 AND t.level = 4
      )
      SELECT id FROM under`,
      [goal.id, userId],
    );
    const added = { goalIds: Raw((column) => `${column} @> ARRAY[:linkedGoal]::bigint[]`, { linkedGoal: goal.id }) };
    const where = [{ id: In(under.map((task) => task.id)) }, { goalId: goal.id }, added].map((of) => ({ ...of, userId, level: 4, status: In([1, 2]) }));
    const [[tasks, total], done] = await Promise.all([
      this.taskRepo.findAndCount({
        select: { id: true, title: true, periodStart: true, status: true },
        where,
        order: { periodStart: 'DESC', startTime: 'DESC', id: 'DESC' },
        take: MAX_LINKED,
      }),
      this.taskRepo.count({ where: where.map((of) => ({ ...of, status: 2 })) }),
    ]);
    // 没取消的更大目标里，日期包含它到期那天的可以选；现在挂着的总在单子里
    const others = await this.reviewGoals(userId).getMany();
    const byId = new Map(others.map((other) => [String(other.id), other]));
    const upper = byId.get(upperIdOf(goal, byId) as string);
    const options = others.filter((other) => this.canBeUpper(other, goal) || other === upper);
    return {
      upperGoal: upper ? goalBrief(upper) : null,
      upperOptions: options.sort((a, b) => bySize(a, b) || a.periodEnd.localeCompare(b.periodEnd)).map(goalBrief),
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

  /** 任务自己和它的各级上级，大的在前 */
  async getAncestorChain(userId: string, taskId: string): Promise<Task[]> {
    return (await this.chainOf(userId, taskId)).chain;
  }

  // own：沿 parent_id 走到拆出它的那个目标为止；chain：再沿那个目标的上级（upperIdOf）往上接齐。
  // 勾选归过去的目标不进这一串。行是原始数据库行（下划线列名），类型标成 Task[] 并不准确
  private async chainOf(userId: string, taskId: string): Promise<{ own: Task[]; chain: Task[] }> {
    type Row = { id: string; level: number; parent_id: string | null; goal_ids: string[] };
    const rows: Row[] = await this.dataSource.query(
      `WITH RECURSIVE ancestor_chain AS (
        SELECT * FROM tasks WHERE id = $1 AND user_id = $2
        UNION ALL
        SELECT t.* FROM tasks t
        JOIN ancestor_chain a ON t.id = a.parent_id AND t.user_id = $2
      )
      SELECT * FROM ancestor_chain`,
      [taskId, userId],
    );
    const source = rows.findIndex((row) => isGoal(row.level));
    const own = source < 0 ? rows : rows.slice(0, source + 1);
    const chain = [...own];
    if (source >= 0) {
      const goals: Row[] = await this.dataSource.query('SELECT * FROM tasks WHERE user_id = $1 AND level = ANY($2::int[]) AND status <> 3', [userId, GOAL_LEVELS]);
      const asGoal = (row: Row) => ({ level: row.level, parentId: row.parent_id, goalIds: row.goal_ids, row });
      const byId = new Map(goals.map((row) => [String(row.id), asGoal(row)]));
      // 上级的级别一定更大，走不成圈
      for (let at = upperIdOf(asGoal(own[source] as unknown as Row), byId); at; at = upperIdOf(byId.get(at)!, byId)) {
        chain.push(byId.get(at)!.row);
      }
    }
    return { own: own as unknown as Task[], chain: (chain as unknown as Task[]).sort(bySize) };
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

  // 只有日级任务能算到目标里。挂到不拆的目标下面等于把它拆了，所以改记成归过去的
  private async placeUnderGoal(manager: EntityManager, data: Partial<Task>): Promise<Partial<Task>> {
    const daily = data.level === 4;
    let goalIds = [...new Set(data.goalIds ?? [])];
    if (!daily && isGoal(data.level)) return this.placeUnderUpper(manager, data, goalIds);
    if (goalIds.length > 0 && !daily) throw new TaskUpdateError('task.badGoal');
    for (const goalId of goalIds) await this.requireGoal(manager, data.userId, goalId);
    // 上级得是自己的任务：编号是模型给的
    let parent: Task | null = null;
    if (data.parentId) {
      parent = /^\d{1,18}$/.test(data.parentId) ? await manager.getRepository(Task).findOne({ where: { id: data.parentId, userId: data.userId } }) : null;
      if (!parent) throw new TaskUpdateError('task.badParent');
    }
    if (!daily) return data;

    const task = { ...data, autoSplit: null };
    let source: string | null = null;
    if (parent && isGoal(parent.level) && !isSplit(parent)) {
      await this.requireGoal(manager, task.userId, parent.id);
      goalIds = [...new Set([String(parent.id), ...goalIds])];
      task.parentId = null;
    } else if (parent) {
      source = isGoal(parent.level)
        ? String(parent.id)
        : (await countedGoals(manager, task.userId, [{ id: '', parentId: String(parent.id) }])).get('')!.source?.id ?? null;
      goalIds = goalIds.filter((id) => id !== source);
    }
    if (goalIds.length + (source ? 1 : 0) > MAX_GOALS_PER_TASK) throw new TaskUpdateError('task.tooManyGoals');
    return { ...task, goalIds, goalId: goalIds[0] ?? null };
  }

  // 建目标时挂上级：说了的要对得上；用 parent_id 指着更大目标的改记成同一种关系
  private async placeUnderUpper(manager: EntityManager, data: Partial<Task>, goalIds: string[]): Promise<Partial<Task>> {
    if (goalIds.length > 1) throw new TaskUpdateError('task.oneUpperGoal');
    const repo = manager.getRepository(Task);
    const find = (id: string) => (/^\d{1,18}$/.test(id) ? repo.findOne({ where: { id, userId: data.userId } }) : null);
    if (goalIds.length === 1) await this.requireUpper(manager, data as Task, goalIds[0]);
    if (!data.parentId) return goalIds.length ? { ...data, goalIds, goalId: goalIds[0] } : data;
    const parent = await find(data.parentId);
    if (!parent) throw new TaskUpdateError('task.badParent');
    if (!isGoal(parent.level) || goalRank(parent.level) <= goalRank(data.level!)) return data;
    const upper = goalIds[0] ?? String(parent.id);
    return { ...data, parentId: null, goalIds: [upper], goalId: upper };
  }

  private canBeUpper(upper: Task, goal: Pick<Task, 'level' | 'periodEnd'>): boolean {
    return upper.status !== 3 && goalRank(upper.level) > goalRank(goal.level) && upper.periodStart <= goal.periodEnd && goal.periodEnd <= upper.periodEnd;
  }

  private async requireUpper(manager: EntityManager, goal: Pick<Task, 'userId' | 'level' | 'periodEnd'>, id: string): Promise<Task> {
    const upper = /^\d{1,18}$/.test(id) ? await manager.getRepository(Task).findOne({ where: { id, userId: goal.userId } }) : null;
    if (!upper || !this.canBeUpper(upper, goal)) throw new TaskUpdateError('task.badUpperGoal');
    return upper;
  }

  // 目标的上级：goal_ids 最多一个。加一个就换掉原来的；去掉也把旧写法的 parent_id 摘掉
  private async changeUpper(
    manager: EntityManager, goal: Task, add: string[], remove: string[],
  ): Promise<Pick<Task, 'parentId' | 'goalId' | 'goalIds' | 'droppedGoalIds'> | null> {
    const adding = [...new Set(add)];
    if (adding.length > 1) throw new TaskUpdateError('task.oneUpperGoal');
    const rows = await manager.getRepository(Task).find({ where: { userId: goal.userId, id: In([...linkedIds(goal), ...(goal.parentId ? [goal.parentId] : [])]) } });
    const current = upperIdOf(goal, new Map(rows.map((row) => [String(row.id), row])));
    let next = current;
    if (current && remove.includes(current)) next = null;
    // 已经挂着的再说一遍不查日期：改过期以后对不上了也留着
    if (adding.length === 1 && adding[0] !== current) next = String((await this.requireUpper(manager, goal, adding[0])).id);
    else if (adding.length === 1) next = current;
    if (next === current) return null;
    const parentId = goal.parentId && String(goal.parentId) === current ? null : goal.parentId;
    return { parentId, goalId: next, goalIds: next ? [next] : [], droppedGoalIds: goal.droppedGoalIds ?? [] };
  }

  // 自己的、没有取消的目标；kept 是已经算着的那些，取消了也能原样留着。编号是模型或客户端给的，不像编号的不拿去查
  private async requireGoal(manager: EntityManager, userId: string, goalId: string, kept: string[] = []): Promise<void> {
    const goal = /^\d{1,18}$/.test(goalId) ? await manager.getRepository(Task).findOne({ where: { id: goalId, userId } }) : null;
    if (!goal || !isGoal(goal.level) || (goal.status === 3 && !kept.includes(String(goal.id)))) throw new TaskUpdateError('task.badGoal');
  }

  // 加上、去掉几个目标以后，这条任务（调用方已经锁住）要写的几列；什么都没变是 null。只传加和去掉：传整张单子的话后写的会盖掉先写的
  private async changeGoals(
    manager: EntityManager, task: Task, add: string[], remove: string[],
  ): Promise<Pick<Task, 'parentId' | 'goalId' | 'goalIds' | 'droppedGoalIds'> | null> {
    if (add.length === 0 && remove.length === 0) return null;
    if (isGoal(task.level)) return this.changeUpper(manager, task, add, remove);
    if (task.level !== 4) throw new TaskUpdateError('task.goalNotLinkable');
    const { userId } = task;
    const source = (await countedGoals(manager, userId, [task])).get(String(task.id))!.source;
    const sourceId = source ? String(source.id) : null;
    const linked = linkedIds(task);
    const mine = [...linked, ...(sourceId ? [sourceId] : [])];
    // 又加又去掉的（换的时候整张带上了）当加
    const adding = [...new Set(add)], removing = new Set(remove.filter((id) => !adding.includes(id)));
    for (const id of adding) await this.requireGoal(manager, userId, id, mine);
    // 去掉：已经算着的（目标删了的也行），或者自己的目标（另一处刚去掉过，不算错）
    for (const id of removing) if (!mine.includes(id)) await this.requireGoal(manager, userId, id, [id]);

    let parentId = task.parentId;
    const dropped = (task.droppedGoalIds ?? []).map(String);
    if (sourceId && removing.has(sourceId)) {
      if (task.planPractice) throw new TaskUpdateError('task.goalPlanLocked', { title: source!.title });
      parentId = null;
      // 记下来夜里不补。重新加上也不拿掉：之后再去掉时它已经不是拆出来的了，认不出来
      if (!dropped.includes(sourceId)) dropped.push(sourceId);
    }
    const goalIds = linked.filter((id) => !removing.has(id));
    for (const id of adding) if (!goalIds.includes(id) && !(parentId && id === sourceId)) goalIds.push(id);

    if (adding.some((id) => !mine.includes(id))) {
      const after = (await countedGoals(manager, userId, [{ id: task.id, parentId, goalIds, goalId: null }])).get(String(task.id))!;
      if (after.linked.length + (after.source ? 1 : 0) > MAX_GOALS_PER_TASK) throw new TaskUpdateError('task.tooManyGoals');
    }
    const same = parentId === task.parentId && goalIds.join() === linked.join() && dropped.length === (task.droppedGoalIds ?? []).length;
    return same ? null : { parentId, goalId: goalIds[0] ?? null, goalIds, droppedGoalIds: dropped };
  }

  // 目标删掉、取消、改成不拆时，本来要跟着走的日级任务里还算在别处（gone 以外、没取消的目标）的：只摘掉和原目标的关系。
  // candidates 是快照行，上级在前；留下的那条下面的跟着它走，不用再看。返回留下几条
  private async keepElsewhere(
    manager: EntityManager, userId: string, root: Task | TaskSnapshot, candidates: TaskSnapshot[], gone: Set<string>,
    change?: TaskChangeContext,
  ): Promise<number> {
    const linkedOf = (row: TaskSnapshot) => linkedIds({ goalIds: row.goal_ids as string[], goalId: row.goal_id as string | null });
    const live = new Set<string>((await manager.query(
      'SELECT id::text AS id FROM tasks WHERE user_id = $1 AND level = ANY($2::int[]) AND status <> 3 AND id = ANY($3::bigint[])',
      [userId, GOAL_LEVELS, candidates.flatMap(linkedOf)],
    )).map((row: { id: string }) => row.id).filter((id: string) => !gone.has(id)));

    // 每条任务是从哪个目标拆出来的：上级是目标就是它，不然跟着上级
    const sources = new Map<string, string>([[String(root.id), String(root.id)]]);
    const kept = new Set<string>();
    let count = 0;
    for (const row of candidates) {
      const id = String(row.id), parent = String(row.parent_id);
      sources.set(id, isGoal(Number(row.level)) ? id : sources.get(parent) ?? String(root.id));
      if (kept.has(parent)) {
        kept.add(id);
        continue;
      }
      const goalIds = linkedOf(row);
      if (Number(row.level) !== 4 || Number(row.status) === 2 || !goalIds.some((goal) => live.has(goal))) continue;

      const before = change ? await this.taskUndoService.snapshotTask(manager, id, userId) : null;
      const dropped = [...new Set([...((row.dropped_goal_ids as string[] | null) ?? []), sources.get(id)!])];
      await manager.getRepository(Task).update({ id, userId }, { parentId: null, goalIds, goalId: goalIds[0], droppedGoalIds: dropped });
      if (change) {
        const after = await this.taskUndoService.snapshotTask(manager, id, userId);
        await this.taskUndoService.recordOperation(manager, change, { kind: 'update', taskId: id, before, after });
      }
      kept.add(id);
      count++;
    }
    return count;
  }

  // 删目标时要跟着走的下级里还算在别处的先摘出来。一起删掉的目标不算「别处」；已达成的子目标会留下，算。
  // 照计划排的练习不摘：没做的（过没过钟点都算）照原来删掉，不管还算在哪
  private keepFromDelete(manager: EntityManager, userId: string, tree: TaskSubtreeSnapshot): Promise<number> {
    if (!isGoal(Number(tree.task.level))) return Promise.resolve(0);
    const dying = tree.descendants.filter((row) => isGoal(Number(row.level)) && Number(row.status) !== 2);
    const gone = new Set([tree.task, ...dying].map((row) => String(row.id)));
    return this.keepElsewhere(manager, userId, tree.task, tree.descendants.filter((row) => !row.plan_practice), gone);
  }

  // 改成不拆：从这个目标拆出来的、今天及以后还没打勾的删掉，还算在别处的留下。归过来的不动
  private async removeSplitTasks(
    manager: EntityManager, goal: Task, change?: TaskChangeContext, timezone?: string,
  ): Promise<{ removed: number; kept: number }> {
    const today = dateToCN(new Date(), timezone || 'Asia/Shanghai');
    const repo = manager.getRepository(Task);
    const open = await repo.find({
      where: { userId: goal.userId, parentId: goal.id, level: 4, status: 1, periodStart: MoreThanOrEqual(today) },
      order: { id: 'ASC' },
      // 打勾不走每个用户那把锁：正在打的等它写完，打上了的就不在这里面了
      lock: { mode: 'pessimistic_write' },
    });
    const candidates: TaskSnapshot[] = [];
    for (const task of open) {
      const tree = await this.taskUndoService.captureTaskSubtree(manager, task.id, goal.userId);
      candidates.push(tree!.task, ...tree!.descendants);
    }
    const kept = await this.keepElsewhere(manager, goal.userId, goal, candidates, new Set([String(goal.id)]), change);
    const left = await repo.find({ where: { userId: goal.userId, parentId: goal.id, id: In(open.map((task) => task.id)) }, order: { id: 'ASC' } });
    await this.taskUndoService.removeTasks(manager, left.map((task) => task.id), goal.userId, change);
    return { removed: left.length, kept };
  }

  // 取消目标：直接从它拆出来、没打勾、还算在别处的摘出来。练习照提前结束的删法，不归这里
  private async keepFromCancel(manager: EntityManager, goal: Task, change?: TaskChangeContext): Promise<number> {
    const open = await manager.getRepository(Task).find({
      where: { userId: goal.userId, parentId: goal.id, level: 4, status: 1 },
      order: { id: 'ASC' },
      lock: { mode: 'pessimistic_write' },
    });
    const candidates: TaskSnapshot[] = [];
    for (const task of open) {
      if (!task.planPractice) candidates.push((await this.taskUndoService.snapshotTask(manager, task.id, goal.userId))!);
    }
    return this.keepElsewhere(manager, goal.userId, goal, candidates, new Set([String(goal.id)]), change);
  }

  /**
   * practicesRemoved：照计划排的目标提前结束，一起删掉了几次练习；没有就不带。splitRemoved：改成不拆时删掉几条，只有改成不拆才带。
   * tasksKept：因为还算在别的目标里而留下几条，有才带。goals：传了加、去掉目标时，现在算在的目标名
   */
  async updateTask(
    taskId: string, userId: string, fields: TaskFields, change?: TaskChangeContext, timezone?: string,
    // 页面上的操作：不记使用统计，取消了的目标不能记结果，什么都没变的不记撤销批次
    { fromPage = false } = {},
  ): Promise<(Task & { practicesRemoved?: number; splitRemoved?: number; tasksKept?: number; goals?: string[] }) | null> {
    const { addGoalIds = [], removeGoalIds = [], ...columns } = fields;
    const linking = addGoalIds.length + removeGoalIds.length > 0;
    let previous: Task;
    let untouched = false;
    let goalsChanged = false;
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
      const goals = await this.changeGoals(manager, existing, addGoalIds, removeGoalIds);
      goalsChanged = goals !== null;
      // 目标没变又没改别的（另一处刚改过、重复说一遍）：算办好了，不记撤销批次
      if (!goals && ((linking && Object.keys(columns).length === 0) || (fromPage && this.sameAs(existing, columns)))) {
        untouched = true;
        return this.withGoalTitles(manager, userId, existing, linking);
      }
      const set = { ...withTaskHistory(columns), ...goals };
      if (Object.keys(set).length === 0) throw new TaskUpdateError('task.nothingToChange');
      const before = change ? await this.taskUndoService.snapshotTask(manager, taskId, userId) : null;
      const cancelling = columns.status === 3 && existing.status !== 3 && isGoal(existing.level);
      // 在删练习之前摘：摘出来的就不在它下面了
      const keptFromCancel = cancelling ? await this.keepFromCancel(manager, existing, change) : 0;
      await repo.update({ id: taskId, userId }, set);
      const saved = await repo.findOne({ where: { id: taskId, userId } });
      const ended = existing.planSchedule ? await this.endPlanEarly(manager, existing, saved, columns.status, change, timezone) : { removed: 0, kept: 0 };
      const practicesRemoved = ended.removed;
      const split = columns.autoSplit === false ? await this.removeSplitTasks(manager, saved, change, timezone) : undefined;
      const tasksKept = keptFromCancel + ended.kept + (split?.kept ?? 0);
      if (change) {
        const after = await this.taskUndoService.snapshotTask(manager, taskId, userId);
        await this.taskUndoService.recordOperation(manager, change, {
          kind: 'update',
          taskId: String(taskId),
          before,
          after,
        });
      }
      return Object.assign(
        await this.withGoalTitles(manager, userId, saved, linking),
        practicesRemoved > 0 && { practicesRemoved }, split && { splitRemoved: split.removed }, tasksKept > 0 && { tasksKept },
      );
    });
    const recorded = [...Object.keys(columns), ...(goalsChanged ? ['goalIds'] : [])] as Array<keyof Task>;
    if (updated && !fromPage && !untouched) this.recordUpdate(previous, updated, recorded, timezone);
    return updated;
  }

  // 页面上改列的只有这两样（目标另算）。原因没给是不动它，给 null 是清掉
  private sameAs(task: Task, { status, outcomeNote }: Partial<Task>): boolean {
    return (status === undefined || status === task.status)
      && (outcomeNote === undefined || cleanNote(outcomeNote) === (task.outcomeNote ?? ''));
  }

  private async withGoalTitles(manager: EntityManager, userId: string, task: Task, wanted: boolean): Promise<Task & { goals?: string[] }> {
    if (!wanted) return task;
    if (isGoal(task.level)) {
      const rows = await manager.getRepository(Task).find({ where: { userId, id: In(linkedIds(task)), level: In(GOAL_LEVELS) } });
      return Object.assign(task, { goals: rows.filter((row) => row.status !== 3).map((row) => row.title) });
    }
    const { source, linked } = (await countedGoals(manager, userId, [task])).get(String(task.id))!;
    return Object.assign(task, { goals: [...(source ? [source] : []), ...linked].map((goal) => goal.title) });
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

  // 页面上给日级任务加、去掉目标
  async changeTaskGoals(taskId: string, userId: string, add: string[], remove: string[], timezone?: string): Promise<void> {
    await this.pageUpdate(taskId, userId, { addGoalIds: add, removeGoalIds: remove }, timezone);
  }

  // 认可猜的目标：给一批任务加上同一个目标，记成一批撤销记录。有一件不合适就整批不改
  async addGoalToTasks(taskIds: string[], userId: string, goalId: string): Promise<void> {
    const change = { userId, batchKey: randomUUID(), sourceMessageId: null };
    await this.withLinkable(taskIds, userId, goalId, async (manager, tasks) => {
      for (const task of tasks) {
        const goals = await this.changeGoals(manager, task, [goalId], []);
        if (!goals) continue;
        const before = await this.taskUndoService.snapshotTask(manager, task.id, userId);
        await manager.getRepository(Task).update({ id: task.id, userId }, goals);
        const after = await this.taskUndoService.snapshotTask(manager, task.id, userId);
        await this.taskUndoService.recordOperation(manager, change, { kind: 'update', taskId: String(task.id), before, after });
      }
    });
  }

  // 只查能不能加到这个目标，返回这些任务的标题
  async checkTasksGoal(taskIds: string[], userId: string, goalId: string): Promise<string[]> {
    return this.withLinkable(taskIds, userId, goalId, async (_manager, tasks) => tasks.map((task) => task.title));
  }

  // 都得是自己的日级任务，目标是自己的没取消的目标；在同一个事务里做 fn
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
        if (tasks.some((task) => task.level !== 4)) throw new TaskUpdateError('task.goalNotLinkable');
        await this.requireGoal(manager, userId, goalId);
        return fn(manager, tasks);
      });
    } catch (err: unknown) {
      if (err instanceof TaskUpdateError) throw new BadRequestException(t(err.key, err.params));
      throw err;
    }
  }

  // 页面上的修改：单独记成一批（没有来源消息），之后可以被「撤销上一次修改」还原
  private async pageUpdate(taskId: string, userId: string, fields: TaskFields, timezone?: string): Promise<void> {
    const change = { userId, batchKey: randomUUID(), sourceMessageId: null };
    try {
      if (!(await this.updateTask(taskId, userId, fields, change, timezone, { fromPage: true }))) throw taskNotFound();
    } catch (err: unknown) {
      if (err instanceof TaskUpdateError) throw new BadRequestException(t(err.key, err.params));
      throw err;
    }
  }

  // 照计划排的目标提前结束了，后面的练习一起删掉：最后一天往前改的，删那天以后的；取消、没做到的，删还没到钟点的。
  // 标成完成的不删：秘书认错一次，后面的就全没了。排到哪天也退回去，以后又接着练，夜里才接得上。
  // 练习下面还算在别处的小任务（不是练习）留下。返回删掉几次、留下几条
  private async endPlanEarly(
    manager: EntityManager, before: Task, saved: Task, status: number | undefined, change?: TaskChangeContext, timezone?: string,
  ): Promise<{ removed: number; kept: number }> {
    const now = new Date(), zone = timezone || 'Asia/Shanghai', today = dateToCN(now, zone);
    // 练到哪天为止，两样一起改的取早的。看的是存进去以后的日子：模型写的可能少个 0
    const [last] = [
      ...(status === 3 || status === 4 ? [addDays(today, -1)] : []),
      ...(saved.periodEnd < before.periodEnd ? [saved.periodEnd] : []),
    ].sort();
    if (!last) return { removed: 0, kept: 0 };

    const { id, userId } = saved, { through } = before.planSchedule, repo = manager.getRepository(Task);
    saved.planSchedule = { ...before.planSchedule, through: through < last ? through : last };
    await repo.update(id, { planSchedule: saved.planSchedule });
    await lockPlanRows(manager, userId);
    const practices = await repo.find({ where: { userId, parentId: id }, order: { id: 'ASC' } });
    const late = practices.filter((task) => task.periodStart > last && isUpcomingPractice(task, { today, clock: clockIn(now, zone) }));
    const under: TaskSnapshot[] = [];
    for (const task of late) under.push(...(await this.taskUndoService.captureTaskSubtree(manager, task.id, userId))!.descendants);
    const kept = await this.keepElsewhere(manager, userId, saved, under.filter((row) => !row.plan_practice), new Set([String(id)]), change);
    await this.taskUndoService.removeTasks(manager, late.map((task) => task.id), userId, change);
    return { removed: late.length, kept };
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

  // onKept：删目标时因为还算在别的目标里而留下几条
  async deleteTask(
    taskId: string, userId: string, change?: TaskChangeContext, { onKept }: { onKept?: (count: number) => void } = {},
  ): Promise<boolean> {
    let kept = 0;
    const deleted = await this.dataSource.transaction(async (manager) => {
      // 正在照计划排的等它写完：不然刚建的练习还挂在目标下面，目标删不掉
      await lockPlans(manager, userId);
      // 打勾不走这把锁：先锁住要删的这一行再记快照，不然同时打的勾撤销以后就丢了
      await manager.query('SELECT 1 FROM tasks WHERE id = $1 AND user_id = $2 FOR UPDATE', [taskId, userId]);
      const tree = await this.taskUndoService.captureTaskSubtree(manager, taskId, userId);
      if (!tree) return null;

      // 已完成的下级保留（parent_id 置 null），还算在别处的也留下，其余未完成的级联删除
      kept = await this.keepFromDelete(manager, userId, tree);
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
    if (kept > 0) onKept?.(kept);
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
