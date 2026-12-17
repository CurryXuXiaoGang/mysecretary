# 夜间排期只补新日子 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 夜间排期只给「还没有系统任务的日子」写任务，窗口里已有系统任务（夜间排期 source=3 或历史上的拆解生成 source=2）的日子整天不动，不再改已有任务的时间。

**Architecture:** 新增一个纯函数 `buildPlannedDays`，从 `fetchData` 已经读进来的 `existingDayTasks` 里算出「已排好的日期集合」。`writeTasks` 开头算一次，写入循环里先判「落在已排好的日子」并丢弃，再判「与手动任务时间重叠」，两关都过才新建；整个「更新已有任务」分支删掉，`tasks_updated` 写 0。不改提示词、不改表结构、不改客户端。

**Tech Stack:** NestJS + TypeORM + PostgreSQL，LangGraph.js（夜间批量），vitest；连库的用例用本机 PostgreSQL（`createTestDataSource`，连不上会被跳过）。

**Spec:** 本计划实现 `openspec/changes/fill-new-days-only-in-nightly-batch/` 下的 `proposal.md`、`design.md`、`specs/planning/nightly-batch/spec.md` 和 `tasks.md`。执行者要同时读这些文件；本计划的任务编号与 `tasks.md` 一一对应。

## Global Constraints

规格里的数值和文案，所有任务都隐含遵守，值逐字照抄：

- **「已排好的日子」**：窗口（今天起 30 天，含两端）内某一天，只要有该用户 `level=4`、`source` 为 **2**（历史上的拆解生成）或 **3**（夜间排期）的任务，**不论 `status` 是 1、2 还是 3**，就整天不新建、不更新。`source=1`（手动任务，包含聊天里创建和拆解的任务）**不算**：只有手动任务的日子照常补。
- **只算一次**：已排好集合在 `writeTasks` 开头算一次，写入循环里**不更新**它。否则同一个新日子里模型生成的第 2、3 条任务会被误丢。
- **判断顺序**：先判「已排好」→ 丢弃并单独计数；再判「手动重叠」→ 沿用现有的 `skipped` 计数；两关都过才新建。
- **不再更新**：`writeTasks` 里没有任何 `update`；返回 `tasksUpdated: 0`；`batch_compute_logs.tasks_updated` 列保留，之后恒为 0。
- **日志格式**（逐字，测试按这些子串断言）：
  - 新增：`用户 <userId>：丢弃 <n> 个落在已排好日子上的生成任务`（只在 n > 0 时记）
  - 现有，不改：`用户 <userId>：跳过 <n> 个与手动日程时间重叠的生成任务`
- **不动的东西**：给模型的提示词、`fetchData`、`generateSchedule`、实体、迁移脚本、客户端、云端栈、聊天侧工具。
- **日期是字符串**：`tasks.period_start` 是 `date` 列，TypeORM 读出来是 `'YYYY-MM-DD'` 字符串，和模型输出的 `period_start` 同格式，所以集合和 `Map` 都直接用字符串作键（`manual-task-conflict.ts` 就是这样）。
- **代码风格**：中文注释只写「为什么」，一行；不加没用到的抽象。
- **测试约定**：测试文件与源文件同目录，`*.spec.ts`；Node 24（`.nvmrc`）；连库的用例需要本机 PostgreSQL（默认 `postgresql://localhost:5432/mysecretary_test`，可用 `TEST_DATABASE_URL` 改，库名必须以 `_test` 结尾）。**连不上库时用例会被静默跳过**，所以每次连库测试的输出都要确认没有「无法准备测试库」的警告、没有被跳过的用例。
- **所有命令从仓库根目录出发**，后端命令写成 `cd backend && …`。
- **提交**：信息用中文短句，格式 `夜间排期：<做了什么>`；不要 `--no-verify`；不推送、不开 PR，除非用户要求。

## 文件结构

| 文件 | 动作 | 职责 |
|---|---|---|
| `backend/src/batch-compute/planned-days.ts` | 新增 | 纯函数：从任务列表得出「已排好的日期集合」 |
| `backend/src/batch-compute/planned-days.spec.ts` | 新增 | 上面那个函数的单元测试，不连库 |
| `backend/src/batch-compute/batch-compute.service.ts` | 修改 | `writeTasks`：丢弃已排好日子上的生成任务，删掉更新分支，补丢弃日志 |
| `backend/src/batch-compute/batch-compute.service.spec.ts` | 修改 | 连库用例：新增规格场景，改写「更新」那条旧用例 |
| `README.md`、`docs/architecture.md`、`docs/agent-architecture.md`、`docs/database.md` | 修改 | 旧说法改成现状 |

