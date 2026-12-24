# 夜间排期重排逾期未完成任务 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 夜间排期在补排之后，把用户最近 7 天里日期已过、仍未完成的日级任务，原地挪到今天起 7 天内第一个钟点不冲突的日子，并在标题前加 `[初定日期未完成]`；整个过程不调用模型，没有年、月、周目标的用户也会执行。

**Architecture:** 新增纯函数文件 `overdue-reschedule.ts`（选任务、算占用、找落点、拼前缀）。夜间排期的 LangGraph 在 `writeTasks` 之后加第四个节点 `rescheduleOverdue`：读最新数据，调纯函数算出每条的落点，逐条带条件更新（`status = 1` 且日期没变），单条和整个节点的错误都只记日志。`tasks_updated` 记挪动条数。不改提示词、表结构、接口和客户端。

**Tech Stack:** NestJS + TypeORM + PostgreSQL，LangGraph.js（夜间批量），vitest；连库的用例用本机 PostgreSQL（`createTestDataSource`，连不上会被跳过）。

**Spec:** 本计划实现 `openspec/changes/reschedule-overdue-tasks/` 下的 `proposal.md`、`design.md`、`specs/planning/nightly-batch/spec.md` 和 `tasks.md`。执行者要同时读这些文件；本计划的任务编号与 `tasks.md` 一一对应（执行顺序见下面的对照表）。计划放在变更目录里而不是 `docs/superpowers/plans/`，沿用本仓库已归档变更的做法。

## Global Constraints

规格里的数值和文案，所有任务都隐含遵守，值逐字照抄：

- **逾期未完成**：同时满足 `user_id` 是当前用户、`level = 4`、`status = 1`、`plan_practice` 为空、`period_start` **早于**运行当天（Asia/Shanghai）且**不早于**运行当天往前数 **7** 天（含第 7 天）。不分 `source`（1、2、3 都选）。已完成、已取消、今天及以后、第 8 天前、带练习代号的**不选**。
- **回看和候选天数**：回看 `OVERDUE_LOOKBACK_DAYS = 7`；落点候选 `OVERDUE_CANDIDATE_DAYS = 7`，即「运行当天起连续 7 天，含当天」（今天、+1、…、+6）。两个都是具名常量，不进配置。
- **处理顺序**：按 `period_start`（初定日期）从早到晚，同一天按开始时间从早到晚，没有开始时间的排最后；先挪的占住时间，后挪的避开。
- **占用（冲突）**：同一用户同一天、`status != 3`、起止时间都不为空且结束晚于开始的任务，**不分 `source`，已完成的也算**；开区间重叠，首尾相接不算冲突；本晚前面已经挪进来的也算。已取消的、没有起止时间的、时间有问题的**不算**占用。
- **落点**：有合法起止时间的 → 保留原起止时间，从今天起逐天找第一个无冲突的日子；7 天都冲突，或本来就没有合法起止时间（含只有一头、结束不晚于开始的坏数据）→ 落在今天，`start_time` 和 `end_time` 置空；`estimated_duration_min` 不动。
- **只改五个字段**：`period_start`、`period_end`（都等于落点日期）、`start_time`、`end_time`、`title`。`status`、`source`、`parent_id`、`description`、`estimated_duration_min`、方案字段一概不动；不新建、不删除、不在原日期留副本。
- **前缀**（逐字）：中文 `[{date}未完成]`，英文 `[{date} not done]`，`{date}` 是挪动之前的 `period_start`（`YYYY-MM-DD`）；语言取用户记录里的 `language`。标题已经以 `[YYYY-MM-DD未完成]` 或 `[YYYY-MM-DD not done]` 开头（中英文任一种，不看用户当前语言）的保持标题不变。加前缀后超过 255 个字符时，按字符（不是 UTF-16 单元）截断原标题，前缀保留。
- **条件更新**：`UPDATE ... WHERE id = :id AND user_id = :userId AND status = 1 AND period_start = <读到的原日期>`；影响行数为 0 的不算挪动、不计数。
- **错误隔离**：单条写入出错只记日志、不影响其他条；整个节点出错也只记日志、不抛出、不改变日志 `status`。
- **日志格式**（逐字，测试按这些子串断言）：
  - 成功（挪动数 n > 0 时记）：`用户 <userId>：挪动了 <n> 个逾期未完成的任务`
  - 单条失败：`用户 <userId>：挪动逾期任务 <taskId> 失败: <message>`
  - 整个节点失败：`用户 <userId>：重排逾期任务失败: <message>`
- **`tasks_updated`**：等于本晚挪动条数；没有逾期任务时为 0；`tasks_created` 不受影响。模型调用失败时日志 `status = 2` 但逾期任务照常挪动。
- **不动的东西**：`generateSchedule`、`writeTasks`、`fetchData`、`planned-days.ts`、`manual-task-conflict.ts`（只 `import` 它的 `toMinutes` 和 `Slot`）、给模型的提示词、实体、迁移脚本、客户端、云端栈、聊天侧工具、配置项。
- **日期是字符串**：`tasks.period_start` 是 `date` 列，TypeORM 读出来是 `'YYYY-MM-DD'`；`start_time` 是 `time` 列，读出来是 `'HH:MM:SS'`。日期运算用 UTC 的 `Date.UTC`，不看机器时区。
- **代码风格**：中文注释只写「为什么」，一行；不加没用到的抽象；不用 `any`。
- **测试约定**：测试文件与源文件同目录，`*.spec.ts`；Node 24（`.nvmrc`）；`vitest` 的 `globals: true`。连库的用例需要本机 PostgreSQL（默认 `postgresql://localhost:5432/mysecretary_test`，可用 `TEST_DATABASE_URL` 改，库名必须以 `_test` 结尾）。**连不上库时用例会被静默跳过**，所以每次连库测试的输出都要确认没有「无法准备测试库」的警告、没有 skipped。
- **命令**：从仓库根目录出发，后端命令写成 `cd backend && ./node_modules/.bin/vitest run …`（新 worktree 里用 `./node_modules/.bin/`，不要用 `npx`）。后端测试**不要并行跑多个进程**，并行时本机连库会超时；零星的 hook timeout 先单独重跑。类型检查用 `./node_modules/.bin/tsc --noEmit -p tsconfig.build.json`（vitest 不查类型）。
- **提交**：信息用中文短句，格式 `夜间排期：<做了什么>`；不要 `--no-verify`；不推送、不开 PR，除非用户要求（任务 5.2）。

## 文件结构

| 文件 | 动作 | 职责 |
|---|---|---|
| `backend/src/batch-compute/overdue-reschedule.ts` | 新增 | 纯函数和常量：日期加减、选逾期任务、占用、找落点、识别和拼接前缀 |
| `backend/src/batch-compute/overdue-reschedule.spec.ts` | 新增 | 上面那些函数的单元测试，不连库 |
| `backend/src/i18n/messages.ts` | 修改 | 加 `batch.overdueTitlePrefix` |
| `backend/src/batch-compute/batch-compute.service.ts` | 修改 | 图加第四个节点 `rescheduleOverdue`；`import` 纯函数 |
| `backend/src/batch-compute/batch-compute.service.spec.ts` | 修改 | 新增一个 `describe`：连库的重排用例 |
| `openspec/prd.md`、`openspec/arch.md` | 修改 | 基线：核心原则加例外；「三节点」改「四节点」 |
| `README.md`、`docs/architecture.md`、`docs/agent-architecture.md`、`docs/database.md` | 修改 | 旧说法改成现状 |
| `openspec/specs/planning/nightly-batch/spec.md` | 修改（归档后） | 开头的 Purpose |

## 与 tasks.md 的对照

计划里的任务编号就是 `tasks.md` 的编号。为了测试先行，1.x 和 2.x 各自先写自己那部分测试（红），再实现（绿）；`tasks.md` 的 3.1–3.3 是这些测试的收口：补齐剩下的场景并按规格逐条核对覆盖。

