import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { Logger } from '@nestjs/common';
import { ChatService } from './chat.service';
import type { PluginCardRecord } from '../plugins/plugin-output';
import { MAX_PLUGIN_CARDS_PER_MESSAGE } from '../plugins/plugin-chat.bridge';
import { runWithLanguage } from '../i18n/language-context';
import { testAnalytics } from '../analytics/testing/analytics-stub';

const DONE_CHUNK = `data: ${JSON.stringify({ type: 'done', outputTokens: 5 })}\n\n`;

function buildService(opts: { consumeAfterReply?: () => Promise<void>; saveAssistant?: () => Promise<unknown>; onStreamChat?: (args: unknown[]) => void; frames?: string[]; onSave?: (x: unknown) => void }) {
  let saves = 0;
  const msgRepo = {
    create: (x: unknown) => x,
    // 第一次保存的是用户消息，必须成功；第二次保存的是助手回复
    save: vi.fn(async (x: { role?: number }) => {
      saves += 1;
      opts.onSave?.(x);
      if (saves >= 2 && opts.saveAssistant) return opts.saveAssistant();
      return { ...x, id: `m${saves}` };
    }),
    find: vi.fn(async () => []),
  };
  const llm = {
    async *streamChat(...args: unknown[]) { opts.onStreamChat?.(args); for (const f of opts.frames ?? []) yield f; yield DONE_CHUNK; },
  };
  const quota = {
    preCheck: vi.fn(async () => undefined),
    consumeAfterReply: vi.fn(opts.consumeAfterReply ?? (async () => undefined)),
  };
  return new ChatService(msgRepo as never, llm as never, quota as never, {} as never, testAnalytics());
}

async function drain(gen: AsyncGenerator<string>) {
  const out: string[] = [];
  for await (const c of gen) out.push(c);
  return out;
}

describe('ChatService 回复收尾时的失败', () => {
  afterEach(() => vi.restoreAllMocks());

  it('扣点失败：回复流程照常结束并发出 done，同时记一条 ERROR 日志', async () => {
    const errorLog = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const svc = buildService({ consumeAfterReply: async () => { throw new Error('db down'); } });

    const out = await drain(svc.handleMessage({ id: 'u1', timezone: 'Asia/Shanghai' } as never, 'hi', 1));

    expect(out).toContain(DONE_CHUNK);
    expect(errorLog).toHaveBeenCalledTimes(1);
    expect(String(errorLog.mock.calls[0][0])).toContain('扣点失败');
    expect(String(errorLog.mock.calls[0][0])).toContain('db down');
    expect(String(errorLog.mock.calls[0][1])).toContain('Error: db down');
  });

  it('保存回复失败：回复流程照常结束并发出 done，同时记一条 ERROR 日志', async () => {
    const errorLog = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const svc = buildService({ saveAssistant: async () => { throw new Error('insert failed'); } });

    const out = await drain(svc.handleMessage({ id: 'u1', timezone: 'Asia/Shanghai' } as never, 'hi', 1));

    expect(out).toContain(DONE_CHUNK);
    expect(errorLog).toHaveBeenCalledTimes(1);
    expect(String(errorLog.mock.calls[0][0])).toContain('保存回复失败');
    expect(String(errorLog.mock.calls[0][0])).toContain('insert failed');
  });

  it('一切正常时不记 ERROR 日志', async () => {
    const errorLog = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const svc = buildService({});

    await drain(svc.handleMessage({ id: 'u1', timezone: 'Asia/Shanghai' } as never, 'hi', 1));

    expect(errorLog).not.toHaveBeenCalled();
  });

  it('把用户消息编号传给模型服务，用来给这一轮的任务改动打批次', async () => {
    const seen: unknown[][] = [];
    const svc = buildService({ onStreamChat: (args) => seen.push(args) });

    await drain(svc.handleMessage({ id: 'u1', timezone: 'Asia/Shanghai' } as never, 'hi', 1));

    expect(seen).toHaveLength(1);
    expect(seen[0][3]).toBe('m1');
  });

  it('状态帧和联网搜索的占位结果原样转给客户端，但不进助手消息，也不产生关联任务', async () => {
    const frame = (o: unknown) => `data: ${JSON.stringify(o)}\n\n`;
    const saved: Array<{ role?: number; content?: string; relatedTaskIds?: unknown }> = [];
    const svc = buildService({
      onSave: (x) => saved.push(x as never),
      frames: [
        frame({ type: 'status', message: '正在联网查资料（消耗 15 点）…' }),
        frame({ type: 'tool_result', tool: 'web_search', result: '[已联网搜索，消耗 15 点]' }),
        frame({ type: 'text', content: '明天有小雨。' }),
      ],
    });

    const out = await drain(svc.handleMessage({ id: 'u1', timezone: 'Asia/Shanghai' } as never, '明天北京天气', 1));

    expect(out).toHaveLength(4);
    expect(out[0]).toContain('"type":"status"');
    const assistant = saved.find((m) => m.role === 2)!;
    expect(assistant.content).toBe('明天有小雨。');
    expect(assistant.relatedTaskIds).toBeNull();
  });
});

