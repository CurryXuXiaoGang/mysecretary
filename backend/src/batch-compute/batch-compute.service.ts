import { Injectable, Logger, Optional } from '@nestjs/common';
import { MarketService } from '../plugins/market/market.service';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Cron } from '@nestjs/schedule';
import { StateGraph, Annotation, END } from '@langchain/langgraph';
import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { AnalyticsService } from '../analytics/analytics.service';
import { User } from '../users/entities/user.entity';
import { busySlots } from '../tasks/busy-slots';
import { Task } from '../tasks/entities/task.entity';
import { GOAL_LEVELS } from '../tasks/goal-levels';
import { linkedIds } from '../tasks/goal-links';
import { withOverduePrefix } from '../tasks/overdue-title';
import { withTaskHistory } from '../tasks/task-history';
import { TaskPlanService } from '../tasks/task-plan.service';
import { BatchComputeLog } from './entities/batch-compute-log.entity';
import { LlmService } from '../chat/llm.service';
import { buildManualSlots, isFixed, overlapsManual } from './manual-task-conflict';
import { continueGoal, planStateOf } from './plan-continue';
import { buildPlannedDays } from './planned-days';
import { buildScheduleSystemPrompt } from './schedule-prompt';
import { addDays } from '../common/clock.util';
import { dateToCN, todayCN } from '../common/date.util';
import { errorKind } from '../common/error.util';
import {
  OVERDUE_CANDIDATE_DAYS,
  OVERDUE_LOOKBACK_DAYS,
  planMoves,
  selectOverdue,
} from './overdue-reschedule';
import { PluginInstallationsService } from '../plugins/plugin-installations.service';
import { PluginRegistry } from '../plugins/plugin-registry';
import { UserPluginsService } from '../plugins/recipes/user-plugins.service';

interface BatchState {
  userId: string;
  user: User;
  runDate: string;
  windowStart: string;
  windowEnd: string;
  highLevelTasks: Task[];
  existingDayTasks: Task[];
  /** 模型写的，原样放着；写库时再逐条整理，写坏一条只丢一条 */
  generatedTasks: Record<string, unknown>[];
  tasksCreated: number;
  tasksUpdated: number;
  error: string | null;
}

/** 该写文字的地方写成了对象就抛错：String 出来是"[object Object]"，会变成日历里一条怪任务 */
function textOf(value: unknown): string {
  if (value && typeof value === 'object') throw new TypeError('该是文字，写成了对象');
  return String(value || '');
}

/** 模型写的一条，整理成要存的任务 */
const toTask = (userId: string, t: Record<string, unknown>): Partial<Task> => ({
  userId,
  level: 4,
  title: textOf(t.title),
  periodStart: textOf(t.period_start),
  periodEnd: textOf(t.period_start),
  startTime: (t.start_time as string) || null,
  endTime: (t.end_time as string) || null,
  estimatedDurationMin: typeof t.estimated_duration_min === 'number' ? t.estimated_duration_min : null,
  parentId: (t.parent_id as string) || null,
  source: 3,
  status: 1,
});

/** 一晚里几处出的错连成一句，进运行日志；都没出错是 null */
const joinReasons = (...reasons: Array<string | null>): string | null => reasons.filter(Boolean).join('；') || null;

@Injectable()
export class BatchComputeService {
  private readonly logger = new Logger(BatchComputeService.name);

  constructor(
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectRepository(Task)
    private readonly taskRepo: Repository<Task>,
    @InjectRepository(BatchComputeLog)
    private readonly logRepo: Repository<BatchComputeLog>,
    private readonly llmService: LlmService,
    private readonly analytics: AnalyticsService,
    private readonly registry: PluginRegistry,
    private readonly userPlugins: UserPluginsService,
    private readonly installations: PluginInstallationsService,
    private readonly plans: TaskPlanService,
    @Optional() private readonly market?: MarketService,
  ) {}

  @Cron('0 2 * * *')
  async runBatchCompute() {
    this.logger.log('开始每晚批量计算...');
    const users = await this.userRepo.find({ where: { status: 1, isTest: false } });
    for (const user of users) {
      try {
        await this.runForUser(user);
      } catch (err: unknown) {
        this.logger.error(`用户 ${user.id} 批量计算失败: ${errorKind(err)}`);
      }
    }
    this.logger.log('每晚批量计算完成');
  }

