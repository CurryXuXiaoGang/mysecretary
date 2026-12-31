import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HumanMessage } from '@langchain/core/messages';
import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import { createChatModel } from './chat-model.factory';
import { startFakeLlmServer, type FakeLlmServer } from './testing/fake-llm-server';

const USAGE = { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 };

// 按请求里的 stream 回同一句话：整段 JSON，或 OpenAI 的 SSE
function startDeepSeek(): Promise<FakeLlmServer> {
  return startFakeLlmServer((body, res) => {
    const base = { id: 'c1', model: 'deepseek-chat' };
    if (!body.stream) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        ...base,
        object: 'chat.completion',
        choices: [{ index: 0, message: { role: 'assistant', content: '好的' }, finish_reason: 'stop' }],
        usage: USAGE,
      }));
      return;
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const chunk = { ...base, object: 'chat.completion.chunk', choices: [{ index: 0, delta: { role: 'assistant', content: '好的' }, finish_reason: 'stop' }] };
    res.end(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`);
  });
}

describe('createChatModel：DeepSeek 调用不依赖分词表下载', () => {
  let server: FakeLlmServer;
  let tokenizerFetches: number;

  beforeEach(async () => {
    server = await startDeepSeek();
    tokenizerFetches = 0;
    const realFetch = globalThis.fetch;
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      if (String(input).includes('tiktoken')) {
        tokenizerFetches++;
        return Promise.reject(new TypeError('fetch failed'));
      }
      return realFetch(input, init);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    server.close();
  });

  const model = () => {
    const values: Record<string, string> = { 'deepseek.api_key': 'test-key', 'deepseek.base_url': server.url };
    return createChatModel({ get: ((key: string, fallback?: unknown) => values[key] ?? fallback) as never });
  };

  // 下载失败时模型库会退避重试一分钟以上，超过用例的 5 秒上限就是卡住了
  it('分词表下载不了时照样很快返回，用量取接口给的数', async () => {
    const response = await model().invoke([new HumanMessage('你好')]);
    expect(response.content).toBe('好的');
    expect((response as { usage_metadata?: { output_tokens: number } }).usage_metadata?.output_tokens).toBe(7);
    expect(tokenizerFetches).toBe(0);
  });

  it('绑定工具后（聊天用的方式）也一样', async () => {
    const noop = tool(async () => '', { name: 'noop', description: 'noop', schema: z.object({}) });
    const response = await model().bindTools!([noop]).invoke([new HumanMessage('你好')]);
    expect(response.content).toBe('好的');
    expect(tokenizerFetches).toBe(0);
  });
});
