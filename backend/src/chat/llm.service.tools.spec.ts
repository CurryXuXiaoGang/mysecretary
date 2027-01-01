/**
 * 工具层行为测试（新增，工具函数直接调用，不走 streamChat）
 * 覆盖：decompose_task 拒绝不拆目标、create_task autoSplit 默认值、query_tasks autoSplit/goals、
 * update_task 传值和 splitRemoved 返回
 */
import { Test } from '@nestjs/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { LlmService } from './llm.service';
import { TasksService } from '../tasks/tasks.service';
import { TaskUpdateError } from '../tasks/task-errors';
import { UsersService } from '../users/users.service';
import { SearchService } from '../search/search.service';
import { CreditService } from '../billing/credit.service';
import { fakeCredit, fakeSearch } from './testing/search-stubs';
import { analyticsOff } from '../analytics/testing/analytics-stub';

describe('聊天工具层行为', () => {
  let service: LlmService;
  let tasks: Record<string, ReturnType<typeof vi.fn>>;

  beforeEach(async () => {
    tasks = {
      createTask: vi.fn(async (task: object) => ({ id: '301', ...task })),
      updateTask: vi.fn(async (id: string) => ({ id })),
      getMonthTasks: vi.fn(async () => []),
      goalsOfTasks: vi.fn(async () => new Map()),
      deleteTask: vi.fn(async () => true),
      getTasksByIds: vi.fn(async () => []),
      getTaskById: vi.fn(async () => null),
    };
    const module = await Test.createTestingModule({
      providers: [
        LlmService,
        analyticsOff(),
        {
          provide: ConfigService,
          useValue: {
            get: (key: string, def?: unknown) =>
              ({ 'llm.provider': 'deepseek', 'deepseek.api_key': 'test-key' } as Record<string, unknown>)[key] ?? def,
          },
        },
        { provide: TasksService, useValue: tasks },
        { provide: UsersService, useValue: { appendPromptHabit: vi.fn() } },
        { provide: SearchService, useValue: fakeSearch() },
        { provide: CreditService, useValue: fakeCredit() },
      ],
    }).compile();
    service = module.get(LlmService);
  });

  const call = async (name: string, args: Record<string, unknown>, language: 'zh' | 'en' = 'zh') => {
    const t = service.buildTools({ id: 'u1' } as never, 'm1', language).find((t) => t.name === name)!;
    return JSON.parse(await (t as any).invoke(args));
  };

  // ── decompose_task ────────────────────────────────────────────────────────────

  describe('decompose_task：拒绝不拆的目标', () => {
    beforeEach(() => {
      tasks.getTaskById.mockResolvedValue({ id: '1', title: '健身目标', autoSplit: false });
    });

    it('中文：返回 plan.error.notSplit', async () => {
      expect(await call('decompose_task', { parent_task_id: '1', sub_tasks: [] })).toEqual({ error: '这个目标不拆任务，不能用拆解工具。用户要排的话，先用 update_task 把 auto_split 改成 true，再拆' });
    });

    it('英文：返回 plan.error.notSplit', async () => {
      expect(await call('decompose_task', { parent_task_id: '1', sub_tasks: [] }, 'en')).toEqual({ error: 'This goal is set to not split into tasks. If the user wants it scheduled, first set auto_split to true with update_task, then split it.' });
    });
  });

  // ── create_task ───────────────────────────────────────────────────────────────

  describe('create_task：autoSplit 默认值规则', () => {
    it('目标（level=1）不带 auto_split → createTask 收到 autoSplit:false', async () => {
      await call('create_task', { level: 1, title: '读书', period_start: '2026-01-01', period_end: '2026-12-31' });
      expect(tasks.createTask).toHaveBeenCalledWith(expect.objectContaining({ autoSplit: false }), expect.anything());
    });

    it('目标（level=2）带 auto_split:true → createTask 收到 autoSplit:true', async () => {
      await call('create_task', { level: 2, title: '月跑步', period_start: '2026-12-01', period_end: '2026-12-31', auto_split: true });
      expect(tasks.createTask).toHaveBeenCalledWith(expect.objectContaining({ autoSplit: true }), expect.anything());
    });

    it('日级任务（level=4）不带 autoSplit 字段', async () => {
      await call('create_task', { level: 4, title: '健身', period_start: '2026-12-25', period_end: '2026-12-25', start_time: '19:00', end_time: '20:00' });
      const arg = tasks.createTask.mock.calls[0][0];
      expect(arg).not.toHaveProperty('autoSplit');
    });
  });

  describe('create_task：非法 goal_ids → {error} 不抛异常', () => {
    it('taskUpdateError 被捕获成 error 字段返回', async () => {
      tasks.createTask.mockRejectedValue(new TaskUpdateError('task.badGoal'));
      const result = await call('create_task', {
        level: 4, title: '健身', period_start: '2026-12-25', period_end: '2026-12-25', goal_ids: ['999'],
      });
      expect(result).toHaveProperty('error');
      expect(typeof result.error).toBe('string');
      expect(result.error.length).toBeGreaterThan(0);
    });
  });

  // ── query_tasks ───────────────────────────────────────────────────────────────

  describe('query_tasks：autoSplit 和 goals 字段', () => {
    beforeEach(() => {
      tasks.goalsOfTasks.mockResolvedValue(new Map([['2', [{ id: '1', title: '健身目标' }, { id: '5', title: '减重' }]], ['3', []]]));
      tasks.getMonthTasks.mockResolvedValue([
        {
          id: '1', level: 2, title: '健身目标', periodStart: '2026-12-01', startTime: null,
          endTime: null, status: 1, parentId: null, autoSplit: false, goalId: null, outcomeNote: null,
        },
        {
          id: '2', level: 4, title: '健身 25 号', periodStart: '2026-12-25', startTime: '19:00',
          endTime: '20:00', status: 1, parentId: null, autoSplit: null, goalId: '1', outcomeNote: null,
        },
        {
          id: '3', level: 4, title: '跑步', periodStart: '2026-12-26', startTime: null,
          endTime: null, status: 1, parentId: null, autoSplit: null, goalId: null, outcomeNote: null,
        },
      ]);
    });

    it('目标带 autoSplit 字段', async () => {
      const result = await call('query_tasks', {});
      expect(result[0]).toHaveProperty('autoSplit', false);
    });

    it('算在目标里的日任务带全部目标', async () => {
      const result = await call('query_tasks', {});
      expect(result[1].goals).toEqual([{ id: '1', title: '健身目标' }, { id: '5', title: '减重' }]);
    });

    it('没算在目标里的不带', async () => {
      const result = await call('query_tasks', {});
      expect(result[2]).not.toHaveProperty('goals');
    });
  });

  // ── update_task ───────────────────────────────────────────────────────────────

  describe('update_task：传给 updateTask 的值', () => {
    it('auto_split:false → fields.autoSplit=false', async () => {
      await call('update_task', { task_id: '7', auto_split: false });
      expect(tasks.updateTask).toHaveBeenCalledWith(
        '7', 'u1', expect.objectContaining({ autoSplit: false }), expect.anything(), undefined,
      );
    });

    it('加：只传要加的', async () => {
      await call('update_task', { task_id: '7', add_goal_ids: ['3'] });
      expect(tasks.updateTask.mock.calls[0][2]).toEqual({ addGoalIds: ['3'] });
    });

    it('换：加的和去掉的一起传；空的不传', async () => {
      await call('update_task', { task_id: '7', add_goal_ids: ['3'], remove_goal_ids: ['4'] });
      await call('update_task', { task_id: '7', add_goal_ids: [], remove_goal_ids: ['4'] });
      expect(tasks.updateTask.mock.calls.map((args: unknown[]) => args[2])).toEqual([{ addGoalIds: ['3'], removeGoalIds: ['4'] }, { removeGoalIds: ['4'] }]);
    });

    it('结果带现在算在的目标名和留下的条数', async () => {
      tasks.updateTask.mockResolvedValue({ id: '7', goals: ['减重', '每周运动'], tasksKept: 2 });
      const result = await call('update_task', { task_id: '7', add_goal_ids: ['3'] });
      expect(result).toMatchObject({ done: true, goals: ['减重', '每周运动'], tasks_kept: 2 });
      expect(result.message).toContain('2');
    });
  });

  describe('delete_task：删目标时留下几条', () => {
    it('带 tasks_kept 和要告诉用户的话', async () => {
      tasks.deleteTask.mockImplementation(async (_id: string, _user: string, _change: unknown, options: { onKept: (n: number) => void }) => {
        options.onKept(2);
        return true;
      });
      const result = await call('delete_task', { task_id: '7' });
      expect(result).toMatchObject({ done: true, tasks_kept: 2 });
      expect(result.message).toContain('2');
    });

    it('没有留下的就只说办好了', async () => {
      tasks.deleteTask.mockResolvedValue(true);
      expect(await call('delete_task', { task_id: '7' })).toEqual({ done: true });
    });
  });

  describe('update_task：改成不拆时返回 splitRemoved', () => {
    it('zh：结果含 split_removed 条数和要告诉用户的话', async () => {
      tasks.updateTask.mockResolvedValue({ id: '7', splitRemoved: 3 });
      const result = await call('update_task', { task_id: '7', auto_split: false });
      expect(result).toMatchObject({ done: true, id: '7', split_removed: 3 });
      expect(typeof result.message).toBe('string');
      expect(result.message.length).toBeGreaterThan(0);
    });

    it('en：消息是英文', async () => {
      tasks.updateTask.mockResolvedValue({ id: '7', splitRemoved: 2 });
      const result = await call('update_task', { task_id: '7', auto_split: false }, 'en');
      expect(result).toMatchObject({ done: true, id: '7', split_removed: 2 });
      expect(typeof result.message).toBe('string');
      // 英文消息里没有汉字
      expect(result.message).not.toMatch(/[\u4e00-\u9fff]/);
    });

    it('splitRemoved 为 0 时不带 split_removed 字段', async () => {
      tasks.updateTask.mockResolvedValue({ id: '7', splitRemoved: 0 });
      const result = await call('update_task', { task_id: '7', auto_split: false });
      expect(result).toEqual({ done: true, id: '7' });
    });

    it('没有改 autoSplit 时不带 split_removed', async () => {
      tasks.updateTask.mockResolvedValue({ id: '7' });
      const result = await call('update_task', { task_id: '7', status: 2 });
      expect(result).toEqual({ done: true, id: '7' });
    });
  });

  describe('decompose_task 的说明', () => {
    it('可拆的目标里包括季', () => {
      const t = service.buildTools({ id: 'u1' } as never, 'm1', 'zh').find((t) => t.name === 'decompose_task')!;
      expect(t.description).toContain('年/季/月/周');
    });
  });

  describe('update_task：auto_split 参数说明含删除警告', () => {
    it('说明里写明改成不拆会删掉拆出来的任务', () => {
      for (const language of ['zh', 'en'] as const) {
        const updateTool = service.buildTools({ id: 'u1' } as never, 'm1', language).find((t) => t.name === 'update_task')!;
        const schema = updateTool.schema as unknown as { shape: Record<string, { description: string }> };
        const desc = schema.shape.auto_split.description;
        expect(desc.length).toBeGreaterThan(20);
        // 参数说明里要有删除的字眼（中英文都要）
        expect(desc).toMatch(/删|delet|remov/i);
      }
    });
  });
});