## 与 tasks.md 的对照

| 计划里的任务 | tasks.md | 备注 |
|---|---|---|
| Task 0 | （无） | 开分支，把变更文件提交，确认基线是绿的 |
| Task 1.1 | 1.1 | 红灯先行：模块还不存在，测试失败；这一步不提交 |
| Task 1.2 | 1.2 | 实现并变绿，与 1.1 的测试一起提交 |
| Task 2.1 | 2.1 | 8 条新用例，其中 5 条先红（已有夜间任务、历史 source=2 拆解生成、已完成、已取消、连跑两晚），3 条锁定现有行为当前就绿；这一步不提交 |
| Task 2.2 | 2.2 | 改 `writeTasks`；改完后唯一红的是旧的「更新」用例，留给 2.4；这一步不提交 |
| Task 2.3 | 2.3 | 丢弃日志，红灯先行；这一步不提交 |
| Task 2.4 | 2.4 | 改写旧用例，整份 spec 变绿后，**2.1–2.4 一起提交一次**（中途任何一步单独提交都会让分支上有红的用例） |
| Task 3.1 – 3.4 | 3.1 – 3.4 | 每个文档一次提交 |
| Task 4.1 – 4.2 | 4.1 – 4.2 | 全量测试、类型检查、lint、`openspec validate` |
| Task 4.3 | 4.3 | 上线后第二天看线上日志，不是代码任务，由有生产库权限的人做 |

---

### Task 0: 开分支、提交变更文件、确认基线是绿的

**Files:** 无代码改动

- [ ] **Step 1: 开分支并提交变更文件**

```bash
git switch -c fill-new-days-only-in-nightly-batch
git add openspec/changes/fill-new-days-only-in-nightly-batch
git commit -m "夜间排期只补新日子：提案、设计、规格、任务和实施计划"
```

- [ ] **Step 2: 确认 PostgreSQL 和 Node 版本**

```bash
pg_isready
node -v
```

Expected: `accepting connections`；`v24.x`。

- [ ] **Step 3: 跑基线**

```bash
cd backend && npx vitest run src/batch-compute
```

Expected: 全部通过，输出里**没有**「无法准备测试库」的警告，也没有 skipped。记下通过的用例数（`manual-task-conflict.spec.ts` 和 `batch-compute.service.spec.ts` 加起来），后面只增不减（旧的「更新」用例改写后数量不变）。

---

### Task 1.1: 先写「已排好的日子」的单元测试（红）

**Files:**
- Create: `backend/src/batch-compute/planned-days.spec.ts`

**Interfaces:**
- Produces（测试里用到的签名，1.2 必须实现）：`buildPlannedDays(tasks: Array<Pick<Task, 'source' | 'periodStart'>>): Set<string>`，从 `./planned-days` 导出。

- [ ] **Step 1: 写测试**

```ts
import { describe, it, expect } from 'vitest';
import { buildPlannedDays } from './planned-days';

const task = (over: Record<string, unknown> = {}) => ({ source: 3, status: 1, periodStart: '2026-12-05', ...over });

describe('buildPlannedDays（窗口里哪些日子已经有系统任务）', () => {
  it('夜间排期任务（source=3）让它所在的日子算已排好', () => {
    expect(buildPlannedDays([task() as never])).toEqual(new Set(['2026-12-05']));
  });

  it('历史拆解生成任务（source=2）也算', () => {
    expect(buildPlannedDays([task({ source: 2 }) as never])).toEqual(new Set(['2026-12-05']));
  });

  it('手动任务（source=1）不算：只有手动任务的日子仍会被补', () => {
    expect(buildPlannedDays([task({ source: 1 }) as never]).size).toBe(0);
  });

  it.each([
    [1, '未完成'],
    [2, '已完成'],
    [3, '已取消'],
  ])('状态为 %i（%s）的系统任务也算', (status) => {
    expect(buildPlannedDays([task({ status }) as never]).has('2026-12-05')).toBe(true);
  });

  it('多个日期各自独立，同一天多条任务只记一次，手动任务所在的日子不进集合', () => {
    const result = buildPlannedDays([
      task({ periodStart: '2026-12-05' }),
      task({ periodStart: '2026-12-05', source: 2 }),
      task({ periodStart: '2026-12-07' }),
      task({ periodStart: '2026-12-06', source: 1 }),
    ] as never[]);
    expect([...result].sort()).toEqual(['2026-12-05', '2026-12-07']);
  });

  it('空输入返回空集合', () => {
    expect(buildPlannedDays([]).size).toBe(0);
  });
});
```

