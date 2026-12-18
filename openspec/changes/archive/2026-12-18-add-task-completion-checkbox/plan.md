# 勾选完成日级任务 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 用户在任务详情页和日历页任务卡片上直接勾选日级任务，标记为已完成或取消完成；其余任务内容的编辑仍然只走聊天。

**Architecture:** 后端新增一个只改 `status` 的接口 `PATCH /tasks/:id/completion`，用带条件的一次更新（限定用户、`level=4`、`status IN (1,2)`）保证不会覆盖已取消的任务。客户端把所有勾选收口到 `calendarProvider` 里的一个方法 `setTaskCompleted`：单任务在途保护、乐观更新内存列表、失败回滚并抛出、成功后只重取任务并重排通知（不同步系统日历、不上报同步确认）。详情页和日历卡片各自只负责显示勾选框和弹错误提示。

**Tech Stack:** 后端 NestJS + TypeORM + PostgreSQL、class-validator、vitest + supertest；前端 Flutter（Riverpod、go_router、dio）、flutter_test。不改表，不需要迁移。

**Spec:** 本计划实现 `openspec/changes/add-task-completion-checkbox/` 下的 `proposal.md`、`design.md`、`specs/task/hierarchy/spec.md`、`specs/notification/task-reminder/spec.md` 和 `tasks.md`。执行者要同时读这些文件；本计划的任务编号与 `tasks.md` 一一对应。

## Global Constraints

规格里的数值和文案，所有任务都隐含遵守，值逐字照抄：

- **接口**：`PATCH /api/tasks/:id/completion`，请求体 `{ "completed": true | false }`；`true` → `status=2`，`false` → `status=1`；成功返回更新后的整条任务。只修改 `status`，不修改其他任何字段。
- **错误**：任务不存在或不属于当前用户 → HTTP 404，`message` 为 `任务不存在`；任务不是日级（`level` 不为 4）→ HTTP 400，`message` 为 `只有日级任务可以勾选完成`；任务已取消（`status=3`）→ HTTP 400，`message` 为 `已取消的任务不能勾选完成`；请求体缺少 `completed` 或不是布尔值 → HTTP 400；id 不是 1 到 18 位数字 → 404 `任务不存在`。
- **其余写路径不存在**：`PATCH/PUT/DELETE /tasks/:id` 和 `POST /tasks` 仍然是 404 或 405。
- **不进撤销批次**：勾选 SHALL NOT 新增 `task_undo_batches` 或 `task_undo_operations` 记录。
- **不级联**：只改这一条任务，不碰上级和下级。
- **勾选框显示规则**：只给未取消的日级任务；年、月、周任务的详情页没有；已取消任务没有，显示取消图标。
- **文案**：详情页勾选行未勾选时 `标记为已完成`，已勾选时 `已完成`；详情页底部提示 `时间、标题等修改请通过聊天告知助手`；日历摘要保持现有格式 `x / y 项已完成`。
- **点击区域**：卡片上勾选圈的可点击范围不小于 44 × 44 逻辑像素；卡片其余部分点击仍进入 `/task/<id>`。
- **通知**：勾选成功后重取 `GET /tasks/upcoming` 并重排通知；取回失败只记日志，不影响勾选结果；SHALL NOT 触发系统日历同步，SHALL NOT 调用 `POST /calendar-sync/ack`。
- **失败处理**：乐观更新后接口失败，界面回到点击前的状态，并用 `errorMessageOf(error)` 的结果弹 `SnackBar`。
- **前端样式**一律用 `context.colors`、`AppText`、`AppRadius`，不写裸色值（`Colors.transparent` 除外）。
- **每个任务的收尾门**：后端任务跑 `cd backend && npm test` 中相关文件并 `npm run lint`；前端任务跑 `cd frontend && flutter analyze --no-fatal-infos --no-fatal-warnings`（不报 error）并跑相关测试。最后整体各跑一次。
- **提交**：中文短句，格式 `勾选完成：<做了什么>`；每个任务结束提交一次，不用 `--no-verify`。推送、开 PR 之前先征得用户同意。

---

## 与 tasks.md 的对照

| 计划里的任务 | tasks.md | 备注 |
|---|---|---|
| Task 0 | （无） | 开分支，确认基线是绿的，先提交变更文档 |
| Task 1.1 | 1.1 | 先写测试辅助和服务层测试（红），再实现服务方法 |
| Task 1.2 | 1.2 | HTTP 级测试（真实登录守卫 + `setupApp`），再加控制器端点 |
| Task 1.3 | 1.3 | 特性化测试，实现已随 1.1 落地，测试立即通过 |
| Task 1.4 | 1.4 | 后端整体通过 |
| Task 2.1 – 2.2 | 2.1 – 2.2 | `Task.copyWith`、`ApiService.setTaskCompletion` |
| Task 2.3 | 2.3 | `refreshReminders()` |
| Task 2.4 | 2.4 | `setTaskCompleted()`，8 个行为测试 |
| Task 3.1 | 3.1 | 详情页 |
| Task 3.2 | 3.2 | 日历卡片 |
| Task 3.3 | 3.3 | 联动测试，需要给 `FakeHttp` 加按请求回复的能力 |
| Task 4.1 – 4.3 | 4.1 – 4.3 | 4.2 在归档同步主规格之后做；4.3 动手前要用户同意 |
| Task 5.1 – 5.4 | 5.1 – 5.4 | 5.3 是手工验证；5.4 拆成两个 PR，保证先后端后客户端 |

## 文件地图

后端：

| 文件 | 动作 | 职责 |
|---|---|---|
| `backend/src/tasks/testing/task-seeds.ts` | 新建 | 两个新测试文件共用的造数据函数 `seedUser`、`seedTask`、`taskRow` |
| `backend/src/tasks/tasks.service.ts` | 改 | 新增 `setDailyTaskCompletion` |
| `backend/src/tasks/tasks.controller.ts` | 改 | 新增 `PATCH :id/completion` 和请求体校验 |
| `backend/src/tasks/tasks.completion.service.spec.ts` | 新建 | 服务层场景测试 |
| `backend/src/tasks/tasks.completion.http.spec.ts` | 新建 | HTTP 层场景测试，含撤销相关场景 |

前端：

| 文件 | 动作 | 职责 |
|---|---|---|
| `frontend/lib/models/task.dart` | 改 | `copyWith({int? status})` |
| `frontend/lib/services/api_service.dart` | 改 | `setTaskCompletion(taskId, completed)` |
| `frontend/lib/providers/calendar_provider.dart` | 改 | `refreshReminders()`、`setTaskCompleted()`、注入点 `setCompletion` |
| `frontend/lib/pages/calendar/task_detail_page.dart` | 改 | 转 `ConsumerStatefulWidget`，勾选行，提示文案 |
| `frontend/lib/pages/calendar/calendar_page.dart` | 改 | 卡片左侧状态点换成勾选圈 `_CompletionCircle` |
| `frontend/test/support/task_fixtures.dart` | 改 | 新增 `taskToJson` |
| `frontend/test/support/fake_http.dart` | 改 | 新增按请求回复的 `bodyOf` |
| `frontend/test/task_completion_model_test.dart` | 新建 | 2.1 |
| `frontend/test/task_completion_api_test.dart` | 新建 | 2.2 |
| `frontend/test/calendar_refresh_reminders_test.dart` | 新建 | 2.3 |
| `frontend/test/calendar_task_completion_test.dart` | 新建 | 2.4 |
| `frontend/test/task_detail_completion_test.dart` | 新建 | 3.1 |
| `frontend/test/calendar_card_completion_test.dart` | 新建 | 3.2 |
| `frontend/test/calendar_completion_flow_test.dart` | 新建 | 3.3 |

文档：`README.md`、`docs/architecture.md`、归档后的 `openspec/specs/task/hierarchy/spec.md`、经同意后的 `openspec/config.yaml`。

---

### Task 0: 开分支并确认基线是绿的

**Files:** 无代码改动。

- [ ] **Step 1: 开分支，先把变更文档提交**

```bash
git checkout -b add-task-completion-checkbox
git add openspec/changes/add-task-completion-checkbox
git commit -m "勾选完成：新增变更提案、设计、规格、任务和计划"
```

- [ ] **Step 2: 后端基线**

Run: `cd backend && npm test 2>&1 | tail -15`
Expected: 全部通过。依赖数据库的测试如果显示 `skipped` 且日志里有 `[test-db] 无法准备测试库`，说明本机 PostgreSQL 没连上：先启动本地 PostgreSQL（默认连 `postgresql://localhost:5432/mysecretary_test`，或设置 `TEST_DATABASE_URL`，库名必须以 `_test` 结尾），再重跑。后面所有后端任务的「通过」都不能是 `skipped`。

- [ ] **Step 3: 前端基线**

Run: `cd frontend && flutter analyze --no-fatal-infos --no-fatal-warnings && flutter test 2>&1 | tail -5`
Expected: 没有 error，测试全部通过。

---

### Task 1.1: 服务层——带条件地设置完成状态

**Files:**
- Create: `backend/src/tasks/testing/task-seeds.ts`
- Create: `backend/src/tasks/tasks.completion.service.spec.ts`
- Modify: `backend/src/tasks/tasks.service.ts`（顶部两行 import，`updateTask` 之后新增方法）

**Interfaces:**
- Produces: `TasksService.setDailyTaskCompletion(taskId: string, userId: string, completed: boolean): Promise<Task>`；成功返回更新后的 `Task`；任务不存在或不属于该用户抛 `NotFoundException('任务不存在')`；非日级抛 `BadRequestException('只有日级任务可以勾选完成')`；已取消抛 `BadRequestException('已取消的任务不能勾选完成')`。Task 1.2 的控制器直接调用它。
- Produces: `seedUser(ds, email?)`、`seedTask(ds, userId, overrides?)`、`taskRow(ds, id)`，Task 1.2、1.3 的测试使用。

- [ ] **Step 1: 写测试辅助**

`backend/src/tasks/testing/task-seeds.ts`：

