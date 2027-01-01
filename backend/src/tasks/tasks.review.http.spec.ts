import { describe, it, expect, afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../testing/test-db';
import { setupApp } from '../app.setup';
import { User } from '../users/entities/user.entity';
import { Task } from './entities/task.entity';
import { TaskUndoBatch } from './entities/task-undo-batch.entity';
import { TaskUndoOperation } from './entities/task-undo-operation.entity';
import { TaskUndoService } from './task-undo.service';
import { TasksController } from './tasks.controller';
import { TasksService } from './tasks.service';
import { seedTask, seedUser, taskRow } from './testing/task-seeds';
import { testGuardProvider, tokenFor } from '../testing/session';
import { analyticsOff } from '../analytics/testing/analytics-stub';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([User, Task, TaskUndoBatch, TaskUndoOperation]);

describe.skipIf(!ds)('GET /tasks/review（真实登录守卫，线上同款 HTTP 配置）', () => {
  let app: NestExpressApplication;
  let baseUrl: string;
  let user: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [TasksController],
      providers: [
        TasksService,
        analyticsOff(),
        TaskUndoService,
        { provide: DataSource, useValue: ds },
        { provide: getRepositoryToken(Task), useValue: ds!.getRepository(Task) },
        testGuardProvider(ds!),
      ],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    setupApp(app);
    await app.listen(0);
    baseUrl = await app.getUrl();
  });
  afterAll(async () => {
    await app?.close();
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    await ds!.query('TRUNCATE task_undo_operations, task_undo_batches, tasks, users RESTART IDENTITY CASCADE');
    user = await seedUser(ds!);
    vi.useFakeTimers({ toFake: ['Date'] });
    at('2026-12-27T04:00:00.000Z'); // 北京时间 2026-12-27 12:00
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const at = (time: string) => vi.setSystemTime(new Date(time));
  const on = (date: string, over: Record<string, unknown> = {}) => ({ period_start: date, period_end: date, ...over });
  const get = async (query: object, headers: Record<string, string> = {}) =>
    request(baseUrl)
      .get('/api/tasks/review')
      .query(query)
      .set({ Authorization: `Bearer ${tokenFor(user)}`, ...headers });
  const review = async (period?: string, headers: Record<string, string> = {}) => get(period === undefined ? {} : { period }, headers);

  it('不带月份：取当月，返回总数、各时段和延期最多的任务，不改任务', async () => {
    await seedTask(ds!, user, on('2026-12-20', { status: 2 }));
    const late = await seedTask(ds!, user, on('2026-12-27', { title: '[2026-12-25未完成]跑步', start_time: '20:00', end_time: '21:00' }));
    await ds!.query(`UPDATE tasks SET original_date = '2026-12-25', postpone_count = 2 WHERE id = $1`, [late.id]);
    const before = await taskRow(ds!, late.id);

    const res = await review();

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      view: 'month',
      period: '2026-12',
      start: '2026-12-01',
      end: '2026-12-31',
      previous: null,
      next: null,
      planned: 2,
      done: 1,
      percent: 50,
      periods: [
        { period: 'morning', planned: 1, done: 1, percent: 100 },
        { period: 'evening', planned: 1, done: 0, percent: 0 },
      ],
      postponed: [{ id: String(late.id), title: '跑步', date: '2026-12-25', postponeCount: 2, done: false }],
      goals: [],
      goalCounts: { total: 0, achieved: 0, unconfirmed: 0 },
      overdueGoals: [],
      overdueCount: 0,
      laterGoals: [],
      laterCount: 0,
      current: true,
      future: false,
      goalTree: { level: 2, goals: [], total: 0, achieved: 0, unconfirmed: 0, standalone: [], standaloneTotal: 0 },
    });
    expect(await taskRow(ds!, late.id)).toEqual(before);
  });

  it('当月按用户时区算', async () => {
    at('2026-12-31T17:00:00.000Z'); // 北京时间已经是 2027-01-01，洛杉矶还是 2026-12-31
    expect((await review()).body.period).toBe('2027-01');

    await ds!.query(`UPDATE users SET timezone = 'America/Los_Angeles' WHERE id = $1`, [user]);
    expect((await review()).body.period).toBe('2026-12');
  });

  it('挪到下个月的任务仍算在原来的月，打了勾以后那个月的打勾数加 1', async () => {
    at('2027-01-03T04:00:00.000Z');
    const moved = await seedTask(ds!, user, on('2027-01-02'));
    await ds!.query(`UPDATE tasks SET original_date = '2026-12-30', postpone_count = 1 WHERE id = $1`, [moved.id]);

    expect((await review('2026-12')).body).toMatchObject({ planned: 1, done: 0 });
    expect((await review('2027-01')).body).toMatchObject({ planned: 0, done: 0, percent: null, periods: [], postponed: [] });

    await app.get(TasksService).setDailyTaskCompletion(String(moved.id), user, true);
    expect((await review('2026-12')).body).toMatchObject({ planned: 1, done: 1 });
  });

  it('已取消的任务、上级目标、别的月份和别人的任务都不计入', async () => {
    const other = await seedUser(ds!);
    await seedTask(ds!, user, on('2026-12-01'));
    await seedTask(ds!, user, on('2026-12-20', { status: 3 }));
    await seedTask(ds!, user, { level: 2, period_start: '2026-12-01', period_end: '2026-12-31', start_time: null, end_time: null, status: 2 });
    await seedTask(ds!, user, on('2026-11-30'));
    await seedTask(ds!, user, on('2027-01-01', { status: 2 }));
    await seedTask(ds!, other, on('2026-12-20', { status: 2 }));

    expect((await review()).body).toMatchObject({ planned: 1, done: 0 });
  });

  it('能翻到哪个月：往前到最早有任务的月，往后到当月；中间空着的月也能翻', async () => {
    await seedTask(ds!, user, on('2026-10-05'));
    await seedTask(ds!, user, on('2026-09-05', { status: 3 }));
    const pages = async (month: string) => {
      const { previous, next } = (await review(month)).body;
      return [previous, next];
    };

    expect(await pages('2026-12')).toEqual(['2026-11', null]);
    expect(await pages('2026-11')).toEqual(['2026-10', '2026-12']);
    expect(await pages('2026-10')).toEqual([null, '2026-11']);
  });

  it('最早的任务被挪到后面的月份时，仍能翻到它最初定的月', async () => {
    const moved = await seedTask(ds!, user, on('2026-12-02'));
    await ds!.query(`UPDATE tasks SET original_date = '2026-11-29', postpone_count = 1 WHERE id = $1`, [moved.id]);

    expect((await review('2026-12')).body.previous).toBe('2026-11');
  });

  it.each(['2026-13', '2026-1', '2026-00', '0000-01', '2026W54', '2025W53', '2026-Q5', 'abc', ''])('时间段写成 %j：400，原因用用户的语言', async (month) => {
    const zh = await review(month);
    const en = await review(month, { 'Accept-Language': 'en' });

    expect([zh.status, zh.body.message]).toEqual([400, '时间段写错了']);
    expect([en.status, en.body.message]).toEqual([400, 'Invalid time period.']);
  });

  it('同一个时间段写了两次：400，不报 500', async () => {
    const res = await request(baseUrl).get('/api/tasks/review?period=2026-12&period=2026-11').set('Authorization', `Bearer ${tokenFor(user)}`);
    expect(res.status).toBe(400);
  });

  const goal = (level: number, start: string, end: string, over: Record<string, unknown> = {}) => ({
    level,
    period_start: start,
    period_end: end,
    start_time: null,
    end_time: null,
    ...over,
  });
  const titles = (body: { goals: Array<{ title: string }> }) => body.goals.map((g) => g.title);

  it('列出这个月到期的月目标，不列比月大的、跨到下一年 1 月的周目标，也不列已取消的和别人的', async () => {
    const other = await seedUser(ds!);
    const month = await seedTask(ds!, user, goal(2, '2026-12-01', '2026-12-31', { title: '读书' }));
    await seedTask(ds!, user, goal(1, '2026-01-01', '2026-12-31', { title: '攒钱' }));
    await seedTask(ds!, user, goal(3, '2026-12-28', '2027-01-03', { title: '跨年周' }));
    await seedTask(ds!, user, goal(2, '2026-11-01', '2026-11-30', { title: '上个月的' }));
    await seedTask(ds!, user, goal(2, '2026-12-01', '2026-12-31', { title: '不做了', status: 3 }));
    await seedTask(ds!, other, goal(2, '2026-12-01', '2026-12-31', { title: '别人的' }));

    const { body } = await review('2026-12');

    expect(titles(body)).toEqual(['读书']);
    expect(body.goals[0]).toEqual({
      id: String(month.id),
      title: '读书',
      level: 2,
      periodStart: '2026-12-01',
      periodEnd: '2026-12-31',
      outcome: 'ongoing',
      note: null,
      split: true,
      practices: 0,
    });
    expect(body.goalCounts).toEqual({ total: 1, achieved: 0, unconfirmed: 0 });
    expect(titles((await review('2026')).body)).toEqual(['攒钱', '上个月的', '读书']);
  });

  it('到期的月份以当月 1 日和下月 1 日为界：1 日到期的归这个月，不归上个月', async () => {
    at('2027-01-05T04:00:00.000Z');
    for (const date of ['2026-11-30', '2026-12-01', '2026-12-31', '2027-01-01']) {
      await seedTask(ds!, user, goal(3, date, date, { title: date }));
    }

    expect(titles((await review('2026-11')).body)).toEqual(['2026-11-30']);
    expect(titles((await review('2026-12')).body)).toEqual(['2026-12-01', '2026-12-31']);
    expect(titles((await review('2027-01')).body)).toEqual(['2027-01-01']);
  });

  it('年、季、月、周依次排，同一层级到期早的在前', async () => {
    await seedTask(ds!, user, goal(3, '2026-12-14', '2026-12-20', { title: '周晚' }));
    await seedTask(ds!, user, goal(2, '2026-12-01', '2026-12-31', { title: '月晚' }));
    await seedTask(ds!, user, goal(3, '2026-12-01', '2026-12-06', { title: '周早' }));
    await seedTask(ds!, user, goal(1, '2026-01-01', '2026-12-31', { title: '年' }));
    await seedTask(ds!, user, goal(5, '2026-10-01', '2026-12-31', { title: '季' }));
    await seedTask(ds!, user, goal(2, '2026-12-01', '2026-12-15', { title: '月早' }));

    expect(titles((await review('2026')).body)).toEqual(['年', '季', '月早', '月晚', '周早', '周晚']);
  });

  it('四种结果：没做到的带原因，还没确认的不算没做到，其余原因为空', async () => {
    await seedTask(ds!, user, goal(2, '2026-12-01', '2026-12-10', { status: 2 }));
    const missed = await seedTask(ds!, user, goal(2, '2026-12-01', '2026-12-15', { status: 4 }));
    await ds!.query(`UPDATE tasks SET outcome_note = '加班太多' WHERE id = $1`, [missed.id]);
    await seedTask(ds!, user, goal(2, '2026-12-01', '2026-12-20'));
    await seedTask(ds!, user, goal(2, '2026-12-01', '2026-12-31'));

    const { body } = await review('2026-12');

    expect(body.goals.map((g: { outcome: string; note: string | null }) => [g.outcome, g.note])).toEqual([
      ['achieved', null],
      ['missed', '加班太多'],
      ['unconfirmed', null],
      ['ongoing', null],
    ]);
    expect(body.goalCounts).toEqual({ total: 4, achieved: 1, unconfirmed: 1 });
  });

  it('到期没到期按用户时区的今天算', async () => {
    at('2026-12-27T17:00:00.000Z'); // 北京时间已经是 12-28，洛杉矶还是 12-27
    await seedTask(ds!, user, goal(3, '2026-12-21', '2026-12-27'));

    expect((await review('2026-12')).body.goals[0].outcome).toBe('unconfirmed');

    await ds!.query(`UPDATE users SET timezone = 'America/Los_Angeles' WHERE id = $1`, [user]);
    expect((await review('2026-12')).body.goals[0].outcome).toBe('ongoing');
  });

  it('目标不计入总数和各时段', async () => {
    await seedTask(ds!, user, goal(3, '2026-12-14', '2026-12-20', { status: 2 }));

    expect((await review('2026-12')).body).toMatchObject({ planned: 0, done: 0, percent: null, periods: [], postponed: [] });
  });

  it('只有目标没有日级任务：也能翻回目标到期的月份，已取消的目标不算', async () => {
    await seedTask(ds!, user, goal(2, '2026-10-01', '2026-10-31'));
    await seedTask(ds!, user, goal(2, '2026-09-01', '2026-09-30', { status: 3 }));

    expect((await review('2026-11')).body.previous).toBe('2026-10');
    expect((await review('2026-10')).body.previous).toBeNull();
  });

  const later = (body: { laterGoals: Array<{ title: string }> }) => body.laterGoals.map((g) => g.title);
  const overdue = (body: { overdueGoals: Array<{ title: string }> }) => body.overdueGoals.map((g) => g.title);

  it.each([
    ['week', '2026W53', '2026-12-28', '2027-01-03', '2026W52'],
    ['month', '2026-12', '2026-12-01', '2026-12-31', '2026-11'],
    ['quarter', '2026-Q4', '2026-10-01', '2026-12-31', '2026-Q3'],
    ['year', '2026', '2026-01-01', '2026-12-31', '2025'],
  ])('只带 view=%s：那种视图的当前这一期', async (view, period, start, end, previous) => {
    at('2026-12-31T04:00:00.000Z');
    await seedTask(ds!, user, on('2025-06-01'));

    expect((await get({ view })).body).toMatchObject({ view, period, start, end, previous, next: null });
  });

  it('带 period 时视图由编号决定；view 一致可以带，不一致、不认识都是 400', async () => {
    expect((await get({ view: 'quarter', period: '2026-Q3' })).body).toMatchObject({ view: 'quarter', period: '2026-Q3', next: '2026-Q4' });
    expect((await review('2026W51')).body).toMatchObject({ view: 'week', next: '2026W52' });
    for (const query of [{ view: 'week', period: '2026-12' }, { view: 'day' }, { view: '' }, { view: ['week', 'week'] }]) {
      const res = await get(query);
      expect([res.status, res.body.message]).toEqual([400, '时间段写错了']);
    }
  });

  it('跨年的周：起止跨两年，两边的任务都计入', async () => {
    at('2027-01-05T04:00:00.000Z');
    for (const date of ['2026-12-27', '2026-12-28', '2027-01-03', '2027-01-04']) await seedTask(ds!, user, on(date));

    expect((await review('2026W53')).body).toMatchObject({ start: '2026-12-28', end: '2027-01-03', planned: 2, previous: '2026W52', next: '2027W01' });
    expect((await review('2027W01')).body).toMatchObject({ planned: 1, next: null });
  });

  it('按季看：计入整季的任务；按年看计入整年的', async () => {
    at('2026-12-31T04:00:00.000Z');
    for (const date of ['2026-09-30', '2026-10-01', '2026-12-30']) await seedTask(ds!, user, on(date));

    expect((await get({ view: 'quarter' })).body).toMatchObject({ period: '2026-Q4', planned: 2, previous: '2026-Q3', next: null });
    expect((await get({ view: 'year' })).body).toMatchObject({ planned: 3, previous: null });
  });

  it('各视图只列不比它大的目标；跨月、跨年的周按周日归', async () => {
    for (const [level, title] of [[1, '年'], [5, '季'], [2, '月']] as const) await seedTask(ds!, user, goal(level, '2026-12-01', '2026-12-31', { title }));
    await seedTask(ds!, user, goal(3, '2026-12-21', '2026-12-27', { title: '周' }));
    await seedTask(ds!, user, goal(3, '2026-12-28', '2027-01-03', { title: '跨年周' }));

    expect(titles((await review('2026W52')).body)).toEqual(['周']);
    expect(titles((await review('2026-12')).body)).toEqual(['月', '周']);
    expect(titles((await review('2026-Q4')).body)).toEqual(['季', '月', '周']);
    expect(titles((await review('2026')).body)).toEqual(['年', '季', '月', '周']);
    expect(titles((await review('2026W53')).body)).toEqual(['跨年周']);
  });

  it('更早只有比这种视图大的目标：不能往前翻', async () => {
    await seedTask(ds!, user, goal(1, '2025-01-01', '2025-12-31'));

    expect((await review('2026-12')).body.previous).toBeNull();
    expect((await review('2026')).body.previous).toBe('2025');
  });

  it('之前到期、以后到期：只列和切换同级的；之前的只要没结果的，以后的不要取消的；别人的不列', async () => {
    const other = await seedUser(ds!);
    for (const [level, label] of [[1, '年'], [5, '季'], [2, '月'], [3, '周']] as const) {
      await seedTask(ds!, user, goal(level, '2025-01-01', '2025-06-30', { title: `过期${label}` }));
      await seedTask(ds!, user, goal(level, '2025-01-01', '2025-06-30', { title: `达成了${label}`, status: 2 }));
      await seedTask(ds!, user, goal(level, '2025-01-01', '2025-06-30', { title: `没做到${label}`, status: 4 }));
      await seedTask(ds!, user, goal(level, '2025-01-01', '2025-06-30', { title: `取消${label}`, status: 3 }));
      await seedTask(ds!, user, goal(level, '2028-01-01', '2028-01-31', { title: `以后${label}` }));
      await seedTask(ds!, user, goal(level, '2028-02-01', '2028-02-28', { title: `提前达成${label}`, status: 2 }));
      await seedTask(ds!, user, goal(level, '2028-01-01', '2028-01-31', { title: `以后取消${label}`, status: 3 }));
      await seedTask(ds!, other, goal(level, '2025-01-01', '2025-06-30', { title: '别人的' }));
      await seedTask(ds!, other, goal(level, '2028-01-01', '2028-01-31', { title: '别人的' }));
    }

    for (const [view, label] of [['week', '周'], ['month', '月'], ['quarter', '季'], ['year', '年']]) {
      const { body } = await get({ view });
      expect([overdue(body), body.overdueCount]).toEqual([[`过期${label}`], 1]);
      expect([later(body), body.laterCount]).toEqual([[`以后${label}`, `提前达成${label}`], 2]);
      expect(body.goalCounts.total).toBe(0);
    }
    expect((await review('2026-12')).body.overdueGoals[0]).toMatchObject({ title: '过期月', outcome: 'unconfirmed', split: true, practices: 0 });
  });

  it('看以前的周期：两组都是空的', async () => {
    await seedTask(ds!, user, goal(2, '2025-01-01', '2025-01-31'));
    await seedTask(ds!, user, goal(2, '2028-01-01', '2028-01-31'));

    expect((await review('2026-11')).body).toMatchObject({ overdueGoals: [], overdueCount: 0, laterGoals: [], laterCount: 0 });
  });

  it('过了年才标：2027 年按年看，2026 年没标的年目标在之前到期里', async () => {
    at('2027-02-01T04:00:00.000Z');
    await seedTask(ds!, user, goal(1, '2026-01-01', '2026-12-31', { title: '攒钱' }));

    expect(overdue((await get({ view: 'year' })).body)).toEqual(['攒钱']);
  });

  it('以后到期：12-31 按月看，明年 1 月的月目标在里面；超过 20 个只列 20 个，个数按全部算', async () => {
    at('2026-12-31T04:00:00.000Z');
    await seedTask(ds!, user, goal(2, '2027-01-01', '2027-01-31', { title: '开始学游泳' }));
    expect(later((await review('2026-12')).body)).toEqual(['开始学游泳']);

    for (let i = 0; i < 21; i++) {
      await seedTask(ds!, user, goal(2, '2027-02-01', '2027-02-28'));
      await seedTask(ds!, user, goal(2, '2026-11-01', '2026-11-30'));
    }
    const { body } = await review('2026-12');
    expect([body.laterGoals.length, body.laterCount]).toEqual([20, 22]);
    expect([body.overdueGoals.length, body.overdueCount]).toEqual([20, 21]);
    expect(body.laterGoals[0].title).toBe('开始学游泳');
  });

  it('不拆的目标写明；照计划排的给出记没做到会删掉几次练习（按用户时区的钟点）', async () => {
    await seedTask(ds!, user, goal(2, '2026-12-01', '2026-12-30', { title: '不拆' }));
    await ds!.query(`UPDATE tasks SET auto_split = false WHERE title = '不拆'`);
    const planned = await seedTask(ds!, user, goal(2, '2026-12-01', '2026-12-31', { title: '练跑' }));
    await ds!.query(`UPDATE tasks SET plan_schedule = '{}' WHERE id = $1`, [planned.id]);
    const practice = async (date: string, start_time: string, status = 1) => {
      const row = await seedTask(ds!, user, on(date, { parent_id: planned.id, start_time, status }));
      await ds!.query(`UPDATE tasks SET plan_practice = 'run' WHERE id = $1`, [row.id]);
    };
    await practice('2026-12-26', '09:00'); // 过去的
    await practice('2026-12-27', '11:00'); // 今天已经过了钟点
    await practice('2026-12-27', '13:00'); // 上海还没到
    await practice('2026-12-28', '09:00');
    await practice('2026-12-29', '09:00', 2); // 打过勾
    await seedTask(ds!, user, on('2026-12-28', { parent_id: planned.id })); // 不是练习

    const counts = async () => (await review('2026-12')).body.goals.map((g: { title: string; split: boolean; practices: number }) => [g.title, g.split, g.practices]);
    expect(await counts()).toEqual([['不拆', false, 0], ['练跑', true, 2]]);
  });

  it('未登录：401', async () => {
    expect((await request(baseUrl).get('/api/tasks/review')).status).toBe(401);
  });

  it('goalTree 按层级给：年里只有年和季目标；goals 还是原来那一份；还没到的那一期能看、能翻回来', async () => {
    at('2027-01-10T04:00:00Z');
    const year = await seedTask(ds!, user, goal(1, '2027-01-01', '2027-12-31', { title: '身体变好' }));
    const under = async (upper: { id: string }, seed: Record<string, unknown>) => {
      const row = await seedTask(ds!, user, seed);
      await ds!.query('UPDATE tasks SET goal_ids = $2 WHERE id = $1', [row.id, [upper.id]]);
      return row;
    };
    const quarter = await under(year, goal(5, '2027-04-01', '2027-06-30', { title: '跑完半马' }));
    await under(quarter, goal(2, '2027-04-01', '2027-04-30', { title: '每周三跑' }));

    const body = (await review('2027')).body;

    expect(body).toMatchObject({ current: true, future: false });
    expect(body.goalTree.goals.map((g: { title: string }) => g.title)).toEqual(['身体变好']);
    expect(body.goalTree.goals[0].children).toEqual([expect.objectContaining({ title: '跑完半马', period: '2027-Q2' })]);
    expect(body.goalTree.standalone).toEqual([]);
    expect(titles(body).sort()).toEqual(['身体变好', '每周三跑', '跑完半马'].sort());

    const next = (await get({ period: '2027-Q2', focus: String(quarter.id) })).body;
    expect(next).toMatchObject({ current: false, future: true, next: null, previous: '2027-Q1', overdueGoals: [], laterGoals: [] });
    expect(next.goalTree.goals.map((g: { title: string }) => g.title)).toEqual(['跑完半马']);
    expect((await get({ period: '2027-Q1' })).body).toMatchObject({ current: true, future: false });
  });
});
