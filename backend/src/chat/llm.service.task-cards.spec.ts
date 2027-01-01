import { Test } from '@nestjs/testing';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { Logger } from '@nestjs/common';
import { AIMessageChunk } from '@langchain/core/messages';
import { LlmService } from './llm.service';
import { honestFailureText } from './claim-guard';
import { TasksService } from '../tasks/tasks.service';
import { UsersService } from '../users/users.service';
import { SearchService } from '../search/search.service';
import { CreditService } from '../billing/credit.service';
import { fakeCredit, fakeSearch } from './testing/search-stubs';
import { analyticsOff } from '../analytics/testing/analytics-stub';

const user = { id: '3', timezone: 'Asia/Shanghai', sleepStartTime: '23:00', sleepEndTime: '07:00', workStartTime: '09:00', workEndTime: '18:00', userPromptHabit: null } as never;

// 线上截图原话
const T2 = '上周末是26、27号，我查了一下，这两天已经有任务了，陪娃就排到上午：\n· 高质量陪娃 · 12月26日 09:00-12:00\n· 高质量陪娃 · 12月27日 09:00-12:00\n已标完成。';
const T5 = '个人主页也补上了，26、27号各2小时，已标完成：\n· 个人主页开发 · 12月26日 16:00-18:00\n· 个人主页开发 · 12月27日 16:00-18:00';

type Row = { id: string; level: number; title: string; periodStart: string; periodEnd: string; startTime: string | null; endTime: string | null; status?: number };