| 计划里的任务 | tasks.md | 备注 |
|---|---|---|
| Task 0 | （无） | 装依赖、提交变更文件、确认基线是绿的 |
| Task 1.1 | 1.1 | `addDays`、`selectOverdue`。先写测试（红），再实现；单独提交 |
| Task 1.2 | 1.2 | `buildOccupancy`、`planMoves`。先写测试（红），再实现；单独提交 |
| Task 1.4 | 1.4 | **先于 1.3 执行**，因为 1.3 的前缀函数要用这条文案；单独提交 |
| Task 1.3 | 1.3 | `hasOverduePrefix`、`withOverduePrefix`。先写测试（红），再实现；单独提交 |
| Task 2.1 | 2.1 | 加节点并接进图；先写 4 条连库用例（红）。**2.1 的测试和实现一起提交** |
| Task 2.2 | 2.2 | 条件更新和错误隔离；先写 2 条连库用例（红，即 tasks.md 的 3.3）。单独提交 |
| Task 2.3 | 2.3 | 日志条数。代码已随 2.1 生效，这一步只补 4 条锁定行为的用例（不会先红） |
| Task 3.1 | 3.1 | 单元测试收口：规格场景对照表、整份单元测试跑一遍 |
| Task 3.2 | 3.2 | 连库用例收口：补 5 个用例块（其中一个 `it.each` 展开成 2 条，共 6 条；不会先红，用来锁定行为） |
| Task 3.3 | 3.3 | 2.2 里写的两条用例的变异检查 |
| Task 3.4 | 3.4 | 全量测试、类型检查、lint |
| Task 4.1 – 4.6 | 4.1 – 4.6 | 每个文档一次提交 |
| Task 4.7 | 4.7 | 归档同步之后才能做，写在这里是为了不漏 |
| Task 5.1 – 5.2 | 5.1 – 5.2 | 上线前统计（可选）；开 PR 和上线后核对 |

---

### Task 0: 装依赖、提交变更文件、确认基线是绿的

**Files:** 无代码改动

- [ ] **Step 1: 确认分支并提交变更文件**

```bash
git branch --show-current
git status --short
git add openspec/changes/reschedule-overdue-tasks
git commit -m "夜间排期重排逾期任务：提案、设计、规格、任务和实施计划"
```

Expected: 分支是当前 worktree 自带的分支（不用另开）；`git status` 只显示 `openspec/changes/reschedule-overdue-tasks/` 这一处未跟踪文件。

- [ ] **Step 2: 装后端依赖（新 worktree 里没有 `node_modules`）**

```bash
cd backend && npm ci
ls node_modules/.bin/vitest node_modules/.bin/tsc
```

Expected: 两个可执行文件都存在。

- [ ] **Step 3: 确认 PostgreSQL 和 Node 版本**

```bash
pg_isready -h localhost
node -v
```

Expected: `accepting connections`；`v24.x`。

- [ ] **Step 4: 跑基线**

```bash
cd backend && ./node_modules/.bin/vitest run src/batch-compute
```

Expected: 全部通过，输出里**没有**「无法准备测试库」的警告，也没有 skipped。记下通过的用例总数，后面只增不减。

---

### Task 1.1: `addDays` 和 `selectOverdue`

**Files:**
- Create: `backend/src/batch-compute/overdue-reschedule.spec.ts`
- Create: `backend/src/batch-compute/overdue-reschedule.ts`

**Interfaces:**
- Produces（1.2、2.1 依赖）：
  - `OVERDUE_LOOKBACK_DAYS: 7`、`OVERDUE_CANDIDATE_DAYS: 7`
  - `addDays(date: string, days: number): string`，`date` 与返回值都是 `YYYY-MM-DD`
  - `selectOverdue<T extends Pick<Task, 'status' | 'periodStart' | 'startTime' | 'planPractice'>>(tasks: T[], today: string): T[]`，返回按初定日期、开始时间排好序的逾期未完成任务

- [ ] **Step 1: 写测试（红）**

创建 `backend/src/batch-compute/overdue-reschedule.spec.ts`：

```ts
import { describe, it, expect } from 'vitest';
import { OVERDUE_LOOKBACK_DAYS, addDays, selectOverdue } from './overdue-reschedule';

interface Row {
  id: string;
  source: number;
  status: number;
  periodStart: string;
  startTime: string | null;
  endTime: string | null;
  planPractice: string | null;
}

const TODAY = '2026-12-23';
const row = (over: Partial<Row> = {}): Row => ({
  id: '1',
  source: 1,
  status: 1,
  periodStart: '2026-12-22',
  startTime: '18:00:00',
  endTime: '19:00:00',
  planPractice: null,
  ...over,
});
const ids = (rows: Array<{ id: string }>) => rows.map((r) => r.id);

describe('addDays', () => {
  it.each([
    ['2026-12-23', -7, '2026-12-16'],
    ['2026-12-30', 3, '2027-01-02'],
    ['2026-03-01', -1, '2026-02-28'],
    ['2028-02-28', 1, '2028-02-29'],
  ])('%s 加 %i 天是 %s', (date, days, expected) => {
    expect(addDays(date, days)).toBe(expected);
  });
});

describe('selectOverdue（哪些任务算逾期未完成）', () => {
  it.each([1, 2, 3])('source=%i 的未完成任务都会被选中，不分来源', (source) => {
    expect(ids(selectOverdue([row({ source })], TODAY))).toEqual(['1']);
  });

  it.each([
    [2, '已完成'],
    [3, '已取消'],
  ])('状态为 %i（%s）的任务不选', (status) => {
    expect(selectOverdue([row({ status })], TODAY)).toEqual([]);
  });

  it.each([
    ['今天', '2026-12-23'],
    ['明天', '2026-12-24'],
    ['更晚', '2026-12-30'],
  ])('%s（%s）的任务不选', (_name, periodStart) => {
    expect(selectOverdue([row({ periodStart })], TODAY)).toEqual([]);
  });

  it('回看范围含第 7 天，第 8 天不选', () => {
    const edge = addDays(TODAY, -OVERDUE_LOOKBACK_DAYS);
    const tooEarly = addDays(TODAY, -OVERDUE_LOOKBACK_DAYS - 1);
    const picked = selectOverdue([row({ id: 'edge', periodStart: edge }), row({ id: 'early', periodStart: tooEarly })], TODAY);
    expect(ids(picked)).toEqual(['edge']);
  });

  it('带练习代号的方案任务不选', () => {
    expect(selectOverdue([row({ planPractice: 's1-read' })], TODAY)).toEqual([]);
  });

  it('按初定日期从早到晚排，同一天按开始时间从早到晚，没有开始时间的排最后', () => {
    const picked = selectOverdue(
      [
        row({ id: 'a', periodStart: '2026-12-22', startTime: '09:00:00' }),
        row({ id: 'b', periodStart: '2026-12-21', startTime: '18:00:00' }),
        row({ id: 'c', periodStart: '2026-12-22', startTime: null, endTime: null }),
        row({ id: 'd', periodStart: '2026-12-22', startTime: '08:00:00' }),
      ],
      TODAY,
    );
    expect(ids(picked)).toEqual(['b', 'd', 'a', 'c']);
  });

  it('空输入返回空数组', () => {
    expect(selectOverdue([], TODAY)).toEqual([]);
  });
});
```

- [ ] **Step 2: 运行，确认红**

```bash
cd backend && ./node_modules/.bin/vitest run src/batch-compute/overdue-reschedule.spec.ts
```

Expected: FAIL，原因是 `Failed to resolve import "./overdue-reschedule"`（模块还不存在）。不是别的错误。

- [ ] **Step 3: 写实现**

创建 `backend/src/batch-compute/overdue-reschedule.ts`：

```ts
import type { Task } from '../tasks/entities/task.entity';
import { toMinutes } from './manual-task-conflict';

// 回看：日期早于今天、但不早于今天往前数这么多天的未完成任务才重排
export const OVERDUE_LOOKBACK_DAYS = 7;
// 落点：从今天起连续这么多天（含今天）里找位置
export const OVERDUE_CANDIDATE_DAYS = 7;

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

type Overdueable = Pick<Task, 'status' | 'periodStart' | 'startTime' | 'planPractice'>;

const NO_START = Number.MAX_SAFE_INTEGER;

// 方案练习按方案周计数，挪过周界会干扰下一周的配额，所以不在这里选
export function selectOverdue<T extends Overdueable>(tasks: T[], today: string): T[] {
  const earliest = addDays(today, -OVERDUE_LOOKBACK_DAYS);
  const startOf = (task: T) => toMinutes(task.startTime) ?? NO_START;
  return tasks
    .filter((task) => task.status === 1 && !task.planPractice && task.periodStart < today && task.periodStart >= earliest)
    .sort((a, b) => (a.periodStart === b.periodStart ? startOf(a) - startOf(b) : a.periodStart < b.periodStart ? -1 : 1));
}
```

- [ ] **Step 4: 运行，确认绿**

```bash
cd backend && ./node_modules/.bin/vitest run src/batch-compute/overdue-reschedule.spec.ts
```

Expected: PASS，全部用例通过（`it.each` 的每一行各算一条）。

- [ ] **Step 5: lint 并提交**

