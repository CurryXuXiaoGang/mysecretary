// 隐私条款写明「从它拆出来、后来去掉了」的目标只保存、不发给模型。聊天这几处在这里抓；
// 夜间排期、复盘归类、复盘建议发给模型的内容在各自的测试里抓
import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { testAnalytics } from '../analytics/testing/analytics-stub';
import { LlmService } from '../chat/llm.service';
import { addDays } from '../common/clock.util';
import { todayCN } from '../common/date.util';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { User } from '../users/entities/user.entity';
import { Task } from './entities/task.entity';
import { TaskUndoBatch } from './entities/task-undo-batch.entity';
import { TaskUndoOperation } from './entities/task-undo-operation.entity';
import { TaskUndoService } from './task-undo.service';
import { TasksService } from './tasks.service';
import { seedTask, seedUser, taskRow } from './testing/task-seeds';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([User, Task, TaskUndoBatch, TaskUndoOperation]);
const DROPPED = '987654321';

describe.skipIf(!ds)('去掉过的目标不发给模型（聊天）', () => {
  let tasks: TasksService;
  let llm: LlmService;
  let user: string;
  let task: string;
  let goal: string;
  const today = todayCN('Asia/Shanghai');

  beforeEach(async () => {
    await ds!.query('TRUNCATE task_undo_operations, task_undo_batches, tasks, users RESTART IDENTITY CASCADE');
    tasks = new TasksService(ds!.getRepository(Task), ds!, new TaskUndoService(ds!), testAnalytics());
    const config = new ConfigService({ llm: { provider: 'deepseek' }, deepseek: { api_key: 'k' } });
    llm = new LlmService(config, tasks, {} as never, { isEnabled: () => false, pointsFor: () => 0 } as never, {} as never, testAnalytics());
    user = await seedUser(ds!);
    const day = { period_start: today, period_end: today };
    goal = String((await seedTask(ds!, user, { level: 2, title: '减重', period_start: today, period_end: addDays(today, 20) })).id);
    task = String((await seedTask(ds!, user, { ...day, title: '游泳' })).id);
    await ds!.query('UPDATE tasks SET dropped_goal_ids = $1 WHERE id = $2', [[DROPPED], task]);
  });
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  const call = async (name: string, args: Record<string, unknown>): Promise<string> =>
    (llm.buildTools({ id: user } as never, null).find((t) => t.name === name) as any).invoke(args);
  const clean = (sent: string) => {
    expect(sent).toContain('游泳');
    expect(sent).not.toContain(DROPPED);
    expect(sent).not.toMatch(/dropped/i);
  };

  it('查任务的结果、页面上下文进提示词的内容', async () => {
    clean(await call('query_tasks', { period_start: today, period_end: today }));

    for (const request of [{ type: 'task' as const, taskId: task }, { type: 'calendar' as const, date: today }]) {
      const pageContext = await tasks.resolvePageContext(user, request);
      clean(llm.buildSystemPrompt({ id: user } as never, 'zh', pageContext));
    }
  });

  it('改归属的返回、撤销的返回', async () => {
    const changed = await call('update_task', { task_id: task, add_goal_ids: [goal] });
    expect(changed).toContain('减重');
    expect(changed).not.toContain(DROPPED);

    const undone = await (llm.buildTools({ id: user } as never, null).find((t) => t.name === 'undo_last_change') as any).invoke({});
    clean(undone);
    expect((await taskRow(ds!, task)).dropped_goal_ids).toEqual([DROPPED]);
  });
});