- [ ] **Step 2: 运行，确认红**

```bash
cd backend && npx vitest run src/batch-compute/planned-days.spec.ts
```

Expected: FAIL，原因是 `Failed to resolve import "./planned-days"`（模块还不存在）。不是别的错误。

不提交，留给 1.2。

---

### Task 1.2: 实现 `buildPlannedDays`（绿）

**Files:**
- Create: `backend/src/batch-compute/planned-days.ts`

**Interfaces:**
- Consumes: 1.1 的测试。
- Produces: `buildPlannedDays(tasks: Array<Pick<Task, 'source' | 'periodStart'>>): Set<string>`，2.2 在 `writeTasks` 里调用。

- [ ] **Step 1: 写实现**

```ts
import { Task } from '../tasks/entities/task.entity';

// 已经有系统任务（source=3 夜间排期，以及历史上的 source=2 拆解生成；任何状态）的日期。source=1 的日子不算，夜间排期仍要补。
export function buildPlannedDays(tasks: Array<Pick<Task, 'source' | 'periodStart'>>): Set<string> {
  const days = new Set<string>();
  for (const t of tasks) {
    if (t.source === 2 || t.source === 3) days.add(t.periodStart);
  }
  return days;
}
```

- [ ] **Step 2: 运行，确认绿**

```bash
cd backend && npx vitest run src/batch-compute/planned-days.spec.ts
```

Expected: PASS，8 条用例（`it.each` 的 3 条各算一条）。

- [ ] **Step 3: lint 并提交**

```bash
cd backend && npm run lint
git add backend/src/batch-compute/planned-days.ts backend/src/batch-compute/planned-days.spec.ts
git commit -m "夜间排期：新增判断「已排好的日子」的纯函数"
```

Expected: lint 没有 error。

---

### Task 2.1: 新增连库用例（5 条先红，3 条锁定现有行为）

**Files:**
- Modify: `backend/src/batch-compute/batch-compute.service.spec.ts`

**Interfaces:**
- Consumes: 文件里已有的 `insertTask(user, over)`、`insertGoal()`、`gen(title, start, end, date?)`、`run()`、`dayTasks(source)`、`llmOutput`、`userId`、`ds`、`DAY`、`OTHER_DAY`。`insertTask` 的默认值：`level 4`、`date DAY`、`start 10:00`、`end 11:00`、`source 1`、`status 1`。
- Produces: 新的文件级常量 `WINDOW_END`；describe 内的两个辅助函数 `rows()`、`titlesOn(date)`。2.3 复用 `insertTask`、`gen`。

- [ ] **Step 1: 加常量，并把 describe 标题改成覆盖整个写入规则**

在 `OTHER_DAY` 常量那一行下面加一行：

```ts
const WINDOW_END = new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0];
```

把 `describe.skipIf(!ds)('夜间批量排期：不与用户手动日程重叠（writeTasks）', () => {` 里的标题改成 `'夜间批量排期：写入规则（writeTasks）'`。

- [ ] **Step 2: 加两个辅助函数**

放在现有 `dayTasks` 辅助函数的后面：

```ts
  const rows = async () => ds!.query(`SELECT * FROM tasks WHERE user_id = $1 AND level = 4 ORDER BY id`, [userId]);
  const titlesOn = async (date: string) =>
    (await ds!.query(`SELECT title FROM tasks WHERE user_id = $1 AND level = 4 AND period_start = $2 ORDER BY start_time, id`, [userId, date])).map((r: { title: string }) => r.title);
```

- [ ] **Step 3: 在 describe 结尾的 `});` 之前追加 8 条用例**

```ts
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
    const other = String((await ds!.query(`INSERT INTO users (email, password_hash) VALUES ('b@example.com', 'h') RETURNING id`))[0].id);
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
```