```bash
cd backend && npm run lint
git add backend/src/batch-compute/overdue-reschedule.ts backend/src/batch-compute/overdue-reschedule.spec.ts
git commit -m "夜间排期：新增选出逾期未完成任务的纯函数"
```

Expected: lint 没有 error。

---

### Task 1.2: `buildOccupancy` 和 `planMoves`

**Files:**
- Modify: `backend/src/batch-compute/overdue-reschedule.spec.ts`
- Modify: `backend/src/batch-compute/overdue-reschedule.ts`

**Interfaces:**
- Consumes: 1.1 的 `addDays`、`OVERDUE_CANDIDATE_DAYS`；`manual-task-conflict.ts` 的 `toMinutes`、`Slot`（`{ start: number; end: number }`，从 0 点起的分钟数）。
- Produces（2.1 依赖）：
  - `type Occupancy = Map<string, Slot[]>`，键是 `YYYY-MM-DD`
  - `buildOccupancy(tasks: Array<Pick<Task, 'status' | 'periodStart' | 'startTime' | 'endTime'>>): Occupancy`
  - `interface OverdueMove { taskId: string; fromDate: string; toDate: string; startTime: string | null; endTime: string | null }`
  - `planMoves(overdue: Array<Pick<Task, 'id' | 'periodStart' | 'startTime' | 'endTime'>>, today: string, occupancy: Occupancy): OverdueMove[]`，结果与 `overdue` 同序同长，**不修改**传入的 `occupancy`

- [ ] **Step 1: 补测试（红）**

把 `overdue-reschedule.spec.ts` 的 `import` 行改成：

```ts
import {
  OVERDUE_CANDIDATE_DAYS,
  OVERDUE_LOOKBACK_DAYS,
  addDays,
  buildOccupancy,
  planMoves,
  selectOverdue,
} from './overdue-reschedule';
```

在文件末尾追加：

```ts
const D22 = '2026-12-22';
const D24 = '2026-12-24';
const busy = (date: string, start: string | null, end: string | null, over: Partial<Row> = {}): Row =>
  row({ id: `busy-${date}`, periodStart: date, startTime: start, endTime: end, ...over });
const move = (over: Partial<ReturnType<typeof planMoves>[number]> = {}) => ({
  taskId: '1',
  fromDate: D22,
  toDate: TODAY,
  startTime: '18:00:00',
  endTime: '19:00:00',
  ...over,
});
const planWith = (overdue: Row[], others: Row[] = []) => planMoves(overdue, TODAY, buildOccupancy(others));

describe('buildOccupancy（哪些任务算占用时间）', () => {
  it.each([1, 2, 3])('不分来源：source=%i 的任务都算', (source) => {
    expect(buildOccupancy([busy(TODAY, '18:00:00', '19:00:00', { source })]).get(TODAY)).toEqual([{ start: 1080, end: 1140 }]);
  });

  it('已完成的任务仍然算占用', () => {
    expect(buildOccupancy([busy(TODAY, '18:00:00', '19:00:00', { status: 2 })]).get(TODAY)).toHaveLength(1);
  });

  it('已取消、没有起止时间、时间有问题的不算占用', () => {
    const occupancy = buildOccupancy([
      busy(TODAY, '18:00:00', '19:00:00', { status: 3 }),
      busy(TODAY, null, null),
      busy(TODAY, '18:00:00', null),
      busy(TODAY, '19:00:00', '18:00:00'),
      busy(TODAY, 'xx', 'yy'),
    ]);
    expect(occupancy.get(TODAY) ?? []).toEqual([]);
  });

  it('同一天多条任务各记一段，不同日期各自独立', () => {
    const occupancy = buildOccupancy([busy(TODAY, '08:00:00', '09:00:00'), busy(TODAY, '10:00:00', '11:00:00'), busy(D24, '08:00:00', '09:00:00')]);
    expect(occupancy.get(TODAY)).toHaveLength(2);
    expect(occupancy.get(D24)).toHaveLength(1);
  });
});

describe('planMoves（逾期任务挪到哪天哪个钟点）', () => {
  it('昨天的任务挪到今天，保留原来的钟点', () => {
    expect(planWith([row()])).toEqual([move()]);
  });

  it('今天同一钟点有重叠的任务时顺延到第一个没有冲突的日子', () => {
    expect(planWith([row()], [busy(TODAY, '18:30:00', '19:30:00')])).toEqual([move({ toDate: D24 })]);
  });

  it('首尾相接不算冲突', () => {
    expect(planWith([row()], [busy(TODAY, '19:00:00', '20:00:00')])).toEqual([move()]);
    expect(planWith([row()], [busy(TODAY, '17:00:00', '18:00:00')])).toEqual([move()]);
  });

  it('已完成的任务和系统生成的任务也占用时间', () => {
    expect(planWith([row()], [busy(TODAY, '18:00:00', '19:00:00', { status: 2 })])[0].toDate).toBe(D24);
    expect(planWith([row()], [busy(TODAY, '18:00:00', '19:00:00', { source: 3 })])[0].toDate).toBe(D24);
  });

  it('已取消的和没有起止时间的任务不占用时间', () => {
    expect(planWith([row()], [busy(TODAY, '18:00:00', '19:00:00', { status: 3 }), busy(TODAY, null, null)])).toEqual([move()]);
  });

  it('别的日期上的占用不影响今天', () => {
    expect(planWith([row()], [busy(D24, '18:00:00', '19:00:00')])).toEqual([move()]);
  });

  it('7 天每天同一钟点都有任务时落在今天，起止时间置空；第 8 天的空位不用', () => {
    const wall = Array.from({ length: OVERDUE_CANDIDATE_DAYS }, (_, i) => busy(addDays(TODAY, i), '21:00:00', '22:00:00'));
    expect(planWith([row({ startTime: '21:00:00', endTime: '22:00:00' })], wall)).toEqual([move({ startTime: null, endTime: null })]);
  });

  it('第 7 天（今天 +6）还有空位就用它', () => {
    const wall = Array.from({ length: OVERDUE_CANDIDATE_DAYS - 1 }, (_, i) => busy(addDays(TODAY, i), '18:00:00', '19:00:00'));
    expect(planWith([row()], wall)[0].toDate).toBe(addDays(TODAY, OVERDUE_CANDIDATE_DAYS - 1));
  });

  it('本来没有起止时间的任务落在今天，起止时间仍为空', () => {
    expect(planWith([row({ startTime: null, endTime: null })])).toEqual([move({ startTime: null, endTime: null })]);
  });

  it.each([
    ['只有开始时间', '18:00:00', null],
    ['结束不晚于开始', '19:00:00', '18:00:00'],
    ['解析不了', 'xx', 'yy'],
  ])('起止时间有问题（%s）按没有起止时间处理', (_name, startTime, endTime) => {
    expect(planWith([row({ startTime, endTime })])).toEqual([move({ startTime: null, endTime: null })]);
  });

  it('同一晚多条：先挪的占住位置，后挪的避开', () => {
    const first = row({ id: '1', periodStart: '2026-12-21' });
    const second = row({ id: '2', periodStart: D22 });
    expect(planWith([first, second])).toEqual([
      move({ taskId: '1', fromDate: '2026-12-21', toDate: TODAY }),
      move({ taskId: '2', fromDate: D22, toDate: D24 }),
    ]);
  });

  it('没有起止时间的任务不占位，不影响后面的任务', () => {
    const noTime = row({ id: '1', startTime: null, endTime: null });
    const timed = row({ id: '2' });
    expect(planWith([noTime, timed])).toEqual([move({ taskId: '1', startTime: null, endTime: null }), move({ taskId: '2' })]);
  });

  it('不修改传入的占用表', () => {
    const occupancy = buildOccupancy([]);
    planMoves([row()], TODAY, occupancy);
    expect(occupancy.size).toBe(0);
  });
});
```

- [ ] **Step 2: 运行，确认红**

```bash
cd backend && ./node_modules/.bin/vitest run src/batch-compute/overdue-reschedule.spec.ts
```

Expected: 1.1 的用例仍然通过；新增的用例 FAIL，原因是 `buildOccupancy is not a function` / `planMoves is not a function`。

- [ ] **Step 3: 写实现**

把 `overdue-reschedule.ts` 开头的 `import` 行改成：

```ts
import type { Task } from '../tasks/entities/task.entity';
import { toMinutes } from './manual-task-conflict';
import type { Slot } from './manual-task-conflict';
```

在文件末尾追加：

