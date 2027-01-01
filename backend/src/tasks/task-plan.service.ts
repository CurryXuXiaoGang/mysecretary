import { Injectable } from '@nestjs/common';
import { Between, DataSource, DeepPartial, EntityManager, FindOptionsWhere, IsNull, MoreThanOrEqual, Not, Raw } from 'typeorm';
import { AnalyticsService } from '../analytics/analytics.service';
import { toMinutes } from '../common/clock.util';
import type { Slot } from '../common/clock.util';
import { busySlots } from './busy-slots';
import { Task } from './entities/task.entity';
import type { TaskPlanSchedule } from './entities/task.entity';
import { lockPlanRows, lockPlans } from './task-lock';
import { TaskChangeContext, TaskUndoService } from './task-undo.service';

/** 要写进去的一次练习 */
export interface PracticeRow { date: string; startTime: string; endTime: string; title: string; minutes: number; description: string; practice: string }
export interface GoalFields { title: string; periodStart: string; periodEnd: string; planStartStage: number; planStartedOn: string; planSchedule: TaskPlanSchedule }
/** 要排的日子，都含；today、clock 是用户时区的今天和现在几点（分钟），决定哪些练习算已经过了钟点 */
export interface DateRange { from: string; to: string; today: string; clock: number }
/**
 * 加锁以后读到的。busy 里没有正要换掉的那几条（连同会跟着删掉的小任务），也没有取消的；
 * taken 是这个目标还留着的练习的日子（做完的、取消的、已经过了钟点的）。
 * 夜里接着排时一条都不换，这个目标当天有任务（或有从它去掉的任务）就在 taken 里，不管是不是练习
 */
export interface PlanDay { goal: Task | null; busy: Map<string, Slot[]>; taken: Set<string> }
export interface PlanWrite { goal: GoalFields; rows: PracticeRow[] }

/** 没做、还没到钟点的练习：重排时换掉的、目标提前结束时一起删的，都只是这些。今天没写钟点的不算 */
export const isUpcomingPractice = (task: Task, { today, clock }: Pick<DateRange, 'today' | 'clock'>): boolean =>
  task.planPractice !== null && task.status === 1 && (task.periodStart > today || (task.periodStart === today && toMinutes(task.startTime) > clock));

const practicesOf = (goal: Task, rows: PracticeRow[], source: number): DeepPartial<Task>[] =>
  rows.map((row) => ({
    userId: goal.userId, parentId: goal.id, level: 4, source, status: 1,
    title: row.title, description: row.description, planPractice: row.practice,
    periodStart: row.date, periodEnd: row.date, startTime: row.startTime, endTime: row.endTime, estimatedDurationMin: row.minutes,
  }));

