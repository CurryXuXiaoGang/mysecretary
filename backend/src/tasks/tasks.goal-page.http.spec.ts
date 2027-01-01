import { describe, it, expect, afterAll, beforeAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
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
import { RecordedAnalytics } from '../analytics/testing/analytics-stub';
import { AnalyticsService } from '../analytics/analytics.service';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([User, Task, TaskUndoBatch, TaskUndoOperation]);

const goalFields = (level: number, start: string, end: string) => ({ level, period_start: start, period_end: end, start_time: null, end_time: null });
const on = (date: string) => ({ period_start: date, period_end: date });
// 离今天很远，不随运行日期变
const FUTURE = goalFields(2, '2099-01-01', '2099-01-31');
const PAST = goalFields(2, '2020-01-01', '2020-01-31');
const DEC = goalFields(2, '2026-12-01', '2026-12-31');

describe.skipIf(!ds)('目标的页面写接口和详情（真实登录守卫，线上同款 HTTP 配置）', () => {
  let app: NestExpressApplication;
  let baseUrl: string;
  let analytics: RecordedAnalytics;
  let tasks: TasksService;
  let undo: TaskUndoService;
  let user: string;

  beforeAll(async () => {
    analytics = new RecordedAnalytics();
    const moduleRef = await Test.createTestingModule({
      controllers: [TasksController],
      providers: [
        TasksService,
        { provide: AnalyticsService, useValue: analytics.asService() },
        TaskUndoService,
        { provide: ConfigService, useValue: { get: (_key: string, fallback?: unknown) => fallback } },
        { provide: DataSource, useValue: ds },
        { provide: getRepositoryToken(User), useValue: ds!.getRepository(User) },
        { provide: getRepositoryToken(Task), useValue: ds!.getRepository(Task) },
        testGuardProvider(ds!),
      ],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    setupApp(app);
    await app.listen(0);
    baseUrl = await app.getUrl();
    tasks = moduleRef.get(TasksService);
    undo = moduleRef.get(TaskUndoService);
  });
  afterAll(async () => {
    await app?.close();
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    await ds!.query('TRUNCATE task_undo_operations, task_undo_batches, tasks, users RESTART IDENTITY CASCADE');
    analytics.events = [];
    user = await seedUser(ds!);
  });

  const auth = (id: string) => ({ Authorization: `Bearer ${tokenFor(id)}` });
  const outcome = (id: string, body: object, as = user) => request(baseUrl).patch(`/api/tasks/${id}/outcome`).set(auth(as)).send(body);
  const link = (id: string, body: object, as = user) => request(baseUrl).patch(`/api/tasks/${id}/goals`).set(auth(as)).send(body);
  const to = (...add: string[]) => ({ add, remove: [] as string[] });
  const from = (...remove: string[]) => ({ add: [] as string[], remove });
  const detail = async (id: string) => (await request(baseUrl).get(`/api/tasks/${id}`).set(auth(user))).body;
  const add = async (over: Record<string, unknown> = {}, owner = user) => String((await seedTask(ds!, owner, over)).id);
  const set = (id: string, column: string, value: unknown) => ds!.query(`UPDATE tasks SET ${column} = $1 WHERE id = $2`, [value, id]);
  const row = (id: string) => taskRow(ds!, id);
  const batches = () => ds!.query('SELECT source_message_id FROM task_undo_batches ORDER BY id');
  const undoLast = async () => expect((await undo.undoLastChange(user)).done).toBe(true);

  describe('PATCH /tasks/:id/outcome', () => {
    it('标达成：变成已完成，复盘个数跟着变；单独记一批撤销，不记使用统计', async () => {
      const goal = await add({ ...DEC, title: '读 2 本书' });

      const res = await outcome(goal, { status: 2 });

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ success: true });
      expect((await row(goal)).status).toBe(2);
      expect((await detail(goal)).outcome).toBe('achieved');
      const review = await request(baseUrl).get('/api/tasks/review').query({ period: '2026-12' }).set(auth(user));
      expect(review.body.goalCounts).toMatchObject({ total: 1, achieved: 1 });
      expect(await batches()).toEqual([{ source_message_id: null }]);
      expect(analytics.list()).toEqual([]);
    });

    it('点错了：改回 1，没到期的是进行中，到期的是还没确认', async () => {
      const ongoing = await add({ ...FUTURE, status: 2 });
      const due = await add({ ...PAST, status: 2 });

      expect((await outcome(ongoing, { status: 1 })).status).toBe(200);
      expect((await outcome(due, { status: 1 })).status).toBe(200);

      expect((await detail(ongoing)).outcome).toBe('ongoing');
      expect((await detail(due)).outcome).toBe('unconfirmed');
      expect(await batches()).toHaveLength(2);
    });

    it('没做到带原因；撤销后回到未完成、原因为空', async () => {
      const goal = await add(DEC);

      expect((await outcome(goal, { status: 4, note: '加班太多' })).status).toBe(200);
      expect(await row(goal)).toMatchObject({ status: 4, outcome_note: '加班太多' });

      await undoLast();
      expect(await row(goal)).toMatchObject({ status: 1, outcome_note: null });
    });

    it('note 传空字符串清掉原因；不传或传 null 保留', async () => {
      const goal = await add(DEC);
      await outcome(goal, { status: 4, note: '加班太多' });

      for (const body of [{ status: 4 }, { status: 4, note: null }]) {
        expect((await outcome(goal, body)).status).toBe(200);
        expect((await row(goal)).outcome_note).toBe('加班太多');
      }
      expect((await outcome(goal, { status: 4, note: '  ' })).status).toBe(200);

      expect(await row(goal)).toMatchObject({ status: 4, outcome_note: null });
      await undoLast();
      expect((await row(goal)).outcome_note).toBe('加班太多');
    });

    it('已取消的目标：400 带原因，什么都不改', async () => {
      const goal = await add({ ...DEC, status: 3 });

      for (const status of [1, 2, 4]) {
        const res = await outcome(goal, { status });
        expect(res.status).toBe(400);
        expect(res.body.message).toBe('已取消的目标不能记结果');
      }
      expect((await outcome(goal, { status: 2 }).set('Accept-Language', 'en')).body.message).toBe("Cancelled goals can't have a result recorded.");

      expect((await row(goal)).status).toBe(3);
      expect(await batches()).toEqual([]);
    });

    it('状态和原因都没变：成功，不记撤销批次', async () => {
      const open = await add(DEC);
      const missed = await add({ ...DEC, status: 4 });
      await set(missed, 'outcome_note', '加班太多');
      const before = [await row(open), await row(missed)];

      for (const [id, body] of [[open, { status: 1 }], [missed, { status: 4 }], [missed, { status: 4, note: ' 加班太多 ' }]] as const) {
        const res = await outcome(id, body);
        expect(res.body).toEqual({ success: true });
      }

      expect([await row(open), await row(missed)]).toEqual(before);
      expect(await batches()).toEqual([]);
    });

    it('失败：说明原因，什么都不改', async () => {
      const goal = await add(DEC);

      for (const body of [{ status: 3 }, { status: 5 }, {}, { status: 4, note: 7 }]) {
        expect((await outcome(goal, body)).status).toBe(400);
      }

      expect((await row(goal)).status).toBe(1);
      expect(await batches()).toEqual([]);
    });

    it('日级任务：400 带原因，什么都不改', async () => {
      const task = await add();

      for (const status of [1, 2, 4]) {
        const res = await outcome(task, { status });
        expect(res.status).toBe(400);
        expect(res.body.message).toBe('只有年、季、月、周目标可以记结果');
      }
      expect((await outcome(task, { status: 2 }).set('Accept-Language', 'en')).body.message).toBe('Only year, quarter, month or week goals can have a result recorded.');

      expect(await row(task)).toMatchObject({ status: 1, completed_at: null });
      expect(await batches()).toEqual([]);
    });

    it('别人的、不存在的、不是数字的编号：404 task_not_found，对方数据不变', async () => {
      const other = await seedUser(ds!);
      const theirs = await add(DEC, other);

      for (const id of [theirs, '999999', 'abc']) {
        const res = await outcome(id, { status: 2 });
        expect(res.status).toBe(404);
        expect(res.body.code).toBe('task_not_found');
      }
      expect((await row(theirs)).status).toBe(1);
    });

    it('练习目标记没做到：没练的练习一起删掉，撤销后都回来', async () => {
      const goal = await add(goalFields(2, '2099-01-01', '2099-12-31'));
      await set(goal, 'plan_schedule', JSON.stringify({ days: [1], byUser: false, time: '19:30', through: '2099-03-01', weeks: 12, preview: '1' }));
      const practice = await add({ parent_id: goal, ...on('2099-02-01') });
      await set(practice, 'plan_practice', 's1p1');
      expect((await detail(goal)).practices).toBe(1);

      expect((await outcome(goal, { status: 4 })).status).toBe(200);

      expect(await row(practice)).toBeUndefined();
      await undoLast();
      expect(await row(practice)).toMatchObject({ parent_id: goal, status: 1 });
      expect((await row(goal)).status).toBe(1);
      expect(analytics.list()).toEqual([]);
    });
  });

  describe('PATCH /tasks/:id/goals', () => {
    it('加、去掉都行；各记一批撤销，不记使用统计', async () => {
      const goal = await add({ ...DEC, title: '减重 2 公斤' });
      const task = await add(on('2026-12-31'));

      const res = await link(task, to(goal));
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ success: true });
      expect((await detail(task)).goals).toEqual([{ id: goal, title: '减重 2 公斤', level: 2, from: 'link' }]);

      expect((await link(task, from(goal))).status).toBe(200);
      expect((await detail(task)).goals).toEqual([]);

      await undoLast();
      expect((await row(task)).goal_ids).toEqual([goal]);
      expect(await batches()).toEqual([{ source_message_id: null }, { source_message_id: null }]);
      expect(analytics.list()).toEqual([]);
    });

    it('一次改的几个一起撤回', async () => {
      const [a, b, c] = [await add(DEC), await add(DEC), await add(DEC)];
      const task = await add();
      await link(task, to(a));

      await link(task, { add: [b, c], remove: [a] });
      await undoLast();

      expect((await row(task)).goal_ids).toEqual([a]);
    });

    it('没有变化：成功，不记撤销批次', async () => {
      const goal = await add(DEC);
      const linked = await add();
      await set(linked, 'goal_id', goal);
      const free = await add();

      expect((await link(linked, to(goal))).body).toEqual({ success: true });
      expect((await link(free, from(goal))).body).toEqual({ success: true });
      expect((await link(free, { add: [], remove: [] })).body).toEqual({ success: true });

      expect(await batches()).toEqual([]);
    });

    it('类型不对、目标不对、没带全两项：400，什么都不改；原因说得清', async () => {
      const other = await seedUser(ds!);
      const goal = await add(DEC);
      const theirs = await add(DEC, other);
      const cancelled = await add({ ...DEC, status: 3 });
      const task = await add();
      const source = await add({ ...DEC, title: '练琴' });
      const practice = await add({ parent_id: source });
      await set(practice, 'plan_practice', 's1p1');

      for (const [id, body] of [
        [goal, to(goal)],
        [task, to(theirs)],
        [task, from(theirs)],
        [task, to(task)],
        [task, to(cancelled)],
        [task, to('abc')],
        [task, { add: [7], remove: [] }],
        [task, { add: goal, remove: [] }],
        [task, { add: [goal] }],
        [task, {}],
        [practice, from(source)],
      ] as const) {
        expect((await link(id, body)).status, JSON.stringify(body)).toBe(400);
      }
      expect((await link(practice, from(source))).body.message).toContain('照「练琴」的练习计划排的');

      for (const id of [task, practice]) expect((await row(id)).goal_ids).toEqual([]);
      expect((await row(practice)).parent_id).toBe(source);
      expect(await batches()).toEqual([]);
    });

    it('别人的任务：404 task_not_found', async () => {
      const other = await seedUser(ds!);
      const theirs = await add({}, other);
      const goal = await add(DEC);

      for (const id of [theirs, 'abc']) {
        const res = await link(id, to(goal));
        expect(res.status).toBe(404);
        expect(res.body.code).toBe('task_not_found');
      }
      expect((await row(theirs)).goal_ids).toEqual([]);
    });
  });

  describe('GET /tasks/:id：日级任务', () => {
    it('可选项是起止包含任务日期、没取消的目标，大的在前；标过结果的带着结果', async () => {
      const week = await add({ ...goalFields(3, '2026-12-28', '2027-01-03'), title: '周' });
      const month = await add({ ...DEC, title: '月' });
      const quarter = await add({ ...goalFields(5, '2026-10-01', '2026-12-31'), title: '季' });
      const year = await add({ ...goalFields(1, '2026-01-01', '2026-12-31'), title: '年' });
      await add({ ...goalFields(2, '2026-11-01', '2026-11-30'), title: '十一月' });
      const achieved = await add({ ...DEC, title: '达成了', status: 2 });
      const missed = await add({ ...DEC, title: '没做到', status: 4 });
      await add({ ...DEC, title: '取消了', status: 3 });
      await add({ ...DEC, title: '别人的' }, await seedUser(ds!));
      const task = await add(on('2026-12-31'));

      const body = await detail(task);

      expect(body.goals).toEqual([]);
      expect(body.goalOptions).toEqual([
        { id: year, title: '年', level: 1 },
        { id: quarter, title: '季', level: 5 },
        { id: month, title: '月', level: 2 },
        { id: achieved, title: '达成了', level: 2, outcome: 'achieved' },
        { id: missed, title: '没做到', level: 2, outcome: 'missed' },
        { id: week, title: '周', level: 3 },
      ]);
    });

    it('归到标过结果的目标：归得上，目标的结果不变，归着的那行带结果', async () => {
      const goal = await add({ ...DEC, title: '减重 2 公斤', status: 2 });
      const task = await add(on('2026-12-31'));

      expect((await link(task, to(goal))).status).toBe(200);

      expect((await detail(task)).goals).toEqual([{ id: goal, title: '减重 2 公斤', level: 2, from: 'link', outcome: 'achieved' }]);
      expect((await row(goal)).status).toBe(2);
    });

    it('改期以后归属保持；现在的日期和最初的日期对得上的都列，已归的那个总在里面', async () => {
      const goal = await add({ ...DEC, title: '十二月' });
      const january = await add({ ...goalFields(2, '2027-01-01', '2027-01-31'), title: '一月' });
      const task = await add(on('2026-12-31'));
      await link(task, to(goal));

      await tasks.updateTask(task, user, { periodStart: '2027-01-05', periodEnd: '2027-01-05' });

      let body = await detail(task);
      expect(body.goals).toMatchObject([{ id: goal, from: 'link' }]);
      expect(body.goalOptions.map((g: { id: string }) => g.id)).toEqual([goal, january]);

      await link(task, { add: [january], remove: [goal] });
      await set(goal, 'status', 3);
      body = await detail(task);
      expect(body.goalOptions.map((g: { id: string }) => g.id)).toEqual([january]);
    });

    it('拆出来的任务：原目标写着是拆出来的、在单子里（不含这一天也在）；目标删了就不算了', async () => {
      const goal = await add({ ...goalFields(2, '2026-11-01', '2026-11-30'), title: '每周跑步' });
      const split = await add({ parent_id: goal, ...on('2026-12-31') });
      const under = await add({ parent_id: split, ...on('2026-12-31') });
      const linkedGoal = await add({ ...DEC, title: '减重' });
      const linked = await add(on('2026-12-31'));
      await link(linked, to(linkedGoal));

      const body = await detail(split);
      expect(body.goals).toEqual([{ id: goal, title: '每周跑步', level: 2, from: 'split' }]);
      expect(body.goalOptions.map((g: { id: string }) => g.id)).toEqual([linkedGoal, goal]);
      expect((await detail(under)).goals).toMatchObject([{ id: goal, from: 'split' }]);

      await tasks.deleteTask(linkedGoal, user);
      expect((await detail(linked)).goals).toEqual([]);
    });
  });

  describe('GET /tasks/:id：目标', () => {
    it('归到它的和从它拆出来的一起列，日期从近到远，不含取消的', async () => {
      const goal = await add(DEC);
      await set(goal, 'auto_split', false);
      const run = await add({ title: '晨跑', parent_id: goal, ...on('2026-12-28') });
      const climb = await add({ title: '周六爬山', status: 2, ...on('2026-12-31') });
      await set(climb, 'goal_id', goal);
      await add({ parent_id: goal, status: 3 });

      const body = await detail(goal);

      expect(body).toMatchObject({ split: false, outcome: expect.any(String), practices: 0 });
      expect(body.linked).toEqual({
        total: 2,
        done: 1,
        tasks: [
          { id: climb, title: '周六爬山', periodStart: '2026-12-31', status: 2 },
          { id: run, title: '晨跑', periodStart: '2026-12-28', status: 1 },
        ],
      });
      expect(body).not.toHaveProperty('goalOptions');
    });

    it('最多 20 条，个数按全部算；上线前就有的目标算拆', async () => {
      const goal = await add(FUTURE);
      for (let day = 1; day <= 22; day++) await add({ parent_id: goal, status: day <= 2 ? 2 : 1, ...on(`2099-01-${String(day).padStart(2, '0')}`) });

      const body = await detail(goal);

      expect(body.split).toBe(true);
      expect(body.linked).toMatchObject({ total: 22, done: 2 });
      expect(body.linked.tasks).toHaveLength(20);
      expect(body.linked.tasks[0].periodStart).toBe('2099-01-22');
    });

    it('一条都没有', async () => {
      expect((await detail(await add(DEC))).linked).toEqual({ total: 0, done: 0, tasks: [] });
    });
  });
});