```ts
export type Occupancy = Map<string, Slot[]>;

// 不分来源、不分完成与否：落点不能叠在任何有钟点的任务上；已取消的、没有合法起止时间的不占用
export function buildOccupancy(tasks: Array<Pick<Task, 'status' | 'periodStart' | 'startTime' | 'endTime'>>): Occupancy {
  const occupancy: Occupancy = new Map();
  for (const task of tasks) {
    if (task.status === 3) continue;
    const start = toMinutes(task.startTime);
    const end = toMinutes(task.endTime);
    if (start === null || end === null || end <= start) continue;
    occupancy.set(task.periodStart, [...(occupancy.get(task.periodStart) ?? []), { start, end }]);
  }
  return occupancy;
}

export interface OverdueMove {
  taskId: string;
  fromDate: string;
  toDate: string;
  startTime: string | null;
  endTime: string | null;
}

// overdue 要已经按挪动顺序排好（selectOverdue 的输出）；每放好一条就占住它的钟点，后面的避开它
export function planMoves(
  overdue: Array<Pick<Task, 'id' | 'periodStart' | 'startTime' | 'endTime'>>,
  today: string,
  occupancy: Occupancy,
): OverdueMove[] {
  const taken: Occupancy = new Map([...occupancy].map(([date, slots]) => [date, [...slots]]));
  return overdue.map((task) => {
    const asTodayWithoutTime: OverdueMove = { taskId: task.id, fromDate: task.periodStart, toDate: today, startTime: null, endTime: null };
    const start = toMinutes(task.startTime);
    const end = toMinutes(task.endTime);
    if (start === null || end === null || end <= start) return asTodayWithoutTime;

    for (let i = 0; i < OVERDUE_CANDIDATE_DAYS; i++) {
      const date = addDays(today, i);
      const slots = taken.get(date) ?? [];
      if (slots.some((s) => start < s.end && s.start < end)) continue;
      taken.set(date, [...slots, { start, end }]);
      return { taskId: task.id, fromDate: task.periodStart, toDate: date, startTime: task.startTime, endTime: task.endTime };
    }
    return asTodayWithoutTime;
  });
}
```

- [ ] **Step 4: 运行，确认绿**

```bash
cd backend && ./node_modules/.bin/vitest run src/batch-compute/overdue-reschedule.spec.ts
```

Expected: PASS，全部通过。

- [ ] **Step 5: lint 并提交**

```bash
cd backend && npm run lint
git add backend/src/batch-compute/overdue-reschedule.ts backend/src/batch-compute/overdue-reschedule.spec.ts
git commit -m "夜间排期：新增算占用和找落点的纯函数"
```

---

### Task 1.4: 前缀文案 `batch.overdueTitlePrefix`

**Files:**
- Modify: `backend/src/batch-compute/overdue-reschedule.spec.ts`
- Modify: `backend/src/i18n/messages.ts`

**Interfaces:**
- Produces（1.3 依赖）：`t('batch.overdueTitlePrefix', { date }, language)`，中文返回 `[{date}未完成]`，英文返回 `[{date} not done]`。

- [ ] **Step 1: 补测试（红）**

在 `overdue-reschedule.spec.ts` 的 `import` 区追加一行：

```ts
import { t } from '../i18n/messages';
```

在文件末尾追加：

```ts
describe('前缀文案 batch.overdueTitlePrefix', () => {
  it('中文', () => {
    expect(t('batch.overdueTitlePrefix', { date: '2026-12-22' }, 'zh')).toBe('[2026-12-22未完成]');
  });

  it('英文', () => {
    expect(t('batch.overdueTitlePrefix', { date: '2026-12-22' }, 'en')).toBe('[2026-12-22 not done]');
  });
});
```

- [ ] **Step 2: 运行，确认红**

```bash
cd backend && ./node_modules/.bin/vitest run src/batch-compute/overdue-reschedule.spec.ts -t "前缀文案"
```

Expected: FAIL，两条都失败（`t()` 取不到键会抛 `Cannot read properties of undefined`）。

- [ ] **Step 3: 写文案**

在 `backend/src/i18n/messages.ts` 里，`'plan.error.practiceUnknown'` 这一项之后、`} as const satisfies Record<string, Entry>;` 之前加：

```ts
  'batch.overdueTitlePrefix': {
    zh: '[{date}未完成]',
    en: '[{date} not done]',
  },
```

- [ ] **Step 4: 运行，确认绿**

```bash
cd backend && ./node_modules/.bin/vitest run src/batch-compute/overdue-reschedule.spec.ts src/i18n
```

Expected: PASS（`src/i18n` 下如果有检查两种语言都齐全的测试，也要通过）。

- [ ] **Step 5: 提交**

```bash
cd backend && npm run lint
git add backend/src/i18n/messages.ts backend/src/batch-compute/overdue-reschedule.spec.ts
git commit -m "夜间排期：加逾期任务标题前缀的中英文文案"
```

---

### Task 1.3: `hasOverduePrefix` 和 `withOverduePrefix`

**Files:**
- Modify: `backend/src/batch-compute/overdue-reschedule.spec.ts`
- Modify: `backend/src/batch-compute/overdue-reschedule.ts`

**Interfaces:**
- Consumes: 1.4 的 `t('batch.overdueTitlePrefix', …)`；`Language`（`'zh' | 'en'`，`backend/src/i18n/language.ts`）。
- Produces（2.1 依赖）：
  - `hasOverduePrefix(title: string): boolean`
  - `withOverduePrefix(title: string, fromDate: string, language: Language): string`：已带前缀的原样返回；否则加前缀，超过 255 个字符时截断原标题

- [ ] **Step 1: 补测试（红）**

把 `overdue-reschedule.spec.ts` 里从 `overdue-reschedule` 导入的列表加上 `hasOverduePrefix`、`withOverduePrefix`：

```ts
import {
  OVERDUE_CANDIDATE_DAYS,
  OVERDUE_LOOKBACK_DAYS,
  addDays,
  buildOccupancy,
  hasOverduePrefix,
  planMoves,
  selectOverdue,
  withOverduePrefix,
} from './overdue-reschedule';
```

在文件末尾追加：

```ts
describe('withOverduePrefix（标题前缀）', () => {
  it('中文用户', () => {
    expect(withOverduePrefix('读书', '2026-12-22', 'zh')).toBe('[2026-12-22未完成]读书');
  });

  it('英文用户', () => {
    expect(withOverduePrefix('Reading', '2026-12-22', 'en')).toBe('[2026-12-22 not done]Reading');
  });

  it.each([
    ['中文前缀，中文用户', '[2026-12-22未完成]读书', 'zh'],
    ['英文前缀，英文用户', '[2026-12-22 not done]Reading', 'en'],
    ['中文前缀，英文用户', '[2026-12-22未完成]读书', 'en'],
    ['英文前缀，中文用户', '[2026-12-22 not done]Reading', 'zh'],
  ] as const)('已经带前缀的标题保持不变，保留最初的日期（%s）', (_name, title, language) => {
    expect(withOverduePrefix(title, '2026-12-24', language)).toBe(title);
  });

  it.each([['[2026-12-22]读书'], ['[读书]'], ['读书 [2026-12-22未完成]'], ['【2026-12-22未完成】读书'], ['']])(
    '不是以前缀开头的标题（%s）照常加前缀',
    (title) => {
      expect(withOverduePrefix(title, '2026-12-22', 'zh')).toBe(`[2026-12-22未完成]${title}`);
    },
  );

  it('hasOverduePrefix 认得出 t() 在两种语言下生成的前缀', () => {
    for (const language of ['zh', 'en'] as const) {
      expect(hasOverduePrefix(`${t('batch.overdueTitlePrefix', { date: '2026-12-22' }, language)}读书`)).toBe(true);
    }
    expect(hasOverduePrefix('读书')).toBe(false);
  });

  it('加前缀后超过 255 个字符时截断原标题，前缀保留', () => {
    const result = withOverduePrefix('a'.repeat(300), '2026-12-22', 'zh');
    expect(Array.from(result)).toHaveLength(255);
    expect(result.startsWith('[2026-12-22未完成]a')).toBe(true);
  });

  it('按字符而不是 UTF-16 单元截断，不拆开 emoji', () => {
    const result = withOverduePrefix('😀'.repeat(300), '2026-12-22', 'zh');
    expect(Array.from(result)).toHaveLength(255);
    expect(result.endsWith('😀')).toBe(true);
  });

  it('刚好 255 个字符不截断', () => {
    const prefixLength = Array.from('[2026-12-22未完成]').length;
    const title = 'a'.repeat(255 - prefixLength);
    expect(withOverduePrefix(title, '2026-12-22', 'zh')).toBe(`[2026-12-22未完成]${title}`);
  });
});
```

- [ ] **Step 2: 运行，确认红**

