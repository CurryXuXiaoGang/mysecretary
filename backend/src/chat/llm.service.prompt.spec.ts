import { Test } from '@nestjs/testing';
import { describe, it, expect, beforeEach } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { LlmService, toClientToolResult } from './llm.service';
import { TasksService } from '../tasks/tasks.service';
import { UsersService } from '../users/users.service';
import { SearchService } from '../search/search.service';
import { CreditService } from '../billing/credit.service';
import { fakeCredit, fakeSearch } from './testing/search-stubs';
import { IMAGE_PREFIX } from '../camera/camera.service';

describe('系统提示词的规则编号', () => {
  let service: LlmService;

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      providers: [
        LlmService,
        { provide: ConfigService, useValue: { get: (key: string, def?: unknown) => ({ 'llm.provider': 'deepseek', 'deepseek.api_key': 'test-key' } as Record<string, unknown>)[key] ?? def } },
        { provide: TasksService, useValue: {} },
        { provide: UsersService, useValue: {} },
        { provide: SearchService, useValue: fakeSearch() },
        { provide: CreditService, useValue: fakeCredit() },
      ],
    }).compile();
    service = module.get(LlmService);
  });

  it('所有规则编号恰好是 1 到 N，按顺序、不重复（三个小节接着往下编）', () => {
    const prompt = service.buildSystemPrompt({ id: 'u1', timezone: 'Asia/Shanghai', sleepStartTime: '23:00', sleepEndTime: '07:00', workStartTime: '09:00', workEndTime: '18:00' } as never);
    // 「汇报格式」之前才是规则；之后的示例里没有编号
    const rules = prompt.slice(0, prompt.indexOf('═══ 汇报格式'));
    const numbers = [...rules.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]));

    expect(numbers.length).toBeGreaterThanOrEqual(9);
    expect(numbers).toEqual(numbers.map((_, i) => i + 1));
  });
});

describe('toClientToolResult（发给客户端的工具结果）', () => {
  it('拍照成功只给一句占位，不把图像数据发给客户端', () => {
    expect(toClientToolResult(`${IMAGE_PREFIX}AAAABBBBCCCC`)).toBe('[已拍摄照片]');
  });

  it('摄像头繁忙时如实告诉客户端，而不是说已拍摄', () => {
    expect(toClientToolResult(`${IMAGE_PREFIX}BUSY`)).toBe('[摄像头正忙，请稍后再试]');
  });

  it('其他工具的结果原样发给客户端', () => {
    expect(toClientToolResult('{"done":true,"taskId":"7"}')).toBe('{"done":true,"taskId":"7"}');
  });

  it('一段恰好包含 BUSY 字样的普通文本不会被当成繁忙', () => {
    expect(toClientToolResult('现在不BUSY')).toBe('现在不BUSY');
  });
});
