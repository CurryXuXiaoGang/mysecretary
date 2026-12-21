import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { Logger } from '@nestjs/common';
import { ChatService } from './chat.service';
import type { PluginCardRecord } from '../plugins/plugin-output';
import { MAX_PLUGIN_CARDS_PER_MESSAGE } from '../plugins/plugin-chat.bridge';
import { runWithLanguage } from '../i18n/language-context';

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
  return new ChatService(msgRepo as never, llm as never, quota as never);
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
    chatService = new ChatService(msgRepo as never, llmService as never, quota as never);
  });

  afterEach(() => vi.restoreAllMocks());

  it('把请求语言传给 streamChat，没有语言信息时是中文', async () => {
    await runWithLanguage('en', async () => {
      for await (const _ of chatService.handleMessage(user, 'hi', 1)) void _;
    });
    expect(llmService.streamChat).toHaveBeenLastCalledWith(user, 'hi', expect.anything(), expect.anything(), 'en', expect.any(Array));

    for await (const _ of chatService.handleMessage(user, 'hi', 1)) void _;
    expect(llmService.streamChat).toHaveBeenLastCalledWith(user, 'hi', expect.anything(), expect.anything(), 'zh', expect.any(Array));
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
    return { svc: new ChatService(msgRepo as never, llm as never, quota as never), savedMessages };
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

  it('streamChat 收到的第六个参数（语言之后）是由引用传入的 pluginCards 数组', async () => {
    let capturedCards: unknown;
    const msgRepo = {
      create: (x: unknown) => x,
      save: vi.fn(async (x: unknown) => ({ ...(x as object), id: 'm1' })),
      find: vi.fn(async () => []),
    };
    const llm = {
      async *streamChat(...args: unknown[]) {
        capturedCards = args[5];
        yield `data: ${JSON.stringify({ type: 'done', outputTokens: 0 })}\n\n`;
      },
    };
    const quota = { preCheck: vi.fn(async () => undefined), consumeAfterReply: vi.fn(async () => undefined) };
    const svc = new ChatService(msgRepo as never, llm as never, quota as never);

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
    const svc = new ChatService(repo as never, {} as never, {} as never);
    await svc.getHistory('userA', 'msgOfUserB', 20);
    expect(repo.findOne).toHaveBeenCalledWith({ where: { id: 'msgOfUserB', userId: 'userA' } });
  });

  it('用户 A 用用户 B 的消息 id 作 beforeId（findOne 返回 null）不添加时间过滤器，结果与不传 beforeId 相同', async () => {
    // 跨用户游标：findOne 因 userId 不匹配而返回 null
    const repoWithCrossUser = makeRepoForGetHistory(null);
    const svcCross = new ChatService(repoWithCrossUser as never, {} as never, {} as never);
    await svcCross.getHistory('userA', 'msgOfUserB', 20);

    // 不传 beforeId
    const repoNoBeforeId = makeRepoForGetHistory(null);
    const svcNone = new ChatService(repoNoBeforeId as never, {} as never, {} as never);
    await svcNone.getHistory('userA', '', 20);

    // 两种情况的 andWhere 调用次数相同（都是 0 次）
    expect(repoWithCrossUser._builder._andWhereCalls).toHaveLength(0);
    expect(repoNoBeforeId._builder._andWhereCalls).toHaveLength(0);
  });

  it('用户 A 用自己的消息 id 作 beforeId（findOne 返回记录）添加时间过滤器', async () => {
    const pivot = { id: 'ownMsg', userId: 'userA', createdAt: new Date('2024-01-15') };
    const repo = makeRepoForGetHistory(pivot);
    const svc = new ChatService(repo as never, {} as never, {} as never);
    await svc.getHistory('userA', 'ownMsg', 20);
    expect(repo._builder._andWhereCalls).toHaveLength(1);
  });
});