describe('ChatService 语言传递', () => {
  const user = { id: 'u1', timezone: 'Asia/Shanghai' } as never;
  let chatService: ChatService;
  let llmService: { streamChat: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    let saves = 0;
    const msgRepo = {
      create: (x: unknown) => x,
      save: vi.fn(async (x: { role?: number }) => {
        saves += 1;
        return { ...x, id: `m${saves}` };
      }),
      find: vi.fn(async () => []),
    };
    llmService = {
      streamChat: vi.fn(async function* () { yield DONE_CHUNK; }),
    };
    const quota = {
      preCheck: vi.fn(async () => undefined),
      consumeAfterReply: vi.fn(async () => undefined),
    };
    chatService = new ChatService(msgRepo as never, llmService as never, quota as never, {} as never, testAnalytics());
  });

  afterEach(() => vi.restoreAllMocks());

  it('把请求语言传给 streamChat，没有语言信息时是中文', async () => {
    await runWithLanguage('en', async () => {
      for await (const _ of chatService.handleMessage(user, 'hi', 1)) void _;
    });
    expect(llmService.streamChat).toHaveBeenLastCalledWith(user, 'hi', expect.anything(), expect.anything(), 'en', undefined, expect.any(Array), { toolCalls: 0 }, expect.any(Function));

    for await (const _ of chatService.handleMessage(user, 'hi', 1)) void _;
    expect(llmService.streamChat).toHaveBeenLastCalledWith(user, 'hi', expect.anything(), expect.anything(), 'zh', undefined, expect.any(Array), { toolCalls: 0 }, expect.any(Function));
  });
});

