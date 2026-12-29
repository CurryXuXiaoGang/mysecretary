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
import { planEndDate } from '../plugins/goal-plans/plan-tasks';
import { fakeCredit, fakeSearch } from './testing/search-stubs';
import { analyticsOff } from '../analytics/testing/analytics-stub';
import type { PluginInstallationsService } from '../plugins/plugin-installations.service';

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
        analyticsOff(),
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

// ── Task 5.2：decompose_task 按练习代号填子任务 ───────────────────────────────

describe('decompose_task with plan: 练习代号校验与字段覆盖', () => {
  let service: LlmService;
  let tasks: {
    createTask: ReturnType<typeof vi.fn>;
    findActiveGoalWithPlan: ReturnType<typeof vi.fn>;
    getMonthTasks: ReturnType<typeof vi.fn>;
    getTaskById: ReturnType<typeof vi.fn>;
  };
  let catalog: { usableFor: ReturnType<typeof vi.fn> };

  const parentWithPlan = {
    id: 'goal-1',
    userId: 'u1',
    level: 1,
    title: '练表达',
    planId: 'plan-expression-12w',
    planStartStage: 1,
    planStartedOn: '2026-12-23',
    status: 1,
  } as never;

  const parentNoPlan = {
    id: 'goal-2',
    userId: 'u1',
    level: 1,
    title: '普通目标',
    planId: null,
    status: 1,
  } as never;

  beforeEach(async () => {
    catalog = { usableFor: vi.fn() };
    tasks = {
      createTask: vi.fn(async (d: Record<string, unknown>) => ({ id: 'sub-1', ...d })),
      findActiveGoalWithPlan: vi.fn(async () => null),
      getMonthTasks: vi.fn(async () => []),
      getTaskById: vi.fn(async () => null),
    };
    const module = await Test.createTestingModule({
      providers: [
        LlmService,
        analyticsOff(),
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

  async function callDecompose(
    args: Record<string, unknown>,
  ): Promise<{ error?: string; done?: boolean; createdCount?: number }> {
    const tools = service.buildTools(baseUser, undefined, 'zh');
    const tool = tools.find((t) => t.name === 'decompose_task')!;
    return JSON.parse(await (tool as any).invoke(args));
  }

  it('按代号填写标题、时长、备注（含做法、链接、来源行），模型给的标题和时长被忽略', async () => {
    catalog.usableFor.mockResolvedValue(mockPlan);
    tasks.getTaskById.mockResolvedValue(parentWithPlan);

    const result = await callDecompose({
      parent_task_id: 'goal-1',
      sub_tasks: [
        {
          title: '模型写的标题（要被忽略）',
          date: '2026-12-23',
          estimated_duration_min: 999,
          plan_practice: 's1-read',
        },
      ],
    });

    expect(result.done).toBe(true);
    expect(tasks.createTask).toHaveBeenCalledOnce();
    const arg = tasks.createTask.mock.calls[0][0] as Record<string, unknown>;
    // practiceTaskFields 的值覆盖模型给的 title 和 estimatedDurationMin
    expect(arg.title).toBe('朗读3分钟并录音');
    expect(arg.estimatedDurationMin).toBe(20);
    expect(arg.planPractice).toBe('s1-read');
    // description = howTo + '\n' + '参考 https://example.com' + '\n' + 来源行
    expect(arg.description as string).toContain('找段文章大声朗读并录音回听。');
    expect(arg.description as string).toContain('参考 https://example.com');
    expect(arg.description as string).toContain('来源：《表达力 12 周》· 开口与声音');
    // description 最后一行是来源
    const lines = (arg.description as string).trimEnd().split('\n');
    expect(lines[lines.length - 1]).toBe('来源：《表达力 12 周》· 开口与声音');
  });

  it('有一条子任务缺 plan_practice：整次失败，一条也不建', async () => {
    catalog.usableFor.mockResolvedValue(mockPlan);
    tasks.getTaskById.mockResolvedValue(parentWithPlan);

    const result = await callDecompose({
      parent_task_id: 'goal-1',
      sub_tasks: [
        { title: '朗读', date: '2026-12-23', plan_practice: 's1-read' },
        { title: '没有代号', date: '2026-12-24' }, // 缺 plan_practice
      ],
    });

    expect(result.error).toBeDefined();
    expect(tasks.createTask).not.toHaveBeenCalled();
  });

  it('练习代号不存在：整次失败，报错含那个代号，一条也不建', async () => {
    catalog.usableFor.mockResolvedValue(mockPlan);
    tasks.getTaskById.mockResolvedValue(parentWithPlan);

    const result = await callDecompose({
      parent_task_id: 'goal-1',
      sub_tasks: [{ title: '练习', date: '2026-12-23', plan_practice: 'nonexistent-code' }],
    });

    expect(result.error).toBeDefined();
    expect(result.error).toContain('nonexistent-code');
    expect(tasks.createTask).not.toHaveBeenCalled();
  });

  it('方案已卸载（usableFor 返回 null）：按普通目标拆，不要求 plan_practice', async () => {
    catalog.usableFor.mockResolvedValue(null); // 方案已卸载
    tasks.getTaskById.mockResolvedValue(parentWithPlan); // 父任务仍记着 planId

    const result = await callDecompose({
      parent_task_id: 'goal-1',
      sub_tasks: [
        { title: '朗读练习', date: '2026-12-23' }, // 无 plan_practice，普通路径
      ],
    });

    expect(result.done).toBe(true);
    expect(tasks.createTask).toHaveBeenCalledOnce();
    const arg = tasks.createTask.mock.calls[0][0] as Record<string, unknown>;
    expect(arg.title).toBe('朗读练习');       // 保留模型给的标题
    expect(arg.planPractice).toBeUndefined(); // 普通子任务不写 planPractice
  });

  it('31 条子任务：整次失败，一条也不建', async () => {
    catalog.usableFor.mockResolvedValue(mockPlan);
    tasks.getTaskById.mockResolvedValue(parentWithPlan);

    const subTasks = Array.from({ length: 31 }, (_, i) => ({
      title: `task-${i}`,
      date: '2026-12-23',
      plan_practice: 's1-read',
    }));

    const result = await callDecompose({ parent_task_id: 'goal-1', sub_tasks: subTasks });

    expect(result.error).toBeDefined();
    expect(tasks.createTask).not.toHaveBeenCalled();
  });

  it('父目标没有方案：不调用 usableFor，按普通目标拆', async () => {
    tasks.getTaskById.mockResolvedValue(parentNoPlan);

    const result = await callDecompose({
      parent_task_id: 'goal-2',
      sub_tasks: [{ title: '普通练习', date: '2026-12-23', plan_practice: 's1-read' }],
    });

    expect(result.done).toBe(true);
    expect(catalog.usableFor).not.toHaveBeenCalled();
    expect(tasks.createTask).toHaveBeenCalledOnce();
    const arg = tasks.createTask.mock.calls[0][0] as Record<string, unknown>;
    expect(arg.title).toBe('普通练习');
    expect(arg.planPractice).toBeUndefined();
  });
});

// ── 换语言后：装着的方案照常使用（真的 GoalPlanCatalog，只替换安装服务） ──────

describe('create_task / decompose_task with plan: 用户换了界面语言', () => {
  let service: LlmService;
  let createTask: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    createTask = vi.fn(async (d: Record<string, unknown>) => ({ id: 'sub-1', ...d }));
    const tasks = {
      createTask,
      findActiveGoalWithPlan: vi.fn(async () => null),
      getMonthTasks: vi.fn(async () => []),
      getTaskById: vi.fn(async () => ({
        id: 'goal-1',
        userId: 'u1',
        level: 1,
        title: '练表达',
        planId: 'plan-expression-12w',
        planStartStage: 1,
        planStartedOn: '2026-12-23',
        status: 1,
      })),
    };
    const installations = {
      isInstalled: vi.fn(async (userId: string, planId: string) => userId === 'u1' && planId === 'plan-expression-12w'),
    } as unknown as PluginInstallationsService;
    const module = await Test.createTestingModule({
      providers: [
        LlmService,
        analyticsOff(),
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
        { provide: GoalPlanCatalog, useValue: new GoalPlanCatalog([mockPlan], installations) },
      ],
    }).compile();
    service = module.get(LlmService);
  });

  async function callTool(name: string, args: Record<string, unknown>): Promise<{ error?: string; done?: boolean }> {
    const enUser = Object.assign({}, baseUser, { language: 'en' });
    const tool = service.buildTools(enUser, undefined, 'en').find((t) => t.name === name)!;
    return JSON.parse(await (tool as any).invoke(args));
  }

  const callDecompose = (subTask: Record<string, unknown>) =>
    callTool('decompose_task', { parent_task_id: 'goal-1', sub_tasks: [subTask] });

  it('英文用户、装着中文方案：create_task 带 plan_id 能建出记着方案的目标', async () => {
    const result = await callTool('create_task', {
      level: 1,
      title: 'Speak better',
      period_start: '2026-01-01',
      period_end: '2026-12-31',
      plan_id: 'plan-expression-12w',
    });

    expect(result.done).toBe(true);
    expect((createTask.mock.calls[0][0] as Record<string, unknown>).planId).toBe('plan-expression-12w');
  });

  it('英文用户、装着中文方案：子任务没指明练习时返回 error，不建任务', async () => {
    const result = await callDecompose({ title: 'Read aloud', date: '2026-12-23' });

    expect(result.error).toBe('This goal has a plan. Every sub-task must include a practice code (plan_practice).');
    expect(createTask).not.toHaveBeenCalled();
  });

  it('英文用户、装着中文方案：指明练习时任务标题、时长、备注是方案的中文原文', async () => {
    const result = await callDecompose({
      title: 'Read aloud',
      date: '2026-12-23',
      estimated_duration_min: 999,
      plan_practice: 's1-read',
    });

    expect(result.done).toBe(true);
    const arg = createTask.mock.calls[0][0] as Record<string, unknown>;
    expect(arg.title).toBe('朗读3分钟并录音');
    expect(arg.estimatedDurationMin).toBe(20);
    expect(arg.description).toBe(
      '找段文章大声朗读并录音回听。\n参考 https://example.com\n来源：《表达力 12 周》· 开口与声音',
    );
  });
});
