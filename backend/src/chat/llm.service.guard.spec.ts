import { Test } from '@nestjs/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { Logger } from '@nestjs/common';
import { AIMessageChunk, HumanMessage } from '@langchain/core/messages';
import { LlmService, claimsTaskChange } from './llm.service';
import { correctionPrompt } from './claim-guard';
import { TasksService } from '../tasks/tasks.service';
import { UsersService } from '../users/users.service';
import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import { PluginChatBridge } from '../plugins/plugin-chat.bridge';
import { SearchService } from '../search/search.service';
import { CreditService } from '../billing/credit.service';
import { fakeCredit, fakeSearch } from './testing/search-stubs';
import { ResolvedPageContext } from '../tasks/page-context';
import { analyticsOff } from '../analytics/testing/analytics-stub';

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

  it.each([
    '排好了，都写进日程了',
    '已经帮你安排了每周三下午的例会',
    '记好了：\n· 高铁 · 08:00-12:30',
    '都写入日程了',
    '创建好了',
  ])('联网搜索成功的回合里仍然命中：%s', (text) => {
    expect(claimsTaskChange(text, 'zh', true)).toBe(true);
  });

  it.each([
    '官方已经安排在 12 月 25 日开票',
    '航班已经调整到 10 点起飞',
    '考试报名已经添加了新的考点',
    '明天有小雨，据中国天气网',
  ])('联网搜索成功的回合里不命中：%s', (text) => {
    expect(claimsTaskChange(text, 'zh', true)).toBe(false);
  });

  it('同样的话在没有联网的回合里照旧命中', () => {
    expect(claimsTaskChange('官方已经安排在 12 月 25 日开票')).toBe(true);
  });
});

describe('claimsTaskChange：英文', () => {
  it.each([
    "All set, I've scheduled your meeting",
    "I've added it to your calendar",
    "I have just booked the gym for 19:00",
    'Your meeting has been scheduled for 3pm',
    "Done. I've deleted the 10 running tasks.",
    'I moved your workout to 19:00',
    "You're all set!",
    'Got it:\n· Meeting · 15:00-16:00',
    'Nine workouts in September:\n· Sep 2 · 19:00-20:00\n· Sep 5 · 19:00-20:00',
    "I've undone your last change",
    'Reverted. Your tasks are back to how they were.',
    'The changes have been undone',
    "I've rolled that update back",
    'All reverted.',
  ])('命中：%s', (text) => {
    expect(claimsTaskChange(text, 'en')).toBe(true);
  });

  it.each([
    'You have 3 tasks scheduled today',
    "Here's what's scheduled for tomorrow",
    'What would you like to schedule?',
    'Do you want me to add it?',
    "I'll add it once you confirm the time.",
    "I can't change how the calendar app shows things; I only sync tasks to it.",
    "There's nothing to undo.",
    'Do you want me to undo it?',
    'Sure, what time works for you?',
    'Good morning! What are we planning today?',
    '',
  ])('不命中：%s', (text) => {
    expect(claimsTaskChange(text, 'en')).toBe(false);
  });

  it('中文文本在中文模式下命中，在英文模式下不会因为词表不同而误判', () => {
    expect(claimsTaskChange('排好了', 'zh')).toBe(true);
    expect(claimsTaskChange('排好了', 'en')).toBe(false);
  });
});

describe('claimsTaskChange：英文 afterSearch', () => {
  it.each([
    'Tickets have been scheduled to go on sale on Dec 25',
    'The concert has been rescheduled to January 10',
  ])('联网搜索后不命中（被动完成态）：%s', (text) => {
    expect(claimsTaskChange(text, 'en', true)).toBe(false);
  });

  it.each([
    'Tickets have been scheduled to go on sale on Dec 25',
    'The concert has been rescheduled to January 10',
  ])('无联网搜索时被动完成态命中（确保模式差异已锁定）：%s', (text) => {
    expect(claimsTaskChange(text, 'en', false)).toBe(true);
  });

  it('第一人称完成态在联网搜索后仍命中', () => {
    expect(claimsTaskChange("I've scheduled it for you", 'en', true)).toBe(true);
  });

  it('汇报格式清单行在联网搜索后仍命中', () => {
    expect(claimsTaskChange('· Meeting · 15:00-16:00', 'en', true)).toBe(true);
  });
});