数一下：`it.each` 展开成 2 条，加上其余 6 条，共 8 条。

- [ ] **Step 4: 运行，确认哪些红哪些绿**

```bash
cd backend && npx vitest run src/batch-compute/batch-compute.service.spec.ts
```

Expected: 总共 17 条（旧 9 + 新 8）。**失败 5 条**：「已有夜间排期任务的日子整天不动」「历史上拆解生成（source=2）任务所在的日子不新建任务」「状态为 2」「状态为 3」「连跑两晚」。**通过 12 条**：旧的 9 条，加上「新日子被补上」「多条任务都被写入」「别的用户」三条。输出里没有「无法准备测试库」的警告、没有 skipped。

不提交，留给 2.4。

---

### Task 2.2: 改 `writeTasks`

**Files:**
- Modify: `backend/src/batch-compute/batch-compute.service.ts`

**Interfaces:**
- Consumes: 1.2 的 `buildPlannedDays(tasks: Array<Pick<Task, 'source' | 'periodStart'>>): Set<string>`；已有的 `buildManualSlots`、`overlapsManual`。
- Produces: `writeTasks` 返回 `{ tasksCreated: number, tasksUpdated: 0 }`。2.3 在它上面加丢弃计数和日志。

- [ ] **Step 1: 加 import**

在 `import { buildManualSlots, overlapsManual } from './manual-task-conflict';` 的下一行加：

```ts
import { buildPlannedDays } from './planned-days';
```

- [ ] **Step 2: 用下面的版本替换整个 `const writeTasks = async (…) => { … };`**（现在在第 199–235 行附近，从 `const writeTasks` 到它自己的结尾 `};`）

```ts
    const writeTasks = async (state: typeof StateAnnotation.State): Promise<Partial<typeof StateAnnotation.State>> => {
      let created = 0;

      // 用户手动安排的时间段：生成的任务不许和它们重叠（模型不听话时的硬保护）
      const manualSlots = buildManualSlots(state.existingDayTasks);
      // 运行开始时已经有系统任务的日子整天不动；只算这一次，循环里不更新，同一个新日子的多条任务才都能写入
      const plannedDays = buildPlannedDays(state.existingDayTasks);
      let skipped = 0;

      for (const taskData of state.generatedTasks) {
        if (!taskData.periodStart || !taskData.title) continue;
        if (plannedDays.has(taskData.periodStart)) continue;
        if (overlapsManual(manualSlots, taskData.periodStart, taskData.startTime, taskData.endTime)) {
          skipped++;
          continue;
        }

        await this.taskRepo.save(this.taskRepo.create(taskData));
        created++;
      }

      if (skipped > 0) this.logger.log(`用户 ${state.userId}：跳过 ${skipped} 个与手动日程时间重叠的生成任务`);
      return { tasksCreated: created, tasksUpdated: 0 };
    };
```

- [ ] **Step 3: 运行**

```bash
cd backend && npx vitest run src/batch-compute/batch-compute.service.spec.ts
```

Expected: 17 条里 **只有 1 条失败**：「更新已有的系统任务时同样检查…」（旧用例，断言「新时间不重叠就更新」，与新规格相反，2.4 改写）。其余 16 条通过，包括 2.1 里先红的那 5 条。

- [ ] **Step 4: 类型检查**

```bash
cd backend && npx tsc --noEmit
```

Expected: 无输出（`tasksUpdated` 在 `StateAnnotation` 里仍是 `number`，返回 0 合法）。

不提交，留给 2.4。

---

### Task 2.3: 丢弃日志（红灯先行）

**Files:**
- Modify: `backend/src/batch-compute/batch-compute.service.spec.ts`
- Modify: `backend/src/batch-compute/batch-compute.service.ts`

**Interfaces:**
- Consumes: 2.2 的 `writeTasks`；文件里已有的 `vi.spyOn(Logger.prototype, 'log')` 做法（见现有用例「跳过时在日志里记下用户和跳过的数量」）。
- Produces: 日志子串 `用户 <userId>：丢弃 <n> 个落在已排好日子上的生成任务`。

- [ ] **Step 1: 在 describe 结尾 `});` 之前追加用例**

```ts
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
```

- [ ] **Step 2: 运行，确认这一条红**

```bash
cd backend && npx vitest run src/batch-compute/batch-compute.service.spec.ts -t "丢弃落在已排好日子上"
```