```ts
import { DataSource } from 'typeorm';

export async function seedUser(ds: DataSource, email = 'a@example.com'): Promise<string> {
  const rows = await ds.query('INSERT INTO users (email) VALUES ($1) RETURNING id', [email]);
  return String(rows[0].id);
}

export async function seedTask(
  ds: DataSource,
  userId: string,
  overrides: Record<string, unknown> = {},
): Promise<Record<string, any>> {
  const t = {
    parent_id: null,
    level: 4,
    title: '任务',
    period_start: '2026-12-20',
    period_end: '2026-12-20',
    start_time: '09:00',
    end_time: '10:00',
    status: 1,
    source: 1,
    ...overrides,
  };
  const rows = await ds.query(
    `INSERT INTO tasks (user_id, parent_id, level, title, period_start, period_end, start_time, end_time, status, source)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
    [userId, t.parent_id, t.level, t.title, t.period_start, t.period_end, t.start_time, t.end_time, t.status, t.source],
  );
  return rows[0];
}

export async function taskRow(ds: DataSource, id: string | number): Promise<Record<string, any>> {
  return (await ds.query('SELECT * FROM tasks WHERE id = $1', [id]))[0];
}
```

- [ ] **Step 2: 写失败的服务层测试**

`backend/src/tasks/tasks.completion.service.spec.ts`：

```ts
import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';
import { User } from '../users/entities/user.entity';
import { Task } from './entities/task.entity';
import { TaskUndoBatch } from './entities/task-undo-batch.entity';
import { TaskUndoOperation } from './entities/task-undo-operation.entity';
import { TaskUndoService } from './task-undo.service';
import { TasksService } from './tasks.service';
import { seedTask, seedUser, taskRow } from './testing/task-seeds';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([User, Task, TaskUndoBatch, TaskUndoOperation]);

describe.skipIf(!ds)('设置日级任务完成状态（服务层）', () => {
  let tasks: TasksService;

  beforeEach(async () => {
    await ds!.query('TRUNCATE task_undo_operations, task_undo_batches, tasks, users RESTART IDENTITY CASCADE');
    tasks = new TasksService(ds!.getRepository(Task), ds!, new TaskUndoService(ds!));
  });
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  // 除 status 和 updated_at 之外的所有列
  const withoutStatus = ({ status: _s, updated_at: _u, ...rest }: Record<string, any>) => rest;

  it('勾选完成：status 置 2，其他字段不变，返回更新后的任务', async () => {
    const user = await seedUser(ds!);
    const before = await seedTask(ds!, user, { title: '晨跑' });

    const result = await tasks.setDailyTaskCompletion(String(before.id), user, true);

    expect(result.status).toBe(2);
    expect(result.title).toBe('晨跑');
    const after = await taskRow(ds!, before.id);
    expect(after.status).toBe(2);
    expect(withoutStatus(after)).toEqual(withoutStatus(before));
  });

  it('取消勾选：status 回到 1', async () => {
    const user = await seedUser(ds!);
    const before = await seedTask(ds!, user, { status: 2 });

    const result = await tasks.setDailyTaskCompletion(String(before.id), user, false);

    expect(result.status).toBe(1);
    expect((await taskRow(ds!, before.id)).status).toBe(1);
  });

  it('重复提交相同的目标状态：成功返回，状态不变', async () => {
    const user = await seedUser(ds!);
    const before = await seedTask(ds!, user, { status: 2 });

    const result = await tasks.setDailyTaskCompletion(String(before.id), user, true);

    expect(result.status).toBe(2);
    expect(withoutStatus(await taskRow(ds!, before.id))).toEqual(withoutStatus(before));
  });

  it('月任务被拒绝：400，status 不变', async () => {
    const user = await seedUser(ds!);
    const month = await seedTask(ds!, user, { level: 2, title: '健身月', start_time: null, end_time: null });

    await expect(tasks.setDailyTaskCompletion(String(month.id), user, true)).rejects.toThrow(BadRequestException);
    await expect(tasks.setDailyTaskCompletion(String(month.id), user, true)).rejects.toThrow('只有日级任务可以勾选完成');
    expect((await taskRow(ds!, month.id)).status).toBe(1);
  });

  it('已取消的任务被拒绝（两个方向）：400，status 保持 3', async () => {
    const user = await seedUser(ds!);
    const cancelled = await seedTask(ds!, user, { status: 3 });

    await expect(tasks.setDailyTaskCompletion(String(cancelled.id), user, true)).rejects.toThrow('已取消的任务不能勾选完成');
    await expect(tasks.setDailyTaskCompletion(String(cancelled.id), user, false)).rejects.toThrow(BadRequestException);
    expect((await taskRow(ds!, cancelled.id)).status).toBe(3);
  });

  it('别人的任务：404，对方任务不变', async () => {
    const a = await seedUser(ds!);
    const b = await seedUser(ds!, 'b@example.com');
    const bTask = await seedTask(ds!, b);

    await expect(tasks.setDailyTaskCompletion(String(bTask.id), a, true)).rejects.toThrow(NotFoundException);
    await expect(tasks.setDailyTaskCompletion(String(bTask.id), a, true)).rejects.toThrow('任务不存在');
    expect((await taskRow(ds!, bTask.id)).status).toBe(1);
  });

  it('不存在的任务：404', async () => {
    const user = await seedUser(ds!);
    await expect(tasks.setDailyTaskCompletion('999999', user, true)).rejects.toThrow(NotFoundException);
  });

  it('不影响上下级：只有被勾选的这一条变化', async () => {
    const user = await seedUser(ds!);
    const week = await seedTask(ds!, user, {
      level: 3,
      title: '周目标',
      period_start: '2026-12-14',
      period_end: '2026-12-20',
      start_time: null,
      end_time: null,
    });
    const target = await seedTask(ds!, user, { parent_id: week.id, title: '周一' });
    const sibling = await seedTask(ds!, user, { parent_id: week.id, title: '周二' });

    await tasks.setDailyTaskCompletion(String(target.id), user, true);

    expect((await taskRow(ds!, target.id)).status).toBe(2);
    expect((await taskRow(ds!, week.id)).status).toBe(1);
    expect((await taskRow(ds!, sibling.id)).status).toBe(1);
  });
});
```

- [ ] **Step 3: 运行，确认失败**

Run: `cd backend && npx vitest run src/tasks/tasks.completion.service.spec.ts 2>&1 | tail -20`
Expected: FAIL，报 `tasks.setDailyTaskCompletion is not a function`（不是 skipped）。

- [ ] **Step 4: 实现服务方法**

`backend/src/tasks/tasks.service.ts` 顶部两行 import 改成：

```ts
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
```
```ts
import { Repository, DataSource, In } from 'typeorm';
```

在 `updateTask` 方法之后、`deleteTask` 之前新增：

```ts
  // 带条件的一次更新：聊天同时把任务取消（status=3）时，不会被覆盖成已完成
  async setDailyTaskCompletion(taskId: string, userId: string, completed: boolean): Promise<Task> {
    const result = await this.taskRepo.update(
      { id: taskId, userId, level: 4, status: In([1, 2]) },
      { status: completed ? 2 : 1 },
    );
    const task = await this.taskRepo.findOne({ where: { id: taskId, userId } });
    if (!task) throw new NotFoundException('任务不存在');
    if (result.affected) return task;
    throw new BadRequestException(task.level !== 4 ? '只有日级任务可以勾选完成' : '已取消的任务不能勾选完成');
  }
