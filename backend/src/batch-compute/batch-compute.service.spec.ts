import { describe, it, expect, afterAll, afterEach, beforeEach, vi } from 'vitest';
import { DataSource, Repository } from 'typeorm';
import { Logger } from '@nestjs/common';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { User } from '../users/entities/user.entity';
import { Task } from '../tasks/entities/task.entity';
import { BatchComputeLog } from './entities/batch-compute-log.entity';
import { BatchComputeService } from './batch-compute.service';
import { todayCN } from '../common/date.util';
import { addDays } from './overdue-reschedule';
import { testAnalytics } from '../analytics/testing/analytics-stub';
import { GoalPlanCatalog } from '../plugins/goal-plans/goal-plan.catalog';
import type { PluginInstallationsService } from '../plugins/plugin-installations.service';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([User, Task, BatchComputeLog]);

// 排期窗口是「今天起 30 天」，用明天做测试日期
const DAY = new Date(Date.now() + 86400000).toISOString().split('T')[0];
const OTHER_DAY = new Date(Date.now() + 2 * 86400000).toISOString().split('T')[0];
const WINDOW_END = new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0];

describe.skipIf(!ds)('夜间批量排期：写入规则（writeTasks）', () => {
  let userId: string;
  let llmOutput: Array<Record<string, unknown>>;
  let service: BatchComputeService;

  beforeEach(async () => {
    vi.restoreAllMocks();
    await ds!.query('TRUNCATE batch_compute_logs, tasks, users RESTART IDENTITY CASCADE');
    userId = String((await ds!.query(`INSERT INTO users (nickname) VALUES (NULL) RETURNING id`))[0].id);
    llmOutput = [];
    const fakeLlmService = { llm: { invoke: async () => ({ content: JSON.stringify(llmOutput) }) } };
    service = new BatchComputeService(ds!.getRepository(User), ds!.getRepository(Task), ds!.getRepository(BatchComputeLog), fakeLlmService as never, testAnalytics());
  });
  const insertTask = async (user: string, over: Record<string, unknown> = {}) => {
    const t = { level: 4, title: '手动任务', date: DAY, start: '10:00', end: '11:00', source: 1, status: 1, ...over };
    return String(
      (
        await ds!.query(
          `INSERT INTO tasks (user_id, level, title, period_start, period_end, start_time, end_time, source, status)
           VALUES ($1, $2, $3, $4, $4, $5, $6, $7, $8) RETURNING id`,
          [user, t.level, t.title, t.date, t.start, t.end, t.source, t.status],
        )
      )[0].id,
    );
  };
  const insertGoal = () => insertTask(userId, { level: 2, title: '月目标', date: DAY, start: null, end: null, source: 1 });
  const gen = (title: string, start: string | null, end: string | null, date = DAY) => ({ title, period_start: date, start_time: start, end_time: end, estimated_duration_min: 60, level: 4 });
  const run = async () => {
    const user = (await ds!.getRepository(User).findOneByOrFail({ id: userId }));
    await service.runForUser(user);
  };
  const dayTasks = async (source: number) =>
    (await ds!.query(`SELECT title, to_char(start_time, 'HH24:MI') AS start, to_char(end_time, 'HH24:MI') AS "end" FROM tasks WHERE user_id = $1 AND level = 4 AND source = $2 ORDER BY start_time`, [userId, source]));
  const rows = async () => ds!.query(`SELECT * FROM tasks WHERE user_id = $1 AND level = 4 ORDER BY id`, [userId]);
  const titlesOn = async (date: string) =>
    (await ds!.query(`SELECT title FROM tasks WHERE user_id = $1 AND level = 4 AND period_start = $2 ORDER BY start_time, id`, [userId, date])).map((r: { title: string }) => r.title);

  it('与手动任务时间重叠的生成任务不写入，不重叠的照常写入，手动任务不变', async () => {
    await insertGoal();
    const manualId = await insertTask(userId, { title: '周会', start: '10:00', end: '11:00' });
    const before = (await ds!.query('SELECT * FROM tasks WHERE id = $1', [manualId]))[0];
    llmOutput = [gen('晨读', '10:30', '11:30'), gen('健身', '14:00', '15:00')];

    await run();

    expect(await dayTasks(3)).toEqual([{ title: '健身', start: '14:00', end: '15:00' }]);
    expect((await ds!.query('SELECT * FROM tasks WHERE id = $1', [manualId]))[0]).toEqual(before);
    const log = (await ds!.query('SELECT status, tasks_created, tasks_updated FROM batch_compute_logs'))[0];
    expect(log).toEqual({ status: 1, tasks_created: 1, tasks_updated: 0 });
  });

  it('首尾相接不算重叠，照常写入', async () => {
    await insertGoal();
    await insertTask(userId, { start: '10:00', end: '11:00' });
    llmOutput = [gen('晨读', '11:00', '12:00'), gen('早餐', '09:00', '10:00')];

    await run();

    expect(await dayTasks(3)).toEqual([
      { title: '早餐', start: '09:00', end: '10:00' },
      { title: '晨读', start: '11:00', end: '12:00' },
    ]);
  });

  it.each([
    ['已取消的手动任务', { status: 3 }],
    ['没有起止时间的手动任务', { start: null, end: null }],
    ['别的日期的手动任务', { date: OTHER_DAY }],
  ])('%s 不阻止排期', async (_name, over) => {
    await insertGoal();
    await insertTask(userId, over);
    llmOutput = [gen('晨读', '10:00', '11:00')];

    await run();

    expect(await dayTasks(3)).toEqual([{ title: '晨读', start: '10:00', end: '11:00' }]);
  });

  it('别的用户的手动任务不阻止排期', async () => {
    await insertGoal();
    const other = String((await ds!.query(`INSERT INTO users (nickname) VALUES (NULL) RETURNING id`))[0].id);
    await insertTask(other, { start: '10:00', end: '11:00' });
    llmOutput = [gen('晨读', '10:00', '11:00')];

    await run();

    expect(await dayTasks(3)).toEqual([{ title: '晨读', start: '10:00', end: '11:00' }]);
  });

  it('生成任务没有时间时照常写入（无法判断冲突）', async () => {
    await insertGoal();
    await insertTask(userId, { start: '10:00', end: '11:00' });
    llmOutput = [gen('整理资料', null, null)];

    await run();

    expect((await ds!.query(`SELECT title FROM tasks WHERE user_id = $1 AND source = 3`, [userId])).map((r: { title: string }) => r.title)).toEqual(['整理资料']);
  });

  it('已排好的日子，即使模型给的新时间与手动任务不重叠，也不更新', async () => {
    await insertGoal();
    await insertTask(userId, { title: '周会', start: '10:00', end: '11:00' });
    const keep = await insertTask(userId, { title: '晨读', start: '08:00', end: '09:00', source: 3 });
    const move = await insertTask(userId, { title: '健身', start: '17:00', end: '18:00', source: 3 });
    llmOutput = [gen('晨读', '10:30', '11:30'), gen('健身', '19:00', '20:00')];

    await run();

    const times = async (id: string) => (await ds!.query(`SELECT to_char(start_time, 'HH24:MI') AS start FROM tasks WHERE id = $1`, [id]))[0].start;
    expect(await times(keep)).toBe('08:00');
    expect(await times(move)).toBe('17:00');
    expect((await ds!.query('SELECT tasks_created, tasks_updated FROM batch_compute_logs'))[0]).toEqual({ tasks_created: 0, tasks_updated: 0 });
  });

  it('跳过时在日志里记下用户和跳过的数量', async () => {
    await insertGoal();
    await insertTask(userId, { start: '10:00', end: '11:00' });
    llmOutput = [gen('晨读', '10:30', '11:30'), gen('读书', '10:00', '10:30')];
    const lines: string[] = [];
    vi.spyOn(Logger.prototype, 'log').mockImplementation((msg: unknown) => void lines.push(String(msg)));

    await run();

    expect(lines.some((l) => l.includes(`用户 ${userId}`) && l.includes('跳过 2 个'))).toBe(true);
  });

  it('已有夜间排期任务的日子整天不动：不新建，原任务逐字段不变', async () => {
    await insertGoal();
    const existing = await insertTask(userId, { title: '健身', start: '18:00', end: '19:00', source: 3 });
    const before = (await ds!.query('SELECT * FROM tasks WHERE id = $1', [existing]))[0];
    llmOutput = [gen('健身', '17:00', '18:00'), gen('阅读', '20:00', '21:00')];

    await run();

    expect(await titlesOn(DAY)).toEqual(['健身']);
    expect((await ds!.query('SELECT * FROM tasks WHERE id = $1', [existing]))[0]).toEqual(before);
    expect((await ds!.query('SELECT tasks_created, tasks_updated FROM batch_compute_logs'))[0]).toEqual({ tasks_created: 0, tasks_updated: 0 });
  });

  it('历史上拆解生成（source=2）任务所在的日子不新建任务', async () => {
    await insertGoal();
    await insertTask(userId, { title: '跑步', start: '07:00', end: '08:00', source: 2 });
    llmOutput = [gen('晨跑', '18:00', '19:00')];

    await run();

    expect(await titlesOn(DAY)).toEqual(['跑步']);
  });

  it.each([
    [2, '已完成'],
    [3, '已取消'],
  ])('唯一的系统任务状态为 %i（%s）时，这一天也算已排好', async (status) => {
    await insertGoal();
    const existing = await insertTask(userId, { title: '健身', start: '18:00', end: '19:00', source: 3, status });
    llmOutput = [gen('阅读', '20:00', '21:00')];

    await run();

    expect(await titlesOn(DAY)).toEqual(['健身']);
    expect((await ds!.query('SELECT status FROM tasks WHERE id = $1', [existing]))[0].status).toBe(status);
  });

  it('没做到的月目标不再交给模型、不生成任务，名下已有的日级任务不变', async () => {
    const goal = await insertGoal();
    await ds!.query(`UPDATE tasks SET status = 4, outcome_note = '加班太多' WHERE id = $1`, [goal]);
    const child = await insertTask(userId, { title: '晨跑', source: 3 });
    await ds!.query('UPDATE tasks SET parent_id = $1 WHERE id = $2', [goal, child]);
    const before = await rows();
    llmOutput = [gen('阅读', '20:00', '21:00', WINDOW_END)];
    const invoke = vi.spyOn((service as unknown as { llmService: { llm: { invoke: () => unknown } } }).llmService.llm, 'invoke');

    await run();

    expect(invoke).not.toHaveBeenCalled();
    expect(await rows()).toEqual(before);
  });

  it('窗口里没有任何任务的新日子被补上', async () => {
    await insertGoal();
    llmOutput = [gen('健身', '07:00', '08:00', WINDOW_END), gen('阅读', '20:00', '21:00', WINDOW_END)];

    await run();

    expect(await titlesOn(WINDOW_END)).toEqual(['健身', '阅读']);
  });

  it('同一个新日子里模型生成的多条任务都被写入，不因写入第一条就把这一天当成已排好', async () => {
    await insertGoal();
    llmOutput = [gen('晨读', '07:00', '08:00'), gen('健身', '12:00', '13:00'), gen('阅读', '20:00', '21:00')];

    await run();

    expect(await titlesOn(DAY)).toEqual(['晨读', '健身', '阅读']);
  });

  it('别的用户在同一天已有夜间排期任务，不影响这个用户被补，也不被改动', async () => {
    await insertGoal();
    const other = String((await ds!.query(`INSERT INTO users (nickname) VALUES (NULL) RETURNING id`))[0].id);
    await insertTask(other, { title: '健身', start: '18:00', end: '19:00', source: 3 });
    llmOutput = [gen('晨读', '07:00', '08:00')];

    await run();

    expect(await titlesOn(DAY)).toEqual(['晨读']);
    expect((await ds!.query('SELECT count(*)::int AS n FROM tasks WHERE user_id = $1 AND level = 4', [other]))[0].n).toBe(1);
  });

  it('连跑两晚：第二晚模型换了标题和时间，已排好的日子逐字段不变', async () => {
    await insertGoal();
    llmOutput = [gen('健身', '18:00', '19:00'), gen('阅读', '20:00', '21:00')];
    await run();
    const afterFirst = await rows();
    expect(afterFirst).toHaveLength(2);

    llmOutput = [gen('健身', '17:00', '18:00'), gen('慢跑', '07:00', '08:00')];
    await run();

    expect(await rows()).toEqual(afterFirst);
  });

  it('丢弃落在已排好日子上的生成任务时，日志记下用户和丢弃数量，且与手动重叠的跳过数量分开', async () => {
    await insertGoal();
    await insertTask(userId, { title: '健身', start: '18:00', end: '19:00', source: 3 });
    await insertTask(userId, { title: '周会', date: OTHER_DAY, start: '10:00', end: '11:00' });
    llmOutput = [
      gen('a', '07:00', '08:00'),
      gen('b', '08:00', '09:00'),
      gen('c', '09:00', '10:00'),
      gen('d', '10:00', '11:00'),
      gen('e', '10:30', '11:30', OTHER_DAY),
      gen('f', '10:00', '10:30', OTHER_DAY),
    ];
    const lines: string[] = [];
    vi.spyOn(Logger.prototype, 'log').mockImplementation((msg: unknown) => void lines.push(String(msg)));

    await run();

    expect(lines.some((l) => l.includes(`用户 ${userId}`) && l.includes('丢弃 4 个'))).toBe(true);
    expect(lines.some((l) => l.includes(`用户 ${userId}`) && l.includes('跳过 2 个'))).toBe(true);
  });
});

