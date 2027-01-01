import { Test } from '@nestjs/testing';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { AIMessageChunk } from '@langchain/core/messages';
import { LlmService } from './llm.service';
import { TasksService } from '../tasks/tasks.service';
import { UsersService } from '../users/users.service';
import { SearchService } from '../search/search.service';
import { CreditService } from '../billing/credit.service';
import { fakeCredit, fakeSearch } from './testing/search-stubs';
import { analyticsOff } from '../analytics/testing/analytics-stub';

const user = { id: '7', timezone: 'Asia/Shanghai', sleepStartTime: '23:00', sleepEndTime: '07:00', workStartTime: '09:00', workEndTime: '18:00', userPromptHabit: null } as never;
const week = { period_start: '2026-12-28', period_end: '2027-01-03' };
const task = (date: string) => ({ id: date === '2026-12-31' ? '12' : '11', level: 4, title: '练字', periodStart: date, startTime: '15:00:00', endTime: '18:00:00', status: 2, parentId: null });
// 昨天补记过同名的事
const history = [
  { role: 'user' as const, content: '（发于12月30日）今天练了三小时字' },
  { role: 'assistant' as const, content: '（发于12月30日）建好了：今天下午3点到6点练字，已标完成。' },
];

describe('LlmService.streamChat：没去查，就不能说记过了、查过了', () => {
  let service: LlmService;
  let tasks: Record<'goalsOfTasks' | 'getMonthTasks' | 'createTask' | 'getTasksByIds', ReturnType<typeof vi.fn>>;
  let invokeCalls: unknown[][];
  let script: Array<() => AIMessageChunk>;

  const reply = (content: string) => () => new AIMessageChunk({ content });
  const callTool = (name: string, args: Record<string, unknown>) => () => new AIMessageChunk({ content: '', tool_calls: [{ name, args, id: `call-${name}`, type: 'tool_call' }] });
  const messageText = (call: unknown[], fromEnd = 1) => String((call[call.length - fromEnd] as { content: unknown }).content);
  const create = callTool('create_task', { level: 4, title: '练字', period_start: '2026-12-31', period_end: '2026-12-31', start_time: '15:00', end_time: '18:00', status: 2 });

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-31T09:10:00.000Z'));
    tasks = {
      goalsOfTasks: vi.fn(async () => new Map()), getMonthTasks: vi.fn(async () => [task('2026-12-30')]),
      createTask: vi.fn(async () => task('2026-12-31')),
      getTasksByIds: vi.fn(async () => []),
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

  afterEach(() => vi.useRealTimers());

  async function run(message: string, language: 'zh' | 'en' = 'zh', past = history) {
    let text = '';
    for await (const raw of service.streamChat(user, message, past, undefined, language)) {
      const frame = JSON.parse(raw.replace(/^data: /, '').trim());
      if (frame.type === 'text') text += frame.content;
    }
    return text;
  }

  it('昨天有同名已完成任务：照着历史说「已经记过了」被拦下，查过之后补建今天这条', async () => {
    script = [reply('今天下午3点到6点的练字已经记过了，不用再记一遍。'), callTool('query_tasks', week), create, reply('补记好了')];

    const text = await run('那今天练了三小时字吧');

    expect(text).not.toContain('记过');
    expect(text).toContain('补记好了');
    expect(tasks.createTask).toHaveBeenCalledWith(expect.objectContaining({ periodStart: '2026-12-31', status: 2 }), expect.anything());
    expect(messageText(invokeCalls[1])).toContain('query_tasks');
    // 查到的结果带日期，模型看得出那条是昨天的
    expect(messageText(invokeCalls[2])).toContain('2026-12-30');
  });

  it('没调工具就说「我查了今天」：同样被拦下', async () => {
    script = [reply('我查了今天，确实有一条：练字，15:00-18:00，已完成。'), callTool('query_tasks', week), create, reply('补记好了')];

    const text = await run('没看到啊');

    expect(text).not.toContain('我查了');
    expect(tasks.createTask).toHaveBeenCalledTimes(1);
  });

  it('今天确实记过：查过之后说「已经记过了」照常发出，不重复建', async () => {
    tasks.getMonthTasks.mockResolvedValue([task('2026-12-31')]);
    script = [callTool('query_tasks', week), reply('今天的练字已经记过了，不用再记一遍。')];

    const text = await run('今天练了三小时字');

    expect(text).toBe('今天的练字已经记过了，不用再记一遍。');
    expect(tasks.createTask).not.toHaveBeenCalled();
    expect(invokeCalls).toHaveLength(2);
  });

  it('纠正之后还是不查：如实说没查过，不发那句话', async () => {
    script = [reply('这个已经记过了。'), reply('记过了，不用再记。')];

    expect(await run('今天练了三小时字')).toBe('这次我没有去查你的记录，记没记过还说不准。你再说一遍，我查了再答。');
    expect(invokeCalls).toHaveLength(2);
  });

  it('英文同样', async () => {
    script = [reply("That's already logged, no need to add it again."), reply('I checked, it is there.')];

    expect(await run('I practised calligraphy for three hours today', 'en', [])).toBe("I didn't actually check your records this time, so I can't say whether that's already there. Please say it again and I'll look first.");
  });

  it.each([
    '这个习惯我已经记过了。',
    '还没记过，要记一条吗？',
    '你今天记过饭了吗？',
    '你记过的内容在插件页里能看到。',
    '要是我查过没有，就帮你补上。',
  ])('这些话不拦：%s', async (content) => {
    script = [reply(content)];

    expect(await run('嗯', 'zh', [])).toBe(content);
    expect(invokeCalls).toHaveLength(1);
  });
});