  async runForUser(user: User): Promise<void> {
    const startTime = Date.now();
    const windowStart = todayCN('Asia/Shanghai');
    const runDate = windowStart;
    const windowEnd = (() => {
      const [y, m, d] = windowStart.split('-').map(Number);
      return new Date(Date.UTC(y, m - 1, d + 30)).toISOString().slice(0, 10);
    })();

    const graph = this.buildGraph();
    const initialState: BatchState = {
      userId: user.id,
      user,
      runDate,
      windowStart,
      windowEnd,
      highLevelTasks: [],
      existingDayTasks: [],
      generatedTasks: [],
      tasksCreated: 0,
      tasksUpdated: 0,
      error: null,
    };

    let finalState: BatchState;
    try {
      finalState = await graph.invoke(initialState);
      await this.logRepo.save(
        this.logRepo.create({
          userId: user.id,
          runDate,
          windowStart,
          windowEnd,
          status: finalState.error ? 2 : 1,
          tasksCreated: finalState.tasksCreated,
          tasksUpdated: finalState.tasksUpdated,
          errorMessage: finalState.error,
          durationMs: Date.now() - startTime,
        }),
      );
    } catch (err: unknown) {
      await this.logRepo.save(
        this.logRepo.create({
          userId: user.id,
          runDate,
          windowStart,
          windowEnd,
          status: 2,
          errorMessage: errorKind(err),
          durationMs: Date.now() - startTime,
        }),
      );
      throw err;
    }
  }

  // 照计划排的目标在这里接着排好，不再交给模型。返回还要交给模型的目标、排了几条练习、没排成的原因
  private async continuePlans(
    goals: Task[],
    { user, runDate, windowEnd }: Pick<BatchState, 'user' | 'runDate' | 'windowEnd'>,
  ): Promise<{ highLevelTasks: Task[]; tasksCreated: number; errors: string[] }> {
    // 以前按方案建的目标没记说好哪几天几点，当普通目标
    const byPlan = (goal: Task) => goal.planId && goal.planSchedule;
    if (!goals.some(byPlan)) return { highLevelTasks: goals, tasksCreated: 0, errors: [] };

    const installed = await this.installations.installedIds(user.id);
    const mine = await this.userPlugins.listMine(user.id);
    const fromMarket = await this.market?.providersFor(goals.flatMap((g) => g.planId ?? [])) ?? [];
    const now = new Date();
    const today = dateToCN(now, user.timezone || 'Asia/Shanghai');
    const highLevelTasks: Task[] = [];
    const errors: string[] = [];
    let tasksCreated = 0;
    for (const goal of goals) {
      if (!byPlan(goal)) {
        highLevelTasks.push(goal);
        continue;
      }
      // 练完了的，卸载了也不再交给模型
      if (goal.periodEnd < today) continue;
      const state = planStateOf(goal.planId, installed, this.registry.all(), mine, fromMarket);
      // 交给模型的和别的目标一样：到期日早于运行当天的不给
      if (state.kind === 'notInstalled' && goal.periodEnd >= runDate) highLevelTasks.push(goal);
      if (state.kind === 'broken') errors.push(`目标 ${goal.id} 的计划 ${goal.planId} 读不出来`);
      if (state.kind !== 'ready') continue;
      try {
        tasksCreated += await continueGoal(goal, state.plan, user, windowEnd, this.plans, now);
      } catch (err: unknown) {
        errors.push(`目标 ${goal.id} 照计划 ${goal.planId} 接着排出错：${errorKind(err)}`);
      }
    }
    for (const reason of errors) this.logger.error(`用户 ${user.id}：${reason}`);
    return { highLevelTasks, tasksCreated, errors };
  }