/** 照计划排练习。该建哪几条由调用方的 decide 照加锁以后读到的算，这里只管读和写：要么全写好，要么都不写 */
@Injectable()
export class TaskPlanService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly taskUndoService: TaskUndoService,
    private readonly analytics: AnalyticsService,
  ) {}

  /** 还没练完的那个目标：状态是未完成、有 planSchedule、最后一天不早于 today；没有是 null */
  activeGoal(userId: string, planId: string, today: string): Promise<Task | null> {
    return this.unfinished(this.dataSource.manager, today, { userId, planId });
  }

  /** 这份计划照这条消息里给看过的排过没有（一条消息里可能给看了几份）：排过的回那个目标现在的状态；没排过，或者撤销掉、删掉、已经不在了的是 null */
  async used(userId: string, planId: string, preview: string): Promise<number | null> {
    const goal = await this.dataSource.manager.findOneBy(Task, { userId, planId, planSchedule: Raw((column) => `${column} ->> 'preview' = :preview`, { preview }) });
    return goal?.status ?? null;
  }

  /** 不加锁地看：和 schedule 里读到的一样，给看怎么排时用 */
  async look(userId: string, planId: string, range: DateRange): Promise<PlanDay> {
    const goal = await this.activeGoal(userId, planId, range.today);
    return (await this.read(this.dataSource.manager, userId, goal, range, true)).day;
  }

  /** 照计划排：没有目标就建，有就换掉没做的。decide 返回 null 就什么都不写。整批能撤销 */
  async schedule(
    userId: string,
    planId: string,
    range: DateRange,
    decide: (day: PlanDay) => PlanWrite | null,
    change: TaskChangeContext,
  ): Promise<{ goal: Task; tasks: Task[]; replaced: number } | null> {
    const undo = this.taskUndoService;
    let isNew = false;
    const result = await this.locked(userId, async (manager) => {
      const existing = await this.unfinished(manager, range.today, { userId, planId });
      const { day, old } = await this.read(manager, userId, existing, range, true);
      const write = decide(day);
      if (!write) return null;

      isNew = !existing;
      const repo = manager.getRepository(Task);
      const snapshot = (id: string) => undo.snapshotTask(manager, id, userId);
      const before = existing && (await snapshot(existing.id));
      const goal = await repo.save(repo.create({ ...(existing ?? { userId, planId, level: 2, source: 1, status: 1, autoSplit: true }), ...write.goal }));
      await undo.recordOperation(manager, change, { kind: isNew ? 'create' : 'update', taskId: goal.id, before, after: await snapshot(goal.id) });
      // 撤销是倒着做的：先记删旧的再记建新的，撤销时新的先没了，旧的再回来
      await undo.removeTasks(manager, old.map((task) => task.id), userId, change);
      const tasks = await repo.save(repo.create(practicesOf(goal, write.rows, 1)));
      for (const { id } of tasks) await undo.recordOperation(manager, change, { kind: 'create', taskId: id, after: await snapshot(id) });
      return { goal, tasks, replaced: old.length };
    });
    if (!result) return null;

    for (const { level } of isNew ? [result.goal, ...result.tasks] : result.tasks) {
      void this.analytics.record(userId, 'task_created', { level, via: 'plugin' });
    }
    // 一次改了十几条也只记一条：用户只改了一次主意
    if (result.replaced > 0) void this.analytics.record(userId, 'task_changed', { level: 4, change: 'rescheduled', via: 'chat' });
    return result;
  }

  /**
   * 夜里接着排：source 3，不记撤销。decide 返回 null 就什么都不写；轮到它时已经练完、删掉了的也不写。返回新建几条。
   * 目标上只写最后一天和 planSchedule，decide 给的别的几项不管：名字、开始日子可能是用户改过的
   */
  async extend(userId: string, goalId: string, range: DateRange, decide: (day: PlanDay) => PlanWrite | null): Promise<number> {
    const created = await this.locked(userId, async (manager) => {
      const goal = await this.unfinished(manager, range.today, { userId, id: goalId });
      const write = goal && decide((await this.read(manager, userId, goal, range, false)).day);
      if (!write) return 0;

      const repo = manager.getRepository(Task);
      const { periodEnd, planSchedule } = write.goal;
      await repo.update(goal.id, { periodEnd, planSchedule });
      return (await repo.save(repo.create(practicesOf(goal, write.rows, 3)))).length;
    });
    for (let i = 0; i < created; i++) void this.analytics.record(userId, 'task_created', { level: 4, via: 'nightly' });
    return created;
  }

  private locked<T>(userId: string, work: (manager: EntityManager) => Promise<T>): Promise<T> {
    return this.dataSource.transaction(async (manager) => {
      await lockPlans(manager, userId);
      await lockPlanRows(manager, userId);
      return work(manager);
    });
  }

  // 按说最多一个；把练完的又改回未完成时会有两个，认后建的
  private unfinished(manager: EntityManager, today: string, which: FindOptionsWhere<Task>): Promise<Task | null> {
    return manager.getRepository(Task).findOne({
      where: { ...which, status: 1, planSchedule: Not(IsNull()), periodEnd: MoreThanOrEqual(today) },
      order: { id: 'DESC' },
    });
  }

  // old 是正要换掉的：没做的、还没到钟点的练习，不管在不在这几天里。夜里接着排（replacing 是 false）一条都不换，
  // 从这个目标拆出来、后来被去掉了的那天也算已有
  private async read(
    manager: EntityManager,
    userId: string,
    goal: Task | null,
    { from, to, today, clock }: DateRange,
    replacing: boolean,
  ): Promise<{ day: PlanDay; old: Task[] }> {
    const tasks = await manager.getRepository(Task).find({
      where: [{ userId, level: 4, periodStart: Between(from, to) }, ...(goal ? [{ userId, level: 4, parentId: goal.id }] : [])],
      order: { id: 'ASC' },
    });
    const ofGoal = (task: Task) => goal !== null && task.parentId === goal.id;
    const old = replacing ? tasks.filter((task) => ofGoal(task) && isUpcomingPractice(task, { today, clock })) : [];
    // 它们下面没做完的小任务（挂在做完的小任务下面的也是）会跟着删掉，也不算。下级的编号总比上级大，按编号走一遍就找得全
    const gone = new Set(old.map((task) => task.id));
    const under = new Set(gone);
    for (const task of tasks) {
      if (!under.has(task.parentId)) continue;
      under.add(task.id);
      if (task.status !== 2) gone.add(task.id);
    }

    const left = tasks.filter((task) => !gone.has(task.id));
    const dropped = (task: Task) => goal !== null && !replacing && (task.droppedGoalIds ?? []).map(String).includes(String(goal.id));
    const taken = new Set(left.filter((task) => (ofGoal(task) && (task.planPractice || !replacing)) || dropped(task)).map((task) => task.periodStart));
    return { day: { goal, busy: busySlots(left), taken }, old };
  }
}