describe('ChatService 页面上下文', () => {
  const user = { id: 'u1', timezone: 'Asia/Shanghai' } as never;
  const context = { type: 'task', taskId: '123' } as const;
  const resolved = { kind: 'task-missing' } as const;
  let events: string[];
  let saved: Array<{ role?: number; content?: string }>;
  let streamArgs: unknown[][];
  let tasksService: { resolvePageContext: ReturnType<typeof vi.fn> };
  let chatService: ChatService;

  beforeEach(() => {
    events = [];
    saved = [];
    streamArgs = [];
    let saves = 0;
    const msgRepo = {
      create: (x: unknown) => x,
      save: vi.fn(async (x: { role?: number; content?: string }) => {
        saves += 1;
        events.push(`save:${x.role}`);
        saved.push(x);
        return { ...x, id: `m${saves}` };
      }),
      find: vi.fn(async () => []),
    };
    const llm = {
      async *streamChat(...args: unknown[]) {
        events.push('stream');
        streamArgs.push(args);
        yield `data: ${JSON.stringify({ type: 'text', content: '好的' })}\n\n`;
        yield DONE_CHUNK;
      },
    };
    const quota = { preCheck: vi.fn(async () => undefined), consumeAfterReply: vi.fn(async () => undefined) };
    tasksService = {
      resolvePageContext: vi.fn(async () => {
        events.push('resolve');
        return resolved;
      }),
    };
    chatService = new ChatService(msgRepo as never, llm as never, quota as never, tasksService as never, testAnalytics());
  });

  afterEach(() => vi.restoreAllMocks());

  it('带上下文：先解析、再保存用户消息，解析结果只传给这一轮的模型调用', async () => {
    await drain(chatService.handleMessage(user, '改到 16 点', 1, context));

    expect(tasksService.resolvePageContext).toHaveBeenCalledWith('u1', context);
    expect(events).toEqual(['resolve', 'save:1', 'stream', 'save:2']);
    expect(streamArgs[0][5]).toBe(resolved);
  });

  it('保存的用户消息正文恰好是用户说的话，助手消息里没有上下文', async () => {
    await drain(chatService.handleMessage(user, '改到 16 点', 1, context));

    expect(saved.find((m) => m.role === 1)!.content).toBe('改到 16 点');
    expect(saved.find((m) => m.role === 2)!.content).toBe('好的');
    expect(JSON.stringify(saved)).not.toContain('123');
  });

  it('没有上下文（聊天页）：不查库，传给模型的上下文是空', async () => {
    await drain(chatService.handleMessage(user, '你好', 1));

    expect(tasksService.resolvePageContext).not.toHaveBeenCalled();
    expect(streamArgs[0][5]).toBeUndefined();
  });

  it('解析上下文出错：不保存用户消息，不调用模型，错误原样抛出', async () => {
    tasksService.resolvePageContext.mockRejectedValue(new Error('db down'));

    await expect(drain(chatService.handleMessage(user, '改到 16 点', 1, context))).rejects.toThrow('db down');

    expect(events).toEqual([]);
  });

  it('余额检查在解析上下文之前：余额不足时不查库', async () => {
    const quota = { preCheck: vi.fn(async () => { throw new Error('余额不足'); }), consumeAfterReply: vi.fn() };
    const svc = new ChatService({ create: (x: unknown) => x, save: vi.fn(), find: vi.fn() } as never, {} as never, quota as never, tasksService as never, testAnalytics());

    await expect(drain(svc.handleMessage(user, 'hi', 1, context))).rejects.toThrow('余额不足');

    expect(tasksService.resolvePageContext).not.toHaveBeenCalled();
  });
});

