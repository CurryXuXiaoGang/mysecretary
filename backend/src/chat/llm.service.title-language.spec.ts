import { Test } from '@nestjs/testing';
import { describe, it, expect, beforeEach } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { LlmService } from './llm.service';
import { TasksService } from '../tasks/tasks.service';
import { UsersService } from '../users/users.service';
import { SearchService } from '../search/search.service';
import { CreditService } from '../billing/credit.service';
import { fakeCredit, fakeSearch } from './testing/search-stubs';
import { analyticsOff } from '../analytics/testing/analytics-stub';

const user = {
  id: 'u1',
  timezone: 'Asia/Shanghai',
  sleepStartTime: '23:00',
  sleepEndTime: '07:00',
  workStartTime: '09:00',
  workEndTime: '18:00',
  userPromptHabit: null,
} as never;

const CJK = /[一-鿿]/;

describe('任务标题的语言：工具参数说明和提示词', () => {
  let service: LlmService;

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      providers: [
        LlmService,
        analyticsOff(),
        { provide: ConfigService, useValue: { get: (key: string, def?: unknown) => ({ 'llm.provider': 'deepseek', 'deepseek.api_key': 'test-key' } as Record<string, unknown>)[key] ?? def } },
        { provide: TasksService, useValue: {} },
        { provide: UsersService, useValue: {} },
        { provide: SearchService, useValue: fakeSearch() },
        { provide: CreditService, useValue: fakeCredit() },
      ],
    }).compile();
    service = module.get(LlmService);
  });

  const titleDescriptions = (language?: 'zh' | 'en') => {
    const tools = service.buildTools(user, null, language);
    const byName = (name: string) => (tools.find((t) => t.name === name) as any).schema.shape;
    return {
      create: byName('create_task').title.description as string,
      update: byName('update_task').title.description as string,
      sub: byName('decompose_task').sub_tasks.element.shape.title.description as string,
    };
  };

  it('中文：标题参数说明与改动前逐字一致', () => {
    expect(titleDescriptions('zh')).toEqual({ create: '任务标题', update: '新标题', sub: '子任务标题' });
    expect(titleDescriptions()).toEqual({ create: '任务标题', update: '新标题', sub: '子任务标题' });
  });

  it('英文：标题参数说明是英文，并要求用用户写这句话的语言，英文输入不能被翻译成中文', () => {
    const d = titleDescriptions('en');
    for (const text of Object.values(d)) {
      expect(text).not.toMatch(CJK);
      expect(text).toMatch(/same language/i);
    }
    expect(d.create).toMatch(/English message/i);
    expect(d.create).toMatch(/never translate/i);
  });

  it('英文提示词明确写出：英文输入就是英文标题，不翻译成中文；中文输入保留中文', () => {
    const prompt = service.buildSystemPrompt(user, 'en');
    expect(prompt).toMatch(/Write each task title in the language the user wrote it in/);
    expect(prompt).toMatch(/English message gets an English title/);
    expect(prompt).toMatch(/Never translate an English title into Chinese/);
    expect(prompt).toMatch(/Chinese message keeps its Chinese title/);
  });
});
