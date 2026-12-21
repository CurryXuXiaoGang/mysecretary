import { describe, it, expect, afterAll, beforeAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { NestExpressApplication } from '@nestjs/platform-express';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';
import { setupApp } from '../app.setup';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { User } from '../users/entities/user.entity';
import { Task } from './entities/task.entity';
import { TaskUndoBatch } from './entities/task-undo-batch.entity';
import { TaskUndoOperation } from './entities/task-undo-operation.entity';
import { TaskUndoService } from './task-undo.service';
import { TasksController } from './tasks.controller';
import { TasksService } from './tasks.service';
import { seedTask, seedUser, taskRow } from './testing/task-seeds';
import { dateToCN, todayCN } from '../common/date.util';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([User, Task, TaskUndoBatch, TaskUndoOperation]);

describe.skipIf(!ds)('DELETE /tasks/:id（真实登录守卫，线上同款 HTTP 配置）', () => {
  let app: NestExpressApplication;
  let baseUrl: string;
  let tokenFor: (id: string) => string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [JwtModule.register({})],
      controllers: [TasksController],
      providers: [
        TasksService,
        TaskUndoService,
        { provide: ConfigService, useValue: { get: (_key: string, fallback?: unknown) => fallback } },
        { provide: DataSource, useValue: ds },
        { provide: getRepositoryToken(User), useValue: ds!.getRepository(User) },
        { provide: getRepositoryToken(Task), useValue: ds!.getRepository(Task) },
        { provide: APP_GUARD, useClass: JwtAuthGuard },
      ],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    setupApp(app);
    await app.listen(0);
    baseUrl = await app.getUrl();
    const jwt = moduleRef.get(JwtService);
    tokenFor = (id) => jwt.sign({ sub: id }, { secret: 'default-secret' });
  });
  afterAll(async () => {
    await app?.close();
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    await ds!.query('TRUNCATE task_undo_operations, task_undo_batches, tasks, users RESTART IDENTITY CASCADE');
  });

  const auth = (id: string) => ({ Authorization: `Bearer ${tokenFor(id)}` });
  const remove = (user: string, taskId: string) => request(baseUrl).delete(`/api/tasks/${taskId}`).set(auth(user));

  it('删除未完成的日级任务：200 和 { success: true }，库里记录消失，详情接口说任务不存在', async () => {
    const user = await seedUser(ds!);
    const task = await seedTask(ds!, user, { title: '晨跑' });

    const res = await remove(user, String(task.id));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true });
    expect(await taskRow(ds!, task.id)).toBeUndefined();
    const detail = await request(baseUrl).get(`/api/tasks/${task.id}`).set(auth(user));
    expect(detail.body).toEqual({ error: '任务不存在' });
  });

  it('删除后不再出现在当天列表和月历打点里', async () => {
    const user = await seedUser(ds!);
    const keep = await seedTask(ds!, user, { title: '留下', period_start: '2026-12-21', period_end: '2026-12-21' });
    const gone = await seedTask(ds!, user, { title: '删掉', period_start: '2026-12-21', period_end: '2026-12-21' });

    await remove(user, String(gone.id));

    const day = await request(baseUrl).get('/api/tasks').query({ date: '2026-12-21' }).set(auth(user));
    expect(day.body.tasks.map((t: { id: string }) => t.id)).toEqual([String(keep.id)]);
    const marks = await request(baseUrl).get('/api/tasks/calendar-marks').query({ month: '2026-12' }).set(auth(user));
    expect(marks.body.marks['2026-12-21']).toBe(1);
  });

  it('删除后不再出现在未来 30 天的列表里', async () => {
    const user = await seedUser(ds!);
    const tz = 'Asia/Shanghai';
    // 用和 getUpcoming 端点同款的时钟算窗口，避免绑定具体日期
    const dayInWindow = dateToCN(new Date(Date.now() + 7 * 86400 * 1000), tz);
    const otherDayInWindow = dateToCN(new Date(Date.now() + 14 * 86400 * 1000), tz);
    const gone = await seedTask(ds!, user, { title: '要删的', period_start: dayInWindow, period_end: dayInWindow });
    const keep = await seedTask(ds!, user, { title: '留下的', period_start: otherDayInWindow, period_end: otherDayInWindow });

    // 正向控制：删除前两条都在未来 30 天里
    const before = await request(baseUrl).get('/api/tasks/upcoming').set(auth(user));
    expect(before.body.tasks.map((t: { id: string }) => t.id)).toContain(String(gone.id));
    expect(before.body.tasks.map((t: { id: string }) => t.id)).toContain(String(keep.id));

    await remove(user, String(gone.id));

    // 删除后：gone 消失，keep 仍在
    const after = await request(baseUrl).get('/api/tasks/upcoming').set(auth(user));
    expect(after.body.tasks.map((t: { id: string }) => t.id)).not.toContain(String(gone.id));
    expect(after.body.tasks.map((t: { id: string }) => t.id)).toContain(String(keep.id));
  });

  it('已完成和已取消的日级任务也能删', async () => {
    const user = await seedUser(ds!);
    const done = await seedTask(ds!, user, { status: 2 });
    const cancelled = await seedTask(ds!, user, { status: 3 });

    expect((await remove(user, String(done.id))).status).toBe(200);
    expect((await remove(user, String(cancelled.id))).status).toBe(200);
    expect(await taskRow(ds!, done.id)).toBeUndefined();
    expect(await taskRow(ds!, cancelled.id)).toBeUndefined();
  });

  it('月任务：400 和说明原因的文字，月任务和它的子任务都不变', async () => {
    const user = await seedUser(ds!);
    const month = await seedTask(ds!, user, { level: 2, start_time: null, end_time: null });
    const child = await seedTask(ds!, user, { parent_id: month.id, title: '子任务' });

    const res = await remove(user, String(month.id));

    expect(res.status).toBe(400);
    expect(res.body.message).toBe('只有日级任务可以在这里删除，年、月、周目标请对助手说');
    expect(await taskRow(ds!, month.id)).toBeDefined();
    expect(await taskRow(ds!, child.id)).toBeDefined();
  });

  it('英文请求：400 的原因是英文', async () => {
    const user = await seedUser(ds!);
    const month = await seedTask(ds!, user, { level: 2, start_time: null, end_time: null });

    const res = await remove(user, String(month.id)).set('Accept-Language', 'en');

    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Only day-level tasks can be deleted here. For year, month or week goals, ask the assistant.');
  });

  it('别人的任务：404、任务不存在、带 task_not_found，对方任务不变', async () => {
    const a = await seedUser(ds!);
    const b = await seedUser(ds!, 'b@example.com');
    const bTask = await seedTask(ds!, b);

    const res = await remove(a, String(bTask.id));

    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ message: '任务不存在', code: 'task_not_found' });
    expect(await taskRow(ds!, bTask.id)).toBeDefined();
  });

  it('重复删除：第二次 404 并带 task_not_found', async () => {
    const user = await seedUser(ds!);
    const task = await seedTask(ds!, user);

    expect((await remove(user, String(task.id))).status).toBe(200);
    const second = await remove(user, String(task.id));

    expect(second.status).toBe(404);
    expect(second.body).toMatchObject({ message: '任务不存在', code: 'task_not_found' });
  });

  it('编号不是数字：404 并带 task_not_found，不会变成数据库报错', async () => {
    const user = await seedUser(ds!);

    const res = await remove(user, 'abc');

    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ message: '任务不存在', code: 'task_not_found' });
  });

  it('未登录：401，任务不变', async () => {
    const user = await seedUser(ds!);
    const task = await seedTask(ds!, user);

    const res = await request(baseUrl).delete(`/api/tasks/${task.id}`);

    expect(res.status).toBe(401);
    expect(await taskRow(ds!, task.id)).toBeDefined();
  });

  it('不影响其他任务：只有这一条消失', async () => {
    const user = await seedUser(ds!);
    const week = await seedTask(ds!, user, { level: 3, start_time: null, end_time: null });
    const target = await seedTask(ds!, user, { parent_id: week.id, title: '要删的' });
    const other = await seedTask(ds!, user, { parent_id: week.id, title: '同一天的另一条' });

    await remove(user, String(target.id));

    expect(await taskRow(ds!, week.id)).toBeDefined();
    expect(await taskRow(ds!, other.id)).toBeDefined();
  });

  it('其余写路径仍然不存在：DELETE /tasks、POST /tasks、PATCH 和 PUT /tasks/:id 都是 404 或 405', async () => {
    const user = await seedUser(ds!);
    const task = await seedTask(ds!, user);
    const id = String(task.id);

    const statuses = [
      (await request(baseUrl).delete('/api/tasks').set(auth(user))).status,
      (await request(baseUrl).post('/api/tasks').set(auth(user)).send({ title: 'x' })).status,
      (await request(baseUrl).patch(`/api/tasks/${id}`).set(auth(user)).send({ status: 2 })).status,
      (await request(baseUrl).put(`/api/tasks/${id}`).set(auth(user)).send({ status: 2 })).status,
    ];

    for (const status of statuses) expect([404, 405]).toContain(status);
    expect(await taskRow(ds!, id)).toBeDefined();
  });
});