```

- [ ] **Step 5: 运行，确认通过**

Run: `cd backend && npx vitest run src/tasks/tasks.completion.service.spec.ts 2>&1 | tail -20`
Expected: 8 个测试全部 PASS。

- [ ] **Step 6: 提交**

```bash
git add backend/src/tasks/testing/task-seeds.ts backend/src/tasks/tasks.completion.service.spec.ts backend/src/tasks/tasks.service.ts
git commit -m "勾选完成：服务层只改状态，带条件更新，已取消和非日级被拒绝"
```

---

### Task 1.2: 控制器端点和 HTTP 层测试

**Files:**
- Create: `backend/src/tasks/tasks.completion.http.spec.ts`
- Modify: `backend/src/tasks/tasks.controller.ts`

**Interfaces:**
- Consumes: `TasksService.setDailyTaskCompletion`（Task 1.1）、`seedUser`/`seedTask`/`taskRow`。
- Produces: `PATCH /api/tasks/:id/completion`，请求体 `{ completed: boolean }`，成功返回完整 `Task` JSON（字段为驼峰，`id` 为字符串，`status` 为数字）。Task 2.2 的前端 `setTaskCompletion` 按这个形状解析。

- [ ] **Step 1: 写失败的 HTTP 测试**

`backend/src/tasks/tasks.completion.http.spec.ts`（Task 1.3 会在文件末尾追加两个用例）：

```ts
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

  it('其余写路径仍然不存在：PATCH/PUT/DELETE /tasks/:id 和 POST /tasks 都是 404 或 405', async () => {
    const user = await seedUser(ds!);
    const task = await seedTask(ds!, user);
    const id = String(task.id);

    const statuses = [
      (await request(baseUrl).patch(`/api/tasks/${id}`).set(auth(user)).send({ status: 2 })).status,
      (await request(baseUrl).put(`/api/tasks/${id}`).set(auth(user)).send({ status: 2 })).status,
      (await request(baseUrl).delete(`/api/tasks/${id}`).set(auth(user))).status,
      (await request(baseUrl).post('/api/tasks').set(auth(user)).send({ title: 'x' })).status,
    ];

    for (const status of statuses) expect([404, 405]).toContain(status);
    const row = await taskRow(ds!, id);
    expect(row.status).toBe(1);
    expect(row.title).toBe('任务');
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `cd backend && npx vitest run src/tasks/tasks.completion.http.spec.ts 2>&1 | tail -30`
Expected: FAIL：「勾选」「取消勾选」等用例拿到 404（路由还不存在）；「其余写路径」「未登录」可能已经通过，这是正常的。

- [ ] **Step 3: 实现控制器端点**

`backend/src/tasks/tasks.controller.ts` 第一行 import 改成：

```ts
import { Body, Controller, Get, NotFoundException, Param, Patch, Query, UseGuards } from '@nestjs/common';
```

在 `import { todayCN, dateToCN } from '../common/date.util';` 之后加：

```ts
import { IsBoolean } from 'class-validator';

class SetCompletionDto {
  @IsBoolean()
  completed: boolean;
}
```

在 `getById` 方法之后、类结束之前新增：

```ts
  @Patch(':id/completion')
  @ApiOperation({ summary: '勾选或取消勾选日级任务的完成状态（只改完成状态）' })
  async setCompletion(@CurrentUser() user: User, @Param('id') id: string, @Body() body: SetCompletionDto) {
    if (!/^\d{1,18}$/.test(id)) throw new NotFoundException('任务不存在');
    return this.tasksService.setDailyTaskCompletion(id, user.id, body.completed);
  }
```

- [ ] **Step 4: 运行，确认通过**

Run: `cd backend && npx vitest run src/tasks/tasks.completion.http.spec.ts 2>&1 | tail -30`
Expected: 9 个测试全部 PASS。

- [ ] **Step 5: 提交**

```bash
git add backend/src/tasks/tasks.controller.ts backend/src/tasks/tasks.completion.http.spec.ts
git commit -m "勾选完成：新增 PATCH /tasks/:id/completion，其余写路径仍然不存在"
```

---

### Task 1.3: 确认勾选不进入撤销批次

**Files:**
- Modify: `backend/src/tasks/tasks.completion.http.spec.ts`（文件末尾，`describe` 的最后一个 `});` 之前追加两个用例）

**Interfaces:**
- Consumes: `app.get(TasksService)` 的 `updateTask(id, userId, fields, { userId, batchKey })` 与 `undoLastChange(userId)`。

这一步是特性化测试：`setDailyTaskCompletion` 从未传入变更上下文，实现已随 Task 1.1 落地，所以这两个测试写完立即通过；目的是把规格场景锁住。

- [ ] **Step 1: 追加两个用例**

```ts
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
```

- [ ] **Step 2: 运行，确认通过**

Run: `cd backend && npx vitest run src/tasks/tasks.completion.http.spec.ts 2>&1 | tail -30`
Expected: 11 个测试全部 PASS。

- [ ] **Step 3: 提交**

```bash
git add backend/src/tasks/tasks.completion.http.spec.ts
git commit -m "勾选完成：测试锁定勾选不进撤销批次，以及先改后勾再撤销的取舍"
```

---

### Task 1.4: 后端整体通过

**Files:** 无新改动（有问题时就地修）。

- [ ] **Step 1: 全量测试、lint、构建**

Run: `cd backend && npm test 2>&1 | tail -15 && npm run lint 2>&1 | tail -10 && npm run build 2>&1 | tail -10`
Expected: 测试全部通过且新增的两个文件没有 `skipped`；lint 无 error；构建成功。已有测试（尤其 `task-undo.service.spec.ts`、`llm.service.undo.spec.ts`）不回归。

- [ ] **Step 2: 如果有修改则提交**

```bash
git status --short
# 没有改动就不提交；有就：
git add -A backend && git commit -m "勾选完成：修正后端 lint 或构建问题"
```

---

### Task 2.1: `Task.copyWith`

**Files:**
- Modify: `frontend/lib/models/task.dart`（`isCancelled` 之后）
- Create: `frontend/test/task_completion_model_test.dart`

**Interfaces:**
- Produces: `Task copyWith({int? status})`，其余字段原样保留。Task 2.4 的乐观更新使用。

- [ ] **Step 1: 写失败的测试**

`frontend/test/task_completion_model_test.dart`：

```dart
import 'package:flutter_test/flutter_test.dart';
import 'support/task_fixtures.dart';

void main() {
  test('copyWith 只改 status，其他字段原样保留', () {
    final task = makeTask(id: '7', title: '晨跑', periodStart: '2026-12-20', startTime: '07:00', endTime: '08:00', source: 3);

    final done = task.copyWith(status: 2);

    expect(done.status, 2);
    expect(done.isCompleted, isTrue);
    expect(done.id, '7');
    expect(done.userId, task.userId);
    expect(done.level, 4);
    expect(done.title, '晨跑');
    expect(done.periodStart, '2026-12-20');
    expect(done.periodEnd, '2026-12-20');
    expect(done.startTime, '07:00');
    expect(done.endTime, '08:00');
    expect(done.source, 3);
    expect(done.createdAt, task.createdAt);
    expect(done.updatedAt, task.updatedAt);
    expect(task.status, 1, reason: '原对象不变');
  });

  test('不传参数时得到状态相同的副本', () {
    final task = makeTask(status: 3);
    expect(task.copyWith().status, 3);
  });
}
```

- [ ] **Step 2: 运行，确认失败**

Run: `cd frontend && flutter test test/task_completion_model_test.dart 2>&1 | tail -10`
Expected: 编译失败，`The method 'copyWith' isn't defined for the type 'Task'`。

- [ ] **Step 3: 实现**

`frontend/lib/models/task.dart`，在 `bool get isCancelled => status == 3;` 之后加：

```dart
  Task copyWith({int? status}) => Task(
        id: id,
        userId: userId,
        parentId: parentId,
        level: level,
        title: title,
        description: description,
        periodStart: periodStart,
        periodEnd: periodEnd,
        startTime: startTime,
        endTime: endTime,
        estimatedDurationMin: estimatedDurationMin,
        status: status ?? this.status,
        source: source,
        syncedToSystemCalendar: syncedToSystemCalendar,
        createdAt: createdAt,
        updatedAt: updatedAt,
      );
```

- [ ] **Step 4: 运行，确认通过**

Run: `cd frontend && flutter test test/task_completion_model_test.dart 2>&1 | tail -5`
Expected: 2 个测试 PASS。

- [ ] **Step 5: 提交**

```bash
git add frontend/lib/models/task.dart frontend/test/task_completion_model_test.dart
git commit -m "勾选完成：Task 增加只改状态的 copyWith"
```

---

### Task 2.2: `ApiService.setTaskCompletion`

**Files:**
- Modify: `frontend/lib/services/api_service.dart`（`getTaskDetail` 之后）
- Modify: `frontend/test/support/task_fixtures.dart`（新增 `taskToJson`）
- Create: `frontend/test/task_completion_api_test.dart`

**Interfaces:**
- Consumes: `PATCH /tasks/:id/completion`（Task 1.2），返回驼峰 JSON。
- Produces: `Future<Task> ApiService.setTaskCompletion(String taskId, bool completed)`；失败抛 `DioException`，`errorMessageOf` 能取到服务端的中文 `message`。`taskToJson(Task)` 供后面的测试造服务端响应。

- [ ] **Step 1: 给测试夹具加 `taskToJson`**

`frontend/test/support/task_fixtures.dart` 末尾追加：

```dart
Map<String, dynamic> taskToJson(Task t) => {
      'id': t.id,
      'userId': t.userId,
      'parentId': t.parentId,
      'level': t.level,
      'title': t.title,
      'description': t.description,
      'periodStart': t.periodStart,
      'periodEnd': t.periodEnd,
      'startTime': t.startTime,
      'endTime': t.endTime,
      'estimatedDurationMin': t.estimatedDurationMin,
      'status': t.status,
      'source': t.source,
      'syncedToSystemCalendar': t.syncedToSystemCalendar,
      'createdAt': t.createdAt.toIso8601String(),
      'updatedAt': t.updatedAt.toIso8601String(),
    };
```

- [ ] **Step 2: 写失败的测试**

`frontend/test/task_completion_api_test.dart`：

```dart
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/api_error.dart';
import 'package:mysecretary/services/api_service.dart';
import 'support/fake_http.dart';
import 'support/task_fixtures.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late FakeHttp http;

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({'access_token': 'a', 'refresh_token': 'r'});
    http = FakeHttp();
    ApiService().init(httpClientAdapter: http);
  });

  test('勾选：PATCH /tasks/:id/completion，请求体带目标状态，返回更新后的任务', () async {
    http.body = taskToJson(makeTask(id: '7', status: 2));

    final task = await ApiService().setTaskCompletion('7', true);

    final request = http.requests.single;
    expect(request.method, 'PATCH');
    expect(request.path, '/tasks/7/completion');
    expect(request.data, {'completed': true});
    expect(task.id, '7');
    expect(task.status, 2);
  });

  test('取消勾选：请求体 completed 为 false', () async {
    http.body = taskToJson(makeTask(id: '7', status: 1));

    final task = await ApiService().setTaskCompletion('7', false);

    expect(http.requests.single.data, {'completed': false});
    expect(task.status, 1);
  });

  test('服务端 400：抛出错误，中文提示被 errorMessageOf 原样取出', () async {
    http.statusOf = (_) => 400;
    http.body = {'statusCode': 400, 'message': '只有日级任务可以勾选完成'};

    Object? error;
    try {
      await ApiService().setTaskCompletion('7', true);
    } catch (e) {
      error = e;
    }

    expect(error, isNotNull);
    expect(errorMessageOf(error!), '只有日级任务可以勾选完成');
  });

  test('服务端 404：错误提示是「任务不存在」', () async {
    http.statusOf = (_) => 404;
    http.body = {'statusCode': 404, 'message': '任务不存在'};

    Object? error;
    try {
      await ApiService().setTaskCompletion('7', true);
    } catch (e) {
      error = e;
    }

    expect(errorMessageOf(error!), '任务不存在');
  });
}
```

- [ ] **Step 3: 运行，确认失败**

Run: `cd frontend && flutter test test/task_completion_api_test.dart 2>&1 | tail -10`
Expected: 编译失败，`The method 'setTaskCompletion' isn't defined for the type 'ApiService'`。

- [ ] **Step 4: 实现**

`frontend/lib/services/api_service.dart`，在 `getTaskDetail` 方法之后加：

```dart
  // 勾选/取消勾选日级任务，只改完成状态；completed 是目标状态，不是切换
  Future<Task> setTaskCompletion(String taskId, bool completed) async {
    final resp = await _dio.patch('/tasks/$taskId/completion', data: {'completed': completed});
    return Task.fromJson(resp.data as Map<String, dynamic>);
  }
```

- [ ] **Step 5: 运行，确认通过**

Run: `cd frontend && flutter test test/task_completion_api_test.dart 2>&1 | tail -10`
Expected: 4 个测试 PASS。

- [ ] **Step 6: 提交**

```bash
git add frontend/lib/services/api_service.dart frontend/test/support/task_fixtures.dart frontend/test/task_completion_api_test.dart
git commit -m "勾选完成：ApiService 增加设置完成状态的调用"
```

---

### Task 2.3: `CalendarNotifier.refreshReminders()`

**Files:**
- Modify: `frontend/lib/providers/calendar_provider.dart`（`_runReminders` 之前）
- Create: `frontend/test/calendar_refresh_reminders_test.dart`

**Interfaces:**
- Consumes: 构造参数 `fetchUpcoming`、`scheduleReminders`（已存在）。
- Produces: `Future<void> CalendarNotifier.refreshReminders()`：取回 upcoming 后只重排通知；取回失败只记日志，不抛错、不重排。Task 2.4 的 `setTaskCompleted` 在成功后调用它。

- [ ] **Step 1: 写失败的测试**

`frontend/test/calendar_refresh_reminders_test.dart`：

```dart
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/task.dart';
import 'package:mysecretary/providers/calendar_provider.dart';
import 'support/task_fixtures.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final tasks = [makeTask(id: 'a'), makeTask(id: 'b')];
  late List<List<Task>> scheduled;
  late List<String> acks;
  late int calendarCalls;

  setUp(() {
    scheduled = [];
    acks = [];
    calendarCalls = 0;
  });

  CalendarNotifier build({Future<List<Task>> Function()? fetch, Future<void> Function(List<Task>)? reminders}) => CalendarNotifier(
        fetchUpcoming: fetch ?? () async => tasks,
        syncCalendar: (_) async {
          calendarCalls++;
          return true;
        },
        scheduleReminders: reminders ?? (list) async => scheduled.add(list),
        reportAck: (date, count, status) async => acks.add('$count:$status'),
      );

  test('取回成功：通知重排一次，没有日历同步，也没有同步确认', () async {
    await build().refreshReminders();

    expect(scheduled, [tasks]);
    expect(calendarCalls, 0);
    expect(acks, isEmpty);
  });

  test('取回失败：不抛错，也不重排（保留此前已安排的通知）', () async {
    await build(fetch: () async => throw Exception('没有网络')).refreshReminders();

    expect(scheduled, isEmpty);
  });

  test('重排本身抛错：不抛错', () async {
    await build(reminders: (_) async => throw Exception('调度失败')).refreshReminders();

    expect(calendarCalls, 0);
    expect(acks, isEmpty);
  });
}
```

- [ ] **Step 2: 运行，确认失败**

Run: `cd frontend && flutter test test/calendar_refresh_reminders_test.dart 2>&1 | tail -10`
Expected: 编译失败，`The method 'refreshReminders' isn't defined for the type 'CalendarNotifier'`。

- [ ] **Step 3: 实现**

`frontend/lib/providers/calendar_provider.dart`，在 `Future<void> _runReminders(List<Task> tasks)` 之前加：

```dart
  // 用户勾选完成状态之后：只重取任务并重排通知，不同步系统日历，也不上报同步确认
  Future<void> refreshReminders() async {
    try {
      await _runReminders(await _fetchUpcoming());
    } catch (e) {
      debugPrint('任务通知重排失败: $e');
    }
  }
```

- [ ] **Step 4: 运行，确认通过，并确认既有测试不回归**

Run: `cd frontend && flutter test test/calendar_refresh_reminders_test.dart test/calendar_sync_reminders_test.dart test/reminder_triggers_test.dart 2>&1 | tail -10`
Expected: 全部 PASS，两个既有测试文件不需要改动。

- [ ] **Step 5: 提交**

```bash
git add frontend/lib/providers/calendar_provider.dart frontend/test/calendar_refresh_reminders_test.dart
git commit -m "勾选完成：新增只重排通知的 refreshReminders"
```

---

### Task 2.4: `CalendarNotifier.setTaskCompleted()`

**Files:**
- Modify: `frontend/lib/providers/calendar_provider.dart`
- Create: `frontend/test/calendar_task_completion_test.dart`

**Interfaces:**
- Consumes: `Task.copyWith`（2.1）、`ApiService.setTaskCompletion`（2.2）、`refreshReminders`（2.3）。
- Produces: 构造参数 `Future<Task> Function(String taskId, bool completed)? setCompletion`（默认 `ApiService().setTaskCompletion`）；`Future<void> setTaskCompleted(String taskId, bool completed)`：同一任务已有请求在途时直接返回；乐观更新 `tasksByDate` 里所有包含该任务的日期列表；失败时还原并 `rethrow`；成功后再按目标状态覆盖一次（防止在途期间列表被重新加载）并 `await refreshReminders()`。Task 3.1、3.2 调用它。

- [ ] **Step 1: 写失败的测试**

`frontend/test/calendar_task_completion_test.dart`：

```dart
import 'dart:async';
import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/task.dart';
import 'package:mysecretary/providers/calendar_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'support/billing_fakes.dart' show apiError;
import 'support/fake_http.dart';
import 'support/task_fixtures.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final day = DateTime(2026, 12, 20);
  final upcoming = [makeTask(id: 'up')];
  late FakeHttp http;
  late List<(String, bool)> calls;
  late List<List<Task>> scheduled;
  late List<String> acks;
  late int calendarCalls;

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    http = FakeHttp();
    ApiService().init(httpClientAdapter: http);
    calls = [];
    scheduled = [];
    acks = [];
    calendarCalls = 0;
  });

  // 服务端只有一条任务 t1（未完成），选中 day 之后它出现在 day 的列表里
  Future<CalendarNotifier> build({Future<Task> Function(String, bool)? setCompletion, Future<List<Task>> Function()? fetch}) async {
    http.body = {
      'tasks': [taskToJson(makeTask(id: 't1'))],
      'marks': {},
    };
    final notifier = CalendarNotifier(
      fetchUpcoming: fetch ?? () async => upcoming,
      syncCalendar: (_) async {
        calendarCalls++;
        return true;
      },
      scheduleReminders: (list) async => scheduled.add(list),
      reportAck: (date, count, status) async => acks.add('$count:$status'),
      setCompletion: setCompletion ??
          (id, done) async {
            calls.add((id, done));
            return makeTask(id: id, status: done ? 2 : 1);
          },
    );
    await notifier.selectDate(day);
    return notifier;
  }

  int statusOf(CalendarNotifier n, String id) => n.state.selectedDateTasks.firstWhere((t) => t.id == id).status;

  test('乐观更新：接口还没返回，列表里的状态已经变了', () async {
    final gate = Completer<Task>();
    final n = await build(setCompletion: (id, done) {
      calls.add((id, done));
      return gate.future;
    });

    final pending = n.setTaskCompleted('t1', true);

    expect(statusOf(n, 't1'), 2);
    gate.complete(makeTask(id: 't1', status: 2));
    await pending;
    expect(statusOf(n, 't1'), 2);
    expect(calls, [('t1', true)]);
  });

  test('取消勾选：目标状态为未完成，列表回到 1', () async {
    final n = await build();
    await n.setTaskCompleted('t1', true);

    await n.setTaskCompleted('t1', false);

    expect(statusOf(n, 't1'), 1);
    expect(calls, [('t1', true), ('t1', false)]);
  });

  test('接口失败：状态还原，错误抛给调用方，不重排通知', () async {
    final n = await build(setCompletion: (_, __) async => throw apiError(400, {'message': '该任务不能勾选完成'}));

    await expectLater(n.setTaskCompleted('t1', true), throwsA(isA<DioException>()));

    expect(statusOf(n, 't1'), 1);
    expect(scheduled, isEmpty);
  });

  test('同一任务请求在途时再次点击被忽略，不会发出第二个请求', () async {
    final gate = Completer<Task>();
    final n = await build(setCompletion: (id, done) {
      calls.add((id, done));
      return gate.future;
    });

    final first = n.setTaskCompleted('t1', true);
    await n.setTaskCompleted('t1', false);

    expect(calls, [('t1', true)]);
    expect(statusOf(n, 't1'), 2);
    gate.complete(makeTask(id: 't1', status: 2));
    await first;
  });

  test('成功后重排一次通知，用刚取回的列表；没有日历同步，也没有同步确认', () async {
    final n = await build();

    await n.setTaskCompleted('t1', true);

    expect(scheduled, [upcoming]);
    expect(calendarCalls, 0);
    expect(acks, isEmpty);
  });

  test('取回 upcoming 失败：勾选仍然成功，不抛错', () async {
    final n = await build(fetch: () async => throw Exception('没有网络'));

    await n.setTaskCompleted('t1', true);

    expect(statusOf(n, 't1'), 2);
    expect(scheduled, isEmpty);
  });

  test('任务不在内存列表里（例如从通知直接进详情）：不报错，请求照常发出', () async {
    final n = await build();

    await n.setTaskCompleted('zzz', true);

    expect(calls, [('zzz', true)]);
    expect(statusOf(n, 't1'), 1);
  });

  test('同一任务出现在多个日期列表里：都被更新', () async {
    final n = await build();
    await n.selectDate(DateTime(2026, 12, 21));

    await n.setTaskCompleted('t1', true);

    expect(n.state.tasksByDate.length, 2);
    expect(n.state.tasksByDate.values.every((list) => list.single.status == 2), isTrue);
  });

  test('在途期间列表被重新加载（服务端还是旧状态）：成功后仍显示目标状态', () async {
    final gate = Completer<Task>();
    final n = await build(setCompletion: (id, done) {
      calls.add((id, done));
      return gate.future;
    });

    final pending = n.setTaskCompleted('t1', true);
    await n.loadDateTasks(day);
    expect(statusOf(n, 't1'), 1);

    gate.complete(makeTask(id: 't1', status: 2));
    await pending;

    expect(statusOf(n, 't1'), 2);
  });
}
```

- [ ] **Step 2: 运行，确认失败**

Run: `cd frontend && flutter test test/calendar_task_completion_test.dart 2>&1 | tail -10`
Expected: 编译失败，`No named parameter with the name 'setCompletion'`。

- [ ] **Step 3: 实现**

`frontend/lib/providers/calendar_provider.dart`：

构造函数加参数，初始化列表加一行（保持其余原样）：

```dart
  CalendarNotifier({
    Future<List<Task>> Function()? fetchUpcoming,
    Future<bool> Function(List<Task>)? syncCalendar,
    Future<void> Function(List<Task>)? scheduleReminders,
    Future<void> Function(String date, int taskCount, int status)? reportAck,
    Future<Task> Function(String taskId, bool completed)? setCompletion,
  })  : _fetchUpcoming = fetchUpcoming ?? ApiService().getUpcomingTasks,
        _syncCalendar = syncCalendar ?? CalendarService().syncTasks,
        _scheduleReminders = scheduleReminders ?? TaskReminderScheduler.shared.reschedule,
        _reportAck = reportAck ?? ApiService().reportCalendarSyncAck,
        _setCompletion = setCompletion ?? ApiService().setTaskCompletion,
        super(CalendarState(selectedDate: DateTime.now()));
```

字段区（`_reportAck` 字段之后）加：

```dart
  final Future<Task> Function(String taskId, bool completed) _setCompletion;
  final Set<String> _completionInFlight = {};
```

在 `refreshReminders` 之后加：

```dart
  // 把内存里所有日期列表中这条任务的状态改成 status，返回改之前的状态；没有这条任务时返回 null
  int? _patchTaskStatus(String taskId, int status) {
    int? previous;
    final updated = state.tasksByDate.map((date, list) => MapEntry(
          date,
          list.map((t) {
            if (t.id != taskId) return t;
            previous ??= t.status;
            return t.copyWith(status: status);
          }).toList(),
        ));
    if (previous != null) state = state.copyWith(tasksByDate: updated);
    return previous;
  }

  // 详情页和日历卡片勾选日级任务的唯一入口；失败时还原并把错误抛给调用方，由调用方提示
  Future<void> setTaskCompleted(String taskId, bool completed) async {
    if (!_completionInFlight.add(taskId)) return;
    final target = completed ? 2 : 1;
    final previous = _patchTaskStatus(taskId, target);
    try {
      await _setCompletion(taskId, completed);
    } catch (_) {
      if (previous != null) _patchTaskStatus(taskId, previous);
      rethrow;
    } finally {
      _completionInFlight.remove(taskId);
    }
    _patchTaskStatus(taskId, target);
    await refreshReminders();
  }
```

- [ ] **Step 4: 运行，确认通过，并确认日历相关既有测试不回归**

Run: `cd frontend && flutter test test/calendar_task_completion_test.dart test/calendar_refresh_reminders_test.dart test/calendar_sync_reminders_test.dart test/reminder_triggers_test.dart 2>&1 | tail -10`
Expected: 全部 PASS（新文件 9 个用例）。

- [ ] **Step 5: 提交**

```bash
git add frontend/lib/providers/calendar_provider.dart frontend/test/calendar_task_completion_test.dart
git commit -m "勾选完成：calendarProvider 增加统一的设置完成状态入口"
```

---

### Task 3.1: 详情页勾选行

**Files:**
- Modify: `frontend/lib/pages/calendar/task_detail_page.dart`（整个文件替换）
- Create: `frontend/test/task_detail_completion_test.dart`

**Interfaces:**
- Consumes: `calendarProvider` 的 `setTaskCompleted`（2.4）、`errorMessageOf`。
- Produces: 详情页上 `Key('task-completion-toggle')` 的勾选行；`TaskDetailPage(taskId:)` 构造方式不变，路由无需改。

- [ ] **Step 1: 写失败的测试**

`frontend/test/task_detail_completion_test.dart`：

```dart
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/task.dart';
import 'package:mysecretary/pages/calendar/task_detail_page.dart';
import 'package:mysecretary/providers/calendar_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/billing_fakes.dart' show apiError;
import 'support/fake_http.dart';
import 'support/task_fixtures.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final toggle = find.byKey(const Key('task-completion-toggle'));

  Future<void> pumpDetail(WidgetTester tester, Task task, {Future<Task> Function(String, bool)? setCompletion}) async {
    FlutterSecureStorage.setMockInitialValues({});
    ApiService().init(httpClientAdapter: FakeHttp()..body = {...taskToJson(task), 'ancestors': []});
    final notifier = CalendarNotifier(
      fetchUpcoming: () async => [],
      syncCalendar: (_) async => false,
      scheduleReminders: (_) async {},
      reportAck: (_, __, ___) async {},
      setCompletion: setCompletion ?? (id, done) async => makeTask(id: id, status: done ? 2 : 1),
    );
    await tester.pumpWidget(ProviderScope(
      overrides: [calendarProvider.overrideWith((ref) => notifier)],
      child: MaterialApp(theme: AppTheme.light, home: TaskDetailPage(taskId: task.id)),
    ));
    await tester.pumpAndSettle();
  }

  testWidgets('未完成的日级任务：显示「标记为已完成」，点击后立即变成「已完成」，状态一行跟着变', (tester) async {
    await pumpDetail(tester, makeTask(id: 't1'));
    expect(find.descendant(of: toggle, matching: find.text('标记为已完成')), findsOneWidget);
    expect(find.text('未确认'), findsOneWidget);

    await tester.tap(toggle);
    await tester.pumpAndSettle();

    expect(find.descendant(of: toggle, matching: find.text('已完成')), findsOneWidget);
    expect(find.text('未确认'), findsNothing);
  });

  testWidgets('已完成的日级任务：显示「已完成」，点击后取消勾选', (tester) async {
    await pumpDetail(tester, makeTask(id: 't1', status: 2));
    expect(find.descendant(of: toggle, matching: find.text('已完成')), findsOneWidget);

    await tester.tap(toggle);
    await tester.pumpAndSettle();

    expect(find.descendant(of: toggle, matching: find.text('标记为已完成')), findsOneWidget);
  });

  testWidgets('月任务：没有勾选行', (tester) async {
    await pumpDetail(tester, makeTask(id: 'm1', level: 2, startTime: null, endTime: null));
    expect(toggle, findsNothing);
  });

  testWidgets('已取消的日级任务：没有勾选行', (tester) async {
    await pumpDetail(tester, makeTask(id: 't1', status: 3));
    expect(toggle, findsNothing);
  });

  testWidgets('接口失败：勾选行回到点击之前，并提示失败原因', (tester) async {
    await pumpDetail(tester, makeTask(id: 't1'), setCompletion: (_, __) async => throw apiError(400, {'message': '该任务不能勾选完成'}));

    await tester.tap(toggle);
    await tester.pumpAndSettle();

    expect(find.descendant(of: toggle, matching: find.text('标记为已完成')), findsOneWidget);
    expect(find.text('该任务不能勾选完成'), findsOneWidget);
  });

  testWidgets('底部提示改成「时间、标题等修改请通过聊天告知助手」', (tester) async {
    await pumpDetail(tester, makeTask(id: 't1'));
    expect(find.text('时间、标题等修改请通过聊天告知助手'), findsOneWidget);
    expect(find.text('如需修改此任务，请通过聊天告知助手'), findsNothing);
  });
}
```

- [ ] **Step 2: 运行，确认失败**

Run: `cd frontend && flutter test test/task_detail_completion_test.dart 2>&1 | tail -15`
Expected: FAIL，找不到 `task-completion-toggle`。

- [ ] **Step 3: 替换详情页**

`frontend/lib/pages/calendar/task_detail_page.dart` 整个文件替换为（相比原文件的差异：改成 `ConsumerStatefulWidget`；新增 `_busy`、`_toggleCompletion`、`_completionRow`；在层级标签之后插入勾选行；底部提示文案）：

```dart
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../providers/calendar_provider.dart';
import '../../services/api_error.dart';
import '../../services/api_service.dart';
import '../../models/task.dart';
import '../../theme/app_theme.dart';

class TaskDetailPage extends ConsumerStatefulWidget {
  final String taskId;
  const TaskDetailPage({super.key, required this.taskId});

  @override
  ConsumerState<TaskDetailPage> createState() => _TaskDetailPageState();
}

class _TaskDetailPageState extends ConsumerState<TaskDetailPage> {
  Map<String, dynamic>? _detail;
  bool _loading = true;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final detail = await ApiService().getTaskDetail(widget.taskId);
      setState(() {
        _detail = detail;
        _loading = false;
      });
    } catch (e) {
      setState(() => _loading = false);
    }
  }

  Future<void> _toggleCompletion(Task task) async {
    if (_busy) return;
    final target = !task.isCompleted;
    final previous = _detail!['status'];
    setState(() {
      _busy = true;
      _detail!['status'] = target ? 2 : 1;
    });
    try {
      await ref.read(calendarProvider.notifier).setTaskCompleted(widget.taskId, target);
    } catch (e) {
      if (mounted) {
        setState(() => _detail!['status'] = previous);
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(errorMessageOf(e))));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('任务详情')),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _detail == null
              ? const Center(child: Text('任务不存在'))
              : SingleChildScrollView(
                  padding: const EdgeInsets.all(20),
                  child: _buildDetail(),
                ),
    );
  }

  Widget _buildDetail() {
    final c = context.colors;
    final task = Task.fromJson(_detail!);
    final ancestors = (_detail!['ancestors'] as List<dynamic>? ?? [])
        .map((a) => Task.fromJson(a as Map<String, dynamic>))
        .where((a) => a.id != task.id)
        .toList();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        // 层级链路
        if (ancestors.isNotEmpty) ...[
          Text('来源链路', style: AppText.caption.copyWith(color: c.textWeak)),
          const SizedBox(height: 8),
          _buildBreadcrumb(ancestors, task),
          const SizedBox(height: 20),
        ],
        // 标题
        Text(task.title, style: AppText.title.copyWith(color: c.textPrimary)),
        const SizedBox(height: 8),
        // 层级标签
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
          decoration: BoxDecoration(
            color: c.primarySoft,
            borderRadius: AppRadius.sm,
          ),
          child: Text(
            '${task.levelName}级任务',
            style: AppText.caption.copyWith(color: c.primary),
          ),
        ),
        const SizedBox(height: 16),
        // 勾选完成：只给未取消的日级任务
        if (task.level == 4 && !task.isCancelled) ...[
          _completionRow(task),
          const SizedBox(height: 16),
        ],
        // 时间信息
        if (task.startTime != null) ...[
          _infoRow(Icons.access_time, '时间段', '${task.startTime} - ${task.endTime ?? ''}'),
        ],
        _infoRow(Icons.date_range, '覆盖日期', task.periodStart == task.periodEnd
            ? task.periodStart
            : '${task.periodStart} 至 ${task.periodEnd}'),
        if (task.estimatedDurationMin != null)
          _infoRow(Icons.timer_outlined, '预计耗时', '约 ${task.estimatedDurationMin} 分钟'),
        _infoRow(Icons.info_outline, '状态', task.displayStatus),
        if (task.description != null && task.description!.isNotEmpty) ...[
          const SizedBox(height: 16),
          Text('备注', style: AppText.caption.copyWith(color: c.textWeak)),
          const SizedBox(height: 8),
          Text(task.description!),
        ],
        const SizedBox(height: 32),
        Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: c.subtle,
            borderRadius: AppRadius.md,
          ),
          child: Row(
            children: [
              Icon(Icons.info_outline, size: 16, color: c.textWeak),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  '时间、标题等修改请通过聊天告知助手',
                  style: AppText.caption.copyWith(color: c.textWeak),
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }

  Widget _completionRow(Task task) {
    final c = context.colors;
    final done = task.isCompleted;
    return Semantics(
      button: true,
      checked: done,
      child: Material(
        color: done ? c.successSoft : c.subtle,
        borderRadius: AppRadius.md,
        child: InkWell(
          key: const Key('task-completion-toggle'),
          borderRadius: AppRadius.md,
          onTap: () => _toggleCompletion(task),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
            child: Row(
              children: [
                Icon(
                  done ? Icons.check_circle_rounded : Icons.radio_button_unchecked_rounded,
                  color: done ? c.success : c.textWeak,
                ),
                const SizedBox(width: 12),
                Text(
                  done ? '已完成' : '标记为已完成',
                  style: AppText.bodyStrong.copyWith(color: done ? c.success : c.textPrimary),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildBreadcrumb(List<Task> ancestors, Task current) {
    final c = context.colors;
    final all = [...ancestors.reversed, current];
    return Wrap(
      spacing: 4,
      runSpacing: 4,
      children: all.asMap().entries.map((e) {
        final isLast = e.key == all.length - 1;
        return Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
              decoration: BoxDecoration(
                color: isLast ? c.primarySoft : c.subtle,
                borderRadius: AppRadius.sm,
              ),
              child: Text(
                '${e.value.levelName}: ${e.value.title}',
                style: AppText.caption.copyWith(color: isLast ? c.primary : c.textSecondary),
              ),
            ),
            if (!isLast)
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 2),
                child: Icon(Icons.chevron_right, size: 16, color: c.textWeak),
              ),
          ],
        );
      }).toList(),
    );
  }

  Widget _infoRow(IconData icon, String label, String value) {
    final c = context.colors;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Row(
        children: [
          Icon(icon, size: 18, color: c.textSecondary),
          const SizedBox(width: 12),
          Text('$label：', style: AppText.body.copyWith(color: c.textWeak)),
          Expanded(child: Text(value, style: AppText.body.copyWith(color: c.textPrimary))),
        ],
      ),
    );
  }
}
```

- [ ] **Step 4: 运行，确认通过**

Run: `cd frontend && flutter test test/task_detail_completion_test.dart test/pending_task_opener_test.dart 2>&1 | tail -10 && flutter analyze --no-fatal-infos --no-fatal-warnings 2>&1 | tail -10`
Expected: 6 个新测试和既有测试 PASS；analyze 没有 error。

- [ ] **Step 5: 提交**

```bash
git add frontend/lib/pages/calendar/task_detail_page.dart frontend/test/task_detail_completion_test.dart
git commit -m "勾选完成：详情页给日级任务加勾选行，失败回滚并提示"
```

---

### Task 3.2: 日历卡片勾选圈

**Files:**
- Modify: `frontend/lib/pages/calendar/calendar_page.dart`（顶部 import；从 `class _TaskCard extends StatelessWidget {` 到文件末尾整段替换）
- Create: `frontend/test/calendar_card_completion_test.dart`

**Interfaces:**
- Consumes: `calendarProvider` 的 `setTaskCompleted`（2.4）、`errorMessageOf`。
- Produces: 卡片上 `ValueKey('task-check-<id>')` 的勾选圈（命中范围 44 × 44）、已取消任务的 `ValueKey('task-cancelled-<id>')` 图标。

- [ ] **Step 1: 写失败的测试**

`frontend/test/calendar_card_completion_test.dart`：

```dart
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/models/task.dart';
import 'package:mysecretary/pages/calendar/calendar_page.dart';
import 'package:mysecretary/providers/calendar_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/billing_fakes.dart' show apiError;
import 'support/fake_http.dart';
import 'support/task_fixtures.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final now = DateTime.now();
  final today = '${now.year}-${now.month.toString().padLeft(2, '0')}-${now.day.toString().padLeft(2, '0')}';
  late List<(String, bool)> calls;

  setUp(() => calls = []);

  Future<void> pumpCalendar(WidgetTester tester, Task task, {Future<Task> Function(String, bool)? setCompletion}) async {
    tester.view.physicalSize = const Size(800, 1600);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);
    FlutterSecureStorage.setMockInitialValues({});
    ApiService().init(httpClientAdapter: FakeHttp()..body = {'tasks': [taskToJson(task)], 'marks': {}});
    final notifier = CalendarNotifier(
      fetchUpcoming: () async => [],
      syncCalendar: (_) async => false,
      scheduleReminders: (_) async {},
      reportAck: (_, __, ___) async {},
      setCompletion: setCompletion ??
          (id, done) async {
            calls.add((id, done));
            return makeTask(id: id, status: done ? 2 : 1);
          },
    );
    final router = GoRouter(routes: [
      GoRoute(path: '/', builder: (_, __) => const CalendarPage()),
      GoRoute(path: '/task/:id', builder: (_, state) => Scaffold(body: Text('详情 ${state.pathParameters['id']}'))),
    ]);
    await tester.pumpWidget(ProviderScope(
      overrides: [calendarProvider.overrideWith((ref) => notifier)],
      child: MaterialApp.router(theme: AppTheme.light, routerConfig: router),
    ));
    await tester.pumpAndSettle();
  }

  Finder check(String id) => find.byKey(ValueKey('task-check-$id'));

  testWidgets('点勾选圈：卡片立即显示为已完成，当天摘要更新，不打开详情', (tester) async {
    await pumpCalendar(tester, makeTask(id: 't1', periodStart: today));
    expect(find.text('0 / 1 项已完成'), findsOneWidget);
    expect(find.descendant(of: check('t1'), matching: find.byIcon(Icons.check_rounded)), findsNothing);

    await tester.tap(check('t1'));
    await tester.pumpAndSettle();

    expect(find.text('1 / 1 项已完成'), findsOneWidget);
    expect(find.descendant(of: check('t1'), matching: find.byIcon(Icons.check_rounded)), findsOneWidget);
    expect(find.text('详情 t1'), findsNothing);
    expect(calls, [('t1', true)]);
  });

  testWidgets('已完成的卡片再点勾选圈：取消勾选', (tester) async {
    await pumpCalendar(tester, makeTask(id: 't1', periodStart: today, status: 2));
    expect(find.text('1 / 1 项已完成'), findsOneWidget);

    await tester.tap(check('t1'));
    await tester.pumpAndSettle();

    expect(find.text('0 / 1 项已完成'), findsOneWidget);
    expect(calls, [('t1', false)]);
  });

  testWidgets('点卡片其余部分：打开详情页，完成状态不变', (tester) async {
    await pumpCalendar(tester, makeTask(id: 't1', title: '开会', periodStart: today));

    await tester.tap(find.text('开会'));
    await tester.pumpAndSettle();

    expect(find.text('详情 t1'), findsOneWidget);
    expect(calls, isEmpty);
  });

  testWidgets('已取消的任务：没有勾选圈，显示取消图标，点击图标不会改状态', (tester) async {
    await pumpCalendar(tester, makeTask(id: 't1', periodStart: today, status: 3));

    expect(check('t1'), findsNothing);
    expect(find.byKey(const ValueKey('task-cancelled-t1')), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('task-cancelled-t1')));
    await tester.pumpAndSettle();

    expect(calls, isEmpty);
  });

  testWidgets('接口失败：卡片回到点击之前，并提示失败原因', (tester) async {
    await pumpCalendar(tester, makeTask(id: 't1', periodStart: today), setCompletion: (_, __) async => throw apiError(400, {'message': '该任务不能勾选完成'}));

    await tester.tap(check('t1'));
    await tester.pumpAndSettle();

    expect(find.text('0 / 1 项已完成'), findsOneWidget);
    expect(find.text('该任务不能勾选完成'), findsOneWidget);
  });

  testWidgets('勾选圈的可点击范围不小于 44 × 44', (tester) async {
    await pumpCalendar(tester, makeTask(id: 't1', periodStart: today));

    final size = tester.getSize(check('t1'));

    expect(size.width, greaterThanOrEqualTo(44));
    expect(size.height, greaterThanOrEqualTo(44));
  });
}
```

- [ ] **Step 2: 运行，确认失败**

Run: `cd frontend && flutter test test/calendar_card_completion_test.dart 2>&1 | tail -15`
Expected: FAIL，找不到 `task-check-t1`。

- [ ] **Step 3: 改日历页**

`frontend/lib/pages/calendar/calendar_page.dart` 顶部 import 区加一行（放在 `../../models/task.dart` 之后）：

```dart
import '../../services/api_error.dart';
```

把 `class _TaskCard extends StatelessWidget {` 起、到文件末尾的全部内容（`_TaskCard` 是文件里最后一个类）替换为：

```dart
class _TaskCard extends StatelessWidget {
  final Task task;
  const _TaskCard({required this.task});

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final isDone = task.isCompleted;
    final isCancelled = task.isCancelled;

    return Card(
      margin: EdgeInsets.zero,
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: () => context.push('/task/${task.id}'),
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Row(
            children: [
              Container(
                width: 4,
                height: 52,
                decoration: BoxDecoration(
                  color: isDone
                      ? c.success
                      : isCancelled
                          ? c.disabled
                          : c.primary,
                  borderRadius: AppRadius.full,
                ),
              ),
              const SizedBox(width: 4),
              _CompletionCircle(task: task),
              const SizedBox(width: 4),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      task.title,
                      style: AppText.bodyStrong.copyWith(
                        color: isDone || isCancelled ? c.textWeak : c.textPrimary,
                        decoration: isDone ? TextDecoration.lineThrough : null,
                        decorationColor: c.textWeak,
                      ),
                    ),
                    if (task.startTime != null) ...[
                      const SizedBox(height: 5),
                      Row(
                        children: [
                          Icon(Icons.access_time_rounded, size: 12, color: c.textWeak),
                          const SizedBox(width: 4),
                          Text(
                            '${task.startTime}${task.endTime != null ? ' - ${task.endTime}' : ''}',
                            style: AppText.caption.copyWith(color: c.textWeak),
                          ),
                          if (task.estimatedDurationMin != null) ...[
                            const SizedBox(width: 8),
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
                              decoration: BoxDecoration(
                                color: c.primarySoft,
                                borderRadius: AppRadius.sm,
                              ),
                              child: Text(
                                '约${task.estimatedDurationMin}分钟',
                                style: AppText.micro.copyWith(color: c.primary),
                              ),
                            ),
                          ],
                        ],
                      ),
                    ],
                  ],
                ),
              ),
              Icon(Icons.chevron_right_rounded, color: c.disabled, size: 20),
            ],
          ),
        ),
      ),
    );
  }
}

// 卡片左侧的勾选圈：圈本身 26px，可点击范围 44px，边框颜色表示未确认/进行中/未开始
class _CompletionCircle extends ConsumerWidget {
  final Task task;
  const _CompletionCircle({required this.task});

  Future<void> _toggle(BuildContext context, WidgetRef ref) async {
    final messenger = ScaffoldMessenger.of(context);
    try {
      await ref.read(calendarProvider.notifier).setTaskCompleted(task.id, !task.isCompleted);
    } catch (e) {
      messenger.showSnackBar(SnackBar(content: Text(errorMessageOf(e))));
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final c = context.colors;

    if (task.isCancelled) {
      return SizedBox(
        key: ValueKey('task-cancelled-${task.id}'),
        width: 44,
        height: 44,
        child: Icon(Icons.block_rounded, size: 22, color: c.disabled),
      );
    }

    final done = task.isCompleted;
    final status = task.displayStatus;
    final ring = status == '未确认'
        ? c.warning
        : status == '未开始'
            ? c.textWeak
            : c.primary;

    return Semantics(
      button: true,
      checked: done,
      label: '标记「${task.title}」为已完成',
      child: GestureDetector(
        key: ValueKey('task-check-${task.id}'),
        behavior: HitTestBehavior.opaque,
        onTap: () => _toggle(context, ref),
        child: SizedBox(
          width: 44,
          height: 44,
          child: Center(
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 150),
              width: 26,
              height: 26,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: done ? c.success : Colors.transparent,
                border: Border.all(color: done ? c.success : ring, width: 2),
              ),
              child: done ? Icon(Icons.check_rounded, size: 16, color: c.onPrimary) : null,
            ),
          ),
        ),
      ),
    );
  }
}
```

- [ ] **Step 4: 运行，确认通过**

Run: `cd frontend && flutter test test/calendar_card_completion_test.dart 2>&1 | tail -15 && flutter analyze --no-fatal-infos --no-fatal-warnings 2>&1 | tail -10`
Expected: 6 个测试 PASS；analyze 没有 error，也没有新增的 `unused_local_variable`。

- [ ] **Step 5: 提交**

```bash
git add frontend/lib/pages/calendar/calendar_page.dart frontend/test/calendar_card_completion_test.dart
git commit -m "勾选完成：日历卡片的状态点改成勾选圈，已取消任务显示取消图标"
```

---

### Task 3.3: 详情页与日历页联动

**Files:**
- Modify: `frontend/test/support/fake_http.dart`（新增 `bodyOf`）
- Create: `frontend/test/calendar_completion_flow_test.dart`

**Interfaces:**
- Consumes: 3.1 的详情页、3.2 的日历页、2.2 的真实 `ApiService.setTaskCompletion`（走假服务端）。
- Produces: `FakeHttp.bodyOf`：按请求计算回复内容，优先于 `body`。

这一步是联动测试：实现已随 3.1、3.2 落地，测试写完应立即通过；目的是锁住「从详情页返回后日历页一致」和「从通知进详情、再打开日历」两个规格场景。

- [ ] **Step 1: 给 `FakeHttp` 加按请求回复**

`frontend/test/support/fake_http.dart`：在 `Object body = ...;` 之后加一行字段，并改 `fetch` 里的 `jsonEncode(body)`：

```dart
  Object Function(RequestOptions options)? bodyOf;
```
```dart
      jsonEncode(bodyOf?.call(options) ?? body),
```

- [ ] **Step 2: 写联动测试**

`frontend/test/calendar_completion_flow_test.dart`：

```dart
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/pages/calendar/calendar_page.dart';
import 'package:mysecretary/pages/calendar/task_detail_page.dart';
import 'package:mysecretary/providers/calendar_provider.dart';
import 'package:mysecretary/services/api_service.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/fake_http.dart';
import 'support/task_fixtures.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final now = DateTime.now();
  final today = '${now.year}-${now.month.toString().padLeft(2, '0')}-${now.day.toString().padLeft(2, '0')}';
  final toggle = find.byKey(const Key('task-completion-toggle'));
  late int serverStatus;

  // 一个会记住状态的假服务端：一条今天的任务 t1
  Object serve(RequestOptions o) {
    final current = makeTask(id: 't1', title: '开会', periodStart: today, status: serverStatus);
    if (o.method == 'PATCH' && o.path == '/tasks/t1/completion') {
      serverStatus = (o.data as Map)['completed'] == true ? 2 : 1;
      return taskToJson(makeTask(id: 't1', title: '开会', periodStart: today, status: serverStatus));
    }
    if (o.path == '/tasks/t1') return {...taskToJson(current), 'ancestors': []};
    if (o.path == '/tasks') return {'tasks': [taskToJson(current)]};
    return {'marks': {}, 'tasks': []};
  }

  Future<GoRouter> pumpApp(WidgetTester tester, {required String initialLocation}) async {
    tester.view.physicalSize = const Size(800, 1600);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);
    serverStatus = 1;
    FlutterSecureStorage.setMockInitialValues({});
    ApiService().init(httpClientAdapter: FakeHttp()..bodyOf = serve);
    final notifier = CalendarNotifier(
      fetchUpcoming: () async => [],
      syncCalendar: (_) async => false,
      scheduleReminders: (_) async {},
      reportAck: (_, __, ___) async {},
    );
    final router = GoRouter(initialLocation: initialLocation, routes: [
      GoRoute(path: '/', builder: (_, __) => const CalendarPage()),
      GoRoute(path: '/task/:id', builder: (_, state) => TaskDetailPage(taskId: state.pathParameters['id']!)),
    ]);
    await tester.pumpWidget(ProviderScope(
      overrides: [calendarProvider.overrideWith((ref) => notifier)],
      child: MaterialApp.router(theme: AppTheme.light, routerConfig: router),
    ));
    await tester.pumpAndSettle();
    return router;
  }

  testWidgets('日历页进详情页勾选、再返回：摘要和卡片与详情页一致，不需要手动刷新', (tester) async {
    await pumpApp(tester, initialLocation: '/');
    expect(find.text('0 / 1 项已完成'), findsOneWidget);

    await tester.tap(find.text('开会'));
    await tester.pumpAndSettle();
    await tester.tap(toggle);
    await tester.pumpAndSettle();
    expect(serverStatus, 2);

    await tester.pageBack();
    await tester.pumpAndSettle();

    expect(find.text('1 / 1 项已完成'), findsOneWidget);
    expect(find.descendant(of: find.byKey(const ValueKey('task-check-t1')), matching: find.byIcon(Icons.check_rounded)), findsOneWidget);
  });

  testWidgets('从通知直接进详情页勾选（日历页还没加载过这一天），随后打开日历页：任务显示为已完成', (tester) async {
    final router = await pumpApp(tester, initialLocation: '/task/t1');

    await tester.tap(toggle);
    await tester.pumpAndSettle();
    expect(serverStatus, 2);

    router.go('/');
    await tester.pumpAndSettle();

    expect(find.text('1 / 1 项已完成'), findsOneWidget);
  });
}
```

- [ ] **Step 3: 运行，确认通过**

Run: `cd frontend && flutter test test/calendar_completion_flow_test.dart 2>&1 | tail -15`
Expected: 2 个测试 PASS。如果 `pageBack` 找不到返回按钮，改用 `Navigator.of(tester.element(find.byType(TaskDetailPage))).pop()`；断言不变。

- [ ] **Step 4: 确认用到 `FakeHttp` 的既有测试不回归**

Run: `cd frontend && flutter test 2>&1 | tail -8`
Expected: 全部 PASS。

- [ ] **Step 5: 提交**

```bash
git add frontend/test/support/fake_http.dart frontend/test/calendar_completion_flow_test.dart
git commit -m "勾选完成：测试锁定详情页与日历页联动，以及从通知进入详情后的场景"
```

---

### Task 4.1: 同步文档里的旧说法

**Files:**
- Modify: `README.md`（第 5 行）
- Modify: `docs/architecture.md`（第 64 行、第 154 行）

- [ ] **Step 1: README**

把 `README.md` 第 5 行

```
聊天是唯一的编辑入口，日历页只读：不用学任何表单，也不会有「手动改了一半又被 AI 覆盖」的困扰。
```

替换为

```
聊天是任务编辑的唯一入口：不用学任何表单，也不会有「手动改了一半又被 AI 覆盖」的困扰。唯一的例外是日级任务的勾选框，在日历页或任务详情页做完一件事顺手点掉就行。
```

- [ ] **Step 2: docs/architecture.md**

第 64 行 `tasks` 一行替换为：

```
| `tasks` | 年/月/周/日四级任务的查询；任务内容的写入只走聊天，唯一的例外是客户端可以勾选日级任务的完成状态（`PATCH /tasks/:id/completion`，只改状态，不进撤销批次）；记录任务改动批次供「撤销上一次修改」整批回退 |
```

第 154 行，把 `所以聊天里改了任务，通知会跟着变；` 替换为 `所以聊天里改了任务、或在详情页和日历页勾选了完成，通知都会跟着变（勾选只重取任务并重排通知，不重写系统日历、不上报同步确认）；`。

- [ ] **Step 3: 核对 `docs/agent-architecture.md` 没有同类说法**

Run: `grep -rn "日历页只读\|写入只走聊天\|唯一的编辑入口" README.md docs`
Expected: 没有输出。`docs/agent-architecture.md` 如果有「聊天是唯一写入」一类说法，按同样的口径改并补进这次提交。

- [ ] **Step 4: 提交**

```bash
git add README.md docs
git commit -m "勾选完成：同步 README 和架构文档里「日历页只读」的说法"
```

---

### Task 4.2: 归档之后改主规格的 Purpose

**Files:**
- Modify: `openspec/specs/task/hierarchy/spec.md`（第 3 行）

这一步在变更归档、增量规格同步进主规格之后做（Task 5.4 的发布完成后用 `/opsx:archive` 归档）。增量规格改不了已有规格的 Purpose，所以要直接改主规格。

- [ ] **Step 1: 改第 3 行**

把

```
为用户提供年/月/周/日四级任务体系：用户通过 AI 聊天创建和管理任务，客户端通过只读 REST 接口查询层级结构、日历打点和任务详情。每条任务属于且仅属于一个用户，聊天是唯一写入路径。
```

替换为

```
为用户提供年/月/周/日四级任务体系：用户通过 AI 聊天创建和管理任务，客户端通过 REST 接口查询层级结构、日历打点和任务详情，并可直接勾选日级任务的完成状态。每条任务属于且仅属于一个用户，任务内容的编辑只走聊天。
```

- [ ] **Step 2: 验证**

Run: `grep -n "唯一写入路径" openspec/specs/task/hierarchy/spec.md; openspec validate --specs 2>&1 | tail -5`
Expected: grep 没有输出；规格校验通过。

- [ ] **Step 3: 提交**

```bash
git add openspec/specs/task/hierarchy/spec.md
git commit -m "勾选完成：主规格 Purpose 不再写「聊天是唯一写入路径」"
```

---

### Task 4.3: `openspec/config.yaml` 项目背景（先征得同意）

**Files:**
- Modify: `openspec/config.yaml`（第 7 行）

`config.yaml` 属于工作流配置，**动手前先问用户并等明确同意**；没有同意就跳过，不算失败。

- [ ] **Step 1: 征得同意后，把第 7 行**

```
    - 聊天是唯一的数据编辑入口；日历页只读。
```

替换为

```
    - 聊天是任务内容的唯一编辑入口；日历页和任务详情页上只能勾选日级任务的完成状态，其余只读。
```

- [ ] **Step 2: 验证**

Run: `grep -n "日历页只读" openspec/config.yaml`
Expected: 没有输出。

- [ ] **Step 3: 提交**

```bash
git add openspec/config.yaml
git commit -m "勾选完成：项目背景里同步勾选完成的例外"
```

---

### Task 5.1: 变更文档校验

- [ ] **Step 1: 严格校验**

Run: `openspec validate add-task-completion-checkbox --strict`
Expected: `Change 'add-task-completion-checkbox' is valid`。

---

### Task 5.2: 前端整体通过

- [ ] **Step 1: 全量分析和测试**

Run: `cd frontend && flutter analyze --no-fatal-infos --no-fatal-warnings 2>&1 | tail -10 && flutter test 2>&1 | tail -8`
Expected: 没有 error，测试全部通过，既有测试不回归。

- [ ] **Step 2: 后端再跑一次全量**

Run: `cd backend && npm test 2>&1 | tail -8 && npm run lint 2>&1 | tail -5`
Expected: 通过。

---

### Task 5.3: 真机或模拟器手动验证

没有自动化代码。后端指向本地（`flutter run --dart-define=API_BASE_URL=http://<本机>:3000/api`，本地后端 `cd backend && npm run start:dev`），准备一个测试账号，在聊天里建几条任务：一条今天 2 分钟后开始的日级任务、一条已经过了结束时间的任务（未确认）、一条明天的任务、一条月任务；再让助手取消其中一条日级任务。逐条记录结果：

| 场景 | 预期 | 结果 |
|---|---|---|
| 日历页点未完成任务的勾选圈 | 立即变成绿底对勾、标题划线，摘要 `x / y 项已完成` 加一，没有打开详情 | |
| 再点一次 | 回到空心圈，摘要减一 | |
| 点卡片其余部分 | 打开详情，状态不变 | |
| 详情页勾选后返回日历页 | 卡片和摘要与详情页一致，不需要刷新 | |
| 年/月/周任务详情页 | 没有勾选行 | |
| 已取消的日级任务 | 卡片是取消图标、没有勾选圈；详情页没有勾选行 | |
| 关掉网络后勾选 | 回到点击之前，弹出网络连接失败的提示 | |
| 勾选未来的任务 | 允许，可以取消 | |
| 2 分钟后开始的任务：勾选完成 | 到点不弹通知 | |
| 再取消勾选（开始时刻还没到） | 到点弹通知 | |
| 先让助手改某任务标题、再手动勾选、再对助手说「撤销」 | 任务恢复旧标题且变回未完成（设计文档里的已知取舍） | |
| 深色和浅色主题下各看一次 | 空心圈的三种边框色（橙/蓝/灰）和绿色对勾都清晰可辨 | |
| 勾选不产生同步确认 | 服务端日历同步确认记录的行数在勾选前后不变 | |

任何一行没达到预期，回到对应任务修，再重测那一行。

---

### Task 5.4: 按顺序上线（拆成两个 PR）

后端部署（`deploy-backend.yml`）和 Android 发布（`release-android.yml`）都是合并到 `main` 时按改动路径触发、互相独立，同一个 PR 同时动后端和前端会让两条流水线同时跑，没有先后。设计要求先后端后客户端，所以拆成两个 PR。**推送和开 PR 之前先征得用户同意。**

- [ ] **Step 1: PR 1 只含后端和变更文档**

```bash
git log --oneline main..HEAD   # 找到 Task 1.4 之后最后一个后端提交的 sha
git push origin <最后一个后端提交的 sha>:refs/heads/add-task-completion-checkbox-backend
gh pr create --base main --head add-task-completion-checkbox-backend \
  --title "勾选完成：后端新增只改完成状态的接口" \
  --body "$(cat <<'EOF'
## 做了什么

- 新增 `PATCH /tasks/:id/completion`，请求体 `{ "completed": true | false }`，只改日级任务的 `status`（未完成和已完成互转）。
- 用带条件的一次更新，聊天同时取消任务时不会被覆盖；非日级、已取消、别人的任务分别返回 400、400、404。
- 勾选不进入撤销批次。不改表，不需要迁移。
- 带上变更文档 `openspec/changes/add-task-completion-checkbox/`。

## 发布顺序

客户端在下一个 PR 里单独发布，等这个 PR 部署并验证新接口之后再合并。

## 验证

- [x] `cd backend && npm test`（含新增的服务层和 HTTP 层测试）、`npm run lint`、`npm run build`
- [ ] 部署后用测试账号对一条日级任务调用新接口，得到 200
EOF
)"
```

- [ ] **Step 2: 合并后等后端部署完成，并验证新接口**

确认 `deploy-backend.yml` 跑完，然后用测试账号对一条日级任务调用新接口：

```bash
curl -s -X PATCH "https://mysecretary.curryxu.com/api/tasks/<任务编号>/completion" \
  -H "Authorization: Bearer <测试账号令牌>" -H "Content-Type: application/json" \
  -d '{"completed":true}'
```

Expected: 200，返回的任务 `status` 为 2；再发 `{"completed":false}` 恢复。

- [ ] **Step 3: PR 2 含前端、文档**

把本分支 rebase 到更新后的 `main`（后端提交已在其中），推送并开 PR，说明里写明后端已上线并验证。合并后 `release-android.yml` 自动构建并发布 APK。

- [ ] **Step 4: 归档**

两个 PR 都合并、Android 包发布之后，用 `/opsx:archive` 归档本变更，把增量规格同步进主规格，再做 Task 4.2（和用户同意后的 Task 4.3），归档提交单独走一个 PR（和 `#45` 的做法一致）。
