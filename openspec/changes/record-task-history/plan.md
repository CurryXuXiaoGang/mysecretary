# 记录任务的延期和完成时间（record-task-history）实现计划

> **给执行计划的智能体：** 必须使用 superpowers:subagent-driven-development 或 superpowers:executing-plans 逐个任务执行，并遵守 superpowers:test-driven-development。步骤用复选框（`- [ ]`）记录进度。做完一个任务，把 `tasks.md` 里对应的复选框也勾上，一起提交。

**目标：** 每条任务多记初定日期、延期次数、完成时间三项，勾选、聊天修改、夜间挪动、撤销四条路径都记得一致。

**架构：** `tasks` 表加三列。规则只写在 `backend/src/tasks/task-history.ts` 的 `withTaskHistory` 里：传入要改的字段，返回补上这三项的更新内容；三项的新值是 SQL 表达式，在同一条 UPDATE 里按更新前的那一行计算。勾选、聊天修改、夜间挪动都经过它。撤销按整行快照还原，只需要把三列加进字段清单。

**技术栈：** NestJS、TypeORM 1.1、PostgreSQL、vitest。不加依赖（`escapeLiteral` 来自已有的 `pg`）。

**规格：** `openspec/changes/record-task-history/` 下的 `proposal.md`、`design.md`、`specs/task/hierarchy/spec.md`、`specs/planning/nightly-batch/spec.md` 和 `tasks.md`，执行者要一起读。

## 全局约束

- **三列**（逐字）：`original_date date NULL`、`postpone_count smallint NOT NULL DEFAULT 0`、`completed_at timestamptz NULL`；实体字段是 `originalDate`、`postponeCount`、`completedAt`。
- **延期**：只有日级任务（`level = 4`）的 `period_start` 改到更晚的日期才加 1。初定日期只在为空时写入改动前的日期，之后不再改。日期不变、提前、只改钟点，以及年、月、周任务，都不记。
- **完成时间**：从其他状态变为已完成时记下当时的时刻；已经是已完成时保留原值；变为未完成或已取消时清空。
- **按旧行计算**：三项的新值必须写在 UPDATE 里，不能先读出来再写回，否则会盖掉同时发生的勾选。
- **不做**：不回填旧数据；不改界面、接口路径、提示词和秘书的工具。
- **测试**：先写测试，看着它因为缺功能而失败，再写实现。测试要连本机 PostgreSQL，连不上时会被静默跳过，所以每次都确认输出里没有「无法准备测试库」，也没有 skipped（跑全部测试时有 1 条例外，见 Task 7）。
- **命令**：都从仓库根目录执行。用 `./node_modules/.bin/vitest`，不用 `npx`。后端测试不要和前端测试同时跑。
- **diff 代码块**：基于主线 `98a4fa3`，可以存成文件后在仓库根目录用 `git apply` 应用；对不上时照内容手改。
- **提交**：每个任务提交一次。推送和开 PR 之前先问用户；PR 由用户自己合并。

## 要改的文件

| 文件 | 动作 | 内容 | 任务 |
|---|---|---|---|
| `backend/migrations/2026-12-25-task-history.sql` | 新建 | 加三列 | 1 |
| `backend/src/tasks/entities/task.entity.ts` | 修改 | 三个字段 | 1 |
| `backend/src/tasks/task-history.ts` | 新建 | 三项怎么变的规则，只写在这里 | 2 |
| `backend/src/tasks/tasks.service.ts` | 修改 | 聊天修改、勾选两处接上规则 | 2、3 |
| `backend/src/tasks/task-undo.service.ts` | 修改 | 快照和还原带上三列 | 4 |
| `backend/src/batch-compute/batch-compute.service.ts` | 修改 | 夜间挪动接上规则 | 5 |
| `README.md`、`docs/`、`deploy/README.md`、`openspec/prd.md` | 修改 | 说明改成现状 | 6 |

测试：新建 `task-history.migration.spec.ts`、`task-history.spec.ts`；修改 `tasks.completion.service.spec.ts`、`tasks.completion.http.spec.ts`、`task-undo.service.spec.ts`、`batch-compute.service.spec.ts`。

## 和 tasks.md 的对应

| 计划 | tasks.md |
|---|---|
| Task 0 | （无，准备工作） |
| Task 1 | 1.1 |
| Task 2 | 2.1 |
| Task 3 | 2.2 |
| Task 4 | 2.3 |
| Task 5 | 2.4 |
| Task 6 | 3.1 |
| Task 7 | 3.2 |

## 规格场景由哪条测试覆盖

| 规格场景 | 测试 |
|---|---|
| 推后一天记一次延期；再次推后保留初定日期 | `task-history.spec.ts`「推后记一次延期…」 |
| 提前或只改钟点不计数 | `task-history.spec.ts`「提前、日期不变、只改钟点都不计数」 |
| 目标改日期不记延期 | `task-history.spec.ts`「月任务改到更晚的日期不记延期」 |
| 聊天里标记目标完成；重复标记完成保留原时刻 | `task-history.spec.ts`「标记完成记下时刻…」 |
| 勾选和取消勾选 | `tasks.completion.service.spec.ts`「完成时间：勾选时记下…」 |
| 撤销一次推后 | `task-undo.service.spec.ts`「撤销把初定日期…」 |
| 撤销上线前的改动 | `task-undo.service.spec.ts`「加这三项之前记下的快照…」 |
| 已有的任务不回填 | `task-history.migration.spec.ts`「已有的任务不回填…」 |
| 接口返回带上这三项 | `tasks.completion.http.spec.ts`「勾选和任务详情返回的任务…」 |
| 夜间挪动记一次延期；再次逾期 | `batch-compute.service.spec.ts`「昨天未完成的手动任务…」「再次逾期…」 |

