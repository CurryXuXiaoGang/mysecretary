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
  const review = async (month?: string, headers: Record<string, string> = {}) =>
    request(baseUrl)
      .get('/api/tasks/review')
      .query(month === undefined ? {} : { month })
      .set({ Authorization: `Bearer ${tokenFor(user)}`, ...headers });

  it('不带月份：取当月，返回总数、各时段和延期最多的任务，不改任务', async () => {
    await seedTask(ds!, user, on('2026-12-20', { status: 2 }));
    const late = await seedTask(ds!, user, on('2026-12-27', { title: '[2026-12-25未完成]跑步', start_time: '20:00', end_time: '21:00' }));
    await ds!.query(`UPDATE tasks SET original_date = '2026-12-25', postpone_count = 2 WHERE id = $1`, [late.id]);
    const before = await taskRow(ds!, late.id);

    const res = await review();

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      month: '2026-12',
      previousMonth: null,
      nextMonth: null,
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
    });
    expect(await taskRow(ds!, late.id)).toEqual(before);
  });

  it('当月按用户时区算', async () => {
    at('2026-12-31T17:00:00.000Z'); // 北京时间已经是 2027-01-01，洛杉矶还是 2026-12-31
    expect((await review()).body.month).toBe('2027-01');

    await ds!.query(`UPDATE users SET timezone = 'America/Los_Angeles' WHERE id = $1`, [user]);
    expect((await review()).body.month).toBe('2026-12');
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
      const { previousMonth, nextMonth } = (await review(month)).body;
      return [previousMonth, nextMonth];
    };

    expect(await pages('2026-12')).toEqual(['2026-11', null]);
    expect(await pages('2026-11')).toEqual(['2026-10', '2026-12']);
    expect(await pages('2026-10')).toEqual([null, '2026-11']);
  });

  it('最早的任务被挪到后面的月份时，仍能翻到它最初定的月', async () => {
    const moved = await seedTask(ds!, user, on('2026-12-02'));
    await ds!.query(`UPDATE tasks SET original_date = '2026-11-29', postpone_count = 1 WHERE id = $1`, [moved.id]);

    expect((await review('2026-12')).body.previousMonth).toBe('2026-11');
  });

  it.each(['2026-13', '2026-1', '2026-00', '0000-01', 'abc', ''])('月份写成 %j：400，原因用用户的语言', async (month) => {
    const zh = await review(month);
    const en = await review(month, { 'Accept-Language': 'en' });

    expect([zh.status, zh.body.message]).toEqual([400, '月份格式不对，要写成 2026-12 这样']);
    expect([en.status, en.body.message]).toEqual([400, 'Invalid month. Use a format like 2026-12.']);
  });

  it('同一个月份写了两次：400，不报 500', async () => {
    const res = await request(baseUrl).get('/api/tasks/review?month=2026-12&month=2026-11').set('Authorization', `Bearer ${tokenFor(user)}`);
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

  it('列出这个月到期的年目标和月目标，不列跨到下一年 1 月的周目标，也不列已取消的和别人的', async () => {
    const other = await seedUser(ds!);
    const month = await seedTask(ds!, user, goal(2, '2026-12-01', '2026-12-31', { title: '读书' }));
    await seedTask(ds!, user, goal(1, '2026-01-01', '2026-12-31', { title: '攒钱' }));
    await seedTask(ds!, user, goal(3, '2026-12-28', '2027-01-03', { title: '跨年周' }));
    await seedTask(ds!, user, goal(2, '2026-11-01', '2026-11-30', { title: '上个月的' }));
    await seedTask(ds!, user, goal(2, '2026-12-01', '2026-12-31', { title: '不做了', status: 3 }));
    await seedTask(ds!, other, goal(2, '2026-12-01', '2026-12-31', { title: '别人的' }));

    const { body } = await review('2026-12');

    expect(titles(body)).toEqual(['攒钱', '读书']);
    expect(body.goals[1]).toEqual({
      id: String(month.id),
      title: '读书',
      level: 2,
      periodStart: '2026-12-01',
      periodEnd: '2026-12-31',
      outcome: 'ongoing',
      note: null,
    });
    expect(body.goalCounts).toEqual({ total: 2, achieved: 0, unconfirmed: 0 });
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

  it('年、月、周依次排，同一层级到期早的在前', async () => {
    await seedTask(ds!, user, goal(3, '2026-12-14', '2026-12-20', { title: '周晚' }));
    await seedTask(ds!, user, goal(2, '2026-12-01', '2026-12-31', { title: '月晚' }));
    await seedTask(ds!, user, goal(3, '2026-12-01', '2026-12-06', { title: '周早' }));
    await seedTask(ds!, user, goal(1, '2026-01-01', '2026-12-31', { title: '年' }));
    await seedTask(ds!, user, goal(2, '2026-12-01', '2026-12-15', { title: '月早' }));

    expect(titles((await review('2026-12')).body)).toEqual(['年', '月早', '月晚', '周早', '周晚']);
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

    expect((await review('2026-11')).body.previousMonth).toBe('2026-10');
    expect((await review('2026-10')).body.previousMonth).toBeNull();
  });

  it('未登录：401', async () => {
    expect((await request(baseUrl).get('/api/tasks/review')).status).toBe(401);
  });
});