Expected: FAIL，找不到含「丢弃 4 个」的日志行。

- [ ] **Step 3: 在 `writeTasks` 里加计数和日志**

把 `let skipped = 0;` 改成：

```ts
      let skipped = 0;
      let droppedPlanned = 0;
```

把 `if (plannedDays.has(taskData.periodStart)) continue;` 改成：

```ts
        if (plannedDays.has(taskData.periodStart)) {
          droppedPlanned++;
          continue;
        }
```

在现有 `if (skipped > 0) this.logger.log(...)` 那行的**上面**加一行：

```ts
      if (droppedPlanned > 0) this.logger.log(`用户 ${state.userId}：丢弃 ${droppedPlanned} 个落在已排好日子上的生成任务`);
```

- [ ] **Step 4: 运行，确认变绿**

```bash
cd backend && npx vitest run src/batch-compute/batch-compute.service.spec.ts -t "丢弃落在已排好日子上"
```

Expected: PASS。

不提交，留给 2.4。

---

### Task 2.4: 改写旧用例，整份变绿，提交 2.1–2.4

**Files:**
- Modify: `backend/src/batch-compute/batch-compute.service.spec.ts`（现有用例「更新已有的系统任务时同样检查…」）

**Interfaces:**
- Consumes: 文件里已有的辅助函数；2.2 的行为。

- [ ] **Step 1: 改写旧用例**

把标题 `'更新已有的系统任务时同样检查：新时间与手动任务重叠就不更新，不重叠才更新'` 改成 `'已排好的日子，即使模型给的新时间与手动任务不重叠，也不更新'`。用例里的准备数据和 `llmOutput` 保持不变。把最后三行断言改成：

```ts
    expect(await times(keep)).toBe('08:00');
    expect(await times(move)).toBe('17:00');
    expect((await ds!.query('SELECT tasks_created, tasks_updated FROM batch_compute_logs'))[0]).toEqual({ tasks_created: 0, tasks_updated: 0 });
```

（`move` 原来断言被改成 `'19:00'`，现在保持 `'17:00'`；日志原来是 `tasks_updated: 1`，现在是 0。）

- [ ] **Step 2: 运行整份**

```bash
cd backend && npx vitest run src/batch-compute
```

Expected: `planned-days.spec.ts` 8 条 + `manual-task-conflict.spec.ts` 原有条数 + `batch-compute.service.spec.ts` 18 条（旧 9 + 2.1 的 8 + 2.3 的 1），**全部通过**，没有 skipped，没有「无法准备测试库」警告。

- [ ] **Step 3: 提交 2.1–2.4**

```bash
cd backend && npm run lint
git add backend/src/batch-compute/batch-compute.service.ts backend/src/batch-compute/batch-compute.service.spec.ts
git commit -m "夜间排期：只给还没有系统任务的日子写任务，不再改已有任务的时间"
```

Expected: lint 没有 error。

---

### Task 3.1: README

**Files:**
- Modify: `README.md`（第 3 行、第 30 行、第 36 行）

- [ ] **Step 1: 三处替换**（逐字）

第 3 行，把

```
并在每天凌晨替你把接下来 30 天重新排一遍。
```

改成

```
并在每天凌晨把新进入 30 天窗口的日子排好，已经排好的日子不会再被改动。
```

第 30 行，把

```
- 每天 02:00（Asia/Shanghai）为所有活跃用户批量生成未来 30 天的日程，只写系统生成的任务，不会覆盖你手动安排的任何一条。
```

改成

```
- 每天 02:00（Asia/Shanghai）为所有活跃用户补上未来 30 天里还没有排期的日子：某一天只要夜间排期已经为你安排了任务，这一天整天不动；其余日子（包括你在聊天里创建或拆解出任务的日子）照常补，不碰你已有的时间安排。只写系统生成的任务，不会覆盖你手动安排的任何一条。
```

第 36 行，把

```
夜间 02:00 重排后，要等下次打开 App 才会刷新已排的通知。
```

改成

```
夜间补上的新任务，要等下次打开 App 才会有通知。
```

- [ ] **Step 2: 验证并提交**

```bash
grep -n "重新排一遍\|重排后" README.md
git add README.md
git commit -m "夜间排期：README 改成只补新日子的说法"
```

Expected: grep 无结果。再通读改过的三处，确认与规格不矛盾。

