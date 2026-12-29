import { Test } from '@nestjs/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { AIMessageChunk } from '@langchain/core/messages';
import { LlmService } from './llm.service';
import { TasksService } from '../tasks/tasks.service';
import { UsersService } from '../users/users.service';
import { SearchService } from '../search/search.service';
import { CreditService } from '../billing/credit.service';
import { fakeCredit, fakeSearch } from './testing/search-stubs';
import { analyticsOff } from '../analytics/testing/analytics-stub';

const user = {
  id: '3',
  timezone: 'Asia/Shanghai',
  sleepStartTime: '23:00',
  sleepEndTime: '07:00',
  workStartTime: '09:00',
  workEndTime: '18:00',
  userPromptHabit: null,
} as never;

describe('撤销上一次修改的工具和轮次上下文', () => {
  let service: LlmService;
  let tasks: {
    createTask: ReturnType<typeof vi.fn>;
    updateTask: ReturnType<typeof vi.fn>;
    deleteTask: ReturnType<typeof vi.fn>;
    undoLastChange: ReturnType<typeof vi.fn>;
    getTaskById: ReturnType<typeof vi.fn>;
    getMonthTasks: ReturnType<typeof vi.fn>;
    getTasksByIds: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    tasks = {
      createTask: vi.fn(async (d: { title: string }) => ({ id: '90', title: d.title })),
      updateTask: vi.fn(async (id: string) => ({ id })),
      deleteTask: vi.fn(async () => true),
      undoLastChange: vi.fn(async () => ({ done: true, reverted: { created: 1, updated: 0, deleted: 0 }, removedTasks: [], restoredTasks: [] })),
      getTaskById: vi.fn(async () => null),
      getMonthTasks: vi.fn(async () => []),
      getTasksByIds: vi.fn(async () => []),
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
        { provide: UsersService, useValue: {} },
        { provide: SearchService, useValue: fakeSearch() },
        { provide: CreditService, useValue: fakeCredit() },
      ],
    }).compile();
    service = module.get(LlmService);
  });

  it('undo_last_change 调用 TasksService，并把结果作为工具结果返回', async () => {
    const tools = service.buildTools({ id: 'u1' } as never, 'm1');
    const undo = tools.find((t) => t.name === 'undo_last_change')!;
    const result = JSON.parse(await (undo as any).invoke({}));

    expect(result).toEqual({ done: true, reverted: { created: 1, updated: 0, deleted: 0 }, removedTasks: [], restoredTasks: [] });
    expect(tasks.undoLastChange).toHaveBeenCalledTimes(1);
    expect(tasks.undoLastChange).toHaveBeenCalledWith('u1', expect.any(String));
  });

  it('decompose_task 批量创建的子任务都记在同一批次里', async () => {
    tasks.getTaskById.mockResolvedValue({ id: '5', title: '年度目标' });
    const tools = service.buildTools({ id: 'u1' } as never, 'm1');
    const decompose = tools.find((t) => t.name === 'decompose_task')!;
    await (decompose as any).invoke({
      parent_task_id: '5',
      sub_tasks: [
        { title: '子任务1', date: '2026-12-04' },
        { title: '子任务2', date: '2026-12-05' },
      ],
    });

    expect(tasks.createTask).toHaveBeenCalledTimes(2);
    const first = tasks.createTask.mock.calls[0][1];
    const second = tasks.createTask.mock.calls[1][1];
    expect(first).toEqual(second);
    expect(first).toMatchObject({ userId: 'u1', sourceMessageId: 'm1' });
    expect(first.batchKey).toMatch(/.+/);
  });

  it('同一轮里第二次调用 undo_last_change 被拦下，不会一次请求撤掉两批', async () => {
    const tools = service.buildTools({ id: 'u1' } as never, 'm1');
    const undo = tools.find((t) => t.name === 'undo_last_change')!;

    const first = JSON.parse(await (undo as any).invoke({}));
    expect(first.done).toBe(true);
    const second = JSON.parse(await (undo as any).invoke({}));

    expect(second.error).toContain('一次请求只能撤销一批');
    expect(tasks.undoLastChange).toHaveBeenCalledTimes(1);
  });

  it('没有可撤销内容时原样返回错误，供模型如实告知用户', async () => {
    tasks.undoLastChange.mockResolvedValue({ error: '没有可以撤销的修改' });
    const tools = service.buildTools({ id: 'u1' } as never, 'm1');
    const undo = tools.find((t) => t.name === 'undo_last_change')!;
    const result = JSON.parse(await (undo as any).invoke({}));
    expect(result).toEqual({ error: '没有可以撤销的修改' });
  });

  it('同一轮对话里的多个工具调用共用同一批次和用户消息编号，不同轮次分开', async () => {
    const batchContexts: Array<Record<string, unknown>> = [];
    tasks.createTask.mockImplementation(async (d: { title: string }, change: Record<string, unknown>) => {
      batchContexts.push(change);
      return { id: '90', title: d.title };
    });
    tasks.updateTask.mockImplementation(async (id: string, _userId: string, _fields: unknown, change: Record<string, unknown>) => {
      batchContexts.push(change);
      return { id };
    });

    let script: Array<() => AIMessageChunk> = [];
    const reply = (content: string) => () => new AIMessageChunk({ content });
    const callTool = (name: string, args: Record<string, unknown>) => () =>
      new AIMessageChunk({ content: '', tool_calls: [{ name, args, id: `call-${name}`, type: 'tool_call' }] });
    (service as unknown as { llm: unknown }).llm = {
      bindTools: () => ({
        invoke: async () => {
          const next = script.shift();
          if (!next) throw new Error('剧本用完了');
          return next();
        },
      }),
    };

    const drain = async (sourceMessageId: string, nextScript: typeof script) => {
      script = nextScript;
      for await (const _chunk of service.streamChat(user, '改一下', [], sourceMessageId)) {
        // 消费事件
      }
    };

    await drain('42', [
      callTool('create_task', { level: 4, title: 'A', period_start: '2026-12-04', period_end: '2026-12-04' }),
      callTool('update_task', { task_id: '90', title: 'A2' }),
      reply('改好了'),
    ]);
    expect(batchContexts).toHaveLength(2);
    expect(batchContexts[0].userId).toBe('3');
    expect(batchContexts[0].sourceMessageId).toBe('42');
    expect(batchContexts[0].batchKey).toMatch(/.+/);
    expect(batchContexts[1]).toEqual(batchContexts[0]);

    await drain('43', [
      callTool('create_task', { level: 4, title: 'B', period_start: '2026-12-05', period_end: '2026-12-05' }),
      reply('排好了'),
    ]);
    expect(batchContexts).toHaveLength(3);
    expect(batchContexts[2].sourceMessageId).toBe('43');
    expect(batchContexts[2].batchKey).not.toBe(batchContexts[0].batchKey);
  });

  it('模型调用 undo_last_change 时发出 tool_result 事件，撤销工具本身不产生新改动', async () => {
    let calls = 0;
    (service as unknown as { llm: unknown }).llm = {
      bindTools: () => ({
        invoke: async () => {
          calls++;
          if (calls === 1) {
            return new AIMessageChunk({
              content: '',
              tool_calls: [{ name: 'undo_last_change', args: {}, id: 'call-undo', type: 'tool_call' }],
            });
          }
          return new AIMessageChunk({ content: '撤销好了' });
        },
      }),
    };

    const frames: Array<Record<string, unknown>> = [];
    for await (const raw of service.streamChat(user, '撤销刚才的修改', [], '44')) {
      frames.push(JSON.parse(raw.replace(/^data: /, '').trim()));
    }

    const toolFrame = frames.find((f) => f.type === 'tool_result');
    expect(toolFrame).toMatchObject({ type: 'tool_result', tool: 'undo_last_change' });
    expect(String(toolFrame?.result)).toContain('"done":true');
    expect(tasks.undoLastChange).toHaveBeenCalledTimes(1);
    expect(frames.some((f) => f.type === 'text' && f.content === '撤销好了')).toBe(true);
    expect(tasks.createTask).not.toHaveBeenCalled();
    expect(tasks.updateTask).not.toHaveBeenCalled();
    expect(tasks.deleteTask).not.toHaveBeenCalled();
  });

  it('撤销结果里的批次时间按用户时区格式化后返回', async () => {
    tasks.undoLastChange.mockResolvedValue({
      done: true,
      batchCreatedAt: '2026-12-15T14:20:00.000Z',
      reverted: { created: 1, updated: 0, deleted: 0 },
      removedTasks: [],
      restoredTasks: [],
    });
    const tools = service.buildTools({ id: 'u1', timezone: 'Asia/Shanghai' } as never, 'm1');
    const undo = tools.find((t) => t.name === 'undo_last_change')!;
    const result = JSON.parse(await (undo as any).invoke({}));

    expect(result.batchCreatedAt).toContain('22:20');
    expect(result.batchCreatedAt).not.toContain('14:20');
  });

  it('系统提示词告诉模型如何撤销，且规则编号连续', () => {
    const prompt = service.buildSystemPrompt(user);
    expect(prompt).toContain('undo_last_change');
    expect(prompt).toContain('撤销刚才的修改');
    expect(prompt).toContain('告诉用户撤销的是几点的那次修改');
    const rules = prompt.slice(0, prompt.indexOf('═══ 汇报格式'));
    const numbers = [...rules.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]));
    expect(numbers).toEqual(numbers.map((_, i) => i + 1));
  });
});
