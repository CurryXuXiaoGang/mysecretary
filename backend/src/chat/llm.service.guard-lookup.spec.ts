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

const user = { id: '3', timezone: 'Asia/Shanghai', sleepStartTime: '23:00', sleepEndTime: '07:00', workStartTime: '09:00', workEndTime: '18:00', userPromptHabit: null } as never;
const lookup = { period_start: '2026-12-21', period_end: '2026-12-21' };

describe('LlmService.streamChat：只查询过、没有成功修改任务，就不能说办好了', () => {
  let service: LlmService;
  let tasks: Record<'deleteTask' | 'goalsOfTasks' | 'getMonthTasks' | 'undoLastChange', ReturnType<typeof vi.fn>>;
  let invokeCalls: unknown[][];
  let script: Array<() => AIMessageChunk>;

  const reply = (content: string) => () => {
    const m = new AIMessageChunk({ content });
    (m as unknown as { usage_metadata: unknown }).usage_metadata = { output_tokens: 5, input_tokens: 0, total_tokens: 5 };
    return m;
  };
  const callTool = (name: string, args: Record<string, unknown>) => () => new AIMessageChunk({ content: '', tool_calls: [{ name, args, id: `call-${name}`, type: 'tool_call' }] });
  const lastMessageText = (call: unknown[]) => String((call[call.length - 1] as { content: unknown }).content);

  beforeEach(async () => {
    tasks = {
      deleteTask: vi.fn(async () => true),
      goalsOfTasks: vi.fn(async () => new Map()), getMonthTasks: vi.fn(async () => []),
      undoLastChange: vi.fn(async () => ({ done: true, reverted: { created: 1, updated: 0, deleted: 0 }, removedTasks: [], restoredTasks: [] })),
    };
    const module = await Test.createTestingModule({
      providers: [
        LlmService,
        analyticsOff(),
        { provide: ConfigService, useValue: { get: (key: string, def?: unknown) => ({ 'llm.provider': 'deepseek', 'deepseek.api_key': 'test-key' } as Record<string, unknown>)[key] ?? def } },
        { provide: TasksService, useValue: tasks },
        { provide: UsersService, useValue: {} },
        { provide: SearchService, useValue: fakeSearch({ enabled: false }) },
        { provide: CreditService, useValue: fakeCredit(100) },
      ],
    }).compile();
    service = module.get(LlmService);
    invokeCalls = [];
    script = [];
    (service as unknown as { llm: unknown }).llm = {
      bindTools: () => ({
        invoke: async (messages: unknown[]) => {
          invokeCalls.push([...messages]);
          const next = script.shift();
          if (!next) throw new Error('剧本用完了，模型被多调用了一次');
          return next();
        },
      }),
    };
  });

  async function run(message: string, language: 'zh' | 'en') {
    const frames: Array<Record<string, unknown>> = [];
    for await (const raw of service.streamChat(user, message, [], undefined, language)) frames.push(JSON.parse(raw.replace(/^data: /, '').trim()));
    return { frames, text: frames.filter((f) => f.type === 'text').map((f) => f.content).join('') };
  }

  it('英文删除：先查询，然后没调用 delete_task 就回 "Deleted ✓"：被拦下，模型随后真的删除', async () => {
    script = [callTool('query_tasks', lookup), reply('Deleted ✓'), callTool('delete_task', { task_id: '5' }), reply('Gym task deleted.')];

    const { text } = await run('Delete the Gym task', 'en');

    expect(tasks.deleteTask).toHaveBeenCalledTimes(1);
    expect(text).toBe('Gym task deleted.');
    expect(text).not.toContain('✓');
    expect(invokeCalls).toHaveLength(4);
    const reminder = lastMessageText(invokeCalls[2]);
    for (const name of ['delete_task', 'undo_last_change', 'update_task']) expect(reminder).toContain(name);
    expect(reminder).toContain('Reply in English');
  });

  it('英文撤销：先查询，然后没调用 undo_last_change 就回 "Undone."：被拦下，模型随后真的撤销', async () => {
    script = [callTool('query_tasks', lookup), reply('Undone.'), callTool('undo_last_change', {}), reply('Reverted your 10:05 change.')];

    const { text } = await run('Undo that', 'en');

    expect(tasks.undoLastChange).toHaveBeenCalledTimes(1);
    expect(text).toBe('Reverted your 10:05 change.');
    expect(invokeCalls).toHaveLength(4);
  });

  it('第一人称也一样："I\'ve deleted it for you"', async () => {
    script = [callTool('query_tasks', lookup), reply("I've deleted it for you"), callTool('delete_task', { task_id: '5' }), reply('Done, it is gone.')];
    const { text } = await run('Remove the Gym task', 'en');
    expect(tasks.deleteTask).toHaveBeenCalledTimes(1);
    expect(text).toBe('Done, it is gone.');
  });

  it('纠正之后仍然不动手：如实告知没有成功，不发出编造的成功', async () => {
    script = [callTool('query_tasks', lookup), reply('Deleted ✓'), reply('Done ✓')];

    const { text } = await run('Delete the Gym task', 'en');

    expect(tasks.deleteTask).not.toHaveBeenCalled();
    expect(text).toBe("I couldn't actually do that this time, so your tasks haven't changed. Please say it again and I'll redo it.");
    expect(invokeCalls).toHaveLength(3);
  });

  it('删除工具调用失败了，随后还说 "Deleted ✓"：同样被拦下', async () => {
    tasks.deleteTask.mockRejectedValueOnce(new Error('db down'));
    script = [callTool('query_tasks', lookup), callTool('delete_task', { task_id: '5' }), reply('Deleted ✓'), reply("Sorry, I couldn't delete it.")];

    const { text } = await run('Delete the Gym task', 'en');

    expect(text).toBe("Sorry, I couldn't delete it.");
    expect(invokeCalls).toHaveLength(4);
  });

  it('中文：先查询，然后没调用 delete_task 就说「已经帮你删了」：被拦下，模型随后真的删除', async () => {
    script = [callTool('query_tasks', lookup), reply('已经帮你删了'), callTool('delete_task', { task_id: '5' }), reply('好，健身删掉了')];

    const { text } = await run('把明天的健身删掉', 'zh');

    expect(tasks.deleteTask).toHaveBeenCalledTimes(1);
    expect(text).toBe('好，健身删掉了');
    expect(lastMessageText(invokeCalls[2])).toContain('delete_task');
  });

  it.each([
    ['en', 'You have 2 tasks tomorrow:\n· Gym · 19:00-20:00\n· Meeting · 15:00-16:00', 'What do I have tomorrow?'],
    ['en', "I couldn't find a Gym task tomorrow, so there's nothing to delete.", 'Delete the Gym task'],
    ['en', 'Which one: Gym at 7pm or Gym at 9am?', 'Delete the Gym task'],
    ['en', "There's nothing to undo.", 'Undo that'],
    ['zh', '明天有两件事：\n· 开会 · 15:00-16:00\n· 健身 · 19:00-20:00', '明天有什么安排'],
    ['zh', '明天没有健身这个任务，没有可删的', '把明天的健身删掉'],
  ] as const)('只查询之后正常的回复不被拦（%s）：%s', async (language, replyText, message) => {
    script = [callTool('query_tasks', lookup), reply(replyText)];
    const { text } = await run(message, language);
    // 模型写的清单行下发时换成「•」，不画成任务卡片
    expect(text).toBe(replyText.replace(/^·/gm, '•'));
    expect(invokeCalls).toHaveLength(2);
  });

  it('已经成功删除之后说 "Deleted ✓"：不触发纠正', async () => {
    script = [callTool('query_tasks', lookup), callTool('delete_task', { task_id: '5' }), reply('Deleted ✓')];
    const { text } = await run('Delete the Gym task', 'en');
    expect(text).toBe('Deleted ✓');
    expect(invokeCalls).toHaveLength(3);
  });
});
