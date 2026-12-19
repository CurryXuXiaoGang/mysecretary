import { Test } from '@nestjs/testing';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';
import { LlmService } from '../llm.service';
import { TasksService } from '../../tasks/tasks.service';
import { UsersService } from '../../users/users.service';

const GOLDEN = join(__dirname, '__golden__/system-prompt.zh.txt');
const CJK = /[一-鿿]/;

const USER = {
  id: 'u1',
  timezone: 'Asia/Shanghai',
  sleepStartTime: '23:00',
  sleepEndTime: '07:00',
  workStartTime: '09:00',
  workEndTime: '18:00',
  userPromptHabit: null,
} as never;

describe('系统提示词', () => {
  let service: LlmService;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-19T07:30:00.000Z'));
    const module = await Test.createTestingModule({
      providers: [
        LlmService,
        { provide: ConfigService, useValue: { get: (key: string, def?: unknown) => ({ 'llm.provider': 'deepseek', 'deepseek.api_key': 'test-key' } as Record<string, unknown>)[key] ?? def } },
        { provide: TasksService, useValue: {} },
        { provide: UsersService, useValue: {} },
      ],
    }).compile();
    service = module.get(LlmService);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('中文提示词与改动前逐字一致', () => {
    const text = service.buildSystemPrompt(USER);
    if (process.env.UPDATE_GOLDEN) {
      mkdirSync(join(__dirname, '__golden__'), { recursive: true });
      writeFileSync(GOLDEN, text);
    }
    expect(text).toBe(readFileSync(GOLDEN, 'utf8'));
  });
});