describe.skipIf(!ds)('夜间排期：窗口起点按上海日期（Task 6.1）', () => {
  let u6userId: string;

  beforeEach(async () => {
    vi.restoreAllMocks();
    await ds!.query('TRUNCATE batch_compute_logs, tasks, users RESTART IDENTITY CASCADE');
    u6userId = String(
      (await ds!.query(`INSERT INTO users (nickname) VALUES (NULL) RETURNING id`))[0].id,
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('北京时间 2026-11-01 02:00（UTC 10-31 18:00）运行，window_start = 2026-11-01，window_end = 2026-12-01', async () => {
    // UTC 2026-10-31T18:00:00Z = 北京时间 2026-11-01 02:00:00
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-31T18:00:00.000Z'));

    const fakeLlm = { llm: { invoke: async () => ({ content: '[]' }) } };
    const svc = new BatchComputeService(
      ds!.getRepository(User),
      ds!.getRepository(Task),
      ds!.getRepository(BatchComputeLog),
      fakeLlm as never, testAnalytics(),
    );
    const user = await ds!.getRepository(User).findOneByOrFail({ id: u6userId });
    await svc.runForUser(user);

    const log = (
      await ds!.query(
        'SELECT window_start::text, window_end::text FROM batch_compute_logs WHERE user_id = $1',
        [u6userId],
      )
    )[0];
    expect(log.window_start).toBe('2026-11-01');
    expect(log.window_end).toBe('2026-12-01');
  });
});

// ── 辅助：伪造方案（Task 6.2、6.3、6.4 共用）────────────────────────────────
const FAKE_PLAN = {
  id: 'plan-test',
  language: 'zh' as const,
  name: '测试方案',
  icon: { glyph: '测', color: '#123456' },
  intro: '测试用',
  description: '详细说明',
  fitFor: ['适合人群'],
  notFitFor: ['不适合人群'],
  questions: [],
  startRule: '从第一阶段',
  stages: [
    {
      name: '第一阶段',
      weeks: 2,
      outcome: '成果1',
      practices: [{ code: 's1-read', title: '朗读练习', minutes: 20, timesPerWeek: 3, howTo: '怎么做1' }],
      links: [],
    },
    {
      name: '第二阶段',
      weeks: 2,
      outcome: '成果2',
      practices: [{ code: 's2-speak', title: '演讲练习', minutes: 30, timesPerWeek: 2, howTo: '怎么做2' }],
      links: [],
    },
  ],
};

describe.skipIf(!ds)('夜间排期：读取阶段方案上下文（Task 6.2）', () => {
  let g2UserId: string;
  let fakeCatalog: { usableFor: ReturnType<typeof vi.fn> };
  let capturedLlmArgs: Array<unknown>;

  beforeEach(async () => {
    vi.restoreAllMocks();
    capturedLlmArgs = [];
    await ds!.query('TRUNCATE batch_compute_logs, tasks, users RESTART IDENTITY CASCADE');
    g2UserId = String(
      (await ds!.query(`INSERT INTO users (nickname) VALUES (NULL) RETURNING id`))[0].id,
    );
    fakeCatalog = { usableFor: vi.fn().mockResolvedValue(null) };
  });

  const makeSvc = () => {
    const fakeLlm = {
      llm: {
        invoke: vi.fn().mockImplementation(async (args: unknown) => {
          capturedLlmArgs.push(args);
          return { content: '[]' };
        }),
      },
    };
    return new BatchComputeService(
      ds!.getRepository(User),
      ds!.getRepository(Task),
      ds!.getRepository(BatchComputeLog),
      fakeLlm as never, testAnalytics(),
      fakeCatalog as never,
    );
  };

  const insertPlanGoal = async (planId: string, startStage: number, startedOn: string) =>
    String(
      (
        await ds!.query(
          `INSERT INTO tasks (user_id, level, title, period_start, period_end, source, status, plan_id, plan_start_stage, plan_started_on)
           VALUES ($1, 2, '表达力目标', $5, $5, 1, 1, $2, $3, $4) RETURNING id`,
          [g2UserId, planId, startStage, startedOn, DAY],
        )
      )[0].id,
    );

  it('有 planId 的目标调用 catalog.usableFor；返回 null 时当作普通目标（不加入 planGoals）', async () => {
    await insertPlanGoal('plan-test', 1, DAY);
    const svc = makeSvc();
    const user = await ds!.getRepository(User).findOneByOrFail({ id: g2UserId });

    await svc.runForUser(user);

    expect(fakeCatalog.usableFor).toHaveBeenCalledWith('plan-test', expect.objectContaining({ userId: g2UserId }));
    // catalog 返回 null → 目标在普通高层目标列表里传给 LLM；LLM 返回空 → tasks_created = 0
    const log = (await ds!.query('SELECT tasks_created FROM batch_compute_logs WHERE user_id = $1', [g2UserId]))[0];
    expect(log.tasks_created).toBe(0);
  });

  it('卸载方案后按普通目标排：catalog 返回 null，LLM 收到目标但无方案上下文', async () => {
    await insertPlanGoal('plan-test', 1, DAY);
    fakeCatalog.usableFor = vi.fn().mockResolvedValue(null);
    const svc = makeSvc();
    const user = await ds!.getRepository(User).findOneByOrFail({ id: g2UserId });

    await svc.runForUser(user);

    // catalog 被调用过
    expect(fakeCatalog.usableFor).toHaveBeenCalled();
    // LLM 被调用（目标被当作普通目标发出）
    expect(capturedLlmArgs.length).toBeGreaterThan(0);
    // 用户消息里没有方案指导段
    const userMsg = JSON.stringify(capturedLlmArgs[0]);
    expect(userMsg).not.toContain('方案目标排期指导');
    expect(userMsg).not.toContain('plan goal scheduling');
  });
});

describe.skipIf(!ds)('夜间排期：方案目标附练习指导（Task 6.3）', () => {
  let g3UserId: string;
  let fakeCatalog: { usableFor: ReturnType<typeof vi.fn> };
  let capturedLlmArgs: Array<unknown>;

  beforeEach(async () => {
    vi.restoreAllMocks();
    capturedLlmArgs = [];
    await ds!.query('TRUNCATE batch_compute_logs, tasks, users RESTART IDENTITY CASCADE');
    g3UserId = String(
      (await ds!.query(`INSERT INTO users (nickname) VALUES (NULL) RETURNING id`))[0].id,
    );
    fakeCatalog = { usableFor: vi.fn().mockResolvedValue(null) };
  });

  const makeSvc = () => {
    const fakeLlm = {
      llm: {
        invoke: vi.fn().mockImplementation(async (args: unknown) => {
          capturedLlmArgs.push(args);
          return { content: '[]' };
        }),
      },
    };
    return new BatchComputeService(
      ds!.getRepository(User),
      ds!.getRepository(Task),
      ds!.getRepository(BatchComputeLog),
      fakeLlm as never, testAnalytics(),
      fakeCatalog as never,
    );
  };

  const insertPlanGoal = async (planId: string, startStage: number, startedOn: string) =>
    String(
      (
        await ds!.query(
          `INSERT INTO tasks (user_id, level, title, period_start, period_end, source, status, plan_id, plan_start_stage, plan_started_on)
           VALUES ($1, 2, '表达力目标', $5, $5, 1, 1, $2, $3, $4) RETURNING id`,
          [g3UserId, planId, startStage, startedOn, DAY],
        )
      )[0].id,
    );

  it('有方案目标：消息含方案目标排期指导、目标 id、练习代号、本周已建 1 条', async () => {
    const windowStart = todayCN('Asia/Shanghai');
    const startedOn = new Date(Date.UTC(
      +windowStart.slice(0, 4),
      +windowStart.slice(5, 7) - 1,
      +windowStart.slice(8, 10) - 3,
    )).toISOString().slice(0, 10);
    const childDate = new Date(Date.UTC(
      +startedOn.slice(0, 4),
      +startedOn.slice(5, 7) - 1,
      +startedOn.slice(8, 10) + 1,
    )).toISOString().slice(0, 10);

    const goalId = await insertPlanGoal('plan-test', 1, startedOn);
    // 在窗口之前插入一条已有练习子任务
    await ds!.query(
      `INSERT INTO tasks (user_id, level, title, period_start, period_end, source, status, parent_id, plan_practice)
       VALUES ($1, 4, '朗读', $2, $2, 3, 1, $3, 's1-read')`,
      [g3UserId, childDate, goalId],
    );
    fakeCatalog.usableFor = vi.fn().mockResolvedValue(FAKE_PLAN);

    const svc = makeSvc();
    const user = await ds!.getRepository(User).findOneByOrFail({ id: g3UserId });
    await svc.runForUser(user);

    expect(capturedLlmArgs.length).toBeGreaterThan(0);
    const userMsg = JSON.stringify(capturedLlmArgs[0]);
    expect(userMsg).toContain('方案目标排期指导');
    expect(userMsg).toContain(goalId);
    expect(userMsg).toContain('s1-read');
    expect(userMsg).toContain('本周已建 1 条');
  });

  it('没有方案目标：消息不含方案段', async () => {
    const windowStart = todayCN('Asia/Shanghai');
    // 普通目标，无 plan_id
    await ds!.query(
      `INSERT INTO tasks (user_id, level, title, period_start, period_end, source, status)
       VALUES ($1, 2, '月目标', $2, $2, 1, 1)`,
      [g3UserId, windowStart],
    );

    const svc = makeSvc();
    const user = await ds!.getRepository(User).findOneByOrFail({ id: g3UserId });
    await svc.runForUser(user);

    expect(capturedLlmArgs.length).toBeGreaterThan(0);
    const userMsg = JSON.stringify(capturedLlmArgs[0]);
    expect(userMsg).not.toContain('方案目标排期指导');
    expect(userMsg).not.toContain('---');
  });
});

describe.skipIf(!ds)('夜间排期：写入阶段方案检查（Task 6.4）', () => {
  let g4UserId: string;
  let fakeCatalog: { usableFor: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    vi.restoreAllMocks();
    await ds!.query('TRUNCATE batch_compute_logs, tasks, users RESTART IDENTITY CASCADE');
    g4UserId = String(
      (await ds!.query(`INSERT INTO users (nickname) VALUES (NULL) RETURNING id`))[0].id,
    );
    fakeCatalog = { usableFor: vi.fn().mockResolvedValue(null) };
  });

  // ── 辅助 ────────────────────────────────────────────────────────────────────

  const insertGoalForPlan = async (planId: string, startStage: number, startedOn: string) =>
    String(
      (
        await ds!.query(
          `INSERT INTO tasks (user_id, level, title, period_start, period_end, source, status, plan_id, plan_start_stage, plan_started_on)
           VALUES ($1, 2, '方案目标', $5, $5, 1, 1, $2, $3, $4) RETURNING id`,
          [g4UserId, planId, startStage, startedOn, DAY],
        )
      )[0].id,
    );

  const insertPlanSubtask = async (parentId: string, date: string, practice: string) =>
    String(
      (
        await ds!.query(
          `INSERT INTO tasks (user_id, level, title, period_start, period_end, source, status, parent_id, plan_practice)
           VALUES ($1, 4, '练习子任务', $3, $3, 1, 1, $2, $4) RETURNING id`,
          [g4UserId, parentId, date, practice],
        )
      )[0].id,
    );

  const insertManualChild = async (parentId: string, date: string) =>
    ds!.query(
      `INSERT INTO tasks (user_id, level, title, period_start, period_end, source, status, parent_id)
       VALUES ($1, 4, '手动子任务', $3, $3, 1, 1, $2)`,
      [g4UserId, parentId, date],
    );

  const insertNormalGoal = async () =>
    String(
      (
        await ds!.query(
          `INSERT INTO tasks (user_id, level, title, period_start, period_end, source, status)
           VALUES ($1, 2, '普通目标', $2, $2, 1, 1) RETURNING id`,
          [g4UserId, DAY],
        )
      )[0].id,
    );

  const writtenRows = async () =>
    ds!.query(
      `SELECT plan_practice, title, estimated_duration_min, description FROM tasks
       WHERE user_id = $1 AND level = 4 AND source = 3`,
      [g4UserId],
    );

  // ── 同一目标同一天不重复 ───────────────────────────────────────────────────

  it('同一目标同一天已有子任务被丢弃，另一目标不受影响', async () => {
    const goalA = await insertGoalForPlan('plan-test', 1, DAY);
    const goalB = await insertNormalGoal();
    // goalA 在 DAY 已有手动子任务
    await insertManualChild(goalA, DAY);

    // LLM 为 goalA 和 goalB 各在 DAY 生成一条
    const fakeLlm = {
      llm: {
        invoke: vi.fn().mockResolvedValue({
          content: JSON.stringify([
            { title: 'A练习', period_start: DAY, start_time: '07:00', end_time: '07:20',
              estimated_duration_min: 20, parent_id: goalA, practice: 's1-read', level: 4 },
            { title: 'B任务', period_start: DAY, start_time: '08:00', end_time: '09:00',
              estimated_duration_min: 60, parent_id: goalB, practice: null, level: 4 },
          ]),
        }),
      },
    };
    const svc = new BatchComputeService(
      ds!.getRepository(User), ds!.getRepository(Task), ds!.getRepository(BatchComputeLog),
      fakeLlm as never, testAnalytics(), fakeCatalog as never,
    );
    const user = await ds!.getRepository(User).findOneByOrFail({ id: g4UserId });
    await svc.runForUser(user);

    const rows = await writtenRows();
    // goalA 被丢弃（同一目标同一天已有），goalB 写入
    expect(rows.some((r: { title: string }) => r.title === 'A练习')).toBe(false);
    expect(rows.some((r: { title: string }) => r.title === 'B任务')).toBe(true);
  });

  it('丢弃同一目标同一天任务时记日志 "同一目标同一天已有任务，丢弃 N 个"', async () => {
    const goalA = await insertGoalForPlan('plan-test', 1, DAY);
    await insertManualChild(goalA, DAY);

    const lines: string[] = [];
    vi.spyOn(Logger.prototype, 'log').mockImplementation((msg: unknown) => void lines.push(String(msg)));

    const fakeLlm = {
      llm: {
        invoke: vi.fn().mockResolvedValue({
          content: JSON.stringify([
            { title: '朗读', period_start: DAY, start_time: '07:00', end_time: '07:20',
              estimated_duration_min: 20, parent_id: goalA, practice: 's1-read', level: 4 },
          ]),
        }),
      },
    };
    const svc = new BatchComputeService(
      ds!.getRepository(User), ds!.getRepository(Task), ds!.getRepository(BatchComputeLog),
      fakeLlm as never, testAnalytics(), fakeCatalog as never,
    );
    const user = await ds!.getRepository(User).findOneByOrFail({ id: g4UserId });
    await svc.runForUser(user);

    expect(lines.some((l) => l.includes('同一目标同一天已有任务') && l.includes('1 个'))).toBe(true);
  });

  // ── 按方案检查：阶段不符被丢弃 ──────────────────────────────────────────────

  it('练习不属于当天阶段被丢弃（s1-read 属于阶段 0，startStage=2 时窗口内为阶段 1）', async () => {
    // startStage=2：窗口内全是第二阶段（stageIndex=1），s1-read 属于 stageIndex=0 → 丢弃
    const goalId = await insertGoalForPlan('plan-test', 2, DAY);
    fakeCatalog.usableFor = vi.fn().mockResolvedValue(FAKE_PLAN as never);

    const fakeLlm = {
      llm: {
        invoke: vi.fn().mockResolvedValue({
          content: JSON.stringify([
            { title: '朗读', period_start: DAY, start_time: '07:00', end_time: '07:20',
              estimated_duration_min: 20, parent_id: goalId, practice: 's1-read', level: 4 },
          ]),
        }),
      },
    };
    const svc = new BatchComputeService(
      ds!.getRepository(User), ds!.getRepository(Task), ds!.getRepository(BatchComputeLog),
      fakeLlm as never, testAnalytics(), fakeCatalog as never,
    );
    const user = await ds!.getRepository(User).findOneByOrFail({ id: g4UserId });
    await svc.runForUser(user);

    expect((await writtenRows()).length).toBe(0);
  });

  // ── 按方案检查：每周次数上限 ────────────────────────────────────────────────

  it('每周次数超了被丢弃（s1-read 每周 3 次，本周已有 3 条）', async () => {
    // startStage=1，startedOn=DAY：DAY 属于 stageIndex=0，planWeek=1
    const goalId = await insertGoalForPlan('plan-test', 1, DAY);
    fakeCatalog.usableFor = vi.fn().mockResolvedValue(FAKE_PLAN as never);

    // 预先插入 3 条本周的 s1-read（满额）
    await insertPlanSubtask(goalId, DAY, 's1-read');
    await insertPlanSubtask(goalId, DAY, 's1-read');
    await insertPlanSubtask(goalId, DAY, 's1-read');

    // 生成任务放在已有子任务的后一天：避开"同一目标同一天已有子任务"那道检查，才测得到每周次数
    const afterDAY = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10); // DAY + 1，仍在方案第 1 周
    const fakeLlm = {
      llm: {
        invoke: vi.fn().mockResolvedValue({
          content: JSON.stringify([
            { title: '朗读', period_start: afterDAY, start_time: '07:00', end_time: '07:20',
              estimated_duration_min: 20, parent_id: goalId, practice: 's1-read', level: 4 },
          ]),
        }),
      },
    };
    const svc = new BatchComputeService(
      ds!.getRepository(User), ds!.getRepository(Task), ds!.getRepository(BatchComputeLog),
      fakeLlm as never, testAnalytics(), fakeCatalog as never,
    );
    const user = await ds!.getRepository(User).findOneByOrFail({ id: g4UserId });
    await svc.runForUser(user);

    // 本周已有 3 条（source=1），新生成 0 条（source=3）
    const newRows = await writtenRows();
    expect(newRows.length).toBe(0);
  });

  it('删掉一条后同一方案周能补上（本周已有 2 条，次数上限 3，模型生成 1 条 → 写入）', async () => {
    const goalId = await insertGoalForPlan('plan-test', 1, DAY);
    fakeCatalog.usableFor = vi.fn().mockResolvedValue(FAKE_PLAN as never);

    // 本周已有 2 条 s1-read（比 timesPerWeek=3 少 1）
    await insertPlanSubtask(goalId, DAY, 's1-read');
    await insertPlanSubtask(goalId, DAY, 's1-read');

    // 生成任务放在已有子任务的后一天：避开"同一目标同一天已有子任务"那道检查，才测得到每周次数
    const afterDAY = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10); // DAY + 1，仍在方案第 1 周
    const fakeLlm = {
      llm: {
        invoke: vi.fn().mockResolvedValue({
          content: JSON.stringify([
            { title: '朗读', period_start: afterDAY, start_time: '07:00', end_time: '07:20',
              estimated_duration_min: 20, parent_id: goalId, practice: 's1-read', level: 4 },
          ]),
        }),
      },
    };
    const svc = new BatchComputeService(
      ds!.getRepository(User), ds!.getRepository(Task), ds!.getRepository(BatchComputeLog),
      fakeLlm as never, testAnalytics(), fakeCatalog as never,
    );
    const user = await ds!.getRepository(User).findOneByOrFail({ id: g4UserId });
    await svc.runForUser(user);

    expect((await writtenRows()).length).toBe(1);
  });

  // ── 按方案填写 ───────────────────────────────────────────────────────────────

  it('通过检查的方案任务：title/estimatedDurationMin/description/planPractice 来自方案原文', async () => {
    // s2-speak: title='演讲练习', minutes=30，来自 FAKE_PLAN.stages[1]
    const goalId = await insertGoalForPlan('plan-test', 2, DAY);
    fakeCatalog.usableFor = vi.fn().mockResolvedValue(FAKE_PLAN as never);

    const fakeLlm = {
      llm: {
        invoke: vi.fn().mockResolvedValue({
          content: JSON.stringify([
            // 模型给的 title 和时长会被方案覆盖
            { title: '随便标题', period_start: DAY, start_time: '07:00', end_time: '08:00',
              estimated_duration_min: 999, parent_id: goalId, practice: 's2-speak', level: 4 },
          ]),
        }),
      },
    };
    const svc = new BatchComputeService(
      ds!.getRepository(User), ds!.getRepository(Task), ds!.getRepository(BatchComputeLog),
      fakeLlm as never, testAnalytics(), fakeCatalog as never,
    );
    const user = await ds!.getRepository(User).findOneByOrFail({ id: g4UserId });
    await svc.runForUser(user);

    const rows = await writtenRows();
    expect(rows).toHaveLength(1);
    const row = rows[0] as { plan_practice: string; title: string; estimated_duration_min: number; description: string };
    expect(row.plan_practice).toBe('s2-speak');
    expect(row.title).toBe('演讲练习');              // 来自方案，不是模型给的
    expect(row.estimated_duration_min).toBe(30);    // 来自方案 minutes，不是 999
    expect(row.description).toContain('怎么做2');   // 来自方案 howTo
    expect(row.description).toContain('来源：《测试方案》· 第二阶段');
  });

  it('用户语言是英文、装着中文方案：照方案补出任务，标题和备注是方案原文', async () => {
    const goalId = await insertGoalForPlan('plan-test', 2, DAY);
    await ds!.query(`UPDATE users SET language = 'en' WHERE id = $1`, [g4UserId]);
    const installations = { isInstalled: vi.fn().mockResolvedValue(true) } as unknown as PluginInstallationsService;

    const fakeLlm = {
      llm: {
        invoke: vi.fn().mockResolvedValue({
          content: JSON.stringify([
            { title: 'Practice speaking', period_start: DAY, start_time: '07:00', end_time: '08:00',
              estimated_duration_min: 999, parent_id: goalId, practice: 's2-speak', level: 4 },
          ]),
        }),
      },
    };
    const svc = new BatchComputeService(
      ds!.getRepository(User), ds!.getRepository(Task), ds!.getRepository(BatchComputeLog),
      fakeLlm as never, testAnalytics(), new GoalPlanCatalog([FAKE_PLAN], installations),
    );
    const user = await ds!.getRepository(User).findOneByOrFail({ id: g4UserId });
    await svc.runForUser(user);

    const rows = await writtenRows();
    expect(rows).toHaveLength(1);
    const row = rows[0] as { plan_practice: string; title: string; description: string };
    expect(row.plan_practice).toBe('s2-speak');
    expect(row.title).toBe('演讲练习');
    expect(row.description).toBe('怎么做2\n来源：《测试方案》· 第二阶段');
  });

  // ── 丢弃日志（两类） ─────────────────────────────────────────────────────────

  it('两类丢弃各写一条日志', async () => {
    const goalA = await insertGoalForPlan('plan-test', 1, DAY);
    fakeCatalog.usableFor = vi.fn().mockResolvedValue(FAKE_PLAN as never);
    // goalA 在 DAY 已有手动子任务 → droppedSameGoalDay
    await insertManualChild(goalA, DAY);
    // goalA 本周 s1-read 已满 → droppedPlan（需要 another day 的任务在同一周）
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    await insertPlanSubtask(goalA, tomorrow, 's1-read');
    await insertPlanSubtask(goalA, tomorrow, 's1-read');
    await insertPlanSubtask(goalA, tomorrow, 's1-read');

    const afterTomorrow = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
    const fakeLlm = {
      llm: {
        invoke: vi.fn().mockResolvedValue({
          content: JSON.stringify([
            // 被 droppedSameGoalDay：goalA 在 DAY 已有子任务
            { title: '朗读A', period_start: DAY, start_time: '07:00', end_time: '07:20',
              estimated_duration_min: 20, parent_id: goalA, practice: 's1-read', level: 4 },
            // 被 droppedPlan：本周次数超了
            { title: '朗读B', period_start: afterTomorrow, start_time: '07:00', end_time: '07:20',
              estimated_duration_min: 20, parent_id: goalA, practice: 's1-read', level: 4 },
          ]),
        }),
      },
    };
    const lines: string[] = [];
    vi.spyOn(Logger.prototype, 'log').mockImplementation((msg: unknown) => void lines.push(String(msg)));

    const svc = new BatchComputeService(
      ds!.getRepository(User), ds!.getRepository(Task), ds!.getRepository(BatchComputeLog),
      fakeLlm as never, testAnalytics(), fakeCatalog as never,
    );
    const user = await ds!.getRepository(User).findOneByOrFail({ id: g4UserId });
    await svc.runForUser(user);

    expect(lines.some((l) => l.includes('同一目标同一天已有任务') && l.includes('1 个'))).toBe(true);
    expect(lines.some((l) => l.includes('不符合方案') && l.includes('1 个'))).toBe(true);
  });

  // ── R2: 两个从 Task 6.2 移来的用例 ───────────────────────────────────────────

  it('方案排完后不再补：方案 ended 时 planGoals 里有该目标但生成任务全被丢弃', async () => {
    // 2 阶段 × 2 周 = 28 天，30 天前开始已结束
    const endedStart = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    const goalId = await insertGoalForPlan('plan-test', 1, endedStart);
    fakeCatalog.usableFor = vi.fn().mockResolvedValue(FAKE_PLAN as never);

    const fakeLlm = {
      llm: {
        invoke: vi.fn().mockResolvedValue({
          content: JSON.stringify([
            { title: '朗读练习', period_start: DAY, start_time: '07:00', end_time: '07:20',
              estimated_duration_min: 20, parent_id: goalId, practice: 's1-read', level: 4 },
          ]),
        }),
      },
    };
    const svc = new BatchComputeService(
      ds!.getRepository(User), ds!.getRepository(Task), ds!.getRepository(BatchComputeLog),
      fakeLlm as never, testAnalytics(), fakeCatalog as never,
    );
    const user = await ds!.getRepository(User).findOneByOrFail({ id: g4UserId });
    await svc.runForUser(user);

    const created = (await ds!.query(
      'SELECT count(*)::int AS n FROM tasks WHERE user_id = $1 AND level = 4 AND source = 3',
      [g4UserId],
    ))[0].n;
    expect(created).toBe(0);
  });

  it('从第二阶段起步：startStage=2，窗口内第一个方案周属于第二阶段', async () => {
    // 窗口起点（DAY）开始，stage2 应该是第一周
    const goalId = await insertGoalForPlan('plan-test', 2, DAY);
    fakeCatalog.usableFor = vi.fn().mockResolvedValue(FAKE_PLAN as never);

    // LLM 为第一阶段练习（s1-read）生成任务 → 应被丢弃（不属于第二阶段）
    // LLM 为第二阶段练习（s2-speak）生成任务 → 应写入
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const fakeLlm = {
      llm: {
        invoke: vi.fn().mockResolvedValue({
          content: JSON.stringify([
            { title: '朗读练习', period_start: DAY, start_time: '07:00', end_time: '07:20',
              estimated_duration_min: 20, parent_id: goalId, practice: 's1-read', level: 4 },
            { title: '演讲练习', period_start: tomorrow, start_time: '07:00', end_time: '07:30',
              estimated_duration_min: 30, parent_id: goalId, practice: 's2-speak', level: 4 },
          ]),
        }),
      },
    };
    const svc = new BatchComputeService(
      ds!.getRepository(User), ds!.getRepository(Task), ds!.getRepository(BatchComputeLog),
      fakeLlm as never, testAnalytics(), fakeCatalog as never,
    );
    const user = await ds!.getRepository(User).findOneByOrFail({ id: g4UserId });
    await svc.runForUser(user);

    const writtenPractices = (await ds!.query(
      `SELECT plan_practice FROM tasks WHERE user_id = $1 AND level = 4 AND source = 3`,
      [g4UserId],
    )).map((r: { plan_practice: string }) => r.plan_practice);

    expect(writtenPractices).not.toContain('s1-read');
    expect(writtenPractices).toContain('s2-speak');
  });

  // ── R3: 方案周跨窗口起点 ──────────────────────────────────────────────────────

  it('方案周跨窗口起点：窗口前的已建练习计入每周次数上限', async () => {
    const windowStart = todayCN('Asia/Shanghai');
    const startedOnMs = Date.UTC(
      +windowStart.slice(0, 4),
      +windowStart.slice(5, 7) - 1,
      +windowStart.slice(8, 10) - 3,
    );
    const startedOn = new Date(startedOnMs).toISOString().slice(0, 10);

    const goalId = await insertGoalForPlan('plan-test', 1, startedOn);
    fakeCatalog.usableFor = vi.fn().mockResolvedValue(FAKE_PLAN as never);

    // 3 条 s1-read 在窗口前（startedOn, startedOn+1, startedOn+2），timesPerWeek=3 → 本周已满
    await insertPlanSubtask(goalId, startedOn, 's1-read');
    await insertPlanSubtask(goalId, new Date(startedOnMs + 86400000).toISOString().slice(0, 10), 's1-read');
    await insertPlanSubtask(goalId, new Date(startedOnMs + 2 * 86400000).toISOString().slice(0, 10), 's1-read');

    // 模型为 windowStart+1 生成一条 s1-read（仍在方案第 1 周）
    const wsPlus1 = new Date(Date.UTC(
      +windowStart.slice(0, 4),
      +windowStart.slice(5, 7) - 1,
      +windowStart.slice(8, 10) + 1,
    )).toISOString().slice(0, 10);

    const lines: string[] = [];
    vi.spyOn(Logger.prototype, 'log').mockImplementation((msg: unknown) => void lines.push(String(msg)));

    const fakeLlm = {
      llm: {
        invoke: vi.fn().mockResolvedValue({
          content: JSON.stringify([
            { title: '朗读', period_start: wsPlus1, start_time: '07:00', end_time: '07:20',
              estimated_duration_min: 20, parent_id: goalId, practice: 's1-read', level: 4 },
          ]),
        }),
      },
    };
    const svc = new BatchComputeService(
      ds!.getRepository(User), ds!.getRepository(Task), ds!.getRepository(BatchComputeLog),
      fakeLlm as never, testAnalytics(), fakeCatalog as never,
    );
    const user = await ds!.getRepository(User).findOneByOrFail({ id: g4UserId });
    await svc.runForUser(user);

    expect((await writtenRows()).length).toBe(0);
    expect(lines.some((l) => l.includes('不符合方案') && l.includes('1 个'))).toBe(true);
  });

  // ── R4: 普通目标 / 方案已卸载 ────────────────────────────────────────────────

  it('普通目标（方案已卸载）：写入时 plan_practice 为 null，描述不含 "来源："', async () => {
    // fakeCatalog.usableFor resolves null by default → goal not in planGoals
    const goalId = await insertGoalForPlan('plan-test', 1, DAY);

    const fakeLlm = {
      llm: {
        invoke: vi.fn().mockResolvedValue({
          content: JSON.stringify([
            { title: '自定义标题', period_start: DAY, start_time: '07:00', end_time: '07:20',
              estimated_duration_min: 20, parent_id: goalId, practice: 's1-read', level: 4 },
          ]),
        }),
      },
    };
    const svc = new BatchComputeService(
      ds!.getRepository(User), ds!.getRepository(Task), ds!.getRepository(BatchComputeLog),
      fakeLlm as never, testAnalytics(), fakeCatalog as never,
    );
    const user = await ds!.getRepository(User).findOneByOrFail({ id: g4UserId });
    await svc.runForUser(user);

    const rows = await writtenRows();
    expect(rows).toHaveLength(1);
    const row = rows[0] as { plan_practice: string | null; title: string; description: string | null };
    expect(row.title).toBe('自定义标题');
    expect(row.plan_practice).toBeNull();
    expect(row.description == null || !row.description.includes('来源：')).toBe(true);
  });
});