describe('ChatService 保存插件卡片', () => {
  function buildServiceWithCards(opts: {
    cardsToInject?: PluginCardRecord[];
  }) {
    let saves = 0;
    const savedMessages: Array<Record<string, unknown>> = [];
    const msgRepo = {
      create: (x: unknown) => x,
      save: vi.fn(async (x: Record<string, unknown>) => {
        saves += 1;
        savedMessages.push(x as Record<string, unknown>);
        return { ...x, id: `m${saves}` };
      }),
      find: vi.fn(async () => []),
    };
    const llm = {
      async *streamChat(
        _user: unknown,
        _msg: unknown,
        _history: unknown,
        _sourceId: unknown,
        _language: unknown,
        _pageContext: unknown,
        cards: PluginCardRecord[],
      ) {
        // 模拟插件能力调用后把卡片推入数组
        if (opts.cardsToInject) {
          for (const c of opts.cardsToInject) cards.push(c);
        }
        yield `data: ${JSON.stringify({ type: 'done', outputTokens: 3 })}\n\n`;
      },
    };
    const quota = {
      preCheck: vi.fn(async () => undefined),
      consumeAfterReply: vi.fn(async () => undefined),
    };
    return { svc: new ChatService(msgRepo as never, llm as never, quota as never, {} as never, testAnalytics()), savedMessages };
  }

  const fakeCard: PluginCardRecord = {
    pluginId: 'ai-news',
    pluginName: '每日AI新闻',
    card: { title: '今日 AI 新闻', blocks: [{ type: 'text', text: '有趣的新闻' }] } as never,
  };

  it('调用插件能力后，助手消息以 pluginCards 保存卡片', async () => {
    const { svc, savedMessages } = buildServiceWithCards({ cardsToInject: [fakeCard] });

    for await (const _ of svc.handleMessage({ id: 'u1', timezone: 'Asia/Shanghai' } as never, 'hi', 1)) { /* drain */ }

    const assistantMsg = savedMessages.find((m) => m.role === 2);
    expect(assistantMsg).toBeDefined();
    expect(assistantMsg!.pluginCards).toEqual([fakeCard]);
  });

  it('没有调用插件能力时，助手消息的 pluginCards 为 null', async () => {
    const { svc, savedMessages } = buildServiceWithCards({});

    for await (const _ of svc.handleMessage({ id: 'u1', timezone: 'Asia/Shanghai' } as never, 'hi', 1)) { /* drain */ }

    const assistantMsg = savedMessages.find((m) => m.role === 2);
    expect(assistantMsg).toBeDefined();
    expect(assistantMsg!.pluginCards).toBeNull();
  });

  it('streamChat 收到的第七个参数（pageContext 之后）是由引用传入的 pluginCards 数组', async () => {
    let capturedCards: unknown;
    const msgRepo = {
      create: (x: unknown) => x,
      save: vi.fn(async (x: unknown) => ({ ...(x as object), id: 'm1' })),
      find: vi.fn(async () => []),
    };
    const llm = {
      async *streamChat(...args: unknown[]) {
        capturedCards = args[6];
        yield `data: ${JSON.stringify({ type: 'done', outputTokens: 0 })}\n\n`;
      },
    };
    const quota = { preCheck: vi.fn(async () => undefined), consumeAfterReply: vi.fn(async () => undefined) };
    const svc = new ChatService(msgRepo as never, llm as never, quota as never, {} as never, testAnalytics());

    for await (const _ of svc.handleMessage({ id: 'u1', timezone: 'Asia/Shanghai' } as never, 'hi', 1)) { /* drain */ }

    expect(Array.isArray(capturedCards)).toBe(true);
  });

  it(`一条消息最多保存 ${MAX_PLUGIN_CARDS_PER_MESSAGE} 张插件卡片`, async () => {
    // 模拟能力调用超过上限次数，每次都产生有效卡片
    const tooManyCards: PluginCardRecord[] = Array.from(
      { length: MAX_PLUGIN_CARDS_PER_MESSAGE + 1 },
      (_, i) => ({
        pluginId: `plugin-${i}`,
        pluginName: `插件${i}`,
        card: { title: `卡片${i}`, blocks: [] } as never,
      }),
    );
    const { svc, savedMessages } = buildServiceWithCards({ cardsToInject: tooManyCards });

    for await (const _ of svc.handleMessage({ id: 'u1', timezone: 'Asia/Shanghai' } as never, 'hi', 1)) { /* drain */ }

    const assistantMsg = savedMessages.find((m) => m.role === 2);
    expect(assistantMsg).toBeDefined();
    const saved = assistantMsg!.pluginCards as PluginCardRecord[];
    expect(saved).toHaveLength(MAX_PLUGIN_CARDS_PER_MESSAGE);
    // 第 MAX+1 张被丢弃
    expect(saved.find((c) => c.pluginId === `plugin-${MAX_PLUGIN_CARDS_PER_MESSAGE}`)).toBeUndefined();
  });
});

describe('ChatService.getHistory 分页安全', () => {
  function makeRepoForGetHistory(findOneResult: unknown) {
    const andWhereCalls: unknown[] = [];
    const builder = {
      where: vi.fn().mockReturnThis(),
      andWhere: vi.fn((cond: unknown) => { andWhereCalls.push(cond); return builder; }),
      orderBy: vi.fn().mockReturnThis(),
      take: vi.fn().mockReturnThis(),
      getMany: vi.fn(async () => []),
      _andWhereCalls: andWhereCalls,
    };
    return {
      findOne: vi.fn(async () => findOneResult),
      createQueryBuilder: vi.fn(() => builder),
      _builder: builder,
    };
  }

  it('findOne 被带 userId 的条件调用，确保不用他人消息作游标', async () => {
    const repo = makeRepoForGetHistory(null);
    const svc = new ChatService(repo as never, {} as never, {} as never, {} as never, testAnalytics());
    await svc.getHistory('userA', 'msgOfUserB', 20);
    expect(repo.findOne).toHaveBeenCalledWith({ where: { id: 'msgOfUserB', userId: 'userA' } });
  });

  it('用户 A 用用户 B 的消息 id 作 beforeId（findOne 返回 null）不添加时间过滤器，结果与不传 beforeId 相同', async () => {
    // 跨用户游标：findOne 因 userId 不匹配而返回 null
    const repoWithCrossUser = makeRepoForGetHistory(null);
    const svcCross = new ChatService(repoWithCrossUser as never, {} as never, {} as never, {} as never, testAnalytics());
    await svcCross.getHistory('userA', 'msgOfUserB', 20);

    // 不传 beforeId
    const repoNoBeforeId = makeRepoForGetHistory(null);
    const svcNone = new ChatService(repoNoBeforeId as never, {} as never, {} as never, {} as never, testAnalytics());
    await svcNone.getHistory('userA', '', 20);

    // 两种情况的 andWhere 调用次数相同（都是 0 次）
    expect(repoWithCrossUser._builder._andWhereCalls).toHaveLength(0);
    expect(repoNoBeforeId._builder._andWhereCalls).toHaveLength(0);
  });

  it('用户 A 用自己的消息 id 作 beforeId（findOne 返回记录）添加时间过滤器', async () => {
    const pivot = { id: 'ownMsg', userId: 'userA', createdAt: new Date('2024-01-15') };
    const repo = makeRepoForGetHistory(pivot);
    const svc = new ChatService(repo as never, {} as never, {} as never, {} as never, testAnalytics());
    await svc.getHistory('userA', 'ownMsg', 20);
    expect(repo._builder._andWhereCalls).toHaveLength(1);
  });
});

