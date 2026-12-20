import { Test } from '@nestjs/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { AIMessageChunk, HumanMessage } from '@langchain/core/messages';
import { LlmService, claimsTaskChange } from './llm.service';
import { TasksService } from '../tasks/tasks.service';
import { UsersService } from '../users/users.service';
import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import { PluginChatBridge } from '../plugins/plugin-chat.bridge';

describe('claimsTaskChange（回复里是不是在声称任务已经办好）', () => {
  it.each([
    '12月练表达能力排好了，8次每次1小时：',
    '排好了，都写进日程了，手机日历会自动同步。',
    '任务都建好了，你刷新APP看看',
    '跑100km的任务和10条跑步安排都删了。',
    '改好了，12月31条读书全挪到20:30-20:45。',
    '好的，送娃记完了✓',
    '已经帮你安排了每周三下午的例会',
    '都已经写入日程了',
    '创建好了',
    '撤销好了',
    '已经撤销了刚才的修改',
    '刚才改的已经恢复原样了',
    '刚才的修改我帮你撤销过了',
    '撤销好了，再往前的就不能再撤销了',
    '已撤销刚才的修改，没有更多需要处理的了',
    '之前的修改都已经撤销过了',
    '这次的修改不能撤销了',
    '最近的修改已撤销，没有更早的了',
    '记好了：\n· 开会 · 15:00-16:00',
    '9月2日到30日：\n· 9月2日 · 19:00-20:00\n· 9月5日 · 19:00-20:00',
  ])('命中：%s', (text) => {
    expect(claimsTaskChange(text)).toBe(true);
  });

  it.each([
    '你好，有什么要安排的？',
    '这个我不清楚，我只管帮你排日程。有啥要安排的？',
    '早上好，今天有啥安排？',
    '我这边只能把任务同步到手机系统日历，APP里的日历显示我控制不了。',
    '这周三下午你有空吗？',
    '不客气',
    '没有可以撤销的修改',
    '',
  ])('不命中：%s', (text) => {
    expect(claimsTaskChange(text)).toBe(false);
  });
});