```bash
cd backend && ./node_modules/.bin/vitest run src/batch-compute/overdue-reschedule.spec.ts
```

Expected: 之前的用例通过；新增的用例 FAIL，原因是 `withOverduePrefix is not a function` / `hasOverduePrefix is not a function`。

- [ ] **Step 3: 写实现**

在 `overdue-reschedule.ts` 的 `import` 区追加：

```ts
import { t } from '../i18n/messages';
import type { Language } from '../i18n/language';
```

在文件末尾追加：

```ts
const TITLE_MAX_CHARS = 255;
// 中英文两种前缀都认，用户中途换语言也不叠前缀；改了 batch.overdueTitlePrefix 的文案要同步这里（单元测试会拦）
const PREFIX_PATTERN = /^\[\d{4}-\d{2}-\d{2}(?:未完成| not done)\]/;

export function hasOverduePrefix(title: string): boolean {
  return PREFIX_PATTERN.test(title);
}

export function withOverduePrefix(title: string, fromDate: string, language: Language): string {
  if (hasOverduePrefix(title)) return title;
  const prefix = t('batch.overdueTitlePrefix', { date: fromDate }, language);
  const room = TITLE_MAX_CHARS - Array.from(prefix).length;
  const chars = Array.from(title);
  return prefix + (chars.length > room ? chars.slice(0, room).join('') : title);
}
```

- [ ] **Step 4: 运行，确认绿**

```bash
cd backend && ./node_modules/.bin/vitest run src/batch-compute/overdue-reschedule.spec.ts
```

Expected: PASS，全部通过。

- [ ] **Step 5: lint 并提交**

```bash
cd backend && npm run lint
git add backend/src/batch-compute/overdue-reschedule.ts backend/src/batch-compute/overdue-reschedule.spec.ts
git commit -m "夜间排期：新增逾期任务标题前缀的识别和拼接"
```

---

### Task 2.1: 加 `rescheduleOverdue` 节点并接进图

**Files:**
- Modify: `backend/src/batch-compute/batch-compute.service.spec.ts`
- Modify: `backend/src/batch-compute/batch-compute.service.ts`

**Interfaces:**
- Consumes: 1.1–1.3 的 `OVERDUE_LOOKBACK_DAYS`、`OVERDUE_CANDIDATE_DAYS`、`addDays`、`selectOverdue`、`buildOccupancy`、`planMoves`、`withOverduePrefix`。
- Produces（2.2、2.3 依赖）：图里的节点 `rescheduleOverdue`，返回 `{ tasksUpdated: <挪动条数> }`；`runForUser` 已经把 `finalState.tasksUpdated` 写进日志，不用再改。

- [ ] **Step 1: 补测试（红）**

在 `batch-compute.service.spec.ts` 的前几行改 `import`（`vitest` 那行加 `afterEach`，`typeorm` 那行加 `Repository`，再加一行 `addDays` 的导入）：

```ts
import { describe, it, expect, afterAll, afterEach, beforeEach, vi } from 'vitest';
import { DataSource, Repository } from 'typeorm';
```

```ts
import { addDays } from './overdue-reschedule';
```

在文件末尾 `afterAll(async () => {` 之前，加一个新的 `describe`，先只放辅助函数和下面 4 条用例：

```ts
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

  const insertUser = async (email: string) =>
    String((await ds!.query(`INSERT INTO users (email, password_hash) VALUES ($1, 'h') RETURNING id`, [email]))[0].id);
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
                status, source, parent_id, description, estimated_duration_min AS minutes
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
    service = new BatchComputeService(ds!.getRepository(User), taskRepo, ds!.getRepository(BatchComputeLog), { llm: { invoke: llmInvoke } } as never);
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

    expect(await snap(id)).toEqual({ ...before, title: '[2026-12-22未完成]读书', date: TODAY, date_end: TODAY });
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
});
```

- [ ] **Step 2: 运行，确认红**

```bash
cd backend && ./node_modules/.bin/vitest run src/batch-compute/batch-compute.service.spec.ts -t "重排逾期未完成的任务"
```

Expected: 4 条 FAIL，原因都是任务还停在 `2026-12-22`（例如 `expected '2026-12-22' to be '2026-12-23'`）。输出里**没有**「无法准备测试库」的警告、没有 skipped。

- [ ] **Step 3: 写节点并接进图**

在 `batch-compute.service.ts` 的 `import` 区追加：

```ts
import {
  OVERDUE_CANDIDATE_DAYS,
  OVERDUE_LOOKBACK_DAYS,
  addDays,
  buildOccupancy,
  planMoves,
  selectOverdue,
  withOverduePrefix,
} from './overdue-reschedule';
```

在 `writeTasks` 的定义之后、`const workflow = new StateGraph(StateAnnotation)` 之前，加节点：

```ts
    // 放在最后：读最新数据，避开刚补出来的任务；挪过去的 source=3 任务也不会让同一晚的空日子提前变成「已排好」
    const rescheduleOverdue = async (state: typeof StateAnnotation.State): Promise<Partial<typeof StateAnnotation.State>> => {
      let moved = 0;
      try {
        const today = state.runDate;
        const candidates = await this.taskRepo
          .createQueryBuilder('t')
          .where('t.user_id = :userId', { userId: state.userId })
          .andWhere('t.level = 4')
          .andWhere('t.period_start >= :from AND t.period_start < :today', {
            from: addDays(today, -OVERDUE_LOOKBACK_DAYS),
            today,
          })
          .orderBy('t.id', 'ASC')
          .getMany();
        const overdue = selectOverdue(candidates, today);
        if (overdue.length === 0) return { tasksUpdated: 0 };

        const upcoming = await this.taskRepo
          .createQueryBuilder('t')
          .where('t.user_id = :userId', { userId: state.userId })
          .andWhere('t.level = 4')
          .andWhere('t.period_start BETWEEN :today AND :end', {
            today,
            end: addDays(today, OVERDUE_CANDIDATE_DAYS - 1),
          })
          .getMany();

        const taskById = new Map(overdue.map((task) => [task.id, task]));
        for (const move of planMoves(overdue, today, buildOccupancy(upcoming))) {
          const task = taskById.get(move.taskId);
          if (!task) continue;
          const result = await this.taskRepo.update(
            { id: move.taskId, userId: state.userId, status: 1, periodStart: move.fromDate },
            {
              periodStart: move.toDate,
              periodEnd: move.toDate,
              startTime: move.startTime,
              endTime: move.endTime,
              title: withOverduePrefix(task.title, move.fromDate, state.user.language),
            },
          );
          if (result.affected) moved++;
        }
        if (moved > 0) this.logger.log(`用户 ${state.userId}：挪动了 ${moved} 个逾期未完成的任务`);
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        this.logger.error(`用户 ${state.userId}：重排逾期任务失败: ${message}`);
      }
      return { tasksUpdated: moved };
    };
```

把图的定义改成（加节点，并把 `writeTasks` 的出口从 `END` 改接到新节点）：

```ts
    const workflow = new StateGraph(StateAnnotation)
      .addNode('fetchData', fetchData)
      .addNode('generateSchedule', generateSchedule)
      .addNode('writeTasks', writeTasks)
      .addNode('rescheduleOverdue', rescheduleOverdue)
      .addEdge('__start__', 'fetchData')
      .addEdge('fetchData', 'generateSchedule')
      .addEdge('generateSchedule', 'writeTasks')
      .addEdge('writeTasks', 'rescheduleOverdue')
      .addEdge('rescheduleOverdue', END);
```

这一步先不单独 `try/catch` 每一条——2.2 再加（先让 2.2 的测试红，再改）。

- [ ] **Step 4: 运行，确认绿**

```bash
cd backend && ./node_modules/.bin/vitest run src/batch-compute
```

Expected: 本任务的 4 条用例通过；`src/batch-compute` 下原来的用例全部仍然通过（它们的日期都在今天之后，不会有逾期任务），总数 = 基线 + 本变更新增的。没有「无法准备测试库」警告、没有 skipped。

- [ ] **Step 5: 类型检查、lint 并提交**

```bash
cd backend && ./node_modules/.bin/tsc --noEmit -p tsconfig.build.json
cd backend && npm run lint
git add backend/src/batch-compute/batch-compute.service.ts backend/src/batch-compute/batch-compute.service.spec.ts
git commit -m "夜间排期：新增重排逾期未完成任务的节点"
```

Expected: `tsc` 没有输出（没有错误）；lint 没有 error。

---

### Task 2.2: 条件更新和错误隔离

**Files:**
- Modify: `backend/src/batch-compute/batch-compute.service.spec.ts`
- Modify: `backend/src/batch-compute/batch-compute.service.ts`