  private buildGraph() {
    const StateAnnotation = Annotation.Root({
      userId: Annotation<string>(),
      user: Annotation<User>(),
      runDate: Annotation<string>(),
      windowStart: Annotation<string>(),
      windowEnd: Annotation<string>(),
      highLevelTasks: Annotation<Task[]>(),
      existingDayTasks: Annotation<Task[]>(),
      generatedTasks: Annotation<Record<string, unknown>[]>(),
      tasksCreated: Annotation<number>(),
      tasksUpdated: Annotation<number>(),
      error: Annotation<string | null>(),
    });

    const fetchData = async (state: typeof StateAnnotation.State): Promise<Partial<typeof StateAnnotation.State>> => {
      const goals = await this.taskRepo
        .createQueryBuilder('t')
        .where('t.user_id = :userId', { userId: state.userId })
        .andWhere('t.level IN (:...levels)', { levels: GOAL_LEVELS })
        .andWhere('t.status = 1')
        // 不拆的和过期的不排；没记过拆不拆的是上线前的目标，算拆
        .andWhere('t.auto_split IS DISTINCT FROM false')
        // 照计划排的过没过期在 continuePlans 里按用户时区看：时区比上海晚的用户，那边可能还是最后一天
        .andWhere('(t.period_end >= :today OR (t.plan_id IS NOT NULL AND t.plan_schedule IS NOT NULL))', { today: state.runDate })
        // 两份计划说好同一个钟点时，先排的占住它：每晚的先后要一样，不然两份来回换
        .orderBy('t.id', 'ASC')
        .getMany();

      // 先排练习再读日程：模型看到的已有安排里要有今晚刚排的；模型出错时练习也已经排好
      const { highLevelTasks, tasksCreated, errors } = await this.continuePlans(goals, state);

      const existingDayTasks = await this.taskRepo
        .createQueryBuilder('t')
        .where('t.user_id = :userId', { userId: state.userId })
        .andWhere('t.level = 4')
        .andWhere('t.period_start BETWEEN :start AND :end', {
          start: state.windowStart,
          end: state.windowEnd,
        })
        .getMany();

      return { highLevelTasks, existingDayTasks, tasksCreated, error: joinReasons(...errors) };
    };

    const generateSchedule = async (state: typeof StateAnnotation.State): Promise<Partial<typeof StateAnnotation.State>> => {
      if (!state.highLevelTasks.length) {
        return { generatedTasks: [] };
      }

      const user = state.user;
      const systemPrompt = buildScheduleSystemPrompt(user);

      const userMsg = `高层级目标：
${JSON.stringify(state.highLevelTasks.map((t) => ({ id: t.id, level: t.level, title: t.title, periodStart: t.periodStart, periodEnd: t.periodEnd })), null, 2)}

已有日程安排（不得修改）：
${JSON.stringify(state.existingDayTasks.filter(isFixed).map((t) => ({ date: t.periodStart, startTime: t.startTime, endTime: t.endTime, title: t.title })), null, 2)}

请为 ${state.windowStart} 到 ${state.windowEnd} 这段时间生成合理的日级别任务安排。仅输出 JSON 数组，不要有其他文字。`;

      try {
        const response = await this.llmService.llm.invoke([
          new SystemMessage(systemPrompt),
          new HumanMessage(userMsg),
        ]);
        const content = typeof response.content === 'string' ? response.content : '';
        const jsonMatch = content.match(/\[[\s\S]*\]/);
        if (jsonMatch) return { generatedTasks: JSON.parse(jsonMatch[0]) };
      } catch (err: unknown) {
        // 解析报错的原话会带出一截模型写的内容，里面可能有练习的名字，只记种类
        const message = err instanceof SyntaxError ? '写回来的不是 JSON' : err instanceof Error ? err.message : String(err);
        return { error: joinReasons(state.error, `LLM 调用失败: ${message}`), generatedTasks: [] };
      }
      return { generatedTasks: [] };
    };

    const writeTasks = async (state: typeof StateAnnotation.State): Promise<Partial<typeof StateAnnotation.State>> => {
      let created = 0;

      // 检查 1：已有系统/手动任务的日子整天不动
      const manualSlots = buildManualSlots(state.existingDayTasks);
      const plannedDays = buildPlannedDays(state.existingDayTasks);
      let skipped = 0;
      let droppedPlanned = 0;

      // 模型写的上级只认这次交给它的目标
      const givenGoals = new Set(state.highLevelTasks.map((goal) => String(goal.id)));

      // 检查 2 准备：同一目标同一天已有子任务、归到它的任务、或从它拆出来后来被去掉了的任务 → 丢弃（对所有目标）
      // 以运行开始时的 existingDayTasks 为准；本次循环内不更新
      const existingChildDays = new Set<string>();
      for (const t of state.existingDayTasks) {
        for (const goalId of [t.parentId, ...linkedIds(t), ...(t.droppedGoalIds ?? [])]) {
          if (goalId) existingChildDays.add(`${goalId}|${t.periodStart}`);
        }
      }
      let droppedSameGoalDay = 0;
      const failures: string[] = [];

      for (const written of state.generatedTasks) {
        // 模型写坏的只丢这一条，后面的和逾期重排照常；整理、检查、写库哪一步都可能出错，放在一起
        try {
          const taskData = toTask(state.userId, written);
          if (!taskData.periodStart || !taskData.title) continue;
          if (taskData.parentId && !givenGoals.has(String(taskData.parentId))) taskData.parentId = null;

          // ── 检查 1a：已排好的日子 ───────────────────────────────────────────
          if (plannedDays.has(taskData.periodStart)) {
            droppedPlanned++;
            continue;
          }

          // ── 检查 1b：与手动任务、练习时间重叠 ──────────────────────────────
          if (overlapsManual(manualSlots, taskData.periodStart, taskData.startTime, taskData.endTime)) {
            skipped++;
            continue;
          }

          // ── 检查 2：同一目标同一天已有子任务 ────────────────────────────────
          if (taskData.parentId && existingChildDays.has(`${taskData.parentId}|${taskData.periodStart}`)) {
            droppedSameGoalDay++;
            continue;
          }

          await this.taskRepo.save(this.taskRepo.create(taskData));
          created++;
          void this.analytics.record(state.userId, 'task_created', { level: 4, via: 'nightly' });
        } catch (err: unknown) {
          failures.push(errorKind(err));
        }
      }

      if (droppedPlanned > 0)
        this.logger.log(`用户 ${state.userId}：丢弃 ${droppedPlanned} 个落在已排好日子上的生成任务`);
      if (skipped > 0)
        this.logger.log(`用户 ${state.userId}：跳过 ${skipped} 个与手动日程或练习时间重叠的生成任务`);
      if (droppedSameGoalDay > 0)
        this.logger.log(`用户 ${state.userId}：同一目标同一天已有任务，丢弃 ${droppedSameGoalDay} 个`);

      const failed = failures.length > 0 ? `写不进去 ${failures.length} 条：${[...new Set(failures)].join('、')}` : null;
      if (failed) this.logger.error(`用户 ${state.userId}：${failed}`);

      return { tasksCreated: state.tasksCreated + created, tasksUpdated: 0, error: joinReasons(state.error, failed) };
    };

    // 放在最后：读最新数据，避开刚补出来的任务；挪过去的 source=3 任务也不会让同一晚的空日子提前变成「已排好」
    const rescheduleOverdue = async (state: typeof StateAnnotation.State): Promise<Partial<typeof StateAnnotation.State>> => {
      let moved = 0;
      try {
        const today = state.runDate;
        const candidates = await this.taskRepo
          .createQueryBuilder('t')
          .where('t.user_id = :userId', { userId: state.userId })
          .andWhere('t.level = 4')
          .andWhere('t.period_start >= :from AND t.period_start < :today', {
            from: addDays(today, -OVERDUE_LOOKBACK_DAYS),
            today,
          })
          .orderBy('t.id', 'ASC')
          .getMany();
        const overdue = selectOverdue(candidates, today);
        if (overdue.length === 0) return { tasksUpdated: 0 };

        const upcoming = await this.taskRepo
          .createQueryBuilder('t')
          .where('t.user_id = :userId', { userId: state.userId })
          .andWhere('t.level = 4')
          .andWhere('t.period_start BETWEEN :today AND :end', {
            today,
            end: addDays(today, OVERDUE_CANDIDATE_DAYS - 1),
          })
          .getMany();

        const taskById = new Map(overdue.map((task) => [task.id, task]));
        for (const move of planMoves(overdue, today, busySlots(upcoming))) {
          const task = taskById.get(move.taskId);
          if (!task) continue;
          try {
            const result = await this.taskRepo.update(
              { id: move.taskId, userId: state.userId, status: 1, periodStart: move.fromDate },
              withTaskHistory({
                periodStart: move.toDate,
                periodEnd: move.toDate,
                startTime: move.startTime,
                endTime: move.endTime,
                title: withOverduePrefix(task.title, move.fromDate, state.user.language),
              }),
            );
            if (result.affected) moved++;
          } catch (err: unknown) {
            const message = err instanceof Error ? err.message : String(err);
            this.logger.error(`用户 ${state.userId}：挪动逾期任务 ${move.taskId} 失败: ${message}`);
          }
        }
        if (moved > 0) {
          this.logger.log(`用户 ${state.userId}：挪动了 ${moved} 个逾期未完成的任务`);
          // 自动挪的只记这一条，不再逐条记 task_changed：那是用户自己改期的信号
          void this.analytics.record(state.userId, 'overdue_moved', { count: moved });
        }
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        this.logger.error(`用户 ${state.userId}：重排逾期任务失败: ${message}`);
      }
      return { tasksUpdated: moved };
    };

    const workflow = new StateGraph(StateAnnotation)
      .addNode('fetchData', fetchData)
      .addNode('generateSchedule', generateSchedule)
      .addNode('writeTasks', writeTasks)
      .addNode('rescheduleOverdue', rescheduleOverdue)
      .addEdge('__start__', 'fetchData')
      .addEdge('fetchData', 'generateSchedule')
      .addEdge('generateSchedule', 'writeTasks')
      .addEdge('writeTasks', 'rescheduleOverdue')
      .addEdge('rescheduleOverdue', END);

    return workflow.compile();
  }
}
