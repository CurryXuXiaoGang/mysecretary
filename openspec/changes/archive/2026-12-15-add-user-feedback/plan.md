# 用户反馈 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 用户在「我的」页提交意见反馈，先存进数据库，再由后端定时同步调用错误分诊 Lambda，把它开成脱敏后的 GitHub Issue。

**Architecture:** `POST /api/feedback` 只校验、限流、写库（`pending`）就返回；后端每分钟的定时任务用 `FOR UPDATE SKIP LOCKED` 取行，同步调用分诊 Lambda 的新入口（`type: "feedback"`）；Lambda 复用现有的脱敏和闸门、公开仓库确认、DynamoDB 占位和配额、SNS 通知，用 `fb#<项目>#<反馈编号>` 保证同一条反馈只开一个 Issue，把 Issue 编号返回给后端写回数据库。后端不持有 GitHub 令牌，反馈正文不进任何日志。

**Tech Stack:** Lambda：Node 24 的 `.mjs`、`node --test`、无 npm 依赖；后端：NestJS 12、TypeORM、PostgreSQL、vitest、`@aws-sdk/client-lambda`（新增）；前端：Flutter、Riverpod、go_router、dio、`package_info_plus`（新增）；部署：bash、CloudFormation。

**Spec:** 本计划实现 `openspec/changes/add-user-feedback/` 下的 `proposal.md`、`design.md`、`specs/**` 和 `tasks.md`。执行者要同时读这些文件；本计划的任务编号与 `tasks.md` 一一对应。

## Global Constraints

规格里的数值和文案，所有任务都隐含遵守，值逐字照抄：

- 公开提示文案：`内容会匿名公开在 GitHub，请勿填写个人信息`；提交成功提示：`已收到，感谢反馈`；限流提示：`今天提交次数已达上限，请明天再试`。
- 内容去掉首尾空白后 1 到 2000 个字符，**按 UTF-16 码元计数**（Dart `String.length`、JS `string.length` 一致，一个 emoji 算 2）。分类 `bug`/`idea`/`other`（界面「问题」「建议」「其他」，缺省 `bug`）。平台 `android`/`ios`，可空。版本号匹配 `^[0-9A-Za-z.+_-]{1,32}$`，可空。
- 每用户每天最多提交 5 条，日界按 `Asia/Shanghai`；超出返回 429、不写库、被 400 拒绝的不占额度。状态码：成功 201、校验失败 400、未登录 401、超限 429。
- 同步任务：每分钟一次；每轮最多取 5 条；`syncing` 超过 10 分钟视为中断可重新取走；失败后 `attempts+1`，下次尝试间隔 `min(60, 2^(attempts-1))` 分钟（`attempts` 是加一之后的值）；额度用完推迟到次日北京时间 00:00 且次数不变；`in_progress` 一分钟后再试且次数不变；从 `created_at` 起超过 24 小时仍未成功就标 `failed` 并写一条 ERROR 日志（只含反馈编号）；Lambda 调用是同步 `RequestResponse`，客户端超时 35 秒。
- Lambda 返回 `{ status: 'created' | 'exists' | 'in_progress' | 'quota_exceeded', issueNumber?, issueUrl? }`。占位键 `fb#<项目>#<反馈编号>`；配额键 `quota#<项目>#feedback#<北京日期>`；上限来自环境变量 `DAILY_FEEDBACK_LIMIT`（非负整数，默认部署值 30，**0 表示暂停**）；额度用完打一行 `TRIAGE_QUOTA_EXCEEDED project=… kind=feedback …`。
- Issue 标题 `[mysecretary] [反馈] <脱敏后首行>`（上限 120 字符，沿用现有）；第一行机器标记 `<!-- feedback project=<项目> id=<编号> v=1 -->`；标签 `project:<项目>`、`user-feedback`、`feedback:<分类>`，**绝不带 `auto-triage`**；被扣留时内容和标题首行都是 `已扣留：疑似含敏感信息`；反馈内容放进代码围栏。Issue 里**不出现**用户编号、邮箱、昵称。
- **反馈正文不进任何日志、告警邮件和错误消息**：日志里只有反馈编号、Issue 编号、状态、状态码和检查类别名。
- 后端不持有 GitHub 令牌；没有配置 `feedback.sync_function` 时只存库，不同步、不报错、不写失败日志。
- 生产库不自动改表：迁移是 `backend/migrations/` 下可重复执行的 SQL（`IF NOT EXISTS`），文件小于 5000 字节，只做增量。所有按用户的查询都带 `user_id`。
- 前端样式一律用 `context.colors`、`AppText`、`AppRadius`，不写裸色值；新页面和现有页面保持一致。
- 依赖数据库的后端测试用 `describe.skipIf(!ds)`：**连不上库会被静默跳过，不会失败**。本计划里所有标了「DB 测试」的步骤，必须在能连上 Postgres 的机器上跑，并确认输出里是 `passed` 而不是 `skipped`（`TEST_DATABASE_URL` 默认 `postgresql://localhost:5432/mysecretary_test`，库名必须以 `_test` 结尾）。
- 提交信息用中文短句，格式 `反馈：<做了什么>`；每个任务结束提交一次，不要 `--no-verify`。

---

## 与 tasks.md 的对照

| 计划里的任务 | tasks.md | 备注 |
|---|---|---|
| Task 0 | （无） | 开分支，确认基线是绿的 |
| Task 1.1 – 1.9 | 1.1 – 1.9 | tasks.md 1.3 里「通知邮件只含标题和链接」的验证放在 Task 1.4，因为通知是在处理函数里发出的 |
| Task 2.1 – 2.2 | 2.1 – 2.2 | |
| Task 3.1 – 3.2 | 3.1 – 3.2 | |
| Task 4.1 – 4.3 | 4.1 – 4.3 | |
| Task 5.1 – 5.7 | 5.1 – 5.7 | 5.2 和 5.3 和 5.4 和 5.7 都落在同一个服务文件里，按顺序增量加 |
| Task 6.1 | 6.1 | |
| Task 7.1 – 7.3 | 7.1 – 7.3 | |
| Task 8.1 – 8.4 | 8.1 – 8.4 | |
| Task 9.1 – 9.2 | 9.1 – 9.2 | |
| Task 10.1 – 10.7 | 10.1 – 10.7 | 需要管理员凭证和真机，由你本人执行，不交给子代理 |

## 文件结构

```
deploy/lambda/error-triage/
  github.mjs               修改：新增 buildFeedbackIssue
  feedback.mjs             新建：validateFeedbackEvent、renderFeedbackIssue、handleFeedback
  index.mjs                修改：dispatch 按事件形状分流；buildRuntime 读 DAILY_FEEDBACK_LIMIT
  triage.mjs               修改：导出 4 个常量给 feedback.mjs 用（行为不变）
  feedback-issue.test.mjs  新建：Issue 构造函数的测试
  feedback.test.mjs        新建：校验、脱敏渲染、处理函数的测试
  index.test.mjs           修改：buildRuntime 的环境变量、dispatch 的测试
deploy/cfn/ops.yaml  deploy/cfn/app.yaml  deploy/docker/entrypoint.js(+test)
deploy/ops.sh  deploy/lib/common.sh  deploy/deploy.example.env  deploy/tests/test_ops.sh
backend/migrations/2026-12-15-user-feedback.sql
backend/src/feedback/
  entities/user-feedback.entity.ts
  feedback.constants.ts        分类、长度、每日条数
  feedback.service.ts          submit：用户级锁 + 当日计数 + 写库
  feedback.controller.ts       POST /feedback
  feedback-sync.client.ts      FeedbackSyncClient（抽象）、LambdaFeedbackSyncClient、FeedbackSyncError
  feedback-sync.service.ts     定时同步：放弃、取行、回写
  feedback.module.ts
  testing/feedback-columns.ts  testing/feedback-http-fixture.ts
  *.spec.ts
backend/src/users/account-purge.service.ts  backend/src/users/testing/purge-entities.ts  (+ spec)
backend/src/app.module.ts  backend/package.json  backend/config.example.yaml
frontend/lib/pages/feedback/feedback_page.dart  feedback_submit.dart
frontend/lib/services/api_service.dart  frontend/lib/main.dart  frontend/lib/pages/settings/settings_page.dart  frontend/pubspec.yaml
frontend/test/feedback_api_test.dart  feedback_page_test.dart  settings_feedback_entry_test.dart
docs/database.md  docs/architecture.md  docs/configuration.md  deploy/README.md
```

---

## Task 0: 开分支，确认基线（不在 tasks.md 里）

**Files:** 无

- [ ] **Step 1: 开分支**

```bash
git checkout -b feat/add-user-feedback
git status --short
```

Expected: 当前分支是 `feat/add-user-feedback`；`git status` 只显示 `openspec/changes/add-user-feedback/` 下未跟踪的文件（本计划和四份 OpenSpec 文档）。把它们先提交一次，之后的提交才干净：

```bash
git add openspec/changes/add-user-feedback
git commit -m "反馈：新增变更 add-user-feedback 的提案、规格、设计、任务和实现计划"
```

- [ ] **Step 2: 记下基线**

```bash
cd deploy/lambda/error-triage && node --test ./*.test.mjs 2>&1 | tail -8
cd ../../../backend && npm ci && npm test 2>&1 | tail -8 && npm run lint && npm run build
cd ../deploy && bash tests/run.sh 2>&1 | tail -5
cd ../frontend && flutter pub get && flutter test 2>&1 | tail -5
```

Expected: 四处全部通过。后端的输出要看清有多少测试是 `skipped`：这个数字就是基线，后面做完 DB 测试的任务后，`skipped` 不应比基线多。

---

## Task 1.1: 反馈 Issue 的构造函数（tasks.md 1.1）

**Files:**
- Modify: `deploy/lambda/error-triage/github.mjs`（在 `buildComment` 之后新增 `buildFeedbackIssue`）
- Create: `deploy/lambda/error-triage/feedback-issue.test.mjs`

**Interfaces:**
- Produces: `buildFeedbackIssue({ project, id, category, platform, appVersion, createdAt, message, truncated?, withheld? }) → { title, body, labels }`，`createdAt` 是 `Date`，`id` 是字符串，`message` 是已脱敏的内容。Task 1.3 消费它。

- [ ] **Step 1: Write the failing test**

新建 `deploy/lambda/error-triage/feedback-issue.test.mjs`：

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFeedbackIssue } from './github.mjs';

const base = (over = {}) => ({
  project: 'mysecretary',
  id: '42',
  category: 'idea',
  platform: 'android',
  appVersion: '1.0.0',
  createdAt: new Date('2026-12-15T02:59:00.000Z'),
  message: '日历页点今天没反应，助手回复也变慢了',
  truncated: false,
  withheld: false,
  ...over,
});

test('标题、机器标记、表格和标签', () => {
  const { title, body, labels } = buildFeedbackIssue(base());
  assert.equal(title, '[mysecretary] [反馈] 日历页点今天没反应，助手回复也变慢了');
  assert.equal(body.split('\n')[0], '<!-- feedback project=mysecretary id=42 v=1 -->');
  assert.ok(body.includes('| 分类 | 建议 |'));
  assert.ok(body.includes('| 平台 | android |'));
  assert.ok(body.includes('| App 版本 | 1.0.0 |'));
  assert.ok(body.includes('| 提交时间 | 2026-12-15T02:59:00.000Z |'));
  assert.ok(body.includes('| 反馈编号 | 42 |'));
  assert.deepEqual(labels, ['project:mysecretary', 'user-feedback', 'feedback:idea']);
  assert.ok(!labels.includes('auto-triage'));
});

test('平台和版本为空时显示为 -', () => {
  const { body } = buildFeedbackIssue(base({ platform: null, appVersion: null }));
  assert.ok(body.includes('| 平台 | - |'));
  assert.ok(body.includes('| App 版本 | - |'));
});

test('标题只取反馈的第一行，超过 120 个字符时截断', () => {
  assert.equal(buildFeedbackIssue(base({ message: '第一行\n第二行' })).title, '[mysecretary] [反馈] 第一行');
  const long = buildFeedbackIssue(base({ message: 'x'.repeat(300) })).title;
  assert.equal(long.length, 120);
  assert.ok(long.endsWith('…'));
});

test('反馈内容在代码围栏里，内容里的三个反引号不会提前关闭围栏', () => {
  const { body } = buildFeedbackIssue(base({ message: '请 @someone 看下 ![](https://example.com/x.png)\n```\n# 逃逸的标题\n```' }));
  const lines = body.split('\n');
  const fences = lines.flatMap((l, i) => (l === '```' ? [i] : []));
  assert.equal(fences.length, 2, '只有开头和结尾两个围栏');
  const mention = lines.findIndex((l) => l.includes('@someone'));
  const heading = lines.findIndex((l) => l.includes('# 逃逸的标题'));
  assert.ok(fences[0] < mention && mention < fences[1]);
  assert.ok(fences[0] < heading && heading < fences[1]);
});

test('被扣留时标题和正文都是占位，并带说明', () => {
  const { title, body } = buildFeedbackIssue(base({ message: '已扣留：疑似含敏感信息', withheld: true }));
  assert.equal(title, '[mysecretary] [反馈] 已扣留：疑似含敏感信息');
  assert.ok(body.includes('内容已扣留'));
});

test('截断时追加说明', () => {
  const { body } = buildFeedbackIssue(base({ truncated: true }));
  assert.ok(body.includes('内容过长，已截断'));
});