**Interfaces:**
- Consumes: 2.1 的节点。条件更新已经随 2.1 写进了 `taskRepo.update` 的第一个参数（`id`、`userId`、`status: 1`、`periodStart`），所以「读完之后被勾成已完成」的用例是**先绿**的；「单条失败」的用例先红。

- [ ] **Step 1: 补两条用例**

在 2.1 加的那个 `describe` 里，最后一条用例之后追加：

```ts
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
```

- [ ] **Step 2: 运行，确认状态**

```bash
cd backend && ./node_modules/.bin/vitest run src/batch-compute/batch-compute.service.spec.ts -t "重排逾期未完成的任务"
```

Expected: 「某条挪动失败」FAIL（2.1 里没有单条 `try/catch`，`boom` 会让整个节点被外层 `catch` 吃掉，a 已挪、b 抛错后 c 没被挪，`tasks_updated` 是 1 不是 2）；「读完之后被勾成已完成」PASS（条件更新已就位）。

- [ ] **Step 3: 给每一条加单独的错误隔离**

把 2.1 里 `for (const move of planMoves(...)) { ... }` 的循环体用 `try/catch` 包起来：

```ts
        for (const move of planMoves(overdue, today, buildOccupancy(upcoming))) {
          const task = taskById.get(move.taskId);
          if (!task) continue;
          try {
            const result = await this.taskRepo.update(
              { id: move.taskId, userId: state.userId, status: 1, periodStart: move.fromDate },
              {
                periodStart: move.toDate,
                periodEnd: move.toDate,
                startTime: move.startTime,
                endTime: move.endTime,
                title: withOverduePrefix(task.title, move.fromDate, state.user.language),
              },
            );
            if (result.affected) moved++;
          } catch (err: unknown) {
            const message = err instanceof Error ? err.message : String(err);
            this.logger.error(`用户 ${state.userId}：挪动逾期任务 ${move.taskId} 失败: ${message}`);
          }
        }
```

- [ ] **Step 4: 运行，确认绿**

```bash
cd backend && ./node_modules/.bin/vitest run src/batch-compute
```

Expected: 全部通过。

- [ ] **Step 5: 提交**

```bash
cd backend && ./node_modules/.bin/tsc --noEmit -p tsconfig.build.json
cd backend && npm run lint
git add backend/src/batch-compute/batch-compute.service.ts backend/src/batch-compute/batch-compute.service.spec.ts
git commit -m "夜间排期：逾期任务挪动单条失败只记日志，勾选中的任务不被覆盖"
```

---

### Task 2.3: 日志里的 `tasks_updated`

**Files:**
- Modify: `backend/src/batch-compute/batch-compute.service.spec.ts`

**Interfaces:**
- Consumes: 2.1 的节点返回 `{ tasksUpdated }`；`runForUser` 里原来就有 `tasksUpdated: finalState.tasksUpdated`，**这一步不需要改任何源码**。下面 4 条用例不会先红，作用是锁定行为。

- [ ] **Step 1: 补 4 条用例**

在同一个 `describe` 里继续追加：

```ts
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
```

- [ ] **Step 2: 运行，确认绿**

```bash
cd backend && ./node_modules/.bin/vitest run src/batch-compute/batch-compute.service.spec.ts -t "重排逾期未完成的任务"
```

Expected: 全部通过。

- [ ] **Step 3: 变异检查（确认这几条用例真能拦住回归）**

临时把节点末尾的 `return { tasksUpdated: moved };` 改成 `return {};`，运行上一步的命令。

Expected: 「没有年月周目标…」「模型调用失败时…」「补排和挪动同一晚发生」三条变红（`tasks_updated` 变成 0）。**确认后把改动还原**，再跑一遍确认全绿。

```bash
git diff --stat backend/src
```

Expected: 还原后 `backend/src` 下没有未提交的改动。

- [ ] **Step 4: 提交**

```bash
cd backend && npm run lint
git add backend/src/batch-compute/batch-compute.service.spec.ts
git commit -m "夜间排期：补逾期任务重排的日志条数和失败场景用例"
```

---

### Task 3.1: 单元测试收口

**Files:**
- Modify: `backend/src/batch-compute/overdue-reschedule.spec.ts`（只在缺场景时补）

- [ ] **Step 1: 对照规格场景逐条核对覆盖**

打开 `specs/planning/nightly-batch/spec.md` 里「重排逾期未完成的任务」的场景，对照下表，确认每一条都有对应的用例（单元或连库）。缺哪条就补哪条，补在对应的文件里：

| 规格场景 | 对应的用例 |
|---|---|
| 昨天未完成的手动任务挪到今天同一钟点 | 单元 `planMoves › 昨天的任务挪到今天`；连库 2.1 第 1 条 |
| 今天同一钟点已有任务时顺延 | 单元 `planMoves › 今天同一钟点有重叠…` |
| 首尾相接不算冲突 | 单元 `planMoves › 首尾相接不算冲突` |
| 已完成和系统生成的任务也算占用 | 单元 `planMoves › 已完成的任务和系统生成的任务也占用时间` |
| 已取消或没有起止时间的任务不算占用 | 单元 `planMoves › 已取消的和没有起止时间…` |
| 7 天内都冲突时落在今天并变成待办 | 单元 `planMoves › 7 天每天同一钟点…`；连库 2.1 第 2 条 |
| 没有起止时间的任务落在今天 | 单元 `planMoves › 本来没有起止时间的任务…` |
| 再次逾期时前缀保留最初的日期 | 单元 `withOverduePrefix › 已经带前缀的标题保持不变`；连库 3.2 |
| 英文用户使用英文前缀 | 单元 `withOverduePrefix › 英文用户`；连库 2.1 第 3 条 |
| 同一晚多条任务按初定日期先后落位 | 单元 `planMoves › 同一晚多条` |
| 已完成和已取消的任务不动 | 单元 `selectOverdue › 状态为 %i`；连库 3.2 |
| 今天及以后的任务不动 | 单元 `selectOverdue › %s（%s）的任务不选`；连库 3.2 |
| 早于回看范围的任务不动 | 单元 `selectOverdue › 回看范围含第 7 天`；连库 3.2 |
| 拆解方案的练习任务不动 | 单元 `selectOverdue › 带练习代号…`；连库 3.2 |
| 挪入已排好的日子不改动当天已有任务 | 连库 3.2 |
| 挪入的系统任务让空日子变成已排好 | 连库 3.2 |
| 只处理本人的任务 | 连库 2.1 第 4 条 |
| 某条挪动失败不影响其他任务和日志 | 连库 2.2 |
| 同一晚重复运行不再改动 | 连库 3.2 |
| 没有逾期任务时什么都不做 | 连库 2.3 第 2 条 |
| （四阶段流程）无高层级目标时仍然重排 | 连库 2.3 第 1 条 |
| （失败隔离）LLM 失败时逾期任务照常重排 | 连库 2.3 第 3 条 |
| （失败隔离）重排的条数记入日志 | 连库 2.3 第 4 条 |
| （不覆盖手动任务）逾期的手动任务可被重排，其余字段不变 | 连库 2.1 第 1 条 |

- [ ] **Step 2: 整份单元测试跑一遍**

```bash
cd backend && ./node_modules/.bin/vitest run src/batch-compute/overdue-reschedule.spec.ts
```

Expected: 全部通过；输出里用例数 = 1.1 + 1.2 + 1.4 + 1.3 各自新增数之和。

- [ ] **Step 3: 有补用例才提交**

```bash
git add backend/src/batch-compute/overdue-reschedule.spec.ts
git commit -m "夜间排期：补齐逾期任务重排的单元测试场景"
```

没有补就跳过这一步。

---

### Task 3.2: 连库用例收口

**Files:**
- Modify: `backend/src/batch-compute/batch-compute.service.spec.ts`

**Interfaces:**
- Consumes: 2.1–2.3 已经就位的实现。下面 5 条用例不会先红，作用是锁定规格里剩下的场景；如果哪条红了，说明实现有 bug，先修实现。

- [ ] **Step 1: 补 5 条用例**

在同一个 `describe` 里继续追加：

```ts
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

  it('再次逾期：挪过去仍未完成，第二天再挪，前缀保留最初的日期', async () => {
    const id = await insertTask(userId, {});
    await run();
    expect(await snap(id)).toMatchObject({ date: TODAY, title: '[2026-12-22未完成]读书' });

    vi.setSystemTime(new Date('2026-12-23T18:00:00.000Z')); // 北京时间 2026-12-24 02:00
    await run();

    expect(await snap(id)).toMatchObject({ date: D24, title: '[2026-12-22未完成]读书' });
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
```