---

### Task 3.2: docs/architecture.md

**Files:**
- Modify: `docs/architecture.md`（通知一节，第 154 行）

- [ ] **Step 1: 替换**

把

```
夜间 02:00 重排之后，要用户下次打开 App 才会刷新。
```

改成

```
夜间排期只补新日子、不改已有任务，所以已排的通知不会因它过期；它补上的新任务要等用户下次打开 App 才有通知。
```

- [ ] **Step 2: 验证并提交**

```bash
grep -n "重排之后" docs/architecture.md
git add docs/architecture.md
git commit -m "夜间排期：架构文档里通知过期的说法改成现状"
```

Expected: grep 无结果。

---

### Task 3.3: docs/agent-architecture.md

**Files:**
- Modify: `docs/agent-architecture.md`（节点表第 152 行；「撤销是整行快照覆盖」那句，第 127 行）

- [ ] **Step 1: 节点表**

把

```
| `writeTasks` | 逐条校验：与用户手动日程**时间重叠的直接丢弃**（代码里的硬保护，不信任模型自觉）；同一天已有同名系统任务就更新时间，否则新建，`source = 3` |
```

改成

```
| `writeTasks` | 逐条校验：落在**运行开始时已有系统任务（`source` 为 2 或 3，任何状态）的日子**上的直接丢弃；与用户手动日程**时间重叠的直接丢弃**（两条都是代码里的硬保护，不信任模型自觉）；其余新建，`source = 3`。夜间排期不再修改任何已有任务 |
```

- [ ] **Step 2: 撤销那句**

把 `撤销是整行快照覆盖：如果任务在批次改动之后又被夜间排期等外部路径改过` 里的 `夜间排期等外部路径` 改成 `其他路径`，即：

```
撤销是整行快照覆盖：如果任务在批次改动之后又被其他路径改过
```

- [ ] **Step 3: 验证并提交**

```bash
grep -n "同名系统任务就更新\|夜间排期等外部路径改过" docs/agent-architecture.md
git add docs/agent-architecture.md
git commit -m "夜间排期：Agent 架构文档里 writeTasks 的描述改成现状"
```

Expected: grep 无结果；节点表的描述与 2.2 的实现一致（先丢已排好、再丢手动重叠、其余新建、不更新）。

---

### Task 3.4: docs/database.md

**Files:**
- Modify: `docs/database.md`（第 151 行，`batch_compute_logs` 一行）

- [ ] **Step 1: 替换**

把这一行里的

```
`tasks_created/updated`
```

改成

```
`tasks_created/updated`（`updated` 恒为 0：夜间排期不再修改已有任务）
```

- [ ] **Step 2: 全文复核旧说法，并提交**

```bash
grep -rn "夜间" README.md docs frontend/SETUP.md backend/SETUP.md | grep -n "重排\|重新排\|更新\|覆盖"
git add docs/database.md
git commit -m "夜间排期：数据库文档注明 tasks_updated 恒为 0"
```

Expected: 第一条 grep 的结果里，剩下的每一处都要人工看一眼，确认没有「夜间会改已有任务」的意思（「不会覆盖你手动安排的」这类仍然成立的说法可以留）；有就一并改掉并补进本次提交。

---

### Task 4.1: 全量测试、类型检查、lint

**Files:** 无改动

- [ ] **Step 1: 运行**

```bash
cd backend && npm test && npx tsc --noEmit && npm run lint
```

Expected: `npm test` 全部通过；`batch-compute` 两份 spec 以及 `planned-days.spec.ts` 都没有被跳过，输出里没有「无法准备测试库」的警告；`tsc` 无输出；`lint` 没有 error。

- [ ] **Step 2: 如果有无关的失败**

先在 `main` 上同样运行一次，确认是否是既有失败。既有失败不属于本变更，记下来告诉用户，不要顺手改。

---

### Task 4.2: 校验变更文件

**Files:** 无改动

- [ ] **Step 1: 运行**

```bash
openspec validate fill-new-days-only-in-nightly-batch --strict
```

Expected: `Change 'fill-new-days-only-in-nightly-batch' is valid`。

- [ ] **Step 2: 勾选 tasks.md**

把 `tasks.md` 里 1.1–3.4、4.1、4.2 勾成 `- [x]`，4.3 保持 `- [ ]`，提交：