## 这份计划验证过什么

下面的代码在仓库外的一份主线副本里按任务顺序跑过，仓库里的代码没有动。文中的失败和通过数量都是实际输出。

| | 改之前 | 改之后 |
|---|---|---|
| `src/tasks` 和 `src/batch-compute` | 224 条通过 | 237 条通过 |
| 后端全部测试 | — | 2681 条通过、1 条跳过（要连真实 AWS 的语音测试） |
| `tsc -p tsconfig.build.json` | — | 每个任务做完都通过 |
| `npm run lint` | 7 条警告、0 条错误 | 7 条警告、0 条错误 |

故意改错时，测试都能抓到：

| 改错的写法 | 失败的测试 |
|---|---|
| 只写迁移，实体忘了加字段 | 1 条 |
| 规则没接到聊天修改 | 2 条 |
| 完成时间先读出来再写回 | 1 条 |
| 日期不转义就拼进 SQL | 1 条 |
| 撤销没加三列 | 1 条 |
| 撤销没给旧快照补 0 | 1 条 |
| 规则没接到夜间挪动 | 2 条 |

---

### Task 0：准备

**文件：** 不改代码。

- [ ] **步骤 1：更新到最新主线**

```bash
git fetch origin main
git merge --ff-only origin/main
```

预期：快进成功（写计划时主线在 `98a4fa3`，当前分支没有自己的提交）。

- [ ] **步骤 2：提交变更文档**

```bash
git add openspec/changes/record-task-history
git commit -m "任务记录：初定日期、延期次数和完成时间的提案、规格、设计、任务和计划" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

- [ ] **步骤 3：装后端依赖，确认现有测试通过**

```bash
(cd backend && npm ci --legacy-peer-deps)
(cd backend && ./node_modules/.bin/vitest run src/tasks src/batch-compute)
```

预期：17 个文件、224 条全部通过。

---

### Task 1：`tasks` 表加三列（tasks.md 1.1）

**文件：**
- 新建：`backend/migrations/2026-12-25-task-history.sql`、`backend/src/tasks/task-history.migration.spec.ts`
- 修改：`backend/src/tasks/entities/task.entity.ts`

**接口：**
- 产出：`Task` 上的 `originalDate: string | null`、`postponeCount: number`、`completedAt: Date | null`，后面每个任务都要用。

线上靠迁移建列，开发和测试库靠实体自动建表，所以测试同时核对两边。

- [ ] **步骤 1：写测试**

新建 `backend/src/tasks/task-history.migration.spec.ts`：

```ts
import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';
import { User } from '../users/entities/user.entity';
import { Task } from './entities/task.entity';
import { seedTask, seedUser, taskRow } from './testing/task-seeds';

vi.setConfig({ testTimeout: 30_000 });

const SQL = readFileSync(join(__dirname, '../../migrations/2026-12-25-task-history.sql'), 'utf8');
const ds: DataSource | null = await createTestDataSource([User, Task]);

const columns = () =>
  ds!.query(
    `SELECT column_name, data_type, is_nullable FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'tasks'
       AND column_name IN ('original_date', 'postpone_count', 'completed_at')
     ORDER BY column_name`,
  );
// 测试库是按实体建的表，趁用例还没改动它先记下来
const fromEntity = ds ? await columns() : [];

describe.skipIf(!ds)('2026-12-25-task-history.sql', () => {
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  // 删掉这三列，回到迁移之前的样子
  beforeEach(async () => {
    await ds!.query(
      'ALTER TABLE tasks DROP COLUMN IF EXISTS original_date, DROP COLUMN IF EXISTS postpone_count, DROP COLUMN IF EXISTS completed_at',
    );
    await ds!.query('TRUNCATE tasks, users RESTART IDENTITY CASCADE');
  });

  it('加出三列，和实体定义一致（线上靠迁移建列，开发和测试库靠实体）', async () => {
    const expected = [
      { column_name: 'completed_at', data_type: 'timestamp with time zone', is_nullable: 'YES' },
      { column_name: 'original_date', data_type: 'date', is_nullable: 'YES' },
      { column_name: 'postpone_count', data_type: 'smallint', is_nullable: 'NO' },
    ];

    await ds!.query(SQL);

    expect(await columns()).toEqual(expected);
    expect(fromEntity).toEqual(expected);
  });

  it('已有的任务不回填：初定日期和完成时间为空，延期次数为 0', async () => {
    const user = await seedUser(ds!);
    const done = await seedTask(ds!, user, { status: 2 });

    await ds!.query(SQL);

    expect(await taskRow(ds!, done.id)).toMatchObject({ original_date: null, postpone_count: 0, completed_at: null });
  });

  it('重复执行不报错，已经记下的值不变', async () => {
    await ds!.query(SQL);
    const user = await seedUser(ds!);
    const task = await seedTask(ds!, user);
    await ds!.query('UPDATE tasks SET postpone_count = 3 WHERE id = $1', [task.id]);

    await ds!.query(SQL);

    expect((await taskRow(ds!, task.id)).postpone_count).toBe(3);
  });
});
```

- [ ] **步骤 2：运行，确认失败**

```bash
(cd backend && ./node_modules/.bin/vitest run src/tasks/task-history.migration.spec.ts)
```

预期：失败，`ENOENT: no such file or directory`，找不到迁移文件。

- [ ] **步骤 3：写迁移**

新建 `backend/migrations/2026-12-25-task-history.sql`：

```sql
-- task-history: 给 tasks 表加三列，记录初定日期、延期次数和完成时间。
-- 幂等：ADD COLUMN IF NOT EXISTS，可以重复执行；已有的任务不回填。

