import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Cron } from '@nestjs/schedule';
import { StateGraph, Annotation, END } from '@langchain/langgraph';
import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { User } from '../users/entities/user.entity';
import { Task } from '../tasks/entities/task.entity';
import { BatchComputeLog } from './entities/batch-compute-log.entity';
import { LlmService } from '../chat/llm.service';
import { buildManualSlots, overlapsManual } from './manual-task-conflict';

interface BatchState {
  userId: string;
  user: User;
  runDate: string;
  windowStart: string;
  windowEnd: string;
  highLevelTasks: Task[];
  existingDayTasks: Task[];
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
  ) {}

  @Cron('0 2 * * *')
  async runBatchCompute() {
    this.logger.log('开始每晚批量计算...');
    const users = await this.userRepo.find({ where: { status: 1 } });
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
    const runDate = new Date().toISOString().split('T')[0];
    const windowStart = runDate;
    const windowEnd = new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0];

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

      return { highLevelTasks, existingDayTasks };
    };

    const generateSchedule = async (state: typeof StateAnnotation.State): Promise<Partial<typeof StateAnnotation.State>> => {
      if (!state.highLevelTasks.length) {
        return { generatedTasks: [] };
      }

      const user = state.user;
      const systemPrompt = `你是一个日程排期引擎。根据用户的高层级目标，为未来一个月生成具体的日级别任务安排。

排期规则：
1. 不得覆盖或修改用户手动添加的日级别任务（source=1）
2. 默认不在睡眠时段（${user.sleepStartTime}-${user.sleepEndTime}）安排任务
3. 默认不在工作时段（${user.workStartTime}-${user.workEndTime}）安排自动任务
4. 合理分配时间，不要在同一天安排过多任务
5. 输出 JSON 数组，每个元素包含: title, period_start(YYYY-MM-DD), start_time(HH:MM), end_time(HH:MM), estimated_duration_min, parent_id(可选), level(固定为4)`;

      const userMsg = `高层级目标：
${JSON.stringify(state.highLevelTasks.map((t) => ({ id: t.id, level: t.level, title: t.title, periodStart: t.periodStart, periodEnd: t.periodEnd })), null, 2)}

已有日程安排（不得修改）：
${JSON.stringify(state.existingDayTasks.filter((t) => t.source === 1).map((t) => ({ date: t.periodStart, startTime: t.startTime, endTime: t.endTime, title: t.title })), null, 2)}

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
      let updated = 0;

      // 用户手动安排的时间段：生成的任务不许和它们重叠（模型不听话时的硬保护）
      const manualSlots = buildManualSlots(state.existingDayTasks);
      let skipped = 0;

      for (const taskData of state.generatedTasks) {
        if (!taskData.periodStart || !taskData.title) continue;
        if (overlapsManual(manualSlots, taskData.periodStart, taskData.startTime, taskData.endTime)) {
          skipped++;
          continue;
        }

        // 检查该日期是否已有系统生成的同类任务
        const existing = state.existingDayTasks.find(
          (t) => t.source !== 1 && t.periodStart === taskData.periodStart && t.title === taskData.title,
        );

        if (existing) {
          await this.taskRepo.update(existing.id, {
            startTime: taskData.startTime,
            endTime: taskData.endTime,
            estimatedDurationMin: taskData.estimatedDurationMin,
          });
          updated++;
        } else {
          const newTask = this.taskRepo.create(taskData);
          await this.taskRepo.save(newTask);
          created++;
        }
      }

      if (skipped > 0) this.logger.log(`用户 ${state.userId}：跳过 ${skipped} 个与手动日程时间重叠的生成任务`);
      return { tasksCreated: created, tasksUpdated: updated };
    };

    const workflow = new StateGraph(StateAnnotation)
      .addNode('fetchData', fetchData)
      .addNode('generateSchedule', generateSchedule)
      .addNode('writeTasks', writeTasks)
      .addEdge('__start__', 'fetchData')
      .addEdge('fetchData', 'generateSchedule')
      .addEdge('generateSchedule', 'writeTasks')
      .addEdge('writeTasks', END);

    return workflow.compile();
  }
}