- [ ] **Step 2: 运行**

```bash
cd backend && ./node_modules/.bin/vitest run src/batch-compute/batch-compute.service.spec.ts -t "重排逾期未完成的任务"
```

Expected: 全部通过，没有「无法准备测试库」警告、没有 skipped。

- [ ] **Step 3: 提交**

```bash
cd backend && npm run lint
git add backend/src/batch-compute/batch-compute.service.spec.ts
git commit -m "夜间排期：补逾期任务重排的连库场景用例"
```

---

### Task 3.3: 并发勾选和单条失败的变异检查

**Files:** 无代码改动（检查完要还原）

- [ ] **Step 1: 条件更新的变异检查**

临时把 `batch-compute.service.ts` 里 `this.taskRepo.update(` 的第一个参数里的 `status: 1,` 删掉，运行：

```bash
cd backend && ./node_modules/.bin/vitest run src/batch-compute/batch-compute.service.spec.ts -t "读完之后任务被用户勾成已完成"
```

Expected: FAIL（任务被挪了，`status` 还是 2 但日期变成了 `2026-12-23`，`tasks_updated` 变成 1）。**还原后再跑一遍确认变绿。**

- [ ] **Step 2: 单条错误隔离的变异检查**

临时把 2.2 加的那层单条 `try/catch` 去掉（让异常直接抛到外层 `catch`），运行：

```bash
cd backend && ./node_modules/.bin/vitest run src/batch-compute/batch-compute.service.spec.ts -t "某条挪动失败"
```

Expected: FAIL（`c` 没被挪动，`tasks_updated` 是 1）。**还原后再跑一遍确认变绿。**

- [ ] **Step 3: 确认没有残留改动**

```bash
git status --short backend
```

Expected: 没有输出（工作区干净）。

---

### Task 3.4: 全量回归、类型检查、lint

**Files:** 无代码改动

- [ ] **Step 1: 顺序跑整个后端测试**

```bash
cd backend && ./node_modules/.bin/vitest run
```

Expected: 全部通过，没有 skipped。如果出现零星的 hook timeout，单独重跑那个文件确认（并行跑会触发，不是回归）。

- [ ] **Step 2: 类型检查和 lint**

```bash
cd backend && ./node_modules/.bin/tsc --noEmit -p tsconfig.build.json
cd backend && npm run lint
```

Expected: 都没有错误。

- [ ] **Step 3: 确认老用例没被改动**

```bash
git diff origin/main...HEAD -- backend/src/batch-compute/planned-days.spec.ts backend/src/batch-compute/manual-task-conflict.spec.ts
git diff origin/main...HEAD -- backend/src/batch-compute/batch-compute.service.spec.ts | grep '^-' | grep -v '^---'
```

Expected: 第一条没有输出；第二条只能看到两行被改写的 `import`（`vitest` 那行加了 `afterEach`，`typeorm` 那行加了 `Repository`），其余没有删除行。

---

### Task 4.1: `openspec/prd.md`

**Files:**
- Modify: `openspec/prd.md`

- [ ] **Step 1: 改核心原则第 3 条**

把

```
3. **夜间排期只补还没排的日子，不碰用户已经有的安排。** 已经有夜间排期任务的日子整天不动，补排时避开用户手动任务占用的时间段，同一目标同一天已有子任务就不再补排，这三条是代码里的硬保护，不靠模型自觉（`backend/src/batch-compute/planned-days.ts`、`manual-task-conflict.ts`；`planning/nightly-batch`）。
```

改成

```
3. **夜间排期只补还没排的日子，不碰用户已经有的安排；唯一的例外是把过期没完成的任务挪到后面。** 已经有夜间排期任务的日子整天不动，补排时避开用户手动任务占用的时间段，同一目标同一天已有子任务就不再补排，这三条是代码里的硬保护，不靠模型自觉（`backend/src/batch-compute/planned-days.ts`、`manual-task-conflict.ts`；`planning/nightly-batch`）。过期没完成的日级任务由代码原地挪到后面的日子，标题加上初定日期，只改日期、钟点和标题，不调用模型（`backend/src/batch-compute/overdue-reschedule.ts`；`planning/nightly-batch`）。
```

- [ ] **Step 2: 改第 3 节 `planning` 一行**

在那一行「三条硬检查：已有排期的日子不动、避开手动任务时间段、同一目标同一天不重复」之后、`| \`nightly-batch\` |` 之前，加「；把过期没完成的日级任务挪到后面并标出初定日期」。

- [ ] **Step 3: 核对并提交**

```bash
grep -n "7 天\|七天" openspec/prd.md
git diff openspec/prd.md
```

Expected: 第一条没有与本变更相关的结果（基线不写具体天数）；`git diff` 只有上面两处。

```bash
git add openspec/prd.md
git commit -m "夜间排期：基线 prd 写明逾期任务挪动这个例外"
```

---

### Task 4.2: `openspec/arch.md`

**Files:**
- Modify: `openspec/arch.md`

- [ ] **Step 1: 改两处「三节点」**

- 第 44 行 `batch-compute` 一行：「夜间排期 Agent（定时触发、LangGraph 三节点）、运行日志；跳过测试账户」改成「夜间排期 Agent（定时触发、LangGraph 四节点，最后一个挪动过期未完成的任务）、运行日志；跳过测试账户」。
- 第 106 行：「夜间排期用 LangGraph 三节点流程」改成「夜间排期用 LangGraph 四节点流程」。

- [ ] **Step 2: 核对并提交**

```bash
grep -n "三节点" openspec/arch.md
```

Expected: 没有结果。

```bash
git add openspec/arch.md
git commit -m "夜间排期：基线 arch 的三节点改为四节点"
```

---

### Task 4.3: `README.md`

**Files:**
- Modify: `README.md`

- [ ] **Step 1: 四处改动**

0. 第 71 行：「夜间排期 Agent（LangGraph.js 三节点流程）」改成「夜间排期 Agent（LangGraph.js 四节点流程）」。（预检时发现的遗漏，已同步到 `tasks.md` 4.3 和 `design.md`。）
1. 第 3 行：「并在每天凌晨把新进入 30 天窗口的日子排好，已经排好的日子不会再被改动。」之后补一句「忘了勾选的过期任务会被挪到后面的日子，标题前标出原来的日期。」。
2. 第 31 行「每晚自动排期」一节：把「只写系统生成的任务，不会覆盖你手动安排的任何一条。」改成「补上的都是系统生成的任务，不会覆盖你手动安排的任何一条。另外，最近 7 天里日期已过、还没勾选完成的任务，会被挪到今天起后面的日子（尽量保持原来的钟点，7 天内找不到空位就落在今天、不带钟点），标题前加上 `[原日期未完成]`，所以忘了勾选也不会丢；这是夜间排期唯一会改动你已有任务的地方，只改日期、钟点和标题。」
3. 第 37 行：「夜间补上的新任务，要等下次打开 App 才会有通知。」改成「夜间补上的新任务和挪到后面的过期任务，要等下次打开 App 才会有通知。」

- [ ] **Step 2: 核对并提交**

```bash
git diff README.md
```

Expected: 只有上面四处；没有留下「已经排好的日子不会再被改动」与新增句子互相矛盾的说法（前者只指补排，上下文里读得通）；`grep -n "三节点" README.md` 没有结果。

```bash
git add README.md
git commit -m "夜间排期：README 补逾期任务挪动的说明"
```

---

### Task 4.4: `docs/architecture.md`

**Files:**
- Modify: `docs/architecture.md`

- [ ] **Step 1: 两处改动**

1. 第 72 行 `batch-compute` 一行末尾（「…硬检查同一目标同一天不重复及每周次数上限」之后）加「；排期之后把最近 7 天里日期已过、仍未完成的日级任务挪到后面（`overdue-reschedule.ts`，纯代码、不调用模型）」。
2. 第 169 行：「夜间排期只补新日子、不改已有任务，所以已排的通知不会因它过期；它补上的新任务要等用户下次打开 App 才有通知。」改成「夜间排期只补新日子、只挪已经过期的任务（它们没有待发通知），所以已排的通知不会因它过期；它补上的新任务和挪过去的任务要等用户下次打开 App 才有通知。」

- [ ] **Step 2: 核对并提交**

```bash
grep -n "不改已有任务" docs/architecture.md
```

Expected: 没有结果。

```bash
git add docs/architecture.md
git commit -m "夜间排期：技术架构文档补逾期任务挪动"
```

---

### Task 4.5: `docs/agent-architecture.md`

**Files:**
- Modify: `docs/agent-architecture.md`