ALTER TABLE tasks ADD COLUMN IF NOT EXISTS original_date  date        NULL;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS postpone_count smallint    NOT NULL DEFAULT 0;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS completed_at   timestamptz NULL;
```

- [ ] **步骤 4：再运行，确认只剩实体那条失败**

命令同步骤 2。预期：1 条失败、2 条通过，失败的是「加出三列，和实体定义一致」，实体那边是空数组。

- [ ] **步骤 5：实体加字段**

修改 `backend/src/tasks/entities/task.entity.ts`：

```diff
--- a/backend/src/tasks/entities/task.entity.ts
+++ b/backend/src/tasks/entities/task.entity.ts
@@ -93,6 +93,18 @@ export class Task {
   @Column({ name: 'plan_practice', type: 'varchar', length: 40, nullable: true })
   planPractice: string | null;
 
+  // 第一次延期之前的日期；没延期过为空，读的时候用 originalDate ?? periodStart
+  @Column({ name: 'original_date', type: 'date', nullable: true })
+  originalDate: string | null;
+
+  // 日级任务改到更晚日期的累计次数
+  @Column({ name: 'postpone_count', type: 'smallint', default: 0 })
+  postponeCount: number;
+
+  // 标记为已完成的时刻；未完成、已取消时为空
+  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true })
+  completedAt: Date | null;
+
   @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
   createdAt: Date;
 
```

- [ ] **步骤 6：再运行，确认通过**

命令同步骤 2。预期：3 条通过。

- [ ] **步骤 7：提交**

```bash
git add backend/migrations/2026-12-25-task-history.sql backend/src/tasks/entities/task.entity.ts backend/src/tasks/task-history.migration.spec.ts openspec/changes/record-task-history/tasks.md
git commit -m "任务记录：任务表加初定日期、延期次数、完成时间三列" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

### Task 2：聊天修改任务时维护三项（tasks.md 2.1）

**文件：**
- 新建：`backend/src/tasks/task-history.ts`、`backend/src/tasks/task-history.spec.ts`
- 修改：`backend/src/tasks/tasks.service.ts`（`updateTask`）

**接口：**
- 用到：Task 1 的三个字段。
- 产出：`withTaskHistory(fields: Partial<Task>): QueryDeepPartialEntity<Task>`，返回值直接交给 `repo.update`。Task 3 和 Task 5 要用。

- [ ] **步骤 1：写测试**

「修改还没写入时用户先勾了完成」这条，用一个没提交的事务占住这一行，等 `updateTask` 卡在行锁上再提交，用来守住「按旧行计算」。

新建 `backend/src/tasks/task-history.spec.ts`：

```ts
import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';
import { User } from '../users/entities/user.entity';
import { Task } from './entities/task.entity';
import { TaskUndoBatch } from './entities/task-undo-batch.entity';
import { TaskUndoOperation } from './entities/task-undo-operation.entity';
import { withTaskHistory } from './task-history';
import { TaskUndoService } from './task-undo.service';
import { TasksService } from './tasks.service';
import { seedTask, seedUser } from './testing/task-seeds';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([User, Task, TaskUndoBatch, TaskUndoOperation]);

describe.skipIf(!ds)('聊天修改任务时记下初定日期、延期次数和完成时间', () => {
  let tasks: TasksService;
  let user: string;

  beforeEach(async () => {
    await ds!.query('TRUNCATE task_undo_operations, task_undo_batches, tasks, users RESTART IDENTITY CASCADE');
    tasks = new TasksService(ds!.getRepository(Task), ds!, new TaskUndoService(ds!));
    user = await seedUser(ds!);
  });
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  const seedDay = async () =>
    String((await seedTask(ds!, user, { period_start: '2026-12-26', period_end: '2026-12-26' })).id);
  const seedMonth = async () =>
    String((await seedTask(ds!, user, { level: 2, period_start: '2026-12-01', period_end: '2026-12-31', start_time: null, end_time: null })).id);
  const moveTo = (id: string, date: string) => tasks.updateTask(id, user, { periodStart: date, periodEnd: date });

  it('推后记一次延期并记下初定日期；再推后次数加 1，初定日期不变', async () => {
    const id = await seedDay();

    expect(await moveTo(id, '2026-12-27')).toMatchObject({ periodStart: '2026-12-27', originalDate: '2026-12-26', postponeCount: 1 });
    expect(await moveTo(id, '2026-12-29')).toMatchObject({ periodStart: '2026-12-29', originalDate: '2026-12-26', postponeCount: 2 });
  });

  it('提前、日期不变、只改钟点都不计数', async () => {
    const id = await seedDay();

    await moveTo(id, '2026-12-25');
    await moveTo(id, '2026-12-25');
    const task = await tasks.updateTask(id, user, { startTime: '15:00', endTime: '16:00' });

    expect(task).toMatchObject({ periodStart: '2026-12-25', originalDate: null, postponeCount: 0 });
  });

  it('月任务改到更晚的日期不记延期', async () => {
    const id = await seedMonth();

    const task = await tasks.updateTask(id, user, { periodStart: '2027-01-01', periodEnd: '2027-01-31' });

    expect(task).toMatchObject({ periodStart: '2027-01-01', originalDate: null, postponeCount: 0 });
  });

  it('标记完成记下时刻，重复标记保留原时刻，改回未完成或取消时清空', async () => {
    const id = await seedMonth();
    const setStatus = async (status: number) => (await tasks.updateTask(id, user, { status })).completedAt;

    const first = await setStatus(2);
    expect(Math.abs(Date.now() - first!.getTime())).toBeLessThan(60_000);
    expect(await setStatus(2)).toEqual(first);
    expect(await setStatus(1)).toBeNull();

    expect(await setStatus(2)).not.toBeNull();
    expect(await setStatus(3)).toBeNull();
  });

  it('修改还没写入时用户先勾了完成：保留勾选记下的完成时间', async () => {
    const id = await seedDay();
    const checkedAt = new Date('2026-12-26T13:10:00.000Z');
    let pending: Promise<Task>;

    await ds!.transaction(async (checkbox) => {
      await checkbox.query('UPDATE tasks SET status = 2, completed_at = $1 WHERE id = $2', [checkedAt, id]);
      pending = tasks.updateTask(id, user, { status: 2 });
      // 等到这次修改真的卡在行锁上，再让勾选先提交
      await vi.waitFor(async () => {
        const waiting = await ds!.query(
          `SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`,
        );
        expect(waiting).toHaveLength(1);
      }, 10_000);
    });

    expect((await pending!).completedAt).toEqual(checkedAt);
  });
});

describe('withTaskHistory', () => {
  it('日期可能来自模型，转义后才拼进 SQL', () => {
    const { postponeCount } = withTaskHistory({ periodStart: "2026-12-27' OR true --" });

    expect((postponeCount as () => string)()).toContain("< '2026-12-27'' OR true --'::date");
  });
});
```