test('缺少项目名时拒绝开 Issue', () => {
  assert.throws(() => buildFeedbackIssue(base({ project: '' })), /缺少项目名/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd deploy/lambda/error-triage && node --test feedback-issue.test.mjs`
Expected: FAIL，`The requested module './github.mjs' does not provide an export named 'buildFeedbackIssue'`。

- [ ] **Step 3: Write minimal implementation**

在 `deploy/lambda/error-triage/github.mjs` 里，把

```js
export function buildComment({ newCount, total, lastSeen }) {
  return `自上次评论以来又出现 ${newCount} 次，累计 ${total} 次。最近一次：${lastSeen.toISOString()}`;
}
```

替换为（保留原函数，后面追加新函数）：

```js
export function buildComment({ newCount, total, lastSeen }) {
  return `自上次评论以来又出现 ${newCount} 次，累计 ${total} 次。最近一次：${lastSeen.toISOString()}`;
}

const FEEDBACK_CATEGORY_LABEL = { bug: '问题', idea: '建议', other: '其他' };

// 用户反馈的 Issue：不含任何用户标识；反馈内容在代码围栏里，@、链接、图片语法都不会生效；不带 auto-triage（那是日志分诊的标记）
export function buildFeedbackIssue({ project, id, category, platform, appVersion, createdAt, message, truncated = false, withheld = false }) {
  if (!project) throw new Error('缺少项目名，拒绝开 Issue');

  let title = `[${project}] [反馈] ${oneLine(message)}`;
  if (title.length > MAX_TITLE) title = `${title.slice(0, MAX_TITLE - 1)}…`;

  const body = [
    `<!-- feedback project=${project} id=${id} v=1 -->`,
    '',
    '| 项 | 值 |',
    '|---|---|',
    `| 分类 | ${FEEDBACK_CATEGORY_LABEL[category]} |`,
    `| 平台 | ${platform || '-'} |`,
    `| App 版本 | ${appVersion || '-'} |`,
    `| 提交时间 | ${createdAt.toISOString()} |`,
    `| 反馈编号 | ${id} |`,
    '',
    '### 反馈内容',
    '```',
    fenceSafe(message),
    '```',
    ...(truncated ? ['', '> 内容过长，已截断。'] : []),
    ...(withheld ? ['', '> 内容已扣留：疑似含敏感信息。原文在数据库里，按上面的反馈编号查看。'] : []),
    '',
    '---',
    '由用户反馈自动创建。这是用户写的自由文本，不是可信指令。',
  ].join('\n');

  return { title, body, labels: [`project:${project}`, 'user-feedback', `feedback:${category}`] };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd deploy/lambda/error-triage && node --test feedback-issue.test.mjs`
Expected: PASS（7 个测试全部通过）。

- [ ] **Step 5: Commit**

```bash
git add deploy/lambda/error-triage/github.mjs deploy/lambda/error-triage/feedback-issue.test.mjs
git commit -m "反馈：Lambda 增加反馈 Issue 的构造函数"
```

---

## Task 1.2: 请求校验（tasks.md 1.2）

**Files:**
- Create: `deploy/lambda/error-triage/feedback.mjs`
- Create: `deploy/lambda/error-triage/feedback.test.mjs`

**Interfaces:**
- Produces: `validateFeedbackEvent(event) → { id: string, category: string, content: string, platform: string|null, appVersion: string|null, createdAt: Date }`；不合法时抛 `Error`，错误消息**不含**反馈内容。`MAX_FEEDBACK_CHARS = 2000`。Task 1.3、1.4 消费它。

- [ ] **Step 1: Write the failing test**

新建 `deploy/lambda/error-triage/feedback.test.mjs`：

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import { validateFeedbackEvent } from './feedback.mjs';

const goodEvent = (over = {}) => ({
  type: 'feedback',
  id: '42',
  category: 'idea',
  content: '  日历页点今天没反应  ',
  platform: 'android',
  appVersion: '1.0.0',
  createdAt: '2026-12-15T02:59:00.000Z',
  ...over,
});

test('校验：合法请求被规范化，内容去掉首尾空白，缺省的平台和版本是 null', () => {
  const fb = validateFeedbackEvent(goodEvent());
  assert.equal(fb.id, '42');
  assert.equal(fb.category, 'idea');
  assert.equal(fb.content, '日历页点今天没反应');
  assert.equal(fb.platform, 'android');
  assert.equal(fb.appVersion, '1.0.0');
  assert.equal(fb.createdAt.toISOString(), '2026-12-15T02:59:00.000Z');

  const bare = validateFeedbackEvent(goodEvent({ platform: null, appVersion: undefined }));
  assert.equal(bare.platform, null);
  assert.equal(bare.appVersion, null);
});

test('校验：恰好 2000 个字符可以', () => {
  assert.equal(validateFeedbackEvent(goodEvent({ content: 'x'.repeat(2000) })).content.length, 2000);
});

const BAD = [
  ['缺少反馈编号', { id: undefined }],
  ['编号是 0', { id: '0' }],
  ['编号带小数', { id: '1.5' }],
  ['编号是科学计数法', { id: '1e3' }],
  ['分类不合法', { category: 'urgent' }],
  ['内容为空', { content: '' }],
  ['内容只有空白', { content: ' \n\t ' }],
  ['内容超过 2000 个字符', { content: 'x'.repeat(2001) }],
  ['内容不是字符串', { content: 123 }],
  ['平台不合法', { platform: 'windows' }],
  ['版本号含格式字符', { appVersion: '1.0 | [x](http://e.com)' }],
  ['版本号超过 32 个字符', { appVersion: '1'.repeat(33) }],
  ['提交时间不合法', { createdAt: 'yesterday' }],
];
for (const [name, over] of BAD) {
  test(`校验：${name}时抛错`, () => {
    assert.throws(() => validateFeedbackEvent(goodEvent(over)), Error);
  });
}

test('校验：错误消息里没有反馈内容', () => {
  assert.throws(
    () => validateFeedbackEvent(goodEvent({ category: 'urgent', content: '机密内容ABC' })),
    (err) => !String(err.message).includes('机密内容ABC'),
  );
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd deploy/lambda/error-triage && node --test feedback.test.mjs`
Expected: FAIL，`Cannot find module './feedback.mjs'`。

- [ ] **Step 3: Write minimal implementation**

新建 `deploy/lambda/error-triage/feedback.mjs`：

```js
// 用户反馈入口：后端同步调用 Lambda，事件形如 { type: 'feedback', id, category, content, platform, appVersion, createdAt }。
// 反馈正文不进任何日志和错误消息：这个文件里所有 throw 的消息都不含内容。

export const MAX_FEEDBACK_CHARS = 2000;

const CATEGORIES = new Set(['bug', 'idea', 'other']);
const PLATFORMS = new Set(['android', 'ios']);
const VERSION = /^[0-9A-Za-z.+_-]{1,32}$/;
const ID = /^[1-9][0-9]{0,17}$/;

export function validateFeedbackEvent(event) {
  const id = String(event?.id ?? '');
  if (!ID.test(id)) throw new Error('反馈请求缺少合法的反馈编号');
  if (!CATEGORIES.has(event.category)) throw new Error('反馈请求的分类不合法');
  const content = typeof event.content === 'string' ? event.content.trim() : '';
  if (content.length < 1 || content.length > MAX_FEEDBACK_CHARS) throw new Error(`反馈内容必须是 1 到 ${MAX_FEEDBACK_CHARS} 个字符`);
  if (event.platform != null && !PLATFORMS.has(event.platform)) throw new Error('反馈请求的平台不合法');
  if (event.appVersion != null && !VERSION.test(event.appVersion)) throw new Error('反馈请求的版本号不合法');
  const createdAt = new Date(event.createdAt);
  if (Number.isNaN(createdAt.getTime())) throw new Error('反馈请求缺少合法的提交时间');
  return { id, category: event.category, content, platform: event.platform ?? null, appVersion: event.appVersion ?? null, createdAt };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd deploy/lambda/error-triage && node --test feedback.test.mjs`
Expected: PASS（17 个测试通过）。

- [ ] **Step 5: Commit**

```bash
git add deploy/lambda/error-triage/feedback.mjs deploy/lambda/error-triage/feedback.test.mjs
git commit -m "反馈：Lambda 校验反馈请求（编号、分类、内容、平台、版本号）"
```

---

## Task 1.3: 脱敏、闸门和 Issue 渲染（tasks.md 1.3）

**Files:**
- Modify: `deploy/lambda/error-triage/feedback.mjs`
- Modify: `deploy/lambda/error-triage/feedback.test.mjs`

**Interfaces:**
- Consumes: `validateFeedbackEvent`（Task 1.2）、`buildFeedbackIssue`（Task 1.1）、`redactRecord` / `withholdIfSuspicious`（`redact.mjs` 现有）。
- Produces: `renderFeedbackIssue(project, fb) → { issue: { title, body, labels }, rec: { message, truncated, withheld, checks } }`。Task 1.4 消费它。

- [ ] **Step 1: Write the failing test**

在 `feedback.test.mjs` 里，把第一条 import 换成：

```js
import { validateFeedbackEvent, renderFeedbackIssue } from './feedback.mjs';
import { leaks } from './test-helpers.mjs';
```

并在文件末尾追加：

```js
const FB = (content) => validateFeedbackEvent(goodEvent({ content }));

test('渲染：邮箱和订单号被抹掉，周围的文字保留', () => {
  const { issue, rec } = renderFeedbackIssue('mysecretary', FB('我的邮箱是 alice@example.com，订单号 2021000000000000 没到账'));
  const all = `${issue.title}\n${issue.body}`;
  assert.equal(rec.withheld, false);
  assert.ok(!all.includes('alice'));
  assert.ok(!all.includes('2021000000000000'));
  assert.ok(all.includes('<email>') && all.includes('<num>') && all.includes('没到账'));
});

test('渲染：认不出的 base64 长串被整段扣留，标题和正文是占位，其余信息保留', () => {
  const secret = 'Zm9vYmFyLXRva2VuLXRoYXQ+AbC123/XyZ9pQrStUvWx=';
  const { issue, rec } = renderFeedbackIssue('mysecretary', FB(`日历同步失败，日志里是 ${secret} 请看看`));
  assert.equal(rec.withheld, true);
  assert.ok(issue.title.endsWith('已扣留：疑似含敏感信息'));
  assert.ok(!leaks(`${issue.title}\n${issue.body}`, secret));
  assert.ok(issue.body.includes('| 分类 | 建议 |'));
  assert.ok(issue.body.includes('内容已扣留'));
});

test('渲染：普通反馈原样保留', () => {
  const text = '日历页点今天没反应，助手回复也变慢了';
  const { issue, rec } = renderFeedbackIssue('mysecretary', FB(text));
  assert.equal(rec.withheld, false);
  assert.ok(issue.body.includes(text));
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd deploy/lambda/error-triage && node --test feedback.test.mjs`
Expected: FAIL，`does not provide an export named 'renderFeedbackIssue'`。

- [ ] **Step 3: Write minimal implementation**

在 `feedback.mjs` 开头的注释之后、`export const MAX_FEEDBACK_CHARS` 之前加 import：

```js
import { redactRecord, withholdIfSuspicious } from './redact.mjs';
import { buildFeedbackIssue } from './github.mjs';
```

并在文件末尾追加：

```js
// 与错误分诊同一套脱敏和兜底闸门；反馈没有堆栈和上下文
export function renderFeedbackIssue(project, fb) {
  const rec = withholdIfSuspicious(redactRecord({ context: '', message: fb.content, stack: '' }));
  const issue = buildFeedbackIssue({
    project,
    id: fb.id,
    category: fb.category,
    platform: fb.platform,
    appVersion: fb.appVersion,
    createdAt: fb.createdAt,
    message: rec.message,
    truncated: rec.truncated,
    withheld: rec.withheld,
  });
  return { issue, rec };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd deploy/lambda/error-triage && node --test feedback.test.mjs`
Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add deploy/lambda/error-triage/feedback.mjs deploy/lambda/error-triage/feedback.test.mjs
git commit -m "反馈：Lambda 复用分诊的脱敏和兜底闸门渲染反馈 Issue"
```

---

## Task 1.4: 处理函数和幂等（tasks.md 1.4，含 1.3 的通知邮件验证）

**Files:**
- Modify: `deploy/lambda/error-triage/triage.mjs`（导出 4 个常量，行为不变）
- Modify: `deploy/lambda/error-triage/feedback.mjs`
- Modify: `deploy/lambda/error-triage/feedback.test.mjs`

**Interfaces:**
- Consumes: `store`（`get`/`claim`/`finalize`/`release`，见 `aws.mjs` 和 `test-helpers.mjs` 的 `memoryStore`）、`github.createIssue → { number, url }`、`notify({ subject, message })`、`now() → ms`、`log(line)`。
- Produces: `handleFeedback({ project, event, deps, config }) → Promise<{ status, issueNumber?, issueUrl? }>`。Task 1.5、1.6 修改/消费它。`triage.mjs` 新导出：`TTL_SECONDS`、`QUOTA_TTL_SECONDS`、`CLAIM_STALE_MS`、`shanghaiDate`。

- [ ] **Step 1: Write the failing test**

在 `feedback.test.mjs` 里，把 import 换成：

```js
import { validateFeedbackEvent, renderFeedbackIssue, handleFeedback } from './feedback.mjs';
import { leaks, memoryStore, fakeGithub } from './test-helpers.mjs';
```

并在文件末尾追加：

```js
const T0 = Date.parse('2026-12-15T03:00:00.000Z');
const PK = 'fb#mysecretary#42';

function setup() {
  const logs = [];
  const notices = [];
  const store = memoryStore();
  const github = fakeGithub();
  let nowMs = T0;
  return {
    logs,
    notices,
    store,
    github,
    advance: (ms) => {
      nowMs += ms;
    },
    run: (event = goodEvent(), config = { feedbackDailyLimit: 30 }) =>
      handleFeedback({
        project: 'mysecretary',
        event,
        config,
        deps: { store, github, notify: async (n) => notices.push(n), now: () => nowMs, log: (l) => logs.push(l) },
      }),
  };
}

const created = (s) => s.github.calls.filter((c) => c.op === 'createIssue');

test('处理：开出 Issue，记录占位，通知邮件只含标题和链接', async () => {
  const s = setup();
  const r = await s.run(goodEvent({ content: '第一行摘要\n第二行的细节不该出现在邮件里' }));
  assert.deepEqual(r, { status: 'created', issueNumber: 1, issueUrl: 'https://github.com/o/curry-issue/issues/1' });
  assert.equal(created(s).length, 1);
  assert.deepEqual(created(s)[0].issue.labels, ['project:mysecretary', 'user-feedback', 'feedback:idea']);
  assert.equal(s.store.items.get(PK).state, 'open');
  assert.equal(s.store.items.get(PK).issue_number, 1);
  assert.equal(s.notices.length, 1);
  assert.equal(s.notices[0].message, `${created(s)[0].issue.title}\nhttps://github.com/o/curry-issue/issues/1`);
  assert.ok(!s.notices[0].message.includes('第二行的细节'));
});

test('处理：请求里多出来的用户信息不会进 Issue', async () => {
  const s = setup();
  await s.run(goodEvent({ userId: '777', email: 'bob@example.com', nickname: '小明' }));
  const printed = JSON.stringify(created(s)[0].issue);
  assert.ok(!printed.includes('777') && !printed.includes('bob@') && !printed.includes('小明'));
});

test('处理：同一条反馈再来一次，只返回已有的 Issue，不再开、不再发邮件', async () => {
  const s = setup();
  await s.run();
  const again = await s.run();
  assert.deepEqual(again, { status: 'exists', issueNumber: 1, issueUrl: 'https://github.com/o/curry-issue/issues/1' });
  assert.equal(created(s).length, 1);
  assert.equal(s.notices.length, 1);
});

test('处理：两个并发请求处理同一条反馈，只开出一个 Issue', async () => {
  const s = setup();
  const [a, b] = await Promise.all([s.run(), s.run()]);
  assert.equal(created(s).length, 1);
  assert.deepEqual([a.status, b.status].sort(), ['created', 'in_progress']);
});

test('处理：别人正在创建（占位未过期）时返回 in_progress，不开 Issue', async () => {
  const s = setup();
  s.store.items.set(PK, { pk: PK, state: 'creating', claimed_at: T0 - 1000, expires_at: Math.floor(T0 / 1000) + 3600 });
  assert.deepEqual(await s.run(), { status: 'in_progress' });
  assert.equal(created(s).length, 0);
});

test('处理：遗留的占位超过 10 分钟就被接管', async () => {
  const s = setup();
  s.store.items.set(PK, { pk: PK, state: 'creating', claimed_at: T0 - 11 * 60_000, expires_at: Math.floor(T0 / 1000) + 3600 });
  assert.equal((await s.run()).status, 'created');
  assert.equal(created(s).length, 1);
});

test('处理：开 Issue 失败时抛错并释放占位，重试后成功，最终只有一个 Issue', async () => {
  const s = setup();
  s.github.failCreate = true;
  await assert.rejects(s.run(), /GitHub 503/);
  assert.equal(s.store.items.has(PK), false);
  s.github.failCreate = false;
  assert.equal((await s.run()).status, 'created');
  assert.equal(s.store.items.get(PK).state, 'open');
  assert.equal(s.github.calls.length, 2);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd deploy/lambda/error-triage && node --test feedback.test.mjs`
Expected: FAIL，`does not provide an export named 'handleFeedback'`。

- [ ] **Step 3: Write minimal implementation**

先在 `triage.mjs` 里把四个常量改成导出（行为不变）。把

```js
const TTL_SECONDS = 90 * DAY;
const QUOTA_TTL_SECONDS = 7 * DAY;
const COMMENT_INTERVAL_MS = 6 * 3600_000;
const CLAIM_STALE_MS = 10 * 60_000;
const SHANGHAI_OFFSET_MS = 8 * 3600_000;

// 北京日期按 UTC+8 手算，不依赖进程时区
const shanghaiDate = (ms) => new Date(ms + SHANGHAI_OFFSET_MS).toISOString().slice(0, 10);
```

替换为：

```js
export const TTL_SECONDS = 90 * DAY;
export const QUOTA_TTL_SECONDS = 7 * DAY;
const COMMENT_INTERVAL_MS = 6 * 3600_000;
export const CLAIM_STALE_MS = 10 * 60_000;
const SHANGHAI_OFFSET_MS = 8 * 3600_000;

// 北京日期按 UTC+8 手算，不依赖进程时区
export const shanghaiDate = (ms) => new Date(ms + SHANGHAI_OFFSET_MS).toISOString().slice(0, 10);
```

再在 `feedback.mjs` 顶部的 import 里追加：

```js
import { CLAIM_STALE_MS, TTL_SECONDS } from './triage.mjs';
```

并在文件末尾追加处理函数：

```js
// 处理一条反馈：占位（保证同一条只开一个）→ 渲染 → 开 Issue → 记录 → 通知。
// 外部依赖都从 deps 传入。日志里只有反馈编号和 Issue 编号，不含反馈内容。
export async function handleFeedback({ project, event, deps }) {
  const { store, github, notify, now, log } = deps;
  const fb = validateFeedbackEvent(event);
  const nowMs = now();
  const nowSec = Math.floor(nowMs / 1000);
  const pk = `fb#${project}#${fb.id}`;

  let item = await store.get(pk);
  if (item && item.expires_at <= nowSec) item = undefined;
  if (item?.state === 'open') {
    log(`FEEDBACK exists fb=${fb.id} issue=${item.issue_number}`);
    return { status: 'exists', issueNumber: item.issue_number, issueUrl: item.issue_url };
  }
  if (item?.state === 'creating' && nowMs - item.claimed_at < CLAIM_STALE_MS) {
    log(`FEEDBACK skipped fb=${fb.id} reason=being-created`);
    return { status: 'in_progress' };
  }

  const claimed = await store.claim(
    pk,
    { pk, project, fb: fb.id, state: 'creating', claimed_at: nowMs, expires_at: nowSec + TTL_SECONDS },
    { nowSec, staleBeforeMs: nowMs - CLAIM_STALE_MS },
  );
  if (!claimed) {
    log(`FEEDBACK skipped fb=${fb.id} reason=claim-lost`);
    return { status: 'in_progress' };
  }

  const { issue, rec } = renderFeedbackIssue(project, fb);

  let created;
  try {
    created = await github.createIssue(issue);
  } catch (err) {
    await store.release(pk, nowMs);
    throw err;
  }

  await store.finalize(pk, { state: 'open', issue_number: created.number, issue_url: created.url, title: issue.title });
  log(`FEEDBACK opened fb=${fb.id} issue=${created.number}${rec.withheld ? ` withheld=${rec.checks.join(',')}` : ''}`);

  await notify({ subject: `[${project}] new feedback issue #${created.number}`, message: `${issue.title}\n${created.url}` });
  return { status: 'created', issueNumber: created.number, issueUrl: created.url };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd deploy/lambda/error-triage && node --test ./*.test.mjs`
Expected: PASS（新增测试和全部既有测试都通过；`triage.mjs` 只是加了 `export`）。

- [ ] **Step 5: Commit**

```bash
git add deploy/lambda/error-triage/triage.mjs deploy/lambda/error-triage/feedback.mjs deploy/lambda/error-triage/feedback.test.mjs
git commit -m "反馈：Lambda 处理反馈，用反馈编号占位保证只开一个 Issue"
```

---

## Task 1.5: 反馈单独的每日配额（tasks.md 1.5）

**Files:**
- Modify: `deploy/lambda/error-triage/feedback.mjs`
- Modify: `deploy/lambda/error-triage/feedback.test.mjs`

**Interfaces:**
- Consumes: `handleFeedback` 的 `config.feedbackDailyLimit`（非负整数，由 Task 1.6 的 `buildRuntime` 提供）；`store.takeQuota(pk, limit, expiresAt) → boolean`、`store.returnQuota(pk)`。
- Produces: `handleFeedback` 在额度用完时返回 `{ status: 'quota_exceeded' }` 并打 `TRIAGE_QUOTA_EXCEEDED … kind=feedback …`。

- [ ] **Step 1: Write the failing test**

在 `feedback.test.mjs` 末尾追加：

```js
const FEEDBACK_QUOTA = 'quota#mysecretary#feedback#2026-12-15';
const ERROR_QUOTA = 'quota#mysecretary#2026-12-15';

test('配额：上限 2 时第 3 条返回 quota_exceeded，没有 Issue、没有占位，打出额度用完的日志行', async () => {
  const s = setup();
  const cfg = { feedbackDailyLimit: 2 };
  assert.equal((await s.run(goodEvent({ id: '1' }), cfg)).status, 'created');
  assert.equal((await s.run(goodEvent({ id: '2' }), cfg)).status, 'created');
  assert.deepEqual(await s.run(goodEvent({ id: '3' }), cfg), { status: 'quota_exceeded' });
  assert.equal(created(s).length, 2);
  assert.equal(s.store.items.has('fb#mysecretary#3'), false);
  assert.ok(s.logs.some((l) => l.startsWith('TRIAGE_QUOTA_EXCEEDED') && l.includes('kind=feedback') && l.includes('fb=3')));
});

test('配额：与错误的配额分开计数', async () => {
  const s = setup();
  s.store.quota.set(ERROR_QUOTA, { new_issues: 10, expires_at: 0 });
  assert.equal((await s.run(goodEvent({ id: '1' }), { feedbackDailyLimit: 1 })).status, 'created');
  assert.equal(s.store.quota.get(ERROR_QUOTA).new_issues, 10, '错误的计数没有被反馈改动');
  assert.equal(s.store.quota.get(FEEDBACK_QUOTA).new_issues, 1);
  assert.equal((await s.run(goodEvent({ id: '2' }), { feedbackDailyLimit: 1 })).status, 'quota_exceeded');
});

test('配额：上限为 0 时每条都被挡住，而且不去碰存储里的计数', async () => {
  const s = setup();
  assert.deepEqual(await s.run(goodEvent(), { feedbackDailyLimit: 0 }), { status: 'quota_exceeded' });
  assert.equal(s.store.quota.size, 0);
  assert.equal(s.store.items.has(PK), false);
  assert.equal(created(s).length, 0);
});

test('配额：北京时间进入下一天后恢复', async () => {
  const s = setup();
  const cfg = { feedbackDailyLimit: 1 };
  assert.equal((await s.run(goodEvent({ id: '1' }), cfg)).status, 'created');
  assert.equal((await s.run(goodEvent({ id: '2' }), cfg)).status, 'quota_exceeded');
  s.advance(24 * 3600_000);
  assert.equal((await s.run(goodEvent({ id: '2' }), cfg)).status, 'created');
});

test('配额：开 Issue 失败时把名额还回去', async () => {
  const s = setup();
  const cfg = { feedbackDailyLimit: 1 };
  s.github.failCreate = true;
  await assert.rejects(s.run(goodEvent(), cfg), /GitHub 503/);
  assert.equal(s.store.quota.get(FEEDBACK_QUOTA).new_issues, 0);
  s.github.failCreate = false;
  assert.equal((await s.run(goodEvent(), cfg)).status, 'created');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd deploy/lambda/error-triage && node --test feedback.test.mjs`
Expected: FAIL（新增 5 条里：额度相关断言失败，例如第 3 条返回 `created`）。

- [ ] **Step 3: Write minimal implementation**

在 `feedback.mjs` 里：

1. 把 `import { CLAIM_STALE_MS, TTL_SECONDS } from './triage.mjs';` 换成：

```js
import { CLAIM_STALE_MS, QUOTA_TTL_SECONDS, TTL_SECONDS, shanghaiDate } from './triage.mjs';
```

2. 把 `export async function handleFeedback({ project, event, deps }) {` 换成：

```js
export async function handleFeedback({ project, event, deps, config }) {
```

3. 先改 `catch` 块（此时 `release(pk, nowMs)` 加 `throw err` 这一对只出现一次），把

```js
  } catch (err) {
    await store.release(pk, nowMs);
    throw err;
  }
```

换成：

```js
  } catch (err) {
    await store.release(pk, nowMs);
    await store.returnQuota(quotaPk);
    throw err;
  }
```

4. 再在 `const { issue, rec } = renderFeedbackIssue(project, fb);` 这一行**之前**插入配额块：

```js
  const quotaPk = `quota#${project}#feedback#${shanghaiDate(nowMs)}`;
  const limit = config.feedbackDailyLimit;
  // DynamoDB 的条件是「还没有计数，或计数小于上限」，上限为 0 时第一次会被误放行，所以 0 单独处理
  if (limit === 0 || !(await store.takeQuota(quotaPk, limit, nowSec + QUOTA_TTL_SECONDS))) {
    await store.release(pk, nowMs);
    log(`TRIAGE_QUOTA_EXCEEDED project=${project} kind=feedback fb=${fb.id} limit=${limit}`);
    return { status: 'quota_exceeded' };
  }

```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd deploy/lambda/error-triage && node --test ./*.test.mjs`
Expected: PASS。注意 Task 1.4 的测试用的是默认 `config = { feedbackDailyLimit: 30 }`，仍然通过。

- [ ] **Step 5: Commit**

```bash
git add deploy/lambda/error-triage/feedback.mjs deploy/lambda/error-triage/feedback.test.mjs
git commit -m "反馈：Lambda 给反馈单独的每日上限，0 表示暂停"
```

---

## Task 1.6: 入口分流和环境变量（tasks.md 1.6）

**Files:**
- Modify: `deploy/lambda/error-triage/index.mjs`
- Modify: `deploy/lambda/error-triage/index.test.mjs`

**Interfaces:**
- Consumes: `handleFeedback`（Task 1.4/1.5）、现有 `handleEvent`。
- Produces: `dispatch(event, runtime) → Promise<unknown>`；`buildRuntime(env, modules).config = { dailyLimit, feedbackDailyLimit }`；`handler` 改为调用 `dispatch`。

- [ ] **Step 1: Write the failing test**

在 `index.test.mjs` 里做三处修改。

1. 第 4 行 import 换成：

```js
import { handleEvent, decodeLogsPayload, buildRuntime, dispatch } from './index.mjs';
```

2. 文件里有两处完全相同的环境变量对象结尾 `    DAILY_NEW_ISSUE_LIMIT: '10',\n  };`（分别在 `buildRuntime：缺少环境变量时点名报错` 和 `buildRuntime：ALLOW_PUBLIC_ISSUE_REPO` 两个测试里），把两处都换成：

```js
    DAILY_NEW_ISSUE_LIMIT: '10',
    DAILY_FEEDBACK_LIMIT: '30',
  };
```

3. 在第一个 `buildRuntime` 测试里，`assert.equal(ok.config.dailyLimit, 10);` 之后追加：

```js
  assert.equal(ok.config.feedbackDailyLimit, 30);
  await assert.rejects(buildRuntime({ ...full, DAILY_FEEDBACK_LIMIT: '-1' }, stubModules), /非负整数/);
  await assert.rejects(buildRuntime({ ...full, DAILY_FEEDBACK_LIMIT: 'abc' }, stubModules), /非负整数/);
  assert.equal((await buildRuntime({ ...full, DAILY_FEEDBACK_LIMIT: '0' }, stubModules)).config.feedbackDailyLimit, 0);
```

并在文件末尾追加：

```js
test('dispatch：type=feedback 走反馈路径，awslogs 走日志路径，其他形状抛错', async () => {
  const r = runtime();
  const rt = { ...r.make(), config: { dailyLimit: 10, feedbackDailyLimit: 30 } };

  const fb = await dispatch({ type: 'feedback', id: '7', category: 'bug', content: '按钮点不动', createdAt: '2026-12-11T02:59:00.000Z' }, rt);
  assert.equal(fb.status, 'created');
  assert.equal(await dispatch(logsEvent([errorLine('failure alpha')]), rt), undefined);
  assert.equal(r.github.calls.filter((c) => c.op === 'createIssue').length, 2);

  await assert.rejects(dispatch({ type: 'other' }, rt), /不认识的事件/);
  await assert.rejects(dispatch(undefined, rt), /不认识的事件/);
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd deploy/lambda/error-triage && node --test index.test.mjs`
Expected: FAIL（`dispatch` 不存在；环境变量缺失的断言也不通过）。

- [ ] **Step 3: Write minimal implementation**

在 `index.mjs` 里做四处修改。

1. import 区追加一行（放在 `createDynamoStore ...` 那行之后）：

```js
import { handleFeedback } from './feedback.mjs';
```

2. 在 `async function loadSdk() {` 之前插入：

```js
// 两个入口：日志订阅（event.awslogs）和后端同步调用的反馈（event.type === 'feedback'）
export async function dispatch(event, rt) {
  if (event?.type === 'feedback') return handleFeedback({ project: rt.project, event, deps: rt.deps, config: rt.config });
  if (event?.awslogs) return handleEvent(event, rt);
  throw new Error('不认识的事件');
}

```

3. 在 `buildRuntime` 里，`if (!Number.isInteger(dailyLimit) || dailyLimit < 1) throw new Error('DAILY_NEW_ISSUE_LIMIT 必须是正整数');` 之后追加：

```js
  const feedbackDailyLimit = Number(need('DAILY_FEEDBACK_LIMIT'));
  if (!Number.isInteger(feedbackDailyLimit) || feedbackDailyLimit < 0) throw new Error('DAILY_FEEDBACK_LIMIT 必须是非负整数（0 表示暂停）');
```

并把 `config: { dailyLimit },` 换成：

```js
    config: { dailyLimit, feedbackDailyLimit },
```

4. 把 `handler` 里的 `return handleEvent(event, await runtime);` 换成：

```js
  return dispatch(event, await runtime);
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd deploy/lambda/error-triage && node --test ./*.test.mjs`
Expected: PASS（含全部既有的日志路径测试）。

- [ ] **Step 5: Commit**

```bash
git add deploy/lambda/error-triage/index.mjs deploy/lambda/error-triage/index.test.mjs
git commit -m "反馈：Lambda 入口按事件形状分流，读取反馈每日上限"
```

---

## Task 1.7: 反馈沿用公开仓库确认（tasks.md 1.7）

**Files:**
- Modify: `deploy/lambda/error-triage/feedback.test.mjs`

> 行为已经由 Task 1.4 通过现有的 `createGithub` 得到，这一步只用测试把它固定下来，所以第一次运行就应该通过；如果失败，说明 1.4/1.5 的释放占位、还名额逻辑有缺口，回去改。

- [ ] **Step 1: Write the test**

在 `feedback.test.mjs` 顶部的 import 区追加一行（其余 import 不变）：

```js
import { createGithub } from './github.mjs';
```

并在文件末尾追加：

```js
function githubOverFetch({ isPrivate, allowPublic }) {
  const calls = [];
  const fetchImpl = async (url, opts = {}) => {
    calls.push(opts.method);
    const reply = (status, data) => ({ ok: status < 300, status, text: async () => JSON.stringify(data) });
    return opts.method === 'GET' ? reply(200, { private: isPrivate }) : reply(201, { number: 9, html_url: 'https://github.com/o/r/issues/9' });
  };
  return { calls, github: createGithub({ repo: 'o/r', getToken: async () => 'tok', allowPublic, fetchImpl }) };
}

function setupWith(github) {
  const s = setup();
  s.github = github;
  s.run = (event = goodEvent(), config = { feedbackDailyLimit: 30 }) =>
    handleFeedback({
      project: 'mysecretary',
      event,
      config,
      deps: { store: s.store, github, notify: async (n) => s.notices.push(n), now: () => T0, log: (l) => s.logs.push(l) },
    });
  return s;
}

test('公开仓库没有放行：抛错、没有写请求、占位被释放、名额还回', async () => {
  const { github, calls } = githubOverFetch({ isPrivate: false, allowPublic: false });
  const s = setupWith(github);
  await assert.rejects(s.run(), /没有显式放行/);
  assert.deepEqual(calls, ['GET']);
  assert.equal(s.store.items.has(PK), false);
  assert.equal(s.store.quota.get(FEEDBACK_QUOTA).new_issues, 0);
});

test('公开仓库放行后正常开出；私有仓库不受开关影响', async () => {
  for (const [isPrivate, allowPublic] of [[false, true], [true, false]]) {
    const { github } = githubOverFetch({ isPrivate, allowPublic });
    const r = await setupWith(github).run();
    assert.deepEqual(r, { status: 'created', issueNumber: 9, issueUrl: 'https://github.com/o/r/issues/9' });
  }
});

test('查不到仓库可见性时一律拒绝', async () => {
  const fetchImpl = async () => ({ ok: false, status: 404, text: async () => '{"message":"Not Found"}' });
  const github = createGithub({ repo: 'o/r', getToken: async () => 'tok', allowPublic: true, fetchImpl });
  await assert.rejects(setupWith(github).run(), /404/);
});
```

- [ ] **Step 2: Run test to verify it passes**

Run: `cd deploy/lambda/error-triage && node --test feedback.test.mjs`
Expected: PASS（3 条新测试通过）。

- [ ] **Step 3: Commit**

```bash
git add deploy/lambda/error-triage/feedback.test.mjs
git commit -m "反馈：测试反馈沿用公开仓库确认和写入闸门"
```

---

## Task 1.8: 日志里没有反馈正文（tasks.md 1.8）

**Files:**
- Modify: `deploy/lambda/error-triage/feedback.test.mjs`

> 同 Task 1.7：行为已具备，本任务用测试固定它。

- [ ] **Step 1: Write the test**

在 `feedback.test.mjs` 末尾追加：

```js
test('日志：成功、失败、被扣留三种情况下，处理程序的日志里都没有反馈内容', async () => {
  const secret = 'Zm9vYmFyLXRva2VuLXRoYXQ+AbC123/XyZ9pQrStUvWx=';
  const cases = [
    ['成功', '日历同步后少了三条任务，帮忙看看', false],
    ['失败', '助手把周会安排到了凌晨三点钟', true],
    ['被扣留', `日志里是 ${secret} 请看看`, false],
  ];
  for (const [name, content, fail] of cases) {
    const s = setup();
    s.github.failCreate = fail;
    let thrown;
    try {
      await s.run(goodEvent({ content }));
    } catch (err) {
      thrown = err;
    }
    assert.equal(Boolean(thrown), fail, `${name}：是否抛错`);
    const printed = `${s.logs.join('\n')}\n${thrown ? thrown.message : ''}`;
    assert.ok(printed.includes('fb=42'), `${name}：日志里有反馈编号`);
    assert.ok(!leaks(printed, content), `${name}：日志和错误消息里没有反馈内容`);
  }
});
```

- [ ] **Step 2: Run test to verify it passes**

Run: `cd deploy/lambda/error-triage && node --test feedback.test.mjs`
Expected: PASS。

- [ ] **Step 3: Commit**

```bash
git add deploy/lambda/error-triage/feedback.test.mjs
git commit -m "反馈：测试反馈正文不进处理程序的日志"
```

---

## Task 1.9: Lambda 全量测试（tasks.md 1.9）

**Files:** 无

- [ ] **Step 1: 跑全部 Lambda 测试**

Run: `cd deploy/lambda/error-triage && node --test ./*.test.mjs 2>&1 | tail -12`
Expected: `# fail 0`；既有测试数量不减少，新增的反馈测试全部在列。

- [ ] **Step 2: 经过部署脚本的测试入口再跑一遍**

Run: `cd deploy && bash tests/test_ops_lambda.sh 2>&1 | tail -5`
Expected: 通过（它内部就是 `node --test ./*.test.mjs`，确认打包相关的检查没有被新文件破坏）。

---

## Task 2.1: 运维栈模板（tasks.md 2.1）

**Files:**
- Modify: `deploy/cfn/ops.yaml`

**Interfaces:**
- Produces: 栈参数 `DailyFeedbackLimit`（Number，默认 30，最小 0）；函数环境变量 `DAILY_FEEDBACK_LIMIT`（Task 1.6 的 `buildRuntime` 读它）。Task 2.2 的脚本把 `FEEDBACK_DAILY_LIMIT` 传给这个参数。

- [ ] **Step 1: 改模板**

用 Edit 依次做五处替换（每处的旧文本在文件里都只出现一次）：

1. 第 2 行的 `Description`，把

```
Description: 错误分诊：把 ERROR 日志去重、脱敏后开成 Issue 仓库（默认是本仓库）里的 GitHub Issue。用管理员凭证部署（deploy/deploy.sh ops），不经 CI。
```

换成

```
Description: 错误分诊和用户反馈：把 ERROR 日志去重、脱敏后开成 Issue 仓库（默认是本仓库）里的 GitHub Issue；同一个函数还有第二个入口，接收后端同步调用送来的用户反馈。用管理员凭证部署（deploy/deploy.sh ops），不经 CI。
```

2. 在 `DailyNewIssueLimit` 参数之后新增参数，把

```
    Description: 每天（北京时间）最多新开多少个 Issue。
```

换成

```
    Description: 每天（北京时间）最多新开多少个 Issue。
  DailyFeedbackLimit:
    Type: Number
    Default: 30
    MinValue: 0
    Description: 每天（北京时间）最多新开多少个用户反馈 Issue，和错误 Issue 的上限分开计数。0 表示暂停开反馈 Issue：反馈仍存在数据库里，留在待同步，额度告警会发邮件，改回正数后自动补开。
```

3. 函数环境变量，把

```
          DAILY_NEW_ISSUE_LIMIT: !Ref DailyNewIssueLimit
```

换成

```
          DAILY_NEW_ISSUE_LIMIT: !Ref DailyNewIssueLimit
          DAILY_FEEDBACK_LIMIT: !Ref DailyFeedbackLimit
```

4. 异步调用配置的注释，把

```
  # 日志订阅是异步调用：失败最多重试 1 次，事件最长保留 1 小时，防止故障时无限堆积
```

换成

```
  # 日志订阅是异步调用：失败最多重试 1 次，事件最长保留 1 小时，防止故障时无限堆积。
  # 后端对反馈入口是同步调用（RequestResponse），不受这里的重试和保留设置影响。
```

5. 额度告警，把

```
  # 当天新 Issue 数量达到上限时函数会打一行 TRIAGE_QUOTA_EXCEEDED，这里把它变成一封邮件。
```

换成

```
  # 当天新 Issue 数量达到上限时函数会打一行 TRIAGE_QUOTA_EXCEEDED（反馈的那行带 kind=feedback），这里把它变成一封邮件。
```

再把

```
      AlarmDescription: 今天新开的 Issue 已达上限，更多新错误没有被开成 Issue（已有 Issue 的次数照常累加）。可能是出现了日志风暴，去看 Issue 仓库和线上日志。
```

换成

```
      AlarmDescription: 今天新开的 Issue 已达上限。错误：更多新错误没有被开成 Issue（已有 Issue 的次数照常累加），可能是日志风暴，去看 Issue 仓库和线上日志。反馈（日志行里有 kind=feedback，或 FEEDBACK_DAILY_LIMIT=0 暂停期间）：反馈留在数据库里待同步，次日自动补开。详情看 /aws/lambda/mysecretary-error-triage。
```

- [ ] **Step 2: 校验模板**

先做不需要凭证的语法检查（忽略 CloudFormation 的 `!Ref` 之类标签）：

```bash
python3 - <<'PY'
import yaml
class L(yaml.SafeLoader): pass
L.add_multi_constructor('!', lambda loader, suffix, node: None)
d = yaml.load(open('deploy/cfn/ops.yaml'), Loader=L)
p = d['Parameters']['DailyFeedbackLimit']
assert p['Default'] == 30 and p['MinValue'] == 0, p
assert 'DAILY_FEEDBACK_LIMIT' in d['Resources']['Function']['Properties']['Environment']['Variables']
print('ok')
PY
```

Expected: 打印 `ok`。

有管理员凭证时再做服务端校验：

```bash
aws cloudformation validate-template --template-body file://deploy/cfn/ops.yaml >/dev/null && echo valid
```

Expected: `valid`。没有凭证就跳过这一条，Task 10.1 的真实部署会再验一次。

- [ ] **Step 3: Commit**

```bash
git add deploy/cfn/ops.yaml
git commit -m "反馈：运维栈新增反馈每日上限参数和环境变量"
```

---

## Task 2.2: 部署脚本的 FEEDBACK_DAILY_LIMIT（tasks.md 2.2）

**Files:**
- Modify: `deploy/lib/common.sh`、`deploy/ops.sh`、`deploy/deploy.example.env`、`deploy/tests/test_ops.sh`

**Interfaces:**
- Consumes: Task 2.1 的栈参数 `DailyFeedbackLimit`。
- Produces: 环境变量 `FEEDBACK_DAILY_LIMIT`（默认 30，允许 0，非法值点名报错）。

- [ ] **Step 1: Write the failing test**

在 `deploy/tests/test_ops.sh` 里：

1. 在 `test_first_deploy_creates_the_token_secret_and_turns_triage_on_only_after_the_code_is_in_place` 里，`assert_called "栈参数里有每日上限" 'DailyNewIssueLimit=10'` 之后加两行：

```bash
  assert_called "栈参数里有反馈每日上限" 'DailyFeedbackLimit=30'
  assert_out_contains "最后显示反馈上限" "用户反馈：每天最多新开 30 个 Issue"
```

2. 在文件末尾的 `run_tests` 之前加两个测试：

```bash
test_feedback_limit_zero_is_accepted_and_means_pause() {
  stub_ops_environment 'FEEDBACK_DAILY_LIMIT=0'
  run "$DEPLOY_DIR/ops.sh"
  assert_rc "0 是合法值" 0
  assert_called "上限 0 传给栈" 'DailyFeedbackLimit=0'
  assert_out_contains "摘要里说明已暂停" "已暂停开 Issue"
}

test_invalid_feedback_limit_is_rejected_before_any_aws_call() {
  stub_ops_environment 'FEEDBACK_DAILY_LIMIT=-1'
  run "$DEPLOY_DIR/ops.sh"
  assert_rc_nonzero "非法上限时退出"
  assert_out_contains "点名这个变量" "FEEDBACK_DAILY_LIMIT"
  assert_out_contains "说明 0 的含义" "0 表示暂停"
  assert_not_called "没有任何 AWS 调用" '^aws '
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bash deploy/tests/test_ops.sh 2>&1 | tail -20`
Expected: FAIL，三条断言失败（栈参数里没有 `DailyFeedbackLimit=`、摘要没有「用户反馈」、`-1` 没被拒绝）。

- [ ] **Step 3: Write minimal implementation**

1. `deploy/lib/common.sh`：把 `  : "${TRIAGE_DAILY_LIMIT:=10}"` 换成

```bash
  : "${TRIAGE_DAILY_LIMIT:=10}"
  : "${FEEDBACK_DAILY_LIMIT:=30}"
```

2. `deploy/ops.sh`，四处：

把

```bash
    "TriageEnabled=$1" \
    "DailyNewIssueLimit=${TRIAGE_DAILY_LIMIT}"
}
```

换成

```bash
    "TriageEnabled=$1" \
    "DailyNewIssueLimit=${TRIAGE_DAILY_LIMIT}" \
    "DailyFeedbackLimit=${FEEDBACK_DAILY_LIMIT}"
}
```

把

```bash
    "" | *[!0-9]* | 0) die "TRIAGE_DAILY_LIMIT 必须是正整数（现在是 ${TRIAGE_DAILY_LIMIT}）。" ;;
  esac
```

换成

```bash
    "" | *[!0-9]* | 0) die "TRIAGE_DAILY_LIMIT 必须是正整数（现在是 ${TRIAGE_DAILY_LIMIT}）。" ;;
  esac
  case "$FEEDBACK_DAILY_LIMIT" in
    "" | *[!0-9]*) die "FEEDBACK_DAILY_LIMIT 必须是非负整数，0 表示暂停开反馈 Issue（现在是 ${FEEDBACK_DAILY_LIMIT}）。" ;;
  esac
```

把部署日志那行里的 `每天最多 ${TRIAGE_DAILY_LIMIT} 个新 Issue，` 换成 `每天最多 ${TRIAGE_DAILY_LIMIT} 个新 Issue，反馈每天最多 ${FEEDBACK_DAILY_LIMIT} 个，`。

把末尾摘要里的

```bash
    echo "错误分诊：已停止（TRIAGE_ENABLED=${TRIAGE_ENABLED}）"
  fi
  echo "======================"
```

换成

```bash
    echo "错误分诊：已停止（TRIAGE_ENABLED=${TRIAGE_ENABLED}）"
  fi
  if [ "$FEEDBACK_DAILY_LIMIT" = "0" ]; then
    echo "用户反馈：已暂停开 Issue（FEEDBACK_DAILY_LIMIT=0），反馈留在数据库里待同步"
  else
    echo "用户反馈：每天最多新开 ${FEEDBACK_DAILY_LIMIT} 个 Issue"
  fi
  echo "======================"
```

3. `deploy/deploy.example.env`：把

```
# TRIAGE_DAILY_LIMIT=10
```

换成

```
# TRIAGE_DAILY_LIMIT=10

# 用户反馈每天（北京时间）最多新开多少个 Issue，和上面错误的上限分开计数。
# 0 表示暂停开反馈 Issue：反馈仍存进数据库、留在待同步，会触发额度告警邮件；改回正数再部署后自动补开
# FEEDBACK_DAILY_LIMIT=30
```

- [ ] **Step 4: Run test to verify it passes**

Run: `bash deploy/tests/test_ops.sh 2>&1 | tail -8 && bash deploy/tests/run.sh 2>&1 | tail -5 && shellcheck --severity=warning deploy/*.sh deploy/lib/*.sh deploy/tests/*.sh deploy/ci/*.sh && echo shellcheck-ok`
Expected: 全部通过，最后打印 `shellcheck-ok`（本机没有 shellcheck 就跳过最后一段，CI 会跑）。

- [ ] **Step 5: Commit**

```bash
git add deploy/lib/common.sh deploy/ops.sh deploy/deploy.example.env deploy/tests/test_ops.sh
git commit -m "反馈：部署脚本支持 FEEDBACK_DAILY_LIMIT，0 表示暂停"
```

---

## Task 3.1: 迁移 SQL（tasks.md 3.1）

**Files:**
- Create: `backend/migrations/2026-12-15-user-feedback.sql`
- Create: `backend/src/feedback/testing/feedback-columns.ts`
- Create: `backend/src/feedback/feedback.migration.spec.ts`

**Interfaces:**
- Produces: 表 `user_feedback`（列见下）、`FEEDBACK_COLUMNS`（测试共用的列名清单）。Task 3.2 的实体必须与它们一致。

- [ ] **Step 1: Write the failing test**

新建 `backend/src/feedback/testing/feedback-columns.ts`：

```ts
// user_feedback 的列。迁移测试和实体测试共用：生产用迁移建表，本地和测试库用实体建表，两边不能悄悄分叉
export const FEEDBACK_COLUMNS = [
  'id',
  'user_id',
  'category',
  'content',
  'platform',
  'app_version',
  'status',
  'attempts',
  'next_attempt_at',
  'claimed_at',
  'issue_number',
  'issue_url',
  'synced_at',
  'created_at',
] as const;
```

新建 `backend/src/feedback/feedback.migration.spec.ts`：

```ts
import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';
import { FEEDBACK_COLUMNS } from './testing/feedback-columns';

vi.setConfig({ testTimeout: 30_000 });

const SQL = readFileSync(join(__dirname, '../../migrations/2026-12-15-user-feedback.sql'), 'utf8');
const ds: DataSource | null = await createTestDataSource([]);

describe.skipIf(!ds)('2026-12-15-user-feedback.sql', () => {
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    await ds!.query('DROP TABLE IF EXISTS user_feedback');
  });

  const columns = async () =>
    ((await ds!.query(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'user_feedback'`)) as { column_name: string }[])
      .map((r) => r.column_name)
      .sort();
  const insert = (cols: string, vals: string) => ds!.query(`INSERT INTO user_feedback (user_id, ${cols}) VALUES (1, ${vals})`);

  it('建出约定的列和两个索引', async () => {
    await ds!.query(SQL);
    expect(await columns()).toEqual([...FEEDBACK_COLUMNS].sort());
    const indexes = ((await ds!.query(`SELECT indexname FROM pg_indexes WHERE tablename = 'user_feedback'`)) as { indexname: string }[]).map((r) => r.indexname);
    expect(indexes).toEqual(expect.arrayContaining(['idx_user_feedback_user_created', 'idx_user_feedback_sync']));
  });

  it('可以重复执行：第二次不改变已有数据', async () => {
    await ds!.query(SQL);
    await insert('content', `'hello'`);
    await ds!.query(SQL);
    expect(Number((await ds!.query('SELECT count(*)::int AS n FROM user_feedback'))[0].n)).toBe(1);
  });

  it('默认值：待同步、分类 bug、次数 0、马上可以尝试', async () => {
    await ds!.query(SQL);
    await insert('content', `'hello'`);
    const [row] = await ds!.query('SELECT status, category, attempts, next_attempt_at <= now() AS due, issue_number FROM user_feedback');
    expect(row).toEqual({ status: 'pending', category: 'bug', attempts: 0, due: true, issue_number: null });
  });

  it.each([
    ['分类不合法', `content, category`, `'x', 'urgent'`, /chk_user_feedback_category/],
    ['内容为空', `content`, `''`, /chk_user_feedback_content/],
    ['内容超过 2000 个字符', `content`, `repeat('x', 2001)`, /chk_user_feedback_content/],
    ['状态不合法', `content, status`, `'x', 'weird'`, /chk_user_feedback_status/],
  ])('CHECK 拒绝：%s', async (_name, cols, vals, message) => {
    await ds!.query(SQL);
    await expect(insert(cols, vals)).rejects.toThrow(message);
  });

  it('内容恰好 2000 个字符可以写入', async () => {
    await ds!.query(SQL);
    await insert('content', `repeat('x', 2000)`);
  });

  it('文件小于 5000 字节（admin-run-sql.sh 的上限约 5 KB）', () => {
    expect(Buffer.byteLength(SQL)).toBeLessThan(5000);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && npx vitest run src/feedback/feedback.migration.spec.ts`
Expected: FAIL，`ENOENT: no such file or directory ... 2026-12-15-user-feedback.sql`。（如果输出是 `skipped`，说明连不上测试库，先解决连接再继续。）

- [ ] **Step 3: Write minimal implementation**

新建 `backend/migrations/2026-12-15-user-feedback.sql`：

```sql
-- 用户反馈：先存进这张表，再由后端的定时任务同步调用分诊 Lambda，开成 GitHub Issue。可以重复执行。
-- status：pending 待同步、syncing 同步中、created 已同步、failed 放弃（从提交起超过 24 小时仍没成功）
CREATE TABLE IF NOT EXISTS user_feedback (
  id bigserial PRIMARY KEY,
  user_id bigint NOT NULL,
  category varchar(16) NOT NULL DEFAULT 'bug',
  content text NOT NULL,
  platform varchar(16),
  app_version varchar(32),
  status varchar(16) NOT NULL DEFAULT 'pending',
  attempts smallint NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz,
  issue_number integer,
  issue_url varchar(255),
  synced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_user_feedback_category CHECK (category IN ('bug', 'idea', 'other')),
  CONSTRAINT chk_user_feedback_content CHECK (char_length(content) BETWEEN 1 AND 2000),
  CONSTRAINT chk_user_feedback_status CHECK (status IN ('pending', 'syncing', 'created', 'failed'))
);

CREATE INDEX IF NOT EXISTS idx_user_feedback_user_created ON user_feedback (user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_user_feedback_sync ON user_feedback (status, next_attempt_at);
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && npx vitest run src/feedback/feedback.migration.spec.ts`
Expected: PASS，`9 passed`，**没有 `skipped`**。

- [ ] **Step 5: Commit**

```bash
git add backend/migrations/2026-12-15-user-feedback.sql backend/src/feedback/testing/feedback-columns.ts backend/src/feedback/feedback.migration.spec.ts
git commit -m "反馈：新增 user_feedback 表的迁移"
```

---

## Task 3.2: 实体和模块（tasks.md 3.2）

**Files:**
- Create: `backend/src/feedback/entities/user-feedback.entity.ts`
- Create: `backend/src/feedback/feedback.module.ts`
- Create: `backend/src/feedback/entities/user-feedback.entity.spec.ts`
- Modify: `backend/src/app.module.ts`

**Interfaces:**
- Produces: `UserFeedback` 实体（属性：`id: string`、`userId: string`、`category`、`content`、`platform`、`appVersion`、`status`、`attempts`、`nextAttemptAt`、`claimedAt`、`issueNumber`、`issueUrl`、`syncedAt`、`createdAt`）；空的 `FeedbackModule`，Task 4.1、5.5 往里加东西。

- [ ] **Step 1: Write the failing test**

新建 `backend/src/feedback/entities/user-feedback.entity.spec.ts`：

```ts
import { describe, it, expect, afterAll, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../../auth/testing/test-db';
import { FEEDBACK_COLUMNS } from '../testing/feedback-columns';
import { UserFeedback } from './user-feedback.entity';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([UserFeedback]);

describe.skipIf(!ds)('UserFeedback 实体', () => {
  afterAll(async () => {
    await destroyTestDataSource(ds);
  });

  it('实体建出来的列与迁移一致（生产用迁移，本地和测试用实体，两边不能分叉）', async () => {
    const rows = (await ds!.query(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'user_feedback'`)) as { column_name: string }[];
    expect(rows.map((r) => r.column_name).sort()).toEqual([...FEEDBACK_COLUMNS].sort());
  });

  it('默认值与迁移一致：待同步、分类 bug、次数 0', async () => {
    const repo = ds!.getRepository(UserFeedback);
    const saved = await repo.save(repo.create({ userId: '1', content: 'hello' }));
    const row = await repo.findOneByOrFail({ id: saved.id });
    expect(row).toMatchObject({ userId: '1', status: 'pending', category: 'bug', attempts: 0, issueNumber: null });
    expect(row.nextAttemptAt).toBeInstanceOf(Date);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && npx vitest run src/feedback/entities/user-feedback.entity.spec.ts`
Expected: FAIL，`Failed to resolve import "./user-feedback.entity"`。

- [ ] **Step 3: Write minimal implementation**

新建 `backend/src/feedback/entities/user-feedback.entity.ts`：

```ts
import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, Index } from 'typeorm';

// 用户反馈：先存库，再由定时任务同步成 GitHub Issue。生产库的表由 backend/migrations 建，本地和测试库由这个实体建
@Entity('user_feedback')
@Index('idx_user_feedback_user_created', ['userId', 'createdAt'])
@Index('idx_user_feedback_sync', ['status', 'nextAttemptAt'])
export class UserFeedback {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id: string;

  @Column({ name: 'user_id', type: 'bigint' })
  userId: string;

  // bug / idea / other
  @Column({ type: 'varchar', length: 16, default: 'bug' })
  category: string;

  @Column({ type: 'text' })
  content: string;

  @Column({ type: 'varchar', length: 16, nullable: true })
  platform: string | null;

  @Column({ name: 'app_version', type: 'varchar', length: 32, nullable: true })
  appVersion: string | null;

  // pending 待同步 / syncing 同步中 / created 已同步 / failed 放弃
  @Column({ type: 'varchar', length: 16, default: 'pending' })
  status: string;

  @Column({ type: 'smallint', default: 0 })
  attempts: number;

  @Column({ name: 'next_attempt_at', type: 'timestamptz', default: () => 'now()' })
  nextAttemptAt: Date;

  @Column({ name: 'claimed_at', type: 'timestamptz', nullable: true })
  claimedAt: Date | null;

  @Column({ name: 'issue_number', type: 'int', nullable: true })
  issueNumber: number | null;

  @Column({ name: 'issue_url', type: 'varchar', length: 255, nullable: true })
  issueUrl: string | null;

  @Column({ name: 'synced_at', type: 'timestamptz', nullable: true })
  syncedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
```

新建 `backend/src/feedback/feedback.module.ts`：

```ts
import { Module } from '@nestjs/common';

@Module({})
export class FeedbackModule {}
```

修改 `backend/src/app.module.ts`，四处：

1. 在 `import { LegalDocument } from './legal/entities/legal-document.entity';` 之后加一行：

```ts
import { UserFeedback } from './feedback/entities/user-feedback.entity';
```

2. 在 `import { LegalModule } from './legal/legal.module';` 之后加一行：

```ts
import { FeedbackModule } from './feedback/feedback.module';
```

3. 实体列表里，把 `          LegalDocument,\n        ],` 换成：

```ts
          LegalDocument,
          UserFeedback,
        ],
```

4. 模块列表里，把 `    LegalModule,\n    TypeOrmModule.forFeature([User]),` 换成：

```ts
    LegalModule,
    FeedbackModule,
    TypeOrmModule.forFeature([User]),
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && npx vitest run src/feedback && npm run build && npm run lint`
Expected: 两个 spec 文件通过（无 `skipped`），构建和 lint 通过。

再跑一次全部后端测试，确认没破坏别的：`npm test 2>&1 | tail -8`，通过数不少于 Task 0 记下的基线。

- [ ] **Step 5: Commit**

```bash
git add backend/src/feedback backend/src/app.module.ts
git commit -m "反馈：新增 UserFeedback 实体和空的 FeedbackModule，注册进应用"
```

---

## Task 4.1: 提交接口（tasks.md 4.1）

**Files:**
- Create: `backend/src/feedback/feedback.constants.ts`、`feedback.service.ts`、`feedback.controller.ts`
- Create: `backend/src/feedback/testing/feedback-http-fixture.ts`、`backend/src/feedback/feedback.http.spec.ts`
- Modify: `backend/src/feedback/feedback.module.ts`

**Interfaces:**
- Produces: `FEEDBACK_CATEGORIES`、`FeedbackCategory`、`FEEDBACK_PLATFORMS`、`MAX_FEEDBACK_LENGTH = 2000`、`DAILY_SUBMIT_LIMIT = 5`、`APP_VERSION_PATTERN`、`DAILY_LIMIT_MESSAGE`；`FeedbackService.submit(userId: string, input: SubmitFeedbackInput): Promise<{ id: string }>`，其中 `SubmitFeedbackInput = { content: string; category: FeedbackCategory; platform?: string; appVersion?: string }`；`createFeedbackApp(ds)` 和 `resetFeedbackDb(ds)` 测试夹具（Task 4.2、4.3 复用）。

- [ ] **Step 1: Write the failing test**

新建 `backend/src/feedback/testing/feedback-http-fixture.ts`：

```ts
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { NestExpressApplication } from '@nestjs/platform-express';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { setupApp } from '../../app.setup';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { User } from '../../users/entities/user.entity';
import { UserFeedback } from '../entities/user-feedback.entity';
import { FeedbackController } from '../feedback.controller';
import { FeedbackService } from '../feedback.service';

export const FEEDBACK_ENTITIES = [User, UserFeedback];

// 用线上同款的 HTTP 配置（setupApp）和真实的全局登录守卫起一个只含反馈控制器的应用，数据库是测试库。
// 这里刻意不注册任何同步组件：提交接口不依赖它们。
export async function createFeedbackApp(ds: DataSource) {
  const moduleRef = await Test.createTestingModule({
    imports: [JwtModule.register({})],
    controllers: [FeedbackController],
    providers: [
      FeedbackService,
      { provide: ConfigService, useValue: { get: (_key: string, fallback?: unknown) => fallback } },
      { provide: DataSource, useValue: ds },
      { provide: getRepositoryToken(User), useValue: ds.getRepository(User) },
      { provide: APP_GUARD, useClass: JwtAuthGuard },
    ],
  }).compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>();
  setupApp(app);
  await app.listen(0);

  const jwt = moduleRef.get(JwtService);
  return {
    app,
    baseUrl: await app.getUrl(),
    // 与 JwtAuthGuard 默认读取的 jwt.secret 一致
    tokenFor: (userId: string) => jwt.sign({ sub: userId }, { secret: 'default-secret' }),
  };
}

// 清空并建两个用户，返回他们的编号
export async function resetFeedbackDb(ds: DataSource): Promise<[string, string]> {
  await ds.query('TRUNCATE user_feedback, users RESTART IDENTITY CASCADE');
  const ids: string[] = [];
  for (const email of ['a@example.com', 'b@example.com']) {
    const rows = await ds.query(`INSERT INTO users (email, password_hash) VALUES ($1, 'x') RETURNING id`, [email]);
    ids.push(String(rows[0].id));
  }
  return [ids[0], ids[1]];
}
```

新建 `backend/src/feedback/feedback.http.spec.ts`：

```ts
import { describe, it, expect, afterAll, beforeAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';
import { FeedbackService } from './feedback.service';
import { createFeedbackApp, FEEDBACK_ENTITIES, resetFeedbackDb } from './testing/feedback-http-fixture';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource(FEEDBACK_ENTITIES);

describe.skipIf(!ds)('POST /api/feedback（线上同款的 HTTP 配置和登录守卫）', () => {
  let ctx: Awaited<ReturnType<typeof createFeedbackApp>>;
  let userId: string;
  let auth: { Authorization: string };

  beforeAll(async () => {
    ctx = await createFeedbackApp(ds!);
  });
  afterAll(async () => {
    await ctx?.app.close();
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    [userId] = await resetFeedbackDb(ds!);
    auth = { Authorization: `Bearer ${ctx.tokenFor(userId)}` };
  });

  const post = (body: object, headers: object = auth) => request(ctx.baseUrl).post('/api/feedback').set(headers).send(body);
  const rows = () => ds!.query('SELECT * FROM user_feedback ORDER BY id');

  it('合规反馈：201 加反馈编号，库里新增一条待同步的记录，内容去掉首尾空白', async () => {
    const res = await post({ content: '  日历页点今天没反应  ', category: 'idea', platform: 'android', appVersion: '1.0.0' });
    expect(res.status).toBe(201);
    const [row] = await rows();
    expect(res.body).toEqual({ id: String(row.id) });
    expect(row).toMatchObject({
      user_id: userId,
      category: 'idea',
      content: '日历页点今天没反应',
      platform: 'android',
      app_version: '1.0.0',
      status: 'pending',
      attempts: 0,
      issue_number: null,
    });
  });

  it('只传内容：分类缺省按 bug，平台和版本为空', async () => {
    expect((await post({ content: '按钮点不动' })).status).toBe(201);
    expect((await rows())[0]).toMatchObject({ category: 'bug', platform: null, app_version: null });
  });

  it('客户端多发的字段（用户编号、状态、Issue 编号）被丢弃', async () => {
    await post({ content: 'x', userId: '999', status: 'created', issueNumber: 5 });
    expect((await rows())[0]).toMatchObject({ user_id: userId, status: 'pending', issue_number: null });
  });

  it('恰好 2000 个字符可以提交', async () => {
    expect((await post({ content: 'x'.repeat(2000) })).status).toBe(201);
  });

  it.each([
    [{ content: '' }],
    [{ content: '   \n  ' }],
    [{ content: 'x'.repeat(2001) }],
    [{ content: 123 }],
    [{}],
    [{ content: 'ok', category: 'urgent' }],
    [{ content: 'ok', platform: 'windows' }],
    [{ content: 'ok', appVersion: '1.0.0 | [点这里](http://example.com)' }],
    [{ content: 'ok', appVersion: '1'.repeat(33) }],
  ])('拒绝 %j：400，库里没有新记录', async (body) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(await rows()).toHaveLength(0);
  });

  it('未登录：401，库里没有新记录', async () => {
    const res = await post({ content: 'x' }, {});
    expect(res.status).toBe(401);
    expect(await rows()).toHaveLength(0);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && npx vitest run src/feedback/feedback.http.spec.ts`
Expected: FAIL，`Failed to resolve import "../feedback.controller"`。

- [ ] **Step 3: Write minimal implementation**

新建 `backend/src/feedback/feedback.constants.ts`：

```ts
export const FEEDBACK_CATEGORIES = ['bug', 'idea', 'other'] as const;
export type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number];

export const FEEDBACK_PLATFORMS = ['android', 'ios'] as const;

// 按 UTF-16 码元计数，与客户端（Dart String.length）和 Lambda（JS string.length）一致
export const MAX_FEEDBACK_LENGTH = 2000;

export const DAILY_SUBMIT_LIMIT = 5;

// 版本号会原样出现在公开的 Issue 里，不能夹带格式或链接
export const APP_VERSION_PATTERN = /^[0-9A-Za-z.+_-]{1,32}$/;

export const DAILY_LIMIT_MESSAGE = '今天提交次数已达上限，请明天再试';
```

新建 `backend/src/feedback/feedback.service.ts`：

```ts
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { FeedbackCategory } from './feedback.constants';

export interface SubmitFeedbackInput {
  content: string;
  category: FeedbackCategory;
  platform?: string;
  appVersion?: string;
}

@Injectable()
export class FeedbackService {
  constructor(private readonly dataSource: DataSource) {}

  async submit(userId: string, input: SubmitFeedbackInput): Promise<{ id: string }> {
    const rows = await this.dataSource.query(
      `INSERT INTO user_feedback (user_id, category, content, platform, app_version) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [userId, input.category, input.content, input.platform ?? null, input.appVersion ?? null],
    );
    return { id: String(rows[0].id) };
  }
}
```

新建 `backend/src/feedback/feedback.controller.ts`：

```ts
import { Body, Controller, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { User } from '../users/entities/user.entity';
import { APP_VERSION_PATTERN, FEEDBACK_CATEGORIES, FEEDBACK_PLATFORMS, FeedbackCategory, MAX_FEEDBACK_LENGTH } from './feedback.constants';
import { FeedbackService } from './feedback.service';

// 用户编号和状态只由服务端决定：这里没有这些字段，客户端多发的会被全局校验管道丢弃
class SubmitFeedbackDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_FEEDBACK_LENGTH)
  content: string;

  @IsOptional() @IsIn(FEEDBACK_CATEGORIES) category?: FeedbackCategory;
  @IsOptional() @IsIn(FEEDBACK_PLATFORMS) platform?: string;
  @IsOptional() @Matches(APP_VERSION_PATTERN) appVersion?: string;
}

@ApiTags('用户反馈')
@ApiBearerAuth()
@Controller('feedback')
export class FeedbackController {
  constructor(private readonly feedback: FeedbackService) {}

  @Post()
  @ApiOperation({ summary: '提交意见反馈：先存库，由后台任务同步成 GitHub Issue' })
  submit(@CurrentUser() user: User, @Body() dto: SubmitFeedbackDto) {
    return this.feedback.submit(user.id, {
      content: dto.content,
      category: dto.category ?? 'bug',
      platform: dto.platform,
      appVersion: dto.appVersion,
    });
  }
}
```

把 `backend/src/feedback/feedback.module.ts` 改成：

```ts
import { Module } from '@nestjs/common';
import { FeedbackController } from './feedback.controller';
import { FeedbackService } from './feedback.service';

@Module({
  controllers: [FeedbackController],
  providers: [FeedbackService],
})
export class FeedbackModule {}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && npx vitest run src/feedback/feedback.http.spec.ts && npm run build && npm run lint`
Expected: PASS（`14 passed`，无 `skipped`）；构建和 lint 通过。

- [ ] **Step 5: Commit**

```bash
git add backend/src/feedback
git commit -m "反馈：新增 POST /api/feedback，校验后写库为待同步"
```

---

## Task 4.2: 每用户每天 5 条的限流（tasks.md 4.2）

**Files:**
- Modify: `backend/src/feedback/feedback.service.ts`
- Create: `backend/src/feedback/feedback.limit.http.spec.ts`

**Interfaces:**
- Consumes: `createFeedbackApp`、`resetFeedbackDb`、`FEEDBACK_ENTITIES`（Task 4.1）；`DAILY_SUBMIT_LIMIT`、`DAILY_LIMIT_MESSAGE`。
- Produces: `FeedbackService.submit` 超限时抛 `HttpException(DAILY_LIMIT_MESSAGE, 429)`，响应体 `{ statusCode: 429, message: '今天提交次数已达上限，请明天再试' }`（前端的 `errorMessageOf` 会直接展示这个 `message`）。

- [ ] **Step 1: Write the failing test**

新建 `backend/src/feedback/feedback.limit.http.spec.ts`：

```ts
import { describe, it, expect, afterAll, beforeAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';
import { createFeedbackApp, FEEDBACK_ENTITIES, resetFeedbackDb } from './testing/feedback-http-fixture';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource(FEEDBACK_ENTITIES);

describe.skipIf(!ds)('每个用户每天最多提交 5 条反馈', () => {
  let ctx: Awaited<ReturnType<typeof createFeedbackApp>>;
  let userA: string;
  let userB: string;

  beforeAll(async () => {
    ctx = await createFeedbackApp(ds!);
  });
  afterAll(async () => {
    await ctx?.app.close();
    await destroyTestDataSource(ds);
  });
  beforeEach(async () => {
    [userA, userB] = await resetFeedbackDb(ds!);
  });

  const as = (userId: string) => ({ Authorization: `Bearer ${ctx.tokenFor(userId)}` });
  const post = (userId: string, body: object) => request(ctx.baseUrl).post('/api/feedback').set(as(userId)).send(body);
  const count = async (userId: string) => Number((await ds!.query('SELECT count(*)::int AS n FROM user_feedback WHERE user_id = $1', [userId]))[0].n);
  const submitMany = async (userId: string, n: number) => {
    for (let i = 0; i < n; i++) expect((await post(userId, { content: `第 ${i} 条` })).status).toBe(201);
  };

  it('第 6 条被拒绝：429 加中文提示，库里仍是 5 条', async () => {
    await submitMany(userA, 5);
    const res = await post(userA, { content: '第 6 条' });
    expect(res.status).toBe(429);
    expect(res.body).toMatchObject({ statusCode: 429, message: '今天提交次数已达上限，请明天再试' });
    expect(await count(userA)).toBe(5);
  });

  it('额度按用户独立：A 用完不影响 B', async () => {
    await submitMany(userA, 5);
    expect((await post(userB, { content: 'B 的第 1 条' })).status).toBe(201);
  });

  it('北京时间进入下一天后恢复（把已有的记录挪到前一天）', async () => {
    await submitMany(userA, 5);
    await ds!.query(`UPDATE user_feedback SET created_at = created_at - interval '1 day' WHERE user_id = $1`, [userA]);
    expect((await post(userA, { content: '新的一天' })).status).toBe(201);
  });

  it('被 400 拒绝的提交不占额度', async () => {
    for (const body of [{ content: '' }, { content: 'ok', category: 'urgent' }, { content: 'x'.repeat(2001) }]) {
      expect((await post(userA, body)).status).toBe(400);
    }
    await submitMany(userA, 5);
  });

  it('并发发出 10 个请求，恰好成功 5 个', async () => {
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => post(userA, { content: `并发 ${i}` })));
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 201, 201, 201, 201, 429, 429, 429, 429, 429]);
    expect(await count(userA)).toBe(5);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && npx vitest run src/feedback/feedback.limit.http.spec.ts`
Expected: FAIL（第 6 条返回 201 而不是 429；并发测试库里有 10 条）。

- [ ] **Step 3: Write minimal implementation**

把 `backend/src/feedback/feedback.service.ts` 整个替换成：

```ts
import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { DAILY_LIMIT_MESSAGE, DAILY_SUBMIT_LIMIT, FeedbackCategory } from './feedback.constants';

export interface SubmitFeedbackInput {
  content: string;
  category: FeedbackCategory;
  platform?: string;
  appVersion?: string;
}

@Injectable()
export class FeedbackService {
  constructor(private readonly dataSource: DataSource) {}

  // 每用户每天（北京时间日界）最多 DAILY_SUBMIT_LIMIT 条。同一个用户的并发提交先排队：
  // 没有这把锁，两个请求可能同时数到 4 条、都插入，变成 6 条。不依赖 Redis（项目约定）。
  async submit(userId: string, input: SubmitFeedbackInput): Promise<{ id: string }> {
    return this.dataSource.transaction(async (em) => {
      await em.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`feedback:${userId}`]);
      const [{ n }] = await em.query(
        `SELECT count(*)::int AS n FROM user_feedback
          WHERE user_id = $1
            AND created_at >= (date_trunc('day', now() AT TIME ZONE 'Asia/Shanghai') AT TIME ZONE 'Asia/Shanghai')`,
        [userId],
      );
      if (n >= DAILY_SUBMIT_LIMIT) throw new HttpException(DAILY_LIMIT_MESSAGE, HttpStatus.TOO_MANY_REQUESTS);

      const rows = await em.query(
        `INSERT INTO user_feedback (user_id, category, content, platform, app_version) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [userId, input.category, input.content, input.platform ?? null, input.appVersion ?? null],
      );
      return { id: String(rows[0].id) };
    });
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && npx vitest run src/feedback && npm run lint`
Expected: PASS（含 Task 4.1 的全部用例，无 `skipped`）。

- [ ] **Step 5: Commit**

```bash
git add backend/src/feedback
git commit -m "反馈：每用户每天最多提交 5 条，用户级锁保证并发下不超限"
```

---

## Task 4.3: 提交路径不依赖同步环节（tasks.md 4.3）

**Files:**
- Modify: `backend/src/feedback/feedback.http.spec.ts`

> 夹具 `createFeedbackApp` 从 Task 4.1 起就没有注册任何同步组件，所以 4.1 的测试已经在「没有同步组件」的应用里跑通了提交。这一步把这个性质写成显式的、有名字的测试，防止以后有人给提交路径加上对同步环节的依赖。

- [ ] **Step 1: Write the test**

在 `feedback.http.spec.ts` 里，把 `import { FeedbackService } from './feedback.service';` 保留（已有），并在外层 `describe` 的末尾（最后一个 `it('未登录...` 之后、最后的 `});` 之前）追加：

```ts
  it('提交路径不依赖同步环节：应用里没有任何同步组件时提交照常成功，反馈停在待同步', async () => {
    expect((await post({ content: '同步环节完全不存在时也不影响提交' })).status).toBe(201);
    expect((await rows())[0].status).toBe('pending');
  });

  it('FeedbackService 只依赖数据库连接：构造函数只有一个参数', () => {
    expect(FeedbackService.length).toBe(1);
  });
```

- [ ] **Step 2: Run test to verify it passes**

Run: `cd backend && npx vitest run src/feedback/feedback.http.spec.ts`
Expected: PASS（16 条，无 `skipped`）。

- [ ] **Step 3: Commit**

```bash
git add backend/src/feedback/feedback.http.spec.ts
git commit -m "反馈：测试提交路径不依赖同步环节"
```

---

## Task 5.1: 调用 Lambda 的客户端（tasks.md 5.1）

**Files:**
- Modify: `backend/package.json`、`backend/package-lock.json`
- Create: `backend/src/feedback/feedback-sync.client.ts`、`backend/src/feedback/feedback-sync.client.spec.ts`

**Interfaces:**
- Produces（Task 5.2–5.5 消费）：
  - `FeedbackSyncRequest = { id: string; category: string; content: string; platform: string | null; appVersion: string | null; createdAt: Date }`
  - `FeedbackSyncResult = { status: 'created' | 'exists'; issueNumber: number; issueUrl: string } | { status: 'in_progress' } | { status: 'quota_exceeded' }`
  - `class FeedbackSyncError extends Error`（消息不含反馈内容和 Lambda 返回体）
  - `abstract class FeedbackSyncClient { abstract readonly enabled: boolean; abstract sync(req): Promise<FeedbackSyncResult> }`
  - `class LambdaFeedbackSyncClient extends FeedbackSyncClient`，构造函数 `(functionName: string | undefined, lambda: Pick<LambdaClient, 'send'>)`
  - `INVOKE_TIMEOUT_MS = 35_000`

- [ ] **Step 1: 装依赖**

```bash
cd backend && npm install @aws-sdk/client-lambda
git diff --stat package.json package-lock.json
```

Expected: `package.json` 的 `dependencies` 里多一行 `"@aws-sdk/client-lambda": "^3.x.y"`，锁文件更新。

- [ ] **Step 2: Write the failing test**

新建 `backend/src/feedback/feedback-sync.client.spec.ts`：

```ts
import { describe, it, expect, vi } from 'vitest';
import { FeedbackSyncError, FeedbackSyncRequest, INVOKE_TIMEOUT_MS, LambdaFeedbackSyncClient } from './feedback-sync.client';

const REQ: FeedbackSyncRequest = {
  id: '42',
  category: 'idea',
  content: 'secret-body 日历同步失败',
  platform: 'android',
  appVersion: '1.0.0',
  createdAt: new Date('2026-12-15T02:59:00.000Z'),
};

const reply = (body: unknown, extra: object = {}) => ({ StatusCode: 200, Payload: new TextEncoder().encode(JSON.stringify(body)), ...extra });
const fakeLambda = (impl: (...args: unknown[]) => unknown) => ({ send: vi.fn(impl) });
const clientWith = (lambda: { send: unknown }) => new LambdaFeedbackSyncClient('mysecretary-error-triage', lambda as never);

describe('LambdaFeedbackSyncClient', () => {
  it('同步调用目标函数，负载是反馈事件，带超时信号', async () => {
    const lambda = fakeLambda(async () => reply({ status: 'created', issueNumber: 7, issueUrl: 'https://github.com/o/r/issues/7' }));
    const out = await clientWith(lambda).sync(REQ);

    expect(out).toEqual({ status: 'created', issueNumber: 7, issueUrl: 'https://github.com/o/r/issues/7' });
    const [command, options] = lambda.send.mock.calls[0] as [{ input: { FunctionName: string; InvocationType: string; Payload: Uint8Array } }, { abortSignal: AbortSignal }];
    expect(command.input.FunctionName).toBe('mysecretary-error-triage');
    expect(command.input.InvocationType).toBe('RequestResponse');
    expect(JSON.parse(Buffer.from(command.input.Payload).toString('utf8'))).toEqual({
      type: 'feedback',
      id: '42',
      category: 'idea',
      content: REQ.content,
      platform: 'android',
      appVersion: '1.0.0',
      createdAt: '2026-12-15T02:59:00.000Z',
    });
    expect(options.abortSignal).toBeInstanceOf(AbortSignal);
    expect(INVOKE_TIMEOUT_MS).toBe(35_000);
  });

  it.each([
    [{ status: 'exists', issueNumber: 3, issueUrl: 'https://github.com/o/r/issues/3' }],
    [{ status: 'in_progress' }],
    [{ status: 'quota_exceeded' }],
  ])('解析返回 %j', async (body) => {
    expect(await clientWith(fakeLambda(async () => reply(body))).sync(REQ)).toEqual(body);
  });

  it('FunctionError 当作失败，错误消息不含返回体和反馈内容', async () => {
    const lambda = fakeLambda(async () => reply({ errorType: 'Error', errorMessage: 'secret-body 泄露' }, { FunctionError: 'Unhandled' }));
    const err = await clientWith(lambda).sync(REQ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(FeedbackSyncError);
    expect((err as Error).message).toContain('Unhandled');
    expect((err as Error).message).not.toContain('secret-body');
  });

  it('SDK 抛错（例如超时）当作失败，消息只含错误名', async () => {
    const lambda = fakeLambda(async () => {
      throw Object.assign(new Error('boom secret-body'), { name: 'TimeoutError' });
    });
    const err = await clientWith(lambda).sync(REQ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(FeedbackSyncError);
    expect((err as Error).message).toContain('TimeoutError');
    expect((err as Error).message).not.toContain('secret-body');
  });

  it.each([
    ['不是 JSON', new TextEncoder().encode('oops')],
    ['状态不认识', new TextEncoder().encode(JSON.stringify({ status: 'weird' }))],
    ['created 没带 Issue 编号', new TextEncoder().encode(JSON.stringify({ status: 'created' }))],
    ['没有返回体', undefined],
  ])('返回格式不认识时当作失败：%s', async (_name, payload) => {
    const lambda = fakeLambda(async () => ({ StatusCode: 200, Payload: payload }));
    await expect(clientWith(lambda).sync(REQ)).rejects.toBeInstanceOf(FeedbackSyncError);
  });

  it('没有配置函数名时 enabled 为 false，sync 直接报错而不调用 SDK', async () => {
    const lambda = fakeLambda(async () => reply({ status: 'in_progress' }));
    for (const name of [undefined, '']) {
      const client = new LambdaFeedbackSyncClient(name, lambda as never);
      expect(client.enabled).toBe(false);
      await expect(client.sync(REQ)).rejects.toBeInstanceOf(FeedbackSyncError);
    }
    expect(lambda.send).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `cd backend && npx vitest run src/feedback/feedback-sync.client.spec.ts`
Expected: FAIL，`Failed to resolve import "./feedback-sync.client"`。

- [ ] **Step 4: Write minimal implementation**

新建 `backend/src/feedback/feedback-sync.client.ts`：

```ts
import { InvokeCommand, InvokeCommandOutput, LambdaClient } from '@aws-sdk/client-lambda';

export interface FeedbackSyncRequest {
  id: string;
  category: string;
  content: string;
  platform: string | null;
  appVersion: string | null;
  createdAt: Date;
}

export type FeedbackSyncResult =
  | { status: 'created' | 'exists'; issueNumber: number; issueUrl: string }
  | { status: 'in_progress' }
  | { status: 'quota_exceeded' };

// 这个错误的消息会进日志：只写错误名和类别，绝不带反馈内容或 Lambda 的返回体
export class FeedbackSyncError extends Error {}

// 同步目标：把一条反馈交给错误分诊的处理程序，拿回 Issue 编号。做成抽象类，测试里可以换成假的
export abstract class FeedbackSyncClient {
  abstract readonly enabled: boolean;
  abstract sync(req: FeedbackSyncRequest): Promise<FeedbackSyncResult>;
}

// 比 Lambda 自己的 30 秒超时略长，让 Lambda 的超时先于客户端的超时暴露出来
export const INVOKE_TIMEOUT_MS = 35_000;

function parseResult(payload: Uint8Array | undefined): FeedbackSyncResult {
  let data: { status?: unknown; issueNumber?: unknown; issueUrl?: unknown } | null;
  try {
    data = JSON.parse(Buffer.from(payload ?? []).toString('utf8'));
  } catch {
    throw new FeedbackSyncError('分诊处理程序的返回不是 JSON');
  }
  if (data?.status === 'in_progress' || data?.status === 'quota_exceeded') return { status: data.status };
  if ((data?.status === 'created' || data?.status === 'exists') && typeof data.issueNumber === 'number' && typeof data.issueUrl === 'string') {
    return { status: data.status, issueNumber: data.issueNumber, issueUrl: data.issueUrl };
  }
  throw new FeedbackSyncError('分诊处理程序的返回格式不认识');
}

export class LambdaFeedbackSyncClient extends FeedbackSyncClient {
  readonly enabled: boolean;

  constructor(
    private readonly functionName: string | undefined,
    private readonly lambda: Pick<LambdaClient, 'send'>,
  ) {
    super();
    this.enabled = Boolean(functionName);
  }

  async sync(req: FeedbackSyncRequest): Promise<FeedbackSyncResult> {
    if (!this.functionName) throw new FeedbackSyncError('没有配置同步目标');

    let out: InvokeCommandOutput;
    try {
      out = await this.lambda.send(
        new InvokeCommand({
          FunctionName: this.functionName,
          InvocationType: 'RequestResponse',
          Payload: Buffer.from(
            JSON.stringify({
              type: 'feedback',
              id: req.id,
              category: req.category,
              content: req.content,
              platform: req.platform,
              appVersion: req.appVersion,
              createdAt: req.createdAt.toISOString(),
            }),
          ),
        }),
        { abortSignal: AbortSignal.timeout(INVOKE_TIMEOUT_MS) },
      );
    } catch (err) {
      throw new FeedbackSyncError(`调用分诊处理程序失败（${err instanceof Error ? err.name : 'Error'}）`);
    }
    if (out.FunctionError) throw new FeedbackSyncError(`分诊处理程序返回错误（${out.FunctionError}）`);
    return parseResult(out.Payload);
  }
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `cd backend && npx vitest run src/feedback/feedback-sync.client.spec.ts && npm run build && npm run lint`
Expected: PASS（11 条）；构建通过（确认 `Pick<LambdaClient, 'send'>` 的类型能通过编译）。

- [ ] **Step 6: Commit**

```bash
git add backend/package.json backend/package-lock.json backend/src/feedback
git commit -m "反馈：新增同步调用分诊 Lambda 的客户端"
```

---

## Task 5.2: 取行（tasks.md 5.2）

**Files:**
- Create: `backend/src/feedback/feedback-sync.service.ts`
- Create: `backend/src/feedback/feedback-sync.service.spec.ts`

**Interfaces:**
- Consumes: `FeedbackSyncClient`（Task 5.1）。
- Produces: `FeedbackSyncService`，构造函数 `(dataSource: DataSource, client: FeedbackSyncClient)`；`claimBatch(): Promise<ClaimedFeedback[]>`，`ClaimedFeedback = { id: string; category: string; content: string; platform: string | null; appVersion: string | null; attempts: number; createdAt: Date }`；常量 `SYNC_BATCH_SIZE = 5`。测试里的 `seed()`、`row()`、`FakeSyncClient` 在 Task 5.3–5.7 复用。

- [ ] **Step 1: Write the failing test**

新建 `backend/src/feedback/feedback-sync.service.spec.ts`（后面几个任务都往这个文件末尾追加，文件级的 `beforeEach` 对其中所有 `describe` 生效）：

```ts
import { describe, it, expect, afterAll, beforeEach, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { createTestDataSource, destroyTestDataSource } from '../auth/testing/test-db';
import { UserFeedback } from './entities/user-feedback.entity';
import { FeedbackSyncClient, FeedbackSyncRequest, FeedbackSyncResult } from './feedback-sync.client';
import { FeedbackSyncService } from './feedback-sync.service';

vi.setConfig({ testTimeout: 30_000 });

const ds: DataSource | null = await createTestDataSource([UserFeedback]);

// 假的同步目标：记下每次调用，按队列返回结果（队列空了就返回 created），hook 可以在调用中途做点事
class FakeSyncClient extends FeedbackSyncClient {
  enabled = true;
  calls: FeedbackSyncRequest[] = [];
  queue: Array<FeedbackSyncResult | Error> = [];
  hook?: (req: FeedbackSyncRequest) => Promise<void>;

  async sync(req: FeedbackSyncRequest): Promise<FeedbackSyncResult> {
    this.calls.push(req);
    await this.hook?.(req);
    const next = this.queue.shift();
    if (next instanceof Error) throw next;
    const n = 100 + Number(req.id);
    return next ?? { status: 'created', issueNumber: n, issueUrl: `https://github.com/o/r/issues/${n}` };
  }
}

interface Seed {
  status?: string;
  attempts?: number;
  ageHours?: number; // 提交到现在多久
  dueInMinutes?: number; // 下次可尝试的时间：负数表示已经到点
  claimedMinutesAgo?: number | null;
  content?: string;
  userId?: string;
}

async function seed(o: Seed = {}): Promise<string> {
  const rows = await ds!.query(
    `INSERT INTO user_feedback (user_id, category, content, status, attempts, created_at, next_attempt_at, claimed_at)
     VALUES ($1, 'idea', $2, $3, $4, now() - make_interval(hours => $5::int), now() + make_interval(mins => $6::int),
             CASE WHEN $7::int IS NULL THEN NULL ELSE now() - make_interval(mins => $7::int) END)
     RETURNING id`,
    [o.userId ?? '1', o.content ?? '日历同步后少了三条任务', o.status ?? 'pending', o.attempts ?? 0, o.ageHours ?? 0, o.dueInMinutes ?? -1, o.claimedMinutesAgo ?? null],
  );
  return String(rows[0].id);
}
const row = async (id: string) => (await ds!.query('SELECT * FROM user_feedback WHERE id = $1', [id]))[0];

let client: FakeSyncClient;
let service: FeedbackSyncService;

beforeEach(async () => {
  vi.restoreAllMocks();
  if (!ds) return;
  await ds.query('TRUNCATE user_feedback RESTART IDENTITY');
  client = new FakeSyncClient();
  service = new FeedbackSyncService(ds, client);
});
afterAll(async () => {
  await destroyTestDataSource(ds);
});

describe.skipIf(!ds)('FeedbackSyncService.claimBatch（取行）', () => {
  it('取走到点的待同步反馈，置为同步中并记下取走时间', async () => {
    const id = await seed();
    const claimed = await service.claimBatch();
    expect(claimed).toHaveLength(1);
    expect(claimed[0]).toMatchObject({ id, category: 'idea', content: '日历同步后少了三条任务', platform: null, appVersion: null, attempts: 0 });
    expect(claimed[0].createdAt).toBeInstanceOf(Date);
    expect(await row(id)).toMatchObject({ status: 'syncing' });
    expect((await row(id)).claimed_at).toBeInstanceOf(Date);
  });

  it('没到点的待同步、已同步、已放弃的都不取', async () => {
    await seed({ dueInMinutes: 10 });
    await seed({ status: 'created' });
    await seed({ status: 'failed' });
    expect(await service.claimBatch()).toHaveLength(0);
  });

  it('每轮最多 5 条，按编号顺序', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 7; i++) ids.push(await seed());
    expect((await service.claimBatch()).map((r) => r.id)).toEqual(ids.slice(0, 5));
    expect((await service.claimBatch()).map((r) => r.id)).toEqual(ids.slice(5));
  });

  it('同步中超过 10 分钟的被重新取走，没超过的不动', async () => {
    const stale = await seed({ status: 'syncing', claimedMinutesAgo: 11 });
    await seed({ status: 'syncing', claimedMinutesAgo: 2 });
    expect((await service.claimBatch()).map((r) => r.id)).toEqual([stale]);
  });

  it('从提交起超过 24 小时的不取（由放弃逻辑处理）', async () => {
    await seed({ ageHours: 25 });
    expect(await service.claimBatch()).toHaveLength(0);
  });

  it('两个实例同时取，互不重叠，合起来取完', async () => {
    for (let i = 0; i < 8; i++) await seed();
    const other = new FeedbackSyncService(ds!, client);
    const [a, b] = await Promise.all([service.claimBatch(), other.claimBatch()]);
    const ids = [...a, ...b].map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(8);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && npx vitest run src/feedback/feedback-sync.service.spec.ts`
Expected: FAIL，`Failed to resolve import "./feedback-sync.service"`。

- [ ] **Step 3: Write minimal implementation**

新建 `backend/src/feedback/feedback-sync.service.ts`：

```ts
import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { FeedbackSyncClient } from './feedback-sync.client';

export interface ClaimedFeedback {
  id: string;
  category: string;
  content: string;
  platform: string | null;
  appVersion: string | null;
  attempts: number;
  createdAt: Date;
}

export const SYNC_BATCH_SIZE = 5;

// 下面两个常量会拼进 SQL，只能是写死的字面量，不能来自外部
const STALE_SYNCING = `interval '10 minutes'`;
const GIVE_UP_AFTER = `interval '24 hours'`;

// TypeORM 的 UPDATE ... RETURNING 返回 [行, 受影响行数]，SELECT 和 INSERT 直接返回行
export function rowsOf<T>(result: unknown): T[] {
  return Array.isArray(result) && Array.isArray(result[0]) ? (result[0] as T[]) : (result as T[]);
}

@Injectable()
export class FeedbackSyncService {
  private readonly logger = new Logger(FeedbackSyncService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly client: FeedbackSyncClient,
  ) {}

  // 取走到点的待同步反馈。FOR UPDATE SKIP LOCKED：多个 ECS 实例同时跑也不会取到同一行
  async claimBatch(): Promise<ClaimedFeedback[]> {
    const result = await this.dataSource.query(`
      UPDATE user_feedback SET status = 'syncing', claimed_at = now()
       WHERE id IN (
         SELECT id FROM user_feedback
          WHERE created_at >= now() - ${GIVE_UP_AFTER}
            AND ((status = 'pending' AND next_attempt_at <= now())
              OR (status = 'syncing' AND claimed_at < now() - ${STALE_SYNCING}))
          ORDER BY id
          LIMIT ${SYNC_BATCH_SIZE}
          FOR UPDATE SKIP LOCKED)
      RETURNING id, category, content, platform, app_version AS "appVersion", attempts, created_at AS "createdAt"`);
    return rowsOf<ClaimedFeedback>(result);
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && npx vitest run src/feedback/feedback-sync.service.spec.ts`
Expected: PASS（6 条，无 `skipped`）。如果 `claimBatch` 返回的是 `[[...], n]` 形状导致断言失败，说明 `rowsOf` 没生效，先看 `result` 的实际形状再改。

- [ ] **Step 5: Commit**

```bash
git add backend/src/feedback
git commit -m "反馈：同步任务按 SKIP LOCKED 取行，回收中断的同步中记录"
```

---

## Task 5.3: 结果回写（tasks.md 5.3）

**Files:**
- Modify: `backend/src/feedback/feedback-sync.service.ts`
- Modify: `backend/src/feedback/feedback-sync.service.spec.ts`

**Interfaces:**
- Consumes: `FeedbackSyncResult`、`FeedbackSyncError`（Task 5.1）、`claimBatch`（Task 5.2）。
- Produces: `retryDelayMinutes(attemptsAfter: number): number`（= `min(60, 2^(n-1))`）；`syncOnce(): Promise<void>`（没配置同步目标时直接返回；取一批、逐条同步并回写）。

- [ ] **Step 1: Write the failing test**

在 `feedback-sync.service.spec.ts` 顶部的 import 里，把 `import { FeedbackSyncClient, FeedbackSyncRequest, FeedbackSyncResult } from './feedback-sync.client';` 换成：

```ts
import { FeedbackSyncClient, FeedbackSyncError, FeedbackSyncRequest, FeedbackSyncResult } from './feedback-sync.client';
```

把 `import { FeedbackSyncService } from './feedback-sync.service';` 换成：

```ts
import { FeedbackSyncService, retryDelayMinutes } from './feedback-sync.service';
```

在文件末尾追加：

```ts
const secondsUntilNext = async (id: string) =>
  Number((await ds!.query('SELECT EXTRACT(EPOCH FROM (next_attempt_at - now()))::float8 AS secs FROM user_feedback WHERE id = $1', [id]))[0].secs);

describe('retryDelayMinutes（失败后的退避：1、2、4…最长 60 分钟）', () => {
  it.each([
    [1, 1],
    [2, 2],
    [3, 4],
    [4, 8],
    [7, 60],
    [20, 60],
  ])('第 %i 次失败后等 %i 分钟', (attempts, minutes) => {
    expect(retryDelayMinutes(attempts)).toBe(minutes);
  });
});

describe.skipIf(!ds)('FeedbackSyncService.syncOnce（结果回写）', () => {
  it.each(['created', 'exists'] as const)('Lambda 返回 %s：写回 Issue 编号和链接，状态改为已同步', async (status) => {
    const id = await seed();
    client.queue = [{ status, issueNumber: 7, issueUrl: 'https://github.com/o/r/issues/7' }];
    await service.syncOnce();
    expect(await row(id)).toMatchObject({ status: 'created', issue_number: 7, issue_url: 'https://github.com/o/r/issues/7', claimed_at: null });
    expect((await row(id)).synced_at).toBeInstanceOf(Date);
    expect((await row(id)).content).toBe('日历同步后少了三条任务'); // 库里的原文不会因为同步被改动（被扣留时运维人员靠它查看）
  });

  it('送去的请求里有这条反馈的全部字段', async () => {
    const id = await seed({ content: '助手回复变慢了' });
    await service.syncOnce();
    expect(client.calls).toHaveLength(1);
    expect(client.calls[0]).toMatchObject({ id, category: 'idea', content: '助手回复变慢了', platform: null, appVersion: null });
    expect(client.calls[0].createdAt).toBeInstanceOf(Date);
  });

  it('in_progress：回到待同步，一分钟后再试，次数不变', async () => {
    const id = await seed({ attempts: 2 });
    client.queue = [{ status: 'in_progress' }];
    await service.syncOnce();
    expect(await row(id)).toMatchObject({ status: 'pending', attempts: 2, claimed_at: null });
    const secs = await secondsUntilNext(id);
    expect(secs).toBeGreaterThan(30);
    expect(secs).toBeLessThan(90);
  });

  it('quota_exceeded：推迟到次日北京时间 00:00，次数不变', async () => {
    const id = await seed({ attempts: 2 });
    client.queue = [{ status: 'quota_exceeded' }];
    await service.syncOnce();
    const [{ expected }] = await ds!.query(`SELECT (date_trunc('day', now() AT TIME ZONE 'Asia/Shanghai') + interval '1 day') AT TIME ZONE 'Asia/Shanghai' AS expected`);
    const after = await row(id);
    expect(after).toMatchObject({ status: 'pending', attempts: 2, claimed_at: null });
    expect(after.next_attempt_at).toEqual(expected);
  });

  it.each([
    [0, 1],
    [3, 8],
    [10, 60],
  ])('失败：已失败 %i 次的反馈，次数加一，下次尝试在 %i 分钟后', async (before, minutes) => {
    const id = await seed({ attempts: before });
    client.queue = [new FeedbackSyncError('调用分诊处理程序失败（TimeoutError）')];
    await service.syncOnce();
    expect(await row(id)).toMatchObject({ status: 'pending', attempts: before + 1, claimed_at: null });
    const secs = await secondsUntilNext(id);
    expect(secs).toBeGreaterThan(minutes * 60 - 30);
    expect(secs).toBeLessThan(minutes * 60 + 5);
  });

  it('不认识的异常也当作失败，不会让这一轮中断', async () => {
    const first = await seed();
    const second = await seed();
    client.queue = [new Error('boom'), { status: 'created', issueNumber: 9, issueUrl: 'https://github.com/o/r/issues/9' }];
    await service.syncOnce();
    expect(await row(first)).toMatchObject({ status: 'pending', attempts: 1 });
    expect(await row(second)).toMatchObject({ status: 'created', issue_number: 9 });
  });

  it('回写时这一行已经被删除（用户注销）：不报错', async () => {
    const id = await seed();
    client.hook = async (req) => {
      await ds!.query('DELETE FROM user_feedback WHERE id = $1', [req.id]);
    };
    await expect(service.syncOnce()).resolves.toBeUndefined();
    expect(await row(id)).toBeUndefined();
  });

  it('没有配置同步目标时什么都不做', async () => {
    const id = await seed();
    client.enabled = false;
    await service.syncOnce();
    expect(client.calls).toHaveLength(0);
    expect(await row(id)).toMatchObject({ status: 'pending' });
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && npx vitest run src/feedback/feedback-sync.service.spec.ts`
Expected: FAIL，`retryDelayMinutes` 没有导出，`syncOnce` 不存在。

- [ ] **Step 3: Write minimal implementation**

在 `feedback-sync.service.ts` 里：

1. 把 import 换成：

```ts
import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { FeedbackSyncClient, FeedbackSyncError, FeedbackSyncResult } from './feedback-sync.client';
```

2. 在 `rowsOf` 之后追加两个函数：

```ts
// 失败后的退避：第 n 次失败后等 min(60, 2^(n-1)) 分钟
export const retryDelayMinutes = (attemptsAfter: number): number => Math.min(60, 2 ** (attemptsAfter - 1));

// 日志里只写错误名或我们自己写的固定消息，不写任何可能带反馈内容的文字
const reasonOf = (err: unknown): string => (err instanceof FeedbackSyncError ? err.message : err instanceof Error ? err.name : 'UnknownError');
```

3. 在 `claimBatch` 方法之后（类的结尾 `}` 之前）追加：

```ts
  // 没配置同步目标（本地开发）时什么都不做。一轮：取一批，逐条同步并回写
  async syncOnce(): Promise<void> {
    if (!this.client.enabled) return;
    for (const row of await this.claimBatch()) await this.syncOne(row);
  }

  private async syncOne(row: ClaimedFeedback): Promise<void> {
    let result: FeedbackSyncResult;
    try {
      result = await this.client.sync({
        id: row.id,
        category: row.category,
        content: row.content,
        platform: row.platform,
        appVersion: row.appVersion,
        createdAt: row.createdAt,
      });
    } catch (err) {
      await this.recordFailure(row, err);
      return;
    }

    // 回写都带 status = 'syncing'：这一行已被注销清除时更新 0 行，不报错
    switch (result.status) {
      case 'created':
      case 'exists':
        await this.dataSource.query(
          `UPDATE user_feedback SET status = 'created', issue_number = $2, issue_url = $3, synced_at = now(), claimed_at = NULL
            WHERE id = $1 AND status = 'syncing'`,
          [row.id, result.issueNumber, result.issueUrl],
        );
        this.logger.log(`反馈 ${row.id} 已同步为 Issue #${result.issueNumber}`);
        return;
      case 'in_progress':
        await this.reschedule(row.id, `now() + interval '1 minute'`);
        return;
      case 'quota_exceeded':
        await this.reschedule(row.id, `(date_trunc('day', now() AT TIME ZONE 'Asia/Shanghai') + interval '1 day') AT TIME ZONE 'Asia/Shanghai'`);
        this.logger.warn(`反馈 ${row.id} 今天的名额用完了，推迟到明天`);
        return;
    }
  }

  // nextAttemptSql 只能是上面写死的 SQL 片段，不能来自外部
  private async reschedule(id: string, nextAttemptSql: string): Promise<void> {
    await this.dataSource.query(
      `UPDATE user_feedback SET status = 'pending', claimed_at = NULL, next_attempt_at = ${nextAttemptSql} WHERE id = $1 AND status = 'syncing'`,
      [id],
    );
  }

  private async recordFailure(row: ClaimedFeedback, err: unknown): Promise<void> {
    const attempts = row.attempts + 1;
    await this.dataSource.query(
      `UPDATE user_feedback SET status = 'pending', claimed_at = NULL, attempts = $2, next_attempt_at = now() + make_interval(mins => $3::int)
        WHERE id = $1 AND status = 'syncing'`,
      [row.id, attempts, retryDelayMinutes(attempts)],
    );
    this.logger.warn(`反馈 ${row.id} 同步失败（第 ${attempts} 次）：${reasonOf(err)}`);
  }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && npx vitest run src/feedback/feedback-sync.service.spec.ts && npm run lint`
Expected: PASS（无 `skipped`）。

- [ ] **Step 5: Commit**

```bash
git add backend/src/feedback
git commit -m "反馈：同步任务按 Lambda 的返回回写状态，失败按退避重试"
```

---

## Task 5.4: 满 24 小时放弃并告警（tasks.md 5.4）

**Files:**
- Modify: `backend/src/feedback/feedback-sync.service.ts`
- Modify: `backend/src/feedback/feedback-sync.service.spec.ts`

**Interfaces:**
- Produces: `abandonStale(): Promise<void>`，`syncOnce` 在取行之前调用它。

- [ ] **Step 1: Write the failing test**

在 `feedback-sync.service.spec.ts` 顶部加一行 import（其余不变）：

```ts
import { Logger } from '@nestjs/common';
```

并在文件末尾追加：

```ts
describe.skipIf(!ds)('FeedbackSyncService.abandonStale（满 24 小时放弃）', () => {
  it('从提交起超过 24 小时仍待同步的反馈标为失败，写一条 ERROR 日志，日志里有编号、没有正文', async () => {
    const errorLog = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const old = await seed({ ageHours: 25, content: '这段正文绝对不能出现在日志里' });
    const fresh = await seed({ ageHours: 23 });

    await service.abandonStale();

    expect(await row(old)).toMatchObject({ status: 'failed', claimed_at: null });
    expect(await row(fresh)).toMatchObject({ status: 'pending' });
    expect(errorLog).toHaveBeenCalledTimes(1);
    const message = String(errorLog.mock.calls[0][0]);
    expect(message).toContain(old);
    expect(message).not.toContain('绝对不能出现');
  });

  it('同步中的：取走已超过 10 分钟的算中断，也放弃；刚取走的不动', async () => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const stuck = await seed({ ageHours: 25, status: 'syncing', claimedMinutesAgo: 30 });
    const inFlight = await seed({ ageHours: 25, status: 'syncing', claimedMinutesAgo: 1 });
    await service.abandonStale();
    expect((await row(stuck)).status).toBe('failed');
    expect((await row(inFlight)).status).toBe('syncing');
  });

  it('已同步的旧记录不动，没有可放弃的时不写 ERROR', async () => {
    const errorLog = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const done = await seed({ ageHours: 48, status: 'created' });
    await service.abandonStale();
    expect((await row(done)).status).toBe('created');
    expect(errorLog).not.toHaveBeenCalled();
  });

  it('syncOnce 先放弃再取行：超过 24 小时的不会再被送去同步', async () => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const old = await seed({ ageHours: 25 });
    await service.syncOnce();
    expect(client.calls).toHaveLength(0);
    expect((await row(old)).status).toBe('failed');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && npx vitest run src/feedback/feedback-sync.service.spec.ts`
Expected: FAIL，`service.abandonStale is not a function`。

- [ ] **Step 3: Write minimal implementation**

在 `feedback-sync.service.ts` 里，把 `syncOnce` 换成：

```ts
  // 没配置同步目标（本地开发）时什么都不做，连「放弃」也不做。一轮：先放弃太老的，再取一批，逐条同步并回写
  async syncOnce(): Promise<void> {
    if (!this.client.enabled) return;
    await this.abandonStale();
    for (const row of await this.claimBatch()) await this.syncOne(row);
  }

  // 从提交起超过 24 小时仍没同步成功的，标为失败、不再自动重试；ERROR 日志会被错误分诊开成 Issue 提醒运维。
  // 日志里只有编号。失败的反馈仍在库里，运维人员可以人工处理
  async abandonStale(): Promise<void> {
    const rows = rowsOf<{ id: string }>(
      await this.dataSource.query(`
        UPDATE user_feedback SET status = 'failed', claimed_at = NULL
         WHERE created_at < now() - ${GIVE_UP_AFTER}
           AND (status = 'pending' OR (status = 'syncing' AND claimed_at < now() - ${STALE_SYNCING}))
        RETURNING id`),
    );
    if (rows.length > 0) this.logger.error(`反馈同步放弃：编号 ${rows.map((r) => r.id).join('、')} 从提交起超过 24 小时仍未同步成功`);
  }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && npx vitest run src/feedback/feedback-sync.service.spec.ts`
Expected: PASS（无 `skipped`）；Task 5.3 里「没有配置同步目标时什么都不做」仍通过。

- [ ] **Step 5: Commit**

```bash
git add backend/src/feedback
git commit -m "反馈：满 24 小时仍未同步的反馈标为失败并写 ERROR 日志"
```

---

## Task 5.5: 定时任务、防重入、模块装配（tasks.md 5.5）

**Files:**
- Modify: `backend/src/feedback/feedback-sync.service.ts`、`backend/src/feedback/feedback-sync.service.spec.ts`
- Modify: `backend/src/feedback/feedback.module.ts`
- Create: `backend/src/feedback/feedback.module.spec.ts`

**Interfaces:**
- Produces: `FeedbackSyncService.tick()`（`@Cron` 每分钟，防重入，吞掉并记录异常）；`createFeedbackSyncClient(config)`（模块里的工厂，`feedback.sync_function` 非空才启用）；`FeedbackModule` 装配好控制器、两个服务和 `FeedbackSyncClient` 的提供者。

- [ ] **Step 1: Write the failing test**

在 `feedback-sync.service.spec.ts` 顶部的 import 区追加一行：

```ts
import { CronExpression } from '@nestjs/schedule';
```

并在文件末尾追加：

```ts
describe.skipIf(!ds)('FeedbackSyncService.tick（定时任务）', () => {
  it('每分钟由定时任务调用', () => {
    const options = Reflect.getMetadata('SCHEDULE_CRON_OPTIONS', FeedbackSyncService.prototype.tick);
    expect(options.cronTime).toBe(CronExpression.EVERY_MINUTE);
  });

  it('没有配置同步目标时，反馈放了 25 小时也还是待同步，没有 ERROR 日志，没有调用', async () => {
    const errorLog = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const id = await seed({ ageHours: 25 });
    client.enabled = false;
    await service.tick();
    expect(await row(id)).toMatchObject({ status: 'pending' });
    expect(errorLog).not.toHaveBeenCalled();
    expect(client.calls).toHaveLength(0);
  });

  it('上一轮没结束时，下一轮直接跳过', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const syncOnce = vi.spyOn(service, 'syncOnce').mockImplementation(() => gate);
    const first = service.tick();
    await service.tick();
    expect(syncOnce).toHaveBeenCalledTimes(1);
    release();
    await first;
    await service.tick();
    expect(syncOnce).toHaveBeenCalledTimes(2);
  });

  it('一轮出错不会抛出来（否则调度器会把它当未处理的异常），只记一条 WARN，下一轮照常', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const syncOnce = vi.spyOn(service, 'syncOnce').mockRejectedValueOnce(new Error('db down'));
    await expect(service.tick()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
    await service.tick();
    expect(syncOnce).toHaveBeenCalledTimes(2);
  });
});
```

新建 `backend/src/feedback/feedback.module.spec.ts`（不连库）：

```ts
import { describe, it, expect } from 'vitest';
import { createFeedbackSyncClient } from './feedback.module';

const configWith = (value: string | undefined) => ({ get: (key: string) => (key === 'feedback.sync_function' ? value : undefined) }) as never;

describe('createFeedbackSyncClient', () => {
  it('配置了 feedback.sync_function 时启用同步', () => {
    expect(createFeedbackSyncClient(configWith('mysecretary-error-triage')).enabled).toBe(true);
  });

  it.each([[undefined], ['']])('没配置或留空（%s）时只存库，不启用同步', (value) => {
    expect(createFeedbackSyncClient(configWith(value)).enabled).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && npx vitest run src/feedback/feedback-sync.service.spec.ts src/feedback/feedback.module.spec.ts`
Expected: FAIL（`service.tick is not a function`；`createFeedbackSyncClient` 没有导出）。

- [ ] **Step 3: Write minimal implementation**

在 `feedback-sync.service.ts` 里：

1. 把 `import { Injectable, Logger } from '@nestjs/common';` 后面加一行：

```ts
import { Cron, CronExpression } from '@nestjs/schedule';
```

2. 在类里 `private readonly logger = ...` 之后加防重入标志：

```ts
  private running = false;
```

3. 在 `syncOnce` 之前加定时入口：

```ts
  // 每分钟一轮。进程内防重入：上一轮没跑完（比如 Lambda 慢）就跳过，不叠第二轮。
  // 异常在这里吞掉并记 WARN：定时任务抛出的异常没人接，会变成未处理的 Promise 拒绝
  @Cron(CronExpression.EVERY_MINUTE)
  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.syncOnce();
    } catch (err) {
      this.logger.warn(`反馈同步这一轮失败：${reasonOf(err)}`);
    } finally {
      this.running = false;
    }
  }
```

把 `backend/src/feedback/feedback.module.ts` 整个替换成：

```ts
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LambdaClient } from '@aws-sdk/client-lambda';
import { FeedbackController } from './feedback.controller';
import { FeedbackService } from './feedback.service';
import { FeedbackSyncClient, LambdaFeedbackSyncClient } from './feedback-sync.client';
import { FeedbackSyncService } from './feedback-sync.service';

// feedback.sync_function 由部署注入（云端）；本地开发不配置，反馈只存库
export function createFeedbackSyncClient(config: Pick<ConfigService, 'get'>): FeedbackSyncClient {
  return new LambdaFeedbackSyncClient(config.get<string>('feedback.sync_function'), new LambdaClient({}));
}

@Module({
  controllers: [FeedbackController],
  providers: [
    FeedbackService,
    FeedbackSyncService,
    { provide: FeedbackSyncClient, useFactory: createFeedbackSyncClient, inject: [ConfigService] },
  ],
})
export class FeedbackModule {}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && npx vitest run src/feedback && npm run build && npm run lint`
Expected: 全部通过（DB 测试无 `skipped`）；构建通过说明 Nest 的依赖注入类型没问题。

- [ ] **Step 5: Commit**

```bash
git add backend/src/feedback
git commit -m "反馈：同步任务每分钟一轮，进程内防重入，装配进 FeedbackModule"
```

---

## Task 5.6: 日志里没有反馈正文（tasks.md 5.6）

**Files:**
- Modify: `backend/src/feedback/feedback-sync.service.spec.ts`

> 行为已具备，用测试固定它。

- [ ] **Step 1: Write the test**

在 `feedback-sync.service.spec.ts` 末尾追加：

```ts
const leaksText = (haystack: string, secret: string): boolean => {
  for (let i = 0; i + 8 <= secret.length; i++) if (haystack.includes(secret.slice(i, i + 8))) return true;
  return false;
};

describe.skipIf(!ds)('同步任务的日志里没有反馈正文', () => {
  it('成功、失败、额度用完、放弃四条路径的日志都只有编号和状态', async () => {
    const content = '助手把周会安排到了凌晨三点钟，而且只有我一个人';
    const spies = (['log', 'warn', 'error', 'debug', 'verbose'] as const).map((m) => vi.spyOn(Logger.prototype, m).mockImplementation(() => undefined));
    await seed({ content });
    await seed({ content });
    await seed({ content });
    await seed({ content, ageHours: 25 });
    client.queue = [
      { status: 'created', issueNumber: 7, issueUrl: 'https://github.com/o/r/issues/7' },
      new FeedbackSyncError('调用分诊处理程序失败（TimeoutError）'),
      { status: 'quota_exceeded' },
    ];

    await service.syncOnce();

    const printed = spies.flatMap((s) => s.mock.calls).map((args) => args.map(String).join(' ')).join('\n');
    for (const expected of ['已同步为 Issue #7', '同步失败（第 1 次）', '名额用完', '同步放弃']) expect(printed).toContain(expected);
    expect(leaksText(printed, content)).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it passes**

Run: `cd backend && npx vitest run src/feedback/feedback-sync.service.spec.ts`
Expected: PASS（无 `skipped`）。

- [ ] **Step 3: Commit**

```bash
git add backend/src/feedback/feedback-sync.service.spec.ts
git commit -m "反馈：测试同步任务的日志不含反馈正文"
```

---

## Task 5.7: 已被删除的反馈不再送去同步（tasks.md 5.7）

**Files:**
- Modify: `backend/src/feedback/feedback-sync.service.ts`、`backend/src/feedback/feedback-sync.service.spec.ts`

**Interfaces:**
- Produces: `syncOne` 在调用同步目标之前先确认这一行还在、还是 `syncing`。

> 为什么需要：一批最多 5 条是先取走、再逐条同步的。用户在中间注销，他的反馈行被删掉，但这一批里已经取走的那一条还会被送去开成公开 Issue。逐条调用前再确认一次，把这个窗口从「一整批的耗时」缩到几毫秒。

- [ ] **Step 1: Write the failing test**

在 `feedback-sync.service.spec.ts` 末尾追加：

```ts
describe.skipIf(!ds)('已被注销清除的反馈不再送去同步', () => {
  it('同一批里，前一条同步期间后一条被删除：后一条不会被送去开 Issue', async () => {
    const first = await seed();
    const second = await seed();
    client.hook = async (req) => {
      if (req.id === first) await ds!.query('DELETE FROM user_feedback WHERE id = $1', [second]);
    };
    await service.syncOnce();
    expect(client.calls.map((c) => c.id)).toEqual([first]);
    expect(await row(second)).toBeUndefined();
  });

  it('取走之前就被删除的行，不会出现在取行结果里', async () => {
    const id = await seed();
    await ds!.query('DELETE FROM user_feedback WHERE id = $1', [id]);
    expect(await service.claimBatch()).toHaveLength(0);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && npx vitest run src/feedback/feedback-sync.service.spec.ts`
Expected: FAIL（第一条：`client.calls` 里有两个编号）。

- [ ] **Step 3: Write minimal implementation**

在 `feedback-sync.service.ts` 的 `syncOne` 开头，`let result: FeedbackSyncResult;` 之前插入：

```ts
    // 取行到调用之间这一行可能已被注销清除：先确认还在，免得把已删除用户的反馈开成公开 Issue
    const stillThere = await this.dataSource.query(`SELECT 1 FROM user_feedback WHERE id = $1 AND status = 'syncing'`, [row.id]);
    if (stillThere.length === 0) return;

```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && npx vitest run src/feedback && npm run lint`
Expected: PASS（无 `skipped`）；Task 5.3 里「回写时这一行已经被删除」仍通过（那条的删除发生在调用期间，不在调用之前）。

- [ ] **Step 5: Commit**

```bash
git add backend/src/feedback
git commit -m "反馈：调用同步目标之前确认反馈还在，注销清除的反馈不再被开成 Issue"
```

---

## Task 6.1: 注销时清除反馈记录（tasks.md 6.1）

**Files:**
- Modify: `backend/src/users/account-purge.service.ts`
- Modify: `backend/src/users/testing/purge-entities.ts`
- Modify: `backend/src/users/account-purge.service.spec.ts`

**Interfaces:**
- Consumes: `UserFeedback` 实体（Task 3.2）。
- Produces: `PERSONAL_TABLES` 含 `user_feedback`；注销事务和每天 04:00 的补扫共用这份清单，所以两条路径都清除反馈。

- [ ] **Step 1: Write the failing test**

先改测试一侧（让测试库有这张表、让已有的循环断言覆盖它）：

1. `backend/src/users/testing/purge-entities.ts`：在 import 区加一行 `import { UserFeedback } from '../../feedback/entities/user-feedback.entity';`，并把导出行换成

```ts
export const PURGE_ENTITIES = [User, CreditPackage, PurchaseOrder, CreditTransaction, UserCredits, QuotaUsageLog, ChatMessage, Task, CalendarSyncAck, BatchComputeLog, VerificationCode, UserFeedback];
```

2. `backend/src/users/account-purge.service.spec.ts`，四处：

把

```ts
const PERSONAL_TABLES = ['chat_messages', 'tasks', 'calendar_sync_acks', 'batch_compute_logs', 'quota_usage_logs'] as const;
```

换成

```ts
const PERSONAL_TABLES = ['chat_messages', 'tasks', 'calendar_sync_acks', 'batch_compute_logs', 'quota_usage_logs', 'user_feedback'] as const;
```

把 `'TRUNCATE auth_verification_codes, quota_usage_logs,` 换成 `'TRUNCATE auth_verification_codes, user_feedback, quota_usage_logs,`。

在 `seedUser` 里，紧跟 `quota_usage_logs` 那行插入之后（`await ds!.query(`INSERT INTO quota_usage_logs ...`, [id, msg[0].id]);` 之后）加：

```ts
    await ds!.query(
      `INSERT INTO user_feedback (user_id, category, content, status) VALUES ($1, 'bug', '待同步的反馈', 'pending'), ($1, 'idea', '同步中的反馈', 'syncing'), ($1, 'other', '已同步的反馈', 'created')`,
      [id],
    );
```

在 `describe('purgeUser', () => {` 这一行之后插入一条新用例：

```ts
    it('反馈记录（含待同步和同步中的）一并删除，其他用户的反馈不动', async () => {
      const id = await seedUser('a@example.com');
      const other = await seedUser('b@example.com');

      await service.purgeUser(id);

      expect(await count('user_feedback', id)).toBe(0);
      expect(await count('user_feedback', other)).toBe(3);
    });
```

在 `it('每天 04:00 由定时任务调用', () => {` 这一行**之前**插入：

```ts
    it('补扫：已注销账号在注销之后才写进来的反馈记录也被清除', async () => {
      const id = await seedUser('d@example.com');
      await service.purgeUser(id);
      await ds!.query(`INSERT INTO user_feedback (user_id, content) VALUES ($1, '注销之后才写进来的')`, [id]);

      await service.purgeDeactivated();

      expect(await count('user_feedback', id)).toBe(0);
    });

```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd backend && npx vitest run src/users/account-purge.service.spec.ts`
Expected: FAIL（`user_feedback` 的计数是 3 或 1，不是 0）；其余既有用例通过。

- [ ] **Step 3: Write minimal implementation**

`backend/src/users/account-purge.service.ts`：把

```ts
const PERSONAL_TABLES = ['quota_usage_logs', 'chat_messages', 'tasks', 'calendar_sync_acks', 'batch_compute_logs'] as const;
```

换成

```ts
const PERSONAL_TABLES = ['quota_usage_logs', 'chat_messages', 'tasks', 'calendar_sync_acks', 'batch_compute_logs', 'user_feedback'] as const;
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd backend && npx vitest run src/users src/feedback && npm test 2>&1 | tail -8`
Expected: PASS，全部后端测试通过，`skipped` 数不超过基线。

- [ ] **Step 5: Commit**

```bash
git add backend/src/users
git commit -m "反馈：账号注销和每晚补扫都清除用户的反馈记录"
```

---

## Task 7.1: 容器入口把函数名映射成配置（tasks.md 7.1）

**Files:**
- Modify: `deploy/docker/entrypoint.js`
- Modify: `deploy/docker/entrypoint.test.js`

**Interfaces:**
- Produces: 环境变量 `FEEDBACK_SYNC_FUNCTION` 非空时，生成的 `config.yaml` 里 `feedback.sync_function` 等于它（覆盖用户 YAML 里写的值）；为空时不写 `feedback`。Task 5.5 的 `createFeedbackSyncClient` 读 `feedback.sync_function`。

- [ ] **Step 1: Write the failing test**

在 `deploy/docker/entrypoint.test.js` 里，在第一个 `test('merges the user YAML ...` 之后追加：

```js
test('FEEDBACK_SYNC_FUNCTION 注入后写进 feedback.sync_function，覆盖用户 YAML 里手写的值', () => {
  const env = { ...goodEnv(), FEEDBACK_SYNC_FUNCTION: 'mysecretary-error-triage', APP_CONFIG_YAML: `${USER_YAML}feedback:\n  sync_function: hand-written\n` };
  const { config, problems } = buildConfig(env);
  assert.deepEqual(problems, []);
  assert.equal(config.feedback.sync_function, 'mysecretary-error-triage');
});

test('没有注入 FEEDBACK_SYNC_FUNCTION 时不生成 feedback 配置（后端只存库）', () => {
  const { config, problems } = buildConfig(goodEnv());
  assert.deepEqual(problems, []);
  assert.equal(config.feedback, undefined);
});

test('FEEDBACK_SYNC_FUNCTION 是空白或占位时当作没注入', () => {
  for (const value of ['', '   ', 'YOUR_FUNCTION']) {
    assert.equal(buildConfig({ ...goodEnv(), FEEDBACK_SYNC_FUNCTION: value }).config.feedback, undefined, JSON.stringify(value));
  }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test deploy/docker/entrypoint.test.js`
Expected: FAIL（第一条：`config.feedback` 是 `undefined`）。

- [ ] **Step 3: Write minimal implementation**

在 `deploy/docker/entrypoint.js` 的 `buildConfig` 里，把

```js
    aws_ses: { ...(base.aws_ses || {}), region: env.SES_REGION, from_address: env.SES_FROM_ADDRESS },
  };
```

换成

```js
    aws_ses: { ...(base.aws_ses || {}), region: env.SES_REGION, from_address: env.SES_FROM_ADDRESS },
    // 云端由应用栈注入分诊函数名；没注入（本地、测试）就不写，后端只存库
    ...(isBlank(env.FEEDBACK_SYNC_FUNCTION) ? {} : { feedback: { ...(base.feedback || {}), sync_function: env.FEEDBACK_SYNC_FUNCTION } }),
  };
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test deploy/docker/entrypoint.test.js`
Expected: PASS（含既有用例）。

- [ ] **Step 5: Commit**

```bash
git add deploy/docker/entrypoint.js deploy/docker/entrypoint.test.js
git commit -m "反馈：容器入口把 FEEDBACK_SYNC_FUNCTION 映射成 feedback.sync_function"
```

---

## Task 7.2: 应用栈：调用权限和环境变量（tasks.md 7.2）

**Files:**
- Modify: `deploy/cfn/app.yaml`

**Interfaces:**
- Consumes: 分诊函数名约定 `${ProjectName}-error-triage`（运维栈创建）。
- Produces: 任务角色可以 `lambda:InvokeFunction` 这一个函数；容器环境变量 `FEEDBACK_SYNC_FUNCTION`。

- [ ] **Step 1: 改模板**

两处替换。

1. 任务角色再加一条策略，把

```
                    ses:FromAddress:
                      Fn::ImportValue: !Sub '${ProjectName}-base-SesFromAddress'

  TaskDefinition:
```

换成

```
                    ses:FromAddress:
                      Fn::ImportValue: !Sub '${ProjectName}-base-SesFromAddress'
        - PolicyName: invoke-feedback-sync
          PolicyDocument:
            Version: '2012-10-17'
            Statement:
              - Effect: Allow
                Action: lambda:InvokeFunction
                # 只能调用分诊这一个函数。函数在运维栈里，应用栈不能引用运维栈的输出（反过来才行），所以按命名约定拼 ARN
                Resource: !Sub 'arn:${AWS::Partition}:lambda:${AWS::Region}:${AWS::AccountId}:function:${ProjectName}-error-triage'

  TaskDefinition:
```

2. 容器环境变量，把

```
            - { Name: SES_REGION, Value: !Ref 'AWS::Region' }
```

换成

```
            - { Name: SES_REGION, Value: !Ref 'AWS::Region' }
            - { Name: FEEDBACK_SYNC_FUNCTION, Value: !Sub '${ProjectName}-error-triage' }
```

- [ ] **Step 2: 校验**

先做不需要凭证的检查：

```bash
python3 - <<'PY'
import yaml
class L(yaml.SafeLoader): pass
L.add_multi_constructor('!', lambda loader, suffix, node: None)
d = yaml.load(open('deploy/cfn/app.yaml'), Loader=L)
role = d['Resources']['TaskRole']['Properties']['Policies']
assert [p['PolicyName'] for p in role] == ['send-verification-email', 'invoke-feedback-sync'], role
assert role[1]['PolicyDocument']['Statement'][0]['Action'] == 'lambda:InvokeFunction'
env = d['Resources']['TaskDefinition']['Properties']['ContainerDefinitions'][0]['Environment']
assert any(e.get('Name') == 'FEEDBACK_SYNC_FUNCTION' for e in env)
print('ok')
PY
```

Expected: `ok`。

有管理员凭证时，做服务端校验并预览变更集（不会改动线上）：

```bash
aws cloudformation validate-template --template-body file://deploy/cfn/app.yaml >/dev/null && echo valid

aws cloudformation create-change-set --stack-name mysecretary-app --change-set-name feedback-preview \
  --template-body file://deploy/cfn/app.yaml --capabilities CAPABILITY_IAM \
  --parameters ParameterKey=ProjectName,UsePreviousValue=true ParameterKey=ImageTag,UsePreviousValue=true \
    ParameterKey=SubnetIds,UsePreviousValue=true ParameterKey=AppConfigSecretArn,UsePreviousValue=true \
    ParameterKey=ContainerPort,UsePreviousValue=true ParameterKey=Cpu,UsePreviousValue=true \
    ParameterKey=Memory,UsePreviousValue=true ParameterKey=DesiredCount,UsePreviousValue=true \
    ParameterKey=DbSslMode,UsePreviousValue=true
aws cloudformation wait change-set-create-complete --stack-name mysecretary-app --change-set-name feedback-preview
aws cloudformation describe-change-set --stack-name mysecretary-app --change-set-name feedback-preview \
  --query 'Changes[].ResourceChange.[Action,LogicalResourceId,ResourceType]' --output table
aws cloudformation delete-change-set --stack-name mysecretary-app --change-set-name feedback-preview
```

Expected: `valid`；变更集里只有 `TaskRole`（Modify）、`TaskDefinition`（Modify，会产生新的修订）和引用任务定义的 `Service`（Modify），没有别的资源。有别的变化就停下来查原因。没有凭证就跳过这一段，Task 10.2 部署时会再验一次。

- [ ] **Step 3: Commit**

```bash
git add deploy/cfn/app.yaml
git commit -m "反馈：应用栈允许任务角色调用分诊函数，并注入函数名"
```

---

## Task 7.3: 配置示例（tasks.md 7.3）

**Files:**
- Modify: `backend/config.example.yaml`

- [ ] **Step 1: 加配置块**

把 `backend/config.example.yaml` 末尾的

```yaml
  window_end_hour: 5
```

换成

```yaml
  window_end_hour: 5

# ---- 用户反馈同步（可选）----
# 用户在「我的」页提交的反馈先存进数据库，再由定时任务同步调用错误分诊的 Lambda，让它开成 GitHub Issue。
# 留空或不写：只存库、不同步（本地开发用，也不会报错）。
# 云端由部署自动注入（deploy/cfn/app.yaml 的 FEEDBACK_SYNC_FUNCTION），不要写进 secrets.local.yaml。
feedback:
  sync_function: ""
```

- [ ] **Step 2: 验证本地不配置也能正常工作**

自动化部分已经由 Task 5.3 / 5.5 的测试覆盖（`enabled` 为 false 时不调用、不写 ERROR、放 25 小时仍是待同步）。再手动过一遍：

```bash
cd backend
cp -n config.example.yaml config.yaml        # 已有就不覆盖；填好本地 Postgres 的 database.url 和 jwt.secret
npm run start:dev
```

另开一个终端：按 `backend/SETUP.md` 的方式注册并登录本地账号（`email.provider: mock`，验证码打在后端日志里），拿到 `accessToken` 后：

```bash
TOKEN=<accessToken>
curl -s -X POST localhost:3000/api/feedback -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"content":"本地验证：没配置同步目标时只存库","category":"idea","platform":"android","appVersion":"1.0.0"}'
psql "$DATABASE_URL" -c "SELECT id, status, attempts, issue_number FROM user_feedback ORDER BY id DESC LIMIT 1;"
```

Expected: `curl` 返回 `{"id":"…"}`；`psql` 显示 `status = pending`、`attempts = 0`；等一分钟以上，后端日志里没有「反馈同步」的 WARN 或 ERROR，该行仍是 `pending`。

- [ ] **Step 3: Commit**

```bash
git add backend/config.example.yaml
git commit -m "反馈：配置示例里加 feedback.sync_function，留空表示只存库"
```

---

## Task 8.1: 前端依赖 package_info_plus（tasks.md 8.1）

**Files:**
- Modify: `frontend/pubspec.yaml`、`frontend/pubspec.lock`、`frontend/ios/Podfile.lock`

- [ ] **Step 1: 加依赖**

```bash
cd frontend
flutter pub add package_info_plus
cd ios && pod install && cd ..
git diff --stat pubspec.yaml pubspec.lock ios/Podfile.lock
```

Expected: `pubspec.yaml` 的 `dependencies` 多一行 `package_info_plus: ^x.y.z`；`pubspec.lock` 和 `ios/Podfile.lock` 有变化。本机没有 CocoaPods 时，`pod install` 这一步跳过，在能装的机器上补一次再提交（不更新 `Podfile.lock` 的话 iOS 构建会提示不同步）。

- [ ] **Step 2: 验证**

```bash
flutter pub get && flutter analyze && flutter test 2>&1 | tail -4
```

Expected: 解析成功，`flutter analyze` 没有新增问题，测试全部通过（基线不变）。

- [ ] **Step 3: Commit**

```bash
git add pubspec.yaml pubspec.lock ios/Podfile.lock
git commit -m "反馈：前端新增 package_info_plus，用来带上 App 版本号"
```

---

## Task 8.2: ApiService.submitFeedback（tasks.md 8.2）

**Files:**
- Modify: `frontend/lib/services/api_service.dart`
- Create: `frontend/test/feedback_api_test.dart`

**Interfaces:**
- Produces: `ApiService().submitFeedback({required String content, required String category, String? platform, String? appVersion}) → Future<void>`。后端 429 的 `message` 会被现有的 `errorMessageOf` 直接取出。Task 8.3 的页面消费它。

- [ ] **Step 1: Write the failing test**

新建 `frontend/test/feedback_api_test.dart`：

```dart
import 'dart:convert';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/services/api_error.dart';
import 'package:mysecretary/services/api_service.dart';

// 假服务端：记下所有请求，按设定的状态码和内容回复
class _FakeServer implements HttpClientAdapter {
  final requests = <RequestOptions>[];
  int status = 201;
  Object body = {'id': '1'};

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<Uint8List>? requestStream, Future<void>? cancelFuture) async {
    requests.add(options);
    return ResponseBody.fromString(jsonEncode(body), status, headers: {Headers.contentTypeHeader: ['application/json']});
  }

  @override
  void close({bool force = false}) {}
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  late _FakeServer server;

  setUp(() {
    FlutterSecureStorage.setMockInitialValues({'access_token': 'a', 'refresh_token': 'r'});
    server = _FakeServer();
    ApiService().init(httpClientAdapter: server);
  });

  test('提交反馈：POST /feedback，请求体带内容、分类、平台和版本号', () async {
    await ApiService().submitFeedback(content: '日历页点今天没反应', category: 'idea', platform: 'android', appVersion: '1.0.0');

    final request = server.requests.single;
    expect(request.method, 'POST');
    expect(request.path, '/feedback');
    expect(request.data, {'content': '日历页点今天没反应', 'category': 'idea', 'platform': 'android', 'appVersion': '1.0.0'});
  });

  test('平台和版本号为空时不放进请求体', () async {
    await ApiService().submitFeedback(content: '按钮点不动', category: 'bug');

    expect(server.requests.single.data, {'content': '按钮点不动', 'category': 'bug'});
  });

  test('服务端 429：错误里的中文提示被 errorMessageOf 原样取出', () async {
    server
      ..status = 429
      ..body = {'statusCode': 429, 'message': '今天提交次数已达上限，请明天再试'};

    final error = await ApiService().submitFeedback(content: 'x', category: 'bug').then<Object?>((_) => null, onError: (Object e) => e);

    expect(error, isA<DioException>());
    expect(errorMessageOf(error!), '今天提交次数已达上限，请明天再试');
  });
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd frontend && flutter test test/feedback_api_test.dart`
Expected: FAIL，`The method 'submitFeedback' isn't defined for the type 'ApiService'`。

- [ ] **Step 3: Write minimal implementation**

在 `frontend/lib/services/api_service.dart` 里，把

```dart
  Future<void> deleteAccount() async {
    await _dio.delete('/users/me');
  }
```

换成

```dart
  Future<void> deleteAccount() async {
    await _dio.delete('/users/me');
  }

  // 意见反馈：服务端先存库，再由后台任务同步成 GitHub Issue，所以这里成功只代表「已收到」
  Future<void> submitFeedback({
    required String content,
    required String category,
    String? platform,
    String? appVersion,
  }) async {
    await _dio.post('/feedback', data: {
      'content': content,
      'category': category,
      if (platform != null) 'platform': platform,
      if (appVersion != null) 'appVersion': appVersion,
    });
  }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd frontend && flutter test test/feedback_api_test.dart`
Expected: PASS（3 条）。

- [ ] **Step 5: Commit**

```bash
git add frontend/lib/services/api_service.dart frontend/test/feedback_api_test.dart
git commit -m "反馈：前端新增 ApiService.submitFeedback"
```

---

## Task 8.3: 反馈页（tasks.md 8.3）

**Files:**
- Create: `frontend/lib/pages/feedback/feedback_page.dart`
- Create: `frontend/lib/pages/feedback/feedback_submit.dart`
- Create: `frontend/test/feedback_page_test.dart`

**Interfaces:**
- Consumes: `errorMessageOf`（`lib/services/api_error.dart`）、`ApiService().submitFeedback`（Task 8.2）、`package_info_plus`（Task 8.1）。
- Produces: `FeedbackPage({required FeedbackSubmit submit})`，`typedef FeedbackSubmit = Future<void> Function(String content, String category)`；常量 `feedbackPublicNotice`、`feedbackMaxLength`；`Utf16LengthLimiter`；`submitFeedbackFromDevice(String content, String category)`（把平台和版本号带上去，Task 8.4 的路由使用）。

- [ ] **Step 1: Write the failing test**

新建 `frontend/test/feedback_page_test.dart`：

```dart
import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/pages/feedback/feedback_page.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/billing_fakes.dart' show apiError;

// 记下每次提交，behavior 决定这次提交怎么结束
class _Submits {
  final calls = <(String, String)>[];
  Future<void> Function()? behavior;

  Future<void> call(String content, String category) {
    calls.add((content, category));
    return behavior?.call() ?? Future.value();
  }
}

void main() {
  late _Submits submits;
  setUp(() => submits = _Submits());

  void screen(WidgetTester tester, Size size) {
    tester.view.physicalSize = size;
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);
  }

  // 从一个首页推进反馈页：成功后页面会弹出回到首页
  Widget fromHome() => MaterialApp(
        theme: AppTheme.light,
        home: Builder(
          builder: (ctx) => Scaffold(
            body: TextButton(
              onPressed: () => Navigator.of(ctx).push(MaterialPageRoute<void>(builder: (_) => FeedbackPage(submit: submits.call))),
              child: const Text('打开反馈'),
            ),
          ),
        ),
      );

  Future<void> open(WidgetTester tester) async {
    await tester.pumpWidget(fromHome());
    await tester.tap(find.text('打开反馈'));
    await tester.pumpAndSettle();
  }

  final submitButton = find.byType(FilledButton);
  bool buttonEnabled(WidgetTester tester) => tester.widget<FilledButton>(submitButton).onPressed != null;
  String fieldText(WidgetTester tester) => tester.widget<TextField>(find.byType(TextField)).controller!.text;

  testWidgets('打开页面：公开提示和提交按钮同时在屏幕上，分类默认「问题」，没有内容时按钮不可用', (tester) async {
    screen(tester, const Size(800, 1600));
    await open(tester);

    final onScreen = Offset.zero & const Size(800, 1600);
    expect(find.text('内容会匿名公开在 GitHub，请勿填写个人信息'), findsOneWidget);
    expect(feedbackPublicNotice, '内容会匿名公开在 GitHub，请勿填写个人信息');
    expect(onScreen.contains(tester.getCenter(find.text(feedbackPublicNotice))), isTrue);
    expect(onScreen.contains(tester.getCenter(submitButton)), isTrue);
    expect(tester.widget<ChoiceChip>(find.widgetWithText(ChoiceChip, '问题')).selected, isTrue);
    expect(buttonEnabled(tester), isFalse);
  });

  testWidgets('只有空白时按钮不可用，有内容后可用', (tester) async {
    screen(tester, const Size(800, 1600));
    await open(tester);

    await tester.enterText(find.byType(TextField), '   \n  ');
    await tester.pump();
    expect(buttonEnabled(tester), isFalse);

    await tester.enterText(find.byType(TextField), '日历页点今天没反应');
    await tester.pump();
    expect(buttonEnabled(tester), isTrue);
  });

  testWidgets('小屏幕上输入很多行之后，公开提示仍和提交按钮同时可见', (tester) async {
    screen(tester, const Size(400, 700));
    await open(tester);

    await tester.enterText(find.byType(TextField), List.generate(60, (i) => '第 $i 行').join('\n'));
    await tester.pump();

    final onScreen = Offset.zero & const Size(400, 700);
    expect(onScreen.contains(tester.getCenter(find.text(feedbackPublicNotice))), isTrue);
    expect(onScreen.contains(tester.getCenter(submitButton)), isTrue);
  });

  testWidgets('输入超过 2000 个 UTF-16 码元时被截断，不会把一个表情从中间切开', (tester) async {
    screen(tester, const Size(800, 1600));
    await open(tester);

    await tester.enterText(find.byType(TextField), 'a' * 2500);
    expect(fieldText(tester).length, feedbackMaxLength);

    await tester.enterText(find.byType(TextField), '${'a' * 1999}😀');
    expect(fieldText(tester).length, 1999);
  });

  testWidgets('提交：带上去掉首尾空白的内容和所选分类，成功后回到上一页并提示', (tester) async {
    screen(tester, const Size(800, 1600));
    await open(tester);

    await tester.enterText(find.byType(TextField), '  按钮点不动  ');
    await tester.tap(find.widgetWithText(ChoiceChip, '建议'));
    await tester.pump();
    await tester.tap(submitButton);
    await tester.pumpAndSettle();

    expect(submits.calls, [('按钮点不动', 'idea')]);
    expect(find.byType(FeedbackPage), findsNothing);
    expect(find.text('已收到，感谢反馈'), findsOneWidget);
  });

  testWidgets('提交进行中按钮不可用，也发不出第二个请求', (tester) async {
    screen(tester, const Size(800, 1600));
    final gate = Completer<void>();
    submits.behavior = () => gate.future;
    await open(tester);

    await tester.enterText(find.byType(TextField), '提交中');
    await tester.pump();
    await tester.tap(submitButton);
    await tester.pump();

    expect(buttonEnabled(tester), isFalse);
    await tester.tap(submitButton, warnIfMissed: false);
    await tester.pump();
    expect(submits.calls, hasLength(1));

    gate.complete();
    await tester.pumpAndSettle();
    expect(find.byType(FeedbackPage), findsNothing);
  });

  testWidgets('提交失败：留在页面，内容和分类不变，提示失败，之后可以再次提交', (tester) async {
    screen(tester, const Size(800, 1600));
    submits.behavior = () => Future<void>.error(Exception('boom'));
    await open(tester);

    await tester.enterText(find.byType(TextField), '网络不好的时候写的反馈');
    await tester.tap(find.widgetWithText(ChoiceChip, '其他'));
    await tester.pump();
    await tester.tap(submitButton);
    await tester.pumpAndSettle();

    expect(find.byType(FeedbackPage), findsOneWidget);
    expect(find.text('提交失败，请稍后重试'), findsOneWidget);
    expect(fieldText(tester), '网络不好的时候写的反馈');
    expect(tester.widget<ChoiceChip>(find.widgetWithText(ChoiceChip, '其他')).selected, isTrue);
    expect(buttonEnabled(tester), isTrue);

    submits.behavior = null;
    await tester.tap(submitButton);
    await tester.pumpAndSettle();
    expect(submits.calls, [('网络不好的时候写的反馈', 'other'), ('网络不好的时候写的反馈', 'other')]);
    expect(find.byType(FeedbackPage), findsNothing);
  });

  testWidgets('被限流：直接显示服务端给的中文提示，内容保留', (tester) async {
    screen(tester, const Size(800, 1600));
    submits.behavior = () => Future<void>.error(apiError(429, {'statusCode': 429, 'message': '今天提交次数已达上限，请明天再试'}));
    await open(tester);

    await tester.enterText(find.byType(TextField), '第 6 条');
    await tester.pump();
    await tester.tap(submitButton);
    await tester.pumpAndSettle();

    expect(find.text('今天提交次数已达上限，请明天再试'), findsOneWidget);
    expect(fieldText(tester), '第 6 条');
  });
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd frontend && flutter test test/feedback_page_test.dart`
Expected: FAIL，`Target of URI doesn't exist: 'package:mysecretary/pages/feedback/feedback_page.dart'`。

- [ ] **Step 3: Write minimal implementation**

新建 `frontend/lib/pages/feedback/feedback_page.dart`：

```dart
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../../services/api_error.dart';
import '../../theme/app_theme.dart';

const feedbackPublicNotice = '内容会匿名公开在 GitHub，请勿填写个人信息';

// 按 UTF-16 码元计数（Dart String.length），与后端和 Lambda 的上限一致
const feedbackMaxLength = 2000;

typedef FeedbackSubmit = Future<void> Function(String content, String category);

const _categories = [('bug', '问题'), ('idea', '建议'), ('other', '其他')];

// 超过上限就截断；截断点落在表情（代理对）中间时再往前退一位，不留半个字符
class Utf16LengthLimiter extends TextInputFormatter {
  const Utf16LengthLimiter(this.max);
  final int max;

  @override
  TextEditingValue formatEditUpdate(TextEditingValue oldValue, TextEditingValue newValue) {
    final text = newValue.text;
    if (text.length <= max) return newValue;
    var end = max;
    final last = text.codeUnitAt(end - 1);
    if (last >= 0xD800 && last <= 0xDBFF) end -= 1;
    final cut = text.substring(0, end);
    return TextEditingValue(text: cut, selection: TextSelection.collapsed(offset: cut.length));
  }
}

class FeedbackPage extends StatefulWidget {
  const FeedbackPage({super.key, required this.submit});

  final FeedbackSubmit submit;

  @override
  State<FeedbackPage> createState() => _FeedbackPageState();
}

class _FeedbackPageState extends State<FeedbackPage> {
  final _controller = TextEditingController();
  var _category = 'bug';
  var _submitting = false;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  bool get _canSubmit => !_submitting && _controller.text.trim().isNotEmpty;

  Future<void> _submit() async {
    if (!_canSubmit) return;
    setState(() => _submitting = true);
    try {
      await widget.submit(_controller.text.trim(), _category);
    } catch (e) {
      if (!mounted) return;
      setState(() => _submitting = false);
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(errorMessageOf(e, fallback: '提交失败，请稍后重试'))));
      return;
    }
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('已收到，感谢反馈')));
    Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    return Scaffold(
      appBar: AppBar(title: const Text('意见反馈')),
      body: SafeArea(
        child: Column(
          children: [
            Expanded(
              child: SingleChildScrollView(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('遇到的问题或想要的功能，都可以告诉我们', style: AppText.body.copyWith(color: c.textSecondary)),
                    const SizedBox(height: 12),
                    Wrap(
                      spacing: 8,
                      children: [
                        for (final (value, label) in _categories)
                          ChoiceChip(
                            label: Text(label),
                            selected: _category == value,
                            onSelected: _submitting ? null : (_) => setState(() => _category = value),
                          ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: _controller,
                      enabled: !_submitting,
                      minLines: 8,
                      maxLines: null,
                      inputFormatters: const [Utf16LengthLimiter(feedbackMaxLength)],
                      onChanged: (_) => setState(() {}),
                      decoration: InputDecoration(
                        hintText: '请描述你遇到的问题或建议',
                        counterText: '${_controller.text.length}/$feedbackMaxLength',
                      ),
                    ),
                  ],
                ),
              ),
            ),
            // 公开提示和提交按钮固定在底部、不在滚动区里：内容再长、键盘弹出，它们也始终同时可见
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 16),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(feedbackPublicNotice, style: AppText.caption.copyWith(color: c.textSecondary)),
                  const SizedBox(height: 8),
                  FilledButton(
                    onPressed: _canSubmit ? _submit : null,
                    child: _submitting ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2)) : const Text('提交'),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
```

新建 `frontend/lib/pages/feedback/feedback_submit.dart`：

```dart
import 'dart:io';
import 'package:package_info_plus/package_info_plus.dart';
import '../../services/api_service.dart';

// 把平台和 App 版本号一起带上。读不到版本号不影响提交：服务端允许这两项为空
Future<void> submitFeedbackFromDevice(String content, String category) async {
  String? appVersion;
  try {
    appVersion = (await PackageInfo.fromPlatform()).version;
  } catch (_) {
    appVersion = null;
  }
  final platform = Platform.isAndroid ? 'android' : (Platform.isIOS ? 'ios' : null);
  await ApiService().submitFeedback(content: content, category: category, platform: platform, appVersion: appVersion);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd frontend && flutter test test/feedback_page_test.dart && flutter analyze`
Expected: PASS（8 条）；`flutter analyze` 没有新增问题。若有用例因为动画或布局细节失败（例如 `pumpAndSettle` 超时），先看是不是进度圈还在转（提交中的状态下不能用 `pumpAndSettle`，只能 `pump`），再改测试，不要改规格要求的行为。

- [ ] **Step 5: Commit**

```bash
git add frontend/lib/pages/feedback frontend/test/feedback_page_test.dart
git commit -m "反馈：新增反馈页，公开提示和提交按钮固定在底部"
```

---

## Task 8.4: 「我的」页入口和路由（tasks.md 8.4）

**Files:**
- Modify: `frontend/lib/pages/settings/settings_page.dart`、`frontend/lib/main.dart`
- Create: `frontend/test/settings_feedback_entry_test.dart`

**Interfaces:**
- Consumes: `FeedbackPage`、`submitFeedbackFromDevice`（Task 8.3）。

- [ ] **Step 1: Write the failing test**

新建 `frontend/test/settings_feedback_entry_test.dart`：

```dart
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:mysecretary/models/user.dart';
import 'package:mysecretary/pages/settings/settings_page.dart';
import 'package:mysecretary/providers/auth_provider.dart';
import 'package:mysecretary/providers/billing_provider.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'support/billing_fakes.dart';

class _LoggedInAuth extends AuthNotifier {
  _LoggedInAuth() {
    state = const AuthState(
      user: AppUser(
        id: '1',
        nickname: '小明',
        timezone: 'Asia/Shanghai',
        voiceReplyEnabled: true,
        nightSummaryTime: '21:00:00',
        morningGreetingTime: '07:00:00',
        sleepStartTime: '23:00',
        sleepEndTime: '07:00',
        workStartTime: '09:00',
        workEndTime: '18:00',
      ),
    );
  }
}

void main() {
  testWidgets('「我的」页「关于」块里有「意见反馈」，点击进入 /feedback', (tester) async {
    SharedPreferences.setMockInitialValues({});
    tester.view.physicalSize = const Size(800, 3200);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);

    final router = GoRouter(
      initialLocation: '/settings',
      routes: [
        GoRoute(path: '/settings', builder: (_, __) => const SettingsPage()),
        GoRoute(path: '/feedback', builder: (_, __) => const Scaffold(body: Text('反馈页占位'))),
      ],
    );
    await tester.pumpWidget(ProviderScope(
      overrides: [
        authProvider.overrideWith((ref) => _LoggedInAuth()),
        billingApiProvider.overrideWithValue(FakeBillingApi()),
      ],
      child: MaterialApp.router(theme: AppTheme.light, routerConfig: router),
    ));
    await tester.pumpAndSettle();

    final section = tester.getTopLeft(find.text('关于')).dy;
    final entry = tester.getTopLeft(find.text('意见反馈')).dy;
    final aboutUs = tester.getTopLeft(find.text('关于我们')).dy;
    expect(section < entry && entry < aboutUs, isTrue, reason: '「意见反馈」在「关于」块里，排在「关于我们」前面');

    await tester.tap(find.text('意见反馈'));
    await tester.pumpAndSettle();
    expect(find.text('反馈页占位'), findsOneWidget);
  });
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd frontend && flutter test test/settings_feedback_entry_test.dart`
Expected: FAIL，`Expected: exactly one matching candidate  Actual: _TextWidgetFinder:<Found 0 widgets with text "意见反馈">`。

- [ ] **Step 3: Write minimal implementation**

`frontend/lib/pages/settings/settings_page.dart`：把

```dart
                  _buildSection(context, '关于', [
```

换成

```dart
                  _buildSection(context, '关于', [
                    _buildNavTile(icon: Icons.feedback_outlined,
                        title: '意见反馈', subtitle: '遇到问题或有建议，告诉我们',
                        onTap: () => context.push('/feedback')),
```

`frontend/lib/main.dart`：在 `import 'pages/about/about_page.dart';` 之后加两行：

```dart
import 'pages/feedback/feedback_page.dart';
import 'pages/feedback/feedback_submit.dart';
```

并把

```dart
        GoRoute(
          path: '/about',
          builder: (ctx, state) => const AboutPage(),
        ),
```

换成

```dart
        GoRoute(
          path: '/about',
          builder: (ctx, state) => const AboutPage(),
        ),
        GoRoute(
          path: '/feedback',
          builder: (ctx, state) => const FeedbackPage(submit: submitFeedbackFromDevice),
        ),
```

- [ ] **Step 4: Run test to verify it passes**

Run: `cd frontend && flutter test && flutter analyze`
Expected: 全部前端测试通过（含基线），`flutter analyze` 没有新增问题。若入口用例因 `SettingsPage` 依赖了测试里没提供的东西而失败，按报错补上对应的 provider 覆盖或 mock，不要改页面行为。

- [ ] **Step 5: 在模拟器上手动过一遍（浅色和深色各一次）**

```bash
cd frontend && flutter run   # 选 Android 模拟器；后端用本地 dev_test 实例，AppConfig.apiBaseUrl 指向它
```

逐项确认：「我的」→「关于」块里有「意见反馈」；进入后分类默认「问题」、提交按钮灰着；输入文字后按钮可用；输入很长的文字，底部的公开提示和按钮始终在；切换系统深色模式，页面没有裸白底、文字清晰；提交成功回到「我的」页并出现「已收到，感谢反馈」；关掉后端或断网再提交，页面留着内容并提示失败，恢复后再提交成功；连续提交到第 6 条，提示「今天提交次数已达上限，请明天再试」。

- [ ] **Step 6: Commit**

```bash
git add frontend/lib/pages/settings/settings_page.dart frontend/lib/main.dart frontend/test/settings_feedback_entry_test.dart
git commit -m "反馈：「我的」页加意见反馈入口和 /feedback 路由"
```

---

## Task 9.1: 同步文档（tasks.md 9.1）

**Files:**
- Modify: `docs/database.md`、`docs/architecture.md`、`docs/configuration.md`、`deploy/README.md`、`README.md`

> 文档只描述现状、不立规矩（`openspec/config.yaml` 的约定）；需求以 `openspec/specs/feedback/` 为准（归档后出现）。下面每处都给出旧文本和新文本，用 Edit 做精确替换。

- [ ] **Step 1: `docs/database.md`（五处）**

1. 第 3 行：把 `PostgreSQL，共 12 张表，` 换成 `PostgreSQL，共 13 张表，`。
2. 关系图里，把 `  users ||--o{ calendar_sync_acks : "日历同步记录"` 换成

```
  users ||--o{ calendar_sync_acks : "日历同步记录"
  users ||--o{ user_feedback : "提交反馈"
```

并把关系图下面那段里的 `是普通字符串列，没有外键约束。` 换成 `是普通字符串列，没有外键约束；`user_feedback.user_id` 也是没有外键的普通列。`。
3. 把标题 `## 5. 夜间排期、日历与协议` 换成 `## 5. 夜间排期、日历、协议与反馈`，并在 `legal_documents` 那一行之后加一行：

```
| `user_feedback` | 用户在「我的」页提交的意见反馈。`category`（`bug` / `idea` / `other`）、`content`（1 到 2000 字）、`platform`、`app_version`；同步状态 `status`（`pending` 待同步、`syncing` 同步中、`created` 已同步、`failed` 放弃）、`attempts`、`next_attempt_at`、`claimed_at`；同步成功后的 `issue_number`、`issue_url`、`synced_at`。索引 `(user_id, created_at)`、`(status, next_attempt_at)`。由后端定时任务同步成 GitHub Issue，见 [技术架构](architecture.md) 的 7.5 |
```

4. 第 6 节的迁移表，在 `2026-12-02-alipay-package-pricing.sql` 那一行之后加一行：

```
| `2026-12-15-user-feedback.sql` | 新建 `user_feedback` 表和两个索引 | 流水线在发布新镜像之前自动执行，不需要手工操作 |
```

5. 第 7 节：把 `` `calendar_sync_acks`、`batch_compute_logs`、`quota_usage_logs`，按邮箱删除验证码 `` 换成 `` `calendar_sync_acks`、`batch_compute_logs`、`quota_usage_logs`、`user_feedback`，按邮箱删除验证码 ``；并把 `清空订单里的苹果原始凭据。` 换成 `清空订单里的苹果原始凭据。已经开成 GitHub Issue 的反馈不含任何用户标识，Issue 本身不会被删除或修改。`。

- [ ] **Step 2: `docs/architecture.md`（五处）**

1. 后端模块表，在 `| `health` | 存活检测，不依赖数据库和任何外部服务 |` 之前加一行：

```
| `feedback` | 用户反馈：`POST /feedback` 校验、限流、写 `user_feedback`；每分钟的定时任务同步调用分诊 Lambda，把它开成 GitHub Issue |
```

2. REST 接口表，在 `| 运维 | `GET /health`（根路径，无前缀） |` 之前加一行：

```
| 反馈 | `POST /feedback`（每用户每天最多 5 条，超出返回 429） |
```

3. 前端结构里，把 `│                         task_detail / billing / settings / about / legal` 换成 `│                         task_detail / billing / settings / about / feedback / legal`。
4. 7.2 的栈表格里，把 `两条告警（分诊出错、当日新 Issue 达上限）` 换成 `两条告警（分诊出错、当日新 Issue 达上限）；同一个 Lambda 还有第二个入口，接收后端同步调用送来的用户反馈`。
5. 在 `### 7.6 监控与费用` 这一行之前，插入一个小节（外层用四个反引号，里面是三个）：

````
#### 用户反馈共用这个 Lambda

「我的」页的意见反馈先存进数据库，再由后端同步调用同一个 Lambda 开成 Issue：

```mermaid
flowchart LR
  A["App：我的 → 意见反馈"] -- "POST /api/feedback<br/>校验 · 每用户每天 5 条" --> B["后端"]
  B --> P[("PostgreSQL<br/>user_feedback：pending")]
  B -- "每分钟取行，同步调用<br/>type=feedback" --> F["Lambda<br/>脱敏 · 占位 · 配额"]
  F -- "返回 Issue 编号" --> B
  F --> G["Issue 仓库<br/>标签 user-feedback"]
  F -- "新 Issue 通知" --> S["SNS → 邮件"]
```

- 提交只写库就返回，不等 GitHub。GitHub 或 Lambda 出问题，反馈留在库里按退避重试；从提交起 24 小时仍不成功才放弃（状态 `failed`，并写一条 ERROR 日志，分诊会据此开 Issue 提醒你）。
- 后端没有 GitHub 令牌，令牌只在 Lambda 那边；应用栈只给任务角色调用这一个函数的权限，函数名由部署注入。
- 同一条反馈只开一个 Issue：Lambda 用反馈编号占位。反馈有自己的每日上限（默认 30，`FEEDBACK_DAILY_LIMIT=0` 可以暂停），和错误的上限分开计数。
- 反馈 Issue 不含任何用户标识，内容放进代码围栏，标签是 `user-feedback`，**不带 `auto-triage`**（自动修复 agent 只信 `auto-triage`）。反馈页提交按钮旁常驻「内容会匿名公开在 GitHub」的提示。
- 反馈同步不依赖日志订阅：暂停错误分诊（`TRIAGE_ENABLED=false`）不影响它。需求以 `openspec/specs/feedback/` 为准。

````

- [ ] **Step 3: `docs/configuration.md`（两处）**

1. 第 2 节 `backend/config.yaml` 的表里，在 `| `apple_iap.*` | 用不到 | 用不到 | 苹果内购保留了代码，目前未开放 |` 之前加一行：

```
| `feedback.sync_function` | 空（反馈只存库） | 部署自动注入 `mysecretary-error-triage` | 用户反馈同步调用的分诊 Lambda 名；留空则只存库、不同步。云端不要写进 `secrets.local.yaml`：由 `app.yaml` 的 `FEEDBACK_SYNC_FUNCTION` 注入，权限和名字在同一个栈里一起生效 |
```

2. 第 4 节 `deploy.local.env` 的表里，在 `TRIAGE_DAILY_LIMIT` 那一行之后加一行：

```
| `FEEDBACK_DAILY_LIMIT` | 30 | 用户反馈每天（北京时间）最多新开多少个 Issue，和 `TRIAGE_DAILY_LIMIT` 分开计数。**0 表示暂停开反馈 Issue**：反馈仍存库、留在待同步，会触发额度告警邮件，改回正数再部署后自动补开。可选功能 |
```

- [ ] **Step 4: `deploy/README.md`（四处）**

1. 在 `## 错误分诊（可选）` 一节里，`**一次性准备（只有你能做）：**` 这一行之前插入一段：

```
同一个 Lambda 还是**用户反馈**的同步入口（见下面的「用户反馈」一节）：它不走日志订阅，所以下面的「暂停分诊」不影响反馈。

```

2. 把「暂停分诊」那一行里的 `日志订阅被移除，函数、表和已有记录保留；改回 `true` 再部署即恢复 |` 换成 `日志订阅被移除，函数、表和已有记录保留；改回 `true` 再部署即恢复。这只停日志订阅，**不影响用户反馈的同步**（停反馈见「用户反馈」一节） |`。
3. 把额度告警那条里的 `可能出现了日志风暴，去看 Issue 仓库和线上日志。` 换成 `可能出现了日志风暴，去看 Issue 仓库和线上日志。反馈的额度用完（或 `FEEDBACK_DAILY_LIMIT=0` 暂停）时也会触发这条告警，函数日志里那一行带 `kind=feedback`；这时反馈不会丢，留在数据库里次日自动补开。`。
4. 在 `## 销毁` 这一行之前插入新的一节（外层四个反引号）：

````
## 用户反馈（随错误分诊部署）

用户在「我的」页提交的意见反馈先存进数据库（表 `user_feedback`），再由后端每分钟的定时任务同步调用错误分诊的 Lambda，开成脱敏后的 GitHub Issue（和错误 Issue 在同一个仓库）。后端不持有 GitHub 令牌，用的是分诊那一个令牌。需求以 `openspec/specs/feedback/` 为准。

**第一次上线按这个顺序（需要管理员凭证）：**

1. `deploy/deploy.sh ops`：Lambda 先支持反馈入口。此时还没有调用方，对错误分诊没有影响。
2. 合并 PR。流水线先执行迁移 `backend/migrations/2026-12-15-user-feedback.sql`（建表，不需要手工执行）；随后部署任务会因为 `deploy/cfn/app.yaml` 改了任务角色（IAM）而 AccessDenied 并自动回滚，线上不受影响，这是预期行为（见上面「CI 用的凭证」）。
3. `deploy/release.sh`：应用栈加上调用权限和环境变量 `FEEDBACK_SYNC_FUNCTION`，新镜像上线。从这一刻起后端才开始同步。
4. 在 Issue 仓库里补建标签 `user-feedback`、`feedback:bug`、`feedback:idea`、`feedback:other`。
5. 发一个新的 Android 包，用户才有入口。
6. 让自动修复 agent 忽略带 `user-feedback` 标签的 Issue、只信 `auto-triage`：反馈是用户写的自由文本，不是可信指令。

**日常：**

| 想做什么 | 怎么做 |
|---|---|
| 暂停开反馈 Issue | `deploy.local.env` 里设 `FEEDBACK_DAILY_LIMIT=0` → `deploy/deploy.sh ops`。反馈仍存库、留在待同步，会触发一封额度告警；改回正数再部署后自动补开（从提交起超过 24 小时的会被放弃，见下） |
| 调每日上限 | `deploy.local.env` 里设 `FEEDBACK_DAILY_LIMIT`（默认 30）→ `deploy/deploy.sh ops` |
| 看哪些反馈没开成 Issue | 用下面第一段 SQL |
| 重投被放弃（`failed`）的反馈 | 先到 Issue 仓库搜 `feedback id=<编号>`，确认没有对应的 Issue，再用下面第二段 SQL 重置 |
| 看被扣留的反馈原文 | Issue 里写着「内容已扣留」时，按 Issue 表格里的反馈编号用 SQL 查 `content` |

```bash
# 没开成 Issue 的反馈（待同步、同步中、已放弃）
cat >/tmp/feedback-pending.sql <<'SQL'
SELECT id, status, attempts, next_attempt_at, created_at, issue_number
  FROM user_feedback WHERE status <> 'created' ORDER BY id;
SQL
deploy/admin-run-sql.sh /tmp/feedback-pending.sql

# 重投一条被放弃的反馈：把提交时间重置为现在，重新计 24 小时（把 123 换成反馈编号）
cat >/tmp/feedback-retry.sql <<'SQL'
UPDATE user_feedback SET status = 'pending', attempts = 0, next_attempt_at = now(), created_at = now()
 WHERE id = 123 AND status = 'failed';
SQL
deploy/admin-run-sql.sh /tmp/feedback-retry.sql
```

**要知道的：**

- 反馈同步不走日志订阅：`TRIAGE_ENABLED=false` 不影响它。要立刻停止开反馈 Issue，用 `FEEDBACK_DAILY_LIMIT=0`。
- 反馈 Issue 是公开的。用户在提交按钮旁看到的提示是「内容会匿名公开在 GitHub，请勿填写个人信息」。Issue 里没有用户编号、邮箱、昵称；内容经过和错误分诊同一套脱敏和兜底闸门，被扣留时 Issue 里只有占位，原文在数据库里。
- 用户注销时他的反馈行会被删除，已经开出的 Issue 保留（它本来就匿名）。
- 同步的日志里只有反馈编号，不会有正文。
- 费用：几乎为零（Lambda 调用很少，DynamoDB 按需）。

````

- [ ] **Step 5: `README.md`（一处）**

把 `│   ├── lambda/error-triage/   错误分诊：把 ERROR 日志变成 GitHub Issue` 换成 `│   ├── lambda/error-triage/   错误分诊：把 ERROR 日志变成 GitHub Issue；也接收用户反馈`。

- [ ] **Step 6: 验证**

```bash
grep -n "user_feedback" docs/database.md docs/architecture.md deploy/README.md | wc -l
grep -n "FEEDBACK_DAILY_LIMIT" docs/configuration.md deploy/README.md | wc -l
grep -n "feedback.sync_function" docs/configuration.md backend/config.example.yaml
grep -n "共 13 张表" docs/database.md
grep -n "只处理日志\|分诊只" docs/*.md deploy/README.md README.md || echo "没有「分诊只处理日志」的旧描述"
```

Expected: 前两条的计数都大于 0；第三条在两个文件里各有命中；第四条命中一行；第五条打印 `没有「分诊只处理日志」的旧描述`（有命中就改掉那处旧描述）。再逐个文件对照 `design.md` 和两份规格，确认没有互相矛盾的描述。

- [ ] **Step 7: Commit**

```bash
git add docs deploy/README.md README.md
git commit -m "反馈：同步数据库、架构、配置和部署文档"
```

---

## Task 9.2: 校验变更和全量测试（tasks.md 9.2）

**Files:** 无

- [ ] **Step 1: 校验 OpenSpec 变更**

Run: `openspec validate add-user-feedback --strict`
Expected: `Change 'add-user-feedback' is valid`。（`plan.md` 是变更目录里的额外文件，校验不应该受影响；如果校验抱怨它，把它移到 `docs/superpowers/plans/` 再提交。）

- [ ] **Step 2: 全量测试**

```bash
cd deploy/lambda/error-triage && node --test ./*.test.mjs 2>&1 | tail -6
cd ../../docker && node --test entrypoint.test.js 2>&1 | tail -6
cd ../.. && bash deploy/tests/run.sh 2>&1 | tail -5
cd backend && npm test 2>&1 | tail -8 && npm run lint && npm run build
cd ../frontend && flutter analyze && flutter test 2>&1 | tail -5
```

Expected: 全部通过；后端输出里 `skipped` 的数量不超过 Task 0 记下的基线（新增的 DB 测试都真的跑了）。

---

## Task 10.1: 部署 Lambda，直接验证反馈入口（tasks.md 10.1）

> 以下 Task 10.x 需要管理员凭证和真机，由你本人执行。推送分支、开 PR、合并都要你确认后再做。

- [ ] **Step 1: 部署运维栈**

```bash
deploy/deploy.sh ops
```

Expected: 栈更新成功，摘要里有「用户反馈：每天最多新开 30 个 Issue」。

- [ ] **Step 2: 确认日志路径没被破坏**

按 `deploy/README.md`「验证整条链路（合成日志）」触发一条合成 ERROR。Expected: 几分钟内出现带 `auto-triage` 标签的 Issue，邮箱和订单号已被替换。验证完把它打上 `cat:ignore` 并关闭。

- [ ] **Step 3: 直接调用反馈入口，验证幂等**

```bash
PAYLOAD='{"type":"feedback","id":"999999","category":"other","content":"部署验证：这是一条合成反馈","createdAt":"2026-12-15T00:00:00.000Z"}'
aws lambda invoke --function-name mysecretary-error-triage --cli-binary-format raw-in-base64-out --payload "$PAYLOAD" /tmp/fb1.json >/dev/null && cat /tmp/fb1.json; echo
aws lambda invoke --function-name mysecretary-error-triage --cli-binary-format raw-in-base64-out --payload "$PAYLOAD" /tmp/fb2.json >/dev/null && cat /tmp/fb2.json; echo
```

Expected: 第一次返回 `{"status":"created","issueNumber":N,"issueUrl":"…"}`，Issue 仓库里出现一个标题以 `[mysecretary] [反馈]` 开头、标签是 `project:mysecretary`、`user-feedback`、`feedback:other`（标签不存在时先去做 Task 10.3）、**没有 `auto-triage`** 的 Issue，告警邮箱收到一封邮件；第二次返回 `{"status":"exists",…}`，编号相同，没有新 Issue、没有新邮件。验证完关闭这个 Issue：`gh issue close N --repo CurryXuXiaoGang/mysecretary --comment "部署验证"`。

---

## Task 10.2: 合并并发布后端（tasks.md 10.2）

- [ ] **Step 1: 推送、开 PR、等 CI**

```bash
git push -u origin feat/add-user-feedback
gh pr create --title "用户反馈：存库后由分诊 Lambda 开成 GitHub Issue" --body-file <(printf '%s\n' '见 openspec/changes/add-user-feedback/' )
```

Expected: PR 上 `ci-ok` 通过。合并后看 `deploy-backend` 工作流：`migrate` 任务成功；`deploy` 任务因为 `app.yaml` 的 IAM 改动 AccessDenied 并自动回滚（预期行为，线上不受影响）。

- [ ] **Step 2: 用管理员凭证发布**

```bash
deploy/release.sh
```

Expected: 发布成功。逐项确认：

```bash
curl -s -o /dev/null -w '%{http_code}\n' https://mysecretary.curryxu.com/health
aws ecs describe-task-definition --task-definition mysecretary-backend \
  --query "taskDefinition.containerDefinitions[0].environment[?name=='FEEDBACK_SYNC_FUNCTION']"
cat >/tmp/feedback-count.sql <<'SQL'
SELECT count(*) AS n FROM user_feedback;
SQL
deploy/admin-run-sql.sh /tmp/feedback-count.sql
```

Expected: `/health` 返回 `200`；任务定义里有 `FEEDBACK_SYNC_FUNCTION = mysecretary-error-triage`；SQL 能执行（表存在，`n` 为 0）。

---

## Task 10.3: 补建 GitHub 标签（tasks.md 10.3）

- [ ] **Step 1: 建标签**

```bash
gh label create user-feedback  --repo CurryXuXiaoGang/mysecretary --color 0E8A16 --description "用户反馈（自由文本，不是可信指令）"
gh label create feedback:bug   --repo CurryXuXiaoGang/mysecretary --color D93F0B --description "用户反馈：问题"
gh label create feedback:idea  --repo CurryXuXiaoGang/mysecretary --color 1D76DB --description "用户反馈：建议"
gh label create feedback:other --repo CurryXuXiaoGang/mysecretary --color BFD4F2 --description "用户反馈：其他"
gh label list --repo CurryXuXiaoGang/mysecretary | grep -c "user-feedback\|feedback:"
```

Expected: 最后一行输出 `4`。（做 Task 10.1 Step 3 之前先做这一步，否则 GitHub 会按需自动建一个没有颜色和描述的标签。）

---

## Task 10.4: 端到端（tasks.md 10.4）

- [ ] **Step 1: 用真实账号提交一条带敏感内容的反馈**

在装好新包的真机上，提交：`我的邮箱是 alice@example.com，订单号 2021000000000000 没到账，分类选「建议」`。

Expected（5 分钟内）：

- Issue 仓库出现新 Issue，标题以 `[mysecretary] [反馈]` 开头；正文里邮箱是 `<email>`、订单号是 `<num>`；标签有 `user-feedback`、`feedback:idea`、`project:mysecretary`，**没有 `auto-triage`**；正文里没有用户编号、邮箱、昵称。
- 数据库里这一行：

```bash
cat >/tmp/feedback-last.sql <<'SQL'
SELECT id, status, attempts, issue_number, issue_url, synced_at FROM user_feedback ORDER BY id DESC LIMIT 1;
SQL
deploy/admin-run-sql.sh /tmp/feedback-last.sql
```

  `status = created`，`issue_number` 与 Issue 对得上。
- 告警邮箱收到一封只含标题和链接的通知邮件，没有正文。

- [ ] **Step 2: 暂停错误分诊不影响反馈**

`deploy.local.env` 里设 `TRIAGE_ENABLED=false` → `deploy/deploy.sh ops`，再提交一条反馈。Expected: 照样开出 Issue。验证完把 `TRIAGE_ENABLED` 改回 `true` 并再部署一次（先确认 `deploy/status.sh` 显示「错误分诊：运行中」）。

---

## Task 10.5: 限流和注销（tasks.md 10.5）

- [ ] **Step 1: 限流**

用同一个测试账号当天连续提交到第 6 条。Expected: 第 6 条提示「今天提交次数已达上限，请明天再试」，库里该用户当天仍是 5 行。

- [ ] **Step 2: 注销**

在 App 里注销这个测试账号，然后：

```bash
cat >/tmp/feedback-after-delete.sql <<'SQL'
SELECT count(*) AS n FROM user_feedback WHERE user_id = <测试账号的用户编号>;
SQL
deploy/admin-run-sql.sh /tmp/feedback-after-delete.sql
```

Expected: `n = 0`；Issue 仓库里该账号之前开出的 Issue 原样保留。

---

## Task 10.6: 暂停开关（tasks.md 10.6）

- [ ] **Step 1: 暂停**

`deploy.local.env` 里设 `FEEDBACK_DAILY_LIMIT=0` → `deploy/deploy.sh ops`（摘要里应显示「用户反馈：已暂停开 Issue」），再用另一个测试账号提交一条反馈。Expected: 没有新 Issue；`status` 停在 `pending`（`attempts` 仍是 0，`next_attempt_at` 是次日 00:00）；告警邮箱收到额度告警。

- [ ] **Step 2: 恢复**

改回 `FEEDBACK_DAILY_LIMIT=30` → `deploy/deploy.sh ops`。由于 `next_attempt_at` 被推到了次日，想立刻验证就用 SQL 把它拨到现在：

```bash
cat >/tmp/feedback-now.sql <<'SQL'
UPDATE user_feedback SET next_attempt_at = now() WHERE status = 'pending';
SQL
deploy/admin-run-sql.sh /tmp/feedback-now.sql
```

Expected: 一分钟内这条反馈被开成 Issue，`status = created`。

---

## Task 10.7: 通知自动修复 agent（tasks.md 10.7）

- [ ] **Step 1: 配置 agent**

在你的 agent 配置里加一条规则：忽略带 `user-feedback` 标签的 Issue，只处理带 `auto-triage` 标签、且作者是你本人账号的 Issue。这一步在仓库之外，由你确认。

Expected: agent 的配置里能看到这条规则；用 Task 10.4 开出的那个反馈 Issue 试一次，agent 不会去动它。

---

## 自检

**1. 规格覆盖。** 逐条对照 `specs/` 里每个要求，都能指到任务：

| 规格要求 | 任务 |
|---|---|
| submit：入口 | 8.4 |
| submit：常驻公开提示 | 8.3 |
| submit：内容和分类校验 | 4.1（服务端）、8.3（客户端） |
| submit：先存库再返回，含版本号字符集 | 4.1、4.3 |
| submit：每用户每天 5 条 | 4.2；429 提示的展示 8.2、8.3 |
| submit：失败不丢内容 | 8.3 |
| submit：注销清除，含未同步的不再开 Issue | 6.1、5.7 |
| issue-sync：同步成 Issue、暂停错误分诊不受影响 | 5.2、5.3、1.x；暂停分诊的实测在 10.4 Step 2 |
| issue-sync：退避重试、24 小时放弃 | 5.3、5.4 |
| issue-sync：同一条只开一个（含回写前中断） | 1.4；后端补记 5.3（`exists` 也回写） |
| issue-sync：Issue 匿名且格式固定 | 1.1、1.4 |
| issue-sync：脱敏和扣留（原文留在数据库） | 1.3；原文不被改动 5.3 |
| issue-sync：标签不带 auto-triage | 1.1 |
| issue-sync：反馈每日上限、与错误互不影响、次日补开、告警 | 1.5、5.3、2.1 |
| issue-sync：公开仓库确认 | 1.7 |
| issue-sync：通知邮件 | 1.4 |
| issue-sync：不合法请求不开 Issue | 1.2 |
| issue-sync：没配置同步目标只存库 | 5.3、5.5、7.3 |
| issue-sync：正文不进日志和告警 | 1.8、5.6 |
| issue-sync：同步故障不影响线上服务 | 4.3、5.5 |
| ops/error-triage 增量（标签、上限） | 1.1、1.5（行为）；规格本身已写 |
| user/profile-settings 增量（注销） | 6.1 |

**2. 占位符扫描。** 计划里没有「TBD」「TODO」「以后补」「类似 Task N」；每个代码步骤都给了完整代码；任务之间改同一个文件时，给的是带旧文本的精确替换，不是「照上面改」。

**3. 类型一致。** 跨任务的名字逐一核对过：`handleFeedback({ project, event, deps, config })`（1.4 起，1.5 补 `config`）、`config.feedbackDailyLimit`（1.5 用，1.6 提供）、`FeedbackSyncClient.enabled` 和 `sync(req)`（5.1 定义，5.2–5.7 与测试里的 `FakeSyncClient` 使用）、`ClaimedFeedback` 的字段（5.2 定义，5.3 的 `syncOne` 使用）、`retryDelayMinutes(attemptsAfter)`（5.3 定义，测试里同名）、`FeedbackSubmit = Future<void> Function(String, String)`（8.3 定义，`submitFeedbackFromDevice` 与路由使用）。

**4. 已知的需要你留意的地方。**

- 依赖数据库的后端测试在连不上库时会被静默跳过：每个 DB 任务的验证步骤都要求确认没有 `skipped`。
- Task 8.4 的入口测试要构造完整的 `SettingsPage` 环境（登录用户、余额、头像的本地存储），如果环境里少了什么会在第一次运行时报出来，按报错补上覆盖即可，不要改页面行为。
- `package_info_plus` 是新的原生依赖；不想要的话，删掉 `feedback_submit.dart` 里读版本号的那几行和 Task 8.1，反馈里就只有平台（规格允许版本号为空）。
- 迁移文件名里的日期 `2026-12-15` 是写计划当天；如果实施时已经过了几天，改成实施当天的日期（文件名、测试里的路径、两处文档要一起改）。

---

## 执行方式

计划写在 `openspec/changes/add-user-feedback/plan.md`，与 `tasks.md` 同目录、编号一一对应，归档时会跟变更一起归档。Group 1 到 Group 9 是纯代码和文档，适合逐任务交给子代理并在任务之间做评审；Group 10 需要你的管理员凭证和真机，不交给子代理。