- [ ] **Step 0: 第 10 行的节点数**

第 10 行表格里「LangGraph.js `StateGraph`（3 个节点）」改成「LangGraph.js `StateGraph`（4 个节点）」。（预检时发现的遗漏，已同步到 `tasks.md` 4.5 和 `design.md`。）

- [ ] **Step 1: 第 3 节的 mermaid 图加第四个节点**

把

```
  G --> W["writeTasks<br/>过滤、去重、写库"]
  W --> E(["结束"])
```

改成

```
  G --> W["writeTasks<br/>过滤、去重、写库"]
  W --> R["rescheduleOverdue<br/>挪动逾期未完成任务"]
  R --> E(["结束"])
```

- [ ] **Step 2: 节点表**

1. `writeTasks` 一行末尾的「夜间排期不再修改任何已有任务」改成「这个节点不修改任何已有任务」。
2. 在 `writeTasks` 一行之后加一行：

```
| `rescheduleOverdue` | 不调用模型，没有目标的用户也会跑，放在最后：读最近 7 天里日期已过、`status = 1`、没有练习代号的日级任务，按初定日期从早到晚逐条**原地**挪到今天起 7 天内第一个钟点不冲突的日子（占用不分来源、已完成的也算，已取消和没钟点的不算）；7 天都冲突或本来没钟点就落在今天并清掉钟点。只改日期、起止时间和标题，标题前加 `[原日期未完成]`（已有前缀不叠加）。带条件更新（`status = 1` 且日期没变），单条失败只记日志。放最后是为了不让挪过去的系统任务把同一晚的空日子提前变成「已排好」 |
```

- [ ] **Step 3: 日志那句**

「每个用户跑完都会在 `batch_compute_logs` 写一行：状态、新增和更新数量、错误信息、耗时。」改成「每个用户跑完都会在 `batch_compute_logs` 写一行：状态、新增和更新数量（更新是当晚挪动的逾期任务条数）、错误信息、耗时。」

- [ ] **Step 4: 核对并提交**

```bash
grep -n "不再修改任何已有任务" docs/agent-architecture.md
```

Expected: 没有结果；mermaid 里节点顺序与 `design.md` 的流程图一致。

```bash
git add docs/agent-architecture.md
git commit -m "夜间排期：Agent 架构文档加第四个节点"
```

---

### Task 4.6: `docs/database.md`

**Files:**
- Modify: `docs/database.md`

- [ ] **Step 1: 两处改动**

1. 第 75 行 `source` 一行：「夜间排期写 3；夜间排期不再修改已有任务」改成「夜间排期写 3；夜间排期只会改过期未完成任务的日期、起止时间和标题（`source` 不变），不改别的」。
2. 第 165 行 `batch_compute_logs` 一行：「`tasks_created/updated`（`updated` 恒为 0：夜间排期不再修改已有任务）」改成「`tasks_created/updated`（`updated` 是当晚挪动的逾期未完成任务条数，没有挪动时为 0）」。

- [ ] **Step 2: 核对并提交**

```bash
grep -n "恒为 0" docs/database.md
```

Expected: 没有结果。

```bash
git add docs/database.md
git commit -m "夜间排期：数据库文档改 source 和 tasks_updated 的说明"
```

---

### Task 4.7: 主规格的 Purpose（归档同步之后才能做）

**Files:**
- Modify: `openspec/specs/planning/nightly-batch/spec.md`（归档同步之后）

增量规格里写 Purpose 会被忽略，所以要等变更归档、增量规格合并进 `openspec/specs/` 之后再手工改。

- [ ] **Step 1: 改开头的 Purpose**

把「仅写入系统生成的任务，不覆盖用户手动创建的安排，并将每次运行结果记录到日志表。」改成「仅写入系统生成的任务，不覆盖用户手动创建的安排；排期之后，再把日期已过、仍未完成的日级任务原地挪到后面的日子并在标题前标出初定日期，这是对已有任务唯一的改动，不调用模型；每次运行结果记录到日志表。」

- [ ] **Step 2: 核对并提交**

```bash
openspec validate --specs --strict
git add openspec/specs/planning/nightly-batch/spec.md
git commit -m "夜间排期：主规格 Purpose 补逾期任务挪动"
```

Expected: 校验通过。

---

### Task 5.1: （可选）上线前统计会挪几条

**Files:** 无代码改动。**动手前先问用户**：这会起一个一次性 Fargate 任务去查生产库（只读）。

- [ ] **Step 1: 写只读 SQL**

```bash
cat > /tmp/overdue-count.sql <<'SQL'
SELECT user_id, count(*) AS overdue
FROM tasks
WHERE level = 4 AND status = 1 AND plan_practice IS NULL
  AND period_start <  (now() AT TIME ZONE 'Asia/Shanghai')::date
  AND period_start >= (now() AT TIME ZONE 'Asia/Shanghai')::date - 7
GROUP BY user_id ORDER BY overdue DESC;
SQL
```

- [ ] **Step 2: 执行并汇报**

```bash
deploy/admin-run-sql.sh /tmp/overdue-count.sql
```

Expected: 打印每个用户会被挪的条数。把结果告诉用户；没有做则在汇报里写明「跳过」。

---

### Task 5.2: 开 PR 和上线后核对

**Files:** 无代码改动

- [ ] **Step 1: 开 PR（用户要求时）**

```bash
git push -u origin HEAD
```

用 `gh pr create` 开 PR，标题简短说明做了什么，正文写：为什么（漏勾任务）、做了什么（四个节点、纯代码、前缀）、不做什么（模型、撤销、客户端）、测试计划（本计划的 3.1–3.4 和 4.x）。等 CI 全绿后**停下**，由用户合并，不执行 `gh pr merge`。

- [ ] **Step 2: 合并并部署后核对**

用户说已合并后盯部署。第一个 02:00 之后，用户确认可以时，用只读方式查：

```sql
SELECT user_id, run_date, status, tasks_created, tasks_updated
FROM batch_compute_logs ORDER BY id DESC LIMIT 5;
```

再抽查一条被挪的任务：`title` 以 `[YYYY-MM-DD未完成]` 开头、`period_start` 是运行当天或之后、起止时间要么与原来相同要么为空。Expected: 日志里有 `tasks_updated`，与 5.1 的统计相符；抽查的任务与规格一致。

---

## Self-Review

**1. 规格覆盖：** `specs/planning/nightly-batch/spec.md` 的每条要求都有任务对应——
- 「四阶段排期流程」→ 2.1（节点接进图）、2.3（没有目标仍重排）。
- 「不覆盖用户手动创建的任务」的例外 → 2.1 第 1 条用例（`source=1` 被挪、其余字段不变）。
- 「每用户独立运行与失败隔离」→ 2.2（单条失败）、2.3（日志条数、模型失败）。
- 「重排逾期未完成的任务」的 20 个场景 → 3.1 的对照表逐条指到用例。
- `design.md` 的 9 条决策：1（原地）→ 2.1；2（放最后）→ 2.1 的图和 3.2 最后一条；3、4（纯代码、占用单写）→ 1.2；5（前缀进标题）→ 1.3、1.4；6（常量）→ 1.1；7（方案练习不挪）→ 1.1 的 `selectOverdue`；8（条件更新）→ 2.2；9（不接撤销）→ 本计划不做任何撤销相关改动，不需要任务。
- `tasks.md` 的每一项（1.1–5.2）都在上面有同号任务。

**2. 占位符扫描：** 没有 TBD、「适当处理」之类的描述；每个代码步骤都给了完整代码；文档任务给了逐字的新旧文本（Task 4.1 第 2 步和 4.3 第 1 步用「在…之后加…」描述插入位置，插入的文字也已写全）。

**3. 类型一致性：** `selectOverdue`、`buildOccupancy`、`planMoves`、`OverdueMove`、`hasOverduePrefix`、`withOverduePrefix`、`addDays`、`OVERDUE_LOOKBACK_DAYS`、`OVERDUE_CANDIDATE_DAYS` 的名字和签名在 1.1、1.2、1.3 定义，2.1 使用时逐一对应；`OverdueMove` 的字段（`taskId`、`fromDate`、`toDate`、`startTime`、`endTime`）在 1.2 的测试、实现和 2.1 的节点里一致；日志三句话的格式与 Global Constraints 一致，2.2 的断言按 `挪动逾期任务 <taskId> 失败` 子串检查。

**已知的取舍（不是缺口）：** 3.2、2.3 的部分用例写出来就是绿的，用来锁定规格行为，计划里已逐条注明，并在 2.3、3.3 用变异检查证明它们能拦住回归。