- [ ] **步骤 2：运行，确认失败**

```bash
(cd backend && ./node_modules/.bin/vitest run src/tasks/task-history.spec.ts)
```

预期：失败，`Cannot find module './task-history'`。

- [ ] **步骤 3：写规则**

新建 `backend/src/tasks/task-history.ts`：

```ts
import { escapeLiteral } from 'pg';
import type { QueryDeepPartialEntity } from 'typeorm';
import type { Task } from './entities/task.entity';

// 改任务的字段之外，补上随之变化的初定日期、延期次数和完成时间（规则见规格 task/hierarchy）。
// 写成 SQL 表达式，按数据库里更新前的那一行算：先读出来再算的话，会盖掉同时发生的勾选
export function withTaskHistory(fields: Partial<Task>): QueryDeepPartialEntity<Task> {
  const set: QueryDeepPartialEntity<Task> = { ...fields };
  if (fields.status !== undefined) {
    set.completedAt = fields.status === 2 ? () => 'CASE WHEN status = 2 THEN completed_at ELSE now() END' : null;
  }
  if (fields.periodStart !== undefined) {
    // repo.update 不能给表达式另外绑定参数，日期又可能来自模型，所以转义后再拼
    const postponed = `level = 4 AND period_start < ${escapeLiteral(fields.periodStart)}::date`;
    set.postponeCount = () => `CASE WHEN ${postponed} THEN postpone_count + 1 ELSE postpone_count END`;
    set.originalDate = () => `CASE WHEN ${postponed} THEN COALESCE(original_date, period_start) ELSE original_date END`;
  }
  return set;
}
```

- [ ] **步骤 4：再运行，确认还没接上的两条失败**

命令同步骤 2。预期：2 条失败、4 条通过，失败的是「推后记一次延期…」和「标记完成记下时刻…」。

- [ ] **步骤 5：接到 `updateTask`**

修改 `backend/src/tasks/tasks.service.ts`：

```diff
--- a/backend/src/tasks/tasks.service.ts
+++ b/backend/src/tasks/tasks.service.ts
@@ -5,6 +5,7 @@ import { Repository, DataSource, In } from 'typeorm';
 import { Task } from './entities/task.entity';
 import { TaskChangeContext, TaskUndoService, UndoResult } from './task-undo.service';
 import { taskNotFound } from './task-errors';
+import { withTaskHistory } from './task-history';
 import {
   PAGE_CONTEXT_MAX_DESCRIPTION,
   PAGE_CONTEXT_MAX_TASKS,
@@ -162,7 +163,7 @@ export class TasksService {
       const existing = await repo.findOne({ where: { id: taskId, userId } });
       if (!existing) return null;
       const before = change ? await this.taskUndoService.snapshotTask(manager, taskId, userId) : null;
-      await repo.update({ id: taskId, userId }, fields);
+      await repo.update({ id: taskId, userId }, withTaskHistory(fields));
       const updated = await repo.findOne({ where: { id: taskId, userId } });
       if (change) {
         const after = await this.taskUndoService.snapshotTask(manager, taskId, userId);
```

- [ ] **步骤 6：运行任务模块的全部测试**

```bash
(cd backend && ./node_modules/.bin/vitest run src/tasks)
```

预期：12 个文件、78 条全部通过，其中 `task-history.spec.ts` 6 条。

- [ ] **步骤 7：提交**