describe('ChatService 历史记录带实际改动、关联任务', () => {
  const user = { id: 'u1', timezone: 'Asia/Shanghai' } as never;
  afterEach(() => vi.restoreAllMocks());

  // 库里按时间倒序返回
  const past = [
    { id: '1', role: 1, content: '记一下开会' },
    { id: '2', role: 2, content: '早上好', isProactiveGreeting: true },
    { id: '3', role: 2, content: '记好了' },
    { id: '4', role: 2, content: '另一条' },
    { id: '5', role: 1, content: '陪娃也记上' },
    { id: '6', role: 2, content: '记好了' },
    { id: '7', role: 1, content: '删了周会' },
    { id: '8', role: 2, content: '删掉了' },
  ];
  const summaries = new Map([
    ['1', { created: 2, updated: 1, deleted: 0, undone: false }],
    ['7', { created: 0, updated: 0, deleted: 1, undone: true }],
  ]);

  async function send(opts: { summarizeChanges?: ReturnType<typeof vi.fn>; frames?: unknown[] } = {}) {
    const saved: Array<Record<string, unknown>> = [];
    let history: Array<{ role: string; content: string }> = [];
    const msgRepo = {
      create: (x: unknown) => x,
      save: vi.fn(async (x: Record<string, unknown>) => { saved.push(x); return { ...x, id: '99' }; }),
      find: vi.fn(async () => [...past].reverse()),
    };
    const llm = {
      async *streamChat(_u: unknown, _m: unknown, h: typeof history) {
        history = h;
        for (const f of opts.frames ?? []) yield `data: ${JSON.stringify(f)}\n\n`;
        yield DONE_CHUNK;
      },
    };
    const quota = { preCheck: vi.fn(async () => undefined), consumeAfterReply: vi.fn(async () => undefined) };
    const summarizeChanges = opts.summarizeChanges ?? vi.fn(async () => summaries);
    const svc = new ChatService(msgRepo as never, llm as never, quota as never, { summarizeChanges } as never, testAnalytics());
    const out = await drain(svc.handleMessage(user, '在吗', 1));
    return { history, saved, out, summarizeChanges };
  }

  it('每条用户消息后第一条非问候的回复拼上系统记录，只给模型', async () => {
    const { history, saved, out, summarizeChanges } = await send();
    expect(summarizeChanges).toHaveBeenCalledWith('u1', ['1', '5', '7']);
    expect(history.map((m) => m.content)).toEqual([
      '记一下开会',
      '早上好',
      '记好了\n（系统记录：这一轮实际新建 2 条、修改 1 条、删除 0 条任务；撤销、插件里的操作不计在内）',
      '另一条',
      '陪娃也记上',
      '记好了\n（系统记录：这一轮没有新建、修改或删除任何任务；撤销、插件里的操作不计在内）',
      '删了周会',
      '删掉了\n（系统记录：这一轮实际新建 0 条、修改 0 条、删除 1 条任务，后来已撤销；撤销、插件里的操作不计在内）',
    ]);
    expect(JSON.stringify([saved, out])).not.toContain('系统记录');
  });

  it('英文', async () => {
    const { history } = await runWithLanguage('en', () => send());
    expect(history[2].content).toBe('记好了\n(System record: this turn actually created 2, updated 1 and deleted 0 tasks; undo and plugin operations are not counted)');
    expect(history[5].content).toBe('记好了\n(System record: this turn did not create, update or delete any tasks; undo and plugin operations are not counted)');
    expect(history[7].content).toBe('删掉了\n(System record: this turn actually created 0, updated 0 and deleted 1 tasks, later undone; undo and plugin operations are not counted)');
  });

  it('查询失败：记日志，用原历史，照常回复', async () => {
    const errorLog = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const { history, out } = await send({ summarizeChanges: vi.fn(async () => { throw new Error('db down'); }) });
    expect(history.map((m) => m.content)).toEqual(past.map((m) => m.content));
    expect(out).toContain(DONE_CHUNK);
    expect(String(errorLog.mock.calls[0][0])).toContain('db down');
  });

  it('relatedTaskIds 只取新建、修改、拆解结果里的 id 和 ids，去重', async () => {
    const result = (tool: string, r: unknown) => ({ type: 'tool_result', tool, result: JSON.stringify(r) });
    const { saved } = await send({
      frames: [
        result('create_task', { done: true, id: '10', title: 'a' }),
        result('update_task', { done: true, id: '10' }),
        result('decompose_task', { done: true, ids: ['11', '12'] }),
        result('update_task', { error: '没找到' }),
        result('plugin_x__add', { done: true, id: '77' }),
        result('query_tasks', [{ id: '88' }]),
      ],
    });
    expect(saved.find((m) => m.role === 2)!.relatedTaskIds).toEqual(['10', '11', '12']);
  });
});

