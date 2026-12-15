import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { Task } from './entities/task.entity';
import { TaskChangeContext, TaskUndoService, UndoResult } from './task-undo.service';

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
      .select('t.period_start', 'date')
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

  async getTaskById(userId: string, taskId: string): Promise<Task & { ancestors?: Task[] }> {
    const task = await this.taskRepo.findOne({ where: { id: taskId, userId } });
    if (!task) return null;

    const ancestors = await this.getAncestorChain(taskId);
    return { ...task, ancestors };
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

  async updateTask(taskId: string, userId: string, fields: Partial<Task>, change?: TaskChangeContext): Promise<Task> {
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(Task);
      const existing = await repo.findOne({ where: { id: taskId, userId } });
      if (!existing) return null;
      const before = change ? await this.taskUndoService.snapshotTask(manager, taskId, userId) : null;
      await repo.update({ id: taskId, userId }, fields);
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

  async deleteTask(taskId: string, userId: string, change?: TaskChangeContext): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const tree = await this.taskUndoService.captureTaskSubtree(manager, taskId, userId);
      if (!tree) return;

      // 已完成的下级保留（parent_id 置 null），未完成的级联删除
      await manager.query(
        `WITH RECURSIVE descendants AS (
          SELECT id, status FROM tasks WHERE parent_id = $1
          UNION ALL
          SELECT t.id, t.status FROM tasks t
          JOIN descendants d ON t.parent_id = d.id
        )
        UPDATE tasks SET parent_id = NULL WHERE id IN (
          SELECT id FROM descendants WHERE status = 2
        )`,
        [taskId],
      );
      await manager.query(
        `WITH RECURSIVE descendants AS (
          SELECT id FROM tasks WHERE parent_id = $1
          UNION ALL
          SELECT t.id FROM tasks t
          JOIN descendants d ON t.parent_id = d.id
        )
        DELETE FROM tasks WHERE id IN (
          SELECT id FROM descendants WHERE id NOT IN (
            SELECT id FROM tasks WHERE status = 2
          )
        )`,
        [taskId],
      );
      await manager.delete(Task, { id: taskId });
      if (change) {
        await this.taskUndoService.recordOperation(manager, change, {
          kind: 'delete',
          taskId: String(taskId),
          payload: { task: tree.task, descendants: tree.descendants },
        });
      }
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
}