```bash
git add backend/src/tasks/task-history.ts backend/src/tasks/task-history.spec.ts backend/src/tasks/tasks.service.ts openspec/changes/record-task-history/tasks.md
git commit -m "任务记录：聊天修改任务时记下延期和完成时间" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

### Task 3：勾选时维护完成时间（tasks.md 2.2）

**文件：**
- 修改：`backend/src/tasks/tasks.service.ts`（`setDailyTaskCompletion`）、`backend/src/tasks/tasks.completion.service.spec.ts`、`backend/src/tasks/tasks.completion.http.spec.ts`

**接口：**
- 用到：`withTaskHistory`（`tasks.service.ts` 里 Task 2 已经引入）。

- [ ] **步骤 1：写测试**

现有的 `withoutStatus` 比较「除状态以外的列都不变」，完成时间现在会跟着勾选变，所以也排除它。

修改 `backend/src/tasks/tasks.completion.service.spec.ts`：

```diff
--- a/backend/src/tasks/tasks.completion.service.spec.ts
+++ b/backend/src/tasks/tasks.completion.service.spec.ts
@@ -25,8 +25,8 @@ describe.skipIf(!ds)('设置日级任务完成状态（服务层）', () => {
     await destroyTestDataSource(ds);
   });
 
-  // 除 status 和 updated_at 之外的所有列
-  const withoutStatus = ({ status: _s, updated_at: _u, ...rest }: Record<string, any>) => rest;
+  // 除 status、completed_at 和 updated_at 之外的所有列
+  const withoutStatus = ({ status: _s, completed_at: _c, updated_at: _u, ...rest }: Record<string, any>) => rest;
 
   it('勾选完成：status 置 2，其他字段不变，返回更新后的任务', async () => {
     const user = await seedUser(ds!);
@@ -61,6 +61,17 @@ describe.skipIf(!ds)('设置日级任务完成状态（服务层）', () => {
     expect(withoutStatus(await taskRow(ds!, before.id))).toEqual(withoutStatus(before));
   });
 
+  it('完成时间：勾选时记下，重复勾选不变，取消勾选清空', async () => {
+    const user = await seedUser(ds!);
+    const id = String((await seedTask(ds!, user)).id);
+    const completedAt = async (completed: boolean) => (await tasks.setDailyTaskCompletion(id, user, completed)).completedAt;
+
+    const first = await completedAt(true);
+    expect(Math.abs(Date.now() - first!.getTime())).toBeLessThan(60_000);
+    expect(await completedAt(true)).toEqual(first);
+    expect(await completedAt(false)).toBeNull();
+  });
+
   it('月任务被拒绝：400，status 不变', async () => {
     const user = await seedUser(ds!);
     const month = await seedTask(ds!, user, { level: 2, title: '健身月', start_time: null, end_time: null });
@@ -76,7 +87,7 @@ describe.skipIf(!ds)('设置日级任务完成状态（服务层）', () => {
 
     await expect(tasks.setDailyTaskCompletion(String(cancelled.id), user, true)).rejects.toThrow('已取消的任务不能勾选完成');
     await expect(tasks.setDailyTaskCompletion(String(cancelled.id), user, false)).rejects.toThrow(BadRequestException);
-    expect((await taskRow(ds!, cancelled.id)).status).toBe(3);
+    expect(await taskRow(ds!, cancelled.id)).toEqual(cancelled);
   });
 
   it('别人的任务：404，对方任务不变', async () => {
```

修改 `backend/src/tasks/tasks.completion.http.spec.ts`：

```diff
--- a/backend/src/tasks/tasks.completion.http.spec.ts
+++ b/backend/src/tasks/tasks.completion.http.spec.ts
@@ -74,6 +74,17 @@ describe.skipIf(!ds)('PATCH /tasks/:id/completion（真实登录守卫，线上
     expect(row.title).toBe('晨跑');
   });
 
+  it('勾选和任务详情返回的任务都带初定日期、延期次数和完成时间', async () => {
+    const user = await seedUser(ds!);
+    const task = await seedTask(ds!, user);
+
+    const checked = (await complete(user, String(task.id), { completed: true })).body;
+    const detail = (await request(baseUrl).get(`/api/tasks/${task.id}`).set(auth(user))).body;
+
+    expect(checked).toMatchObject({ originalDate: null, postponeCount: 0, completedAt: expect.any(String) });
+    expect(detail).toMatchObject({ originalDate: null, postponeCount: 0, completedAt: checked.completedAt });
+  });
+
   it('取消勾选：200，status 回到 1', async () => {
     const user = await seedUser(ds!);
     const task = await seedTask(ds!, user, { status: 2 });
```

- [ ] **步骤 2：运行，确认失败**

```bash
(cd backend && ./node_modules/.bin/vitest run src/tasks/tasks.completion)
```

预期：2 条失败、19 条通过，失败的是「完成时间：勾选时记下…」和「勾选和任务详情返回的任务…」。

- [ ] **步骤 3：接到勾选**

修改 `backend/src/tasks/tasks.service.ts`：

```diff
--- a/backend/src/tasks/tasks.service.ts
+++ b/backend/src/tasks/tasks.service.ts
@@ -182,7 +182,7 @@ export class TasksService {
   async setDailyTaskCompletion(taskId: string, userId: string, completed: boolean): Promise<Task> {
     const result = await this.taskRepo.update(
       { id: taskId, userId, level: 4, status: In([1, 2]) },
-      { status: completed ? 2 : 1 },
+      withTaskHistory({ status: completed ? 2 : 1 }),
     );
     const task = await this.taskRepo.findOne({ where: { id: taskId, userId } });
     if (!task) throw new NotFoundException(t('task.notFound'));
```

- [ ] **步骤 4：再运行，确认通过**

命令同步骤 2。预期：21 条通过。

- [ ] **步骤 5：提交**

```bash
git add backend/src/tasks/tasks.service.ts backend/src/tasks/tasks.completion.service.spec.ts backend/src/tasks/tasks.completion.http.spec.ts openspec/changes/record-task-history/tasks.md
git commit -m "任务记录：勾选任务时记下完成时间" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

### Task 4：撤销时还原三项（tasks.md 2.3）

**文件：**
- 修改：`backend/src/tasks/task-undo.service.ts`、`backend/src/tasks/task-undo.service.spec.ts`

**接口：**
- 用到：Task 2 之后的 `updateTask` 会写这三项。

- [ ] **步骤 1：写测试**

修改 `backend/src/tasks/task-undo.service.spec.ts`：

```diff
--- a/backend/src/tasks/task-undo.service.spec.ts
+++ b/backend/src/tasks/task-undo.service.spec.ts
@@ -272,6 +272,33 @@ describe.skipIf(!ds)('任务撤销（一次对话整批回退）', () => {
     expect(await tasks.undoLastChange(userB)).toMatchObject({ done: true, reverted: { created: 1, updated: 0, deleted: 0 } });
   });
 
+  it('撤销把初定日期、延期次数和完成时间还原到那一批改动之前', async () => {
+    const user = await seedUser();
+    const id = String((await seedTask(user)).id);
+    const original = await taskRow(id);
+    await tasks.updateTask(id, user, { periodStart: '2026-12-21', periodEnd: '2026-12-21', status: 2 }, { userId: user, batchKey: 'b1' });
+    const afterFirst = await taskRow(id);
+    expect(afterFirst).toMatchObject({ postpone_count: 1, completed_at: expect.any(Date) });
+    await tasks.updateTask(id, user, { periodStart: '2026-12-22', periodEnd: '2026-12-22', status: 1 }, { userId: user, batchKey: 'b2' });
+
+    await tasks.undoLastChange(user);
+    expect(await taskRow(id)).toEqual(afterFirst);
+    await tasks.undoLastChange(user);
+    expect(await taskRow(id)).toEqual(original);
+  });
+
+  it('加这三项之前记下的快照里没有它们，照样能撤销，延期次数按 0 处理', async () => {
+    const user = await seedUser();
+    const id = String((await seedTask(user, { title: '旧标题' })).id);
+    await tasks.updateTask(id, user, { title: '新标题' }, { userId: user, batchKey: 'b1' });
+    await ds!.query(
+      `UPDATE task_undo_operations SET before_state = before_state - ARRAY['original_date', 'postpone_count', 'completed_at']`,
+    );
+
+    expect((await tasks.undoLastChange(user)).done).toBe(true);
+    expect(await taskRow(id)).toMatchObject({ title: '旧标题', original_date: null, postpone_count: 0, completed_at: null });
+  });
+
   it('修改或删除不存在的任务不产生撤销记录', async () => {
     const user = await seedUser();
     const change = { userId: user, batchKey: 'b1' };
```

- [ ] **步骤 2：运行，确认第一条失败**

```bash
(cd backend && ./node_modules/.bin/vitest run src/tasks/task-undo.service.spec.ts)
```

预期：1 条失败、9 条通过，失败的是「撤销把初定日期…」。旧快照那条这时会通过，因为还原还没碰这三列。

- [ ] **步骤 3：快照和还原带上三列**

修改 `backend/src/tasks/task-undo.service.ts`：

```diff
--- a/backend/src/tasks/task-undo.service.ts
+++ b/backend/src/tasks/task-undo.service.ts
@@ -63,6 +63,9 @@ const TASK_COLUMNS = [
   'plan_start_stage',
   'plan_started_on',
   'plan_practice',
+  'original_date',
+  'postpone_count',
+  'completed_at',
 ] as const;
 
 // 统一按文本取日期和时间，快照写回时不会因为时区换算把日期挪一天
@@ -91,6 +94,9 @@ function taskSelect(alias = ''): string {
     `${p}plan_start_stage`,
     `${p}plan_started_on::text AS plan_started_on`,
     `${p}plan_practice`,
+    `${p}original_date::text AS original_date`,
+    `${p}postpone_count`,
+    `${p}completed_at::text AS completed_at`,
   ].join(', ');
 }
 
```

- [ ] **步骤 4：再运行，确认旧快照那条失败**

命令同步骤 2。预期：1 条失败、9 条通过，失败的是「加这三项之前记下的快照…」，报 `null value in column "postpone_count" … violates not-null constraint`。不处理的话，上线后用户第一次撤销就会遇到这个错误。

- [ ] **步骤 5：旧快照的延期次数按 0 处理**

修改 `backend/src/tasks/task-undo.service.ts`：

```diff
--- a/backend/src/tasks/task-undo.service.ts
+++ b/backend/src/tasks/task-undo.service.ts
@@ -288,7 +288,8 @@ export class TaskUndoService {
   }
 
   private async restoreSnapshot(manager: EntityManager, snapshot: TaskSnapshot): Promise<void> {
-    const values = TASK_COLUMNS.map((column) => snapshot[column] ?? null);
+    // 加延期次数之前记下的快照里没有这一项，而这一列不能为空
+    const values = TASK_COLUMNS.map((column) => snapshot[column] ?? (column === 'postpone_count' ? 0 : null));
     const placeholders = TASK_COLUMNS.map((_, index) => `$${index + 1}`).join(', ');
     const updates = TASK_COLUMNS.filter((column) => column !== 'id')
       .map((column) => `${column} = EXCLUDED.${column}`)
```

- [ ] **步骤 6：再运行，确认通过**

命令同步骤 2。预期：10 条通过。

- [ ] **步骤 7：提交**

```bash
git add backend/src/tasks/task-undo.service.ts backend/src/tasks/task-undo.service.spec.ts openspec/changes/record-task-history/tasks.md
git commit -m "任务记录：撤销时还原延期和完成时间" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

### Task 5：夜间挪动时记延期（tasks.md 2.4）

**文件：**
- 修改：`backend/src/batch-compute/batch-compute.service.ts`（`rescheduleOverdue`）、`backend/src/batch-compute/batch-compute.service.spec.ts`

**接口：**
- 用到：Task 2 的 `withTaskHistory`。

- [ ] **步骤 1：写测试**

修改 `backend/src/batch-compute/batch-compute.service.spec.ts`：

```diff
--- a/backend/src/batch-compute/batch-compute.service.spec.ts
+++ b/backend/src/batch-compute/batch-compute.service.spec.ts
@@ -969,7 +969,8 @@ describe.skipIf(!ds)('夜间排期：重排逾期未完成的任务', () => {
       await ds!.query(
         `SELECT title, period_start::text AS date, period_end::text AS date_end,
                 to_char(start_time, 'HH24:MI') AS start, to_char(end_time, 'HH24:MI') AS "end",
-                status, source, parent_id, description, estimated_duration_min AS minutes
+                status, source, parent_id, description, estimated_duration_min AS minutes,
+                original_date::text AS original, postpone_count AS postponed
          FROM tasks WHERE id = $1`,
         [id],
       )
@@ -1003,7 +1004,7 @@ describe.skipIf(!ds)('夜间排期：重排逾期未完成的任务', () => {
 
     await run();
 
-    expect(await snap(id)).toEqual({ ...before, title: '[2026-12-22未完成]读书', date: TODAY, date_end: TODAY });
+    expect(await snap(id)).toEqual({ ...before, title: '[2026-12-22未完成]读书', date: TODAY, date_end: TODAY, original: D22, postponed: 1 });
     expect(await count(userId)).toBe(total);
   });
 
@@ -1159,7 +1160,7 @@ describe.skipIf(!ds)('夜间排期：重排逾期未完成的任务', () => {
     expect((await lastLog()).tasks_updated).toBe(0);
   });
 
-  it('再次逾期：挪过去仍未完成，第二天再挪，前缀保留最初的日期', async () => {
+  it('再次逾期：挪过去仍未完成，第二天再挪，前缀和初定日期保留最初的日期，延期次数为 2', async () => {
     const id = await insertTask(userId, {});
     await run();
     expect(await snap(id)).toMatchObject({ date: TODAY, title: '[2026-12-22未完成]读书' });
@@ -1167,7 +1168,7 @@ describe.skipIf(!ds)('夜间排期：重排逾期未完成的任务', () => {
     vi.setSystemTime(new Date('2026-12-23T18:00:00.000Z')); // 北京时间 2026-12-24 02:00
     await run();
 
-    expect(await snap(id)).toMatchObject({ date: D24, title: '[2026-12-22未完成]读书' });
+    expect(await snap(id)).toMatchObject({ date: D24, title: '[2026-12-22未完成]读书', original: D22, postponed: 2 });
     expect((await lastLog()).tasks_updated).toBe(1);
   });
 
```

- [ ] **步骤 2：运行，确认失败**

```bash
(cd backend && ./node_modules/.bin/vitest run src/batch-compute/batch-compute.service.spec.ts)
```

预期：2 条失败、48 条通过，失败的是「昨天未完成的手动任务…」和「再次逾期…」。

- [ ] **步骤 3：接到夜间挪动**

修改 `backend/src/batch-compute/batch-compute.service.ts`：

```diff
--- a/backend/src/batch-compute/batch-compute.service.ts
+++ b/backend/src/batch-compute/batch-compute.service.ts
@@ -6,6 +6,7 @@ import { StateGraph, Annotation, END } from '@langchain/langgraph';
 import { HumanMessage, SystemMessage } from '@langchain/core/messages';
 import { User } from '../users/entities/user.entity';
 import { Task } from '../tasks/entities/task.entity';
+import { withTaskHistory } from '../tasks/task-history';
 import { BatchComputeLog } from './entities/batch-compute-log.entity';
 import { LlmService } from '../chat/llm.service';
 import { buildManualSlots, overlapsManual } from './manual-task-conflict';
@@ -443,13 +444,13 @@ ${JSON.stringify(state.existingDayTasks.filter((t) => t.source === 1).map((t) =>
           try {
             const result = await this.taskRepo.update(
               { id: move.taskId, userId: state.userId, status: 1, periodStart: move.fromDate },
-              {
+              withTaskHistory({
                 periodStart: move.toDate,
                 periodEnd: move.toDate,
                 startTime: move.startTime,
                 endTime: move.endTime,
                 title: withOverduePrefix(task.title, move.fromDate, state.user.language),
-              },
+              }),
             );
             if (result.affected) moved++;
           } catch (err: unknown) {
```

- [ ] **步骤 4：再运行，确认通过**

命令同步骤 2。预期：50 条通过。

- [ ] **步骤 5：提交**

```bash
git add backend/src/batch-compute/batch-compute.service.ts backend/src/batch-compute/batch-compute.service.spec.ts openspec/changes/record-task-history/tasks.md
git commit -m "任务记录：夜间挪动过期任务时记一次延期" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

### Task 6：更新文档（tasks.md 3.1）

**文件：**
- 修改：`docs/database.md`、`docs/agent-architecture.md`、`README.md`、`deploy/README.md`、`openspec/prd.md`

- [ ] **步骤 1：改 5 处说法**

每处原文在文件里只出现一次，直接查找替换。第二处是因为「初定日期」现在专指新字段，而排序用的是挪动前那天的日期。

`docs/database.md`：

```text
原来：只会改过期未完成任务的日期、起止时间和标题（`source` 不变），不改别的
改成：只会改过期未完成任务的日期、起止时间和标题，并记一次延期（`source` 不变），不改别的
```

`docs/agent-architecture.md`：

```text
原来：按初定日期从早到晚逐条**原地**挪到
改成：按原日期从早到晚逐条**原地**挪到
```

`docs/agent-architecture.md`：

```text
原来：只改日期、起止时间和标题，标题前加 `[原日期未完成]`
改成：只改日期、起止时间和标题，并记一次延期（`tasks/task-history.ts`）；标题前加 `[原日期未完成]`
```

`README.md`：

```text
原来：唯一会改动你已有任务的地方，只改日期、钟点和标题。
改成：唯一会改动你已有任务的地方，只改日期、钟点和标题，并在后台记一次延期。
```

`openspec/prd.md`：

```text
原来：只改日期、钟点和标题，不调用模型
改成：只改日期、钟点和标题，并记一次延期，不调用模型
```

- [ ] **步骤 2：加字段说明和迁移记录**

`docs/database.md`，`tasks` 字段表里 `plan_practice` 那一行后面加：

```markdown
| `original_date` | 初定日期（`date`，可空）：日级任务第一次改到更晚日期之前的 `period_start`；没延期过为 NULL，读的时候用 `original_date ?? period_start` |
| `postpone_count` | 延期次数（`smallint`，默认 0）：日级任务改到更晚日期的累计次数，聊天里改的和夜间排期挪的都算；提前不算，年、月、周任务不记 |
| `completed_at` | 完成时间（`timestamptz`，可空）：标记为已完成的时刻；重复标记不变，改回未完成或取消时清空 |

`original_date`、`postpone_count`、`completed_at` 由 `backend/src/tasks/task-history.ts` 统一维护；加这三列之前的任务不回填。
```

`docs/database.md`，迁移表里 `2026-12-25-plugin-daily-pool.sql` 那一行后面加：

```markdown
| `2026-12-25-task-history.sql` | `tasks` 增加 `original_date`、`postpone_count`（默认 0）、`completed_at` 三列，已有的任务不回填 | 流水线在发布新镜像之前自动执行，不需要手工操作 |
```

`deploy/README.md`，迁移表里 `2026-12-25-plugin-daily-pool.sql` 那一行后面加：

```markdown
| `2026-12-25-task-history.sql` | 给 `tasks` 表加三列：`original_date date NULL`、`postpone_count smallint NOT NULL DEFAULT 0`、`completed_at timestamptz NULL`；`ADD COLUMN IF NOT EXISTS`，可重复执行，已有的任务不回填 | 流水线在发布新镜像之前自动执行，不需要手工操作 |
```

- [ ] **步骤 3：核对**

```bash
grep -c "记一次延期" README.md docs/database.md docs/agent-architecture.md openspec/prd.md
grep -c "original_date" docs/database.md deploy/README.md
```

预期：第一条每个文件都是 1；第二条 `docs/database.md` 是 3、`deploy/README.md` 是 1。再对照 `design.md` D1 的字段表，确认类型、默认值和含义一致。

- [ ] **步骤 4：提交**

```bash
git add README.md docs/database.md docs/agent-architecture.md deploy/README.md openspec/prd.md openspec/changes/record-task-history/tasks.md
git commit -m "任务记录：更新字段、迁移和夜间排期的说明" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

### Task 7：整体检查（tasks.md 3.2）

**文件：** 只勾 `tasks.md`。

- [ ] **步骤 1：后端全部测试、类型检查、lint**

```bash
(cd backend && ./node_modules/.bin/vitest run)
(cd backend && ./node_modules/.bin/tsc --noEmit -p tsconfig.build.json)
(cd backend && npm run lint)
```

预期：测试没有失败，写计划时是 154 个文件、2681 条通过、1 条跳过，主线有新测试时会更多。跳过的是要连真实 AWS 的语音测试，平时就不跑；`tsc` 没有输出；lint 是 7 条警告、0 条错误，和改之前一样。零星的 hook timeout 先单独重跑那个文件再判断。

- [ ] **步骤 2：校验变更文档并提交**

```bash
openspec validate record-task-history --strict
git add openspec/changes/record-task-history/tasks.md
git commit -m "任务记录：整体检查通过" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

预期：`Change 'record-task-history' is valid`。

- [ ] **步骤 3：告诉用户结果，问要不要推送和开 PR**

说明合并后流水线会先自动执行迁移，再发布新版本。这次在页面上看不到变化，上线后想核对的话，先征得用户同意，再对生产库跑一条只读汇总，只看数量：

```sql
SELECT count(*) FILTER (WHERE completed_at IS NOT NULL) AS completed,
       count(*) FILTER (WHERE postpone_count > 0) AS postponed
FROM tasks;
```
