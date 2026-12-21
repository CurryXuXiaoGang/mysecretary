import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { Logger } from '@nestjs/common';
import { ChatService } from './chat.service';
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
  return new ChatService(msgRepo as never, llm as never, quota as never, {} as never);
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
    chatService = new ChatService(msgRepo as never, llmService as never, quota as never, {} as never);
  });

  afterEach(() => vi.restoreAllMocks());

  it('把请求语言传给 streamChat，没有语言信息时是中文', async () => {
    await runWithLanguage('en', async () => {
      for await (const _ of chatService.handleMessage(user, 'hi', 1)) void _;
    });
    expect(llmService.streamChat).toHaveBeenLastCalledWith(user, 'hi', expect.anything(), expect.anything(), 'en', undefined);

    for await (const _ of chatService.handleMessage(user, 'hi', 1)) void _;
    expect(llmService.streamChat).toHaveBeenLastCalledWith(user, 'hi', expect.anything(), expect.anything(), 'zh', undefined);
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
    chatService = new ChatService(msgRepo as never, llm as never, quota as never, tasksService as never);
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
    const svc = new ChatService({ create: (x: unknown) => x, save: vi.fn(), find: vi.fn() } as never, {} as never, quota as never, tasksService as never);

    await expect(drain(svc.handleMessage(user, 'hi', 1, context))).rejects.toThrow('余额不足');

    expect(tasksService.resolvePageContext).not.toHaveBeenCalled();
  });
});
