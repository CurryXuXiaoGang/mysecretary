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

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([User, Task, TaskUndoBatch, TaskUndoOperation]);

describe.skipIf(!ds)('PATCH /tasks/:id/completion（真实登录守卫，线上同款 HTTP 配置）', () => {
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
  const complete = (user: string, taskId: string, body: unknown) =>
    request(baseUrl).patch(`/api/tasks/${taskId}/completion`).set(auth(user)).send(body as object);

  it('勾选：200，返回更新后的任务，库里 status 为 2，其他字段不变', async () => {
    const user = await seedUser(ds!);
    const task = await seedTask(ds!, user, { title: '晨跑' });

    const res = await complete(user, String(task.id), { completed: true });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: String(task.id), title: '晨跑', status: 2, level: 4, startTime: '09:00:00' });
    const row = await taskRow(ds!, task.id);
    expect(row.status).toBe(2);
    expect(row.title).toBe('晨跑');
  });

  it('勾选和任务详情返回的任务都带初定日期、延期次数和完成时间', async () => {
    const user = await seedUser(ds!);
    const task = await seedTask(ds!, user);

    const checked = (await complete(user, String(task.id), { completed: true })).body;
    const detail = (await request(baseUrl).get(`/api/tasks/${task.id}`).set(auth(user))).body;

    expect(checked).toMatchObject({ originalDate: null, postponeCount: 0, completedAt: expect.any(String) });
    expect(detail).toMatchObject({ originalDate: null, postponeCount: 0, completedAt: checked.completedAt });
  });

  it('取消勾选：200，status 回到 1', async () => {
    const user = await seedUser(ds!);
    const task = await seedTask(ds!, user, { status: 2 });

    const res = await complete(user, String(task.id), { completed: false });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe(1);
  });

  it('月任务：400 和中文原因，status 不变', async () => {
    const user = await seedUser(ds!);
    const month = await seedTask(ds!, user, { level: 2, start_time: null, end_time: null });

    const res = await complete(user, String(month.id), { completed: true });

    expect(res.status).toBe(400);
    expect(res.body.message).toBe('只有日级任务可以勾选完成');
    expect((await taskRow(ds!, month.id)).status).toBe(1);
  });

  it('已取消的任务：400 和中文原因，status 保持 3', async () => {
    const user = await seedUser(ds!);
    const task = await seedTask(ds!, user, { status: 3 });

    const res = await complete(user, String(task.id), { completed: true });

    expect(res.status).toBe(400);
    expect(res.body.message).toBe('已取消的任务不能勾选完成');
    expect((await taskRow(ds!, task.id)).status).toBe(3);
  });

  it('别人的任务：404 任务不存在，对方任务不变', async () => {
    const a = await seedUser(ds!);
    const b = await seedUser(ds!, 'b@example.com');
    const bTask = await seedTask(ds!, b);

    const res = await complete(a, String(bTask.id), { completed: true });

    expect(res.status).toBe(404);
    expect(res.body.message).toBe('任务不存在');
    expect((await taskRow(ds!, bTask.id)).status).toBe(1);
  });

  it('id 不是数字：404，不会变成数据库报错', async () => {
    const user = await seedUser(ds!);
    const res = await complete(user, 'abc', { completed: true });
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('任务不存在');
  });

  it('请求体缺少 completed 或类型不对：400，任务不变', async () => {
    const user = await seedUser(ds!);
    const task = await seedTask(ds!, user);

    expect((await complete(user, String(task.id), {})).status).toBe(400);
    expect((await complete(user, String(task.id), { completed: 'yes' })).status).toBe(400);
    expect((await taskRow(ds!, task.id)).status).toBe(1);
  });

  it('未登录：401，任务不变', async () => {
    const user = await seedUser(ds!);
    const task = await seedTask(ds!, user);

    const res = await request(baseUrl).patch(`/api/tasks/${task.id}/completion`).send({ completed: true });

    expect(res.status).toBe(401);
    expect((await taskRow(ds!, task.id)).status).toBe(1);
  });

  it('其余写路径仍然不存在：PATCH/PUT /tasks/:id 和 POST /tasks 都是 404 或 405（DELETE 见 tasks.delete.http.spec.ts）', async () => {
    const user = await seedUser(ds!);
    const task = await seedTask(ds!, user);
    const id = String(task.id);

    const statuses = [
      (await request(baseUrl).patch(`/api/tasks/${id}`).set(auth(user)).send({ status: 2 })).status,
      (await request(baseUrl).put(`/api/tasks/${id}`).set(auth(user)).send({ status: 2 })).status,
      (await request(baseUrl).post('/api/tasks').set(auth(user)).send({ title: 'x' })).status,
    ];

    for (const status of statuses) expect([404, 405]).toContain(status);
    const row = await taskRow(ds!, id);
    expect(row.status).toBe(1);
    expect(row.title).toBe('任务');
  });

  it('勾选不产生可撤销的改动批次：没有聊天改动时，勾选后撤销返回无可撤销，任务保持已完成', async () => {
    const user = await seedUser(ds!);
    const task = await seedTask(ds!, user);

    await complete(user, String(task.id), { completed: true });

    const batches = await ds!.query('SELECT count(*)::int AS n FROM task_undo_batches');
    const operations = await ds!.query('SELECT count(*)::int AS n FROM task_undo_operations');
    expect([batches[0].n, operations[0].n]).toEqual([0, 0]);

    const undo = await app.get(TasksService).undoLastChange(user);
    expect(undo.done).toBeUndefined();
    expect(undo.error).toBeTruthy();
    expect((await taskRow(ds!, task.id)).status).toBe(2);
  });

  it('先聊天改标题、再手动勾选、再撤销：任务恢复为那一批改动之前的全部字段，包括未完成', async () => {
    const user = await seedUser(ds!);
    const task = await seedTask(ds!, user, { title: '旧标题' });
    const service = app.get(TasksService);
    await service.updateTask(String(task.id), user, { title: '新标题' }, { userId: user, batchKey: 'b1' });

    await complete(user, String(task.id), { completed: true });
    expect((await taskRow(ds!, task.id)).status).toBe(2);

    const undo = await service.undoLastChange(user);

    expect(undo.done).toBe(true);
    const row = await taskRow(ds!, task.id);
    expect(row.title).toBe('旧标题');
    expect(row.status).toBe(1);
  });
});
