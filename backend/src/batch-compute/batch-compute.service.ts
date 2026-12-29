import { Injectable, Logger, Optional } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Cron } from '@nestjs/schedule';
import { StateGraph, Annotation, END } from '@langchain/langgraph';
import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { AnalyticsService } from '../analytics/analytics.service';
import { User } from '../users/entities/user.entity';
import { Task } from '../tasks/entities/task.entity';
import { withOverduePrefix } from '../tasks/overdue-title';
import { withTaskHistory } from '../tasks/task-history';
import { BatchComputeLog } from './entities/batch-compute-log.entity';
import { LlmService } from '../chat/llm.service';
import { buildManualSlots, overlapsManual } from './manual-task-conflict';
import { buildPlannedDays } from './planned-days';
import { buildScheduleSystemPrompt, buildPlanGoalsNote } from './schedule-prompt';
import type { PlanGoalNote, PlanWeekNote } from './schedule-prompt';
import { todayCN } from '../common/date.util';
import {
  OVERDUE_CANDIDATE_DAYS,
  OVERDUE_LOOKBACK_DAYS,
  addDays,
  buildOccupancy,
  planMoves,
  selectOverdue,
} from './overdue-reschedule';
import { GoalPlanCatalog } from '../plugins/goal-plans/goal-plan.catalog';
import { findPractice, practiceTaskFields } from '../plugins/goal-plans/plan-tasks';
import { planWindow, practiceCountInWeek } from './plan-goal-context';
import type { PlanGoalContext } from './plan-goal-context';