describe('LlmService.streamChat：任务卡片只来自工具结果', () => {
  let service: LlmService;
  let store: Map<string, Row>;
  let nextId: number;
  let script: Array<() => AIMessageChunk>;
  let getTasksByIds: ReturnType<typeof vi.fn>;

  const reply = (content: string) => () => {
    const m = new AIMessageChunk({ content });
    (m as unknown as { usage_metadata: unknown }).usage_metadata = { output_tokens: 5, input_tokens: 0, total_tokens: 5 };
    return m;
  };
  let callSeq = 0;
  const callTool = (name: string, args: Record<string, unknown>, content = '') => () =>
    new AIMessageChunk({ content, tool_calls: [{ name, args, id: `call-${++callSeq}`, type: 'tool_call' }] });
  const createArgs = (title: string, date = '2026-12-28') => ({ level: 4, title, period_start: date, period_end: date, start_time: '09:00', end_time: '10:00' });
  const seed = (id: string, title: string) =>
    store.set(id, { id, level: 4, title, periodStart: '2026-12-28', periodEnd: '2026-12-28', startTime: '09:00', endTime: '10:00' });

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-28T16:00:00+08:00'));
    store = new Map();
    nextId = 100;
    script = [];
    getTasksByIds = vi.fn(async (_u: string, ids: string[]) => ids.flatMap((id) => store.get(id) ?? []));
    const tasks = {
      createTask: vi.fn(async (d: Omit<Row, 'id'>) => {
        const row = { ...d, id: String(nextId++) };
        store.set(row.id, row);
        return row;
      }),
      updateTask: vi.fn(async (id: string, _u: string, fields: Partial<Row>) => {
        const row = store.get(id);
        return row ? Object.assign(row, fields) : null;
      }),
      deleteTask: vi.fn(async (id: string) => store.delete(id)),
      getTaskById: vi.fn(async () => ({ id: '50', title: '月目标', planId: null })),
      goalsOfTasks: vi.fn(async () => new Map()), getMonthTasks: vi.fn(async () => []),
      getTasksByIds,
    };
    const users = { appendPromptHabit: vi.fn(async () => undefined) };
    const module = await Test.createTestingModule({
      providers: [
        LlmService,
        analyticsOff(),
        { provide: ConfigService, useValue: { get: (key: string, def?: unknown) => ({ 'llm.provider': 'deepseek', 'deepseek.api_key': 'test-key' } as Record<string, unknown>)[key] ?? def } },
        { provide: TasksService, useValue: tasks },
        { provide: UsersService, useValue: users },
        { provide: SearchService, useValue: fakeSearch({ enabled: false }) },
        { provide: CreditService, useValue: fakeCredit(100) },
      ],
    }).compile();
    service = module.get(LlmService);
    (service as unknown as { llm: unknown }).llm = {
      bindTools: () => ({
        invoke: async () => {
          const next = script.shift();
          if (!next) throw new Error('剧本用完了，模型被多调用了一次');
          return next();
        },
      }),
    };
  });
  afterEach(() => vi.useRealTimers());

  async function run(message = '帮我记一下', language: 'zh' | 'en' = 'zh') {
    const frames: Array<Record<string, unknown>> = [];
    for await (const raw of service.streamChat(user, message, [], undefined, language)) frames.push(JSON.parse(raw.replace(/^data: /, '').trim()));
    const texts = frames.filter((f) => f.type === 'text').map((f) => String(f.content));
    const text = texts.join('');
    const cards = text.split('\n').filter((l) => l.trimStart().startsWith('·'));
    const results = frames.filter((f) => f.type === 'tool_result').map((f) => JSON.parse(String(f.result)));
    return { frames, texts, text, cards, results };
  }

  describe.each([['T2', T2], ['T5', T5]])('回放 %s', (_name, claim) => {
    it.each([
      ['模型不调工具', []],
      ['模型只调 query_tasks', [callTool('query_tasks', { period_start: '2026-12-26', period_end: '2026-12-27' })]],
    ])('%s：不出卡片，原话不下发，如实告知', async (_case, before) => {
      script = [...before, reply(claim), reply(claim)];
      const { text, cards, frames } = await run('上周末的也记上');
      expect(cards).toEqual([]);
      expect(text).toBe(honestFailureText('zh'));
      expect(frames.at(-1)).toMatchObject({ type: 'done' });
      expect(script).toHaveLength(0);
    });
  });

  it('查询后的 · 清单换成 •，不出卡片', async () => {
    script = [callTool('query_tasks', { period_start: '2026-12-29', period_end: '2026-12-29' }), reply('明天：\n· 开会 · 15:00-16:00')];
    const { text, cards } = await run('明天有什么事');
    expect(text).toBe('明天：\n• 开会 · 15:00-16:00');
    expect(cards).toEqual([]);
    expect(getTasksByIds).not.toHaveBeenCalled();
  });

  it('新增后删掉模型写的 · 行，在 done 之前追加服务端卡片', async () => {
    script = [callTool('create_task', createArgs('开会')), reply('记好了：\n· 开会 · 23:00-23:30')];
    const { texts, frames } = await run();
    expect(texts).toEqual(['记好了：', '\n· 开会 · 09:00-10:00']);
    expect(frames.at(-2)).toMatchObject({ type: 'text' });
    expect(frames.at(-1)).toMatchObject({ type: 'done', outputTokens: 5 });
    expect(getTasksByIds).toHaveBeenCalledWith('3', ['100']);
  });

  it('有待出卡任务时，查询出来的其他清单行保留为 •', async () => {
    script = [callTool('create_task', createArgs('开会')), reply('记好了。明天：\n· 开会 · 09:00\n· 读书 · 20:00-21:00')];
    const { texts } = await run();
    expect(texts).toEqual(['记好了。明天：\n• 读书 · 20:00-21:00', '\n· 开会 · 09:00-10:00']);
  });

  it.each([
    ['create_task', createArgs('开会')],
    ['update_task', { task_id: '7', status: 2 }],
    ['decompose_task', { parent_task_id: '50', sub_tasks: [{ title: '开会', date: '2026-12-28' }] }],
  ])('和 %s 同一轮写的同名清单行也删掉', async (name, args) => {
    seed('7', '开会');
    script = [callTool(name, args, '好的：\n· 开会 · 09:00-10:00\n· 读书 · 20:00'), reply('好了')];
    const { texts } = await run();
    expect(texts[0]).toBe('好的：\n• 读书 · 20:00');
  });

  it('删空了就不发模型的 text 帧', async () => {
    script = [callTool('create_task', createArgs('开会')), reply('· 开会 · 09:00-10:00')];
    const { texts } = await run();
    expect(texts).toEqual(['\n· 开会 · 09:00-10:00']);
  });

  it('模型模仿的系统记录行不下发', async () => {
    script = [reply('好的\n（系统记录：这一轮实际新建 0 条任务）')];
    const { text } = await run('好');
    expect(text).toBe('好的');
  });

  it('新增加改成已完成只出一张卡，以最后状态为准；update_task 结果带 id', async () => {
    script = [callTool('create_task', createArgs('开会')), callTool('update_task', { task_id: '100', title: '周会', status: 2 }), reply('好了')];
    const { cards, results } = await run();
    expect(cards).toEqual(['· 周会 · 09:00-10:00']);
    expect(results[1]).toEqual({ done: true, id: '100' });
  });

  it('拆解出卡，超过 10 条截断；结果带 ids', async () => {
    const sub_tasks = Array.from({ length: 12 }, (_, i) => ({ title: `跑步${i}`, date: `2027-01-${String(i + 1).padStart(2, '0')}` }));
    script = [callTool('decompose_task', { parent_task_id: '50', sub_tasks }), reply('拆好了')];
    const { cards, text, results } = await run();
    expect(cards).toHaveLength(10);
    expect(cards[0]).toBe('· 跑步0 · 2027年1月1日');
    expect(text).toContain('（共 12 条，这里列了 10 条）');
    expect(results[0].ids).toHaveLength(12);
  });

  it('建了又删不出卡', async () => {
    script = [callTool('create_task', createArgs('开会')), callTool('delete_task', { task_id: '100' }), reply('好了')];
    const { text, cards } = await run();
    expect(cards).toEqual([]);
    expect(text).toBe('好了');
  });

  it.each([
    ['update_task', { task_id: '999', status: 2 }],
    ['delete_task', { task_id: '999' }],
  ])('%s 找不到任务：返回错误，不算成功、不出卡，随后声称办好被拦下', async (name, args) => {
    script = [callTool(name, args), reply('改好了'), reply('改好了')];
    const { results, text, cards } = await run();
    expect(results[0]).toEqual({ error: '任务不存在' });
    expect(cards).toEqual([]);
    expect(text).toBe(honestFailureText('zh'));
  });

  it('到达最大轮数也追加卡片', async () => {
    seed('7', '晨跑');
    script = Array.from({ length: 10 }, () => callTool('update_task', { task_id: '7', status: 2 }));
    const { cards, frames } = await run();
    expect(cards).toEqual(['· 晨跑 · 09:00-10:00']);
    expect(frames.at(-1)).toEqual({ type: 'done', outputTokens: 0 });
  });

  it('取任务失败只记日志，聊天照常结束', async () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    getTasksByIds.mockRejectedValueOnce(new Error('db down'));
    script = [callTool('create_task', createArgs('开会')), reply('记好了')];
    const { texts, frames } = await run();
    expect(texts).toEqual(['记好了']);
    expect(frames.at(-1)).toMatchObject({ type: 'done' });
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it.each([
    [2, 2, true],
    [undefined, 1, false],
    [3, 1, false],
  ])('create_task status=%s：建成 status=%s', async (status, expected, completed) => {
    script = [callTool('create_task', { ...createArgs('陪娃', '2026-12-26'), status }), reply('记好了')];
    await run('上周末陪娃了');
    const row = [...store.values()][0] as Row & { completedAt?: Date };
    expect(row.status).toBe(expected);
    expect(row.completedAt).toEqual(completed ? new Date() : undefined);
  });

  it.each([
    ['zh', '系统日历由手机 App 写：在手机上说的，这次对话结束后自动写；在网页上说的，打开手机 App、切到「日历」看一眼，就会写进去。网页自己不会写系统日历。只写今天起 30 天内的任务；今天以前的不会写进手机日历，在日历页能看到'],
    ['en', 'The phone app writes the system calendar: for things said on the phone, it writes automatically after this conversation; for things said on the web, open the phone app and go to its Calendar page, and they are written. The web itself never writes the system calendar. Only tasks from today through the next 30 days are written; tasks before today are not written to the phone calendar, they can be seen on the calendar page'],
  ] as const)('sync_calendar（%s）说清只同步今天起 30 天', async (language, message) => {
    script = [callTool('sync_calendar', {}), reply('好')];
    const { results } = await run('同步日历', language);
    expect(results[0]).toEqual({ done: true, message });
  });

  it('记住习惯之后回「记好了」：不当成只查询就声称办好', async () => {
    script = [callTool('update_user_habit', { content: '习惯晚上健身' }), reply('记好了')];
    const { text } = await run('我习惯晚上健身');
    expect(text).toBe('记好了');
  });

  it('记住习惯之后说删掉了：照样拦下', async () => {
    script = [callTool('update_user_habit', { content: 'x' }), reply('健身删掉了'), reply('健身删掉了')];
    const { text } = await run();
    expect(text).toBe(honestFailureText('zh'));
  });

  it.each([
    ['zh', '好的（系统记录：这一轮没有新建、修改或删除任何任务）', '好的'],
    ['zh', '好的(系统记录: 这一轮实际新建 0 条)啦', '好的啦'],
    ['en', 'Sure (System record: this turn did not create, update or delete any tasks)', 'Sure'],
    ['en', 'Sure （System record：nothing）', 'Sure'],
  ] as const)('系统记录在行中间也删掉（%s）：%s', async (language, content, expected) => {
    script = [reply(content)];
    const { text } = await run('好', language);
    expect(text.trim()).toBe(expected);
  });

  it.each([
    ['zh', '（系统记录：这一轮实际新建 2 条、修改 0 条、删除 0 条任务）'],
    ['en', 'OK (System record: this turn actually created 0, updated 1 and deleted 0 tasks)'],
  ] as const)('没改过任务却编系统记录说改了：按声称办好处理（%s）', async (language, content) => {
    script = [reply(content), reply(content)];
    const { text } = await run('记上', language);
    expect(text).toBe(honestFailureText(language));
  });

  it.each([
    ['zh', '我这次没回出内容，你可以去日历看一下，或者再说一遍。'],
    ['en', "I didn't manage to reply this time. Check your calendar, or say it again."],
  ] as const)('没有任何可见文字和卡片时发一句兜底（%s）', async (language, fallback) => {
    script = [reply('（系统记录：这一轮没有新建、修改或删除任何任务）')];
    const { texts } = await run('好', language);
    expect(texts).toEqual([fallback]);
  });

  it('到达最大轮数且没有可见内容时也兜底', async () => {
    script = Array.from({ length: 10 }, () => callTool('query_tasks', {}));
    const { texts } = await run();
    expect(texts).toEqual(['我这次没回出内容，你可以去日历看一下，或者再说一遍。']);
  });

  it('取消的任务不出卡，同名清单行也不删', async () => {
    seed('7', '开会');
    script = [callTool('update_task', { task_id: '7', status: 3 }, '取消了：\n· 开会 · 09:00'), reply('好了')];
    const { cards, texts } = await run();
    expect(cards).toEqual([]);
    expect(texts).toEqual(['取消了：\n• 开会 · 09:00', '好了']);
  });
});