describe.skipIf(!ds)('夜间排期：重排逾期未完成的任务', () => {
  // 北京时间 2026-12-23 02:00 = UTC 2026-12-22 18:00
  const NIGHT = new Date('2026-12-22T18:00:00.000Z');
  const TODAY = '2026-12-23';
  const D22 = '2026-12-22';
  const D24 = '2026-12-24';

  let taskRepo: Repository<Task>;
  let userId: string;
  let llmInvoke: ReturnType<typeof vi.fn>;
  let service: BatchComputeService;

  const insertUser = async (_who: string) =>
    String((await ds!.query(`INSERT INTO users (nickname) VALUES (NULL) RETURNING id`))[0].id);
  const insertTask = async (owner: string, over: Record<string, unknown> = {}) => {
    const t = {
      level: 4, title: '读书', date: D22, start: '18:00', end: '19:00', source: 1, status: 1,
      minutes: 60, practice: null, parent: null, description: null, ...over,
    };
    return String(
      (
        await ds!.query(
          `INSERT INTO tasks (user_id, level, title, period_start, period_end, start_time, end_time, source, status,
                              estimated_duration_min, plan_practice, parent_id, description)
           VALUES ($1, $2, $3, $4, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
          [owner, t.level, t.title, t.date, t.start, t.end, t.source, t.status, t.minutes, t.practice, t.parent, t.description],
        )
      )[0].id,
    );
  };
  const snap = async (id: string) =>
    (
      await ds!.query(
        `SELECT title, period_start::text AS date, period_end::text AS date_end,
                to_char(start_time, 'HH24:MI') AS start, to_char(end_time, 'HH24:MI') AS "end",
                status, source, parent_id, description, estimated_duration_min AS minutes,
                original_date::text AS original, postpone_count AS postponed
         FROM tasks WHERE id = $1`,
        [id],
      )
    )[0];
  const count = async (owner: string) =>
    (await ds!.query('SELECT count(*)::int AS n FROM tasks WHERE user_id = $1 AND level = 4', [owner]))[0].n;
  const lastLog = async () =>
    (await ds!.query('SELECT status, tasks_created, tasks_updated FROM batch_compute_logs ORDER BY id DESC LIMIT 1'))[0];
  const run = async () => service.runForUser(await ds!.getRepository(User).findOneByOrFail({ id: userId }));

  beforeEach(async () => {
    vi.restoreAllMocks();
    await ds!.query('TRUNCATE batch_compute_logs, tasks, users RESTART IDENTITY CASCADE');
    userId = await insertUser('a@example.com');
    taskRepo = ds!.getRepository(Task);
    llmInvoke = vi.fn(async () => ({ content: '[]' }));
    service = new BatchComputeService(ds!.getRepository(User), taskRepo, ds!.getRepository(BatchComputeLog), { llm: { invoke: llmInvoke } } as never, testAnalytics());
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NIGHT);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('昨天未完成的手动任务原地挪到今天同一钟点，其余字段不变，不新建任务', async () => {
    const goal = await insertTask(userId, { level: 3, title: '周目标', start: null, end: null, minutes: null });
    const id = await insertTask(userId, { parent: goal, description: '第三章', minutes: 45 });
    const before = await snap(id);
    const total = await count(userId);

    await run();

    expect(await snap(id)).toEqual({ ...before, title: '[2026-12-22未完成]读书', date: TODAY, date_end: TODAY, original: D22, postponed: 1 });
    expect(await count(userId)).toBe(total);
  });

  it('今天起 7 天每天同一钟点都已有任务时，落在今天、清掉钟点、保留预估时长', async () => {
    const id = await insertTask(userId, { start: '21:00', end: '22:00', minutes: 60 });
    for (let i = 0; i < 7; i++) {
      await insertTask(userId, { title: `占位${i}`, date: addDays(TODAY, i), start: '21:00', end: '22:00', status: 2 });
    }

    await run();

    expect(await snap(id)).toMatchObject({ title: '[2026-12-22未完成]读书', date: TODAY, date_end: TODAY, start: null, end: null, minutes: 60 });
  });

  it('英文用户的前缀是英文', async () => {
    await ds!.query(`UPDATE users SET language = 'en' WHERE id = $1`, [userId]);
    const id = await insertTask(userId, { title: 'Reading' });

    await run();

    expect((await snap(id)).title).toBe('[2026-12-22 not done]Reading');
  });

  it('只处理本人的任务：别的用户同一钟点的任务不算占用，也不被改动', async () => {
    const other = await insertUser('b@example.com');
    const otherToday = await insertTask(other, { title: '别人今天的', date: TODAY });
    const otherOverdue = await insertTask(other, { title: '别人逾期的' });
    const mine = await insertTask(userId, {});
    const otherBefore = [await snap(otherToday), await snap(otherOverdue)];

    await run();

    expect((await snap(mine)).date).toBe(TODAY);
    expect([await snap(otherToday), await snap(otherOverdue)]).toEqual(otherBefore);
  });

  it('某条挪动失败不影响同一用户的其他任务和日志状态，并记下用户和原因', async () => {
    const a = await insertTask(userId, { title: 'A', start: '08:00', end: '09:00' });
    const b = await insertTask(userId, { title: 'B', start: '10:00', end: '11:00' });
    const c = await insertTask(userId, { title: 'C', start: '12:00', end: '13:00' });
    const realUpdate = taskRepo.update.bind(taskRepo);
    vi.spyOn(taskRepo, 'update').mockImplementation((async (criteria: { id: string }, set: never) => {
      if (criteria.id === b) throw new Error('boom');
      return realUpdate(criteria as never, set);
    }) as never);
    const errors: string[] = [];
    vi.spyOn(Logger.prototype, 'error').mockImplementation((msg: unknown) => void errors.push(String(msg)));

    await run();

    expect((await snap(a)).date).toBe(TODAY);
    expect(await snap(b)).toMatchObject({ date: D22, title: 'B' });
    expect((await snap(c)).date).toBe(TODAY);
    expect(await lastLog()).toEqual({ status: 1, tasks_created: 0, tasks_updated: 2 });
    expect(errors.some((l) => l.includes(`用户 ${userId}`) && l.includes(`挪动逾期任务 ${b} 失败`) && l.includes('boom'))).toBe(true);
  });

  it('读完之后任务被用户勾成已完成时，不被覆盖，也不计入挪动条数', async () => {
    const id = await insertTask(userId, {});
    const realUpdate = taskRepo.update.bind(taskRepo);
    vi.spyOn(taskRepo, 'update').mockImplementation((async (criteria: never, set: never) => {
      await ds!.query('UPDATE tasks SET status = 2 WHERE id = $1', [id]);
      return realUpdate(criteria, set);
    }) as never);

    await run();

    expect(await snap(id)).toMatchObject({ status: 2, date: D22, title: '读书' });
    expect((await lastLog()).tasks_updated).toBe(0);
  });

  it('没有年月周目标的用户同样被挪动，不调用模型，日志记下挪动条数', async () => {
    await insertTask(userId, { title: 'A', start: '08:00', end: '09:00' });
    await insertTask(userId, { title: 'B', date: '2026-12-21', start: '08:00', end: '09:00' });

    await run();

    expect(llmInvoke).not.toHaveBeenCalled();
    expect(await lastLog()).toEqual({ status: 1, tasks_created: 0, tasks_updated: 2 });
  });

  it('没有逾期任务时什么都不改，tasks_updated 为 0', async () => {
    const today = await insertTask(userId, { title: '今天的', date: TODAY });
    const before = await snap(today);

    await run();

    expect(await snap(today)).toEqual(before);
    expect(await lastLog()).toEqual({ status: 1, tasks_created: 0, tasks_updated: 0 });
  });

  it('模型调用失败时逾期任务照常挪动，日志 status 为 2', async () => {
    await insertTask(userId, { level: 2, title: '月目标', date: TODAY, start: null, end: null, minutes: null });
    const id = await insertTask(userId, {});
    llmInvoke.mockRejectedValue(new Error('模型超时'));

    await run();

    expect((await snap(id)).date).toBe(TODAY);
    expect(await lastLog()).toEqual({ status: 2, tasks_created: 0, tasks_updated: 1 });
  });

  it('补排和挪动同一晚发生：tasks_created 和 tasks_updated 各记各的', async () => {
    await insertTask(userId, { level: 2, title: '月目标', date: TODAY, start: null, end: null, minutes: null });
    const id = await insertTask(userId, {});
    llmInvoke.mockResolvedValue({
      content: JSON.stringify([{ title: '晨读', period_start: D24, start_time: '07:00', end_time: '08:00', estimated_duration_min: 60, level: 4 }]),
    });

    await run();

    expect((await snap(id)).date).toBe(TODAY);
    expect(await lastLog()).toEqual({ status: 1, tasks_created: 1, tasks_updated: 1 });
  });

  it('已完成、已取消、今天及以后、早于回看范围、带练习代号的任务都不动', async () => {
    const ids = [
      await insertTask(userId, { title: '已完成', status: 2 }),
      await insertTask(userId, { title: '已取消', status: 3 }),
      await insertTask(userId, { title: '今天的', date: TODAY }),
      await insertTask(userId, { title: '以后的', date: D24 }),
      await insertTask(userId, { title: '太早的', date: '2026-12-15' }),
      await insertTask(userId, { title: '方案练习', practice: 's1-read' }),
    ];
    const before = await Promise.all(ids.map(snap));

    await run();

    expect(await Promise.all(ids.map(snap))).toEqual(before);
    expect((await lastLog()).tasks_updated).toBe(0);
  });

  it('挪入已有夜间排期任务的日子：当天已有任务不变，只多出被挪入的这一条', async () => {
    const existing = await insertTask(userId, { title: '健身', date: TODAY, start: '07:00', end: '08:00', source: 3 });
    const before = await snap(existing);
    const id = await insertTask(userId, {});

    await run();

    expect(await snap(existing)).toEqual(before);
    expect((await snap(id)).date).toBe(TODAY);
    expect((await ds!.query('SELECT count(*)::int AS n FROM tasks WHERE user_id = $1 AND period_start = $2', [userId, TODAY]))[0].n).toBe(2);
  });

  it('同一天连续运行两次：第二次不再改动，标题不叠加前缀', async () => {
    const id = await insertTask(userId, {});

    await run();
    const afterFirst = await snap(id);
    await run();

    expect(await snap(id)).toEqual(afterFirst);
    expect((await lastLog()).tasks_updated).toBe(0);
  });

  it('再次逾期：挪过去仍未完成，第二天再挪，前缀和初定日期保留最初的日期，延期次数为 2', async () => {
    const id = await insertTask(userId, {});
    await run();
    expect(await snap(id)).toMatchObject({ date: TODAY, title: '[2026-12-22未完成]读书' });

    vi.setSystemTime(new Date('2026-12-23T18:00:00.000Z')); // 北京时间 2026-12-24 02:00
    await run();

    expect(await snap(id)).toMatchObject({ date: D24, title: '[2026-12-22未完成]读书', original: D22, postponed: 2 });
    expect((await lastLog()).tasks_updated).toBe(1);
  });

  it.each([
    [3, 0, '夜间排期任务（source=3）挪入后，落点那天被视为已排好，模型不再补'],
    [1, 1, '手动任务（source=1）挪入后，落点那天仍被补'],
  ])('source=%i 的逾期任务挪入此前空着的日子后，下一晚模型生成的任务被写入 %i 条（%s）', async (source, created) => {
    await insertTask(userId, { level: 3, title: '周目标', date: TODAY, start: null, end: null, minutes: null });
    await insertTask(userId, { title: '会议', date: TODAY, start: '18:00', end: '19:00', status: 2 });
    const id = await insertTask(userId, { source });

    await run();
    expect((await snap(id)).date).toBe(D24);

    vi.setSystemTime(new Date('2026-12-23T18:00:00.000Z')); // 北京时间 2026-12-24 02:00
    llmInvoke.mockResolvedValue({
      content: JSON.stringify([{ title: '晨读', period_start: D24, start_time: '07:00', end_time: '08:00', estimated_duration_min: 60, level: 4 }]),
    });
    await run();

    expect((await lastLog()).tasks_created).toBe(created);
  });
});

afterAll(async () => {
  await destroyTestDataSource(ds);
});