describe('LlmService.streamChat：没有真的动手就不能说办好了', () => {
  let service: LlmService;
  let tasks: {
    createTask: ReturnType<typeof vi.fn>;
    updateTask: ReturnType<typeof vi.fn>;
    getTaskById: ReturnType<typeof vi.fn>;
    goalsOfTasks: ReturnType<typeof vi.fn>;
    getMonthTasks: ReturnType<typeof vi.fn>;
    undoLastChange: ReturnType<typeof vi.fn>;
    getTasksByIds: ReturnType<typeof vi.fn>;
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
      updateTask: vi.fn(async () => ({ id: '101' })),
      getTaskById: vi.fn(async () => null),
      goalsOfTasks: vi.fn(async () => new Map()), getMonthTasks: vi.fn(async () => []),
      undoLastChange: vi.fn(async () => ({ error: '没有可以撤销的修改' })),
      // 卡片另在 llm.service.task-cards.spec.ts 里测；这里取不到任务，不追加卡片
      getTasksByIds: vi.fn(async () => []),
    };
    const module = await Test.createTestingModule({
      providers: [
        LlmService,
        analyticsOff(),
        { provide: ConfigService, useValue: { get: (key: string, def?: unknown) => ({ 'llm.provider': 'deepseek', 'deepseek.api_key': 'test-key' } as Record<string, unknown>)[key] ?? def } },
        { provide: TasksService, useValue: tasks },
        { provide: UsersService, useValue: {} },
        { provide: SearchService, useValue: fakeSearch({ enabled: true }) },
        { provide: CreditService, useValue: fakeCredit(100) },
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

  async function run(
    message: string,
    history: Array<{ role: 'user' | 'assistant'; content: string }> = [],
    language: 'zh' | 'en' = 'zh',
    pageContext?: ResolvedPageContext,
  ) {
    const frames: Array<Record<string, unknown>> = [];
    for await (const raw of service.streamChat(user, message, history, undefined, language, pageContext)) frames.push(JSON.parse(raw.replace(/^data: /, '').trim()));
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
    expect(text).toBe('排好了：\n• 12月4日 · 20:00-21:00');
    expect(text).not.toContain('8次每次1小时');
    expect(frames.some((f) => f.type === 'tool_result' && f.tool === 'create_task')).toBe(true);
    expect(frames[frames.length - 1]).toMatchObject({ type: 'done' });
    // 第二次调用模型时，最后一条是纠正提示，点名了要用的工具
    const reminder = lastMessageText(invokeCalls[1]);
    expect(invokeCalls[1][invokeCalls[1].length - 1]).toBeInstanceOf(HumanMessage);
    expect(reminder).toContain('没有调用任何工具');
    for (const name of ['create_task', 'decompose_task', 'update_task', 'delete_task', 'undo_last_change', 'query_tasks']) expect(reminder).toContain(name);
  });

  it('拦下回复时记的日志不带回复内容', async () => {
    const warn = vi.spyOn((service as unknown as { logger: Logger }).logger, 'warn');
    script = [reply('和王医生的复诊排好了'), reply('和王医生的复诊排好了')];
    for await (const _ of service.streamChat(user, '帮我排复诊', [])) { /* 读完即可 */ }
    expect(warn.mock.calls[0][0]).toBe('模型没有调用工具就声称已办好，已要求它重做');
    expect(JSON.stringify(warn.mock.calls)).not.toContain('王医生');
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
    expect(text).toBe('排好了：\n• 12月4日 · 20:00-21:00');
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

  it('英文：没调用工具就说排好了，被拦下，纠正提示是英文，模型随后调用建任务工具', async () => {
    script = [reply("All set, I've scheduled it:\n· Practice · 20:00-21:00"), callTool('create_task', createArgs), reply('Got it:\n· Practice · 20:00-21:00')];

    const { text } = await run('Plan some speaking practice', [], 'en');

    expect(tasks.createTask).toHaveBeenCalledTimes(1);
    expect(text).toBe('Got it:\n• Practice · 20:00-21:00');
    const reminder = lastMessageText(invokeCalls[1]);
    expect(reminder).toContain('without calling any tool');
    expect(reminder).toContain('Reply in English');
    for (const name of ['create_task', 'decompose_task', 'update_task', 'delete_task', 'undo_last_change', 'query_tasks']) expect(reminder).toContain(name);
  });

  it('英文：纠正之后模型仍然不动手，如实用英文告知，不发出编造的成功', async () => {
    script = [reply("I've scheduled it for you"), reply("All set, it's in your calendar")];

    const { text } = await run('Schedule lunch', [], 'en');

    expect(tasks.createTask).not.toHaveBeenCalled();
    expect(text).toBe("I couldn't actually do that this time, so your tasks haven't changed. Please say it again and I'll redo it.");
    expect(invokeCalls).toHaveLength(2);
  });

  it('英文：只查询然后说 "You have 3 tasks scheduled today"，不被误拦', async () => {
    script = [callTool('query_tasks', { period_start: '2026-12-02', period_end: '2026-12-02' }), reply('You have 3 tasks scheduled today')];
    const { text } = await run('What do I have today?', [], 'en');
    expect(text).toBe('You have 3 tasks scheduled today');
    expect(invokeCalls).toHaveLength(2);
  });

  it('英文：没有调用任何工具，却直接说 "You have 3 tasks scheduled today"：不是声称办好，原样发出', async () => {
    script = [reply('You have 3 tasks scheduled today')];
    const { text } = await run('What do I have today?', [], 'en');
    expect(text).toBe('You have 3 tasks scheduled today');
    expect(invokeCalls).toHaveLength(1);
  });

  it('英文：没调用工具就声称撤销，被拦下并要求调用 undo_last_change', async () => {
    script = [reply("I've undone your last change"), reply("There's nothing to undo.")];
    const { text } = await run('Undo that', [], 'en');
    expect(text).toBe("There's nothing to undo.");
    expect(lastMessageText(invokeCalls[1])).toContain('undo_last_change');
  });

  it('中文的兜底文案不变', async () => {
    script = [reply('排好了，都写进日程了'), reply('已经排好了，刷新看看')];
    const { text } = await run('帮我安排一下');
    expect(text).toBe('这次我没有真的操作成功，你的任务还没有变化。你再说一遍，我重新来。');
  });

  const searchArgs = { query: '周五北京到上海的高铁时刻', depth: 'quick' };

  it('联网搜索：先下发状态帧，再下发只有占位说明的 tool_result，搜索原文不发给客户端', async () => {
    script = [callTool('web_search', searchArgs), reply('明天有小雨，据中国天气网。')];

    const { frames, text } = await run('明天北京天气');

    const statusIdx = frames.findIndex((f) => f.type === 'status');
    const resultIdx = frames.findIndex((f) => f.type === 'tool_result' && f.tool === 'web_search');
    expect(statusIdx).toBeGreaterThanOrEqual(0);
    expect(statusIdx).toBeLessThan(resultIdx);
    expect(frames[statusIdx].message).toBe('正在联网查资料（消耗 15 点）…');
    expect(frames[resultIdx].result).toBe('[已联网搜索，消耗 15 点]');
    expect(JSON.stringify(frames)).not.toContain('weather.example');
    expect(text).toBe('明天有小雨，据中国天气网。');
  });

  it('深档的状态帧写明消耗 30 点', async () => {
    script = [callTool('web_search', { query: '比较几家驾校', depth: 'deep' }), reply('我查到三家。')];
    const { frames } = await run('帮我比较几家驾校');
    expect(frames.find((f) => f.type === 'status')?.message).toBe('正在联网查资料（消耗 30 点）…');
  });

  it('搜索之后没建任务就说排好了：搜索不算成功调用，这条回复被拦下，模型被要求先动手', async () => {
    script = [callTool('web_search', searchArgs), reply('排好了：\n· 高铁 · 08:00-12:30'), callTool('create_task', createArgs), reply('排好了：\n· 12月4日 · 20:00-21:00')];

    const { text } = await run('把周五去上海的高铁排进日程');

    expect(tasks.createTask).toHaveBeenCalledTimes(1);
    expect(text).toBe('排好了：\n• 12月4日 · 20:00-21:00');
    expect(text).not.toContain('高铁');
    expect(invokeCalls).toHaveLength(4);
    expect(lastMessageText(invokeCalls[2])).toContain('没有调用任何工具');
  });

  it('搜索之后的纯问答：「官方已经安排在 12 月 25 日开票」原样发出，不被误拦', async () => {
    script = [callTool('web_search', searchArgs), reply('官方已经安排在 12 月 25 日开票，据大麦网。')];

    const { text } = await run('某演唱会什么时候开票');

    expect(text).toBe('官方已经安排在 12 月 25 日开票，据大麦网。');
    expect(invokeCalls).toHaveLength(2);
  });

  it('搜索加查询日程之后说排好了：已成功调用过工具，不触发纠正', async () => {
    script = [callTool('web_search', searchArgs), callTool('query_tasks', { period_start: '2026-12-02', period_end: '2026-12-02' }), reply('排好了')];

    const { text } = await run('帮我看看周五');

    expect(text).toBe('排好了');
    expect(invokeCalls).toHaveLength(3);
  });

  describe('带页面上下文', () => {
    const taskContext: ResolvedPageContext = {
      kind: 'task',
      task: {
        id: '101', level: 4, title: '开会', periodStart: '2026-12-22', periodEnd: '2026-12-22',
        startTime: '15:00', endTime: '16:00', estimatedDurationMin: null, status: 1, description: null, descriptionTruncated: false,
      },
      ancestors: [],
    };
    const updateArgs = { task_id: '101', start_time: '16:00', end_time: '17:00' };

    it('上下文写进这一轮的系统提示词，任务编号可见', async () => {
      script = [reply('你好')];

      await run('这个改到 16 点', [], 'zh', taskContext);

      const system = String((invokeCalls[0][0] as { content: unknown }).content);
      expect(system).toContain('═══ 用户此刻正在看 ═══');
      expect(system).toContain('[编号 101] 日级任务「开会」');
    });

    it('没有上下文时系统提示词里没有这个小节', async () => {
      script = [reply('你好')];

      await run('你好');

      expect(String((invokeCalls[0][0] as { content: unknown }).content)).not.toContain('用户此刻正在看');
    });

    it('带上下文也不能没调用工具就说改好了：回复被拦下，模型被要求先动手', async () => {
      script = [reply('改好了：\n· 开会 · 16:00-17:00'), callTool('update_task', updateArgs), reply('改好了：\n· 开会 · 16:00-17:00')];

      const { text } = await run('改到 16 点', [], 'zh', taskContext);

      expect(tasks.updateTask).toHaveBeenCalledTimes(1);
      expect(tasks.updateTask).toHaveBeenCalledWith(
        '101',
        '3',
        { startTime: '16:00', endTime: '17:00' },
        expect.objectContaining({ userId: '3', sourceMessageId: null }),
        'Asia/Shanghai',
      );
      expect(text).toBe('改好了：\n• 开会 · 16:00-17:00');
      expect(invokeCalls).toHaveLength(3);
      expect(lastMessageText(invokeCalls[1])).toContain('没有调用任何工具');
    });

    it('带上下文，纠正之后模型仍然不动手：如实告诉用户没有成功，任务没有被改', async () => {
      script = [reply('改好了'), reply('已经改好了')];

      const { text } = await run('改到 16 点', [], 'zh', taskContext);

      expect(tasks.updateTask).not.toHaveBeenCalled();
      expect(text).toContain('没有真的操作成功');
      // 两条被丢弃的「已声称改好」回复不应发给客户端
      expect(text).not.toContain('改好了');
      expect(text).not.toContain('已经改好了');
    });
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

  // 假插件桥：buildTools 返回一个工具，invokeResult 控制工具执行后返回什么（成功或错误 JSON）
  // opts.toolName 指定工具名（默认 plugin_ai_news__check_news）；opts.changesData 指定是否改动数据
  function makeFakeBridge(
    invokeResult: () => Promise<string>,
    opts: { toolName?: string; changesData?: boolean } = {},
  ) {
    const toolName = opts.toolName ?? 'plugin_ai_news__check_news';
    return {
      installedFor: vi.fn(async () => [{}]),
      buildTools: vi.fn((_user: unknown, _providers: unknown, _cards: unknown) => [
        tool(invokeResult, { name: toolName, description: '测试插件能力', schema: z.object({}) }),
      ]),
      promptSection: vi.fn(() => ''),
      dataChangingToolNames: vi.fn(() => (opts.changesData ? new Set([toolName]) : new Set<string>())),
    };
  }

  async function buildWithBridge(bridge: ReturnType<typeof makeFakeBridge>) {
    const module = await Test.createTestingModule({
      providers: [
        LlmService,
        analyticsOff(),
        {
          provide: ConfigService,
          useValue: {
            get: (k: string, d?: unknown) =>
              ({ 'llm.provider': 'deepseek', 'deepseek.api_key': 'k' } as Record<string, unknown>)[k] ?? d,
          },
        },
        { provide: TasksService, useValue: { createTask: vi.fn(), goalsOfTasks: vi.fn(async () => new Map()), getMonthTasks: vi.fn(async () => []), undoLastChange: vi.fn() } },
        { provide: UsersService, useValue: {} },
        { provide: SearchService, useValue: fakeSearch() },
        { provide: CreditService, useValue: fakeCredit() },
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

  it('会改动数据的插件工具成功后说"记好了"：原样发出，不触发纠正', async () => {
    const bridge = makeFakeBridge(async () => JSON.stringify({ saved: true }), {
      toolName: 'plugin_my_notes__add_note',
      changesData: true,
    });
    const svc = await buildWithBridge(bridge);

    script = [callTool('plugin_my_notes__add_note', {}), reply('记好了：明天带合同')];

    const { text } = await run(svc, '记一下明天带合同');

    expect(text).toBe('记好了：明天带合同');
    expect(invokeCalls).toHaveLength(2); // 没有纠正，只调用两次模型
  });

  it('只成功调用过只读插件工具就说"已经帮你删了"：按只查询过纠正一次', async () => {
    const bridge = makeFakeBridge(async () => JSON.stringify({ items: ['新闻A'] }));
    const svc = await buildWithBridge(bridge);

    script = [
      callTool('plugin_ai_news__check_news', {}),
      reply('已经帮你删了'),
      reply('今天的 AI 新闻是新闻A，删除的事我还没做。'),
    ];

    const { text } = await run(svc, '看下新闻，顺便把明天的会删了');

    expect(text).not.toContain('已经帮你删了');
    expect(invokeCalls).toHaveLength(3); // 1=原始调用 2=工具之后 3=纠正之后
    const correction = String((invokeCalls[2][invokeCalls[2].length - 1] as { content: unknown }).content);
    expect(correction).toContain('你这一轮只查询了任务');
  });
});

describe('纠正提示：方案预览句出现在正确位置', () => {
  it('zh CORRECTION_PROMPTS 含预览例外句', () => {
    expect(correctionPrompt('zh')).toContain(
      '如果你是在给预览、等用户确认，就重新给预览，不要说排好了，也不要建任务。',
    );
  });

  it('en CORRECTION_PROMPTS 含预览例外句', () => {
    expect(correctionPrompt('en')).toContain(
      "If you were giving a preview and waiting for the user to confirm, give the preview again — don't say it's scheduled and don't create any tasks.",
    );
  });
});
