import { Test } from '@nestjs/testing';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';
import { LlmService, formatInTimezone } from '../llm.service';
import { TasksService } from '../../tasks/tasks.service';
import { UsersService } from '../../users/users.service';
import { SearchService } from '../../search/search.service';
import { CreditService } from '../../billing/credit.service';
import { fakeSearch, fakeCredit } from '../testing/search-stubs';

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
        { provide: SearchService, useValue: fakeSearch({ enabled: false }) },
        { provide: CreditService, useValue: fakeCredit(0) },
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

  const ruleNumbers = (prompt: string, marker: string) => {
    const rules = prompt.slice(0, prompt.indexOf(marker));
    return [...rules.matchAll(/^(\d+)\. /gm)].map((m) => Number(m[1]));
  };

  it('两份提示词的规则编号都是 1 到 N，条数相同', () => {
    const zh = ruleNumbers(service.buildSystemPrompt(USER, 'zh'), '═══ 汇报格式');
    const en = ruleNumbers(service.buildSystemPrompt(USER, 'en'), '═══ Report format');
    expect(zh).toEqual(zh.map((_, i) => i + 1));
    expect(en).toEqual(en.map((_, i) => i + 1));
    expect(en.length).toBe(zh.length);
  });

  it('英文提示词有同样的硬规则：只有工具成功之后才能说办好，每次都要重新调用工具', () => {
    const prompt = service.buildSystemPrompt(USER, 'en');
    expect(prompt).toContain('must actually call');
    expect(prompt).toContain('only after the tool returns success');
    expect(prompt).toContain('call the tool again every time');
  });

  it('英文提示词开头和结尾都要求用英文回复，并保持汇报格式', () => {
    const prompt = service.buildSystemPrompt(USER, 'en');
    expect(prompt.split('\n')[1]).toContain('Always reply in English');
    expect(prompt.trimEnd().endsWith('Remember: reply in English.')).toBe(true);
    expect(prompt).toContain('· Name · Time');
  });

  it('英文提示词里没有汉字，当前时间是英文写法', () => {
    const prompt = service.buildSystemPrompt(USER, 'en');
    expect(prompt).not.toMatch(CJK);
    expect(prompt).toContain('Current time: Saturday, December 19, 2026 15:30');
  });

  it('用户习惯文字原样放进去，两种语言各有小节标题', () => {
    const user = { ...(USER as object), userPromptHabit: 'Prefers mornings' } as never;
    expect(service.buildSystemPrompt(user, 'en')).toContain('═══ About the user ═══\nPrefers mornings');
    expect(service.buildSystemPrompt(user, 'zh')).toContain('═══ 用户个人信息 ═══\nPrefers mornings');
  });

  it('当前时间按用户时区换算', () => {
    const user = { ...(USER as object), timezone: 'America/New_York' } as never;
    expect(service.buildSystemPrompt(user, 'en')).toContain('Saturday, December 19, 2026 02:30');
  });

  it('撤销时间按语言格式化', () => {
    const iso = '2026-12-19T07:30:00.000Z';
    expect(formatInTimezone(iso, 'Asia/Shanghai', 'zh')).toBe('2026/12/19 15:30');
    expect(formatInTimezone(iso, 'Asia/Shanghai', 'en')).toBe('12/19/2026, 15:30');
  });
});