interface BatchState {
  userId: string;
  user: User;
  runDate: string;
  windowStart: string;
  windowEnd: string;
  highLevelTasks: Task[];
  existingDayTasks: Task[];
  planGoals: PlanGoalContext[];
  generatedTasks: Partial<Task>[];
  tasksCreated: number;
  tasksUpdated: number;
  error: string | null;
}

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
    @Optional() private readonly catalog?: GoalPlanCatalog,
  ) {}

  @Cron('0 2 * * *')
  async runBatchCompute() {
    this.logger.log('开始每晚批量计算...');
    const users = await this.userRepo.find({ where: { status: 1, isTest: false } });
    for (const user of users) {
      try {
        await this.runForUser(user);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        this.logger.error(`用户 ${user.id} 批量计算失败: ${message}`);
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
      planGoals: [],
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
      const message = err instanceof Error ? err.message : String(err);
      await this.logRepo.save(
        this.logRepo.create({
          userId: user.id,
          runDate,
          windowStart,
          windowEnd,
          status: 2,
          errorMessage: message,
          durationMs: Date.now() - startTime,
        }),
      );
      throw err;
    }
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
      planGoals: Annotation<PlanGoalContext[]>(),
      generatedTasks: Annotation<Partial<Task>[]>(),
      tasksCreated: Annotation<number>(),
      tasksUpdated: Annotation<number>(),
      error: Annotation<string | null>(),
    });

    const fetchData = async (state: typeof StateAnnotation.State): Promise<Partial<typeof StateAnnotation.State>> => {
      const highLevelTasks = await this.taskRepo
        .createQueryBuilder('t')
        .where('t.user_id = :userId', { userId: state.userId })
        .andWhere('t.level IN (1, 2, 3)')
        .andWhere('t.status = 1')
        .getMany();

      const existingDayTasks = await this.taskRepo
        .createQueryBuilder('t')
        .where('t.user_id = :userId', { userId: state.userId })
        .andWhere('t.level = 4')
        .andWhere('t.period_start BETWEEN :start AND :end', {
          start: state.windowStart,
          end: state.windowEnd,
        })
        .getMany();

      const planGoals: PlanGoalContext[] = [];
      if (this.catalog) {
        for (const task of highLevelTasks) {
          if (!task.planId || !task.planStartStage || !task.planStartedOn) continue;
          const plan = await this.catalog.usableFor(task.planId, {
            userId: state.userId,
            language: state.user.language,
          });
          if (!plan) continue;

          const { days, ended } = planWindow(plan, task.planStartStage, task.planStartedOn, state.windowStart, state.windowEnd);

          let existingPractices: Array<{ date: string; practice: string }> = [];
          if (days.length > 0) {
            const rows = await this.taskRepo
              .createQueryBuilder('t')
              .where('t.user_id = :userId', { userId: state.userId })
              .andWhere('t.parent_id = :goalId', { goalId: task.id })
              .andWhere('t.level = 4')
              .andWhere('t.plan_practice IS NOT NULL')
              .andWhere('t.period_start BETWEEN :start AND :end', {
                start: days[0].weekStart,
                end: state.windowEnd,
              })
              .getMany();
            existingPractices = rows.map((r) => ({ date: r.periodStart, practice: r.planPractice! }));
          }

          planGoals.push({
            goalId: task.id,
            plan,
            startStage: task.planStartStage,
            startedOn: task.planStartedOn,
            days,
            ended,
            existingPractices,
          });
        }
      }

      return { highLevelTasks, existingDayTasks, planGoals };
    };

    const generateSchedule = async (state: typeof StateAnnotation.State): Promise<Partial<typeof StateAnnotation.State>> => {
      if (!state.highLevelTasks.length) {
        return { generatedTasks: [] };
      }

      const user = state.user;
      const systemPrompt = buildScheduleSystemPrompt(user);

      // 计算每个方案目标在窗口内各方案周的练习现有数量，构造追加段
      const planGoalNotes: PlanGoalNote[] = state.planGoals
        .filter((ctx) => !ctx.ended)
        .map((ctx) => {
          const weekMap = new Map<number, { weekStart: string; weekEnd: string; stageIndex: number }>();
          for (const day of ctx.days) {
            if (!weekMap.has(day.planWeek)) {
              weekMap.set(day.planWeek, {
                weekStart: day.weekStart,
                weekEnd: day.weekEnd,
                stageIndex: day.stageIndex,
              });
            }
          }
          const weeks: PlanWeekNote[] = [];
          for (const [planWeek, wi] of weekMap) {
            const stage = ctx.plan.stages[wi.stageIndex];
            if (!stage) continue;
            weeks.push({
              planWeek,
              stageIndex: wi.stageIndex,
              weekStart: wi.weekStart,
              weekEnd: wi.weekEnd,
              practices: stage.practices.map((p) => ({
                code: p.code,
                title: p.title,
                minutes: p.minutes,
                timesPerWeek: p.timesPerWeek,
                existing: practiceCountInWeek(ctx, p.code, wi.weekStart, wi.weekEnd),
              })),
            });
          }
          return {
            goalId: ctx.goalId,
            goalTitle: state.highLevelTasks.find((t) => t.id === ctx.goalId)?.title ?? '',
            planName: ctx.plan.name,
            weeks: weeks.sort((a, b) => a.planWeek - b.planWeek),
          };
        });

      const planNote = buildPlanGoalsNote(planGoalNotes, user.language);

      const userMsg = `高层级目标：
${JSON.stringify(state.highLevelTasks.map((t) => ({ id: t.id, level: t.level, title: t.title, periodStart: t.periodStart, periodEnd: t.periodEnd })), null, 2)}

已有日程安排（不得修改）：
${JSON.stringify(state.existingDayTasks.filter((t) => t.source === 1).map((t) => ({ date: t.periodStart, startTime: t.startTime, endTime: t.endTime, title: t.title })), null, 2)}${planNote}

请为 ${state.windowStart} 到 ${state.windowEnd} 这段时间生成合理的日级别任务安排。仅输出 JSON 数组，不要有其他文字。`;

      try {
        const response = await this.llmService.llm.invoke([
          new SystemMessage(systemPrompt),
          new HumanMessage(userMsg),
        ]);
        const content = typeof response.content === 'string' ? response.content : '';
        const jsonMatch = content.match(/\[[\s\S]*\]/);
        if (jsonMatch) {
          const tasks: Partial<Task>[] = JSON.parse(jsonMatch[0]).map((t: Record<string, unknown>) => ({
            userId: state.userId,
            level: 4,
            title: String(t.title || ''),
            periodStart: String(t.period_start || ''),
            periodEnd: String(t.period_start || ''),
            startTime: (t.start_time as string) || null,
            endTime: (t.end_time as string) || null,
            estimatedDurationMin: typeof t.estimated_duration_min === 'number' ? t.estimated_duration_min : null,
            parentId: (t.parent_id as string) || null,
            planPractice: (t.practice as string) || null,
            source: 3,
            status: 1,
          }));
          return { generatedTasks: tasks };
        }
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        return { error: `LLM 调用失败: ${message}`, generatedTasks: [] };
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

      // 检查 2 准备：同一目标同一天已有子任务 → 丢弃（对所有目标）
      // 以运行开始时的 existingDayTasks 为准；本次循环内不更新
      const existingChildDays = new Set<string>();
      for (const t of state.existingDayTasks) {
        if (t.parentId) existingChildDays.add(`${t.parentId}|${t.periodStart}`);
      }
      let droppedSameGoalDay = 0;

      // 检查 3 准备：方案目标检查
      const planGoalMap = new Map(state.planGoals.map((ctx) => [ctx.goalId, ctx]));
      // 本次运行写入计数 key: `${goalId}|${planWeek}|${practiceCode}`
      const writtenThisRun = new Map<string, number>();
      let droppedPlan = 0;

      for (const taskData of state.generatedTasks) {
        if (!taskData.periodStart || !taskData.title) continue;

        // R4：保存模型给的练习代号；对所有非方案路径的任务清空 planPractice
        const modelPractice = taskData.planPractice ?? null;
        taskData.planPractice = null;

        // ── 检查 1a：已排好的日子 ─────────────────────────────────────────────
        if (plannedDays.has(taskData.periodStart)) {
          droppedPlanned++;
          continue;
        }

        // ── 检查 1b：与手动任务时间重叠 ──────────────────────────────────────
        if (overlapsManual(manualSlots, taskData.periodStart, taskData.startTime, taskData.endTime)) {
          skipped++;
          continue;
        }

        // ── 检查 2：同一目标同一天已有子任务 ──────────────────────────────────
        if (taskData.parentId && existingChildDays.has(`${taskData.parentId}|${taskData.periodStart}`)) {
          droppedSameGoalDay++;
          continue;
        }

        // ── 检查 3：方案目标专属检查 ─────────────────────────────────────────
        if (taskData.parentId) {
          const ctx = planGoalMap.get(taskData.parentId);
          if (ctx) {
            // 3a：方案已结束
            if (ctx.ended) {
              droppedPlan++;
              continue;
            }

            // 3b：这一天不在方案的 active 范围内
            const dayPos = ctx.days.find((d) => d.date === taskData.periodStart);
            if (!dayPos) {
              droppedPlan++;
              continue;
            }

            // 3c：practice 字段必须存在且属于当天阶段
            if (!modelPractice) {
              droppedPlan++;
              continue;
            }
            const ref = findPractice(ctx.plan, modelPractice);
            if (!ref || ref.stageIndex !== dayPos.stageIndex) {
              droppedPlan++;
              continue;
            }

            // 3d：每项练习每方案周不超过 timesPerWeek（R1：用 practiceCountInWeek 覆盖整个方案周）
            const weekKey = `${ctx.goalId}|${dayPos.planWeek}|${modelPractice}`;
            const existingCount = practiceCountInWeek(ctx, modelPractice, dayPos.weekStart, dayPos.weekEnd);
            const writtenCount = writtenThisRun.get(weekKey) ?? 0;
            if (existingCount + writtenCount >= ref.practice.timesPerWeek) {
              droppedPlan++;
              continue;
            }

            // 通过：按方案填写 title/estimatedDurationMin/description/planPractice
            const fields = practiceTaskFields(ctx.plan, modelPractice)!;
            taskData.title = fields.title;
            taskData.estimatedDurationMin = fields.estimatedDurationMin;
            taskData.description = fields.description;
            taskData.planPractice = fields.planPractice;

            writtenThisRun.set(weekKey, writtenCount + 1);
          }
        }

        await this.taskRepo.save(this.taskRepo.create(taskData));
        created++;
        void this.analytics.record(state.userId, 'task_created', { level: 4, via: 'nightly' });
      }

      if (droppedPlanned > 0)
        this.logger.log(`用户 ${state.userId}：丢弃 ${droppedPlanned} 个落在已排好日子上的生成任务`);
      if (skipped > 0)
        this.logger.log(`用户 ${state.userId}：跳过 ${skipped} 个与手动日程时间重叠的生成任务`);
      if (droppedSameGoalDay > 0)
        this.logger.log(`用户 ${state.userId}：同一目标同一天已有任务，丢弃 ${droppedSameGoalDay} 个`);
      if (droppedPlan > 0)
        this.logger.log(`用户 ${state.userId}：不符合方案，丢弃 ${droppedPlan} 个`);

      return { tasksCreated: created, tasksUpdated: 0 };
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
        for (const move of planMoves(overdue, today, buildOccupancy(upcoming))) {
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