describe('LlmService.streamChat：没有真的动手就不能说办好了', () => {
  let service: LlmService;
  let tasks: {
    createTask: ReturnType<typeof vi.fn>;
    getTaskById: ReturnType<typeof vi.fn>;
    getMonthTasks: ReturnType<typeof vi.fn>;
    undoLastChange: ReturnType<typeof vi.fn>;
  };
  let invokeCalls: unknown[][];
  let script: Array<() => AIMessageChunk>;

  const reply = (content: string, tokens = 7) => () => {
    const m = new AIMessageChunk({ content });
    (m as unknown as { usage_metadata: unknown }).usage_metadata = { output_tokens: tokens, input_tokens: 0, total_tokens: tokens };
    return m;
  };
  const callTool = (name: string, args: Record<string, unknown>, content = '') => () => new AIMessageChunk({ content, tool_calls: [{ name, args, id: `call-${name}`, type: 'tool_call' }] });

  const user = { id: '3', timezone: 'Asia/Shanghai', sleepStartTime: '23:00', sleepEndTime: '07:00', workStartTime: '09:00', workEndTime: '18:00', userPromptHabit: null } as never;
  const createArgs = { level: 4, title: '练表达', period_start: '2026-12-04', period_end: '2026-12-04', start_time: '20:00', end_time: '21:00' };

  beforeEach(async () => {
    tasks = {
      createTask: vi.fn(async (d: { title: string }) => ({ id: '90', title: d.title })),
      getTaskById: vi.fn(async () => null),
      getMonthTasks: vi.fn(async () => []),
      undoLastChange: vi.fn(async () => ({ error: '没有可以撤销的修改' })),
    };
    const module = await Test.createTestingModule({
      providers: [
        LlmService,
        { provide: ConfigService, useValue: { get: (key: string, def?: unknown) => ({ 'llm.provider': 'deepseek', 'deepseek.api_key': 'test-key' } as Record<string, unknown>)[key] ?? def } },
        { provide: TasksService, useValue: tasks },
        { provide: UsersService, useValue: {} },
      ],
    }).compile();
    service = module.get(LlmService);
    invokeCalls = [];
    script = [];
    // 假模型：按剧本一轮一轮回答，并记下每一轮收到的消息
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

  async function run(message: string, history: Array<{ role: 'user' | 'assistant'; content: string }> = []) {
    const frames: Array<Record<string, unknown>> = [];
    for await (const raw of service.streamChat(user, message, history)) frames.push(JSON.parse(raw.replace(/^data: /, '').trim()));
    const text = frames.filter((f) => f.type === 'text').map((f) => f.content).join('');
    return { frames, text };
  }
  const lastMessageText = (call: unknown[]) => String((call[call.length - 1] as { content: unknown }).content);

  it('普通对话：只调用一次模型，原样回复，不触发纠正', async () => {
    script = [reply('你好，有什么要安排的？')];
    const { frames, text } = await run('你好');
    expect(text).toBe('你好，有什么要安排的？');
    expect(invokeCalls).toHaveLength(1);
    expect(frames[frames.length - 1]).toMatchObject({ type: 'done', outputTokens: 7 });
  });

  it('没调用工具就说排好了：这条回复不发出，模型被要求先动手；模型随后调用建任务工具，只发出真正的回复', async () => {
    script = [reply('12月练表达能力排好了，8次每次1小时：\n· 12月4日 · 20:00-21:00'), callTool('create_task', createArgs), reply('排好了：\n· 12月4日 · 20:00-21:00')];

    const { frames, text } = await run('帮我计划一下练表达', [{ role: 'assistant', content: '12月跑30km排好了' }]);

    expect(tasks.createTask).toHaveBeenCalledTimes(1);
    expect(text).toBe('排好了：\n· 12月4日 · 20:00-21:00');
    expect(text).not.toContain('8次每次1小时');
    expect(frames.some((f) => f.type === 'tool_result' && f.tool === 'create_task')).toBe(true);
    expect(frames[frames.length - 1]).toMatchObject({ type: 'done' });
    // 第二次调用模型时，最后一条是纠正提示，点名了要用的工具
    const reminder = lastMessageText(invokeCalls[1]);
    expect(invokeCalls[1][invokeCalls[1].length - 1]).toBeInstanceOf(HumanMessage);
    expect(reminder).toContain('没有调用任何工具');
    for (const name of ['create_task', 'decompose_task', 'update_task', 'delete_task', 'undo_last_change', 'query_tasks']) expect(reminder).toContain(name);
  });

  it('纠正之后模型仍然不动手：如实告诉用户没有成功，不创建任何任务，不发出编造的成功', async () => {
    script = [reply('排好了，都写进日程了'), reply('已经排好了，刷新看看')];

    const { frames, text } = await run('帮我安排一下');

    expect(tasks.createTask).not.toHaveBeenCalled();
    expect(text).toContain('没有真的操作成功');
    expect(text).toContain('再说一遍');
    expect(text).not.toContain('排好了');
    expect(frames[frames.length - 1]).toMatchObject({ type: 'done' });
    expect(invokeCalls).toHaveLength(2); // 只纠正一次
  });

  it('调用了建任务工具并成功，然后说排好了：不触发纠正', async () => {
    script = [callTool('create_task', createArgs), reply('排好了：\n· 12月4日 · 20:00-21:00')];
    const { text } = await run('帮我安排一下');
    expect(text).toBe('排好了：\n· 12月4日 · 20:00-21:00');
    expect(invokeCalls).toHaveLength(2);
    expect(tasks.createTask).toHaveBeenCalledTimes(1);
  });

  it('只调用了查询工具，然后列出日程清单：不触发纠正', async () => {
    script = [callTool('query_tasks', { period_start: '2026-12-02', period_end: '2026-12-02' }), reply('今天2件事：\n· 开会 · 15:00-16:00\n· 健身 · 19:00-20:00')];
    const { text } = await run('今天有什么安排');
    expect(text).toContain('开会');
    expect(invokeCalls).toHaveLength(2);
  });

  it('没调用任何工具却直接贴出日程清单：按声称办好处理，被拦住', async () => {
    script = [reply('今天2件事：\n· 开会 · 15:00-16:00\n· 健身 · 19:00-20:00'), callTool('query_tasks', { period_start: '2026-12-02', period_end: '2026-12-02' }), reply('今天没有安排')];
    const { text } = await run('今天有什么安排');
    expect(text).toBe('今天没有安排');
    expect(invokeCalls).toHaveLength(3);
  });

  it('调用建任务工具但失败了，随后还说排好了：被拦住，不发出假成功', async () => {
    tasks.createTask.mockRejectedValue(new Error('db down'));
    script = [callTool('create_task', createArgs), reply('排好了，都写进日程了'), reply('还是排好了')];

    const { text } = await run('帮我安排一下');

    expect(text).not.toContain('排好了');
    expect(text).toContain('没有真的操作成功');
  });

  it('父任务不存在导致拆解工具返回错误，随后说排好了：同样被拦住', async () => {
    script = [callTool('decompose_task', { parent_task_id: '999', sub_tasks: [{ title: '跑步', date: '2026-12-04' }] }), reply('排好了'), reply('排好了')];
    const { text } = await run('帮我安排一下');
    expect(text).toContain('没有真的操作成功');
    expect(tasks.createTask).not.toHaveBeenCalled();
  });

  it('提示词里有硬规则：只有工具成功之后才能说办好，每次都要重新调用工具', () => {
    const prompt = service.buildSystemPrompt(user);
    expect(prompt).toContain('必须真的调用');
    expect(prompt).toContain('工具返回成功之后才能说');
    expect(prompt).toContain('每次都要重新调用工具');
  });

  it.each([
    '刚才的修改我帮你撤销过了',
    '撤销好了，再往前的就不能再撤销了',
    '已撤销刚才的修改，没有更多需要处理的了',
  ])('没调用工具就声称撤销（%s）：被拦下并要求调用 undo_last_change', async (claim) => {
    script = [reply(claim), reply('没有可以撤销的修改')];

    const { frames, text } = await run('撤销刚才的修改');

    expect(text).toBe('没有可以撤销的修改');
    expect(text).not.toContain(claim);
    expect(invokeCalls).toHaveLength(2);
    expect(lastMessageText(invokeCalls[1])).toContain('undo_last_change');
    expect(tasks.undoLastChange).not.toHaveBeenCalled();
    expect(frames[frames.length - 1]).toMatchObject({ type: 'done' });
  });

  it('调用了撤销工具但返回没有可撤销的修改，随后说「都已经撤销过了」：不触发纠正', async () => {
    script = [callTool('undo_last_change', {}), reply('都已经撤销过了')];

    const { frames, text } = await run('撤销刚才的修改');

    expect(tasks.undoLastChange).toHaveBeenCalledTimes(1);
    expect(invokeCalls).toHaveLength(2);
    expect(text).toBe('都已经撤销过了');
    expect(frames.some((f) => f.type === 'tool_result' && f.tool === 'undo_last_change')).toBe(true);
    expect(frames[frames.length - 1]).toMatchObject({ type: 'done' });
  });
});

describe('LlmService.streamChat：插件工具失败后声称办好的护栏', () => {
  let invokeCalls: unknown[][];
  let script: Array<() => AIMessageChunk>;

  const reply = (content: string, tokens = 3) => () => {
    const m = new AIMessageChunk({ content });
    (m as unknown as { usage_metadata: unknown }).usage_metadata = { output_tokens: tokens, input_tokens: 0, total_tokens: tokens };
    return m;
  };
  const callTool = (name: string, args: Record<string, unknown> = {}, content = '') =>
    () => new AIMessageChunk({ content, tool_calls: [{ name, args, id: `call-${name}`, type: 'tool_call' }] });

  const user = {
    id: 'u42',
    timezone: 'Asia/Shanghai',
    sleepStartTime: '23:00',
    sleepEndTime: '07:00',
    workStartTime: '09:00',
    workEndTime: '18:00',
    userPromptHabit: null,
  } as never;

  // 假插件桥：buildTools 返回一个名为 plugin_ai_news__check_news 的工具
  // invokeResult 控制工具执行后返回什么（成功或错误 JSON）
  function makeFakeBridge(invokeResult: () => Promise<string>) {
    return {
      installedFor: vi.fn(async () => [{}]),
      buildTools: vi.fn((_user: unknown, _providers: unknown, _cards: unknown) => [
        tool(invokeResult, {
          name: 'plugin_ai_news__check_news',
          description: '查看今日 AI 新闻',
          schema: z.object({}),
        }),
      ]),
      promptSection: vi.fn(() => ''),
    };
  }

  async function buildWithBridge(bridge: ReturnType<typeof makeFakeBridge>) {
    const module = await Test.createTestingModule({
      providers: [
        LlmService,
        {
          provide: ConfigService,
          useValue: {
            get: (k: string, d?: unknown) =>
              ({ 'llm.provider': 'deepseek', 'deepseek.api_key': 'k' } as Record<string, unknown>)[k] ?? d,
          },
        },
        { provide: TasksService, useValue: { createTask: vi.fn(), getMonthTasks: vi.fn(async () => []), undoLastChange: vi.fn() } },
        { provide: UsersService, useValue: {} },
        { provide: PluginChatBridge, useValue: bridge },
      ],
    }).compile();
    const svc = module.get(LlmService);
    invokeCalls = [];
    script = [];
    (svc as unknown as { llm: unknown }).llm = {
      bindTools: () => ({
        invoke: async (messages: unknown[]) => {
          invokeCalls.push([...messages]);
          const next = script.shift();
          if (!next) throw new Error('剧本用完了');
          return next();
        },
      }),
    };
    return svc;
  }

  async function run(svc: LlmService, message: string) {
    const frames: Array<Record<string, unknown>> = [];
    for await (const raw of svc.streamChat(user, message, [])) {
      frames.push(JSON.parse(raw.replace(/^data: /, '').trim()));
    }
    return { text: frames.filter((f) => f.type === 'text').map((f) => f.content).join('') };
  }

  it('插件工具返回 error 后模型说"记好了"：被拦住，纠正提示被发出', async () => {
    const bridge = makeFakeBridge(async () =>
      JSON.stringify({ error: '插件暂时不可用：API 超时。这次没有办成，请如实告诉用户，不要改用别的工具代替。' }),
    );
    const svc = await buildWithBridge(bridge);

    // 模型调用插件工具（返回 error），然后声称成功，纠正后如实说
    script = [
      callTool('plugin_ai_news__check_news', {}),
      reply('记好了：\n· 开会 · 15:00-16:00'),
      reply('这次我没有真的操作成功，你的任务还没有变化。你再说一遍，我重新来。'),
    ];

    const { text } = await run(svc, '帮我查今日新闻');

    // 插件工具有 error 结果，successfulToolCalls 仍为 0，"记好了"命中 CLAIM_PATTERNS 被拦住
    expect(text).not.toContain('记好了：');
    expect(text).toContain('没有真的操作成功');
    expect(invokeCalls).toHaveLength(3); // 1=原始调用 2=纠正后重调 3=最终回复
  });

  it('纠正提示里包含「如果是插件的能力没有办成」那句话', async () => {
    const bridge = makeFakeBridge(async () => JSON.stringify({ error: '超时' }));
    const svc = await buildWithBridge(bridge);
    script = [
      callTool('plugin_ai_news__check_news', {}),
      reply('记好了：\n· 开会 · 15:00-16:00'),
      reply('这次没有成功'),
    ];
    await run(svc, '查新闻');
    // 第三次调用（纠正后重调）的最后一条消息是纠正提示
    // invokeCalls[0]：原始调用→工具调用；invokeCalls[1]：工具结果后重调→"记好了"（触发纠正）；invokeCalls[2]：纠正后重调，最后一条是 HumanMessage(CORRECTION_PROMPT)
    const correctionMsg = invokeCalls[2][invokeCalls[2].length - 1];
    expect(correctionMsg).toBeInstanceOf(HumanMessage);
    const correctionText = String((correctionMsg as { content: unknown }).content);
    expect(correctionText).toContain('如果是插件的能力没有办成，如实告诉用户没有办成，不要改用任务工具代替。');
  });

  it('插件工具成功（没有 error 字段）后模型说"记好了"：原样发出，不触发纠正', async () => {
    const bridge = makeFakeBridge(async () => JSON.stringify({ title: '今日 AI 新闻', items: ['新闻A'] }));
    const svc = await buildWithBridge(bridge);

    script = [
      callTool('plugin_ai_news__check_news', {}),
      reply('记好了：这是今日的 AI 新闻'),
    ];

    const { text } = await run(svc, '帮我查今日新闻');

    expect(text).toBe('记好了：这是今日的 AI 新闻');
    expect(invokeCalls).toHaveLength(2); // 没有纠正，只调用两次模型
  });
});
