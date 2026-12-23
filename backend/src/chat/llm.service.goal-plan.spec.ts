// backend/src/chat/llm.service.goal-plan.spec.ts
import { Test } from '@nestjs/testing';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { LlmService } from './llm.service';
import { TasksService } from '../tasks/tasks.service';
import { UsersService } from '../users/users.service';
import { SearchService } from '../search/search.service';
import { CreditService } from '../billing/credit.service';
import { GoalPlanCatalog } from '../plugins/goal-plans/goal-plan.catalog';
import { planEndDate, practiceTaskFields } from '../plugins/goal-plans/plan-tasks';
import { fakeCredit, fakeSearch } from './testing/search-stubs';

// ── 测试用方案（4 阶段各 3 周 = 12 周，从起步阶段数） ─────────────────────────
const mockPlan = {
  id: 'plan-expression-12w',
  language: 'zh' as const,
  name: '表达力 12 周',
  icon: { glyph: '表', color: '#FF6B35' },
  intro: '12 周练出清晰表达',
  description: '全面提升表达能力',
  fitFor: ['想提升演讲'],
  notFitFor: ['完全不会说话'],
  questions: [],
  startRule: '从第一阶段开始',
  stages: [
    {
      name: '开口与声音',
      weeks: 3,
      outcome: '能大声朗读',
      practices: [
        { code: 's1-read', title: '朗读3分钟并录音', minutes: 20, timesPerWeek: 5, howTo: '找段文章大声朗读并录音回听。' },
      ],
      links: [{ label: '参考', url: 'https://example.com' }],
    },
    {
      name: '结构与逻辑',
      weeks: 3,
      outcome: '能结构化表达',
      practices: [{ code: 's2-struct', title: '结构化练习', minutes: 30, timesPerWeek: 3, howTo: '用三点式表达。' }],
      links: [],
    },
    {
      name: '即兴发挥',
      weeks: 3,
      outcome: '能即兴表达',
      practices: [{ code: 's3-improv', title: '即兴练习', minutes: 25, timesPerWeek: 3, howTo: '随机话题即兴表达。' }],
      links: [],
    },
    {
      name: '综合强化',
      weeks: 3,
      outcome: '综合能力提升',
      practices: [{ code: 's4-combo', title: '综合练习', minutes: 40, timesPerWeek: 2, howTo: '综合运用各技巧。' }],
      links: [],
    },
  ],
};

const baseUser = {
  id: 'u1',
  timezone: 'Asia/Shanghai',
  language: 'zh' as const,
  sleepStartTime: '23:00',
  sleepEndTime: '07:00',
  workStartTime: '09:00',
  workEndTime: '18:00',
  userPromptHabit: null,
} as never;

// ── Task 5.1：create_task 带方案校验 ─────────────────────────────────────────

describe('create_task with plan_id: 方案校验', () => {
  let service: LlmService;
  let tasks: {
    createTask: ReturnType<typeof vi.fn>;
    findActiveGoalWithPlan: ReturnType<typeof vi.fn>;
    getMonthTasks: ReturnType<typeof vi.fn>;
    getTaskById: ReturnType<typeof vi.fn>;
  };
  let catalog: { usableFor: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    catalog = { usableFor: vi.fn() };
    tasks = {
      createTask: vi.fn(async (d: Record<string, unknown>) => ({ id: 'new-1', ...d })),
      findActiveGoalWithPlan: vi.fn(async () => null),
      getMonthTasks: vi.fn(async () => []),
      getTaskById: vi.fn(async () => null),
    };
    const module = await Test.createTestingModule({
      providers: [
        LlmService,
        {
          provide: ConfigService,
          useValue: {
            get: (k: string, d?: unknown) =>
              ({ 'llm.provider': 'deepseek', 'deepseek.api_key': 'k' } as Record<string, unknown>)[k] ?? d,
          },
        },
        { provide: TasksService, useValue: tasks },
        { provide: UsersService, useValue: {} },
        { provide: SearchService, useValue: fakeSearch() },
        { provide: CreditService, useValue: fakeCredit() },
        { provide: GoalPlanCatalog, useValue: catalog },
      ],
    }).compile();
    service = module.get(LlmService);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function callCreate(args: Record<string, unknown>): Promise<{ error?: string; done?: boolean; id?: string }> {
    const tools = service.buildTools(baseUser, undefined, 'zh');
    const tool = tools.find((t) => t.name === 'create_task')!;
    return JSON.parse(await (tool as any).invoke(args));
  }

  it('日级任务带 plan_id 被拒，不建任务', async () => {
    const result = await callCreate({
      level: 4,
      title: '练表达',
      period_start: '2026-12-23',
      period_end: '2026-12-23',
      plan_id: 'plan-expression-12w',
    });
    expect(result.error).toBeDefined();
    expect(tasks.createTask).not.toHaveBeenCalled();
  });

  it('方案未安装被拒，不建任务', async () => {
    catalog.usableFor.mockResolvedValue(null);
    const result = await callCreate({
      level: 1,
      title: '练表达',
      period_start: '2026-01-01',
      period_end: '2026-12-31',
      plan_id: 'plan-expression-12w',
    });
    expect(result.error).toBeDefined();
    expect(tasks.createTask).not.toHaveBeenCalled();
  });

  it('起步阶段超出范围（stage=5，方案共 4 阶段）被拒，不建任务', async () => {
    catalog.usableFor.mockResolvedValue(mockPlan);
    const result = await callCreate({
      level: 1,
      title: '练表达',
      period_start: '2026-01-01',
      period_end: '2026-12-31',
      plan_id: 'plan-expression-12w',
      plan_start_stage: 5,
    });
    expect(result.error).toBeDefined();
    expect(result.error).toContain('4');
    expect(tasks.createTask).not.toHaveBeenCalled();
  });

  it('同一方案已有未完成目标被拒，报错含方案名', async () => {
    catalog.usableFor.mockResolvedValue(mockPlan);
    tasks.findActiveGoalWithPlan.mockResolvedValue({ id: 'existing-1', title: '去年的表达目标' });
    const result = await callCreate({
      level: 1,
      title: '今年练表达',
      period_start: '2026-01-01',
      period_end: '2026-12-31',
      plan_id: 'plan-expression-12w',
    });
    expect(result.error).toContain('表达力 12 周');
    expect(tasks.createTask).not.toHaveBeenCalled();
  });

  it('成功建目标：planId/planStartStage/planStartedOn 正确，periodEnd 由 planEndDate 计算', async () => {
    catalog.usableFor.mockResolvedValue(mockPlan);
    // 固定系统时钟，确保 todayCN 返回确定值
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-23T10:00:00+08:00'));

    const result = await callCreate({
      level: 1,
      title: '练表达',
      period_start: '2026-01-01',
      period_end: '2026-12-31',
      plan_id: 'plan-expression-12w',
      plan_start_stage: 1,
    });

    vi.useRealTimers();

    expect(result.done).toBe(true);
    expect(tasks.createTask).toHaveBeenCalledOnce();

    const arg = tasks.createTask.mock.calls[0][0] as Record<string, unknown>;
    expect(arg.planId).toBe('plan-expression-12w');
    expect(arg.planStartStage).toBe(1);
    expect(arg.planStartedOn).toBe('2026-12-23');
    expect(arg.periodStart).toBe('2026-12-23');   // 覆盖为 planStartedOn
    expect(arg.periodEnd).toBe(planEndDate(mockPlan as never, 1, '2026-12-23'));
  });
});