describe('ChatService 历史消息带发送日期', () => {
  const user = { id: 'u1', timezone: 'Asia/Shanghai' } as never;
  const at = (iso: string) => new Date(iso);
  // 按时间正序写；上海时间 2026-12-31 17:10 是「现在」
  const past = [
    { id: '1', role: 1, content: '去年的话', createdAt: at('2025-12-31T02:00:00Z') },
    { id: '2', role: 1, content: '今天练了三小时字', createdAt: at('2026-12-30T15:26:00Z') },
    { id: '3', role: 2, content: '建好了', createdAt: at('2026-12-30T15:26:05Z') },
    // UTC 还是 30 号，上海已经是 31 号零点半
    { id: '4', role: 1, content: '刚过零点', createdAt: at('2026-12-30T16:30:00Z') },
    { id: '5', role: 2, content: '嗯', createdAt: at('2026-12-31T06:00:00Z') },
  ];

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(at('2026-12-31T09:10:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  async function historySeen() {
    let history: Array<{ content: string }> = [];
    const saved: unknown[] = [];
    const msgRepo = {
      create: (x: unknown) => x,
      save: vi.fn(async (x: object) => { saved.push(x); return { ...x, id: '99' }; }),
      find: vi.fn(async () => [...past].reverse()),
    };
    const llm = { async *streamChat(_u: unknown, _m: unknown, h: typeof history) { history = h; yield DONE_CHUNK; } };
    const quota = { preCheck: vi.fn(async () => undefined), consumeAfterReply: vi.fn(async () => undefined) };
    const tasks = { summarizeChanges: vi.fn(async () => new Map()) };
    const svc = new ChatService(msgRepo as never, llm as never, quota as never, tasks as never, testAnalytics());
    await drain(svc.handleMessage(user, '在吗', 1));
    return { contents: history.map((m) => m.content.split('\n')[0]), saved };
  }

  it('不是今天的消息前面加发送日期，今天的不加；按用户时区分天；不写进聊天记录', async () => {
    const { contents, saved } = await historySeen();
    expect(contents).toEqual(['（发于2025年12月31日）去年的话', '（发于12月30日）今天练了三小时字', '（发于12月30日）建好了', '刚过零点', '嗯']);
    expect(JSON.stringify(saved)).not.toContain('发于');
  });

  it('英文', async () => {
    const { contents } = await runWithLanguage('en', () => historySeen());
    expect(contents.slice(0, 2)).toEqual(['(sent Dec 31, 2025) 去年的话', '(sent Dec 30) 今天练了三小时字']);
  });
});