```bash
git add openspec/changes/fill-new-days-only-in-nightly-batch/tasks.md
git commit -m "夜间排期只补新日子：任务清单勾选已完成项"
```

---

### Task 4.3: 上线后第二天核对线上行为（不是代码任务）

**Files:** 无

- [ ] **Step 1: 合并并等流水线部署完成，隔一晚**

PR、合并和部署不在本计划范围内，由用户决定；部署走现有后端流水线，没有迁移。

- [ ] **Step 2: 只读查询线上日志**

仓库里没有写明怎么连生产库，由有权限的人执行：

```sql
SELECT run_date,
       count(*)           AS users,
       sum(tasks_created) AS created,
       sum(tasks_updated) AS updated
FROM batch_compute_logs
WHERE run_date >= current_date - 3
GROUP BY run_date
ORDER BY run_date;
```

查不了库时，改看 CloudWatch 里夜间排期那一晚的日志行，找含「丢弃 N 个」的行。

Expected: 部署之后那一晚的 `updated` 为 0；`created` 明显小于部署之前的几晚（接近每个有目标的用户每天一天的量）。把结果记在归档说明里，再勾上 `tasks.md` 的 4.3。

---

## 自检

**1. 规格覆盖**（规格要求或场景 → 计划里对应的任务）：

| 规格 | 任务 |
|---|---|
| 要求：只给还没有系统任务的日子排期（实现） | 1.2、2.2 |
| 场景：已有夜间排期任务的日子不动 | 2.1 第 1 条、2.4 |
| 场景：历史上拆解生成（source=2）的任务所在的日子也算已排好 | 2.1 第 2 条 |
| 场景：已完成或已取消的系统任务也算已排好 | 1.1（单元）、2.1 第 3 条（`it.each`，2 条） |
| 场景：只有手动任务的日子仍会被补 | 1.1（单元，`source=1` 不算）；连库层由现有用例「与手动任务时间重叠…不重叠的照常写入」覆盖，不重复写 |
| 场景：窗口里没有任何任务的新日子被补上 | 2.1 第 4 条 |
| 场景：同一个新日子的多条任务都被写入 | 2.1 第 5 条 |
| 场景：连续两晚运行不改已有任务 | 2.1 第 7 条 |
| 场景：其他用户的任务不影响 | 2.1 第 6 条 |
| 场景：丢弃时记录日志 | 2.3 |
| 要求：不覆盖用户手动创建的任务（搬过来的 5 个场景） | 现有 5 类用例（Task 0 基线、2.2、2.4 之后都保持绿） |
| 修改：每用户独立运行（`tasks_updated` 恒为 0、日志场景） | 2.1 第 1 条、2.4 断言 `tasks_updated: 0`；2.2 返回 0 |
| 删除：旧「保护用户手动创建的任务」及其两个已取消场景 | 2.4 改写旧用例 |
| 文档不一致项（design.md） | 3.1–3.4 |

没有缺口。

**2. 占位符扫描**：全文没有 TBD、TODO、「稍后补」。唯一留给执行者现场判断的是 Task 3.4 Step 2 的 grep 复核，计划里写明了怎么判断和怎么处理。

**3. 类型和命名一致性**：

- `buildPlannedDays(tasks: Array<Pick<Task, 'source' | 'periodStart'>>): Set<string>` 在 1.1 测试、1.2 实现、2.2 调用三处一致，文件名都是 `planned-days`。
- `writeTasks` 里的变量 `created`、`skipped`、`droppedPlanned`、`plannedDays`、`manualSlots` 在 2.2、2.3 前后一致；返回值 `{ tasksCreated, tasksUpdated: 0 }`。
- 日志子串：新增的「丢弃 N 个落在已排好日子上的生成任务」和现有的「跳过 N 个与手动日程时间重叠的生成任务」，与 Global Constraints、2.3 的断言逐字一致。
- 测试辅助函数 `rows`、`titlesOn`、常量 `WINDOW_END` 在 2.1 定义，2.1 的用例使用；2.3 只用已有的 `insertTask`、`gen`。

## 执行方式

计划覆盖 tasks.md 的 13 项加一个开分支的 Task 0。Task 1 到 3 是代码和文档，改动小且相互依赖（2.x 依赖 1.2），适合在同一个会话里顺序执行；Task 4.3 要等上线后由有权限的人做。
