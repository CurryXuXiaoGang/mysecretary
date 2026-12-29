import { Test } from '@nestjs/testing';
import { describe, it, expect, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { AIMessageChunk } from '@langchain/core/messages';
import { LlmService } from './llm.service';
import { TasksService } from '../tasks/tasks.service';
import { UsersService } from '../users/users.service';
import { SearchService } from '../search/search.service';
import { CreditService } from '../billing/credit.service';
import { TestAccountService } from '../test-account/test-account.service';
import { fakeCredit, fakeSearch } from './testing/search-stubs';
import { analyticsOff } from '../analytics/testing/analytics-stub';

const base = { timezone: 'Asia/Shanghai', sleepStartTime: '23:00', sleepEndTime: '07:00', workStartTime: '09:00', workEndTime: '18:00', userPromptHabit: null };
const testUser = { ...base, id: '7', isTest: true } as never;
const normalUser = { ...base, id: '3', isTest: false } as never;

describe('LlmService：测试账户的 reset_test_account 工具', () => {
  let reset: ReturnType<typeof vi.fn>;

  async function build(withTestAccount = true) {
    reset = vi.fn(async () => undefined);
    const module = await Test.createTestingModule({
      providers: [
        LlmService,
        analyticsOff(),
        { provide: ConfigService, useValue: { get: (key: string, def?: unknown) => ({ 'llm.provider': 'deepseek', 'deepseek.api_key': 'test-key' } as Record<string, unknown>)[key] ?? def } },
        { provide: TasksService, useValue: {} },
        { provide: UsersService, useValue: {} },
        { provide: SearchService, useValue: fakeSearch({ enabled: false }) },
        { provide: CreditService, useValue: fakeCredit() },
        ...(withTestAccount ? [{ provide: TestAccountService, useValue: { reset } }] : []),
      ],
    }).compile();
    return module.get(LlmService);
  }

  const reply = (content: string) => () => {
    const m = new AIMessageChunk({ content });
    (m as unknown as { usage_metadata: unknown }).usage_metadata = { output_tokens: 7, input_tokens: 0, total_tokens: 7 };
    return m;
  };
  const callTool = (name: string) => () => new AIMessageChunk({ content: '', tool_calls: [{ name, args: {}, id: `call-${name}`, type: 'tool_call' }] });

  function scripted(service: LlmService, script: Array<() => AIMessageChunk>) {
    const invokeCalls: unknown[][] = [];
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
    return invokeCalls;
  }

  async function run(service: LlmService, user: never, message: string) {
    const frames: Array<Record<string, unknown>> = [];
    for await (const raw of service.streamChat(user, message, [], undefined, 'zh')) frames.push(JSON.parse(raw.replace(/^data: /, '').trim()));
    const text = frames.filter((f) => f.type === 'text').map((f) => f.content).join('');
    return { frames, text };
  }

  it('测试账户：8 个固定工具加 reset_test_account', async () => {
    const service = await build();
    const names = service.buildTools(testUser).map((t) => t.name);
    expect(names).toHaveLength(9);
    expect(names).toContain('reset_test_account');
  });

  it('普通账户（含名单内的用户）没有 reset_test_account', async () => {
    const service = await build();
    const names = service.buildTools(normalUser).map((t) => t.name);
    expect(names).toHaveLength(8);
    expect(names).not.toContain('reset_test_account');
  });

  it('没有注入清空服务时，测试账户也不提供这个工具（旧的测试装配）', async () => {
    const service = await build(false);
    expect(service.buildTools(testUser).map((t) => t.name)).not.toContain('reset_test_account');
  });

  it('调用工具：清空的是当前测试账户，返回 done', async () => {
    const service = await build();
    const tool = service.buildTools(testUser).find((t) => t.name === 'reset_test_account')!;
    const result = JSON.parse(await (tool as any).invoke({}));
    expect(reset).toHaveBeenCalledWith('7');
    expect(result.done).toBe(true);
  });

  it('sync_calendar：测试账户如实说不写系统日历；普通账户说清楚是手机 App 写，网页上说的要打开 App 切到日历', async () => {
    const service = await build();
    const sync = (u: never) => service.buildTools(u).find((t) => t.name === 'sync_calendar')!;
    const forTest = JSON.parse(await (sync(testUser) as any).invoke({}));
    const forNormal = JSON.parse(await (sync(normalUser) as any).invoke({}));
    expect(forTest.message).toContain('不会写入系统日历');
    expect(forTest.message).not.toContain('手机 App');
    expect(forNormal.message).toContain('手机 App');
    expect(forNormal.message).toContain('这次对话结束后');
    expect(forNormal.message).toContain('在网页上说的，打开手机 App、切到「日历」看一眼，就会写进去');
  });

  it('调用了工具并成功，然后说已清理：不触发纠正，只调用两次模型', async () => {
    const service = await build();
    const calls = scripted(service, [callTool('reset_test_account'), reply('已清理，点数也恢复了')]);
    const { frames, text } = await run(service, testUser, '清理数据');
    expect(reset).toHaveBeenCalledTimes(1);
    expect(text).toBe('已清理，点数也恢复了');
    expect(calls).toHaveLength(2);
    expect(frames.some((f) => f.type === 'tool_result' && f.tool === 'reset_test_account')).toBe(true);
  });

  it('没调用工具就说已清理：这条回复不发出，纠正提示点名 reset_test_account，模型随后真的清空', async () => {
    const service = await build();
    const calls = scripted(service, [reply('已清理'), callTool('reset_test_account'), reply('已清理，点数也恢复了')]);
    const { text } = await run(service, testUser, '清理数据');
    expect(reset).toHaveBeenCalledTimes(1);
    expect(text).toBe('已清理，点数也恢复了');
    expect(calls).toHaveLength(3);
    const reminder = String((calls[1][calls[1].length - 1] as { content: unknown }).content);
    expect(reminder).toContain('没有调用任何工具');
    expect(reminder).toContain('reset_test_account');
  });

  it('纠正之后仍然不调用：如实说没有操作成功，不清空、不发编造的成功', async () => {
    const service = await build();
    scripted(service, [reply('已清理'), reply('已经清空了')]);
    const { text } = await run(service, testUser, '清理数据');
    expect(reset).not.toHaveBeenCalled();
    expect(text).toContain('没有真的操作成功');
    expect(text).not.toContain('已经清空了');
  });
});
