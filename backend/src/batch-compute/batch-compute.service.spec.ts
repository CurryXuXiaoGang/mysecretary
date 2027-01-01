import { describe, it, expect, afterAll, afterEach, beforeEach, vi } from 'vitest';
import { DataSource, Repository } from 'typeorm';
import { Logger } from '@nestjs/common';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { User } from '../users/entities/user.entity';
import { Task } from '../tasks/entities/task.entity';
import { BatchComputeLog } from './entities/batch-compute-log.entity';
import { BatchComputeService } from './batch-compute.service';
import { addDays } from '../common/clock.util';
import { todayCN } from '../common/date.util';
import { testAnalytics } from '../analytics/testing/analytics-stub';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([User, Task, BatchComputeLog]);

// 这里的用户都没有照计划排的目标，最后四个（查插件、接着排）用不到；那部分在 plan-continue.spec.ts
const serviceWith = (invoke: unknown) =>
  new BatchComputeService(ds!.getRepository(User), ds!.getRepository(Task), ds!.getRepository(BatchComputeLog), { llm: { invoke } } as never, testAnalytics(), null, null, null, null);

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
    service = serviceWith(async () => ({ content: JSON.stringify(llmOutput) }));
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

  it('预计几分钟：是数字照存；写成文字的、没写的存空，任务照样在', async () => {
    await insertGoal();
    llmOutput = [gen('晨读', '07:00', '08:00'), { ...gen('健身', '14:00', '15:00'), estimated_duration_min: '60' }, { ...gen('写作', '20:00', '21:00'), estimated_duration_min: undefined }];

    await run();

    expect((await rows()).map((t: { title: string; estimated_duration_min: number | null }) => [t.title, t.estimated_duration_min])).toEqual([['晨读', 60], ['健身', null], ['写作', null]]);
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

  it.each([
    ['只有练习的日子还能排别的', '20:00', '21:00', ['跪姿俯卧撑', '读书']],
    ['压在练习上的不写', '19:00', '20:00', ['跪姿俯卧撑']],
  ])('%s', async (_, start, end, titles) => {
    await insertGoal();
    const practice = await insertTask(userId, { title: '跪姿俯卧撑', start: '19:30', end: '19:50', source: 3 });
    await ds!.query(`UPDATE tasks SET plan_practice = 's1p1' WHERE id = $1`, [practice]);
    llmOutput = [gen('读书', start, end)];

    await run();

    expect(await titlesOn(DAY)).toEqual(titles);
  });

  it('同一目标同一天已有子任务的不再排，日志记下丢弃了几个；别的目标不受影响', async () => {
    const goal = await insertGoal();
    const other = await insertGoal();
    const child = await insertTask(userId, { title: '聊天里拆的', start: '06:00', end: '06:20' });
    await ds!.query('UPDATE tasks SET parent_id = $1 WHERE id = $2', [goal, child]);
    llmOutput = [{ ...gen('A 又一条', '07:00', '07:20'), parent_id: goal }, { ...gen('B 的任务', '08:00', '09:00'), parent_id: other }];
    const lines: string[] = [];
    vi.spyOn(Logger.prototype, 'log').mockImplementation((msg: unknown) => void lines.push(String(msg)));

    await run();

    expect(await titlesOn(DAY)).toEqual(['聊天里拆的', 'B 的任务']);
    expect(lines).toEqual([`用户 ${userId}：同一目标同一天已有任务，丢弃 1 个`]);
  });

  const sentToModel = () => {
    const invoke = vi.fn(async (_messages: Array<{ content: string }>) => ({ content: JSON.stringify(llmOutput) }));
    service = serviceWith(invoke);
    return { invoke, titles: () => [...invoke.mock.calls[0][0][1].content.split('已有日程安排')[0].matchAll(/"title": "(.*)"/g)].map((m) => m[1]) };
  };
  const goalWith = async (title: string, over: { level?: number; end?: string; autoSplit?: boolean | null } = {}) => {
    const id = await insertTask(userId, { level: over.level ?? 2, title, start: null, end: null });
    await ds!.query('UPDATE tasks SET period_end = COALESCE($1, period_end), auto_split = $2 WHERE id = $3', [over.end ?? null, over.autoSplit ?? null, id]);
    return id;
  };

  it('不拆的和过期的目标不交给模型；季目标、到期日是当天的照交', async () => {
    const today = todayCN('Asia/Shanghai');
    await goalWith('不拆', { autoSplit: false });
    await goalWith('过期', { end: addDays(today, -1) });
    await goalWith('今天到期', { end: today });
    await goalWith('季目标', { level: 5, autoSplit: true });
    await goalWith('老目标');
    const model = sentToModel();

    await run();

    expect(model.titles()).toEqual(['今天到期', '季目标', '老目标']);
  });

  it('只有不拆和过期的目标：不调模型', async () => {
    await goalWith('不拆', { autoSplit: false });
    await goalWith('过期', { end: addDays(todayCN('Asia/Shanghai'), -1) });
    const model = sentToModel();

    await run();

    expect(model.invoke).not.toHaveBeenCalled();
  });

  it('模型指向没交给它的目标：去掉这个指向，任务照写；指向交给它的保留', async () => {
    const goal = await goalWith('交给它的');
    const unsplit = await goalWith('不拆', { autoSplit: false });
    llmOutput = [
      { ...gen('a', '07:00', '08:00'), parent_id: Number(goal) },
      { ...gen('b', '08:00', '09:00'), parent_id: unsplit },
      { ...gen('c', '09:00', '10:00'), parent_id: 999999 },
      { ...gen('d', '10:00', '11:00'), parent_id: '每周健身' },
    ];

    await run();

    expect((await rows()).map((t: { title: string; parent_id: string | null }) => [t.title, t.parent_id])).toEqual([['a', goal], ['b', null], ['c', null], ['d', null]]);
  });

  it('归到目标的任务也算这个目标当天已有', async () => {
    const goal = await goalWith('减重');
    const linked = await insertTask(userId, { title: '爬山', start: '06:00', end: '06:20' });
    await ds!.query('UPDATE tasks SET goal_id = $1 WHERE id = $2', [goal, linked]);
    llmOutput = [{ ...gen('又一条', '07:00', '07:20'), parent_id: goal }, { ...gen('别的日子', '07:00', '07:20', OTHER_DAY), parent_id: goal }];

    await run();

    expect(await titlesOn(DAY)).toEqual(['爬山']);
    expect(await titlesOn(OTHER_DAY)).toEqual(['别的日子']);
  });

  it('从目标拆出来、后来去掉了原目标的任务，当天不给那个目标再补；又算进第二个目标的两边都算', async () => {
    const goal = await goalWith('每周健身');
    const other = await goalWith('减重');
    const dropped = await insertTask(userId, { title: '健身', start: '06:00', end: '06:20' });
    await ds!.query('UPDATE tasks SET dropped_goal_ids = $1, goal_ids = $2 WHERE id = $3', [[goal], [other], dropped]);
    llmOutput = [
      { ...gen('又一条', '07:00', '07:20'), parent_id: goal },
      { ...gen('也不要', '08:00', '08:20'), parent_id: other },
      { ...gen('别的日子', '07:00', '07:20', OTHER_DAY), parent_id: goal },
    ];

    await run();

    expect(await titlesOn(DAY)).toEqual(['健身']);
    expect(await titlesOn(OTHER_DAY)).toEqual(['别的日子']);
  });

  it('发给模型的内容里没有去掉过的目标', async () => {
    await goalWith('每周健身');
    const task = await insertTask(userId, { title: '爬山', start: '06:00', end: '06:20', source: 1 });
    await ds!.query('UPDATE tasks SET dropped_goal_ids = $1 WHERE id = $2', [['987654321'], task]);
    const model = sentToModel();

    await run();

    const sent = JSON.stringify(model.invoke.mock.calls);
    expect(sent).toContain('爬山');
    expect(sent).not.toContain('987654321');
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

    const svc = serviceWith(async () => ({ content: '[]' }));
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

// 加按周练习之前发出去的原文：没有计划的用户，一个字都不能变
const SYSTEM_TEXT = `你是一个日程排期引擎。根据用户的高层级目标，为未来一个月生成具体的日级别任务安排。

排期规则：
1. 不得覆盖或修改用户手动添加的日级别任务（source=1）
2. 默认不在睡眠时段（23:00:00-07:00:00）安排任务
3. 默认不在工作时段（09:00:00-18:00:00）安排自动任务
4. 合理分配时间，不要在同一天安排过多任务
5. 输出 JSON 数组，每个元素包含: title, period_start(YYYY-MM-DD), start_time(HH:MM), end_time(HH:MM), estimated_duration_min, parent_id(可选), level(固定为4)`;
const USER_TEXT = `高层级目标：
[
  {
    "id": "1",
    "level": 1,
    "title": "学会游泳",
    "periodStart": "2026-12-01",
    "periodEnd": "2027-11-30"
  },
  {
    "id": "2",
    "level": 2,
    "title": "读完两本书",
    "periodStart": "2026-12-01",
    "periodEnd": "2026-12-31"
  }
]

已有日程安排（不得修改）：
[
  {
    "date": "2026-12-23",
    "startTime": "10:00:00",
    "endTime": "11:00:00",
    "title": "周会"
  },
  {
    "date": "2026-12-24",
    "startTime": null,
    "endTime": null,
    "title": "买菜"
  },
  {
    "date": "2026-12-25",
    "startTime": "14:00:00",
    "endTime": "15:00:00",
    "title": "看牙"
  },
  {
    "date": "2027-01-22",
    "startTime": "19:00:00",
    "endTime": "20:30:00",
    "title": "聚餐"
  }
]

请为 2026-12-23 到 2027-01-22 这段时间生成合理的日级别任务安排。仅输出 JSON 数组，不要有其他文字。`;

describe.skipIf(!ds)('夜间排期：没有任何计划的用户，发给模型的两段文字', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await ds!.query('TRUNCATE batch_compute_logs, tasks, users RESTART IDENTITY CASCADE');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-23T02:00:00+08:00'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ['zh', SYSTEM_TEXT],
    ['en', `${SYSTEM_TEXT}\n6. title 字段必须用英文书写（Write every title in English）`],
  ] as const)('%s：逐字不变', async (language, systemText) => {
    const { id } = await ds!.getRepository(User).save({ id: '1', language });
    const task = (level: number, title: string, periodStart: string, periodEnd: string, over: Partial<Task> = {}) =>
      ds!.getRepository(Task).save({ userId: id, level, title, periodStart, periodEnd, source: 1, status: 1, ...over });
    await task(1, '学会游泳', '2026-12-01', '2027-11-30');
    await task(2, '读完两本书', '2026-12-01', '2026-12-31');
    await task(3, '上周的目标', '2026-12-14', '2026-12-20', { status: 2 });
    await task(4, '周会', '2026-12-23', '2026-12-23', { startTime: '10:00', endTime: '11:00' });
    await task(4, '买菜', '2026-12-24', '2026-12-24');
    await task(4, '看牙', '2026-12-25', '2026-12-25', { startTime: '14:00', endTime: '15:00', status: 3 });
    await task(4, '夜里排的阅读', '2026-12-26', '2026-12-26', { startTime: '20:00', endTime: '21:00', source: 3 });
    await task(4, '聚餐', '2027-01-22', '2027-01-22', { startTime: '19:00', endTime: '20:30' });
    await task(4, '窗口以外的', '2027-01-23', '2027-01-23', { startTime: '19:00', endTime: '20:30' });
    const invoke = vi.fn(async (_messages: Array<{ content: unknown }>) => ({ content: '[]' }));

    await serviceWith(invoke).runForUser(await ds!.getRepository(User).findOneByOrFail({ id }));

    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke.mock.calls[0][0].map((message) => message.content)).toEqual([systemText, USER_TEXT]);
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
    service = serviceWith(llmInvoke);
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
    expect(llmInvoke).not.toHaveBeenCalled();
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
    const goal = await insertTask(userId, { level: 3, title: '周目标', date: TODAY, start: null, end: null, minutes: null });
    // 第二晚跑的时候这个周目标还没过期
    await ds!.query('UPDATE tasks SET period_end = $1 WHERE id = $2', ['2026-12-27', goal]);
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
