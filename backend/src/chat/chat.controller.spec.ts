import { describe, it, expect, vi, afterEach } from 'vitest';
import { ForbiddenException, Logger } from '@nestjs/common';
import { ChatController } from './chat.controller';

function fakeRes() {
  const written: string[] = [];
  return {
    written,
    writableEnded: false,
    setHeader: vi.fn(),
    flushHeaders: vi.fn(),
    write: vi.fn((s: string) => { written.push(s); return true; }),
    end: vi.fn(),
  };
}

function controllerWhoseChatThrows(err: unknown) {
  const chatService = {
    // eslint-disable-next-line require-yield
    async *handleMessage() { throw err; },
  };
  return new ChatController(chatService as never);
}

describe('ChatController.sendMessage 失败路径', () => {
  afterEach(() => vi.restoreAllMocks());

  it('大模型调用失败：用户仍收到原来的错误事件，同时记一条带堆栈的 ERROR 日志', async () => {
    const errorLog = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const boom = new Error('upstream 500');
    const res = fakeRes();

    await controllerWhoseChatThrows(boom).sendMessage({ id: 'u1' } as never, { content: 'hi' }, res as never);

    expect(res.written.join('')).toContain(
      `data: ${JSON.stringify({ type: 'error', message: 'LLM 服务调用失败，请稍后重试' })}`,
    );
    expect(res.end).toHaveBeenCalledTimes(1);
    expect(errorLog).toHaveBeenCalledTimes(1);
    const [message, stack] = errorLog.mock.calls[0];
    expect(String(message)).toContain('upstream 500');
    expect(String(stack)).toContain('Error: upstream 500');
  });

  it('抛出的不是 Error 对象时也能记日志，不会再抛错', async () => {
    const errorLog = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const res = fakeRes();

    await controllerWhoseChatThrows('plain string failure').sendMessage({ id: 'u1' } as never, { content: 'hi' }, res as never);

    expect(res.written.join('')).toContain('LLM 服务调用失败，请稍后重试');
    expect(errorLog).toHaveBeenCalledTimes(1);
    expect(String(errorLog.mock.calls[0][0])).toContain('plain string failure');
  });

  it('余额不足、被禁用这类预期内的错误不记 ERROR 日志', async () => {
    const errorLog = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const res = fakeRes();

    await controllerWhoseChatThrows(new ForbiddenException('账号已停用')).sendMessage(
      { id: 'u1' } as never,
      { content: 'hi' },
      res as never,
    );

    expect(res.written.join('')).toContain('账号已停用');
    expect(errorLog).not.toHaveBeenCalled();
  });
});

describe('ChatController.getMessages 返回 pluginCards', () => {
  it('历史接口把消息的 pluginCards 透传给客户端', async () => {
    const fakeCard = { pluginId: 'ai-news', pluginName: '每日AI新闻', card: { title: 'x', blocks: [] } };
    const chatService = {
      async getHistory() {
        return [{ id: '1', role: 2, content: '回复', pluginCards: [fakeCard] }];
      },
    };
    const controller = new ChatController(chatService as never);
    const result = await controller.getMessages({ id: 'u1' } as never, '', '10');
    expect(result[0].pluginCards).toEqual([fakeCard]);
  });
});
