# 自建插件的趋势图（add-record-charts）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** "记东西"的插件点开后，记录上面自动有图：体重画折线，喝水画一天一根柱子，打卡画最近 5 周的格子；在聊天里问最近情况，卡片里也是这张图，App 和网页版都能看。

**Architecture:** 页面说明书多一种积木 `chart`，服务端先检查再下发。图从已有的记录现算（`recipe-chart.ts`，纯函数），每天的数、刻度、上面的文字都由后端给；App（`CustomPainter`）和网页版（SVG）各写一个组件，只负责画、点选和复制。不加设置、不改插件包、不改数据库、不引图表库。

**Tech Stack:** NestJS + TypeORM + PostgreSQL、zod 4、vitest；Flutter 3.47.2（Riverpod）、ARB 中英文；React + TypeScript + Vite、Testing Library。

**Spec:** `openspec/changes/add-record-charts/` 的 `proposal.md`、`design.md`、`specs/plugin/page/spec.md`、`specs/plugin/recipes/spec.md`、`specs/plugin/chat/spec.md`、`specs/plugin/builder/spec.md`、`specs/web/plugins/spec.md`、`tasks.md`、`mockups/plugin-page.html`。

计划里的代码都在一份副本里按任务顺序真的写过、跑过：每个任务先只放测试（失败输出就是文中贴的那段），再放实现，再跑通过。照着做，每个任务提交后都能编译、测试都能过。

## Global Constraints

- **画哪种图、画多少天**（和规格逐字一致）：数字只看最近一次的画折线，最近 30 天，一天取当天最后一次；数字要加起来的画柱子，最近 14 天，一天一根，是当天的合计；是/否画格子，最近 5 周，含这一周，从周一排起。文字和选项不画。一个插件最多 3 张，按字段的顺序取有数的；只有一张时不写字段名。
- 聊天里问的天数比平时画的多时画那么多天（最多 31 天），不够时照平时画，格子总是 5 周。
- 一张图最多 62 天、每天最多一个数；折线和柱子有 2 到 6 个从小到大的刻度，包住所有的数；格子没有刻度，数只能是 0 或 1。绝对值超过 1 万亿的数不画。
- **服务端检查是"一处不合格整页打不开"**：每张图各自先过一遍检查，算坏的只少那一张，记一条警告，日志里没有记录的内容。
- 图里的数和文字以服务端给的为准，App 和网页版不自己再算一遍。哪天算还没到看图上的 `to`，不看手机或浏览器今天几号。
- 日期按用户时区；记录一律新的在前；一周从周一开始。
- 算图不调模型、不扣点、不写库；每日卡片里不放图。
- 能力说明（"什么时候用"加固定说明）不超过 200 个字符，英文固定说明不超过 138 个；每个插件最多 5 项能力。
- **文字用大白话**：`recipe.*` 里不出现内容池、提示词、记录本、插件页、模型（英文 pool、prompt、record book、plugin page、model），`recipe-package.spec.ts` 守住；代码注释、给秘书看的能力说明不受限。
- 面向用户的文字中英文都要：后端 `backend/src/i18n/messages.ts`；App 两份 ARB（改完跑 `flutter gen-l10n`，生成的 `app_localizations*.dart` 一起提交）；网页版 `web/src/i18n.ts`。代码里不出现写死的中文。
- 界面只用设计令牌：App 用 `context.colors`、`AppText`、`AppRadius`，网页版用 `theme.css` 的变量。不加新依赖。
- 网页版不用 `dangerouslySetInnerHTML`，不用内联脚本（CSP 只允许同源脚本）。
- 测试先行；数据库测试真的连本机 PostgreSQL（`describe.skipIf(!ds)` 只是没有库时的兜底）。vitest 不查类型，后端每个任务都要跑 `npx tsc --noEmit -p tsconfig.build.json`，网页版跑 `npx tsc -b`；后端编译目标较旧，`Array.prototype.at`、`new Error(msg, { cause })` 不能用。前端用 `dart analyze`（中文路径下 `flutter analyze` 会崩），`flutter` 不在默认 PATH 里，先把 Flutter SDK 的 `bin` 加进去。`web/` 第一次用要先 `npm ci`。
- 前后端整套测试按顺序跑，不并行。
- 本变更建在主线 `07beecc`（含 #108 新建插件流程、#112 复制优化、#113 网页版第 2 批、#118 任务记录）上；1.1–5.5 做完后主线多了 #121、#123（网页版第 3A 批）、#124、#125，在 5.6 合进来，到 `d8389bb`。
- 原有测试只改 design.md「Migration Plan」列出的那几处断言，其余不改断言；测试的搭建代码可以改。
- diff 代码块可以存成文件后在仓库根 `git apply --recount` 直接用；对不上时照内容手改，以文中"改后"的样子为准。
- 提交信息 `趋势图：<做了什么>`，结尾 `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`；只 `git add` 本任务的文件，不加 `untitled.excalidraw`；不推送。
- 每个任务和 `tasks.md` 同编号那一项一一对应，标题下面引用了那一项的全文（含验证）。验证全部通过、提交时，把 `tasks.md` 那一项的 `- [ ]` 改成 `- [x]` 一起提交；6.2、6.3 等开发者确认后再勾。

## 与 tasks.md 的对照

| 计划里的任务 | tasks.md | 依赖 |
|---|---|---|
| Task 1.1 – 1.3 | 1.1 – 1.3 | 无，按编号顺序做 |
| Task 2.1 – 2.4 | 2.1 – 2.4 | 1.1–1.3，按编号顺序做 |
| Task 3.1 – 3.4 | 3.1 – 3.4 | 1.1 的 JSON 形状，按编号顺序做 |
| Task 3.5 | 3.5 | 2.4、3.4 |
| Task 4.1 – 4.2 | 4.1 – 4.2 | 1.1 的 JSON 形状，可以和第 3 组同时做 |
| Task 5.1 – 5.6 | 5.1 – 5.6 | 1–4；5.3 改第 1、2 组写好的后端代码，5.4 改第 3 组写好的 App 代码，5.5 三处都有，5.6 在其余全部做完之后合进主线 |
| Task 6.1 – 6.3 | 6.1 – 6.3 | 全部 |

## 文件地图

**后端** `backend/src/plugins/`

| 文件 | 管什么 | 任务 |
|---|---|---|
| `plugin-output.ts` | 积木的形状和检查，多一种 `chart` | 1.1 |
| `recipes/recipe-chart.ts`（新） | 哪种字段画哪种图、画多少天、每天的数、刻度、图上的文字 | 1.2、1.3、5.3 |
| `recipes/recipe-stats.ts` | 合计、最近一次、连续几天；图和每日卡片共用 | 1.2 |
| `recipes/recipe.provider.ts` | 插件页放图、看最近的卡片、删除确认的位置 | 2.1–2.3 |
| `recipes/recipe-texts.ts`、`recipe-manifest.ts` | 能画图的插件，"看最近"换一条能力说明 | 2.2 |
| `recipes/recipe-sample.ts`、`recipe-preview.ts` | 新建最后一步的示例 | 2.4 |
| `backend/src/i18n/messages.ts` | `recipe.chart.*`、`recipe.recent.chartNote` | 1.3、2.2 |

**App** `frontend/lib/`

| 文件 | 管什么 | 任务 |
|---|---|---|
| `models/plugin_page.dart` | 多一种积木 `ChartBlock` | 3.1 |
| `pages/plugins/widgets/chart_layout.dart`（新） | 每一天画在哪、点的是哪天，只算位置 | 3.2、3.3 |
| `pages/plugins/widgets/plugin_chart_view.dart`（新） | 画图、点一天、复制、读屏 | 3.2、3.3、5.4 |
| `pages/plugins/widgets/plugin_block_view.dart`、`plugin_chat_card_view.dart` | 插件页、聊天卡片里用上图；删除确认滚到看得见 | 3.4、5.6 |
| `pages/plugins/plugin_page.dart` | 底下留出系统导航栏的地方；问用户时留在原来的位置 | 3.4、5.6 |
| `pages/plugins/widgets/builder/result_step.dart` | 新建最后一步画图 | 3.5 |
| `l10n/app_zh.arb`、`app_en.arb` | 没记、做了、没做 | 3.3 |

**网页版** `web/src/`

| 文件 | 管什么 | 任务 |
|---|---|---|
| `chat/Chart.tsx`（新，5.6 挪到 `plugins/Chart.tsx`） | 三种图、选一天看数 | 4.1、4.2、5.6 |
| `plugins/Blocks.tsx`、`pages/PluginPage.tsx`（第 3A 批的） | 插件页和聊天卡片里用上图；问用户时留在原来的位置 | 5.6 |
| `chat/Chat.tsx`、`types.ts`、`i18n.ts`、`theme.css` | 卡片里用上图、类型、词条、样式 | 4.1、4.2 |

---

## 1. 后端：图这种积木和算法

### Task 1.1: 图这种积木和检查

> **对应 tasks.md 1.1**：`plugins/plugin-output.ts` 新增积木 `chart`（字段见 design.md 决定 1），插件页和聊天卡片都允许。验证：`cd backend && ./node_modules/.bin/vitest run src/plugins/plugin-output.spec.ts` 通过——三种图各一份合格的原样通过；规格 `plugin/page`「图里的日期不对」；日期乱序、同一天两个数、超过 62 天、折线没有刻度、刻度没包住数、`month` 带了刻度，各一例不合格；多余的字段被去掉；允许的积木正好九种，聊天卡片正好四种

**Files:**
- Test: `backend/src/plugins/plugin-output.spec.ts:14, 265, 428`
- Modify: `backend/src/plugins/plugin-output.ts:8, 28, 37-41, 136-143`
- Modify: `openspec/changes/add-record-charts/tasks.md`（1.1 打勾）

**Interfaces:**
- Consumes: 现有的 `validatePage(raw): PluginPage`、`validateChatCard(raw): PluginChatCard`。
- Produces: `interface PluginChart { type: 'chart'; kind: 'line' | 'bar' | 'month'; title?; value: string; suffix?; unit?; note?; from: string; to: string; ticks?: number[]; points: Array<{ day: string; value: number }> }`（`plugin-output.ts` 导出），并进 `PluginBlock` 和 `PluginChatCard.blocks`；`PLUGIN_LIMITS` 多 `chartDays: 62`、`chartTicks: 6`、`chartValue: 24`、`chartNote: 120`。

- [ ] **Step 1: 写会失败的测试**

改 `backend/src/plugins/plugin-output.spec.ts`：

```diff
--- a/backend/src/plugins/plugin-output.spec.ts
+++ b/backend/src/plugins/plugin-output.spec.ts
@@ -11,7 +11,7 @@ import {
 // 合格的通用 action（非 app: 开头）
 const action = { id: 'do_something' };
 
-describe('validatePage – 八种积木合格样例', () => {
+describe('validatePage – 各种积木合格样例', () => {
   it('section 积木通过，多余字段被去掉', () => {
     const result = validatePage({
       title: '首页',
@@ -262,7 +262,7 @@ describe('validatePage – 被拒绝的情况', () => {
 });
 
 describe('validateChatCard', () => {
-  it('允许 text、card_list、notice 三种积木', () => {
+  it('允许 text、card_list、notice 这几种积木', () => {
     const result = validateChatCard({
       title: '今日新闻',
       blocks: [
@@ -425,3 +425,91 @@ describe('能复制的文字', () => {
     expect(() => validateChatCard({ blocks: [{ ...copyable, copyable: 'yes' }] })).toThrow(PluginOutputError);
   });
 });
+
+describe('图', () => {
+  const line = {
+    type: 'chart', kind: 'line', title: '体重', value: '62.4', suffix: '公斤', unit: '公斤', note: '12-24，比 11-26 少了 1.6 公斤',
+    from: '2026-11-26', to: '2026-12-25', ticks: [62, 63, 64],
+    points: [{ day: '2026-11-26', value: 64 }, { day: '2026-12-24', value: 62.4 }],
+  };
+  const bar = {
+    type: 'chart', kind: 'bar', value: '4', suffix: '杯一天', unit: '杯', note: '最近 14 天一共 8 杯，记了 2 天',
+    from: '2026-12-12', to: '2026-12-25', ticks: [0, 2, 4, 6], points: [{ day: '2026-12-23', value: 5 }, { day: '2026-12-25', value: 3 }],
+  };
+  const month = {
+    type: 'chart', kind: 'month', value: '3', suffix: '天连续', from: '2026-11-23', to: '2026-12-25',
+    points: [{ day: '2026-12-22', value: 1 }, { day: '2026-12-23', value: 0 }],
+  };
+  const pageOf = (chart: object) => validatePage({ title: '页', blocks: [chart] }).blocks[0];
+  const cardOf = (chart: object) => validateChatCard({ blocks: [chart] }).blocks[0];
+
+  it.each([['折线', line], ['柱子', bar], ['格子', month]])('%s：插件页和聊天卡片都原样通过，多余的字段去掉', (_, chart) => {
+    const extra = { ...chart, color: 'red', points: chart.points.map(p => ({ ...p, note: '多余' })) };
+    expect(pageOf(extra)).toEqual(chart);
+    expect(cardOf(extra)).toEqual(chart);
+  });
+
+  it('只有一个点、一个数都没有、起止是同一天也合格', () => {
+    expect(() => pageOf({ ...line, points: [line.points[1]] })).not.toThrow();
+    expect(() => pageOf({ ...line, points: [] })).not.toThrow();
+    expect(() => pageOf({ ...month, from: '2026-12-25', to: '2026-12-25', points: [] })).not.toThrow();
+  });
+
+  it('Scenario 图里的日期不对：有一天在起止日期外面，整份不合格', () => {
+    const bad = { ...bar, points: [...bar.points, { day: '2026-12-30', value: 2 }] };
+    expect(() => pageOf(bad)).toThrow(PluginOutputError);
+    expect(() => pageOf(bad)).toThrow('图里的日期不在起止日期之间');
+  });
+
+  // 每一例只违反一条规则，后面是报出来的原因：那条检查没了就会漏过去，不会被别的规则顶上
+  it.each([
+    ['日期没有从早到晚', { ...line, points: [...line.points].reverse() }, '从早到晚'],
+    ['同一天有两个数', { ...line, points: [line.points[0], line.points[0]] }, '从早到晚'],
+    ['有一天比第一天还早', { ...bar, points: [{ day: '2026-12-11', value: 2 }, ...bar.points] }, '起止日期之间'],
+    ['日期不存在', { ...line, points: [{ day: '2026-11-31', value: 62 }] }, 'YYYY-MM-DD'],
+    ['日期写法不对', { ...line, from: '2026-12-6', points: [] }, 'YYYY-MM-DD'],
+    ['日期后面带着时间', { ...line, to: '2026-12-25T00:00:00Z', points: [] }, 'YYYY-MM-DD'],
+    ['开始比结束还晚', { ...line, from: '2026-12-26', points: [] }, '1 到 62 天'],
+    ['超过 62 天', { ...line, from: '2026-10-24', points: [] }, '1 到 62 天'],
+    ['折线没有刻度', { ...line, ticks: undefined }, '要有刻度'],
+    ['柱子没有刻度', { ...bar, ticks: undefined }, '要有刻度'],
+    ['刻度只有一个', { ...line, ticks: [64], points: [line.points[0]] }, '>=2 items'],
+    ['刻度超过 6 个', { ...line, ticks: [59, 60, 61, 62, 63, 64, 65] }, '<=6 items'],
+    ['刻度不是从小到大', { ...line, ticks: [62, 64, 63, 65] }, '从小到大'],
+    ['刻度有重复的', { ...line, ticks: [62, 63, 63, 64] }, '从小到大'],
+    ['有个数比最小的刻度还小', { ...line, ticks: [63, 64] }, '包住'],
+    ['有个数比最大的刻度还大', { ...line, ticks: [62, 63] }, '包住'],
+    ['格子带了刻度', { ...month, ticks: [0, 1] }, '格子没有刻度'],
+    ['格子里的数不是 0 或 1', { ...month, points: [{ day: '2026-12-22', value: 0.5 }] }, '0 或 1'],
+    ['数不是有限的数', { ...line, points: [{ day: '2026-12-24', value: NaN }] }, 'expected number'],
+    ['名字太长', { ...line, title: '长'.repeat(81) }, '<=80 characters'],
+    ['大字太长', { ...line, value: '1'.repeat(25) }, '<=24 characters'],
+    ['小字太长', { ...line, suffix: '长'.repeat(25) }, '<=24 characters'],
+    ['单位太长', { ...line, unit: '长'.repeat(25) }, '<=24 characters'],
+    ['说明太长', { ...line, note: '长'.repeat(121) }, '<=120 characters'],
+    ['不认识的画法', { ...line, kind: 'pie' }, 'expected one of'],
+  ])('%s：不合格', (_, chart, reason) => {
+    for (const check of [pageOf, cardOf]) {
+      expect(() => check(chart)).toThrow(PluginOutputError);
+      expect(() => check(chart)).toThrow(reason);
+    }
+  });
+
+  it('正好 62 天、6 个刻度合格', () => {
+    expect(() => pageOf({ ...line, from: '2026-10-25', ticks: [60, 61, 62, 63, 64, 65] })).not.toThrow();
+  });
+
+  it('插件页一共九种积木，聊天卡片只有文字、卡片列表、提示条和图四种', () => {
+    const samples: Record<string, object> = {
+      section: { type: 'section', title: '标题' }, text: { type: 'text', text: '文字' }, card_list: { type: 'card_list', items: [] },
+      buttons: { type: 'buttons', buttons: [{ label: '好', style: 'primary', action: { id: 'ok' } }] },
+      search: { type: 'search', placeholder: '搜', action: { id: 's' } },
+      input: { type: 'input', placeholder: '写', multiline: false, submitLabel: '好', action: { id: 'i' } },
+      empty: { type: 'empty', title: '空' }, notice: { type: 'notice', tone: 'info', text: '提示' }, chart: line,
+    };
+    const passes = (check: (block: object) => unknown) => Object.keys(samples).filter(k => { try { check(samples[k]); return true; } catch { return false; } });
+    expect(passes(pageOf)).toEqual(Object.keys(samples));
+    expect(Object.keys(samples)).toHaveLength(9);
+    expect(passes(cardOf)).toEqual(['text', 'card_list', 'notice', 'chart']);
+  });
+});
```

- [ ] **Step 2: 跑测试，确认按预期失败**

```bash
cd backend && ./node_modules/.bin/vitest run src/plugins/plugin-output.spec.ts
```

预期失败：

```text
× 折线：插件页和聊天卡片都原样通过，多余的字段去掉
× 柱子：插件页和聊天卡片都原样通过，多余的字段去掉
× 格子：插件页和聊天卡片都原样通过，多余的字段去掉
× 只有一个点、一个数都没有、起止是同一天也合格
× Scenario 图里的日期不对：有一天在起止日期外面，整份不合格
× 正好 62 天、6 个刻度合格
× 插件页一共九种积木，聊天卡片只有文字、卡片列表、提示条和图四种
AssertionError: expected [Function] to not throw an error but 'PluginOutputError: 插件输出不合格：Invalid di…' was thrown
AssertionError: expected [Function] to throw error including '图里的日期不在起止日期之间' but got '插件输出不合格：Invalid discriminator value. …'
AssertionError: expected [ Array(8) ] to deeply equal [ Array(9) ]
Test Files  1 failed (1)
Tests  7 failed | 62 passed (69)
```

- [ ] **Step 3: 写实现**

改 `backend/src/plugins/plugin-output.ts`：

```diff
--- a/backend/src/plugins/plugin-output.ts
+++ b/backend/src/plugins/plugin-output.ts
@@ -5,6 +5,7 @@ import { z } from 'zod';
 export const PLUGIN_LIMITS = {
   pageBlocks: 60, cardsPerList: 50, buttonsPerRow: 3, title: 80, text: 2000,
   tagsPerCard: 5, tagLength: 20, maxBytes: 64 * 1024, chatCardsPerMessage: 3,
+  chartDays: 62, chartTicks: 6, chartValue: 24, chartNote: 120,
 } as const;
 
 export const APP_ACTIONS = ['app:open_detail'] as const;
@@ -25,6 +26,19 @@ export type PluginCard = {
   link?: PluginLink; action?: PluginAction;
   copy_text?: string;
 };
+/**
+ * 图。数和文字都由插件方算好、排好版，App 和网页版只负责画：
+ * - line 折线、bar 一天一根柱子，要有刻度 ticks；month 是一行一周的格子，points 里 1 是做了、0 是没做
+ * - value、suffix 是图上面的大字和后面的小字；unit 是每天那个数的单位，点到某一天时写在数后面
+ */
+export interface PluginChart {
+  type: 'chart'; kind: 'line' | 'bar' | 'month';
+  title?: string; value: string; suffix?: string; unit?: string; note?: string;
+  /** YYYY-MM-DD，都含；points 只放有数的日子，从早到晚 */
+  from: string; to: string;
+  ticks?: number[];
+  points: Array<{ day: string; value: number }>;
+}
 export type PluginBlock =
   | { type: 'section'; title: string }
   /** copyable：App 在下面显示"复制"；不认识这个标记的旧版 App 照常显示文字 */
@@ -34,11 +48,12 @@ export type PluginBlock =
   | { type: 'search'; placeholder: string; value?: string; action: PluginAction }
   | { type: 'input'; placeholder: string; multiline: boolean; submitLabel: string; action: PluginAction }
   | { type: 'empty'; title: string; body?: string }
-  | { type: 'notice'; tone: 'info' | 'warning'; text: string };
+  | { type: 'notice'; tone: 'info' | 'warning'; text: string }
+  | PluginChart;
 export type PluginPage = { title: string; blocks: PluginBlock[] };
 export type PluginChatCard = {
   title?: string;
-  blocks: Extract<PluginBlock, { type: 'text' | 'card_list' | 'notice' }>[];
+  blocks: Extract<PluginBlock, { type: 'text' | 'card_list' | 'notice' | 'chart' }>[];
 };
 export type PluginActionResult = { page?: PluginPage; toast?: string };
 export type PluginCardRecord = { pluginId: string; pluginName: string; card: PluginChatCard };
@@ -133,14 +148,49 @@ const noticeSchema = z
   .object({ type: z.literal('notice'), tone: z.enum(['info', 'warning']), text: z.string().max(PLUGIN_LIMITS.text) })
   .strip();
 
-// 页面可用的全部八种积木
+/** 日历上真有这一天的 YYYY-MM-DD */
+const daySchema = z.iso.date('日期要写成 YYYY-MM-DD');
+
+const chartSchema = z
+  .object({
+    type: z.literal('chart'),
+    kind: z.enum(['line', 'bar', 'month']),
+    title: z.string().max(PLUGIN_LIMITS.title).optional(),
+    value: z.string().max(PLUGIN_LIMITS.chartValue),
+    suffix: z.string().max(PLUGIN_LIMITS.chartValue).optional(),
+    unit: z.string().max(PLUGIN_LIMITS.chartValue).optional(),
+    note: z.string().max(PLUGIN_LIMITS.chartNote).optional(),
+    from: daySchema,
+    to: daySchema,
+    ticks: z.array(z.number()).min(2).max(PLUGIN_LIMITS.chartTicks).optional(),
+    points: z.array(z.object({ day: daySchema, value: z.number() }).strip()),
+  })
+  .strip()
+  .superRefine(({ kind, from, to, ticks, points }, ctx) => {
+    const wrong = (message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, message });
+    // 写法固定的日期按文字比就是按先后比
+    const days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
+    if (!(days >= 1 && days <= PLUGIN_LIMITS.chartDays)) wrong(`图要画 1 到 ${PLUGIN_LIMITS.chartDays} 天`);
+    if (points.some(p => p.day < from || p.day > to)) wrong('图里的日期不在起止日期之间');
+    if (points.some((p, i) => i > 0 && p.day <= points[i - 1].day)) wrong('图里的日期要从早到晚，一天一个数');
+    if (kind === 'month') {
+      if (ticks) wrong('格子没有刻度');
+      if (points.some(p => p.value !== 0 && p.value !== 1)) wrong('格子里的数只能是 0 或 1');
+      return;
+    }
+    if (!ticks) return wrong('折线和柱子要有刻度');
+    if (ticks.some((v, i) => i > 0 && v <= ticks[i - 1])) wrong('刻度要从小到大');
+    if (points.some(p => p.value < ticks[0] || p.value > ticks[ticks.length - 1])) wrong('刻度没有包住所有的数');
+  });
+
+// 页面可用的全部九种积木
 const blockSchema = z.discriminatedUnion('type', [
   sectionSchema, textSchema, cardListSchema, buttonsSchema,
-  searchSchema, inputSchema, emptySchema, noticeSchema,
+  searchSchema, inputSchema, emptySchema, noticeSchema, chartSchema,
 ]);
 
-// 聊天卡片只允许三种积木
-const chatBlockSchema = z.discriminatedUnion('type', [textSchema, cardListSchema, noticeSchema]);
+// 聊天卡片只允许四种积木
+const chatBlockSchema = z.discriminatedUnion('type', [textSchema, cardListSchema, noticeSchema, chartSchema]);
 
 const pageSchema = z
   .object({
```

- [ ] **Step 4: 跑测试和静态检查，确认通过**

```bash
cd backend && ./node_modules/.bin/vitest run src/plugins/plugin-output.spec.ts
npx tsc --noEmit -p tsconfig.build.json && npx oxlint src/plugins src/i18n
```

预期：

```text
Test Files  1 passed (1)
Tests  69 passed (69)
```

类型检查没有输出、退出码 0；lint 不多出警告。

- [ ] **Step 5: 勾上 tasks.md 的 1.1，提交**

```bash
git add backend/src/plugins/plugin-output.spec.ts \
  backend/src/plugins/plugin-output.ts \
  openspec/changes/add-record-charts/tasks.md
git commit -m "趋势图：多一种积木：图，服务端先检查日期、刻度和每天的数" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### Task 1.2: 刻度和每天的数

> **对应 tasks.md 1.2**：新文件 `plugins/recipes/recipe-chart.ts`：刻度，以及三种图每天的数（只看最近一次的取当天最后一次，加起来的取合计，是/否同一天有"是"就算做了）；连续几天的算法从 `recipe-stats.ts` 的 `summaryText` 里提出来共用。验证：新增 `recipe-chart.spec.ts` 通过——刻度用 design.md 决定 2 的规则覆盖整数、小数、负数、全都一样、全是 0 几组，每组都不超过 4 个、包住全部的数；规格 `plugin/recipes`「没记的那天空着」「打卡今天还没记」「月初打开也看得到前几周」；原有的每日汇总用例不改断言照样通过

**Files:**
- Test（新建）: `backend/src/plugins/recipes/recipe-chart.spec.ts`
- Create: `backend/src/plugins/recipes/recipe-chart.ts`
- Modify: `backend/src/plugins/recipes/recipe-stats.ts:19-22, 30, 65-67`
- Modify: `openspec/changes/add-record-charts/tasks.md`（1.2 打勾）

**Interfaces:**
- Consumes: `PluginChart`（1.1）；现有的 `sumOf`、`latestOf`、`mondayOf`、`subDays`（`recipe-stats.ts`）。记录一律新的在前。
- Produces: `recipe-chart.ts`：`chartKind(field): 'line' | 'bar' | 'month' | null`；`chartRecordsFrom(fields, today, askedDays = 0): string | null`（要从哪天的记录取起）；`ticksFor(min, max): number[]`；`type ChartData = Pick<PluginChart, 'kind' | 'from' | 'to' | 'ticks' | 'points'>`；`chartData(field, records, today, askedDays = 0): ChartData | null`。`recipe-stats.ts` 多 `round6(n)`、`streakOf(key, records, today): number`，`summaryText` 改用它，说法不变。

- [ ] **Step 1: 写会失败的测试**

新建 `backend/src/plugins/recipes/recipe-chart.spec.ts`：

```ts
import { describe, expect, it } from 'vitest';
import { chartData, chartKind, chartRecordsFrom, ticksFor } from './recipe-chart';
import type { RecipeField } from './recipe-package';
import type { RecipeRecord } from './recipe-records.service';
import { streakOf, subDays } from './recipe-stats';

const TODAY = '2026-12-25'; // 星期五
const weight: RecipeField = { key: 'f1', label: '体重', type: 'number', unit: '公斤', agg: 'latest' };
const water: RecipeField = { key: 'f1', label: '杯数', type: 'number', unit: '杯', agg: 'sum' };
const checkin: RecipeField = { key: 'f1', label: '完成', type: 'boolean' };

/** 按记的先后写，返回和记录本一样新的在前；值是 f1 的，也可以给一整条 */
function saved(...rows: Array<[day: string, value: unknown]>): RecipeRecord[] {
  return rows
    .map(([day, value], i) => ({
      id: `${i + 1}`, day, createdAt: new Date(0),
      data: typeof value === 'object' ? value as Record<string, unknown> : { f1: value },
    }))
    .sort((a, b) => (a.day === b.day ? Number(b.id) - Number(a.id) : a.day < b.day ? 1 : -1));
}

describe('哪种内容画哪种图', () => {
  it('只看最近一次的数画折线，要加起来的画柱子，是/否画格子，文字和选项不画', () => {
    const kinds = [weight, water, { ...water, agg: undefined }, checkin,
      { key: 'f1', label: '备注', type: 'text' as const }, { key: 'f1', label: '花在哪', type: 'choice' as const, options: ['吃饭', '交通'] }];
    expect(kinds.map(chartKind)).toEqual(['line', 'bar', 'bar', 'month', null, null]);
  });
});

describe('刻度', () => {
  it.each([
    [62.4, 64.2, [62, 63, 64, 65]],
    [0, 8, [0, 5, 10]],
    [0, 1280, [0, 500, 1000, 1500]],
    [120, 133, [120, 125, 130, 135]],
    [0, 0.4, [0, 0.2, 0.4]],
    [36.4, 37.1, [36, 36.5, 37, 37.5]],
    [-3, 5, [-5, 0, 5]],
    [62.5, 62.5, [61, 62, 63, 64]],
    [0, 0, [0, 0.5, 1]],
  ])('%s 到 %s', (min, max, expected) => {
    expect(ticksFor(min, max)).toEqual(expected);
  });

  it('不管数多大多小，都是 2 到 4 个，从小到大，包住全部的数', () => {
    const values = [-1e12, -99_999, -3.7, -0.000001, 0, 0.000001, 0.1, 0.3, 1, 2.5, 7, 99.9, 1000.000001, 86_400, 1e12];
    for (const min of values) {
      for (const max of values.filter(v => v >= min)) {
        const ticks = ticksFor(min, max);
        const about = `${min} 到 ${max}：${ticks.join('、')}`;
        expect(ticks.length, about).toBeGreaterThanOrEqual(2);
        expect(ticks.length, about).toBeLessThanOrEqual(4);
        expect(ticks.every((v, i) => i === 0 || v > ticks[i - 1]), about).toBe(true);
        expect(ticks[0] <= min && ticks[ticks.length - 1] >= max, about).toBe(true);
      }
    }
  });
});

describe('每天的数', () => {
  it('体重：一天取最后一次，从 30 天前画到今天，更早的不画', () => {
    const records = saved(['2026-11-25', 70], ['2026-11-26', 64], ['2026-12-24', 62.6], ['2026-12-24', 62.4]);
    expect(chartData(weight, records, TODAY)).toEqual({
      kind: 'line', from: '2026-11-26', to: TODAY, ticks: [62, 63, 64],
      points: [{ day: '2026-11-26', value: 64 }, { day: '2026-12-24', value: 62.4 }],
    });
  });

  it('Scenario 没记的那天空着：喝水一天合成一个数，没记的那天没有数，不是 0', () => {
    const records = saved(['2026-12-23', 2], ['2026-12-23', 3], ['2026-12-25', 3]);
    expect(chartData(water, records, TODAY)).toEqual({
      kind: 'bar', from: '2026-12-12', to: TODAY, ticks: [0, 2, 4, 6],
      points: [{ day: '2026-12-23', value: 5 }, { day: '2026-12-25', value: 3 }],
    });
  });

  it('柱子的刻度总是带上 0：都是大数、都是负数时也一样', () => {
    expect(chartData(water, saved(['2026-12-24', 120], ['2026-12-25', 133]), TODAY)!.ticks).toEqual([0, 50, 100, 150]);
    expect(chartData(water, saved(['2026-12-24', -2], ['2026-12-25', -7]), TODAY)!.ticks).toEqual([-10, -5, 0]);
  });

  it('打卡：同一天有"是"就算做了，只记了"否"是没做，没填的那天没有数', () => {
    const records = saved(['2026-12-22', false], ['2026-12-22', true], ['2026-12-23', false], ['2026-12-24', { f2: '只写了备注' }]);
    expect(chartData(checkin, records, TODAY)).toEqual({
      kind: 'month', from: '2026-11-23', to: TODAY,
      points: [{ day: '2026-12-22', value: 1 }, { day: '2026-12-23', value: 0 }],
    });
  });

  it('Scenario 月初打开也看得到前几周：1 月 1 日从 11 月 30 日那一周画起', () => {
    const december = Array.from({ length: 20 }, (_, i): [string, boolean] => [`2026-12-${String(i + 5).padStart(2, '0')}`, true]);
    const chart = chartData(checkin, saved(...december), '2027-01-01')!;
    expect(chart.from).toBe('2026-11-30');
    expect(chart.points).toHaveLength(20);
  });

  it('问的天数比平时画的多就画那么多天，不够时照平时画；格子总是 5 周', () => {
    const fromOf = (field: RecipeField, asked: number) =>
      chartData(field, saved(['2026-12-25', field.type === 'boolean' ? true : 1]), TODAY, asked)!.from;
    expect([31, 7].map(n => fromOf(weight, n))).toEqual(['2026-11-25', '2026-11-26']);
    expect([25, 7].map(n => fromOf(water, n))).toEqual(['2026-12-01', '2026-12-12']);
    expect(fromOf(checkin, 31)).toBe('2026-11-23');
  });

  it('这段时间一天都没有数时没有图；今天以后的不算；超过 1 万亿的数不画', () => {
    expect(chartData(weight, saved(['2026-11-15', 62]), TODAY)).toBeNull();
    expect(chartData(water, saved(['2026-12-26', 5]), TODAY)).toBeNull();
    expect(chartData(weight, saved(['2026-12-23', 63], ['2026-12-24', 9e20]), TODAY)!.points).toEqual([{ day: '2026-12-23', value: 63 }]);
    expect(chartData(water, saved(['2026-12-24', 9e20]), TODAY)).toBeNull();
  });
});

describe('画图要取多早的记录', () => {
  const note: RecipeField = { key: 'f2', label: '备注', type: 'text' };

  it('只取要画的那些天；有是/否的取一年，连续几天才数得准；没有能画的不用取', () => {
    expect(chartRecordsFrom([water], TODAY)).toBe('2026-12-12');
    expect(chartRecordsFrom([water, weight, note], TODAY)).toBe('2026-11-26');
    expect(chartRecordsFrom([water], TODAY, 31)).toBe('2026-11-25');
    expect(chartRecordsFrom([water, checkin], TODAY)).toBe(subDays(TODAY, 365));
    expect(chartRecordsFrom([note], TODAY)).toBeNull();
  });
});

describe('连续几天', () => {
  it('Scenario 打卡今天还没记：从昨天往回数；今天记了就算上今天；中间断了就到那里为止', () => {
    const days = saved(['2026-12-20', true], ['2026-12-22', true], ['2026-12-23', true], ['2026-12-24', true]);
    expect(streakOf('f1', days, TODAY)).toBe(3);
    expect(streakOf('f1', [...saved([TODAY, true]), ...days], TODAY)).toBe(4);
    expect(streakOf('f1', [...saved([TODAY, false]), ...days], TODAY)).toBe(3);
    expect(streakOf('f1', saved(['2026-12-23', true]), TODAY)).toBe(0);
  });
});
```

- [ ] **Step 2: 跑测试，确认按预期失败**

```bash
cd backend && ./node_modules/.bin/vitest run src/plugins/recipes/recipe-chart.spec.ts src/plugins/recipes/recipe.provider.spec.ts
```

预期失败：

```text
Error: Cannot find module './recipe-chart' imported from backend/src/plugins/recipes/recipe-chart.spec.ts
Test Files  1 failed | 1 passed (2)
Tests  103 passed (103)
```

- [ ] **Step 3: 写实现**

新建 `backend/src/plugins/recipes/recipe-chart.ts`：

```ts
// backend/src/plugins/recipes/recipe-chart.ts
// 记过的内容自动画成图。画哪种图由字段类型决定；每天的数和刻度都在这里算好，App 和网页版只负责画
import type { PluginChart } from '../plugin-output';
import type { RecipeField } from './recipe-package';
import type { RecipeRecord } from './recipe-records.service';
import { latestOf, mondayOf, round6, subDays, sumOf } from './recipe-stats';

/** 平时画多少天；格子固定画这一周和前 4 周 */
const LINE_DAYS = 30;
const BAR_DAYS = 14;
const WEEKS_BEFORE = 4;
/** 绝对值比它还大的数不画：多半是记错了，坐标也会写成科学计数法 */
const MAX_VALUE = 1e12;

/** 这个字段画哪种图；文字和选项不画 */
export function chartKind(field: RecipeField): PluginChart['kind'] | null {
  if (field.type === 'boolean') return 'month';
  if (field.type === 'number') return field.agg === 'latest' ? 'line' : 'bar';
  return null;
}

/** 图从哪天画起。askedDays 是用户问的天数，比平时画的多时画那么多天 */
function startOf(kind: PluginChart['kind'], today: string, askedDays: number): string {
  if (kind === 'month') return subDays(mondayOf(today), WEEKS_BEFORE * 7);
  return subDays(today, Math.max(kind === 'line' ? LINE_DAYS : BAR_DAYS, askedDays) - 1);
}

/** 画这些字段要从哪天的记录取起：是/否往前取一年，连续几天才数得准。没有能画的是 null */
export function chartRecordsFrom(fields: RecipeField[], today: string, askedDays = 0): string | null {
  const days = fields.flatMap(f => {
    const kind = chartKind(f);
    return kind === null ? [] : [kind === 'month' ? subDays(today, 365) : startOf(kind, today, askedDays)];
  });
  return days.length > 0 ? days.sort()[0] : null;
}

/** 刻度：1、2、5 乘 10 的几次方里最小、又不超过 4 个刻度的那一档，上下各取到整格 */
export function ticksFor(min: number, max: number): number[] {
  // 只有一个数或者全都一样：上下各放宽 1，线画在中间；都是 0 时画 0 到 1
  const [low, high] = min < max ? [min, max] : min === 0 ? [0, 1] : [min - 1, max + 1];
  // 数都收到了 6 位小数，一格最小就是 0.000001
  for (let power = Math.max(-6, Math.floor(Math.log10(high - low)) - 1); ; power++) {
    for (const unit of [1, 2, 5]) {
      const at = (i: number) => round6(i * unit * 10 ** power);
      let first = Math.round(low / at(1));
      let last = Math.round(high / at(1));
      if (at(first) > low) first--;
      if (at(last) < high) last++;
      if (last - first < 4) return Array.from({ length: last - first + 1 }, (_, i) => at(first + i));
    }
  }
}

export type ChartData = Pick<PluginChart, 'kind' | 'from' | 'to' | 'ticks' | 'points'>;

/** 一个字段的图上每天的数和刻度；records 新的在前。这段时间一天都没有数、或者这个字段不画时是 null */
export function chartData(field: RecipeField, records: RecipeRecord[], today: string, askedDays = 0): ChartData | null {
  const kind = chartKind(field);
  if (kind === null) return null;
  const from = startOf(kind, today, askedDays);
  const byDay = new Map<string, RecipeRecord[]>();
  for (const r of records) {
    if (r.day >= from && r.day <= today) byDay.set(r.day, [...(byDay.get(r.day) ?? []), r]);
  }
  const numberOf = (ofDay: RecipeRecord[]): number | undefined => {
    if (kind === 'line') return latestOf(field.key, ofDay);
    if (kind === 'bar') return sumOf(field.key, ofDay);
    const said = ofDay.map(r => r.data[field.key]);
    return said.includes(true) ? 1 : said.includes(false) ? 0 : undefined;
  };
  const points = [...byDay].flatMap(([day, ofDay]) => {
    const value = numberOf(ofDay);
    return value === undefined || Math.abs(value) > MAX_VALUE ? [] : [{ day, value: round6(value) }];
  }).sort((a, b) => (a.day < b.day ? -1 : 1));
  if (points.length === 0) return null;

  const values = points.map(p => p.value);
  // 柱子从 0 画起，刻度要带上 0
  const ticks = kind === 'bar' ? ticksFor(Math.min(0, ...values), Math.max(0, ...values)) : ticksFor(Math.min(...values), Math.max(...values));
  return { kind, from, to: today, ...(kind === 'month' ? {} : { ticks }), points };
}
```

改 `backend/src/plugins/recipes/recipe-stats.ts`：

```diff
--- a/backend/src/plugins/recipes/recipe-stats.ts
+++ b/backend/src/plugins/recipes/recipe-stats.ts
@@ -16,10 +16,13 @@ export function mondayOf(date: string): string {
   return subDays(date, (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7);
 }
 
-/** 这几条里这个字段的合计；没有一条填过是 undefined。0.1 + 0.2 这样的小数相加会带一长串尾巴，统一收到 6 位小数 */
+/** 0.1 + 0.2 这样的小数算出来会带一长串尾巴，统一收到 6 位小数 */
+export const round6 = (n: number) => Math.round(n * 1e6) / 1e6;
+
+/** 这几条里这个字段的合计；没有一条填过是 undefined */
 export function sumOf(key: string, records: RecipeRecord[]): number | undefined {
   const values = records.map(r => r.data[key]).filter((v): v is number => typeof v === 'number');
-  return values.length > 0 ? Math.round(values.reduce((a, b) => a + b, 0) * 1e6) / 1e6 : undefined;
+  return values.length > 0 ? round6(values.reduce((a, b) => a + b, 0)) : undefined;
 }
 
 /** 这个字段最近一次的数：记录是新的在前，第一个填了的就是 */
@@ -27,6 +30,14 @@ export function latestOf(key: string, records: RecipeRecord[]): number | undefin
   return records.map(r => r.data[key]).find((v): v is number => typeof v === 'number');
 }
 
+/** 是/否连续几天：今天记了"是"就从今天往回数，还没有就从昨天数 */
+export function streakOf(key: string, records: RecipeRecord[], today: string): number {
+  const yes = new Set(records.filter(r => r.data[key] === true).map(r => r.day));
+  let days = 0;
+  for (let day = yes.has(today) ? today : subDays(today, 1); yes.has(day); day = subDays(day, 1)) days++;
+  return days;
+}
+
 /** 从几条记录里算出一个字段的数：合计，或者最近一次 */
 type PickNumber = (key: string, records: RecipeRecord[]) => number | undefined;
 
@@ -62,9 +73,7 @@ export function summaryText(pkg: RecipePackage, records: RecipeRecord[], today:
     fields.filter(x => x.type === 'number').length > 1 ? f.label + (language === 'zh' ? '：' : ': ') : '';
   const lines = fields.flatMap(f => {
     if (f.type === 'boolean') {
-      const yes = new Set(records.filter(r => r.data[f.key] === true).map(r => r.day));
-      let days = 0;
-      for (let day = yes.has(today) ? today : yesterday; yes.has(day); day = subDays(day, 1)) days++;
+      const days = streakOf(f.key, records, today);
       if (days === 0) return [say('recipe.summary.streakNone', { label: f.label })];
       return [say(days === 1 ? 'recipe.summary.streakOne' : 'recipe.summary.streak', { label: f.label, days })];
     }
```

- [ ] **Step 4: 跑测试和静态检查，确认通过**

```bash
cd backend && ./node_modules/.bin/vitest run src/plugins/recipes/recipe-chart.spec.ts src/plugins/recipes/recipe.provider.spec.ts
npx tsc --noEmit -p tsconfig.build.json && npx oxlint src/plugins src/i18n
```

预期：

```text
Test Files  2 passed (2)
Tests  123 passed (123)
```

类型检查没有输出、退出码 0；lint 不多出警告。

- [ ] **Step 5: 勾上 tasks.md 的 1.2，提交**

```bash
git add backend/src/plugins/recipes/recipe-chart.spec.ts \
  backend/src/plugins/recipes/recipe-chart.ts \
  backend/src/plugins/recipes/recipe-stats.ts \
  openspec/changes/add-record-charts/tasks.md
git commit -m "趋势图：按字段类型算出图上每天的数和刻度" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### Task 1.3: 图上的文字，算坏一张只少一张

> **对应 tasks.md 1.3**：图上的文字：大字、小字、说明，中英文写进 `i18n/messages.ts` 的 `recipe.chart.*`；最多 3 张、按字段顺序取、只有一张不写字段名；每张各自先过一遍检查，算坏的丢掉并记警告日志（日志里没有记录内容）。验证：`recipe-chart.spec.ts` 新增用例——规格「体重画成一条线」「只记过一天」「好久没记」「记账只画金额」「要记的数很多」「记错了一个大得离谱的数」；英文插件的文字里没有汉字；`recipe-package.spec.ts` 里扫 `recipe.*` 用词的用例照样通过

**Files:**
- Modify: `backend/src/i18n/messages.ts:326`
- Test: `backend/src/plugins/recipes/recipe-chart.spec.ts:1-2, 134`
- Modify: `backend/src/plugins/recipes/recipe-chart.ts:1-6, 14, 82`
- Modify: `openspec/changes/add-record-charts/tasks.md`（1.3 打勾）

**Interfaces:**
- Consumes: `chartData`、`ChartData`（1.2），`validateChatCard`（1.1），`t(key, params, language)`。
- Produces: `recipeCharts(pluginId: string, fields: RecipeField[], records: RecipeRecord[], today: string, language: Language, askedDays = 0): PluginChart[]`（最多 3 张，每张都合格；`records` 要从 `chartRecordsFrom` 那天取起）；文字键 `recipe.chart.*`（9 个）。

- [ ] **Step 1: 写会失败的测试**

改 `backend/src/plugins/recipes/recipe-chart.spec.ts`：

```diff
--- a/backend/src/plugins/recipes/recipe-chart.spec.ts
+++ b/backend/src/plugins/recipes/recipe-chart.spec.ts
@@ -1,5 +1,7 @@
-import { describe, expect, it } from 'vitest';
-import { chartData, chartKind, chartRecordsFrom, ticksFor } from './recipe-chart';
+import { Logger } from '@nestjs/common';
+import { afterEach, describe, expect, it, vi } from 'vitest';
+import type { Language } from '../../i18n/language';
+import { chartData, chartKind, chartRecordsFrom, recipeCharts, ticksFor } from './recipe-chart';
 import type { RecipeField } from './recipe-package';
 import type { RecipeRecord } from './recipe-records.service';
 import { streakOf, subDays } from './recipe-stats';
@@ -131,3 +133,110 @@ describe('连续几天', () => {
     expect(streakOf('f1', saved(['2026-12-23', true]), TODAY)).toBe(0);
   });
 });
+
+describe('图上的文字', () => {
+  afterEach(() => { vi.restoreAllMocks(); });
+
+  const chartsOf = (fields: RecipeField[], records: RecipeRecord[], language: Language = 'zh', askedDays?: number) =>
+    recipeCharts('u-abcd1234', fields, records, TODAY, language, askedDays);
+  /** 大字和小字连起来，和说明 */
+  const words = (...args: Parameters<typeof chartsOf>) => chartsOf(...args).map(c => [[c.value, c.suffix].filter(Boolean).join(' '), c.note]);
+
+  it('Scenario 体重画成一条线：大字是最近一次，说明写是哪天、比最早那天差多少；只有一张时不写是哪一项', () => {
+    const records = saved(['2026-11-26', 64], ['2026-12-24', 62.6], ['2026-12-24', 62.4]);
+    expect(chartsOf([weight], records)).toEqual([{
+      type: 'chart', kind: 'line', value: '62.4', suffix: '公斤', unit: '公斤', note: '12-24，比 11-26 少了 1.6 公斤',
+      from: '2026-11-26', to: TODAY, ticks: [62, 63, 64],
+      points: [{ day: '2026-11-26', value: 64 }, { day: '2026-12-24', value: 62.4 }],
+    }]);
+  });
+
+  it('多了、没变、没有单位', () => {
+    expect(words([weight], saved(['2026-12-01', 62], ['2026-12-24', 62.3]))).toEqual([['62.3 公斤', '12-24，比 12-01 多了 0.3 公斤']]);
+    expect(words([weight], saved(['2026-12-01', 62], ['2026-12-10', 65], ['2026-12-24', 62]))).toEqual([['62 公斤', '12-24，和 12-01 一样']]);
+    expect(words([{ ...weight, unit: undefined }], saved(['2026-12-01', 7], ['2026-12-24', 5]))).toEqual([['5', '12-24，比 12-01 少了 2']]);
+  });
+
+  it('Scenario 只记过一天：已经有图，说明写再记一天就能连成线', () => {
+    expect(words([weight], saved([TODAY, 62.5]))).toEqual([['62.5 公斤', '12-25，再记一天就能连成线']]);
+  });
+
+  it('喝水：大字是记了的那几天平均一天多少，说明写一共多少、记了几天；问得久就写问的天数', () => {
+    const records = saved(['2026-12-02', 10], ['2026-12-23', 5], ['2026-12-25', 3]);
+    expect(words([water], records)).toEqual([['4 杯一天', '最近 14 天一共 8 杯，记了 2 天']]);
+    expect(words([water], records, 'zh', 25)).toEqual([['6 杯一天', '最近 25 天一共 18 杯，记了 3 天']]);
+    expect(chartsOf([water], records)[0].unit).toBe('杯');
+  });
+
+  it('平均数不到 100 最多留一位小数，100 以上取整；没有单位也读得通', () => {
+    const average = (field: RecipeField, ...values: number[]) =>
+      words([field], saved(...values.map((v, i): [string, number] => [`2026-12-${20 + i}`, v])))[0][0];
+    expect(average(water, 6, 5, 7, 8)).toBe('6.5 杯一天');
+    expect(average(water, 1, 1, 2)).toBe('1.3 杯一天');
+    expect(average({ ...water, unit: '元' }, 100, 101)).toBe('101 元一天');
+    expect(average({ ...water, unit: undefined }, 3, 4)).toBe('3.5 一天');
+    expect(average({ ...water, unit: 'km' }, 5, 5.4)).toBe('5.2 km 一天');
+  });
+
+  it('打卡：大字是连续几天，和每日卡片同一个算法；说明写最近 5 周做了几天', () => {
+    const records = saved(['2026-11-20', true], ['2026-11-30', true], ['2026-12-22', true], ['2026-12-23', true], ['2026-12-24', true]);
+    expect(words([checkin], records)).toEqual([['3 天连续', '最近 5 周做了 4 天']]);
+    expect(chartsOf([checkin], records)[0]).not.toHaveProperty('ticks');
+    expect(chartsOf([checkin], records)[0]).not.toHaveProperty('unit');
+  });
+
+  it('Scenario 好久没记：没有图；一条记录都没有也没有图', () => {
+    expect(chartsOf([weight], saved(['2026-11-15', 62]))).toEqual([]);
+    expect(chartsOf([weight, checkin], [])).toEqual([]);
+  });
+
+  it('Scenario 记账只画金额：选项和文字不画，只有一张时不写"金额"', () => {
+    const fields: RecipeField[] = [
+      { key: 'f1', label: '金额', type: 'number', unit: '元' },
+      { key: 'f2', label: '花在哪', type: 'choice', options: ['吃饭', '交通'] },
+      { key: 'f3', label: '备注', type: 'text' },
+    ];
+    const charts = chartsOf(fields, saved(['2026-12-24', { f1: 35, f2: '吃饭', f3: '午饭' }]));
+    expect(charts.map(c => [c.kind, c.title, c.value])).toEqual([['bar', undefined, '35']]);
+  });
+
+  it('Scenario 要记的数很多：最多三张，按先后取有数的，每张写明是哪一项', () => {
+    const fields = ['高压', '低压', '心率', '体温'].map((label, i): RecipeField => ({ key: `f${i + 1}`, label, type: 'number', agg: 'latest' }));
+    expect(chartsOf(fields, saved([TODAY, { f1: 120, f2: 80, f3: 70, f4: 36.5 }])).map(c => c.title)).toEqual(['高压', '低压', '心率']);
+    expect(chartsOf(fields, saved([TODAY, { f1: 120, f4: 36.5 }])).map(c => c.title)).toEqual(['高压', '体温']);
+  });
+
+  it('Scenario 记错了一个大得离谱的数：别的日子照画，大字是画得出来的最近一次', () => {
+    const records = saved(['2026-12-20', 63], ['2026-12-23', 62.5], ['2026-12-24', 9e20]);
+    expect(words([weight], records)).toEqual([['62.5 公斤', '12-23，比 12-20 少了 0.5 公斤']]);
+  });
+
+  it('有一张算坏了只少这一张，记一条警告，里面没有记录的内容', () => {
+    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
+    const broken: RecipeField = { key: 'f2', label: '步数', type: 'number', unit: '步'.repeat(30) };
+    const charts = chartsOf([weight, broken], saved([TODAY, { f1: 62.5, f2: 8642 }]));
+    expect(charts.map(c => c.kind)).toEqual(['line']);
+    expect(charts[0]).not.toHaveProperty('title');
+    expect(warn).toHaveBeenCalledTimes(1);
+    expect(warn.mock.calls[0][0]).toContain('u-abcd1234 的 f2');
+    expect(warn.mock.calls[0][0]).not.toMatch(/8642|步/);
+  });
+
+  it('英文：读得通，没有汉字', () => {
+    const kg: RecipeField = { key: 'f1', label: 'Weight', type: 'number', unit: 'kg', agg: 'latest' };
+    const cups: RecipeField = { key: 'f1', label: 'Water', type: 'number', unit: 'cups' };
+    const done: RecipeField = { key: 'f1', label: 'Done', type: 'boolean' };
+    const all = [
+      ...words([kg], saved(['2026-11-26', 64], ['2026-12-24', 62.4]), 'en'), ...words([kg], saved(['2026-11-26', 62], ['2026-12-24', 62.4]), 'en'),
+      ...words([kg], saved(['2026-11-26', 62], ['2026-12-24', 62]), 'en'), ...words([kg], saved([TODAY, 62.5]), 'en'),
+      ...words([cups], saved(['2026-12-23', 5], [TODAY, 3]), 'en'), ...words([{ ...cups, unit: undefined }], saved([TODAY, 3]), 'en'),
+      ...words([done], saved(['2026-12-23', true], ['2026-12-24', true]), 'en'), ...words([done], saved([TODAY, true]), 'en'),
+    ];
+    expect(all).toEqual([
+      ['62.4 kg', '12-24, down 1.6 kg from 11-26'], ['62.4 kg', '12-24, up 0.4 kg from 11-26'],
+      ['62 kg', '12-24, same as 11-26'], ['62.5 kg', '12-25. Save another day to draw a line'],
+      ['4 cups a day', 'Last 14 days: 8 cups. Days saved: 2'], ['3 a day', 'Last 14 days: 3. Days saved: 1'],
+      ['2 days in a row', 'Days done in the last 5 weeks: 2'], ['1 day in a row', 'Days done in the last 5 weeks: 1'],
+    ]);
+  });
+});
```

- [ ] **Step 2: 跑测试，确认按预期失败**

```bash
cd backend && ./node_modules/.bin/vitest run src/plugins/recipes/recipe-chart.spec.ts src/plugins/recipes/recipe-package.spec.ts src/i18n
```

预期失败：

```text
× Scenario 体重画成一条线：大字是最近一次，说明写是哪天、比最早那天差多少；只有一张时不写是哪一项
× 多了、没变、没有单位
× Scenario 只记过一天：已经有图，说明写再记一天就能连成线
× 喝水：大字是记了的那几天平均一天多少，说明写一共多少、记了几天；问得久就写问的天数
× 平均数不到 100 最多留一位小数，100 以上取整；没有单位也读得通
× 打卡：大字是连续几天，和每日卡片同一个算法；说明写最近 5 周做了几天
× Scenario 好久没记：没有图；一条记录都没有也没有图
× Scenario 记账只画金额：选项和文字不画，只有一张时不写"金额"
× Scenario 要记的数很多：最多三张，按先后取有数的，每张写明是哪一项
× Scenario 记错了一个大得离谱的数：别的日子照画，大字是画得出来的最近一次
× 有一张算坏了只少这一张，记一条警告，里面没有记录的内容
× 英文：读得通，没有汉字
TypeError: recipeCharts is not a function
Test Files  1 failed | 5 passed (6)
Tests  12 failed | 168 passed (180)
```

- [ ] **Step 3: 写实现**

改 `backend/src/i18n/messages.ts`：

```diff
--- a/backend/src/i18n/messages.ts
+++ b/backend/src/i18n/messages.ts
@@ -323,6 +323,16 @@ export const MESSAGES = {
   'recipe.summary.streakNone': { zh: '{label}：昨天没有', en: '{label}: not yesterday' },
   'recipe.summary.none': { zh: '这几天没有记', en: 'Nothing saved lately' },
   'recipe.summary.noneHint': { zh: '这几天没有记。说"{example}"就能记', en: 'Nothing saved lately. Say "{example}" to start' },
+  // 图上面的大字后面的小字，和一行说明
+  'recipe.chart.perDay': { zh: '{unit}一天', en: '{unit} a day' },
+  'recipe.chart.inARow': { zh: '天连续', en: 'days in a row' },
+  'recipe.chart.inARowOne': { zh: '天连续', en: 'day in a row' },
+  'recipe.chart.less': { zh: '{day}，比 {first} 少了 {n}', en: '{day}, down {n} from {first}' },
+  'recipe.chart.more': { zh: '{day}，比 {first} 多了 {n}', en: '{day}, up {n} from {first}' },
+  'recipe.chart.same': { zh: '{day}，和 {first} 一样', en: '{day}, same as {first}' },
+  'recipe.chart.single': { zh: '{day}，再记一天就能连成线', en: '{day}. Save another day to draw a line' },
+  'recipe.chart.total': { zh: '最近 {days} 天一共 {n}，记了 {count} 天', en: 'Last {days} days: {n}. Days saved: {count}' },
+  'recipe.chart.done': { zh: '最近 {weeks} 周做了 {count} 天', en: 'Days done in the last {weeks} weeks: {count}' },
   'recipe.page.say': { zh: '你可以说{examples}', en: 'You can say {examples}' },
   'recipe.page.empty': { zh: '还没有记录', en: 'Nothing saved yet' },
   'recipe.page.emptyHint': {
```

改 `backend/src/plugins/recipes/recipe-chart.ts`：

```diff
--- a/backend/src/plugins/recipes/recipe-chart.ts
+++ b/backend/src/plugins/recipes/recipe-chart.ts
@@ -1,9 +1,12 @@
 // backend/src/plugins/recipes/recipe-chart.ts
 // 记过的内容自动画成图。画哪种图由字段类型决定；每天的数和刻度都在这里算好，App 和网页版只负责画
-import type { PluginChart } from '../plugin-output';
+import { Logger } from '@nestjs/common';
+import type { Language } from '../../i18n/language';
+import { t } from '../../i18n/messages';
+import { validateChatCard, type PluginChart } from '../plugin-output';
 import type { RecipeField } from './recipe-package';
 import type { RecipeRecord } from './recipe-records.service';
-import { latestOf, mondayOf, round6, subDays, sumOf } from './recipe-stats';
+import { latestOf, mondayOf, round6, streakOf, subDays, sumOf } from './recipe-stats';
 
 /** 平时画多少天；格子固定画这一周和前 4 周 */
 const LINE_DAYS = 30;
@@ -11,6 +14,10 @@ const BAR_DAYS = 14;
 const WEEKS_BEFORE = 4;
 /** 绝对值比它还大的数不画：多半是记错了，坐标也会写成科学计数法 */
 const MAX_VALUE = 1e12;
+/** 一个插件最多画几张 */
+const MAX_CHARTS = 3;
+
+const logger = new Logger('RecipeChart');
 
 /** 这个字段画哪种图；文字和选项不画 */
 export function chartKind(field: RecipeField): PluginChart['kind'] | null {
@@ -79,3 +86,67 @@ export function chartData(field: RecipeField, records: RecipeRecord[], today: st
   const ticks = kind === 'bar' ? ticksFor(Math.min(0, ...values), Math.max(0, ...values)) : ticksFor(Math.min(...values), Math.max(...values));
   return { kind, from, to: today, ...(kind === 'month' ? {} : { ticks }), points };
 }
+
+/** 图上面的大字、后面的小字和一行说明 */
+function chartWords(
+  field: RecipeField, data: ChartData, records: RecipeRecord[], language: Language,
+): Pick<PluginChart, 'value' | 'suffix' | 'unit' | 'note'> {
+  const say = (key: Parameters<typeof t>[0], params = {}) => t(key, params, language);
+  const withUnit = (n: number) => (field.unit ? `${n} ${field.unit}` : `${n}`);
+  const { kind, from, to, points } = data;
+  const unit = field.unit ? { unit: field.unit } : {};
+
+  if (kind === 'month') {
+    const days = streakOf(field.key, records, to);
+    const count = points.filter(p => p.value === 1).length;
+    return {
+      value: `${days}`, suffix: say(days === 1 ? 'recipe.chart.inARowOne' : 'recipe.chart.inARow'),
+      note: say('recipe.chart.done', { weeks: WEEKS_BEFORE + 1, count }),
+    };
+  }
+  if (kind === 'bar') {
+    const total = round6(points.reduce((sum, p) => sum + p.value, 0));
+    const average = total / points.length;
+    // 中文里 km、ml 这样的单位后面空一格："5.2 km 一天"
+    const gap = language === 'zh' && /[a-z]$/i.test(field.unit ?? '') ? ' ' : '';
+    return {
+      value: `${Math.abs(average) < 100 ? Math.round(average * 10) / 10 : Math.round(average)}`,
+      suffix: say('recipe.chart.perDay', { unit: (field.unit ?? '') + gap }).trim(), ...unit,
+      note: say('recipe.chart.total', {
+        days: (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1, n: withUnit(total), count: points.length,
+      }),
+    };
+  }
+  const first = points[0];
+  const last = points[points.length - 1];
+  const change = round6(last.value - first.value);
+  const key = points.length === 1 ? 'single' : change === 0 ? 'same' : change < 0 ? 'less' : 'more';
+  return {
+    value: `${last.value}`, ...(field.unit ? { suffix: field.unit } : {}), ...unit,
+    note: say(`recipe.chart.${key}`, { day: last.day.slice(5), first: first.day.slice(5), n: withUnit(Math.abs(change)) }),
+  };
+}
+
+/**
+ * 记过的内容画成图，最多 3 张，按字段的先后取有数的；有几张时每张写明是哪一项。
+ * records 新的在前，要从 chartRecordsFrom 那天取起。
+ * 服务端检查是"一处不合格整页打不开"，所以每张各自先过一遍，算坏的只少这一张：不能让人连删掉那条记录都做不到
+ */
+export function recipeCharts(
+  pluginId: string, fields: RecipeField[], records: RecipeRecord[], today: string, language: Language, askedDays = 0,
+): PluginChart[] {
+  const drawn: Array<{ label: string; chart: PluginChart }> = [];
+  for (const field of fields) {
+    if (drawn.length === MAX_CHARTS) break;
+    try {
+      const data = chartData(field, records, today, askedDays);
+      if (data === null) continue;
+      const chart: PluginChart = { type: 'chart', ...data, ...chartWords(field, data, records, language) };
+      validateChatCard({ blocks: [chart] });
+      drawn.push({ label: field.label, chart });
+    } catch (err) {
+      logger.warn(`自建插件 ${pluginId} 的 ${field.key} 画不出图：${(err as Error).message}`);
+    }
+  }
+  return drawn.map(({ label, chart }) => (drawn.length > 1 ? { ...chart, title: label } : chart));
+}
```

- [ ] **Step 4: 跑测试和静态检查，确认通过**

```bash
cd backend && ./node_modules/.bin/vitest run src/plugins/recipes/recipe-chart.spec.ts src/plugins/recipes/recipe-package.spec.ts src/i18n
npx tsc --noEmit -p tsconfig.build.json && npx oxlint src/plugins src/i18n
```

预期：

```text
Test Files  6 passed (6)
Tests  180 passed (180)
```

类型检查没有输出、退出码 0；lint 不多出警告。

- [ ] **Step 5: 勾上 tasks.md 的 1.3，提交**

```bash
git add backend/src/i18n/messages.ts \
  backend/src/plugins/recipes/recipe-chart.spec.ts \
  backend/src/plugins/recipes/recipe-chart.ts \
  openspec/changes/add-record-charts/tasks.md
git commit -m "趋势图：图上写最近一次、平均一天、连续几天，算坏的一张不连累整页" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

## 2. 后端：插件页、看最近、最后一步用上图

### Task 2.1: 插件页在记录上面放图

> **对应 tasks.md 2.1**：插件页在记录上面放图：图要的记录和列表的 50 条分开取，有是/否的往前取 366 天，其余只取要画的天数；没选"显示最近的记录"的插件不放图。验证：`vitest run src/plugins/recipes/recipe.provider.spec.ts` 新增用例——规格「图在记录上面」；真的连库记 60 条，柱子的合计算上了全部 60 条；每日卡片里没有图；算图不调模型、不扣点

**Files:**
- Test: `backend/src/plugins/recipes/recipe.provider.spec.ts:18, 1188, 1345`
- Modify: `backend/src/plugins/recipes/recipe.provider.ts:14, 24, 513, 527`
- Test: `backend/src/plugins/recipes/user-plugins.http.spec.ts:129-131, 139, 220`
- Modify: `openspec/changes/add-record-charts/tasks.md`（2.1 打勾）

**Interfaces:**
- Consumes: `chartRecordsFrom`（1.2）、`recipeCharts`（1.3）、现有的 `RecipeRecordBook.recent(fromDay, limit)`。
- Produces: `RecipeProvider` 的私有方法 `charts(ctx): Promise<PluginChart[]>`；`pageBody(ctx)` 在有记录时返回 `[...图, card_list]`，没选"显示最近的记录"的不变。

- [ ] **Step 1: 写会失败的测试**

改 `backend/src/plugins/recipes/recipe.provider.spec.ts`：

```diff
--- a/backend/src/plugins/recipes/recipe.provider.spec.ts
+++ b/backend/src/plugins/recipes/recipe.provider.spec.ts
@@ -15,6 +15,7 @@ import { RecipeRecordError, RecipeRecordsService } from './recipe-records.servic
 import { createTestDataSource, destroyTestDataSource } from '../../auth/testing/test-db';
 import { PluginRecord } from './entities/plugin-record.entity';
 import { PluginDailyContent } from './entities/plugin-daily-content.entity';
+import { subDays } from './recipe-stats';
 import type { PluginUserContext } from '../plugin.types';
 import type { Language } from '../../i18n/language';
 
@@ -1185,7 +1186,7 @@ describe('Scenario: 删除一条记录要确认', () => {
     expect(hasButtons).toBe(true);
 
     // 确认块插在简介和"你可以说"后面，下面仍是记录列表
-    expect(page.blocks.map((b: any) => b.type)).toEqual(['text', 'text', 'notice', 'buttons', 'card_list']);
+    expect(page.blocks.map((b: any) => b.type)).toEqual(['text', 'text', 'notice', 'buttons', 'chart', 'card_list']);
     expect(page.blocks[0]).toEqual({ type: 'text', text: waterPkg.intro });
 
     // 按钮包含 delete_record 和 cancel 动作
@@ -1342,6 +1343,82 @@ describe('getPage 插件页', () => {
   });
 });
 
+describe('插件页上的图', () => {
+  const checkinPkg: RecipePackage = {
+    ...waterPkg, name: '打卡本', record: { fields: [{ key: 'f1', label: '完成', type: 'boolean' }] }, page: { show: 'records' },
+  };
+  const blocksOf = async (p: RecipeProvider) => validatePage(await p.getPage(makeCtx(), 'home')).blocks;
+
+  it('Scenario 图在记录上面：简介和"你可以说"下面先是图，再是一条一条的记录；不调模型、不扣点', async () => {
+    const credits = makeCredits();
+    const model = makeModel('不该用到');
+    const [p, book] = makeProvider(waterPkg, { credits, model } as any);
+    await book.add('2026-12-22', { f1: 6 }, waterPkg.record!.fields, 'zh');
+    await book.add('2026-12-23', { f1: 2 }, waterPkg.record!.fields, 'zh');
+    const blocks = await blocksOf(p);
+    expect(blocks.map(b => b.type)).toEqual(['text', 'text', 'chart', 'card_list']);
+    expect(blocks[2]).toEqual({
+      type: 'chart', kind: 'bar', value: '4', suffix: '杯一天', unit: '杯', note: '最近 14 天一共 8 杯，记了 2 天',
+      from: '2026-12-10', to: '2026-12-23', ticks: [0, 2, 4, 6], points: [{ day: '2026-12-22', value: 6 }, { day: '2026-12-23', value: 2 }],
+    });
+    expect(credits.hasBalance).not.toHaveBeenCalled();
+    expect(credits.consume).not.toHaveBeenCalled();
+    expect(model.invoke).not.toHaveBeenCalled();
+  });
+
+  it('打卡往前取一年的记录：连着 60 天就写 60 天，不会只数到格子里那几周', async () => {
+    const [p, book] = makeProvider(checkinPkg);
+    for (let n = 60; n >= 1; n--) await book.add(subDays('2026-12-23', n), { f1: true }, checkinPkg.record!.fields, 'zh');
+    expect((await blocksOf(p)).find(b => b.type === 'chart')).toMatchObject({ kind: 'month', value: '60', suffix: '天连续' });
+  });
+
+  it('好久没记、只记文字的没有图，以前的记录照常列出', async () => {
+    const [old, oldBook] = makeProvider(waterPkg);
+    await oldBook.add('2026-11-01', { f1: 6 }, waterPkg.record!.fields, 'zh');
+    expect((await blocksOf(old)).map(b => b.type)).toEqual(['text', 'text', 'card_list']);
+    const [inbox, inboxBook] = makeProvider({ ...inboxPkg, page: { show: 'records' } });
+    await inboxBook.add('2026-12-23', { f1: '交报销单' }, inboxPkg.record!.fields, 'zh');
+    expect((await blocksOf(inbox)).map(b => b.type)).not.toContain('chart');
+  });
+
+  it('没选"显示最近的记录"的不放图；每日卡片也没有图', async () => {
+    const [p, book] = makeProvider({ ...waterPkg, page: { show: 'text', text: '说明' }, daily: { source: 'records_summary' } });
+    await book.add('2026-12-22', { f1: 6 }, waterPkg.record!.fields, 'zh');
+    expect((await blocksOf(p)).map(b => b.type)).not.toContain('chart');
+    expect((await p.dailyCard!(makeCtx())).blocks.map(b => b.type)).toEqual(['text']);
+  });
+
+  it('Scenario 记错了一个大得离谱的数：页面照常打开，别的日子照画，这一条也列着、能删掉', async () => {
+    const [p, book] = makeProvider(waterPkg);
+    await book.add('2026-12-21', { f1: 6 }, waterPkg.record!.fields, 'zh');
+    const wrong = await book.add('2026-12-22', { f1: 9e20 }, waterPkg.record!.fields, 'zh');
+    const blocks = await blocksOf(p);
+    expect(blocks.find(b => b.type === 'chart')).toMatchObject({ points: [{ day: '2026-12-21', value: 6 }] });
+    expect((blocks.find(b => b.type === 'card_list') as any).items).toHaveLength(2);
+    await p.handleAction(makeCtx(), { action: 'delete_record', payload: { recordId: wrong.id } });
+    expect(book.records.map(r => r.data)).toEqual([{ f1: 6 }]);
+  });
+});
+
+describe.skipIf(!ds)('插件页上的图（真的连库）', () => {
+  it('图按全部记录算：60 条都算进去，下面的列表只列 50 条', async () => {
+    await ds!.query('TRUNCATE plugin_records RESTART IDENTITY');
+    await ds!.query(
+      `INSERT INTO plugin_records (user_id, plugin_id, day, data)
+       SELECT 1, 'u-test0001', '2026-12-22'::date - (i % 3), '{"f1": 1}' FROM generate_series(1, 60) i`,
+    );
+    const p = new RecipeProvider('u-test0001', '1', waterPkg, {
+      records: new RecipeRecordsService(ds!), credits: makeCredits(), model: makeModel(''),
+    } as unknown as RecipeDeps);
+    const { blocks } = await p.getPage(makeCtx({ userId: '1' }), 'home');
+    expect(blocks.find(b => b.type === 'chart')).toMatchObject({
+      note: '最近 14 天一共 60 杯，记了 3 天',
+      points: [{ day: '2026-12-20', value: 20 }, { day: '2026-12-21', value: 20 }, { day: '2026-12-22', value: 20 }],
+    });
+    expect((blocks.find(b => b.type === 'card_list') as any).items).toHaveLength(50);
+  });
+});
+
 describe('onUninstall', () => {
   it('调用 deps.records.clear(userId, id)', async () => {
     const book = makeBook();
```

改 `backend/src/plugins/recipes/user-plugins.http.spec.ts`：

```diff
--- a/backend/src/plugins/recipes/user-plugins.http.spec.ts
+++ b/backend/src/plugins/recipes/user-plugins.http.spec.ts
@@ -126,9 +126,16 @@ describe.skipIf(!ds)('POST /api/plugins/mine/preview 和 POST /api/plugins/mine
           card: { title: '喝水记录', blocks: [text('已记下：杯数 2杯')] },
         },
         { type: 'daily', ai: false, card: { title: '喝水记录', blocks: [text('昨天 6 杯，这周一共 12 杯')] } },
-        { type: 'page', blocks: [{ type: 'card_list', items: [
-          { title: '杯数 2杯', meta: '2026-12-24' }, { title: '杯数 6杯', meta: '2026-12-23' }, { title: '杯数 6杯', meta: '2026-12-22' },
-        ] }] },
+        { type: 'page', blocks: [
+          {
+            type: 'chart', kind: 'bar', value: '4.7', suffix: '杯一天', unit: '杯', note: '最近 14 天一共 14 杯，记了 3 天',
+            from: '2026-12-11', to: '2026-12-24', ticks: [0, 2, 4, 6],
+            points: [{ day: '2026-12-22', value: 6 }, { day: '2026-12-23', value: 6 }, { day: '2026-12-24', value: 2 }],
+          },
+          { type: 'card_list', items: [
+            { title: '杯数 2杯', meta: '2026-12-24' }, { title: '杯数 6杯', meta: '2026-12-23' }, { title: '杯数 6杯', meta: '2026-12-22' },
+          ] },
+        ] },
       ]);
     });
 
@@ -136,7 +143,7 @@ describe.skipIf(!ds)('POST /api/plugins/mine/preview 和 POST /api/plugins/mine
       await startAllowingA();
       const [chat, page] = await preview(exampleDraft('log', 'weight'));
       expect(chat.card.blocks).toEqual([text('已记下：体重 62.5公斤')]);
-      expect(page.blocks[0].items.map((i: any) => i.title)).toEqual(['体重 62.5公斤', '体重 62.5公斤', '体重 62.5公斤']);
+      expect(page.blocks[1].items.map((i: any) => i.title)).toEqual(['体重 62.5公斤', '体重 62.5公斤', '体重 62.5公斤']);
     });
 
     it('每天给我一条：先是第一条，再是全部内容', async () => {
@@ -217,7 +224,7 @@ describe.skipIf(!ds)('POST /api/plugins/mine/preview 和 POST /api/plugins/mine
       vi.setSystemTime(new Date('2026-12-24T17:00:00Z'));
       await startAllowingA();
       const page = (await preview(exampleDraft('log', 'water'))).find(s => s.type === 'page')!;
-      expect(page.blocks[0].items.map((i: any) => i.meta)).toEqual(['2026-12-25', '2026-12-24', '2026-12-23']);
+      expect(page.blocks[1].items.map((i: any) => i.meta)).toEqual(['2026-12-25', '2026-12-24', '2026-12-23']);
     });
 
     it('英文界面用英文', async () => {
```

- [ ] **Step 2: 跑测试，确认按预期失败**

```bash
cd backend && ./node_modules/.bin/vitest run src/plugins/recipes/recipe.provider.spec.ts src/plugins/recipes/user-plugins.http.spec.ts
```

预期失败：

```text
× pick_record → 页面含确认提示和删除/取消按钮，通过 validatePage
× Scenario 图在记录上面：简介和"你可以说"下面先是图，再是一条一条的记录；不调模型、不扣点
× 打卡往前取一年的记录：连着 60 天就写 60 天，不会只数到格子里那几周
× Scenario 记错了一个大得离谱的数：页面照常打开，别的日子照画，这一条也列着、能删掉
× 图按全部记录算：60 条都算进去，下面的列表只列 50 条
× 记东西；Scenario 示例和说的话对得上：说两杯，卡片上就是 2 杯
× 记东西：体重这类只看最近一次的数，前几天的示例是同一个数，不会冒出 187.5 公斤
× 日期按用户的时区：世界标准时间还是 24 号，上海已经是 25 号
AssertionError: expected [ 'text', 'text', 'notice', …(2) ] to deeply equal [ 'text', 'text', 'notice', …(3) ]
AssertionError: expected [ 'text', 'text', 'card_list' ] to deeply equal [ Array(4) ]
AssertionError: expected undefined to match object { kind: 'month', value: '60', …(1) }
AssertionError: expected undefined to match object { points: [ { …(2) } ] }
Test Files  2 failed (2)
Tests  8 failed | 148 passed (156)
```

- [ ] **Step 3: 写实现**

改 `backend/src/plugins/recipes/recipe.provider.ts`：

```diff
--- a/backend/src/plugins/recipes/recipe.provider.ts
+++ b/backend/src/plugins/recipes/recipe.provider.ts
@@ -11,6 +11,7 @@ import { PLUGIN_LIMITS, validateActionResult, validateChatCard, validatePage } f
 import {
   buildRecipeManifest, recipeCapabilityNames, recipeCapabilityDescription, storedCapabilityDescription,
 } from './recipe-manifest';
+import { chartRecordsFrom, recipeCharts } from './recipe-chart';
 import { RECIPE_LIMITS, saveExample, type RecipePackage, type RecipeField, type RecipeDaily } from './recipe-package';
 import type { AuthorPromptOutput, RecipeModel } from './recipe-model';
 import { runAuthorPrompt, parseSuggestions } from './recipe-model';
@@ -21,7 +22,7 @@ import type {
   PluginProvider, PluginCapability, PluginManifest, PluginUserContext,
   PluginActionRequest, PluginAudience,
 } from '../plugin.types';
-import type { PluginActionResult, PluginBlock, PluginChatCard, PluginPage } from '../plugin-output';
+import type { PluginActionResult, PluginBlock, PluginChart, PluginChatCard, PluginPage } from '../plugin-output';
 
 export interface RecipeDeps {
   records: RecipeRecordsService;
@@ -510,7 +511,17 @@ export class RecipeProvider implements PluginProvider {
     ];
   }
 
-  /** 插件页下面的内容：最近的记录、全部内容或一段说明；没选显示什么时是空的 */
+  /** 记过的内容画成图；没有能画的、或者这段时间没记时是空的。图要的是一段时间的全部记录，和列表的 50 条分开取 */
+  private async charts(ctx: PluginUserContext): Promise<PluginChart[]> {
+    const fields = this.pkg.record?.fields ?? [];
+    const today = dateToCN(ctx.now, ctx.timezone);
+    const from = chartRecordsFrom(fields, today);
+    if (from === null) return [];
+    const records = await this.deps.records.bookFor(ctx.userId, this.id).recent(from, RECIPE_LIMITS.records);
+    return recipeCharts(this.id, fields, records, today, ctx.language);
+  }
+
+  /** 插件页下面的内容：最近的记录（上面放图）、全部内容或一段说明；没选显示什么时是空的 */
   async pageBody(ctx: PluginUserContext): Promise<PluginBlock[]> {
     const { pkg, id, deps } = this;
     if (pkg.page?.show === 'records' && pkg.record) {
@@ -524,7 +535,7 @@ export class RecipeProvider implements PluginProvider {
           ...(example ? { body: t('recipe.page.emptyHint', { example }, ctx.language) } : {}),
         }];
       }
-      return [{
+      return [...await this.charts(ctx), {
         type: 'card_list',
         items: records.map(rec => ({
           title: cutText(formatItems(rec.data, fields, ctx.language), PLUGIN_LIMITS.title),
```

- [ ] **Step 4: 跑测试和静态检查，确认通过**

```bash
cd backend && ./node_modules/.bin/vitest run src/plugins/recipes/recipe.provider.spec.ts src/plugins/recipes/user-plugins.http.spec.ts
npx tsc --noEmit -p tsconfig.build.json && npx oxlint src/plugins src/i18n
```

预期：

```text
Test Files  2 passed (2)
Tests  156 passed (156)
```

类型检查没有输出、退出码 0；lint 不多出警告。

- [ ] **Step 5: 勾上 tasks.md 的 2.1，提交**

```bash
git add backend/src/plugins/recipes/recipe.provider.spec.ts \
  backend/src/plugins/recipes/recipe.provider.ts \
  backend/src/plugins/recipes/user-plugins.http.spec.ts \
  openspec/changes/add-record-charts/tasks.md
git commit -m "趋势图：点开记东西的插件，记录上面有图" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### Task 2.2: 看最近的卡片用图

> **对应 tasks.md 2.2**："看最近"的卡片：有图时只放图和最后一句，天数按问的来；结果加 `note` 写明图已在回复下方、不要逐天复述、不要用文字画图；能画图的插件用新的能力说明。验证：`recipe.provider.spec.ts`、`recipe-manifest.spec.ts` 新增用例——规格「问最近情况时给图」「问得比平时画的久」「没有能画的内容」；问的那几天没记、图里别的日子有数时也给图；结果里原有的每天的数、`thisWeek`、`lastWeek` 不变；中英文能力说明都不超过 200 个字符，英文固定说明不超过 138 个

**Files:**
- Modify: `backend/src/i18n/messages.ts:271`
- Test: `backend/src/plugins/recipes/recipe-manifest.spec.ts:284`
- Modify: `backend/src/plugins/recipes/recipe-manifest.ts:5, 22`
- Modify: `backend/src/plugins/recipes/recipe-texts.ts:35`
- Test: `backend/src/plugins/recipes/recipe.provider.spec.ts:371, 382-391, 401, 424-435`
- Modify: `backend/src/plugins/recipes/recipe.provider.ts:214, 243-245, 275`
- Test: `backend/src/plugins/recipes/user-plugins.http.spec.ts:248`
- Modify: `openspec/changes/add-record-charts/tasks.md`（2.2 打勾）

**Interfaces:**
- Consumes: `recipeCharts`、`chartRecordsFrom`、`chartKind`（1.2、1.3）。
- Produces: `show_recent` 的结果在有图时多 `note: string`，卡片是 `[...图, 文字]`；`RECIPE_TEXTS.capability.show_recent_chart`；文字键 `recipe.recent.chartNote`。

- [ ] **Step 1: 写会失败的测试**

改 `backend/src/plugins/recipes/recipe-manifest.spec.ts`：

```diff
--- a/backend/src/plugins/recipes/recipe-manifest.spec.ts
+++ b/backend/src/plugins/recipes/recipe-manifest.spec.ts
@@ -281,6 +281,24 @@ describe('recipeCapabilityDescription', () => {
     expect(desc.en).toBe("用户说喝了水时: Saves what the user said into this plugin's record book, filling the fields from their words");
   });
 
+  it('"看最近"：能画图的写明会附图、要看走势时也用它；只记文字和选项的照旧', () => {
+    const recent: RecipeAbility = { action: 'show_recent', when: '用户问最近记了什么时' };
+    const describeWith = (...types: Array<'text' | 'number' | 'boolean' | 'choice'>) => recipeCapabilityDescription({
+      ...pkgWith(recent),
+      record: { fields: types.map((type, i) => ({ key: `f${i + 1}`, label: `第${i + 1}项`, type, ...(type === 'choice' ? { options: ['甲', '乙'] } : {}) })) },
+    }, recent);
+    const withChart = {
+      zh: '用户问最近记了什么时：查这个插件记录本里最近几天的记录，回复下方会附一张走势图；用户要看变化、看走势、要图时也用它',
+      en: "用户问最近记了什么时: Looks up this plugin's records from the last few days, with a chart below the reply. Also use it when the user asks for a trend or chart",
+    };
+    expect(describeWith('text', 'number')).toEqual(withChart);
+    expect(describeWith('boolean')).toEqual(withChart);
+    expect(describeWith('text', 'choice')).toEqual({
+      zh: '用户问最近记了什么时：查这个插件记录本里最近几天的记录',
+      en: "用户问最近记了什么时: Looks up this plugin's records from the last few days",
+    });
+  });
+
   it('同时有"建议任务"时，"记一条"写明只存下来、不建任务；别的做法不变', () => {
     const suggest: RecipeAbility = { action: 'suggest_tasks', when: '用户说整理时', prompt: '整理' };
     const inbox = pkgWith(addRecordAbility, suggest);
```

改 `backend/src/plugins/recipes/recipe.provider.spec.ts`：

```diff
--- a/backend/src/plugins/recipes/recipe.provider.spec.ts
+++ b/backend/src/plugins/recipes/recipe.provider.spec.ts
@@ -368,7 +368,7 @@ describe('看最近：数字怎么算', () => {
     const { result, card } = await recentOf(p);
     expect(result.days).toEqual([{ day: '2026-12-22', count: 2, latest: { 体重: 63 } }]);
     expect(result.totals).toBeUndefined();
-    expect(card.blocks[0].items).toEqual([{ title: '12-22', body: '2 条 · 体重 63公斤' }]);
+    expect(card.blocks[0]).toMatchObject({ type: 'chart', kind: 'line', value: '63', points: [{ day: '2026-12-22', value: 63 }] });
   });
 
   it('加起来的给每天合计和这几天的总数；没填这个数字的那天不写它；小数相加不带尾巴', async () => {
@@ -379,16 +379,15 @@ describe('看最近：数字怎么算', () => {
     await book.add('2026-12-21', { f2: '只写了备注' }, pkg.record!.fields, 'zh');
     await book.add('2026-12-22', { f1: 12.9 }, pkg.record!.fields, 'zh');
     await book.add('2026-12-22', { f1: 8.8 }, pkg.record!.fields, 'zh');
-    const { result, card } = await recentOf(p);
+    const { result } = await recentOf(p);
     expect(result.days).toEqual([
       { day: '2026-12-22', count: 2, sums: { 金额: 21.7 } },
       { day: '2026-12-21', count: 1, sums: {} },
     ]);
     expect(result.totals).toEqual({ 金额: 21.7 });
-    expect(card.blocks[0].items.map((i: any) => i.body)).toEqual(['2 条 · 金额 21.7元', '1 条']);
   });
 
-  it('既有加起来的、又有只看最近一次的：卡片按字段顺序写，总数里只有加起来的；当天最后一条没称体重时用上一条的', async () => {
+  it('既有加起来的、又有只看最近一次的：卡片按字段顺序放图，总数里只有加起来的；当天最后一条没称体重时用上一条的', async () => {
     const pkg: RecipePackage = { ...waterPkg, record: { fields: [
       { key: 'f1', label: '体重', type: 'number', unit: '公斤', agg: 'latest' }, { key: 'f2', label: '杯数', type: 'number', unit: '杯' },
     ] } };
@@ -398,7 +397,7 @@ describe('看最近：数字怎么算', () => {
     const { result, card } = await recentOf(p);
     expect(result.days).toEqual([{ day: '2026-12-22', count: 2, sums: { 杯数: 5 }, latest: { 体重: 62.5 } }]);
     expect(result.totals).toEqual({ 杯数: 5 });
-    expect(card.blocks[0].items[0].body).toBe('2 条 · 体重 62.5公斤 · 杯数 5杯');
+    expect(card.blocks.slice(0, 2).map((b: any) => [b.kind, b.title, b.value])).toEqual([['line', '体重', '62.5'], ['bar', '杯数', '5']]);
   });
 
   it('写明从哪天到哪天，另给从周一算起的条数和合计：问"这周"时和每日卡片是同一个算法', async () => {
@@ -421,18 +420,57 @@ describe('看最近：数字怎么算', () => {
     const pkg: RecipePackage = { ...waterPkg, record: { fields: [{ key: 'f1', label: '体重', type: 'number', unit: 'kg' }] } };
     const [p, book] = makeProvider(pkg);
     await book.add('2026-12-23', { f1: 62.5 }, pkg.record!.fields, 'zh');
-    expect((await recentOf(p)).card.blocks[0].items[0].body).toBe('1 条 · 体重 62.5 kg');
     const { card } = await p.capabilities.find(c => c.name === 'add_record')!.invoke(makeCtx(), { f1: 62.5 }) as { card: any };
     expect(card.blocks[0].text).toBe('已记下：体重 62.5 kg');
   });
 
-  it('卡片最多 7 天，最后一句是点"打开插件"看全部', async () => {
+  const more = { type: 'text', text: '点"打开插件"看全部' };
+
+  it('Scenario 问最近情况时给图：和打开插件看到的一样，不逐天列；结果写明图在下面、不用逐天复述', async () => {
+    const [p, book] = makeProvider(waterPkg);
+    for (let d = 10; d <= 23; d++) await book.add(`2026-12-${d}`, { f1: d % 4 }, waterPkg.record!.fields, 'zh');
+    const { result, card } = await recentOf(p);
+    const onPage = (await p.getPage(makeCtx(), 'home')).blocks.find(b => b.type === 'chart');
+    expect(card.blocks).toEqual([onPage, more]);
+    expect(result.note).toBe('走势图已经在回复下方的卡片上，用户看得到。直接回答用户问的，不用逐天复述，也不要用文字画图');
+  });
+
+  it('Scenario 问得比平时画的久：图画到问的那么多天；问得少时照平时画', async () => {
     const [p, book] = makeProvider(waterPkg);
-    for (let d = 10; d <= 23; d++) await book.add(`2026-12-${d}`, { f1: 1 }, waterPkg.record!.fields, 'zh');
+    await book.add('2026-12-01', { f1: 3 }, waterPkg.record!.fields, 'zh');
+    await book.add('2026-12-20', { f1: 5 }, waterPkg.record!.fields, 'zh');
+    expect((await recentOf(p, { days: 23 })).card.blocks[0]).toMatchObject({ from: '2026-12-01', note: '最近 23 天一共 8 杯，记了 2 天' });
+    expect((await recentOf(p, { days: 1 })).card.blocks[0]).toMatchObject({ from: '2026-12-10', note: '最近 14 天一共 5 杯，记了 1 天' });
+  });
+
+  it('问的那几天没记、图里别的日子有数时，也给图，不说这几天没有记录', async () => {
+    const [p, book] = makeProvider(waterPkg);
+    await book.add('2026-12-12', { f1: 5 }, waterPkg.record!.fields, 'zh');
+    const { result, card } = await recentOf(p, { days: 3 });
+    expect(result.days).toEqual([]);
+    expect(card.blocks.map((b: any) => b.type)).toEqual(['chart', 'text']);
+    expect(card.blocks[1]).toEqual(more);
+  });
+
+  it('图多取了一年的记录，也不混进这几天的数里', async () => {
+    const pkg: RecipePackage = { ...waterPkg, record: { fields: [waterPkg.record!.fields[0], { key: 'f2', label: '完成', type: 'boolean' }] } };
+    const [p, book] = makeProvider(pkg);
+    for (const day of ['2026-03-01', '2026-12-10', '2026-12-22']) await book.add(day, { f1: 2, f2: true }, pkg.record!.fields, 'zh');
+    const { result } = await recentOf(p);
+    expect(result).toMatchObject({ totals: { 杯数: 2 }, thisWeek: { count: 1 }, lastWeek: { count: 0 } });
+    expect(result.records).toHaveLength(1);
+  });
+
+  it('Scenario 没有能画的内容：照旧每天一行，最多 7 行，结果不说有图', async () => {
+    const notes: RecipePackage = { ...waterPkg, record: { fields: [{ key: 'f1', label: '内容', type: 'text' }] } };
+    const [p, book] = makeProvider(notes);
+    for (let d = 10; d <= 23; d++) await book.add(`2026-12-${d}`, { f1: '一件事' }, notes.record!.fields, 'zh');
     const { result, card } = await recentOf(p, { days: 31 });
     expect(result.days).toHaveLength(14);
     expect(card.blocks[0].items).toHaveLength(7);
-    expect(card.blocks[1]).toEqual({ type: 'text', text: '点"打开插件"看全部' });
+    expect(card.blocks[0].items[0]).toEqual({ title: '12-23', body: '1 条' });
+    expect(card.blocks[1]).toEqual(more);
+    expect(result).not.toHaveProperty('note');
   });
 });
 
```

改 `backend/src/plugins/recipes/user-plugins.http.spec.ts`：

```diff
--- a/backend/src/plugins/recipes/user-plugins.http.spec.ts
+++ b/backend/src/plugins/recipes/user-plugins.http.spec.ts
@@ -245,7 +245,7 @@ describe.skipIf(!ds)('POST /api/plugins/mine/preview 和 POST /api/plugins/mine
     expect(scenes[0]).not.toHaveProperty('alsoAsk');
     expect((await preview({ ...WATER_DRAFT, daily: undefined, page: undefined })).map(s => s.type)).toEqual(['chat']);
     const onlyRecent = { ...WATER_DRAFT, daily: undefined, page: undefined, abilities: [{ action: 'show_recent', example: '这周喝了多少水' }] };
-    expect(await preview(onlyRecent)).toMatchObject([{ type: 'chat', say: '这周喝了多少水', card: { blocks: [{ type: 'card_list' }, { type: 'text' }] } }]);
+    expect(await preview(onlyRecent)).toMatchObject([{ type: 'chat', say: '这周喝了多少水', card: { blocks: [{ type: 'chart' }, { type: 'text' }] } }]);
   });
 
   it('Scenario 预览不扣点：四类用途各预览一次，不调模型、不扣点，三张表里没有多出数据', async () => {
```

- [ ] **Step 2: 跑测试，确认按预期失败**

```bash
cd backend && ./node_modules/.bin/vitest run src/plugins/recipes/recipe.provider.spec.ts src/plugins/recipes/recipe-manifest.spec.ts src/plugins/recipes/user-plugins.http.spec.ts src/plugins/recipes/recipe-package.spec.ts
```

预期失败：

```text
× "看最近"：能画图的写明会附图、要看走势时也用它；只记文字和选项的照旧
× Scenario 只看最近一次的数字不加起来：给当天最后一次，也没有总数
× 既有加起来的、又有只看最近一次的：卡片按字段顺序放图，总数里只有加起来的；当天最后一条没称体重时用上一条的
× Scenario 问最近情况时给图：和打开插件看到的一样，不逐天列；结果写明图在下面、不用逐天复述
× Scenario 问得比平时画的久：图画到问的那么多天；问得少时照平时画
× 问的那几天没记、图里别的日子有数时，也给图，不说这几天没有记录
× 混着搭的也能预览：没有的场合不出现；没有例句的那项不编一句话
AssertionError: expected { …(2) } to deeply equal { …(2) }
AssertionError: expected { type: 'card_list', …(1) } to match object { type: 'chart', kind: 'line', …(2) }
AssertionError: expected [ Array(2) ] to deeply equal [ [ 'line', '体重', '62.5' ], …(1) ]
AssertionError: expected [ { type: 'card_list', …(1) }, …(1) ] to deeply equal [ { type: 'chart', …(9) }, …(1) ]
Test Files  3 failed | 1 passed (4)
Tests  7 failed | 294 passed (301)
```

- [ ] **Step 3: 写实现**

改 `backend/src/i18n/messages.ts`：

```diff
--- a/backend/src/i18n/messages.ts
+++ b/backend/src/i18n/messages.ts
@@ -268,6 +268,11 @@ export const MESSAGES = {
   'recipe.recent.day': { zh: '{count} 条', en: '{count} entries' },
   'recipe.recent.more': { zh: '点"打开插件"看全部', en: 'Tap "Open plugin" to see them all' },
   'recipe.recent.none': { zh: '这几天没有记录', en: 'No records in these days' },
+  // 只给秘书看：它看不到卡片
+  'recipe.recent.chartNote': {
+    zh: '走势图已经在回复下方的卡片上，用户看得到。直接回答用户问的，不用逐天复述，也不要用文字画图',
+    en: "The chart is already on the card below your reply and the user can see it. Just answer what they asked; don't list the days one by one or draw a chart in text",
+  },
   'recipe.ask.note': {
     zh: '全文已经在回复下方的卡片上，用户看得到。你只回一句话（比如"写好了"），不要重复全文',
     en: 'The full text is already on the card below your reply. Reply with one short sentence such as "Here it is." and don\'t repeat the text',
```

改 `backend/src/plugins/recipes/recipe-manifest.ts`：

```diff
--- a/backend/src/plugins/recipes/recipe-manifest.ts
+++ b/backend/src/plugins/recipes/recipe-manifest.ts
@@ -2,6 +2,7 @@
 import type { Language } from '../../i18n/language';
 import type { PluginManifest, Localized } from '../plugin.types';
 import type { RecipePackage, RecipeAbility } from './recipe-package';
+import { chartKind } from './recipe-chart';
 import { RECIPE_TEXTS } from './recipe-texts';
 
 /** 能力名：做法名，同一做法第二、三次加 _2、_3 */
@@ -19,7 +20,9 @@ export function recipeCapabilityNames(pkg: RecipePackage): string[] {
 export function recipeCapabilityDescription(pkg: RecipePackage, ability: RecipeAbility): Localized {
   const saveOnly = ability.action === 'add_record' && pkg.abilities.some(a => a.action === 'suggest_tasks');
   const withStored = ability.action === 'suggest_tasks' && !!ability.recentDays;
-  const cap = RECIPE_TEXTS.capability[saveOnly ? 'add_record_save_only' : withStored ? 'suggest_tasks_stored' : ability.action];
+  const withChart = ability.action === 'show_recent' && !!pkg.record?.fields.some(f => chartKind(f) !== null);
+  const cap = RECIPE_TEXTS.capability[
+    saveOnly ? 'add_record_save_only' : withStored ? 'suggest_tasks_stored' : withChart ? 'show_recent_chart' : ability.action];
   return {
     zh: `${ability.when}：${cap.zh}`,
     en: `${ability.when}: ${cap.en}`,
```

改 `backend/src/plugins/recipes/recipe-texts.ts`：

```diff
--- a/backend/src/plugins/recipes/recipe-texts.ts
+++ b/backend/src/plugins/recipes/recipe-texts.ts
@@ -32,6 +32,8 @@ export const RECIPE_TEXTS = {
     // 插件还能"建议任务"时用这一条：用户说"周五前交报销单"是先存着，不是要秘书现在就排进日程
     add_record_save_only: { zh: '把用户说的记进这个插件的记录本，字段按用户的话填；这时只存下来，不要建任务', en: "Saves what the user said into this plugin's record book, filling its fields. Only save it here; don't create a task" },
     show_recent:          { zh: '查这个插件记录本里最近几天的记录', en: "Looks up this plugin's records from the last few days" },
+    // 有能画图的字段时用这一条：用户说"画个图""看看走势"也该用它，不是让秘书自己拿文字画
+    show_recent_chart:    { zh: '查这个插件记录本里最近几天的记录，回复下方会附一张走势图；用户要看变化、看走势、要图时也用它', en: "Looks up this plugin's records from the last few days, with a chart below the reply. Also use it when the user asks for a trend or chart" },
     ask_model:            { zh: '把用户的原话或你整理的材料交给这个插件，它按自己的提示词写一段', en: "Passes the user's words or material you prepared to this plugin, which writes a reply from its own prompt" },
     suggest_tasks:        { zh: '把材料交给这个插件，它给出建议任务；拿到后逐条问用户，同意后再用 create_task 建', en: 'Passes material to this plugin, which suggests tasks; ask the user about each one and create only the agreed ones with create_task' },
     // 带着存着的内容一起整理时用这一条：不说会自动带上，秘书会先列一遍、再当材料交进来，同一件事就成了两条
```

改 `backend/src/plugins/recipes/recipe.provider.ts`：

```diff
--- a/backend/src/plugins/recipes/recipe.provider.ts
+++ b/backend/src/plugins/recipes/recipe.provider.ts
@@ -211,7 +211,9 @@ export class RecipeProvider implements PluginProvider {
             // "这周""上周"从周一算起，和每日汇总一样：最近 7 天跨着两周，秘书拿它答哪一周都不对
             const monday = mondayOf(today);
             const lastMonday = subDays(monday, 7);
-            const all = await book.recent(fromDay < lastMonday ? fromDay : lastMonday, RECIPE_LIMITS.records);
+            // 图可能要看得更早，一次取够
+            const starts = [fromDay, lastMonday, chartRecordsFrom(pkg.record!.fields, today, days) ?? fromDay];
+            const all = await book.recent(starts.sort()[0], RECIPE_LIMITS.records);
             const records = all.filter(r => r.day >= fromDay);
             const numberFields = pkg.record!.fields.filter(f => f.type === 'number');
             const sumFields = numberFields.filter(f => f.agg !== 'latest');
@@ -240,9 +242,12 @@ export class RecipeProvider implements PluginProvider {
               values: dataToLabels(r.data, pkg.record!.fields),
             }));
 
-            // Build card
+            // 有图就不再逐天列：点图上的某一天就看得到那天的数
+            const charts = recipeCharts(id, pkg.record!.fields, all, today, ctx.language, days);
             let card: PluginChatCard | undefined;
-            if (daysArr.length === 0) {
+            if (charts.length > 0) {
+              card = validateChatCard({ blocks: [...charts, { type: 'text', text: t('recipe.recent.more', {}, ctx.language) }] });
+            } else if (daysArr.length === 0) {
               card = validateChatCard({
                 blocks: [{ type: 'text', text: t('recipe.recent.none', {}, ctx.language) }],
               });
@@ -272,6 +277,7 @@ export class RecipeProvider implements PluginProvider {
                 thisWeek: weekOf(monday, today),
                 lastWeek: weekOf(lastMonday, subDays(monday, 1)),
                 records: recordsOut,
+                ...(charts.length > 0 ? { note: t('recipe.recent.chartNote', {}, ctx.language) } : {}),
               },
               card,
             };
```

- [ ] **Step 4: 跑测试和静态检查，确认通过**

```bash
cd backend && ./node_modules/.bin/vitest run src/plugins/recipes/recipe.provider.spec.ts src/plugins/recipes/recipe-manifest.spec.ts src/plugins/recipes/user-plugins.http.spec.ts src/plugins/recipes/recipe-package.spec.ts
npx tsc --noEmit -p tsconfig.build.json && npx oxlint src/plugins src/i18n
```

预期：

```text
Test Files  4 passed (4)
Tests  301 passed (301)
```

类型检查没有输出、退出码 0；lint 不多出警告。

- [ ] **Step 5: 勾上 tasks.md 的 2.2，提交**

```bash
git add backend/src/i18n/messages.ts \
  backend/src/plugins/recipes/recipe-manifest.spec.ts \
  backend/src/plugins/recipes/recipe-manifest.ts \
  backend/src/plugins/recipes/recipe-texts.ts \
  backend/src/plugins/recipes/recipe.provider.spec.ts \
  backend/src/plugins/recipes/recipe.provider.ts \
  backend/src/plugins/recipes/user-plugins.http.spec.ts \
  openspec/changes/add-record-charts/tasks.md
git commit -m "趋势图：在聊天里问最近情况，卡片里给图，不再逐天列" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### Task 2.3: 删除确认放在点的那一条下面

> **对应 tasks.md 2.3**：删除确认挪到点的那一条下面：把列表在那一条后面断开，图和别的记录留在原处；那一条已经不在列表里时放在列表最前面；插件已经改成不列记录的，照新的样子显示；点一条时图不多算一遍。验证：`recipe.provider.spec.ts` 新增用例——规格「点很靠下的一条」（第 30 条）、点第一条、点最后一条、点第 51 条；积木顺序对照 design.md 线框 [F1] 编号 5；确认删除和取消照旧

**Files:**
- Test: `backend/src/plugins/recipes/recipe.provider.spec.ts:1226-1227, 1239`
- Modify: `backend/src/plugins/recipes/recipe.provider.ts:567-580, 597-600, 614`
- Modify: `openspec/changes/add-record-charts/tasks.md`（2.3 打勾）

**Interfaces:**
- Consumes: `pageBody`（2.1）；列表里每一项的 `action.payload.recordId`（现有）。
- Produces: `pick_record` 返回的页面顺序是 简介、图、前半段列表、`notice`、`buttons`、后半段列表；`handleAction` 只在用到时才拼平时那一页；插件已经改成不列记录的，返回平时那一页。App 里滚到看得见在 3.4。

- [ ] **Step 1: 写会失败的测试**

改 `backend/src/plugins/recipes/recipe.provider.spec.ts`：

```diff
--- a/backend/src/plugins/recipes/recipe.provider.spec.ts
+++ b/backend/src/plugins/recipes/recipe.provider.spec.ts
@@ -1223,8 +1223,8 @@ describe('Scenario: 删除一条记录要确认', () => {
     expect(hasNotice).toBe(true);
     expect(hasButtons).toBe(true);
 
-    // 确认块插在简介和"你可以说"后面，下面仍是记录列表
-    expect(page.blocks.map((b: any) => b.type)).toEqual(['text', 'text', 'notice', 'buttons', 'chart', 'card_list']);
+    // 确认在点的那一条下面，图和别的记录留在原处
+    expect(page.blocks.map((b: any) => b.type)).toEqual(['text', 'text', 'chart', 'card_list', 'notice', 'buttons']);
     expect(page.blocks[0]).toEqual({ type: 'text', text: waterPkg.intro });
 
     // 按钮包含 delete_record 和 cancel 动作
@@ -1236,6 +1236,52 @@ describe('Scenario: 删除一条记录要确认', () => {
     expect(deleteBtn.action.payload.recordId).toBe(recordId);
   });
 
+  describe('确认出现在点的那一条下面', () => {
+    /** 记 n 天，第 1 条是最新的；点第几条，返回页面上的每一块：列表写成里面的日期 */
+    async function pick(nth: number, n = 60) {
+      const [p, book] = makeProvider(waterPkg);
+      for (let i = n; i >= 1; i--) await book.add(subDays('2026-12-23', i), { f1: i }, waterPkg.record!.fields, 'zh');
+      const recent = vi.spyOn(book, 'recent');
+      const { page } = await p.handleAction(makeCtx(), { action: 'pick_record', payload: { recordId: book.records[nth - 1].id } });
+      const blocks = validatePage(page).blocks;
+      return {
+        types: blocks.map(b => b.type), notice: (blocks.find(b => b.type === 'notice') as any).text as string, reads: recent.mock.calls.length,
+        lists: blocks.flatMap(b => (b.type === 'card_list' ? [b.items.map(i => i.meta)] : [])),
+      };
+    }
+    const days = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => subDays('2026-12-23', from + i));
+
+    it('Scenario 点很靠下的一条：点第 30 条，确认在第 30 条和第 31 条之间；图和记录只各取一次', async () => {
+      const { types, notice, lists, reads } = await pick(30);
+      expect(types).toEqual(['text', 'text', 'chart', 'card_list', 'notice', 'buttons', 'card_list']);
+      expect(notice).toBe('删除这条记录？ 杯数 30杯');
+      expect(lists).toEqual([days(1, 30), days(31, 50)]);
+      expect(reads).toBe(2);
+    });
+
+    it('点第一条、点最后一条：不留空的列表', async () => {
+      expect((await pick(1)).lists).toEqual([days(1, 1), days(2, 50)]);
+      const last = await pick(50);
+      expect(last.types).toEqual(['text', 'text', 'chart', 'card_list', 'notice', 'buttons']);
+      expect(last.lists).toEqual([days(1, 50)]);
+    });
+
+    it('点的那条已经不在列表里了（别的手机又记了很多）：确认放在列表最前面', async () => {
+      const { types, notice, lists } = await pick(51);
+      expect(types).toEqual(['text', 'text', 'chart', 'notice', 'buttons', 'card_list']);
+      expect(notice).toBe('删除这条记录？ 杯数 51杯');
+      expect(lists).toEqual([days(1, 50)]);
+    });
+
+    it('插件在别的手机上改成不列记录了：照新的样子显示，不问要不要删', async () => {
+      const pool = Array.from({ length: 60 }, (_, i) => `第 ${i + 1} 句`);
+      const [p, book] = makeProvider({ ...waterPkg, daily: { source: 'pool', pool, order: 'sequential' }, page: { show: 'pool' } });
+      const { id } = await book.add('2026-12-22', { f1: 6 }, waterPkg.record!.fields, 'zh');
+      const { page } = await p.handleAction(makeCtx(), { action: 'pick_record', payload: { recordId: id } });
+      expect(page).toEqual(await p.getPage(makeCtx(), 'home'));
+    });
+  });
+
   it('delete_record → 记录被删除，返回正常页面和 toast', async () => {
     const [p, book] = makeProvider(waterPkg);
     const ctx = makeCtx();
```

- [ ] **Step 2: 跑测试，确认按预期失败**

```bash
cd backend && ./node_modules/.bin/vitest run src/plugins/recipes/recipe.provider.spec.ts src/plugins/recipes/recipes.framework.http.spec.ts
```

预期失败：

```text
× pick_record → 页面含确认提示和删除/取消按钮，通过 validatePage
× Scenario 点很靠下的一条：点第 30 条，确认在第 30 条和第 31 条之间；图和记录只各取一次
× 点第一条、点最后一条：不留空的列表
× 点的那条已经不在列表里了（别的手机又记了很多）：确认放在列表最前面
× 插件在别的手机上改成不列记录了：照新的样子显示，不问要不要删
AssertionError: expected [ 'text', 'text', 'notice', …(3) ] to deeply equal [ 'text', 'text', 'chart', …(3) ]
AssertionError: expected [ 'text', 'text', 'notice', …(3) ] to deeply equal [ 'text', 'text', 'chart', …(4) ]
AssertionError: expected [ [ '2026-12-22', …(49) ] ] to deeply equal [ [ '2026-12-22' ], …(1) ]
AssertionError: expected { title: '喝水打卡', …(1) } to deeply equal { title: '喝水打卡', …(1) }
Test Files  1 failed | 1 passed (2)
Tests  5 failed | 119 passed (124)
```

- [ ] **Step 3: 写实现**

改 `backend/src/plugins/recipes/recipe.provider.ts`：

```diff
--- a/backend/src/plugins/recipes/recipe.provider.ts
+++ b/backend/src/plugins/recipes/recipe.provider.ts
@@ -564,20 +564,17 @@ export class RecipeProvider implements PluginProvider {
 
   async handleAction(ctx: PluginUserContext, req: PluginActionRequest): Promise<PluginActionResult> {
     const { pkg, id, deps } = this;
-    const normalPage = await this.getPage(ctx, 'home');
 
     if (req.action === 'pick_record') {
       const recordId = req.payload?.['recordId'] as string | undefined;
       const book: RecipeRecordBook = deps.records.bookFor(ctx.userId, id);
       const record = recordId ? await book.get(recordId) : null;
-      if (!record) return validateActionResult({ page: normalPage });
-      if (!pkg.record) return validateActionResult({ page: normalPage });
+      // 这条已经不在了，或者插件改成不列记录了：照现在的样子显示，不问要不要删
+      if (!record || !pkg.record || pkg.page?.show !== 'records') return validateActionResult({ page: await this.getPage(ctx, 'home') });
 
       const items = formatItems(record.data, pkg.record.fields, ctx.language);
       const confirmText = `${t('recipe.page.deleteConfirm', {}, ctx.language)} ${items}`;
-      // 确认块插在开头那几行后面，下面照旧是记录列表
       const confirmBlocks: PluginBlock[] = [
-        ...this.pageHead(ctx.language),
         { type: 'notice', tone: 'warning', text: confirmText },
         {
           type: 'buttons',
@@ -594,10 +591,16 @@ export class RecipeProvider implements PluginProvider {
             },
           ],
         },
-        ...await this.pageBody(ctx),
       ];
+      // 确认放在点的那一条下面：把列表在它后面断开，往下翻了很远再点也看得到。它已经不在列表里时放在列表最前面
+      const body = (await this.pageBody(ctx)).flatMap((block): PluginBlock[] => {
+        if (block.type !== 'card_list') return [block];
+        const after = block.items.findIndex(item => item.action?.payload?.['recordId'] === record.id) + 1;
+        const listOf = (part: typeof block.items): PluginBlock[] => (part.length > 0 ? [{ ...block, items: part }] : []);
+        return [...listOf(block.items.slice(0, after)), ...confirmBlocks, ...listOf(block.items.slice(after))];
+      });
       return validateActionResult({
-        page: validatePage({ title: pkg.name, blocks: confirmBlocks }),
+        page: validatePage({ title: pkg.name, blocks: [...this.pageHead(ctx.language), ...body] }),
       });
     }
 
@@ -611,7 +614,7 @@ export class RecipeProvider implements PluginProvider {
       });
     }
 
-    return validateActionResult({ page: normalPage });
+    return validateActionResult({ page: await this.getPage(ctx, 'home') });
   }
 
   async onUninstall(userId: string, manager: EntityManager): Promise<void> {
```

- [ ] **Step 4: 跑测试和静态检查，确认通过**

```bash
cd backend && ./node_modules/.bin/vitest run src/plugins/recipes/recipe.provider.spec.ts src/plugins/recipes/recipes.framework.http.spec.ts
npx tsc --noEmit -p tsconfig.build.json && npx oxlint src/plugins src/i18n
```

预期：

```text
Test Files  2 passed (2)
Tests  124 passed (124)
```

类型检查没有输出、退出码 0；lint 不多出警告。

- [ ] **Step 5: 勾上 tasks.md 的 2.3，提交**

```bash
git add backend/src/plugins/recipes/recipe.provider.spec.ts \
  backend/src/plugins/recipes/recipe.provider.ts \
  openspec/changes/add-record-charts/tasks.md
git commit -m "趋势图：删除确认出现在点的那一条下面，不用往回翻" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### Task 2.4: 最后一步的示例看得出图的样子

> **对应 tasks.md 2.4**：最后一步的示例：往前两周左右、有高有低、空两三天，从用户那句话里的数推出来；每日卡片用同一批；插件页那一块只列最近 3 条。验证：`vitest run src/plugins/recipes/user-plugins.http.spec.ts` 通过——规格 `plugin/builder`「最后一步也有图」「示例和说的话对得上」「预览不扣点」；体重的示例和那句话里的数最多差最后一位的 3 个（62.5 时在 1% 以内）；只记文字的插件和收集箱的预览不变

**Files:**
- Modify: `backend/src/plugins/recipes/recipe-preview.ts:9-13, 27, 65-74, 107-109`
- Test: `backend/src/plugins/recipes/recipe-sample.spec.ts:1-2, 87`
- Modify: `backend/src/plugins/recipes/recipe-sample.ts:5, 136`
- Test: `backend/src/plugins/recipes/user-plugins.http.spec.ts:121-146`
- Modify: `openspec/changes/add-record-charts/tasks.md`（2.4 打勾）

**Interfaces:**
- Consumes: `pageBody`（2.1）、`chartKind`（1.2）、`round6`（1.2）、现有的 `sampleValues`。
- Produces: `samplesBefore(fields, sample): Array<Record<string, unknown> | null>`（从昨天往前 13 天，没记的是 null）；预览的 `page` 场合里图在前、记录最多 3 条。Task 3.5 的夹具就是它返回的内容。

- [ ] **Step 1: 写会失败的测试**

改 `backend/src/plugins/recipes/recipe-sample.spec.ts`：

```diff
--- a/backend/src/plugins/recipes/recipe-sample.spec.ts
+++ b/backend/src/plugins/recipes/recipe-sample.spec.ts
@@ -1,5 +1,5 @@
 import { describe, expect, it } from 'vitest';
-import { sampleValues } from './recipe-sample';
+import { sampleValues, samplesBefore } from './recipe-sample';
 import type { RecipeField } from './recipe-package';
 
 const cups: RecipeField = { key: 'f1', label: '杯数', type: 'number', unit: '杯' };
@@ -84,3 +84,25 @@ describe('sampleValues：示例从例句里取', () => {
     expect(sampleValues(note, '8:30 开会', '示例')).toEqual({ f1: '示例' });
   });
 });
+
+describe('前两周的示例：看得出图的样子', () => {
+  const valuesOf = (field: Partial<RecipeField>, value: unknown) =>
+    samplesBefore([{ key: 'f1', label: '项', type: 'number', ...field } as RecipeField], { f1: value }).map(day => day?.f1);
+
+  it('从昨天往前 13 天，空两天；要加起来的是那句话里的数的一到四倍', () => {
+    expect(valuesOf({}, 2)).toEqual([6, 4, 8, 4, undefined, 6, 6, 4, 8, undefined, 6, 6, 4]);
+    expect(valuesOf({}, 0.1)[2]).toBe(0.4);
+  });
+
+  it('只看最近一次的按那句话里最后一位慢慢变：62.5 差零点几，130 不会冒出小数', () => {
+    expect(valuesOf({ agg: 'latest' }, 62.5)).toEqual([62.5, 62.6, 62.6, 62.5, undefined, 62.7, 62.6, 62.7, 62.8, undefined, 62.7, 62.8, 62.8]);
+    expect(Math.max(...valuesOf({ agg: 'latest' }, 62.5).filter((v): v is number => v !== undefined))).toBeLessThan(62.5 * 1.01);
+    expect(valuesOf({ agg: 'latest' }, 130).slice(0, 4)).toEqual([130, 131, 131, 130]);
+  });
+
+  it('是/否、文字、选项照那句话里的；那句话里没有的不写', () => {
+    expect(valuesOf({ type: 'boolean' }, true).filter(v => v === true)).toHaveLength(11);
+    expect(valuesOf({ type: 'text' }, '午饭')[0]).toBe('午饭');
+    expect(samplesBefore([{ key: 'f1', label: '备注', type: 'text' }], {})[0]).toEqual({});
+  });
+});
```

改 `backend/src/plugins/recipes/user-plugins.http.spec.ts`：

```diff
--- a/backend/src/plugins/recipes/user-plugins.http.spec.ts
+++ b/backend/src/plugins/recipes/user-plugins.http.spec.ts
@@ -118,32 +118,51 @@ describe.skipIf(!ds)('POST /api/plugins/mine/preview 和 POST /api/plugins/mine
     beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T02:00:00Z') }); });
     afterEach(() => { vi.useRealTimers(); });
 
-    it('记东西；Scenario 示例和说的话对得上：说两杯，卡片上就是 2 杯', async () => {
+    it('记东西；Scenario 示例和说的话对得上：说两杯，卡片上就是 2 杯；Scenario 最后一步也有图：昨天那根和每日卡片一样', async () => {
       await startAllowingA();
       expect(await preview(exampleDraft('log', 'water'))).toEqual([
         {
           type: 'chat', say: '刚喝了两杯水', reply: '记好了', ai: false, alsoAsk: '这周喝了多少水',
           card: { title: '喝水记录', blocks: [text('已记下：杯数 2杯')] },
         },
-        { type: 'daily', ai: false, card: { title: '喝水记录', blocks: [text('昨天 6 杯，这周一共 12 杯')] } },
+        { type: 'daily', ai: false, card: { title: '喝水记录', blocks: [text('昨天 6 杯，这周一共 18 杯')] } },
         { type: 'page', blocks: [
           {
-            type: 'chart', kind: 'bar', value: '4.7', suffix: '杯一天', unit: '杯', note: '最近 14 天一共 14 杯，记了 3 天',
-            from: '2026-12-11', to: '2026-12-24', ticks: [0, 2, 4, 6],
-            points: [{ day: '2026-12-22', value: 6 }, { day: '2026-12-23', value: 6 }, { day: '2026-12-24', value: 2 }],
+            type: 'chart', kind: 'bar', value: '5.3', suffix: '杯一天', unit: '杯', note: '最近 14 天一共 64 杯，记了 12 天',
+            from: '2026-12-11', to: '2026-12-24', ticks: [0, 5, 10],
+            points: [4, 6, 6, 0, 8, 4, 6, 6, 0, 4, 8, 4, 6, 2].flatMap((value, i) => (value ? [{ day: `2026-12-${11 + i}`, value }] : [])),
           },
           { type: 'card_list', items: [
-            { title: '杯数 2杯', meta: '2026-12-24' }, { title: '杯数 6杯', meta: '2026-12-23' }, { title: '杯数 6杯', meta: '2026-12-22' },
+            { title: '杯数 2杯', meta: '2026-12-24' }, { title: '杯数 6杯', meta: '2026-12-23' }, { title: '杯数 4杯', meta: '2026-12-22' },
           ] },
         ] },
       ]);
     });
 
-    it('记东西：体重这类只看最近一次的数，前几天的示例是同一个数，不会冒出 187.5 公斤', async () => {
+    it('记东西：体重这类只看最近一次的数，前几天的示例只差一点点，不会冒出 187.5 公斤', async () => {
       await startAllowingA();
       const [chat, page] = await preview(exampleDraft('log', 'weight'));
       expect(chat.card.blocks).toEqual([text('已记下：体重 62.5公斤')]);
-      expect(page.blocks[1].items.map((i: any) => i.title)).toEqual(['体重 62.5公斤', '体重 62.5公斤', '体重 62.5公斤']);
+      expect(page.blocks[1].items.map((i: any) => i.title)).toEqual(['体重 62.5公斤', '体重 62.5公斤', '体重 62.6公斤']);
+      expect(page.blocks[0]).toMatchObject({ kind: 'line', value: '62.5', note: '12-24，比 12-11 少了 0.3 公斤', ticks: [62.5, 62.6, 62.7, 62.8] });
+    });
+
+    it('记东西：打卡是格子，断过两次；记账只有金额一张图，列表里照样写花在哪', async () => {
+      await startAllowingA();
+      const pageOf = async (id: string) => (await preview(exampleDraft('log', id))).find(s => s.type === 'page')!.blocks;
+      expect((await pageOf('checkin'))[0]).toMatchObject({ kind: 'month', value: '5', suffix: '天连续', note: '最近 5 周做了 12 天' });
+      const [chart, list, ...rest] = await pageOf('spending');
+      expect(rest).toEqual([]);
+      expect(chart).toMatchObject({ kind: 'bar', unit: '元' });
+      expect(chart).not.toHaveProperty('title');
+      expect(list.items.map((i: any) => i.title)).toEqual(['金额 35元，花在哪 吃饭', '金额 105元，花在哪 吃饭', '金额 70元，花在哪 吃饭']);
+    });
+
+    it('只记文字的和以前一样：今天和前两天各一条，没有图', async () => {
+      await startAllowingA();
+      const draft = { ...exampleDraft('log', 'custom'), name: '读书', intro: '读了什么', record: { fields: [{ label: '书名', type: 'text' }] } };
+      const page = (await preview({ ...draft, abilities: [{ action: 'add_record', example: '记一下：活着' }] })).find(s => s.type === 'page')!;
+      expect(page.blocks).toEqual([{ type: 'card_list', items: ['2026-12-24', '2026-12-23', '2026-12-22'].map(meta => ({ title: '活着', meta })) }]);
     });
 
     it('每天给我一条：先是第一条，再是全部内容', async () => {
```

- [ ] **Step 2: 跑测试，确认按预期失败**

```bash
cd backend && ./node_modules/.bin/vitest run src/plugins/recipes/recipe-sample.spec.ts src/plugins/recipes/user-plugins.http.spec.ts
```

预期失败：

```text
× 从昨天往前 13 天，空两天；要加起来的是那句话里的数的一到四倍
× 只看最近一次的按那句话里最后一位慢慢变：62.5 差零点几，130 不会冒出小数
× 是/否、文字、选项照那句话里的；那句话里没有的不写
× 记东西；Scenario 示例和说的话对得上：说两杯，卡片上就是 2 杯；Scenario 最后一步也有图：昨天那根和每日卡片一样
× 记东西：体重这类只看最近一次的数，前几天的示例只差一点点，不会冒出 187.5 公斤
× 记东西：打卡是格子，断过两次；记账只有金额一张图，列表里照样写花在哪
TypeError: samplesBefore is not a function
AssertionError: expected [ { type: 'chat', …(5) }, …(2) ] to deeply equal [ { type: 'chat', …(5) }, …(2) ]
AssertionError: expected [ '体重 62.5公斤', '体重 62.5公斤', …(1) ] to deeply equal [ '体重 62.5公斤', '体重 62.5公斤', …(1) ]
AssertionError: expected { type: 'chart', kind: 'month', …(6) } to match object { kind: 'month', value: '5', …(2) }
Test Files  2 failed (2)
Tests  6 failed | 99 passed (105)
```

- [ ] **Step 3: 写实现**

改 `backend/src/plugins/recipes/recipe-preview.ts`：

```diff
--- a/backend/src/plugins/recipes/recipe-preview.ts
+++ b/backend/src/plugins/recipes/recipe-preview.ts
@@ -6,11 +6,12 @@ import { dateToCN } from '../../common/date.util';
 import { t } from '../../i18n/messages';
 import { validateChatCard, type PluginBlock, type PluginChatCard } from '../plugin-output';
 import type { PluginUserContext } from '../plugin.types';
+import { chartKind } from './recipe-chart';
 import type { RecipeAction, RecipePackage } from './recipe-package';
 import type { RecipeModel } from './recipe-model';
 import type { RecipeRecord, RecipeRecordBook, RecipeRecordsService } from './recipe-records.service';
 import { RecipeProvider } from './recipe.provider';
-import { sampleValues } from './recipe-sample';
+import { sampleValues, samplesBefore } from './recipe-sample';
 import { subDays } from './recipe-stats';
 
 /**
@@ -24,6 +25,9 @@ export type RecipeScene =
   /** 整理成任务的一段对话：秘书列出来、用户同意、建好、从这里拿走 */
   | { type: 'organize'; say?: string; list: string; agree: string; done: string; card?: PluginChatCard };
 
+/** 最后一步里点开插件的那一块，记录只列这么多条 */
+const PAGE_RECORDS = 3;
+
 /** 放在内存里的记录本，只有预览用得到的几样；records 新的在前 */
 function memoryBook(records: RecipeRecord[]): Partial<RecipeRecordBook> {
   return {
@@ -62,16 +66,14 @@ export async function previewScenes(pkg: RecipePackage, ctx: PluginUserContext):
   const sampleOf = (example = '') =>
     sampleValues(fields, example, text(organizes ? 'recipe.scene.firstItem' : 'recipe.preview.sampleText'));
   const sample = sampleOf(saves?.example);
-  // 前几天的示例：要加起来的数多一些，看得出是一天的合计；收集箱换成另一件事
-  const earlier = Object.fromEntries(fields.filter(f => sample[f.key] !== undefined).map(f => {
-    const value = sample[f.key];
-    if (f.type === 'number' && f.agg !== 'latest') return [f.key, Math.round((value as number) * 3e6) / 1e6];
-    return [f.key, organizes && f.type === 'text' ? text('recipe.scene.secondItem') : value];
-  }));
+  // 前几天的示例：能画图的给两周，看得出图的样子；只记文字的给两条；收集箱给一条，换成另一件事
+  const secondItem = Object.fromEntries(fields.filter(f => organizes && f.type === 'text').map(f => [f.key, text('recipe.scene.secondItem')]));
+  const earlier = samplesBefore(fields, sample).slice(0, organizes ? 1 : fields.some(f => chartKind(f) !== null) ? undefined : 2);
   const seed = (n: number, data: Record<string, unknown>): RecipeRecord =>
-    ({ id: `${10 + n}`, day: subDays(today, n), data, createdAt: ctx.now });
+    ({ id: `${100 + n}`, day: subDays(today, n), data, createdAt: ctx.now });
   const book = memoryBook(fields.length === 0 ? [] : [
-    ...(organizes && !saves ? [seed(0, sample)] : []), seed(1, earlier), ...(organizes ? [] : [seed(2, earlier)]),
+    ...(organizes && !saves ? [seed(0, sample)] : []),
+    ...earlier.flatMap((data, i) => (data ? [seed(i + 1, { ...data, ...secondItem })] : [])),
   ]);
 
   const provider = new RecipeProvider('u-preview0', ctx.userId, pkg, {
@@ -104,9 +106,10 @@ export async function previewScenes(pkg: RecipePackage, ctx: PluginUserContext):
   if (daily) scenes.push({ type: 'daily', card: daily, ai: pkg.daily?.source === 'model' });
 
   if (pkg.page) {
-    // 这里只是看样子，去掉"点一条就问要不要删"的动作
+    // 这里只是看样子：去掉"点一条就问要不要删"的动作，记录只列几条，自己写好的内容还是全列
+    const most = pkg.page.show === 'records' ? PAGE_RECORDS : undefined;
     const blocks = (await provider.pageBody(ctx)).map((block): PluginBlock => (block.type === 'card_list'
-      ? { ...block, items: block.items.map(({ action: _action, ...item }) => item) }
+      ? { ...block, items: block.items.slice(0, most).map(({ action: _action, ...item }) => item) }
       : block));
     scenes.push({ type: 'page', blocks });
   }
```

改 `backend/src/plugins/recipes/recipe-sample.ts`：

```diff
--- a/backend/src/plugins/recipes/recipe-sample.ts
+++ b/backend/src/plugins/recipes/recipe-sample.ts
@@ -2,6 +2,7 @@
 // 最后一步"建好以后是这样"里的示例数据：从用户写的那句话里取，说"刚喝了两杯水"，卡片上就是 2 杯。
 // 只求常见的说法对得上，认不出的用默认值；保存以后真的记录由秘书的模型来填，不走这里
 import type { RecipeField } from './recipe-package';
+import { round6 } from './recipe-stats';
 
 const ZH_DIGITS = '零一二三四五六七八九';
 const EN_ONES = [
@@ -133,3 +134,23 @@ export function sampleValues(fields: RecipeField[], say: string, fallbackText: s
     return f === firstText && text !== undefined ? [[f.key, text]] : [];
   }));
 }
+
+/** 前两周每天和那句话里的数差多少，从昨天往前：times 是要加起来的数的几倍，more 是只看最近一次的数多几个最小单位；空的那天没记 */
+const BEFORE: Array<{ times: number; more: number } | null> = [
+  { times: 3, more: 0 }, { times: 2, more: 1 }, { times: 4, more: 1 }, { times: 2, more: 0 }, null,
+  { times: 3, more: 2 }, { times: 3, more: 1 }, { times: 2, more: 2 }, { times: 4, more: 3 }, null,
+  { times: 3, more: 2 }, { times: 3, more: 3 }, { times: 2, more: 3 },
+];
+
+/** 那句话里的数的最后一位是多少：62.5 是 0.1，130 是 1 */
+const lastDigit = (n: number) => 10 ** -(`${n}`.split('.')[1]?.length ?? 0);
+
+/** 前两周每天的示例，从昨天往前，没记的那天是 null。由那句话里的数（sampleValues 的结果）推出来，有高有低，看得出图的样子 */
+export function samplesBefore(fields: RecipeField[], sample: Record<string, unknown>): Array<Record<string, unknown> | null> {
+  return BEFORE.map(day => day && Object.fromEntries(fields.flatMap((f): Array<[string, unknown]> => {
+    const said = sample[f.key];
+    if (said === undefined) return [];
+    if (typeof said !== 'number') return [[f.key, said]];
+    return [[f.key, round6(f.agg === 'latest' ? said + day.more * lastDigit(said) : said * day.times)]];
+  })));
+}
```

- [ ] **Step 4: 跑测试和静态检查，确认通过**

```bash
cd backend && ./node_modules/.bin/vitest run src/plugins/recipes/recipe-sample.spec.ts src/plugins/recipes/user-plugins.http.spec.ts
npx tsc --noEmit -p tsconfig.build.json && npx oxlint src/plugins src/i18n
```

预期：

```text
Test Files  2 passed (2)
Tests  105 passed (105)
```

类型检查没有输出、退出码 0；lint 不多出警告。

- [ ] **Step 5: 勾上 tasks.md 的 2.4，提交**

```bash
git add backend/src/plugins/recipes/recipe-preview.ts \
  backend/src/plugins/recipes/recipe-sample.spec.ts \
  backend/src/plugins/recipes/recipe-sample.ts \
  backend/src/plugins/recipes/user-plugins.http.spec.ts \
  openspec/changes/add-record-charts/tasks.md
git commit -m "趋势图：新建最后一步也有图，示例往前两周、有高有低" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

## 3. App

### Task 3.1: App 认得图

> **对应 tasks.md 3.1**：`models/plugin_page.dart` 认得 `chart`；不认识的 `kind` 按不认识的积木跳过。验证：`cd frontend && flutter test test/plugin_models_test.dart` 新增用例通过——三种图各解析一份；规格 `plugin/page`「不认识的图」；缺了 `title`、`suffix`、`unit` 不报错

**Files:**
- Modify: `frontend/lib/models/plugin_page.dart:82, 114, 173, 194`
- Modify: `frontend/lib/pages/plugins/widgets/plugin_block_view.dart:60`
- Test: `frontend/test/plugin_models_test.dart:183`
- Modify: `openspec/changes/add-record-charts/tasks.md`（3.1 打勾）

**Interfaces:**
- Consumes: Task 1.1 的 JSON 形状。
- Produces: `enum ChartKind { line, bar, month }`；`final class ChartBlock extends PluginBlock`：`kind`、`title?`、`value`、`suffix?`、`unit?`、`note?`、`DateTime from / to`（世界标准时间的零点）、`List<double> ticks`、`Map<DateTime, double> points`、`int days`、`DateTime dayAt(int)`、`String copyText`、`static ChartBlock? tryParse(json)`。`plugin_block_view.dart` 里先画成空的，3.4 接上。

- [ ] **Step 1: 写会失败的测试**

改 `frontend/test/plugin_models_test.dart`：

```diff
--- a/frontend/test/plugin_models_test.dart
+++ b/frontend/test/plugin_models_test.dart
@@ -180,6 +180,39 @@ void main() {
       expect((b as NoticeBlock).warning, isFalse);
     });
 
+    test('chart：折线、柱子、格子都认得，数和文字照服务端给的', () {
+      final line = PluginBlock.fromJson({
+        'type': 'chart', 'kind': 'line', 'title': '体重', 'value': '62.4', 'suffix': '公斤', 'unit': '公斤',
+        'note': '12-24，比 11-26 少了 1.6 公斤', 'from': '2026-11-26', 'to': '2026-12-25', 'ticks': [62, 62.5, 63],
+        'points': [{'day': '2026-11-26', 'value': 64}, {'day': '2026-12-24', 'value': 62.4}],
+      }) as ChartBlock;
+      expect(line.kind, ChartKind.line);
+      expect([line.title, line.value, line.suffix, line.unit, line.note], ['体重', '62.4', '公斤', '公斤', '12-24，比 11-26 少了 1.6 公斤']);
+      expect([line.from, line.to], [DateTime.utc(2026, 11, 26), DateTime.utc(2026, 12, 25)]);
+      expect(line.ticks, [62.0, 62.5, 63.0]);
+      expect(line.points, {DateTime.utc(2026, 11, 26): 64.0, DateTime.utc(2026, 12, 24): 62.4});
+      expect(line.days, 30);
+      expect(line.copyText, '体重\n62.4 公斤\n12-24，比 11-26 少了 1.6 公斤');
+      for (final (name, kind) in [('bar', ChartKind.bar), ('month', ChartKind.month)]) {
+        final chart = PluginBlock.fromJson({'type': 'chart', 'kind': name, 'value': '3', 'from': '2026-12-25', 'to': '2026-12-25', 'points': []});
+        expect((chart as ChartBlock).kind, kind);
+      }
+    });
+
+    test('chart 缺了名字、小字、单位、说明、刻度也不报错，复制时跳过没有的', () {
+      final chart = PluginBlock.fromJson({
+        'type': 'chart', 'kind': 'month', 'value': '3', 'from': '2026-11-23', 'to': '2026-12-25', 'points': [{'day': '2026-12-24', 'value': 1}],
+      }) as ChartBlock;
+      expect([chart.title, chart.suffix, chart.unit, chart.note], everyElement(isNull));
+      expect(chart.ticks, isEmpty);
+      expect(chart.copyText, '3');
+    });
+
+    test('Scenario 不认识的图：以后新加的画法按不认识的积木跳过', () {
+      final chart = PluginBlock.fromJson({'type': 'chart', 'kind': 'radar', 'value': '3', 'from': '2026-12-25', 'to': '2026-12-25', 'points': []});
+      expect(chart, isA<UnsupportedBlock>());
+    });
+
     test('不认识的积木类型：返回 UnsupportedBlock，不抛错', () {
       final b = PluginBlock.fromJson({'type': 'fancy_widget', 'data': 'x'});
       expect(b, isA<UnsupportedBlock>());
```

- [ ] **Step 2: 跑测试，确认按预期失败**

```bash
cd frontend && flutter test test/plugin_models_test.dart test/plugin_block_view_test.dart
```

预期失败：

```text
× loading test/plugin_models_test.dart
test/plugin_models_test.dart:188:13: Error: 'ChartBlock' isn't a type.
test/plugin_models_test.dart:189:25: Error: Undefined name 'ChartKind'.
test/plugin_models_test.dart:196:43: Error: Undefined name 'ChartKind'.
test/plugin_models_test.dart:196:69: Error: Undefined name 'ChartKind'.
```

- [ ] **Step 3: 写实现**

改 `frontend/lib/models/plugin_page.dart`：

```diff
--- a/frontend/lib/models/plugin_page.dart
+++ b/frontend/lib/models/plugin_page.dart
@@ -79,7 +79,7 @@ class PluginButton {
       );
 }
 
-/// 积木：密封类，共八种子类，另有 UnsupportedBlock 兜底
+/// 积木：密封类，共九种子类，另有 UnsupportedBlock 兜底
 sealed class PluginBlock {
   const PluginBlock();
 
@@ -111,6 +111,7 @@ sealed class PluginBlock {
       'notice' => NoticeBlock(
           warning: (json['tone'] as String?) == 'warning',
           text: json['text'] as String? ?? ''),
+      'chart' => ChartBlock.tryParse(json) ?? UnsupportedBlock(type: type),
       _ => UnsupportedBlock(type: type),
     };
   }
@@ -170,6 +171,76 @@ final class NoticeBlock extends PluginBlock {
   const NoticeBlock({required this.warning, required this.text});
 }
 
+enum ChartKind { line, bar, month }
+
+/// 图。大字、说明、刻度和每天的数都是服务端算好的，App 只负责画
+final class ChartBlock extends PluginBlock {
+  final ChartKind kind;
+
+  /// 有几张图时写明是哪一项
+  final String? title;
+
+  /// 图上面的大字，和后面的小字
+  final String value;
+  final String? suffix;
+
+  /// 每天那个数的单位，点到某一天时写在数后面
+  final String? unit;
+  final String? note;
+
+  /// 从哪天画到哪天，都含
+  final DateTime from, to;
+  final List<double> ticks;
+
+  /// 有数的日子；格子里 1 是做了，0 是没做
+  final Map<DateTime, double> points;
+
+  const ChartBlock({
+    required this.kind,
+    this.title,
+    required this.value,
+    this.suffix,
+    this.unit,
+    this.note,
+    required this.from,
+    required this.to,
+    this.ticks = const [],
+    required this.points,
+  });
+
+  /// 不认识的画法返回 null：以后服务端新加一种，旧版 App 跳过它
+  static ChartBlock? tryParse(Map<String, dynamic> json) {
+    final kind = ChartKind.values.asNameMap()[json['kind']];
+    if (kind == null) return null;
+    return ChartBlock(
+      kind: kind,
+      title: json['title'] as String?,
+      value: json['value'] as String,
+      suffix: json['suffix'] as String?,
+      unit: json['unit'] as String?,
+      note: json['note'] as String?,
+      from: _day(json['from']),
+      to: _day(json['to']),
+      ticks: [for (final t in json['ticks'] as List<dynamic>? ?? []) (t as num).toDouble()],
+      points: {
+        for (final p in (json['points'] as List<dynamic>).cast<Map<String, dynamic>>())
+          _day(p['day']): (p['value'] as num).toDouble(),
+      },
+    );
+  }
+
+  /// 只有日期，按世界标准时间存：换算天数时不受夏令时影响
+  static DateTime _day(Object? text) => DateTime.parse('${text}T00:00:00Z');
+
+  int get days => to.difference(from).inDays + 1;
+
+  DateTime dayAt(int index) => from.add(Duration(days: index));
+
+  /// 长按复制：图上面的文字，各占一行
+  String get copyText =>
+      [title, suffix == null ? value : '$value $suffix', note].whereType<String>().join('\n');
+}
+
 /// 未知积木类型：不显示，不报错
 final class UnsupportedBlock extends PluginBlock {
   final String type;
@@ -191,7 +262,7 @@ class PluginPageSpec {
       );
 }
 
-/// 聊天卡片：只含 text、card_list、notice（由渲染层过滤）
+/// 聊天卡片：只含 text、card_list、notice、chart（由渲染层过滤）
 class PluginChatCard {
   final String? title;
   final List<PluginBlock> blocks;
```

改 `frontend/lib/pages/plugins/widgets/plugin_block_view.dart`：

```diff
--- a/frontend/lib/pages/plugins/widgets/plugin_block_view.dart
+++ b/frontend/lib/pages/plugins/widgets/plugin_block_view.dart
@@ -57,7 +57,7 @@ class _PluginBlockView extends ConsumerWidget {
         _InputBlockView(placeholder: placeholder, multiline: multiline, submitLabel: submitLabel, action: action, onAction: onAction, busy: busy),
       EmptyBlock(:final title, :final body) => _EmptyBlockView(title: title, body: body),
       NoticeBlock(:final warning, :final text) => _NoticeBlockView(warning: warning, text: text),
-      UnsupportedBlock() => const SizedBox.shrink(),
+      ChartBlock() || UnsupportedBlock() => const SizedBox.shrink(),
     };
   }
 }
```

- [ ] **Step 4: 跑测试和静态检查，确认通过**

```bash
cd frontend && flutter test test/plugin_models_test.dart test/plugin_block_view_test.dart
dart analyze --no-fatal-warnings lib test
```

预期：

```text
+93: All tests passed!
```

静态检查没有 error 和 warning（info 级别的提示不算）。

- [ ] **Step 5: 勾上 tasks.md 的 3.1，提交**

```bash
git add frontend/lib/models/plugin_page.dart \
  frontend/lib/pages/plugins/widgets/plugin_block_view.dart \
  frontend/test/plugin_models_test.dart \
  openspec/changes/add-record-charts/tasks.md
git commit -m "趋势图：App 认得图这种积木，不认识的画法跳过" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### Task 3.2: 画三种图

> **对应 tasks.md 3.2**：新组件 `pages/plugins/widgets/plugin_chart_view.dart`：大字、小字、说明，折线、柱子、格子，刻度和起止日期；每一天画在哪放在 `chart_layout.dart`。验证：新增 `test/plugin_chart_view_test.dart` 通过——规格「深色下也看得清」（三种图的浅色、深色各画一遍，颜色取自 `context.colors`）；负数的柱子往下画；宽 320 加 2 倍字号不溢出；左边留的宽度跟着最长的刻度走；对照 `mockups/plugin-page.html` 编号 1、2、3 和 design.md 线框 [F1]

**Files:**
- Create: `frontend/lib/pages/plugins/widgets/chart_layout.dart`
- Create: `frontend/lib/pages/plugins/widgets/plugin_chart_view.dart`
- Test（新建）: `frontend/test/plugin_chart_view_test.dart`
- Test（新建）: `frontend/test/support/chart_fixtures.dart`
- Modify: `openspec/changes/add-record-charts/tasks.md`（3.2 打勾）

**Interfaces:**
- Consumes: `ChartBlock`（3.1）；`context.colors`、`AppText`、`AppRadius`。
- Produces: `chart_layout.dart`：`ChartLabels({left, bottom, top})`、`ChartLayout(chart, width, labels)`（`plot`、`size`、`rows`、`yOf`、`pointOf`、`barOf`、`cellOf`，常量 `plotHeight 140`、`maxBar 24`、`maxCell 40`、`cellGap 4`、`dotRadius 4.5`）；`plugin_chart_view.dart`：`PluginChartView({required ChartBlock chart})`（不带外边距）、`chartNumber(double)`；画图区的 key 是 `ValueKey('chart-plot')`。测试示例在 `test/support/chart_fixtures.dart`：`chartOf(json)`、`weightJson`、`waterJson`、`checkinJson`。

- [ ] **Step 1: 写会失败的测试**

新建 `frontend/test/plugin_chart_view_test.dart`：

```dart
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:mysecretary/models/plugin_page.dart';
import 'package:mysecretary/pages/plugins/widgets/chart_layout.dart';
import 'package:mysecretary/pages/plugins/widgets/plugin_chart_view.dart';
import 'package:mysecretary/theme/app_theme.dart';
import 'support/chart_fixtures.dart';
import 'support/l10n_host.dart';

Future<void> pumpChart(WidgetTester tester, ChartBlock chart, {ThemeData? theme, double width = 390, double textScale = 1, Locale locale = testZh}) async {
  tester.view.physicalSize = Size(width, 800);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(testMaterialApp(
    theme: theme ?? AppTheme.light,
    locale: locale,
    home: MediaQuery.withClampedTextScaling(
      minScaleFactor: textScale,
      maxScaleFactor: textScale,
      child: Scaffold(body: SingleChildScrollView(child: Padding(padding: const EdgeInsets.all(16), child: PluginChartView(chart: chart)))),
    ),
  ));
}

final plot = find.byKey(const ValueKey('chart-plot'));

/// 图里真的画了什么
RenderObject painted(WidgetTester tester) => tester.renderObject(find.descendant(of: plot, matching: find.byType(CustomPaint)).first);

void main() {
  group('排在哪里', () {
    const labels = ChartLabels(left: 24, bottom: 20, top: 20);
    ChartLayout layoutOf(Map<String, dynamic> json, [double width = 358]) => ChartLayout(chartOf(json), width, labels);

    test('折线：第一天在最左，最后一天在最右，刻度最高的在上、最低的在下，都不贴边', () {
      final line = layoutOf(weightJson);
      final days = chartOf(weightJson).points;
      final first = line.pointOf(0, days.values.first);
      expect(first.dx, line.plot.left);
      expect(line.pointOf(29, 62).dx, line.plot.right);
      expect(line.pointOf(0, 65).dy, line.plot.top);
      expect(line.pointOf(0, 62).dy, line.plot.bottom);
      expect(line.plot.left, 24);
      expect(358 - line.plot.right, greaterThanOrEqualTo(ChartLayout.dotRadius));
      expect(line.plot.top, greaterThanOrEqualTo(ChartLayout.dotRadius), reason: '最高的那个点也画得全');
      expect(line.size.height, ChartLayout.plotHeight + 20);
    });

    test('柱子：从 0 长出来，正的往上、负的往下；再宽也不超过 24', () {
      final bars = layoutOf({...waterJson, 'ticks': [-5, 0, 5, 10]});
      final zero = bars.barOf(0, 0).top;
      expect(bars.barOf(0, 6).bottom, zero);
      expect(bars.barOf(0, 6).top, lessThan(zero));
      expect(bars.barOf(1, -3).top, zero);
      expect(bars.barOf(1, -3).bottom, greaterThan(zero));
      expect(layoutOf(waterJson, 900).barOf(0, 6).width, closeTo(24, 0.01));
      expect(bars.barOf(13, 6).right, lessThanOrEqualTo(bars.plot.right));
      expect(bars.barOf(0, 6).left - bars.plot.left, closeTo(bars.plot.right - bars.barOf(13, 6).right, 0.01), reason: '每根都在自己那一格中间');
    });

    test('格子：一行一周，从那一周的周一排起；窄屏跟着变小，不超过 40', () {
      final grid = layoutOf(checkinJson);
      expect(grid.rows, 5);
      expect(grid.cellOf(0).topLeft, const Offset(0, 20));
      expect(grid.cellOf(7).topLeft, Offset(0, 20 + grid.cellOf(0).height + ChartLayout.cellGap));
      expect(layoutOf(checkinJson, 600).cellOf(0).width, 40);
      final narrow = layoutOf(checkinJson, 200);
      expect(narrow.cellOf(6).right, closeTo(200, 0.01));
      expect(narrow.size.height, closeTo(narrow.cellOf(34).bottom, 0.01));
    });

    test('格子：起始日不是周一也按星期几排，前面空着', () {
      final grid = layoutOf({...checkinJson, 'from': '2026-11-25'});
      expect(grid.cellOf(0).left, closeTo(2 * (grid.cellOf(0).width + ChartLayout.cellGap), 0.01));
      expect(grid.rows, 5);
    });
  });

  group('画出来', () {
    testWidgets('大字、小字、说明，和第一天、最后一天；只有一张图时没有名字', (tester) async {
      await pumpChart(tester, chartOf(weightJson));
      expect(find.text('62.4', findRichText: true), findsNothing, reason: '大字和小字在同一行文字里');
      expect(find.text('62.4 公斤', findRichText: true), findsOneWidget);
      expect(find.text('12-24，比 11-26 少了 1.6 公斤'), findsOneWidget);
      expect(find.text('11-26'), findsOneWidget);
      expect(find.text('12-25'), findsOneWidget);
      for (final tick in ['62', '63', '64', '65']) {
        expect(find.text(tick), findsOneWidget);
      }
      await pumpChart(tester, chartOf({...weightJson, 'title': '体重', 'note': null}));
      expect(find.text('体重'), findsOneWidget);
    });

    for (final (name, theme, colors) in [('浅色', AppTheme.light, AppColors.light), ('深色', AppTheme.dark, AppColors.dark)]) {
      testWidgets('Scenario 深色下也看得清（$name）：线、柱子、格子和文字都用这一套颜色', (tester) async {
        await pumpChart(tester, chartOf(weightJson), theme: theme);
        expect(
          painted(tester),
          paints
            ..line(color: colors.border)
            ..path(color: colors.primary, strokeWidth: 2, style: PaintingStyle.stroke)
            ..circle(color: colors.primary, radius: ChartLayout.dotRadius),
        );
        expect(tester.widget<Text>(find.text('63')).style!.color, colors.textWeak);
        expect(tester.widget<Text>(find.text('12-24，比 11-26 少了 1.6 公斤')).style!.color, colors.textSecondary);

        await pumpChart(tester, chartOf(waterJson), theme: theme);
        expect(painted(tester), paints..line(color: colors.border)..rrect(color: colors.primary));
        expect(painted(tester), paintsExactlyCountTimes(#drawRRect, 12), reason: '没记的两天空着');

        await pumpChart(tester, chartOf(checkinJson), theme: theme);
        expect(
          painted(tester),
          paints
            ..rrect(color: colors.primary, style: PaintingStyle.fill)
            ..path(color: colors.onPrimary, style: PaintingStyle.stroke)
            ..something((method, args) => method == #drawRRect && (args[1] as Paint).color.toARGB32() == colors.border.toARGB32()),
        );
      });
    }

    testWidgets('格子：上面写星期，做了的打勾，其余的写几号；这周还没到的两天也写几号', (tester) async {
      await pumpChart(tester, chartOf(checkinJson));
      for (final day in ['一', '二', '三', '四', '五', '六', '日']) {
        expect(find.text(day), findsOneWidget);
      }
      final lefts = [for (final day in ['一', '二', '三', '四', '五', '六', '日']) tester.getRect(find.text(day)).left];
      expect(lefts, [...lefts]..sort(), reason: '从周一排到周日');
      expect(painted(tester), paintsExactlyCountTimes(#drawPath, 24), reason: '24 天打勾');
      for (final n in ['23', '25', '26', '27']) {
        expect(find.text(n), findsWidgets, reason: '$n 号');
      }
      expect(find.text('24'), findsNothing, reason: '24 号做了，是勾');
      await pumpChart(tester, chartOf(checkinJson), locale: testEn);
      expect(find.text('M'), findsOneWidget);
    });

    testWidgets('柱子离 0 远的那一头是圆角：正的在上面，负的在下面', (tester) async {
      await pumpChart(tester, chartOf({...waterJson, 'ticks': [-5, 0, 5], 'points': [{'day': '2026-12-12', 'value': 3}, {'day': '2026-12-13', 'value': -3}]}));
      bool rounded(List<dynamic> args, {required bool top}) {
        final bar = args[0] as RRect;
        return (bar.tlRadiusY > 0) == top && (bar.blRadiusY > 0) == !top;
      }
      expect(
        painted(tester),
        paints
          ..something((method, args) => method == #drawRRect && rounded(args, top: true))
          ..something((method, args) => method == #drawRRect && rounded(args, top: false)),
      );
    });

    testWidgets('格子：还没到的日子只有边框；哪天算没到看图的最后一天，不看手机今天几号', (tester) async {
      // 这张图在很久以前：照手机的今天算，就没有还没到的日子了
      await pumpChart(tester, chartOf({...checkinJson, 'from': '2020-11-23', 'to': '2020-12-25', 'points': []}));
      var filled = 0, outlined = 0;
      expect(painted(tester), paints..everything((method, args) {
        if (method == #drawRRect) (args[1] as Paint).style == PaintingStyle.fill ? filled++ : outlined++;
        return true;
      }));
      expect((filled, outlined), (33, 2));
    });

    testWidgets('只有一天有数：画一个点，不画线', (tester) async {
      await pumpChart(tester, chartOf({...weightJson, 'ticks': [61, 62, 63, 64], 'points': [{'day': '2026-12-25', 'value': 62.5}]}));
      expect(painted(tester), paints..circle(radius: ChartLayout.dotRadius));
      expect(painted(tester), paintsExactlyCountTimes(#drawPath, 0));
    });

    testWidgets('最长的刻度也放得下：左边留的宽度跟着它走', (tester) async {
      await pumpChart(tester, chartOf({...waterJson, 'ticks': [0, 50000, 100000]}));
      final label = tester.getRect(find.text('100000'));
      expect(label.left, greaterThanOrEqualTo(tester.getRect(plot).left - 0.01));
      expect(find.text('100000').evaluate().single.size!.height, lessThan(20), reason: '没有折行');
    });

    for (final (name, json) in [('折线', weightJson), ('柱子', waterJson), ('格子', checkinJson)]) {
      testWidgets('$name：宽 320、字放大一倍也不溢出', (tester) async {
        await pumpChart(tester, chartOf({...json, 'title': '体重'}), width: 320, textScale: 2);
        expect(tester.takeException(), isNull);
        expect(tester.getSize(find.byType(PluginChartView)).width, 288);
      });
    }
  });
}
```

新建 `frontend/test/support/chart_fixtures.dart`：

```dart
import 'package:mysecretary/models/plugin_page.dart';

/// 三种图的示例，今天是 2026-12-25 星期五；数和文字照后端 recipe-chart.ts 真的会给的
ChartBlock chartOf(Map<String, dynamic> json) => PluginBlock.fromJson({'type': 'chart', ...json}) as ChartBlock;

const _weights = [
  64.0, 64.1, null, 63.9, 63.7, null, 63.8, 63.5, 63.6, 63.4, null, null, 63.5, 63.2, 63.1, //
  63.3, 63.0, null, 62.9, 63.0, 62.8, 62.7, null, 62.9, 62.6, 62.5, 62.6, null, 62.4, null,
];
const _cups = [6, 5, 7, null, 8, 6, 4, 6, null, 7, 5, 6, 8, 3];

/// 5 周里没做的日子，从 11-23 数起第几天；12-23 记了"否"，最后一天是还没打卡的今天
const _missed = [3, 6, 11, 12, 17, 20, 27, 30, 32];

List<Map<String, dynamic>> pointsFrom(String first, List<num?> values) => [
      for (final (i, v) in values.indexed)
        if (v != null)
          {'day': DateTime.parse('${first}T00:00:00Z').add(Duration(days: i)).toIso8601String().substring(0, 10), 'value': v},
    ];

final weightJson = <String, dynamic>{
  'kind': 'line', 'value': '62.4', 'suffix': '公斤', 'unit': '公斤', 'note': '12-24，比 11-26 少了 1.6 公斤',
  'from': '2026-11-26', 'to': '2026-12-25', 'ticks': [62, 63, 64, 65], 'points': pointsFrom('2026-11-26', _weights),
};

final waterJson = <String, dynamic>{
  'kind': 'bar', 'value': '5.9', 'suffix': '杯一天', 'unit': '杯', 'note': '最近 14 天一共 71 杯，记了 12 天',
  'from': '2026-12-12', 'to': '2026-12-25', 'ticks': [0, 5, 10], 'points': pointsFrom('2026-12-12', _cups),
};

final checkinJson = <String, dynamic>{
  'kind': 'month', 'value': '1', 'suffix': '天连续', 'note': '最近 5 周做了 24 天', 'from': '2026-11-23', 'to': '2026-12-25',
  'points': [
    ...pointsFrom('2026-11-23', [for (var i = 0; i < 33; i++) _missed.contains(i) ? null : 1]),
    {'day': '2026-12-23', 'value': 0},
  ]..sort((a, b) => (a['day'] as String).compareTo(b['day'] as String)),
};
```

- [ ] **Step 2: 跑测试，确认按预期失败**

```bash
cd frontend && flutter test test/plugin_chart_view_test.dart
```

预期失败：

```text
× loading test/plugin_chart_view_test.dart
test/plugin_chart_view_test.dart:5:8: Error: Error when reading 'lib/pages/plugins/widgets/chart_layout.dart': No such file or directory
test/plugin_chart_view_test.dart:6:8: Error: Error when reading 'lib/pages/plugins/widgets/plugin_chart_view.dart': No such file or directory
test/plugin_chart_view_test.dart:21:108: Error: Method not found: 'PluginChartView'.
test/plugin_chart_view_test.dart:33:20: Error: Method not found: 'ChartLabels'.
```

- [ ] **Step 3: 写实现**

新建 `frontend/lib/pages/plugins/widgets/chart_layout.dart`：

```dart
import 'dart:math' as math;
import 'dart:ui';
import '../../../models/plugin_page.dart';

/// 图上文字占的地方，按字号量好：左边的刻度、下面的日期、格子上面的星期
class ChartLabels {
  const ChartLabels({required this.left, required this.bottom, required this.top});

  final double left, bottom, top;
}

/// 图里每一天画在哪。只算位置，不碰颜色和文字，画图、点选、读屏都用它
class ChartLayout {
  ChartLayout(this.chart, double width, this.labels) {
    if (chart.kind == ChartKind.month) {
      final cell = math.min(maxCell, (width - 6 * cellGap) / 7);
      final height = labels.top + rows * (cell + cellGap) - cellGap;
      plot = Rect.fromLTRB(0, labels.top, 7 * (cell + cellGap) - cellGap, height);
      size = Size(width, height);
    } else {
      // 最高的刻度上面、折线最后一个点右边，各留半个点的地方
      plot = Rect.fromLTRB(labels.left, dotRadius, width - (chart.kind == ChartKind.line ? dotRadius : 0), plotHeight);
      size = Size(width, plotHeight + labels.bottom);
    }
  }

  static const plotHeight = 140.0;
  static const maxBar = 24.0;
  static const maxCell = 40.0;
  static const cellGap = 4.0;
  static const dotRadius = 4.5;

  final ChartBlock chart;
  final ChartLabels labels;

  /// 画线、柱子、格子的那一块；[size] 还包括旁边的文字
  late final Rect plot;
  late final Size size;

  /// 第一天是星期几，周一是 0：格子前面空几格
  int get _lead => chart.from.weekday - 1;

  int get rows => ((_lead + chart.days) / 7).ceil();

  double yOf(double value) {
    final (low, high) = (chart.ticks.first, chart.ticks.last);
    return plot.bottom - plot.height * (value - low) / (high - low);
  }

  double get _slot => plot.width / (chart.kind == ChartKind.line ? math.max(1, chart.days - 1) : chart.days);

  /// 折线上第 [index] 天（从 0 起）的点
  Offset pointOf(int index, double value) => Offset(plot.left + _slot * index, yOf(value));

  /// 柱子：从 0 长到这个数，负数往下
  Rect barOf(int index, double value) {
    final width = math.min(maxBar, _slot * 0.68);
    final left = plot.left + _slot * index + (_slot - width) / 2;
    final (a, b) = (yOf(0), yOf(value));
    return Rect.fromLTRB(left, math.min(a, b), left + width, math.max(a, b));
  }

  /// 格子：一行一周；最后一周还没到的日子也有位置
  Rect cellOf(int index) {
    final step = (plot.width + cellGap) / 7;
    final at = _lead + index;
    return Rect.fromLTWH(plot.left + at % 7 * step, plot.top + at ~/ 7 * step, step - cellGap, step - cellGap);
  }
}
```

新建 `frontend/lib/pages/plugins/widgets/plugin_chart_view.dart`：

```dart
import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:intl/intl.dart' show DateFormat;
import '../../../models/plugin_page.dart';
import '../../../theme/app_theme.dart';
import 'chart_layout.dart';

/// 记过的内容画成的图：大字、小字和说明在上，折线、柱子或格子在下。
/// 插件页、聊天卡片、新建最后一步共用，外边距由用的地方给
class PluginChartView extends StatelessWidget {
  const PluginChartView({super.key, required this.chart});

  final ChartBlock chart;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final small = AppText.caption.copyWith(color: c.textSecondary);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (chart.title != null) Text(chart.title!, style: AppText.captionStrong.copyWith(color: c.textSecondary)),
        Text.rich(TextSpan(
          text: chart.value,
          style: AppText.title.copyWith(color: c.textPrimary),
          children: [if (chart.suffix != null) TextSpan(text: ' ${chart.suffix}', style: small)],
        )),
        if (chart.note != null) Text(chart.note!, style: small),
        const SizedBox(height: 8),
        LayoutBuilder(builder: (context, box) => _Plot(chart: chart, width: box.maxWidth)),
      ],
    );
  }
}

/// 刻度和每天的数怎么写：整数不带 .0
String chartNumber(double n) => n == n.roundToDouble() ? n.toStringAsFixed(0) : '$n';

String _monthDay(DateTime day) => DateFormat('MM-dd').format(day);

class _Plot extends StatelessWidget {
  const _Plot({required this.chart, required this.width});

  final ChartBlock chart;
  final double width;

  @override
  Widget build(BuildContext context) {
    final c = context.colors;
    final scaler = MediaQuery.textScalerOf(context);
    // 和 Text 一样并上外面的样式：量出来的宽度才包括主题里的字间距
    final style = DefaultTextStyle.of(context).style.merge(AppText.micro.copyWith(color: c.textWeak));
    Size measure(String text) => (TextPainter(
          text: TextSpan(text: text, style: style),
          textDirection: TextDirection.ltr,
          textScaler: scaler,
        )..layout())
            .size;
    final isMonth = chart.kind == ChartKind.month;
    final line = measure('0').height;
    final layout = ChartLayout(chart, width, ChartLabels(
      left: isMonth ? 0 : chart.ticks.map((t) => measure(chartNumber(t)).width).fold(0.0, math.max) + 6,
      bottom: line + 4,
      top: line + 4,
    ));
    Widget label(String text, {TextStyle? as}) => Text(text, maxLines: 1, softWrap: false, style: as ?? style);

    return SizedBox.fromSize(
      key: const ValueKey('chart-plot'),
      size: layout.size,
      child: Stack(
        clipBehavior: Clip.none,
        children: [
          CustomPaint(size: layout.size, painter: _ChartPainter(layout, c)),
          if (isMonth) ...[
            for (final (i, name) in _weekdays(context).indexed)
              Positioned.fromRect(
                rect: Rect.fromLTWH(layout.cellOf(0).width * i + ChartLayout.cellGap * i, 0, layout.cellOf(0).width, line),
                child: Center(child: label(name)),
              ),
            for (var i = 0; i < layout.rows * 7 - (chart.from.weekday - 1); i++)
              if (chart.points[chart.dayAt(i)] != 1)
                Positioned.fromRect(
                  rect: layout.cellOf(i),
                  child: Center(
                    child: FittedBox(fit: BoxFit.scaleDown, child: label('${chart.dayAt(i).day}', as: style.copyWith(color: c.textSecondary))),
                  ),
                ),
          ] else ...[
            for (final t in chart.ticks)
              Positioned(
                right: width - layout.plot.left + 6,
                top: layout.yOf(t) - line / 2,
                child: label(chartNumber(t)),
              ),
            Positioned(left: layout.plot.left, bottom: 0, child: label(_monthDay(chart.from))),
            Positioned(right: 0, bottom: 0, child: label(_monthDay(chart.to))),
          ],
        ],
      ),
    );
  }

  /// 一周从周一排起；intl 里的星期从周日开始
  List<String> _weekdays(BuildContext context) {
    final names = DateFormat.E(Localizations.localeOf(context).toString()).dateSymbols.STANDALONENARROWWEEKDAYS;
    return [...names.skip(1), names.first];
  }
}

class _ChartPainter extends CustomPainter {
  _ChartPainter(this.layout, this.colors);

  final ChartLayout layout;
  final AppColors colors;

  @override
  void paint(Canvas canvas, Size size) {
    final chart = layout.chart;
    final days = [for (final MapEntry(key: day, :value) in chart.points.entries) (day.difference(chart.from).inDays, value)];
    if (chart.kind == ChartKind.month) return _paintCells(canvas);
    final grid = Paint()..color = colors.border;
    for (final t in chart.ticks) {
      canvas.drawLine(Offset(layout.plot.left, layout.yOf(t)), Offset(size.width, layout.yOf(t)), grid);
    }
    if (chart.kind == ChartKind.bar) {
      final fill = Paint()..color = colors.primary;
      for (final (i, value) in days) {
        final bar = layout.barOf(i, value);
        // 只有离 0 远的那一头是圆角
        const round = Radius.circular(4);
        canvas.drawRRect(
          value < 0
              ? RRect.fromRectAndCorners(bar, bottomLeft: round, bottomRight: round)
              : RRect.fromRectAndCorners(bar, topLeft: round, topRight: round),
          fill,
        );
      }
      return;
    }
    if (days.isEmpty) return;
    final points = [for (final (i, value) in days) layout.pointOf(i, value)];
    if (points.length > 1) {
      canvas.drawPath(
        Path()..addPolygon(points, false),
        Paint()
          ..color = colors.primary
          ..style = PaintingStyle.stroke
          ..strokeWidth = 2
          ..strokeCap = StrokeCap.round
          ..strokeJoin = StrokeJoin.round,
      );
    }
    canvas.drawCircle(points.last, ChartLayout.dotRadius, Paint()..color = colors.primary);
  }

  void _paintCells(Canvas canvas) {
    final chart = layout.chart;
    for (var i = 0; i < layout.rows * 7 - (chart.from.weekday - 1); i++) {
      final cell = layout.cellOf(i);
      final box = RRect.fromRectAndRadius(cell, const Radius.circular(AppRadius.smValue));
      // 哪天算还没到看图上的最后一天，不看手机今天几号：聊天里的图过几天再看，还是当时的样子
      if (i >= chart.days) {
        canvas.drawRRect(box.deflate(0.5), Paint()..color = colors.border..style = PaintingStyle.stroke);
        continue;
      }
      final done = chart.points[chart.dayAt(i)] == 1;
      canvas.drawRRect(box, Paint()..color = done ? colors.primary : colors.border);
      if (!done) continue;
      final s = cell.width;
      canvas.drawPath(
        Path()
          ..moveTo(cell.left + s * 0.3, cell.top + s * 0.52)
          ..lineTo(cell.left + s * 0.45, cell.top + s * 0.67)
          ..lineTo(cell.left + s * 0.7, cell.top + s * 0.37),
        Paint()
          ..color = colors.onPrimary
          ..style = PaintingStyle.stroke
          ..strokeWidth = 2
          ..strokeCap = StrokeCap.round
          ..strokeJoin = StrokeJoin.round,
      );
    }
  }

  @override
  bool shouldRepaint(_ChartPainter old) => old.layout.chart != layout.chart || old.layout.size != layout.size || old.colors != colors;
}
```

- [ ] **Step 4: 跑测试和静态检查，确认通过**

```bash
cd frontend && flutter test test/plugin_chart_view_test.dart
dart analyze --no-fatal-warnings lib test
```

预期：

```text
+15: All tests passed!
```

静态检查没有 error 和 warning（info 级别的提示不算）。

- [ ] **Step 5: 勾上 tasks.md 的 3.2，提交**

```bash
git add frontend/lib/pages/plugins/widgets/chart_layout.dart \
  frontend/lib/pages/plugins/widgets/plugin_chart_view.dart \
  frontend/test/plugin_chart_view_test.dart \
  frontend/test/support/chart_fixtures.dart \
  openspec/changes/add-record-charts/tasks.md
git commit -m "趋势图：App 自己画折线、柱子和格子" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### Task 3.3: 点一天看数、长按复制、读屏

> **对应 tasks.md 3.3**：点一天、横着滑、长按复制、读屏；"没记""做了""没做"写进两份 ARB。验证：`plugin_chart_view_test.dart` 新增用例——规格「点一天看那天的数」「点没记的那天」「长按图复制」；还没到的日子点了没反应，哪天算没到看图的 `to`，不看手机日期（规格 `plugin/chat`「卡片里的图过几天再看」）；提示条在最左、最右一天都不出边界；竖着滑仍能滚动页面；读屏念得到每天的数；`flutter test test/l10n_parity_test.dart` 通过；对照编号 4

**Files:**
- Modify: `frontend/lib/l10n/app_en.arb:551`
- Modify: `frontend/lib/l10n/app_zh.arb:551`
- Modify: `frontend/lib/pages/plugins/widgets/chart_layout.dart:63`
- Modify: `frontend/lib/pages/plugins/widgets/plugin_chart_view.dart:1-8, 19-33, 41-48, 68-99, 111-116, 127 等 10 处`
- Test: `frontend/test/plugin_chart_view_test.dart:9, 185`
- 生成（不手写）: `frontend/lib/l10n/app_localizations*.dart`，由 `flutter gen-l10n` 从 ARB 生成，一起提交
- Modify: `openspec/changes/add-record-charts/tasks.md`（3.3 打勾）

**Interfaces:**
- Consumes: `ChartLayout`、`PluginChartView`（3.2）；`CopyOnLongPress`（`widgets/copy_actions.dart`）。
- Produces: `ChartLayout.dayAt(Offset): DateTime?`、`anchorOf(DateTime): Offset`；提示的 key 是 `ValueKey('chart-tip')`；ARB 键 `pluginChartEmpty`、`pluginChartDone`、`pluginChartNotDone`。

- [ ] **Step 1: 写会失败的测试**

改 `frontend/test/plugin_chart_view_test.dart`：

```diff
--- a/frontend/test/plugin_chart_view_test.dart
+++ b/frontend/test/plugin_chart_view_test.dart
@@ -6,6 +6,7 @@ import 'package:mysecretary/pages/plugins/widgets/chart_layout.dart';
 import 'package:mysecretary/pages/plugins/widgets/plugin_chart_view.dart';
 import 'package:mysecretary/theme/app_theme.dart';
 import 'support/chart_fixtures.dart';
+import 'support/clipboard_mock.dart';
 import 'support/l10n_host.dart';
 
 Future<void> pumpChart(WidgetTester tester, ChartBlock chart, {ThemeData? theme, double width = 390, double textScale = 1, Locale locale = testZh}) async {
@@ -182,4 +183,193 @@ void main() {
       });
     }
   });
+
+  group('点一天看那天的数', () {
+    final tip = find.byKey(const ValueKey('chart-tip'));
+    String said(WidgetTester tester) => tester.widgetList<Text>(find.descendant(of: tip, matching: find.byType(Text))).map((t) => t.textSpan?.toPlainText() ?? t.data).join();
+
+    /// 那一天在屏幕上的位置
+    Offset at(WidgetTester tester, Map<String, dynamic> json, String day, {double dy = 60}) {
+      final chart = chartOf(json);
+      final index = DateTime.parse('${day}T00:00:00Z').difference(chart.from).inDays;
+      final layout = ChartLayout(chart, tester.getSize(plot).width, const ChartLabels(left: 24, bottom: 20, top: 20));
+      final x = switch (chart.kind) {
+        ChartKind.line => layout.pointOf(index, chart.ticks.first).dx,
+        ChartKind.bar => layout.barOf(index, 0).center.dx,
+        ChartKind.month => layout.cellOf(index).center.dx,
+      };
+      return tester.getTopLeft(plot) + Offset(x, chart.kind == ChartKind.month ? layout.cellOf(index).center.dy : dy);
+    }
+
+    testWidgets('Scenario 点一天看那天的数：体重折线点 12 月 8 日；再点一次收起', (tester) async {
+      await pumpChart(tester, chartOf(weightJson));
+      expect(tip, findsNothing);
+      await tester.tapAt(at(tester, weightJson, '2026-12-08'));
+      await tester.pump();
+      expect(said(tester), '63.5 公斤  12-08');
+      bool upright(Symbol method, List<dynamic> args) => method == #drawLine && (args[0] as Offset).dx == (args[1] as Offset).dx;
+      expect(painted(tester), paints..something(upright), reason: '多一条竖线');
+      final picked = ChartLayout(chartOf(weightJson), tester.getSize(plot).width, const ChartLabels(left: 24, bottom: 20, top: 20)).pointOf(12, 63.5);
+      expect(tester.getRect(tip).bottom, lessThan(tester.getTopLeft(plot).dy + picked.dy - ChartLayout.dotRadius), reason: '提示在那个点上面，不压着它');
+      bool onPicked(Symbol method, List<dynamic> args) => method == #drawCircle && ((args[0] as Offset).dx - picked.dx).abs() < 5;
+      expect(painted(tester), paints..something(onPicked), reason: '圆点挪到那一天');
+      await tester.tapAt(at(tester, weightJson, '2026-12-08'));
+      await tester.pump();
+      expect(tip, findsNothing);
+    });
+
+    test('柱子：一天的竖带从左到右都算那一天，点到图边上算头尾那天', () {
+      final bars = ChartLayout(chartOf(waterJson), 358, const ChartLabels(left: 24, bottom: 20, top: 20));
+      final band = bars.plot.width / 14;
+      String dayAt(double x) => bars.dayAt(Offset(x, 60))!.toIso8601String().substring(5, 10);
+      expect([dayAt(24 + band * 4.05), dayAt(24 + band * 4.95)], ['12-16', '12-16']);
+      expect([dayAt(0), dayAt(358)], ['12-12', '12-25']);
+    });
+
+    testWidgets('折线上没记的那天：显示离它最近、有数的那天', (tester) async {
+      await pumpChart(tester, chartOf(weightJson));
+      await tester.tapAt(at(tester, weightJson, '2026-12-25'));
+      await tester.pump();
+      expect(said(tester), '62.4 公斤  12-24');
+    });
+
+    testWidgets('Scenario 点没记的那天：柱子图上空着的 12 月 20 日写没记', (tester) async {
+      await pumpChart(tester, chartOf(waterJson));
+      await tester.tapAt(at(tester, waterJson, '2026-12-20'));
+      await tester.pump();
+      expect(said(tester), '没记  12-20');
+      await tester.tapAt(at(tester, waterJson, '2026-12-16'));
+      await tester.pump();
+      expect(said(tester), '8 杯  12-16');
+      final bars = ChartLayout(chartOf(waterJson), tester.getSize(plot).width, const ChartLabels(left: 24, bottom: 20, top: 20));
+      expect(tester.getRect(tip).bottom, lessThan(tester.getTopLeft(plot).dy + bars.barOf(4, 8).top), reason: '提示在柱子上面，不压着它');
+      final faded = <double>[];
+      expect(painted(tester), paints..everything((method, args) {
+        if (method == #drawRRect && (args[1] as Paint).color.a < 1) faded.add((args[0] as RRect).center.dx);
+        return true;
+      }));
+      expect(faded, [closeTo(bars.barOf(4, 8).center.dx, bars.plot.width / 14 / 2)], reason: '只有选中的那根变淡');
+    });
+
+    testWidgets('格子：做了、没做、没记分得清；还没到的日子点了没反应', (tester) async {
+      await pumpChart(tester, chartOf(checkinJson));
+      for (final (day, words) in [('2026-12-24', '做了'), ('2026-12-23', '没做'), ('2026-12-20', '没记')]) {
+        await tester.tapAt(at(tester, checkinJson, day));
+        await tester.pump();
+        expect(said(tester), '$words  ${day.substring(5)}');
+      }
+      await tester.tapAt(at(tester, checkinJson, '2026-12-26'));
+      await tester.pump();
+      expect(said(tester), '没记  12-20', reason: '还是刚才点的那天');
+    });
+
+    testWidgets('Scenario 卡片里的图过几天再看：哪天算没到看图的最后一天，不看手机今天几号', (tester) async {
+      final old = {...checkinJson, 'from': '2020-11-23', 'to': '2020-12-25', 'points': [{'day': '2020-12-24', 'value': 1}]};
+      await pumpChart(tester, chartOf(old));
+      await tester.tapAt(at(tester, old, '2020-12-26'));
+      await tester.pump();
+      expect(tip, findsNothing);
+    });
+
+    testWidgets('按住横着滑，一天一天跟着变；松手后还留着', (tester) async {
+      await pumpChart(tester, chartOf(waterJson));
+      final finger = await tester.startGesture(at(tester, waterJson, '2026-12-14'));
+      await finger.moveTo(at(tester, waterJson, '2026-12-16'));
+      await tester.pump();
+      expect(said(tester), '8 杯  12-16');
+      await finger.moveTo(at(tester, waterJson, '2026-12-24'));
+      await finger.up();
+      await tester.pump();
+      expect(said(tester), '8 杯  12-24');
+    });
+
+    testWidgets('手指在图上竖着滑，照样能滚动页面', (tester) async {
+      await pumpChart(tester, chartOf(waterJson));
+      tester.view.physicalSize = const Size(390, 200);
+      await tester.pump();
+      await tester.dragFrom(at(tester, waterJson, '2026-12-16'), const Offset(0, -60));
+      await tester.pump();
+      expect(tester.state<ScrollableState>(find.byType(Scrollable)).position.pixels, greaterThan(20));
+      expect(tip, findsNothing);
+    });
+
+    for (final (name, json, first, last) in [
+      ('折线', weightJson, '2026-11-26', '2026-12-24'), ('柱子', waterJson, '2026-12-12', '2026-12-25'), ('格子', checkinJson, '2026-11-23', '2026-11-29'),
+    ]) {
+      testWidgets('$name：点最左、最右那天，提示都不出图的边', (tester) async {
+        await pumpChart(tester, chartOf(json), width: 320);
+        for (final day in [first, last]) {
+          await tester.tapAt(at(tester, json, day));
+          await tester.pump();
+          final (box, inside) = (tester.getRect(plot), tester.getRect(tip));
+          expect(inside.left, greaterThanOrEqualTo(box.left - 0.01), reason: day);
+          expect(inside.right, lessThanOrEqualTo(box.right + 0.01), reason: day);
+        }
+      });
+    }
+
+    testWidgets('选了一天、换成深色，图都会重画', (tester) async {
+      CustomPainter painter() => tester.widget<CustomPaint>(find.descendant(of: plot, matching: find.byType(CustomPaint)).first).painter!;
+      final chart = chartOf(waterJson);
+      await pumpChart(tester, chart);
+      final before = painter();
+      await tester.tapAt(at(tester, waterJson, '2026-12-16'));
+      await tester.pump();
+      final picked = painter();
+      expect(picked.shouldRepaint(before), isTrue);
+      await pumpChart(tester, chart, theme: AppTheme.dark);
+      await tester.pumpAndSettle();
+      expect(painter().shouldRepaint(picked), isTrue);
+    });
+
+    testWidgets('点图外面，提示就收起', (tester) async {
+      await pumpChart(tester, chartOf(waterJson));
+      await tester.tapAt(at(tester, waterJson, '2026-12-16'));
+      await tester.pump();
+      expect(tip, findsOneWidget);
+      await tester.tapAt(const Offset(200, 700));
+      await tester.pump();
+      expect(tip, findsNothing);
+    });
+
+    testWidgets('换了一张图，提示就收起', (tester) async {
+      await pumpChart(tester, chartOf(waterJson));
+      await tester.tapAt(at(tester, waterJson, '2026-12-16'));
+      await tester.pump();
+      expect(tip, findsOneWidget);
+      await pumpChart(tester, chartOf({...waterJson, 'to': '2026-12-26'}));
+      expect(tip, findsNothing);
+    });
+  });
+
+  group('复制和读屏', () {
+    testWidgets('Scenario 长按图复制：图上面的文字，各占一行', (tester) async {
+      final clipboard = mockClipboard();
+      await pumpChart(tester, chartOf(weightJson));
+      await tester.longPress(plot);
+      await tester.pumpAndSettle();
+      await tester.tap(find.text('复制'));
+      await tester.pumpAndSettle();
+      expect(clipboard.text, '62.4 公斤\n12-24，比 11-26 少了 1.6 公斤');
+      await tester.pump(const Duration(seconds: 2));
+    });
+
+    testWidgets('读屏念得到图上面的文字和每天的数，不念刻度', (tester) async {
+      await pumpChart(tester, chartOf({...checkinJson, 'title': '完成'}));
+      final label = tester.getSemantics(find.byType(PluginChartView)).label;
+      expect(label, startsWith('完成\n1 天连续\n最近 5 周做了 24 天\n11-23 做了'));
+      expect(label, contains('12-23 没做'));
+      await pumpChart(tester, chartOf(weightJson));
+      final line = tester.getSemantics(find.byType(PluginChartView)).label;
+      expect(line, contains('12-08 63.5 公斤'));
+      expect(line, isNot(contains('65')));
+    });
+
+    testWidgets('英文界面', (tester) async {
+      await pumpChart(tester, chartOf(checkinJson), locale: testEn);
+      await tester.tapAt(tester.getTopLeft(plot) + const Offset(20, 40));
+      await tester.pump();
+      expect(find.text('Done  11-23', findRichText: true), findsOneWidget);
+    });
+  });
 }
```

- [ ] **Step 2: 跑测试，确认按预期失败**

```bash
cd frontend && flutter test test/plugin_chart_view_test.dart test/l10n_parity_test.dart
```

预期失败：

```text
× loading test/plugin_chart_view_test.dart
test/plugin_chart_view_test.dart:224:38: Error: The method 'dayAt' isn't defined for the type 'ChartLayout'.
Compilation failed for testPath=frontend/test/plugin_chart_view_test.dart: test/plugin_chart_view_test.dart:224:38: Error: The method 'dayAt' isn't defined for the type '
```

- [ ] **Step 3: 写实现**

改 `frontend/lib/l10n/app_en.arb`：

```diff
--- a/frontend/lib/l10n/app_en.arb
+++ b/frontend/lib/l10n/app_en.arb
@@ -548,6 +548,9 @@
   "pluginCannotDo": "What it can't access",
   "pluginDailyCardLabel": "Daily card",
   "pluginOpenPlugin": "Open plugin",
+  "pluginChartEmpty": "Nothing saved",
+  "pluginChartDone": "Done",
+  "pluginChartNotDone": "Not done",
   "linkOpenFailed": "Couldn't open this link",
   "pluginConnect": "Agree and connect {service}",
   "@pluginConnect": {
```

改 `frontend/lib/l10n/app_zh.arb`：

```diff
--- a/frontend/lib/l10n/app_zh.arb
+++ b/frontend/lib/l10n/app_zh.arb
@@ -548,6 +548,9 @@
   "pluginCannotDo": "它碰不到",
   "pluginDailyCardLabel": "每日卡片",
   "pluginOpenPlugin": "打开插件",
+  "pluginChartEmpty": "没记",
+  "pluginChartDone": "做了",
+  "pluginChartNotDone": "没做",
   "linkOpenFailed": "打不开这个链接",
   "pluginConnect": "同意并连接{service}",
   "@pluginConnect": {
```

改 `frontend/lib/pages/plugins/widgets/chart_layout.dart`：

```diff
--- a/frontend/lib/pages/plugins/widgets/chart_layout.dart
+++ b/frontend/lib/pages/plugins/widgets/chart_layout.dart
@@ -60,6 +60,32 @@ class ChartLayout {
     return Rect.fromLTRB(left, math.min(a, b), left + width, math.max(a, b));
   }
 
+  /// 手指落在哪一天。整条竖带都算那一天，不用点中线；折线上取最近的有数的那天；格子上还没到的日子是 null
+  DateTime? dayAt(Offset at) {
+    switch (chart.kind) {
+      case ChartKind.line:
+        double far(DateTime day) => (pointOf(_indexOf(day), 0).dx - at.dx).abs();
+        return chart.points.isEmpty ? null : chart.points.keys.reduce((a, b) => far(b) < far(a) ? b : a);
+      case ChartKind.bar:
+        return chart.dayAt(((at.dx - plot.left) / _slot).floor().clamp(0, chart.days - 1));
+      case ChartKind.month:
+        final index = Iterable<int>.generate(chart.days).where((i) => cellOf(i).inflate(cellGap / 2).contains(at)).firstOrNull;
+        return index == null ? null : chart.dayAt(index);
+    }
+  }
+
+  /// 那一天的提示指着哪里：点、柱子顶上（没记的在 0 那条线上）、格子上边
+  Offset anchorOf(DateTime day) {
+    final index = _indexOf(day);
+    return switch (chart.kind) {
+      ChartKind.line => pointOf(index, chart.points[day] ?? chart.ticks.first),
+      ChartKind.bar => barOf(index, chart.points[day] ?? 0).topCenter,
+      ChartKind.month => cellOf(index).topCenter,
+    };
+  }
+
+  int _indexOf(DateTime day) => day.difference(chart.from).inDays;
+
   /// 格子：一行一周；最后一周还没到的日子也有位置
   Rect cellOf(int index) {
     final step = (plot.width + cellGap) / 7;
```

改 `frontend/lib/pages/plugins/widgets/plugin_chart_view.dart`：

```diff
--- a/frontend/lib/pages/plugins/widgets/plugin_chart_view.dart
+++ b/frontend/lib/pages/plugins/widgets/plugin_chart_view.dart
@@ -1,11 +1,14 @@
 import 'dart:math' as math;
 import 'package:flutter/material.dart';
 import 'package:intl/intl.dart' show DateFormat;
+import '../../../l10n/app_localizations.dart';
+import '../../../l10n/l10n_ext.dart';
 import '../../../models/plugin_page.dart';
 import '../../../theme/app_theme.dart';
+import '../../../widgets/copy_actions.dart';
 import 'chart_layout.dart';
 
-/// 记过的内容画成的图：大字、小字和说明在上，折线、柱子或格子在下。
+/// 记过的内容画成的图：大字、小字和说明在上，折线、柱子或格子在下；点一天看那天的数，长按复制上面的文字。
 /// 插件页、聊天卡片、新建最后一步共用，外边距由用的地方给
 class PluginChartView extends StatelessWidget {
   const PluginChartView({super.key, required this.chart});
@@ -16,21 +19,34 @@ class PluginChartView extends StatelessWidget {
   Widget build(BuildContext context) {
     final c = context.colors;
     final small = AppText.caption.copyWith(color: c.textSecondary);
-    return Column(
-      crossAxisAlignment: CrossAxisAlignment.start,
-      children: [
-        if (chart.title != null) Text(chart.title!, style: AppText.captionStrong.copyWith(color: c.textSecondary)),
-        Text.rich(TextSpan(
-          text: chart.value,
-          style: AppText.title.copyWith(color: c.textPrimary),
-          children: [if (chart.suffix != null) TextSpan(text: ' ${chart.suffix}', style: small)],
-        )),
-        if (chart.note != null) Text(chart.note!, style: small),
-        const SizedBox(height: 8),
-        LayoutBuilder(builder: (context, box) => _Plot(chart: chart, width: box.maxWidth)),
-      ],
+    return Semantics(
+      container: true,
+      label: _spoken(context.l10n),
+      // 长按也接住：不然会落到外面的聊天气泡上，复制的是整条消息
+      child: CopyOnLongPress(text: chart.copyText, child: ExcludeSemantics(child: _content(c, small))),
     );
   }
+
+  Widget _content(AppColors c, TextStyle small) => Column(
+        crossAxisAlignment: CrossAxisAlignment.start,
+        children: [
+          if (chart.title != null) Text(chart.title!, style: AppText.captionStrong.copyWith(color: c.textSecondary)),
+          Text.rich(TextSpan(
+            text: chart.value,
+            style: AppText.title.copyWith(color: c.textPrimary),
+            children: [if (chart.suffix != null) TextSpan(text: ' ${chart.suffix}', style: small)],
+          )),
+          if (chart.note != null) Text(chart.note!, style: small),
+          const SizedBox(height: 8),
+          LayoutBuilder(builder: (context, box) => _Plot(chart: chart, width: box.maxWidth)),
+        ],
+      );
+
+  /// 读屏念的：图上面的文字，再加每天的数
+  String _spoken(AppLocalizations l) => [
+        chart.copyText,
+        for (final day in chart.points.keys) '${_monthDay(day)} ${_said(l, chart, day)}',
+      ].join('\n');
 }
 
 /// 刻度和每天的数怎么写：整数不带 .0
@@ -38,14 +54,37 @@ String chartNumber(double n) => n == n.roundToDouble() ? n.toStringAsFixed(0) :
 
 String _monthDay(DateTime day) => DateFormat('MM-dd').format(day);
 
-class _Plot extends StatelessWidget {
+/// 那一天的数怎么说；没有数的是没记
+String _said(AppLocalizations l, ChartBlock chart, DateTime day) {
+  final value = chart.points[day];
+  if (value == null) return l.pluginChartEmpty;
+  if (chart.kind == ChartKind.month) return value == 1 ? l.pluginChartDone : l.pluginChartNotDone;
+  return chart.unit == null ? chartNumber(value) : '${chartNumber(value)} ${chart.unit}';
+}
+
+class _Plot extends StatefulWidget {
   const _Plot({required this.chart, required this.width});
 
   final ChartBlock chart;
   final double width;
 
+  @override
+  State<_Plot> createState() => _PlotState();
+}
+
+class _PlotState extends State<_Plot> {
+  /// 点着的是哪天。松手不收，看得清；点别的日子就换，再点一次或者点图外面才收
+  DateTime? _picked;
+
+  @override
+  void didUpdateWidget(_Plot old) {
+    super.didUpdateWidget(old);
+    if (old.chart != widget.chart) _picked = null;
+  }
+
   @override
   Widget build(BuildContext context) {
+    final _Plot(:chart, :width) = widget;
     final c = context.colors;
     final scaler = MediaQuery.textScalerOf(context);
     // 和 Text 一样并上外面的样式：量出来的宽度才包括主题里的字间距
@@ -65,38 +104,74 @@ class _Plot extends StatelessWidget {
     ));
     Widget label(String text, {TextStyle? as}) => Text(text, maxLines: 1, softWrap: false, style: as ?? style);
 
-    return SizedBox.fromSize(
-      key: const ValueKey('chart-plot'),
-      size: layout.size,
-      child: Stack(
-        clipBehavior: Clip.none,
-        children: [
-          CustomPaint(size: layout.size, painter: _ChartPainter(layout, c)),
-          if (isMonth) ...[
-            for (final (i, name) in _weekdays(context).indexed)
-              Positioned.fromRect(
-                rect: Rect.fromLTWH(layout.cellOf(0).width * i + ChartLayout.cellGap * i, 0, layout.cellOf(0).width, line),
-                child: Center(child: label(name)),
-              ),
-            for (var i = 0; i < layout.rows * 7 - (chart.from.weekday - 1); i++)
-              if (chart.points[chart.dayAt(i)] != 1)
-                Positioned.fromRect(
-                  rect: layout.cellOf(i),
-                  child: Center(
-                    child: FittedBox(fit: BoxFit.scaleDown, child: label('${chart.dayAt(i).day}', as: style.copyWith(color: c.textSecondary))),
+    void pick(Offset at, {required bool again}) {
+      final day = layout.dayAt(at);
+      if (day == null) return;
+      setState(() => _picked = again && day == _picked ? null : day);
+    }
+
+    // 只接点按和横着滑：竖着滑要留给页面滚动
+    return TapRegion(
+      onTapOutside: (_) {
+        if (_picked != null) setState(() => _picked = null);
+      },
+      child: GestureDetector(
+        key: const ValueKey('chart-plot'),
+        behavior: HitTestBehavior.opaque,
+        onTapUp: (d) => pick(d.localPosition, again: true),
+        onHorizontalDragStart: isMonth ? null : (d) => pick(d.localPosition, again: false),
+        onHorizontalDragUpdate: isMonth ? null : (d) => pick(d.localPosition, again: false),
+        child: SizedBox.fromSize(
+          size: layout.size,
+          child: Stack(
+            clipBehavior: Clip.none,
+            children: [
+              CustomPaint(size: layout.size, painter: _ChartPainter(layout, c, _picked)),
+              if (isMonth) ...[
+                for (final (i, name) in _weekdays(context).indexed)
+                  Positioned.fromRect(
+                    rect: Rect.fromLTWH(layout.cellOf(0).width * i + ChartLayout.cellGap * i, 0, layout.cellOf(0).width, line),
+                    child: Center(child: label(name)),
+                  ),
+                for (var i = 0; i < layout.rows * 7 - (chart.from.weekday - 1); i++)
+                  if (chart.points[chart.dayAt(i)] != 1)
+                    Positioned.fromRect(
+                      rect: layout.cellOf(i),
+                      child: Center(
+                        child: FittedBox(fit: BoxFit.scaleDown, child: label('${chart.dayAt(i).day}', as: style.copyWith(color: c.textSecondary))),
+                      ),
+                    ),
+              ] else ...[
+                for (final t in chart.ticks)
+                  Positioned(
+                    right: width - layout.plot.left + 6,
+                    top: layout.yOf(t) - line / 2,
+                    child: label(chartNumber(t)),
+                  ),
+                Positioned(left: layout.plot.left, bottom: 0, child: label(_monthDay(chart.from))),
+                Positioned(right: 0, bottom: 0, child: label(_monthDay(chart.to))),
+              ],
+              if (_picked case final day?)
+                Positioned.fill(
+                  child: IgnorePointer(
+                    child: CustomSingleChildLayout(
+                      delegate: _TipPlace(layout.anchorOf(day)),
+                      child: Container(
+                        key: const ValueKey('chart-tip'),
+                        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
+                        decoration: BoxDecoration(color: c.ink, borderRadius: AppRadius.sm),
+                        child: Text.rich(TextSpan(
+                          style: AppText.captionStrong.copyWith(color: c.onInk),
+                          text: _said(context.l10n, chart, day),
+                          children: [TextSpan(text: '  ${_monthDay(day)}', style: AppText.caption.copyWith(color: c.onInkWeak))],
+                        )),
+                      ),
+                    ),
                   ),
                 ),
-          ] else ...[
-            for (final t in chart.ticks)
-              Positioned(
-                right: width - layout.plot.left + 6,
-                top: layout.yOf(t) - line / 2,
-                child: label(chartNumber(t)),
-              ),
-            Positioned(left: layout.plot.left, bottom: 0, child: label(_monthDay(chart.from))),
-            Positioned(right: 0, bottom: 0, child: label(_monthDay(chart.to))),
-          ],
-        ],
+            ],
+          ),
+        ),
       ),
     );
   }
@@ -108,12 +183,34 @@ class _Plot extends StatelessWidget {
   }
 }
 
+/// 提示放在那一天的上方；靠边时往里收，不出图的左右边
+class _TipPlace extends SingleChildLayoutDelegate {
+  _TipPlace(this.anchor);
+
+  final Offset anchor;
+
+  @override
+  BoxConstraints getConstraintsForChild(BoxConstraints box) => box.loosen();
+
+  @override
+  Offset getPositionForChild(Size size, Size child) =>
+      Offset((anchor.dx - child.width / 2).clamp(0.0, math.max(0.0, size.width - child.width)), anchor.dy - child.height - 8);
+
+  @override
+  bool shouldRelayout(_TipPlace old) => old.anchor != anchor;
+}
+
 class _ChartPainter extends CustomPainter {
-  _ChartPainter(this.layout, this.colors);
+  _ChartPainter(this.layout, this.colors, this.picked);
 
   final ChartLayout layout;
   final AppColors colors;
 
+  /// 点着的那天：折线多一条竖线、圆点挪过去，柱子和格子变淡
+  final DateTime? picked;
+
+  Color _fill(DateTime day) => day == picked ? colors.primary.withValues(alpha: 0.6) : colors.primary;
+
   @override
   void paint(Canvas canvas, Size size) {
     final chart = layout.chart;
@@ -124,7 +221,6 @@ class _ChartPainter extends CustomPainter {
       canvas.drawLine(Offset(layout.plot.left, layout.yOf(t)), Offset(size.width, layout.yOf(t)), grid);
     }
     if (chart.kind == ChartKind.bar) {
-      final fill = Paint()..color = colors.primary;
       for (final (i, value) in days) {
         final bar = layout.barOf(i, value);
         // 只有离 0 远的那一头是圆角
@@ -133,13 +229,17 @@ class _ChartPainter extends CustomPainter {
           value < 0
               ? RRect.fromRectAndCorners(bar, bottomLeft: round, bottomRight: round)
               : RRect.fromRectAndCorners(bar, topLeft: round, topRight: round),
-          fill,
+          Paint()..color = _fill(chart.dayAt(i)),
         );
       }
       return;
     }
     if (days.isEmpty) return;
     final points = [for (final (i, value) in days) layout.pointOf(i, value)];
+    final dot = picked == null ? points.last : layout.anchorOf(picked!);
+    if (picked != null) {
+      canvas.drawLine(Offset(dot.dx, layout.plot.top), Offset(dot.dx, layout.plot.bottom), Paint()..color = colors.textWeak);
+    }
     if (points.length > 1) {
       canvas.drawPath(
         Path()..addPolygon(points, false),
@@ -151,7 +251,7 @@ class _ChartPainter extends CustomPainter {
           ..strokeJoin = StrokeJoin.round,
       );
     }
-    canvas.drawCircle(points.last, ChartLayout.dotRadius, Paint()..color = colors.primary);
+    canvas.drawCircle(dot, ChartLayout.dotRadius, Paint()..color = colors.primary);
   }
 
   void _paintCells(Canvas canvas) {
@@ -164,8 +264,9 @@ class _ChartPainter extends CustomPainter {
         canvas.drawRRect(box.deflate(0.5), Paint()..color = colors.border..style = PaintingStyle.stroke);
         continue;
       }
-      final done = chart.points[chart.dayAt(i)] == 1;
-      canvas.drawRRect(box, Paint()..color = done ? colors.primary : colors.border);
+      final day = chart.dayAt(i);
+      final done = chart.points[day] == 1;
+      canvas.drawRRect(box, Paint()..color = done ? _fill(day) : colors.border);
       if (!done) continue;
       final s = cell.width;
       canvas.drawPath(
@@ -184,5 +285,6 @@ class _ChartPainter extends CustomPainter {
   }
 
   @override
-  bool shouldRepaint(_ChartPainter old) => old.layout.chart != layout.chart || old.layout.size != layout.size || old.colors != colors;
+  bool shouldRepaint(_ChartPainter old) =>
+      old.layout.chart != layout.chart || old.layout.size != layout.size || old.colors != colors || old.picked != picked;
 }
```

改完 ARB 生成本地化代码：

```bash
cd frontend && flutter gen-l10n
```

- [ ] **Step 4: 跑测试和静态检查，确认通过**

```bash
cd frontend && flutter test test/plugin_chart_view_test.dart test/l10n_parity_test.dart
dart analyze --no-fatal-warnings lib test
```

预期：

```text
+37: All tests passed!
```

静态检查没有 error 和 warning（info 级别的提示不算）。

- [ ] **Step 5: 勾上 tasks.md 的 3.3，提交**

```bash
git add frontend/lib/l10n/app_en.arb \
  frontend/lib/l10n/app_zh.arb \
  frontend/lib/pages/plugins/widgets/chart_layout.dart \
  frontend/lib/pages/plugins/widgets/plugin_chart_view.dart \
  frontend/test/plugin_chart_view_test.dart \
  openspec/changes/add-record-charts/tasks.md \
  frontend/lib/l10n/app_localizations*.dart
git commit -m "趋势图：点图上的一天看那天的数，长按能复制，读屏念得出来" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### Task 3.4: 插件页和聊天卡片画图

> **对应 tasks.md 3.4**：插件页和聊天卡片画图；插件页的记录卡片撑满一行，和图对齐；提示条和紧跟着的按钮刚出现时滚到看得见、不压在系统导航栏下面（决定 7）。验证：`flutter test test/plugin_block_view_test.dart test/message_bubble_plugin_card_test.dart test/plugin_page_test.dart` 通过——插件页上图在记录上面；规格 `plugin/recipes`「点屏幕最下面的一条」，本来就看得见时页面不动；聊天卡片里长按图复制的是图上的文字，不是整条消息；每日卡片照旧；对照线框 [F1]、[F2]

**Files:**
- Modify: `frontend/lib/pages/plugins/plugin_page.dart:57`
- Modify: `frontend/lib/pages/plugins/widgets/plugin_block_view.dart:7-11, 26-35, 60, 119`
- Modify: `frontend/lib/pages/plugins/widgets/plugin_chat_card_view.dart:8-9, 114`
- Test: `frontend/test/message_bubble_plugin_card_test.dart:9-12, 325`
- Test: `frontend/test/plugin_block_view_test.dart:7-10, 275`
- Test: `frontend/test/plugin_page_test.dart:214`
- Modify: `openspec/changes/add-record-charts/tasks.md`（3.4 打勾）

**Interfaces:**
- Consumes: `PluginChartView`（3.2、3.3）；2.3 的积木顺序（`notice` 后面紧跟 `buttons`）。
- Produces: 插件页里图左右外边距 16，聊天卡片里 12；插件页的记录卡片撑满一行（原来内容短时缩在中间，和图对不齐）；`plugin_block_view.dart` 里 `notice` 和紧跟着的 `buttons` 合成一组，刚出现时滚到整组都看得见。

- [ ] **Step 1: 写会失败的测试**

改 `frontend/test/message_bubble_plugin_card_test.dart`：

```diff
--- a/frontend/test/message_bubble_plugin_card_test.dart
+++ b/frontend/test/message_bubble_plugin_card_test.dart
@@ -6,10 +6,12 @@ import 'package:mysecretary/models/chat_message.dart';
 import 'package:mysecretary/models/plugin.dart';
 import 'package:mysecretary/models/plugin_page.dart';
 import 'package:mysecretary/pages/chat/widgets/message_bubble.dart';
+import 'package:mysecretary/pages/plugins/widgets/plugin_chart_view.dart';
 import 'package:mysecretary/providers/plugins_provider.dart';
 import 'package:mysecretary/services/link_opener.dart';
 import 'package:url_launcher/url_launcher.dart';
 import 'package:mysecretary/theme/app_theme.dart';
+import 'support/chart_fixtures.dart';
 import 'support/clipboard_mock.dart';
 import 'support/l10n_host.dart';
 
@@ -322,4 +324,39 @@ void main() {
     expect(opened, [Uri.parse('https://example.com/a')]);
     expect(find.text('复制'), findsNothing);
   });
+
+  group('卡片里的图', () {
+    ChatMessage answer() => ChatMessage(
+          id: '9', userId: '1', role: 2, content: '12 月 24 日 62.4 公斤，比上个月少了 1.6 公斤。', inputType: 1,
+          isProactiveGreeting: false, countedInQuota: true, createdAt: DateTime(2026, 12, 25),
+          pluginCards: [
+            PluginCardRecord(
+              pluginId: 'u-abcd1234',
+              pluginName: '体重记录',
+              card: PluginChatCard(blocks: [chartOf(weightJson), const TextBlock(text: '点"打开插件"看全部')]),
+            ),
+          ],
+        );
+
+    testWidgets('图画在卡片里，下面是那句"看全部"；点一天看得到那天的数', (tester) async {
+      await pumpBubble(tester, answer());
+      final chart = tester.getRect(find.byType(PluginChartView));
+      expect(chart.bottom, lessThan(tester.getRect(find.text('点"打开插件"看全部')).top));
+      await tester.tapAt(tester.getCenter(find.byKey(const ValueKey('chart-plot'))));
+      await tester.pump();
+      expect(find.byKey(const ValueKey('chart-tip')), findsOneWidget);
+      expect(tester.takeException(), isNull);
+    });
+
+    testWidgets('Scenario 长按图复制：复制的是图上面的文字，不是整条消息', (tester) async {
+      final clipboard = mockClipboard();
+      await pumpBubble(tester, answer());
+      await tester.longPress(find.byKey(const ValueKey('chart-plot')));
+      await tester.pumpAndSettle();
+      await tester.tap(find.text('复制'));
+      await tester.pumpAndSettle();
+      expect(clipboard.text, '62.4 公斤\n12-24，比 11-26 少了 1.6 公斤');
+      await tester.pump(const Duration(seconds: 2));
+    });
+  });
 }
```

改 `frontend/test/plugin_block_view_test.dart`：

```diff
--- a/frontend/test/plugin_block_view_test.dart
+++ b/frontend/test/plugin_block_view_test.dart
@@ -4,10 +4,12 @@ import 'package:flutter_secure_storage/flutter_secure_storage.dart';
 import 'package:flutter_test/flutter_test.dart';
 import 'package:mysecretary/models/plugin_page.dart';
 import 'package:mysecretary/pages/plugins/widgets/plugin_block_view.dart';
+import 'package:mysecretary/pages/plugins/widgets/plugin_chart_view.dart';
 import 'package:mysecretary/pages/plugins/widgets/plugin_chat_card_view.dart';
 import 'package:mysecretary/services/link_opener.dart';
 import 'package:mysecretary/theme/app_theme.dart';
 import 'package:mysecretary/widgets/copy_actions.dart';
+import 'support/chart_fixtures.dart';
 import 'support/clipboard_mock.dart';
 import 'support/l10n_host.dart';
 
@@ -272,6 +274,32 @@ void main() {
     });
   });
 
+  group('图 (ChartBlock)', () {
+    testWidgets('图在上、记录在下，左右和记录对齐；点图上的一天不触发记录的动作', (tester) async {
+      await pumpBlocks(tester, [
+        chartOf(waterJson),
+        const CardListBlock(items: [PluginCard(title: '杯数 3杯', meta: '2026-12-25', action: PluginAction(id: 'pick_record'))]),
+      ]);
+      final chart = tester.getRect(find.byType(PluginChartView));
+      final record = tester.getRect(find.byWidgetPredicate((w) => w is CopyOnLongPress && w.text == '杯数 3杯'));
+      expect(chart.bottom, lessThan(record.top));
+      expect([chart.left, chart.right], [record.left, record.right]);
+      await tester.tapAt(tester.getCenter(find.byKey(const ValueKey('chart-plot'))));
+      await tester.pump();
+      expect(find.byKey(const ValueKey('chart-tip')), findsOneWidget);
+      expect(captured, isEmpty);
+    });
+
+    testWidgets('Scenario 不认识的图：不显示它，下面的记录照常显示', (tester) async {
+      await pumpBlocks(tester, [
+        PluginBlock.fromJson({'type': 'chart', 'kind': 'radar', 'value': '3', 'from': '2026-12-25', 'to': '2026-12-25', 'points': []}),
+        const CardListBlock(items: [PluginCard(title: '杯数 3杯')]),
+      ]);
+      expect(find.byType(PluginChartView), findsNothing);
+      expect(find.text('杯数 3杯'), findsOneWidget);
+    });
+  });
+
   group('不支持的积木 (UnsupportedBlock)', () {
     testWidgets('不显示任何文字', (tester) async {
       await pumpBlocks(tester, [UnsupportedBlock(type: 'unknown_block')]);
```

改 `frontend/test/plugin_page_test.dart`：

```diff
--- a/frontend/test/plugin_page_test.dart
+++ b/frontend/test/plugin_page_test.dart
@@ -211,4 +211,108 @@ void main() {
       expect(find.text('提交成功'), findsOneWidget);
     });
   });
+
+  group('点一条记录，问要不要删', () {
+    /// 60 条记录；点第 n 条，返回的页面在第 n 条后面断开，中间是确认
+    Future<void> openRecords(WidgetTester tester) async {
+      Map<String, dynamic> records(int from, int to) => {
+            'type': 'card_list',
+            'items': [
+              for (var i = from; i <= to; i++)
+                {'title': '第 $i 条', 'action': {'id': 'pick_record', 'payload': {'recordId': '$i'}}},
+            ],
+          };
+      http.bodyOf = (options) {
+        if (!options.path.contains('/actions')) return pageJson(title: '喝水记录', blocks: [records(1, 60)]);
+        final picked = int.parse(((options.data as Map)['payload'] as Map)['recordId'] as String);
+        return {
+          'page': pageJson(title: '喝水记录', blocks: [
+            records(1, picked),
+            {'type': 'notice', 'tone': 'warning', 'text': '删除这条记录？'},
+            {'type': 'buttons', 'buttons': [
+              {'label': '删除', 'style': 'primary', 'action': {'id': 'delete_record'}},
+              {'label': '取消', 'style': 'secondary', 'action': {'id': 'cancel'}},
+            ]},
+            records(picked + 1, 60),
+          ]),
+        };
+      };
+      await pumpPluginPage(tester, 'u-abcd1234');
+      await tester.pumpAndSettle();
+      await tester.drag(find.byType(SingleChildScrollView), const Offset(0, -1000));
+      await tester.pumpAndSettle();
+    }
+
+    Rect screen(WidgetTester tester) => tester.getRect(find.byType(SingleChildScrollView));
+
+    /// 现在整条都看得见的那几条
+    List<int> seen(WidgetTester tester) => [
+          for (var i = 1; i <= 60; i++)
+            if (tester.getRect(find.text('第 $i 条')) case final r when r.top > screen(tester).top && r.bottom < screen(tester).bottom) i,
+        ];
+
+    testWidgets('Scenario 点屏幕最下面的一条：页面往下滚到问的话和两个按钮都看得见，点的那条也还在', (tester) async {
+      await openRecords(tester);
+      final last = seen(tester).last;
+      await tester.tap(find.text('第 $last 条'));
+      await tester.pumpAndSettle();
+      final inside = screen(tester);
+      for (final text in ['第 $last 条', '删除这条记录？', '删除', '取消']) {
+        final at = tester.getRect(find.text(text));
+        expect(at.top >= inside.top && at.bottom <= inside.bottom, isTrue, reason: '$text 在 $at，屏幕是 $inside');
+      }
+      // 往下翻一点，换一条点，照样滚到看得见
+      await tester.drag(find.byType(SingleChildScrollView), const Offset(0, -400));
+      await tester.pumpAndSettle();
+      final next = seen(tester).last;
+      expect(next, greaterThan(last));
+      await tester.tap(find.text('第 $next 条'));
+      await tester.pumpAndSettle();
+      expect(tester.getRect(find.text('取消')).bottom, lessThanOrEqualTo(inside.bottom));
+    });
+
+    testWidgets('手机底下有系统导航栏：按钮要滚到导航栏上面，不是压在它底下', (tester) async {
+      tester.view.padding = FakeViewPadding(bottom: 48 * tester.view.devicePixelRatio);
+      addTearDown(tester.view.reset);
+      await openRecords(tester);
+      double cancelBottom() => tester.getRect(find.widgetWithText(OutlinedButton, '取消')).bottom;
+      await tester.tap(find.text('第 ${seen(tester).last} 条'));
+      await tester.pumpAndSettle();
+      expect(cancelBottom(), lessThanOrEqualTo(screen(tester).bottom - 48));
+      // 点最后一条：页面底下要留出导航栏的地方，不然已经到底、滚不上来
+      await tester.scrollUntilVisible(find.text('第 60 条'), 400, scrollable: find.byType(Scrollable).first);
+      await tester.pumpAndSettle();
+      await tester.tap(find.text('第 60 条'));
+      await tester.pumpAndSettle();
+      expect(cancelBottom(), lessThanOrEqualTo(screen(tester).bottom - 48));
+    });
+
+    testWidgets('问出来以后自己滚走了，点"删除"等结果时页面不会又滚回去', (tester) async {
+      await openRecords(tester);
+      await tester.tap(find.text('第 ${seen(tester).last} 条'));
+      await tester.pumpAndSettle();
+      final delete = tester.widget<FilledButton>(find.widgetWithText(FilledButton, '删除')).onPressed!;
+      await tester.drag(find.byType(SingleChildScrollView), const Offset(0, 500));
+      await tester.pumpAndSettle();
+      final before = tester.getRect(find.text('第 2 条'));
+      http.statusOf = (_) => 500; // 等结果时按钮变灰、失败后变回来，都是同一份页面重画
+      delete();
+      await tester.pump();
+      await tester.pump(const Duration(milliseconds: 300));
+      expect(tester.getRect(find.text('第 2 条')), before);
+      await tester.pumpAndSettle();
+      expect(tester.getRect(find.text('第 2 条')), before);
+      await tester.pump(const Duration(seconds: 5));
+    });
+
+    testWidgets('本来就看得见时，页面不动', (tester) async {
+      await openRecords(tester);
+      final middle = seen(tester)[2];
+      final before = tester.getRect(find.text('第 $middle 条'));
+      await tester.tap(find.text('第 $middle 条'));
+      await tester.pumpAndSettle();
+      expect(find.text('删除这条记录？'), findsOneWidget);
+      expect(tester.getRect(find.text('第 $middle 条')), before);
+    });
+  });
 }
```

- [ ] **Step 2: 跑测试，确认按预期失败**

```bash
cd frontend && flutter test test/plugin_block_view_test.dart test/message_bubble_plugin_card_test.dart test/plugin_page_test.dart test/plugin_catalog_pages_test.dart
```

预期失败：

```text
× 图 (ChartBlock) 图在上、记录在下，左右和记录对齐；点图上的一天不触发记录的动作
× 卡片里的图 图画在卡片里，下面是那句"看全部"；点一天看得到那天的数
× 卡片里的图 Scenario 长按图复制：复制的是图上面的文字，不是整条消息
× 点一条记录，问要不要删 Scenario 点屏幕最下面的一条：页面往下滚到问的话和两个按钮都看得见，点的那条也还在
× 点一条记录，问要不要删 手机底下有系统导航栏：按钮要滚到导航栏上面，不是压在它底下
```

- [ ] **Step 3: 写实现**

改 `frontend/lib/pages/plugins/plugin_page.dart`：

```diff
--- a/frontend/lib/pages/plugins/plugin_page.dart
+++ b/frontend/lib/pages/plugins/plugin_page.dart
@@ -54,6 +54,8 @@ class PluginPageScreen extends ConsumerWidget {
     if (page == null) return const SizedBox.shrink();
 
     return SingleChildScrollView(
+      // 底下留出系统导航栏的地方：最后一条记录、点它出来的按钮都不压在导航栏下面
+      padding: EdgeInsets.only(bottom: MediaQuery.paddingOf(context).bottom),
       child: PluginBlocksView(
         blocks: page.blocks,
         busy: state.busy,
```

改 `frontend/lib/pages/plugins/widgets/plugin_block_view.dart`：

```diff
--- a/frontend/lib/pages/plugins/widgets/plugin_block_view.dart
+++ b/frontend/lib/pages/plugins/widgets/plugin_block_view.dart
@@ -4,11 +4,13 @@ import '../../../models/plugin_page.dart';
 import '../../../services/link_opener.dart';
 import '../../../theme/app_theme.dart';
 import '../../../widgets/copy_actions.dart';
+import 'plugin_chart_view.dart';
 
 /// 动作回调类型：按钮、卡片动作、搜索/输入提交
 typedef PluginActionHandler = Future<void> Function(PluginAction action, {String? text});
 
-/// 渲染插件页面积木列表，把动作回调统一向下传递
+/// 渲染插件页面积木列表，把动作回调统一向下传递。
+/// 提示条和紧跟着的按钮是在问用户一件事，合成一组，刚出现时滚到看得见
 class PluginBlocksView extends ConsumerWidget {
   const PluginBlocksView({
     super.key,
@@ -23,16 +25,50 @@ class PluginBlocksView extends ConsumerWidget {
 
   @override
   Widget build(BuildContext context, WidgetRef ref) {
-    return Column(
-      crossAxisAlignment: CrossAxisAlignment.stretch,
-      children: [
-        for (final b in blocks)
-          _PluginBlockView(block: b, onAction: onAction, busy: busy),
-      ],
-    );
+    Widget viewOf(PluginBlock b) => _PluginBlockView(block: b, onAction: onAction, busy: busy);
+    final views = <Widget>[];
+    for (var i = 0; i < blocks.length; i++) {
+      final next = i + 1 < blocks.length ? blocks[i + 1] : null;
+      if (blocks[i] is NoticeBlock && next is ButtonsBlock) {
+        // 换了一份页面就是新的一问；同一份页面重画（等结果时按钮变灰）不算
+        views.add(_Question(key: ObjectKey(next), children: [viewOf(blocks[i]), viewOf(next)]));
+        i++;
+      } else {
+        views.add(viewOf(blocks[i]));
+      }
+    }
+    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: views);
   }
 }
 
+/// 问用户的一组（比如要不要删这条记录），刚出现时滚到整组都看得见，本来就看得见时不动。
+/// 点的那条在屏幕最下面时，确认正好落在屏幕外面，不滚就像点了没反应
+class _Question extends StatefulWidget {
+  const _Question({super.key, required this.children});
+
+  final List<Widget> children;
+
+  @override
+  State<_Question> createState() => _QuestionState();
+}
+
+class _QuestionState extends State<_Question> {
+  @override
+  void initState() {
+    super.initState();
+    WidgetsBinding.instance.addPostFrameCallback((_) {
+      if (!mounted) return;
+      final box = context.findRenderObject()! as RenderBox;
+      // 连系统导航栏占的那一截也算上：只滚到屏幕底边，按钮还压在导航栏下面
+      final shown = Offset.zero & Size(box.size.width, box.size.height + MediaQuery.paddingOf(context).bottom);
+      box.showOnScreen(rect: shown, duration: const Duration(milliseconds: 200));
+    });
+  }
+
+  @override
+  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: widget.children);
+}
+
 // ——— 路由积木 ———
 
 class _PluginBlockView extends ConsumerWidget {
@@ -57,7 +93,11 @@ class _PluginBlockView extends ConsumerWidget {
         _InputBlockView(placeholder: placeholder, multiline: multiline, submitLabel: submitLabel, action: action, onAction: onAction, busy: busy),
       EmptyBlock(:final title, :final body) => _EmptyBlockView(title: title, body: body),
       NoticeBlock(:final warning, :final text) => _NoticeBlockView(warning: warning, text: text),
-      ChartBlock() || UnsupportedBlock() => const SizedBox.shrink(),
+      final ChartBlock chart => Padding(
+          padding: const EdgeInsets.fromLTRB(16, 8, 16, 14),
+          child: PluginChartView(chart: chart),
+        ),
+      UnsupportedBlock() => const SizedBox.shrink(),
     };
   }
 }
@@ -116,6 +156,8 @@ class _CardListBlockView extends ConsumerWidget {
     return Padding(
       padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
       child: Column(
+        // 每张都撑满：内容短的卡片原来缩在中间，和上面的图对不齐
+        crossAxisAlignment: CrossAxisAlignment.stretch,
         children: [
           for (final card in items)
             _CardItemView(card: card, onAction: onAction, busy: busy),
```

改 `frontend/lib/pages/plugins/widgets/plugin_chat_card_view.dart`：

```diff
--- a/frontend/lib/pages/plugins/widgets/plugin_chat_card_view.dart
+++ b/frontend/lib/pages/plugins/widgets/plugin_chat_card_view.dart
@@ -5,8 +5,9 @@ import '../../../models/plugin_page.dart';
 import '../../../services/link_opener.dart';
 import '../../../theme/app_theme.dart';
 import '../../../widgets/copy_actions.dart';
+import 'plugin_chart_view.dart';
 
-/// 聊天气泡中的插件卡片：只渲染 text / card_list / notice 三种积木
+/// 聊天气泡中的插件卡片：只渲染 text / card_list / notice / chart 四种积木
 class PluginChatCardView extends ConsumerWidget {
   const PluginChatCardView({
     super.key,
@@ -111,7 +112,11 @@ class PluginChatCardView extends ConsumerWidget {
           child: Text(text, style: AppText.caption.copyWith(color: warning ? c.warning : c.primary)),
         ),
       ),
-      // 聊天卡片只含以上三种；其他类型已被服务端校验拦截，此处防御性忽略
+      final ChartBlock chart => Padding(
+        padding: const EdgeInsets.fromLTRB(12, 8, 12, 6),
+        child: PluginChartView(chart: chart),
+      ),
+      // 聊天卡片只含以上四种；其他类型已被服务端校验拦截，此处防御性忽略
       _ => const SizedBox.shrink(),
     };
   }
```

- [ ] **Step 4: 跑测试和静态检查，确认通过**

```bash
cd frontend && flutter test test/plugin_block_view_test.dart test/message_bubble_plugin_card_test.dart test/plugin_page_test.dart test/plugin_catalog_pages_test.dart
dart analyze --no-fatal-warnings lib test
```

预期：

```text
+98: All tests passed!
```

静态检查没有 error 和 warning（info 级别的提示不算）。

- [ ] **Step 5: 勾上 tasks.md 的 3.4，提交**

```bash
git add frontend/lib/pages/plugins/plugin_page.dart \
  frontend/lib/pages/plugins/widgets/plugin_block_view.dart \
  frontend/lib/pages/plugins/widgets/plugin_chat_card_view.dart \
  frontend/test/message_bubble_plugin_card_test.dart \
  frontend/test/plugin_block_view_test.dart \
  frontend/test/plugin_page_test.dart \
  openspec/changes/add-record-charts/tasks.md
git commit -m "趋势图：插件页和聊天卡片里画图，记录卡片撑满一行，删除确认滚到看得见" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### Task 3.5: 新建最后一步画图

> **对应 tasks.md 3.5**：新建最后一步：点开插件的那一块先画图，记录只列 3 条；夹具 `plugin_scenes_zh.json` 换成后端真的返回的内容。验证：`flutter test test/plugin_builder_page_test.dart` 通过——"喝水"一路点到最后有柱子图和 3 条记录；"收集箱""每日一句"的这一块不变；对照线框 [F3]

**Files:**
- Modify: `frontend/lib/pages/plugins/widgets/builder/result_step.dart:7, 189, 209`
- Test: `frontend/test/fixtures/plugin_scenes_zh.json:1-5`
- Test: `frontend/test/plugin_builder_page_test.dart:8, 832-841`
- Modify: `openspec/changes/add-record-charts/tasks.md`（3.5 打勾）

**Interfaces:**
- Consumes: `PluginChartView`（3.2）；Task 2.4 的预览内容。
- Produces: 夹具 `test/fixtures/plugin_scenes_zh.json` 里 `log` 一组换成后端真的返回的内容，另外三组不变。

- [ ] **Step 1: 写会失败的测试**

改 `frontend/test/fixtures/plugin_scenes_zh.json`：

```diff
--- a/frontend/test/fixtures/plugin_scenes_zh.json
+++ b/frontend/test/fixtures/plugin_scenes_zh.json
@@ -1,8 +1,8 @@
 {
   "log": [
     {"type": "chat", "say": "刚喝了两杯水", "reply": "记好了", "card": {"title": "喝水记录", "blocks": [{"type": "text", "text": "已记下：杯数 2杯"}]}, "ai": false, "alsoAsk": "这周喝了多少水"},
-    {"type": "daily", "card": {"title": "喝水记录", "blocks": [{"type": "text", "text": "昨天 6 杯，这周一共 12 杯"}]}, "ai": false},
-    {"type": "page", "blocks": [{"type": "card_list", "items": [{"title": "杯数 2杯", "meta": "2026-12-24"}, {"title": "杯数 6杯", "meta": "2026-12-23"}, {"title": "杯数 6杯", "meta": "2026-12-22"}]}]}
+    {"type": "daily", "card": {"title": "喝水记录", "blocks": [{"type": "text", "text": "昨天 6 杯，这周一共 18 杯"}]}, "ai": false},
+    {"type": "page", "blocks": [{"type": "chart", "kind": "bar", "from": "2026-12-11", "to": "2026-12-24", "ticks": [0, 5, 10], "points": [{"day": "2026-12-11", "value": 4}, {"day": "2026-12-12", "value": 6}, {"day": "2026-12-13", "value": 6}, {"day": "2026-12-15", "value": 8}, {"day": "2026-12-16", "value": 4}, {"day": "2026-12-17", "value": 6}, {"day": "2026-12-18", "value": 6}, {"day": "2026-12-20", "value": 4}, {"day": "2026-12-21", "value": 8}, {"day": "2026-12-22", "value": 4}, {"day": "2026-12-23", "value": 6}, {"day": "2026-12-24", "value": 2}], "value": "5.3", "suffix": "杯一天", "unit": "杯", "note": "最近 14 天一共 64 杯，记了 12 天"}, {"type": "card_list", "items": [{"title": "杯数 2杯", "meta": "2026-12-24"}, {"title": "杯数 6杯", "meta": "2026-12-23"}, {"title": "杯数 4杯", "meta": "2026-12-22"}]}]}
   ],
   "daily": [
     {"type": "daily", "card": {"title": "每日一句", "blocks": [{"type": "text", "text": "先完成，再完美"}]}, "ai": false},
```

改 `frontend/test/plugin_builder_page_test.dart`：

```diff
--- a/frontend/test/plugin_builder_page_test.dart
+++ b/frontend/test/plugin_builder_page_test.dart
@@ -5,6 +5,7 @@ import 'package:flutter_test/flutter_test.dart';
 import 'package:mysecretary/models/plugin.dart';
 import 'package:mysecretary/models/recipe_draft.dart';
 import 'package:mysecretary/pages/plugins/plugin_builder_page.dart';
+import 'package:mysecretary/pages/plugins/widgets/plugin_chart_view.dart';
 import 'package:mysecretary/pages/plugins/widgets/builder/color_dots.dart';
 import 'package:mysecretary/pages/plugins/widgets/plugin_icon_view.dart';
 import 'package:mysecretary/providers/language_provider.dart';
@@ -829,16 +830,28 @@ void main() {
       expect(find.text('5/5'), findsOneWidget);
       expectInOrder(tester, [
         '平时聊天时', '刚喝了两杯水', '记好了', '已记下：杯数 2杯', '也可以问"这周喝了多少水"',
-        '每天第一次打开聊天时', '昨天 6 杯，这周一共 12 杯', '今天没看到的话，从明天开始',
-        '想翻以前的记录时', '杯数 2杯', '点聊天页左上角的按钮，再点"喝水记录"',
+        '每天第一次打开聊天时', '昨天 6 杯，这周一共 18 杯', '今天没看到的话，从明天开始',
+        '想翻以前的记录时', '最近 14 天一共 64 杯，记了 12 天', '杯数 2杯', '点聊天页左上角的按钮，再点"喝水记录"',
       ]);
-      expect(find.text('12-24'), findsOneWidget, reason: '日期只写月和日');
+      expect(find.text('12-24'), findsNWidgets(2), reason: '图的最后一天，和今天那条记录；日期只写月和日');
+    });
+
+    testWidgets('Scenario 最后一步也有图：先是图，下面只列 3 条记录，都在同一块里', (tester) async {
+      await open(tester, PurposeKind.log);
+      final chart = find.byType(PluginChartView);
+      expect(chart, findsOneWidget);
+      final records = [for (final text in ['杯数 2杯', '杯数 6杯', '杯数 4杯']) tester.getTopLeft(find.text(text)).dy];
+      expect([tester.getBottomLeft(chart).dy, ...records], [tester.getBottomLeft(chart).dy, ...records]..sort());
+      expect(find.textContaining(RegExp(r'^杯数 \d+杯$')), findsNWidgets(3));
+      expect(find.ancestor(of: chart, matching: find.byType(Card)), findsOneWidget);
+      expect(find.ancestor(of: find.text('杯数 4杯'), matching: find.byType(Card)), findsOneWidget);
     });
 
     testWidgets('每天给我一条：卡片，和想看全部内容时', (tester) async {
       await open(tester, PurposeKind.daily);
       expectInOrder(tester, ['每天第一次打开聊天时', '先完成，再完美', '想看全部内容时', '今天也要记得喝水', '难的事，拆小一点就不难了']);
       expect(find.text('平时聊天时'), findsNothing, reason: '没有的场合不显示');
+      expect(find.byType(PluginChartView), findsNothing, reason: '不记东西就没有图');
     });
 
     testWidgets('先存着：存一件事、看还有什么、安排到从这里拿走为止', (tester) async {
```

- [ ] **Step 2: 跑测试，确认按预期失败**

```bash
cd frontend && flutter test test/plugin_builder_page_test.dart
```

预期失败：

```text
× 最后一步：建好以后是这样 记东西：三个场合按顺序；Scenario 示例和说的话对得上
× 最后一步：建好以后是这样 Scenario 最后一步也有图：先是图，下面只列 3 条记录，都在同一块里
```

- [ ] **Step 3: 写实现**

改 `frontend/lib/pages/plugins/widgets/builder/result_step.dart`：

```diff
--- a/frontend/lib/pages/plugins/widgets/builder/result_step.dart
+++ b/frontend/lib/pages/plugins/widgets/builder/result_step.dart
@@ -4,6 +4,7 @@ import '../../../../l10n/l10n_ext.dart';
 import '../../../../models/plugin_page.dart';
 import '../../../../models/recipe_draft.dart';
 import '../../../../theme/app_theme.dart';
+import '../plugin_chart_view.dart';
 import '../plugin_chat_card_view.dart';
 import 'builder_controller.dart';
 import 'builder_flow.dart';
@@ -186,7 +187,7 @@ class _Bubble extends StatelessWidget {
   }
 }
 
-/// 点开插件看到的内容，一条一行，日期只写月和日
+/// 点开插件看到的内容：有图先画图，下面一条一行，日期只写月和日
 class _PageRows extends StatelessWidget {
   const _PageRows(this.blocks);
 
@@ -206,7 +207,10 @@ class _PageRows extends StatelessWidget {
     return BuilderCard(
       padding: const EdgeInsets.symmetric(horizontal: 12),
       child: Column(
+        crossAxisAlignment: CrossAxisAlignment.stretch,
         children: [
+          for (final chart in blocks.whereType<ChartBlock>())
+            Padding(padding: const EdgeInsets.only(top: 12, bottom: 8), child: PluginChartView(chart: chart)),
           for (final (i, (text, day)) in rows.indexed) ...[
             if (i > 0) const Divider(height: 1),
             Padding(
```

- [ ] **Step 4: 跑测试和静态检查，确认通过**

```bash
cd frontend && flutter test test/plugin_builder_page_test.dart
dart analyze --no-fatal-warnings lib test
```

预期：

```text
+103: All tests passed!
```

静态检查没有 error 和 warning（info 级别的提示不算）。

- [ ] **Step 5: 勾上 tasks.md 的 3.5，提交**

```bash
git add frontend/lib/pages/plugins/widgets/builder/result_step.dart \
  frontend/test/fixtures/plugin_scenes_zh.json \
  frontend/test/plugin_builder_page_test.dart \
  openspec/changes/add-record-charts/tasks.md
git commit -m "趋势图：新建最后一步里，点开插件那一块先画图" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

## 4. 网页版

### Task 4.1: 网页版画三种图

> **对应 tasks.md 4.1**：新文件 `web/src/chat/Chart.tsx` 画同样的三种图，颜色用 `theme.css` 的变量，不加依赖。验证：`cd web && npx vitest run src/chat/Chart.test.tsx` 通过——三种图各画出该有的点、柱子、格子和刻度；不认识的 `kind` 什么都不画；对照 `mockups/plugin-page.html` 编号 1、2、3

**Files:**
- Test（新建）: `web/src/chat/Chart.test.tsx`
- Create: `web/src/chat/Chart.tsx`
- Test（新建）: `web/src/chat/chart.fixtures.ts`
- Modify: `web/src/theme.css:81`
- Modify: `web/src/types.ts:15`
- Modify: `openspec/changes/add-record-charts/tasks.md`（4.1 打勾）

**Interfaces:**
- Consumes: Task 1.1 的 JSON 形状；`theme.css` 的变量。
- Produces: `types.ts` 的 `ChartBlock`；`chat/Chart.tsx` 的 `Chart({ chart })`（不认识的 `kind` 返回 null），按卡片的实际宽度画（`useWidth`、`heightAt`）；示例 `chat/chart.fixtures.ts`：`weight`、`water`、`checkin`。

- [ ] **Step 1: 写会失败的测试**

新建 `web/src/chat/Chart.test.tsx`：

```tsx
import { useLayoutEffect, useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { setLang } from '../i18n';
import { ChartBlock } from '../types';
import { Chart } from './Chart';
import { checkin, water, weight } from './chart.fixtures';

describe('图', () => {
  beforeEach(() => setLang('zh', false));
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  const show = (chart: object) => render(<Chart chart={chart as ChartBlock} />).container;
  const texts = (box: HTMLElement) => [...box.querySelectorAll('svg text')].map((e) => e.textContent);
  const at = (e: Element | null, ...names: string[]) => names.map((n) => Number(e?.getAttribute(n)));

  it('上面的文字照服务端给的：名字、大字和小字、说明；没有名字就不写', () => {
    expect(show({ ...weight, title: '体重' }).querySelector('.chart')?.textContent).toMatch(/^体重62\.4 公斤12-24，比 11-26 少了 1\.6 公斤/);
    cleanup();
    expect(show(weight).querySelector('.chart')?.textContent).toMatch(/^62\.4 公斤/);
  });

  it('折线：有数的日子连成一条线，最后一个点是圆点，左边写刻度，下面写头尾两天', () => {
    const box = show(weight);
    const line = box.querySelector('path.stroke')!.getAttribute('d')!;
    expect(line.match(/[ML]/g)).toHaveLength(3);
    expect(line.endsWith(at(box.querySelector('circle'), 'cx', 'cy').join(','))).toBe(true);
    expect(texts(box)).toEqual(['62', '63', '64', '11-26', '12-25']);
    expect(box.querySelectorAll('line.rule')).toHaveLength(3);
  });

  it('名字、小字、说明各有自己的样式名：颜色和粗细在 theme.css 里跟手机端对齐', () => {
    const box = show({ ...weight, title: '体重' });
    expect([...box.querySelectorAll('.chart > .weak, .chart > div > .weak')].map((e) => e.textContent)).toEqual(['体重', ' 公斤', '12-24，比 11-26 少了 1.6 公斤']);
    expect(box.querySelector('.name')?.textContent).toBe('体重');
    expect(box.querySelector('.big')?.textContent).toBe('62.4');
  });

  /** 图放在多宽的地方；to 是之后窗口变了 */
  const resizeTo = (width: number) => {
    let changed = () => {};
    const measured = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(width);
    vi.stubGlobal('ResizeObserver', class {
      constructor(run: () => void) { changed = run; }
      observe() {}
      disconnect() {}
    });
    return { to: (w: number) => { measured.mockReturnValue(w); act(changed); } };
  };

  it('手机上的卡片窄：图按实际的宽度画，字不跟着缩小；高度不变，两头的日期仍在图里', () => {
    const size = resizeTo(200);
    const box = show(water), svg = box.querySelector('svg')!;
    expect(at(svg, 'width', 'height')).toEqual([200, 160]);
    expect(svg.hasAttribute('viewBox')).toBe(false);
    expect(at(box.querySelector('line.rule'), 'x2')).toEqual([200]);
    size.to(260);
    expect(at(svg, 'width')).toEqual([260]);
    cleanup();
    resizeTo(200);
    const cells = show(checkin);
    expect(at(cells.querySelectorAll('rect')[6], 'x', 'width').reduce((a, b) => a + b)).toBeCloseTo(200, 1);
    cleanup();
    resizeTo(600);
    expect(at(show(checkin).querySelector('rect'), 'width')).toEqual([40]);
  });

  it('聊天按高度校正阅读位置时，图已经是最后的高度：手机上格子会矮一截', () => {
    resizeTo(200);
    let seen = '';
    const Chat = ({ chart }: { chart: ChartBlock }) => {
      const box = useRef<HTMLDivElement>(null);
      useLayoutEffect(() => { seen = box.current!.querySelector<HTMLElement>('.plot')!.style.height; });
      return <div ref={box}><Chart chart={chart} /></div>;
    };
    for (const chart of [checkin, water]) {
      const { container, unmount } = render(<Chat chart={chart} />);
      expect(seen).toBe(`${container.querySelector('svg')!.getAttribute('height')}px`);
      unmount();
    }
  });

  it('只有一天有数：只有一个点，没有线', () => {
    const box = show({ ...weight, points: weight.points.slice(-1) });
    expect(box.querySelector('path.stroke')).toBeNull();
    expect(box.querySelectorAll('circle')).toHaveLength(1);
  });

  it('柱子：一天一根，没记的那天空着，从 0 画起，负数往下', () => {
    expect(show(water).querySelectorAll('.mark')).toHaveLength(12);
    cleanup();
    const box = show({ ...water, ticks: [-5, 0, 5], points: [{ day: '2026-12-12', value: 3 }, { day: '2026-12-13', value: -3 }] });
    const [zero] = at(box.querySelectorAll('line.rule')[1], 'y1');
    // 每根的路径：从 0 那条线竖着走到快到头的地方，再往外拐个圆角、横过去。拐的方向反了，圆角就凹进去
    const [up, down] = [...box.querySelectorAll('.mark')].map((e) => /^M([\d.]+),([\d.]+)V([\d.]+)q0,(-?[\d.]+) /.exec(e.getAttribute('d')!)!.slice(1).map(Number));
    expect([up[1], down[1]]).toEqual([zero, zero]);
    const [top, bottom] = at(box.querySelectorAll('line.rule')[2], 'y1').concat(at(box.querySelectorAll('line.rule')[0], 'y1'));
    expect(up[2] + up[3]).toBeCloseTo(zero - (zero - top) * 3 / 5, 1);
    expect(down[2] + down[3]).toBeCloseTo(zero + (bottom - zero) * 3 / 5, 1);
    expect([up[3] < 0, down[3] > 0]).toEqual([true, true]);
  });

  it('柱子再少也不超过 24 宽；左边留的地方跟着最长的刻度走', () => {
    const wide = show({ ...water, from: '2026-12-24', points: water.points.slice(-2) }).querySelector('.mark')!.getAttribute('d')!;
    const [r, across] = /q0,-?[\d.]+ ([\d.]+),-?[\d.]+h([\d.]+)/.exec(wide)!.slice(1).map(Number);
    expect(across + 2 * r).toBeCloseTo(24);
    cleanup();
    const grid = (ticks: number[]) => { const [x] = at(show({ ...water, ticks }).querySelector('line.rule'), 'x1'); cleanup(); return x; };
    expect(grid([0, 50_000, 100_000]) - grid([0, 5, 10])).toBeCloseTo(4 * 7);
  });

  it('格子：一行一周，做了的打勾，其余写几号，这周还没到的两天只有边框', () => {
    const box = show(checkin);
    expect(texts(box).slice(0, 7)).toEqual(['一', '二', '三', '四', '五', '六', '日']);
    expect(box.querySelectorAll('rect.mark')).toHaveLength(3);
    expect(box.querySelectorAll('path.tick')).toHaveLength(3);
    expect(box.querySelectorAll('rect.blank')).toHaveLength(30);
    expect(box.querySelectorAll('rect.future')).toHaveLength(2);
    expect(texts(box).slice(7)).toHaveLength(32);
    expect(texts(box).slice(-3)).toEqual(['25', '26', '27']);
    cleanup();
    setLang('en', false);
    expect(texts(show(checkin)).slice(0, 7)).toEqual(['M', 'T', 'W', 'T', 'F', 'S', 'S']);
  });

  it('起始日不是周一：前面空着，还是从那一周的周一排起', () => {
    const box = show({ ...checkin, from: '2026-11-25' });
    const cells = [...box.querySelectorAll('rect')];
    const [x, y, width] = at(cells[0], 'x', 'y', 'width');
    expect(x).toBeCloseTo(2 * (width + 4), 1);
    expect(at(cells[5], 'x')[0]).toBe(0);
    expect(at(cells[5], 'y')[0]).toBeGreaterThan(y);
    expect(cells).toHaveLength(33);
  });

  it('起止是同一天、一个数都没有：不出错，也没有算坏的数', () => {
    for (const chart of [{ ...weight, from: '2026-12-25', points: [{ day: '2026-12-25', value: 63 }] }, { ...weight, points: [] }, { ...water, points: [] }]) {
      expect(show(chart).innerHTML).not.toContain('NaN');
      cleanup();
    }
  });

  it('Scenario 不认识的图：什么都不画', () => {
    expect(show({ ...weight, kind: 'radar' }).innerHTML).toBe('');
  });
});
```

新建 `web/src/chat/chart.fixtures.ts`：

```ts
import { ChartBlock } from '../types';

const points = (from: string, values: (number | null)[]) => values.flatMap((value, i) =>
  (value === null ? [] : [{ day: new Date(Date.parse(from) + i * 864e5).toISOString().slice(0, 10), value }]));
// 今天是 2026-12-25 星期五；数和文字照后端 recipe-chart.ts 真的会给的
export const weight: ChartBlock = {
  type: 'chart', kind: 'line', value: '62.4', suffix: '公斤', unit: '公斤', note: '12-24，比 11-26 少了 1.6 公斤',
  from: '2026-11-26', to: '2026-12-25', ticks: [62, 63, 64],
  points: [{ day: '2026-11-26', value: 64 }, { day: '2026-12-08', value: 63.5 }, { day: '2026-12-24', value: 62.4 }],
};
export const water: ChartBlock = {
  type: 'chart', kind: 'bar', value: '5.9', suffix: '杯一天', unit: '杯', note: '最近 14 天一共 71 杯，记了 12 天',
  from: '2026-12-12', to: '2026-12-25', ticks: [0, 5, 10], points: points('2026-12-12', [6, 5, 7, null, 8, 6, 4, 6, null, 7, 5, 6, 8, 3]),
};
export const checkin: ChartBlock = {
  type: 'chart', kind: 'month', value: '1', suffix: '天连续', note: '最近 5 周做了 3 天', from: '2026-11-23', to: '2026-12-25',
  points: [{ day: '2026-12-21', value: 1 }, { day: '2026-12-22', value: 1 }, { day: '2026-12-23', value: 0 }, { day: '2026-12-24', value: 1 }],
};
```

- [ ] **Step 2: 跑测试，确认按预期失败**

```bash
cd web && npx vitest run src/chat/Chart.test.tsx
```

预期失败：

```text
Error: Failed to resolve import "./Chart" from "src/chat/Chart.test.tsx". Does the file exist?
Test Files  1 failed (1)
Tests  no tests
```

- [ ] **Step 3: 写实现**

新建 `web/src/chat/Chart.tsx`：

```tsx
import { useLayoutEffect, useRef, useState } from 'react';
import { getLang } from '../i18n';
import { ChartBlock } from '../types';

// 插件卡片里的图，样子和手机端的 plugin_chart_view.dart 一致：宽度跟着卡片，字号、线宽和高度不变
const WIDTH = 300, HEIGHT = 140, FOOT = 20, LEFT = 8, DOT = 4.5, GAP = 4, HEAD = 20;
const DAY = 864e5;
const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
const dayAt = (chart: ChartBlock, i: number) => new Date(Date.parse(chart.from) + i * DAY).toISOString().slice(0, 10);
const round = (n: number) => Math.round(n * 100) / 100;

/** 第一天是星期几，周一是 0：格子前面空几格 */
const leadOf = (chart: ChartBlock) => (new Date(chart.from).getUTCDay() + 6) % 7;
const rowsOf = (chart: ChartBlock) => Math.ceil((leadOf(chart) + days(chart.from, chart.to) + 1) / 7);
/** 这么宽时一个格子多大 */
const cellAt = (width: number) => Math.min(40, (width - 6 * GAP) / 7);
/** 这么宽时图多高：折线和柱子不变，格子跟着宽度走 */
const heightAt = (chart: ChartBlock, width: number) =>
  (chart.kind === 'month' ? round(HEAD + rowsOf(chart) * (cellAt(width) + GAP) - GAP) : HEIGHT + FOOT);

/** 这块地方有多宽，量不到时按 300。画到屏幕上之前就量好，不会先画宽的再缩一下；之后窗口变了再量 */
function useWidth(chart: ChartBlock) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(WIDTH);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const now = el.clientWidth || WIDTH;
      // 高度当场定下来，不等重画：聊天翻出更早的消息时，紧接着就要按高度把阅读位置挪回去
      el.style.height = `${heightAt(chart, now)}px`;
      setWidth(now);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [chart]);
  return [box, width] as const;
}

export function Chart({ chart }: { chart: ChartBlock }) {
  const [box, width] = useWidth(chart);
  // 以后新加的画法，旧页面跳过
  if (!['line', 'bar', 'month'].includes(chart.kind)) return null;
  return (
    <div className="chart">
      {chart.title && <div className="weak name">{chart.title}</div>}
      <div><b className="big">{chart.value}</b>{chart.suffix && <span className="weak"> {chart.suffix}</span>}</div>
      {chart.note && <div className="weak">{chart.note}</div>}
      <div ref={box} className="plot">{chart.kind === 'month' ? <Cells chart={chart} width={width} /> : <Lines chart={chart} width={width} />}</div>
    </div>
  );
}

/** 一根柱子：贴着 0 的那头是平的，另一头是圆角，负数往下 */
function bar(x: number, width: number, zero: number, end: number) {
  const r = round(Math.min(4, width / 2, Math.abs(end - zero))), back = end < zero ? r : -r;
  return `M${x},${zero}V${round(end + back)}q0,${-back} ${r},${-back}h${round(width - 2 * r)}q${r},0 ${r},${back}V${zero}z`;
}

// 折线和柱子
function Lines({ chart, width }: { chart: ChartBlock; width: number }) {
  const ticks = chart.ticks ?? [];
  // 左边留的宽度跟着最长的刻度走，一个数字约 7
  const left = LEFT + Math.max(...ticks.map((v) => String(v).length)) * 7;
  const isLine = chart.kind === 'line', right = width - (isLine ? DOT : 0);
  const count = days(chart.from, chart.to) + 1;
  const slot = (right - left) / (isLine ? Math.max(1, count - 1) : count);
  const y = (v: number) => round(HEIGHT - (HEIGHT - DOT) * (v - ticks[0]) / (ticks[ticks.length - 1] - ticks[0]));
  const marks = chart.points.map((p) => ({ ...p, i: days(chart.from, p.day) }));
  const dots = marks.map((p) => [round(left + slot * p.i), y(p.value)]);
  const thick = round(Math.min(24, slot * 0.68));
  const dot = dots[dots.length - 1];
  return (
    <svg width={width} height={HEIGHT + FOOT}>
      {ticks.map((v) => <line key={v} className="rule" x1={left} x2={width} y1={y(v)} y2={y(v)} />)}
      {ticks.map((v) => <text key={v} x={left - 6} y={y(v) + 4} textAnchor="end">{v}</text>)}
      <text x={left} y={HEIGHT + FOOT - 4}>{chart.from.slice(5)}</text>
      <text x={width} y={HEIGHT + FOOT - 4} textAnchor="end">{chart.to.slice(5)}</text>
      {isLine ? (
        <>
          {dots.length > 1 && <path className="stroke" d={`M${dots.map((d) => d.join(',')).join('L')}`} />}
          {dot && <circle className="mark" cx={dot[0]} cy={dot[1]} r={DOT} />}
        </>
      ) : marks.map((p) => (
        <path key={p.day} className="mark" d={bar(round(left + slot * p.i + (slot - thick) / 2), thick, y(0), y(p.value))} />
      ))}
    </svg>
  );
}

// 一行一周，从周一排起；最后一周还没到的日子只有边框
function Cells({ chart, width }: { chart: ChartBlock; width: number }) {
  const cell = cellAt(width), step = cell + GAP, lead = leadOf(chart), rows = rowsOf(chart);
  const count = days(chart.from, chart.to) + 1;
  const value = new Map(chart.points.map((p) => [p.day, p.value]));
  const locale = getLang() === 'zh' ? 'zh-CN' : 'en-US';
  const place = (i: number) => [round((lead + i) % 7 * step), round(HEAD + Math.floor((lead + i) / 7) * step)];
  return (
    <svg width={width} height={heightAt(chart, width)}>
      {/* 2024-01-01 是星期一 */}
      {Array.from({ length: 7 }, (_, i) => (
        <text key={`w${i}`} x={round(i * step + cell / 2)} y={12} textAnchor="middle">
          {new Date(Date.UTC(2024, 0, 1 + i)).toLocaleDateString(locale, { weekday: 'narrow', timeZone: 'UTC' })}
        </text>
      ))}
      {Array.from({ length: rows * 7 - lead }, (_, i) => {
        const day = dayAt(chart, i), done = value.get(day) === 1, [x, y] = place(i);
        return (
          <g key={day}>
            <rect className={done ? 'mark' : i < count ? 'blank' : 'future'} x={x} y={y} width={round(cell)} height={round(cell)} rx={8} />
            {done
              ? <path className="tick" d={`M${round(x + cell * 0.3)},${round(y + cell * 0.52)}l${round(cell * 0.15)},${round(cell * 0.15)}l${round(cell * 0.25)},${round(-cell * 0.3)}`} />
              : <text className="day" x={round(x + cell / 2)} y={round(y + cell / 2 + 4)} textAnchor="middle">{Number(day.slice(8))}</text>}
          </g>
        );
      })}
    </svg>
  );
}
```

改 `web/src/theme.css`：

```diff
--- a/web/src/theme.css
+++ b/web/src/theme.css
@@ -78,6 +78,13 @@ dialog .notes{max-height:40dvh;overflow:auto;overflow-wrap:anywhere}
   .me .bubble>.copybox,.me .bubble>.copybox>.copy{color:var(--text2)}
   .card .copyable>.copybox{top:-2px;flex-direction:column-reverse;padding-left:28px} /* 28 = 卡片和气泡的内边距加边框 */
 }
+/* 插件卡片里的图 */
+.chart{padding:4px 0;white-space:normal}.chart .big{font-weight:600;font-size:20px;line-height:1.3}
+.chart .weak{color:var(--text2)}.chart .name{font-weight:600}
+.plot{position:relative;width:300px;max-width:100%;margin-top:8px}.plot svg{display:block;overflow:visible}
+.plot text{fill:var(--weak);font-size:11px;font-weight:500}.plot .day{fill:var(--text2)}
+.plot .rule{stroke:var(--border)}.plot .mark{fill:var(--primary)}.plot .blank{fill:var(--border)}.plot .future{fill:none;stroke:var(--border)}
+.plot .stroke,.plot .tick{fill:none;stroke:var(--primary);stroke-width:2;stroke-linecap:round;stroke-linejoin:round}.plot .tick{stroke:var(--on-primary)}
 /* 反馈和关于 */
 .form{display:flex;flex-direction:column;gap:8px;padding:12px 16px}.form p{margin:0}.count{text-align:right}
 .submit{position:sticky;bottom:0;display:flex;flex-direction:column;gap:8px;padding:8px 0;background:var(--background)}
```

改 `web/src/types.ts`：

```diff
--- a/web/src/types.ts
+++ b/web/src/types.ts
@@ -12,6 +12,11 @@ export type Task = {
   startTime: string | null; endTime: string | null; estimatedDurationMin: number | null; status: number;
 };
 export type CardBlock = { type: string; title?: string; text?: string; items?: CardItem[] };
+// 图：数、文字和刻度都是服务端算好的。points 只有有数的日子，格子（month）里 1 是做了、0 是没做
+export type ChartBlock = {
+  type: 'chart'; kind: 'line' | 'bar' | 'month'; title?: string; value: string; suffix?: string; unit?: string; note?: string;
+  from: string; to: string; ticks?: number[]; points: { day: string; value: number }[];
+};
 // copy_text：专供复制的全文，不显示在卡片上
 export type CardItem = { title?: string; body?: string; meta?: string; link?: { url: string }; copy_text?: string };
 export type Message = {
```

- [ ] **Step 4: 跑测试和静态检查，确认通过**

```bash
cd web && npx vitest run src/chat/Chart.test.tsx
npx tsc -b && npm run lint
```

预期：

```text
Test Files  1 passed (1)
Tests  12 passed (12)
```

类型检查没有输出、退出码 0；lint 不多出警告。

- [ ] **Step 5: 勾上 tasks.md 的 4.1，提交**

```bash
git add openspec/changes/add-record-charts/tasks.md \
  web/src/chat/Chart.test.tsx \
  web/src/chat/Chart.tsx \
  web/src/chat/chart.fixtures.ts \
  web/src/theme.css \
  web/src/types.ts
git commit -m "趋势图：网页版画折线、柱子和格子" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### Task 4.2: 网页版选一天看数、能复制

> **对应 tasks.md 4.2**：聊天卡片里画图：鼠标移到、点、左右键选到某一天显示那天的数；图上的文字能复制。验证：`npx vitest run src/chat` 通过——规格 `web/chat`「卡片里有图」；键盘能选到每一天；`npm run lint && npm run build` 通过；对照线框 [F4]

**Files:**
- Test: `web/src/chat/Chart.test.tsx:1-3, 142`
- Modify: `web/src/chat/Chart.tsx:1-2, 21, 48-52, 75-90, 101-119`
- Test: `web/src/chat/Chat.test.tsx:7, 133`
- Modify: `web/src/chat/Chat.tsx:6, 41-48`
- Modify: `web/src/i18n.ts:46, 104`
- Modify: `web/src/theme.css:84-86`
- Modify: `web/src/types.ts:14`
- Modify: `openspec/changes/add-record-charts/tasks.md`（4.2 打勾）

**Interfaces:**
- Consumes: `Chart`、`ChartBlock`、`useWidth`、`heightAt`（4.1）；`CopyButton`（`copy.tsx`）。
- Produces: 图自己带「复制」按钮（`Chart` 外层是 `.chart.copyable`），`Chat.tsx` 里直接放 `<Chart>`；`CardBlock` 改成 `ChartBlock | { type: 'text' | 'notice'; text } | { type: 'card_list'; items }`；词条 `notSaved`、`didIt`、`didNot`。

- [ ] **Step 1: 写会失败的测试**

改 `web/src/chat/Chart.test.tsx`：

```diff
--- a/web/src/chat/Chart.test.tsx
+++ b/web/src/chat/Chart.test.tsx
@@ -1,6 +1,6 @@
 import { useLayoutEffect, useRef } from 'react';
 import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
-import { act, cleanup, render } from '@testing-library/react';
+import { act, cleanup, fireEvent, render } from '@testing-library/react';
 import { setLang } from '../i18n';
 import { ChartBlock } from '../types';
 import { Chart } from './Chart';
@@ -139,6 +139,176 @@ describe('图', () => {
     }
   });
 
+  describe('选一天看那天的数', () => {
+    /** 没有量宽度的浏览器里图是 300 宽，坐标可以直接用 */
+    const open = (chart: ChartBlock) => {
+      const box = show(chart), svg = box.querySelector('svg')!;
+      const [width, height] = at(svg, 'width', 'height');
+      svg.getBoundingClientRect = () => ({ left: 0, top: 0, width, height, right: width, bottom: height, x: 0, y: 0, toJSON: () => '' });
+      const move = (x: number, y = 50) => fireEvent.pointerMove(svg, { clientX: x, clientY: y, pointerType: 'mouse' });
+      return { box, svg, move, tip: () => box.querySelector('.tip')?.textContent ?? null };
+    };
+
+    it('折线：鼠标移过去显示那天的数，没记的取最近有数的那天；移开就收起', () => {
+      const { svg, move, tip, box } = open(weight);
+      expect(tip()).toBeNull();
+      move(150);
+      expect(tip()).toBe('63.5 公斤12-08');
+      expect(box.querySelectorAll('line.cross')).toHaveLength(1);
+      // 12-08 是折线上三个点里中间那个：圆点和竖线都挪到它那里
+      const middle = box.querySelector('path.stroke')!.getAttribute('d')!.slice(1).split('L')[1].split(',').map(Number);
+      expect(at(box.querySelector('circle'), 'cx', 'cy')).toEqual(middle);
+      expect(at(box.querySelector('line.cross'), 'x1')).toEqual([middle[0]]);
+      move(299);
+      expect(tip()).toBe('62.4 公斤12-24');
+      fireEvent.pointerLeave(svg, { pointerType: 'mouse' });
+      expect(tip()).toBeNull();
+    });
+
+    it('柱子：没记的那天写没记，选中的那根变淡', () => {
+      const { move, tip, box } = open(water);
+      const bars = [...box.querySelectorAll('.mark')], fourth = bars[3];
+      const left = Number(/^M([\d.]+)/.exec(fourth.getAttribute('d')!)![1]);
+      move(left + 2);
+      expect(tip()).toBe('8 杯12-16');
+      expect(bars.filter((b) => b.classList.contains('dim'))).toEqual([fourth]);
+      move(left - 20);
+      expect(tip()).toBe('没记12-15');
+    });
+
+    it('格子：做了、没做、没记分得清，还没到的日子没有反应', () => {
+      const { move, tip, box } = open(checkin);
+      const cells = [...box.querySelectorAll('rect')];
+      const over = (day: string) => {
+        const cell = cells[(Date.parse(day) - Date.parse(checkin.from)) / 864e5];
+        move(Number(cell.getAttribute('x')) + 5, Number(cell.getAttribute('y')) + 5);
+      };
+      for (const [day, said] of [['2026-12-24', '做了12-24'], ['2026-12-23', '没做12-23'], ['2026-12-20', '没记12-20'], ['2026-12-26', '没记12-20']]) {
+        over(day);
+        expect(tip()).toBe(said);
+      }
+      over('2026-12-22');
+      expect(box.querySelectorAll('.dim')).toHaveLength(1);
+      expect(box.querySelector('.dim')).toBe(cells[(Date.parse('2026-12-22') - Date.parse(checkin.from)) / 864e5]);
+    });
+
+    it('图画得窄时，选到的还是鼠标下面那天', () => {
+      resizeTo(200);
+      const { box, move, tip } = open(water);
+      move(198);
+      expect(tip()).toBe('3 杯12-25');
+      move(Number(/^M([\d.]+)/.exec(box.querySelectorAll('.mark')[3].getAttribute('d')!)![1]) + 1);
+      expect(tip()).toBe('8 杯12-16');
+    });
+
+    it('点最左、最右那天：提示一边对齐，文字多长都不出图的边', () => {
+      const { box, move } = open(water);
+      const place = () => { const { left, transform } = box.querySelector<HTMLElement>('.tip')!.style; return [parseFloat(left), parseFloat(transform.slice('translate(-'.length))]; };
+      move(299);
+      expect(place()[0]).toBeGreaterThan(90);
+      expect(place()[1]).toBe(place()[0]);
+      move(0);
+      expect(place()[0]).toBeLessThan(15);
+      expect(place()[1]).toBe(place()[0]);
+    });
+
+    /** 手指在图上按下、挪几下、抬起，和手机浏览器给的事件一样：抬起后才有点击；被当成滚动时没有抬起和点击，只有取消 */
+    const touch = (svg: Element, points: number[][], end: 'up' | 'cancel' = 'up') => {
+      const on = ([x, y]: number[]) => ({ clientX: x, clientY: y, pointerType: 'touch' });
+      fireEvent.pointerDown(svg, on(points[0]));
+      for (const p of points.slice(1)) fireEvent.pointerMove(svg, on(p));
+      if (end === 'cancel') fireEvent.pointerCancel(svg, on(points[points.length - 1]));
+      else fireEvent.pointerUp(svg, on(points[points.length - 1]));
+      fireEvent.pointerLeave(svg, { pointerType: 'touch' });
+      if (end === 'up') { fireEvent.focus(svg); fireEvent.click(svg, on(points[points.length - 1])); }
+    };
+
+    it('触屏点一下就显示，手指抬起后还留着；再点一次收起，点图外面也收起', () => {
+      const { svg, tip } = open(water);
+      touch(svg, [[299, 50]]);
+      expect(tip()).toBe('3 杯12-25');
+      touch(svg, [[299, 50]]);
+      expect(tip()).toBeNull();
+      touch(svg, [[299, 50]]);
+      expect(tip()).toBe('3 杯12-25');
+      fireEvent.pointerDown(document.body, { pointerType: 'touch' });
+      expect(tip()).toBeNull();
+    });
+
+    it('触屏上竖着滑是要滚动页面：经过图时不弹出提示', () => {
+      for (const chart of [weight, water, checkin]) {
+        const { svg, tip } = open(chart);
+        touch(svg, [[150, 90], [151, 80]], 'cancel');
+        expect(tip()).toBeNull();
+        cleanup();
+      }
+    });
+
+    it('触屏上按住横着滑：折线和柱子一天一天跟着变，松手后还留着；竖着滑仍归页面', () => {
+      const { svg, tip } = open(water);
+      touch(svg, [[100, 50], [120, 50], [299, 52]]);
+      expect(tip()).toBe('3 杯12-25');
+      expect(svg.classList.contains('slide')).toBe(true);
+      cleanup();
+      expect(open(checkin).svg.classList.contains('slide')).toBe(false);
+    });
+
+    it('点还没到的日子、点星期那一行：没有反应，也不会因为得到焦点就跳出最后一天', () => {
+      for (const pointerType of ['touch', 'mouse']) {
+        const { svg, tip } = open(checkin);
+        for (const [x, y] of [[290, 220], [20, 8]]) {
+          fireEvent.pointerDown(svg, { clientX: x, clientY: y, pointerType });
+          fireEvent.focus(svg);
+          fireEvent.pointerUp(svg, { clientX: x, clientY: y, pointerType });
+          fireEvent.click(svg, { clientX: x, clientY: y });
+          expect(tip()).toBeNull();
+        }
+        cleanup();
+      }
+    });
+
+    it.each([['折线', weight, ['62.4 公斤12-24', '63.5 公斤12-08', '64 公斤11-26', '64 公斤11-26']], ['柱子', water, ['3 杯12-25', '8 杯12-24', '6 杯12-23', '5 杯12-22']]])(
+      '%s：键盘左右键选得到每一天，到头就停', (_, chart, said) => {
+        const { svg, tip } = open(chart);
+        expect(svg.getAttribute('tabindex')).toBe('0');
+        fireEvent.focus(svg);
+        for (const words of said) {
+          expect(tip()).toBe(words);
+          fireEvent.keyDown(svg, { key: 'ArrowLeft' });
+        }
+        fireEvent.blur(svg);
+        expect(tip()).toBeNull();
+      });
+
+    it('按着 Alt、Cmd、Ctrl 的左右键是浏览器的后退、前进，不拦', () => {
+      const { svg, tip } = open(water);
+      fireEvent.focus(svg);
+      for (const held of [{ altKey: true }, { metaKey: true }, { ctrlKey: true }]) {
+        expect(fireEvent.keyDown(svg, { key: 'ArrowLeft', ...held })).toBe(true);
+      }
+      expect(tip()).toBe('3 杯12-25');
+      expect(fireEvent.keyDown(svg, { key: 'ArrowLeft' })).toBe(false);
+      expect(tip()).toBe('8 杯12-24');
+    });
+
+    it('鼠标点过、移开以后再按左右键，从最后一天选起', () => {
+      const { svg, tip } = open(water);
+      fireEvent.focus(svg);
+      fireEvent.pointerLeave(svg, { pointerType: 'mouse' });
+      expect(tip()).toBeNull();
+      fireEvent.keyDown(svg, { key: 'ArrowLeft' });
+      expect(tip()).toBe('3 杯12-25');
+    });
+
+    it('图上面的文字能复制', () => {
+      expect(show(weight).querySelector('.chart > .copybox button')?.textContent).toBe('复制');
+    });
+
+    it('读屏念得到上面的文字和每天的数', () => {
+      expect(open(checkin).svg.getAttribute('aria-label')).toBe('1 天连续\n最近 5 周做了 3 天\n12-21 做了\n12-22 做了\n12-23 没做\n12-24 做了');
+    });
+  });
+
   it('Scenario 不认识的图：什么都不画', () => {
     expect(show({ ...weight, kind: 'radar' }).innerHTML).toBe('');
   });
```

改 `web/src/chat/Chat.test.tsx`：

```diff
--- a/web/src/chat/Chat.test.tsx
+++ b/web/src/chat/Chat.test.tsx
@@ -4,6 +4,7 @@ import { useEffect } from 'react';
 import { setLang, t } from '../i18n';
 import { Message, User } from '../types';
 import { Chat, MessageText, shouldSend } from './Chat';
+import { weight } from './chart.fixtures';
 import { ChatProvider, useChat } from './store';
 
 describe('聊天呈现', () => {
@@ -130,6 +131,21 @@ describe('聊天界面', () => {
     expect(container.querySelector('.card')?.textContent).toContain('来源');
   });
 
+  it('Scenario 卡片里有图：画出来，图上面的文字能复制；不认识的积木跳过，不留空的复制按钮', async () => {
+    const writeText = vi.fn().mockResolvedValue(undefined);
+    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
+    const blocks = [weight, { type: 'text', text: '点"打开插件"看全部' }, { type: 'gauge', value: 3 }];
+    history = [msg(1, { content: '比上个月少了 1.6 公斤', pluginCards: [{ pluginId: 'u-abcd1234', pluginName: '体重记录', card: { blocks: blocks as never } }] })];
+    const { container } = await show();
+    const card = container.querySelector('.card')!;
+    expect(card.querySelectorAll('svg')).toHaveLength(1);
+    expect(card.textContent).toContain('点"打开插件"看全部');
+    const copies = [...card.querySelectorAll('button')];
+    expect(copies).toHaveLength(2);
+    fireEvent.click(copies[0]);
+    await waitFor(() => expect(writeText).toHaveBeenCalledWith('62.4 公斤\n12-24，比 11-26 少了 1.6 公斤'));
+  });
+
   // jsdom 不排版：每条消息高 100，流式气泡另按文字长度增高，可视区高 500
   beforeEach(() => {
     const rows = (box: Element) => [...box.querySelectorAll('.msg')];
```

- [ ] **Step 2: 跑测试，确认按预期失败**

```bash
cd web && npx vitest run src/chat
```

预期失败：

```text
× 折线：鼠标移过去显示那天的数，没记的取最近有数的那天；移开就收起
× 柱子：没记的那天写没记，选中的那根变淡
× 格子：做了、没做、没记分得清，还没到的日子没有反应
× 图画得窄时，选到的还是鼠标下面那天
× 点最左、最右那天：提示一边对齐，文字多长都不出图的边
× 触屏点一下就显示，手指抬起后还留着；再点一次收起，点图外面也收起
× 触屏上按住横着滑：折线和柱子一天一天跟着变，松手后还留着；竖着滑仍归页面
× 折线：键盘左右键选得到每一天，到头就停
× 柱子：键盘左右键选得到每一天，到头就停
× 按着 Alt、Cmd、Ctrl 的左右键是浏览器的后退、前进，不拦
× 鼠标点过、移开以后再按左右键，从最后一天选起
× 图上面的文字能复制
× 读屏念得到上面的文字和每天的数
× Scenario 卡片里有图：画出来，图上面的文字能复制；不认识的积木跳过，不留空的复制按钮
AssertionError: expected null to be '63.5 公斤12-08' // Object.is equality
AssertionError: expected null to be '8 杯12-16' // Object.is equality
AssertionError: expected null to be '做了12-24' // Object.is equality
AssertionError: expected null to be '3 杯12-25' // Object.is equality
Test Files  2 failed | 1 passed (3)
Tests  14 failed | 51 passed (65)
```

- [ ] **Step 3: 写实现**

改 `web/src/chat/Chart.tsx`：

```diff
--- a/web/src/chat/Chart.tsx
+++ b/web/src/chat/Chart.tsx
@@ -1,5 +1,6 @@
-import { useLayoutEffect, useRef, useState } from 'react';
-import { getLang } from '../i18n';
+import { useEffect, useLayoutEffect, useRef, useState } from 'react';
+import { CopyButton } from '../copy';
+import { getLang, t } from '../i18n';
 import { ChartBlock } from '../types';
 
 // 插件卡片里的图，样子和手机端的 plugin_chart_view.dart 一致：宽度跟着卡片，字号、线宽和高度不变
@@ -18,6 +19,83 @@ const cellAt = (width: number) => Math.min(40, (width - 6 * GAP) / 7);
 const heightAt = (chart: ChartBlock, width: number) =>
   (chart.kind === 'month' ? round(HEAD + rowsOf(chart) * (cellAt(width) + GAP) - GAP) : HEIGHT + FOOT);
 
+/** 图上面的文字，各占一行：复制和读屏都用它 */
+const chartText = (c: ChartBlock) => [c.title, [c.value, c.suffix].filter(Boolean).join(' '), c.note].filter(Boolean).join('\n');
+
+/** 那一天的数怎么说；没有数的是没记 */
+function said(chart: ChartBlock, day: string) {
+  const value = chart.points.find((p) => p.day === day)?.value;
+  if (value === undefined) return t('notSaved');
+  return chart.kind === 'month' ? t(value === 1 ? 'didIt' : 'didNot') : [value, chart.unit].filter((x) => x !== undefined).join(' ');
+}
+
+/**
+ * 选某一天：鼠标移上去、手指点或者横着滑、键盘左右键。order 是能选的那几天，at 把图里的位置换成哪一天（点在空处是 null），
+ * anchor 是提示指着的地方
+ */
+function usePick(chart: ChartBlock, width: number, order: string[], at: (x: number, y: number) => string | null | undefined, anchor: (day: string) => number[]) {
+  const [day, setDay] = useState<string | null>(null);
+  const svg = useRef<SVGSVGElement>(null);
+  // 按下去的地方，和有没有横着滑起来；点完清掉，之后再得到焦点就是键盘来的
+  const press = useRef<{ x: number; y: number; slid: boolean } | null>(null);
+  const slides = chart.kind !== 'month', height = heightAt(chart, width);
+  const dayOf = (e: React.PointerEvent) => {
+    const box = svg.current!.getBoundingClientRect();
+    return at(e.clientX - box.left, e.clientY - box.top);
+  };
+  // 点图外面就收起：手机上点别处，图不一定会失去焦点
+  useEffect(() => {
+    if (!day) return;
+    const away = (e: Event) => { if (!svg.current?.contains(e.target as Node)) setDay(null); };
+    document.addEventListener('pointerdown', away);
+    return () => document.removeEventListener('pointerdown', away);
+  }, [day]);
+  const move = (e: React.PointerEvent) => {
+    const from = press.current;
+    if (e.pointerType !== 'mouse') {
+      // 手指竖着滑是要滚动页面；横着滑起来才一天一天跟着变，格子不接横滑
+      const across = from ? Math.abs(e.clientX - from.x) : 0;
+      if (!from || !slides || !(from.slid ||= across > 6 && across > Math.abs(e.clientY - from.y))) return;
+    }
+    const next = dayOf(e);
+    if (next) setDay(next);
+  };
+  const lift = (e: React.PointerEvent) => {
+    if (e.pointerType === 'mouse') return;
+    if (press.current?.slid) { press.current = null; return; }
+    const next = dayOf(e);
+    if (next) setDay((now) => (now === next ? null : next)); // 再点一次收起
+  };
+  const step = (e: React.KeyboardEvent) => {
+    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
+    if (!by || e.altKey || e.metaKey || e.ctrlKey) return; // 带着这几个键是浏览器的后退、前进
+    e.preventDefault();
+    // 没有选中的（鼠标刚移开）从最后一天选起
+    setDay(order[Math.min(order.length - 1, Math.max(0, (day ? order.indexOf(day) : order.length) + by))]);
+  };
+  const [x, y] = day ? anchor(day) : [0, 0], across = round(x / width * 100);
+  return {
+    day,
+    svg: {
+      ref: svg, width, height, role: 'img', tabIndex: 0, className: slides ? 'slide' : undefined,
+      'aria-label': [chartText(chart), ...chart.points.map((p) => `${p.day.slice(5)} ${said(chart, p.day)}`)].join('\n'),
+      onPointerDown: (e: React.PointerEvent) => { press.current = { x: e.clientX, y: e.clientY, slid: false }; },
+      onPointerMove: move, onPointerUp: lift, onKeyDown: step,
+      onPointerCancel: () => { press.current = null; }, // 浏览器接手去滚动页面了
+      onPointerLeave: (e: React.PointerEvent) => { if (e.pointerType === 'mouse') setDay(null); }, // 触屏松手后还留着
+      onClick: () => { press.current = null; },
+      onFocus: () => { if (!press.current) setDay((now) => now ?? order[order.length - 1] ?? null); },
+      onBlur: () => { press.current = null; setDay(null); },
+    },
+    // 横着往回挪的比例和位置一样：在最左时左边对齐、最右时右边对齐，文字多长都不出图的左右边
+    tip: day && (
+      <div className="tip" style={{ left: `${across}%`, top: `${round(y / height * 100)}%`, transform: `translate(-${across}%,calc(-100% - 8px))` }}>
+        <b>{said(chart, day)}</b><span>{day.slice(5)}</span>
+      </div>
+    ),
+  };
+}
+
 /** 这块地方有多宽，量不到时按 300。画到屏幕上之前就量好，不会先画宽的再缩一下；之后窗口变了再量 */
 function useWidth(chart: ChartBlock) {
   const box = useRef<HTMLDivElement>(null);
@@ -45,11 +123,12 @@ export function Chart({ chart }: { chart: ChartBlock }) {
   // 以后新加的画法，旧页面跳过
   if (!['line', 'bar', 'month'].includes(chart.kind)) return null;
   return (
-    <div className="chart">
+    <div className="chart copyable">
       {chart.title && <div className="weak name">{chart.title}</div>}
       <div><b className="big">{chart.value}</b>{chart.suffix && <span className="weak"> {chart.suffix}</span>}</div>
       {chart.note && <div className="weak">{chart.note}</div>}
       <div ref={box} className="plot">{chart.kind === 'month' ? <Cells chart={chart} width={width} /> : <Lines chart={chart} width={width} />}</div>
+      <CopyButton text={chartText(chart)} />
     </div>
   );
 }
@@ -72,22 +151,33 @@ function Lines({ chart, width }: { chart: ChartBlock; width: number }) {
   const marks = chart.points.map((p) => ({ ...p, i: days(chart.from, p.day) }));
   const dots = marks.map((p) => [round(left + slot * p.i), y(p.value)]);
   const thick = round(Math.min(24, slot * 0.68));
-  const dot = dots[dots.length - 1];
+  const xOf = (day: string) => round(left + slot * (days(chart.from, day) + (isLine ? 0 : 0.5)));
+  const yOf = (day: string) => y(chart.points.find((p) => p.day === day)?.value ?? 0);
+  const all = isLine ? chart.points.map((p) => p.day) : Array.from({ length: count }, (_, i) => dayAt(chart, i));
+  // 整条竖带都算那一天；折线上取最近的有数的那天
+  const near = (x: number) => all.reduce<string | undefined>((a, b) => (a && Math.abs(xOf(a) - x) <= Math.abs(xOf(b) - x) ? a : b), undefined);
+  const { day, svg, tip } = usePick(chart, width, all, near, (d) => [xOf(d), yOf(d)]);
+  // 圆点平时在最近一次，选了某一天就挪过去
+  const dot = day && isLine ? [xOf(day), yOf(day)] : dots[dots.length - 1];
   return (
-    <svg width={width} height={HEIGHT + FOOT}>
-      {ticks.map((v) => <line key={v} className="rule" x1={left} x2={width} y1={y(v)} y2={y(v)} />)}
-      {ticks.map((v) => <text key={v} x={left - 6} y={y(v) + 4} textAnchor="end">{v}</text>)}
-      <text x={left} y={HEIGHT + FOOT - 4}>{chart.from.slice(5)}</text>
-      <text x={width} y={HEIGHT + FOOT - 4} textAnchor="end">{chart.to.slice(5)}</text>
-      {isLine ? (
-        <>
-          {dots.length > 1 && <path className="stroke" d={`M${dots.map((d) => d.join(',')).join('L')}`} />}
-          {dot && <circle className="mark" cx={dot[0]} cy={dot[1]} r={DOT} />}
-        </>
-      ) : marks.map((p) => (
-        <path key={p.day} className="mark" d={bar(round(left + slot * p.i + (slot - thick) / 2), thick, y(0), y(p.value))} />
-      ))}
-    </svg>
+    <>
+      <svg {...svg}>
+        {ticks.map((v) => <line key={v} className="rule" x1={left} x2={width} y1={y(v)} y2={y(v)} />)}
+        {ticks.map((v) => <text key={v} x={left - 6} y={y(v) + 4} textAnchor="end">{v}</text>)}
+        {day && isLine && <line className="cross" x1={dot[0]} x2={dot[0]} y1={DOT} y2={HEIGHT} />}
+        <text x={left} y={HEIGHT + FOOT - 4}>{chart.from.slice(5)}</text>
+        <text x={width} y={HEIGHT + FOOT - 4} textAnchor="end">{chart.to.slice(5)}</text>
+        {isLine ? (
+          <>
+            {dots.length > 1 && <path className="stroke" d={`M${dots.map((d) => d.join(',')).join('L')}`} />}
+            {dot && <circle className="mark" cx={dot[0]} cy={dot[1]} r={DOT} />}
+          </>
+        ) : marks.map((p) => (
+          <path key={p.day} className={p.day === day ? 'mark dim' : 'mark'} d={bar(round(left + slot * p.i + (slot - thick) / 2), thick, y(0), y(p.value))} />
+        ))}
+      </svg>
+      {tip}
+    </>
   );
 }
 
@@ -98,25 +188,34 @@ function Cells({ chart, width }: { chart: ChartBlock; width: number }) {
   const value = new Map(chart.points.map((p) => [p.day, p.value]));
   const locale = getLang() === 'zh' ? 'zh-CN' : 'en-US';
   const place = (i: number) => [round((lead + i) % 7 * step), round(HEAD + Math.floor((lead + i) / 7) * step)];
+  const all = Array.from({ length: count }, (_, i) => dayAt(chart, i));
+  const at = (x: number, y: number) => (y < HEAD || x >= 7 * step ? null : all[Math.floor((y - HEAD) / step) * 7 + Math.floor(x / step) - lead]);
+  const { day: picked, svg, tip } = usePick(chart, width, all, at, (d) => {
+    const [x, y] = place(days(chart.from, d));
+    return [x + cell / 2, y];
+  });
   return (
-    <svg width={width} height={heightAt(chart, width)}>
-      {/* 2024-01-01 是星期一 */}
-      {Array.from({ length: 7 }, (_, i) => (
-        <text key={`w${i}`} x={round(i * step + cell / 2)} y={12} textAnchor="middle">
-          {new Date(Date.UTC(2024, 0, 1 + i)).toLocaleDateString(locale, { weekday: 'narrow', timeZone: 'UTC' })}
-        </text>
-      ))}
-      {Array.from({ length: rows * 7 - lead }, (_, i) => {
-        const day = dayAt(chart, i), done = value.get(day) === 1, [x, y] = place(i);
-        return (
-          <g key={day}>
-            <rect className={done ? 'mark' : i < count ? 'blank' : 'future'} x={x} y={y} width={round(cell)} height={round(cell)} rx={8} />
-            {done
-              ? <path className="tick" d={`M${round(x + cell * 0.3)},${round(y + cell * 0.52)}l${round(cell * 0.15)},${round(cell * 0.15)}l${round(cell * 0.25)},${round(-cell * 0.3)}`} />
-              : <text className="day" x={round(x + cell / 2)} y={round(y + cell / 2 + 4)} textAnchor="middle">{Number(day.slice(8))}</text>}
-          </g>
-        );
-      })}
-    </svg>
+    <>
+      <svg {...svg}>
+        {/* 2024-01-01 是星期一 */}
+        {Array.from({ length: 7 }, (_, i) => (
+          <text key={`w${i}`} x={round(i * step + cell / 2)} y={12} textAnchor="middle">
+            {new Date(Date.UTC(2024, 0, 1 + i)).toLocaleDateString(locale, { weekday: 'narrow', timeZone: 'UTC' })}
+          </text>
+        ))}
+        {Array.from({ length: rows * 7 - lead }, (_, i) => {
+          const day = dayAt(chart, i), done = value.get(day) === 1, [x, y] = place(i);
+          return (
+            <g key={day}>
+              <rect className={done ? (day === picked ? 'mark dim' : 'mark') : i < count ? 'blank' : 'future'} x={x} y={y} width={round(cell)} height={round(cell)} rx={8} />
+              {done
+                ? <path className="tick" d={`M${round(x + cell * 0.3)},${round(y + cell * 0.52)}l${round(cell * 0.15)},${round(cell * 0.15)}l${round(cell * 0.25)},${round(-cell * 0.3)}`} />
+                : <text className="day" x={round(x + cell / 2)} y={round(y + cell / 2 + 4)} textAnchor="middle">{Number(day.slice(8))}</text>}
+            </g>
+          );
+        })}
+      </svg>
+      {tip}
+    </>
   );
 }
```

改 `web/src/chat/Chat.tsx`：

```diff
--- a/web/src/chat/Chat.tsx
+++ b/web/src/chat/Chat.tsx
@@ -3,6 +3,7 @@ import { Avatar } from '../avatar';
 import { CopyButton } from '../copy';
 import { getLang, t } from '../i18n';
 import { CardItem, Context, Message, User } from '../types';
+import { Chart } from './Chart';
 import { useChat } from './store';
 
 // oxlint-disable-next-line react/only-export-components
@@ -38,14 +39,17 @@ function Bubble({ message, user }: { message: Message; user?: User }) {
         {message.pluginCards?.map(({ pluginId, pluginName, card }, n) => (
           <div key={`${pluginId}-${n}`} className="card">
             <b>{card.title ?? pluginName}</b>
-            {card.blocks.map((b, i) => b.type === 'card_list'
-              ? b.items?.map((item, j) => (
+            {card.blocks.map((b, i) => {
+              if (b.type === 'card_list') return b.items.map((item, j) => (
                 <div key={`${i}-${j}`} className="copyable">
                   {item.title} <span className="weak">{[item.body, item.meta].filter(Boolean).join(' · ')}</span>
                   {cardCopy(item) && <CopyButton text={cardCopy(item)} />}
                 </div>
-              ))
-              : <div key={i} className="copyable">{b.text}{b.text && <CopyButton text={b.text} />}</div>)}
+              ));
+              if (b.type === 'chart') return <Chart key={i} chart={b} />;
+              // 不认识的积木没有 text，跳过
+              return b.text && <div key={i} className="copyable">{b.text}<CopyButton text={b.text} /></div>;
+            })}
           </div>
         ))}
         <span style={{ fontSize: 11, opacity: 0.6, display: 'block' }}>{when}</span>
```

改 `web/src/i18n.ts`：

```diff
--- a/web/src/i18n.ts
+++ b/web/src/i18n.ts
@@ -43,6 +43,7 @@ const zh = {
   resetTestFailed: '清空失败，请稍后重试',
   greetingTitle: '设置问候时间', greetingHint: '助手会在合适的时间主动为你打招呼', scheduleTitle: '设置时间段',
   scheduleHint: '自动排期时将默认避开这两个时段（除非你明确指定）', next: '下一步', finish: '完成设置',
+  notSaved: '没记', didIt: '做了', didNot: '没做',
   copy: '复制', copied: '已复制', copyFailed: '复制失败', notes: '备注',
   feedback: '意见反馈', feedbackBody: '遇到的问题或想要的功能，都可以告诉我们', feedbackHint: '请描述你遇到的问题或建议',
   category: '分类', categoryBug: '问题', categoryIdea: '建议', categoryOther: '其他', submit: '提交',
@@ -101,6 +102,7 @@ const en: Record<Key, string> = {
   greetingTitle: 'Set greeting times', greetingHint: 'The assistant greets you at a good time', scheduleTitle: 'Set time blocks',
   scheduleHint: 'The assistant avoids these blocks when scheduling (unless you specify otherwise)', next: 'Next',
   finish: 'Finish setup',
+  notSaved: 'Nothing saved', didIt: 'Done', didNot: 'Not done',
   copy: 'Copy', copied: 'Copied', copyFailed: "Couldn't copy", notes: 'Notes',
   feedback: 'Feedback', feedbackBody: "Tell us about any issues or features you'd like.", feedbackHint: 'Describe your issue or idea',
   category: 'Category', categoryBug: 'Problem', categoryIdea: 'Suggestion', categoryOther: 'Other', submit: 'Submit',
```

改 `web/src/theme.css`：

```diff
--- a/web/src/theme.css
+++ b/web/src/theme.css
@@ -81,9 +81,11 @@ dialog .notes{max-height:40dvh;overflow:auto;overflow-wrap:anywhere}
 /* 插件卡片里的图 */
 .chart{padding:4px 0;white-space:normal}.chart .big{font-weight:600;font-size:20px;line-height:1.3}
 .chart .weak{color:var(--text2)}.chart .name{font-weight:600}
-.plot{position:relative;width:300px;max-width:100%;margin-top:8px}.plot svg{display:block;overflow:visible}
+.plot{position:relative;width:300px;max-width:100%;margin-top:8px}.plot svg{display:block;overflow:visible}.plot .slide{touch-action:pan-y pinch-zoom} /* 横着滑留给图，竖着滑、捏合归页面 */
 .plot text{fill:var(--weak);font-size:11px;font-weight:500}.plot .day{fill:var(--text2)}
 .plot .rule{stroke:var(--border)}.plot .mark{fill:var(--primary)}.plot .blank{fill:var(--border)}.plot .future{fill:none;stroke:var(--border)}
+.plot .cross{stroke:var(--weak)}.plot .dim{opacity:.6}.plot svg:focus-visible{outline:2px solid var(--primary);outline-offset:4px;border-radius:4px}
+.tip{position:absolute;display:flex;gap:6px;padding:3px 10px;border-radius:8px;font-size:12px;white-space:nowrap;pointer-events:none;background:var(--text);color:var(--background)}
 .plot .stroke,.plot .tick{fill:none;stroke:var(--primary);stroke-width:2;stroke-linecap:round;stroke-linejoin:round}.plot .tick{stroke:var(--on-primary)}
 /* 反馈和关于 */
 .form{display:flex;flex-direction:column;gap:8px;padding:12px 16px}.form p{margin:0}.count{text-align:right}
```

改 `web/src/types.ts`：

```diff
--- a/web/src/types.ts
+++ b/web/src/types.ts
@@ -11,7 +11,7 @@ export type Task = {
   id: string; level: number; title: string; description: string | null; periodStart: string; periodEnd: string;
   startTime: string | null; endTime: string | null; estimatedDurationMin: number | null; status: number;
 };
-export type CardBlock = { type: string; title?: string; text?: string; items?: CardItem[] };
+export type CardBlock = ChartBlock | { type: 'text' | 'notice'; text: string } | { type: 'card_list'; items: CardItem[] };
 // 图：数、文字和刻度都是服务端算好的。points 只有有数的日子，格子（month）里 1 是做了、0 是没做
 export type ChartBlock = {
   type: 'chart'; kind: 'line' | 'bar' | 'month'; title?: string; value: string; suffix?: string; unit?: string; note?: string;
```

- [ ] **Step 4: 跑测试和静态检查，确认通过**

```bash
cd web && npx vitest run src/chat
npx tsc -b && npm run lint
```

预期：

```text
Test Files  3 passed (3)
Tests  65 passed (65)
```

类型检查没有输出、退出码 0；lint 不多出警告。

- [ ] **Step 5: 勾上 tasks.md 的 4.2，提交**

```bash
git add openspec/changes/add-record-charts/tasks.md \
  web/src/chat/Chart.test.tsx \
  web/src/chat/Chart.tsx \
  web/src/chat/Chat.test.tsx \
  web/src/chat/Chat.tsx \
  web/src/i18n.ts \
  web/src/theme.css \
  web/src/types.ts
git commit -m "趋势图：网页版聊天卡片里有图，能选一天看数、能复制" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

## 5. 文档和收尾

### Task 5.1: 基线文档

> **对应 tasks.md 5.1**：基线文档：`openspec/design.md` 第 5 节"只能用八种积木"改成九种，加一条图的画法约定（三种图各配哪种内容、用哪些颜色和字号、不引图表库）；`openspec/prd.md` 能力地图的 `plugin` 行补上趋势图和规格位置。验证：`grep -n "八种积木" openspec/design.md` 没有结果；两份里写到的文件路径都存在

**Files:**
- Modify: `openspec/design.md:168`
- Modify: `openspec/prd.md:44`

**Interfaces:** 无（只改文档）。

- [ ] **Step 1: 改文档**

改 `openspec/design.md`：

```diff
--- a/openspec/design.md
+++ b/openspec/design.md
@@ -165,7 +165,8 @@
 - **入口**：聊天页左上角的按钮打开插件抽屉（`pages/chat/chat_page.dart` 的 `drawer`，内容在 `pages/chat/widgets/plugin_drawer.dart`），列出已安装的插件、「全部插件」和「管理插件」；「我的」页有插件分区。
 - **自建插件入口**：`GET /plugins/builder` 的 `canCreate` 为真时，插件列表页 AppBar 右侧显示文字按钮"新建插件"（主色），点击进 `/plugins/new`。
 - **自建插件标签和详情页**：自建插件在列表里带"我建的"标签（`subtle` 底、全圆角、`AppText.micro`、`textWeak` 字）；包格式不合格时改显示"需要修改"（`warningSoft` 底、`warning` 字）；点击"需要修改"时：`canCreate` 为真进编辑页，否则弹删除确认。自建插件详情页标题下显示"我建的"标签；按钮区在"打开/卸载"下面加一行"编辑"（`canCreate` 为真时显示，进 `/plugins/:id/edit`）和"删除"（描边按钮，文字 `danger` 色）；删除用内联确认块，文字"删除后，这个插件和它记下的内容都会删除"，确认后调 `DELETE /plugins/mine/:id`，回到上一页（从插件列表进来的回到列表）。
-- **页面只用规定的积木**：插件页由后端返回的页面说明书画出，只能用八种积木：分组标题 `section`、文字 `text`、卡片列表 `card_list`、按钮行 `buttons`、搜索框 `search`、输入框 `input`、空状态 `empty`、提示条 `notice`。服务端先用 `backend/src/plugins/plugin-output.ts` 检查，不合格的不下发；前端遇到不认识的积木类型就不显示它（`models/plugin_page.dart` 的 `UnsupportedBlock`，`plugin_block_view.dart` 里渲染为空）。新增积木要前后端一起改。
+- **页面只用规定的积木**：插件页由后端返回的页面说明书画出，只能用九种积木：分组标题 `section`、文字 `text`、卡片列表 `card_list`、按钮行 `buttons`、搜索框 `search`、输入框 `input`、空状态 `empty`、提示条 `notice`、图 `chart`。服务端先用 `backend/src/plugins/plugin-output.ts` 检查，不合格的不下发；前端遇到不认识的积木类型就不显示它（`models/plugin_page.dart` 的 `UnsupportedBlock`，`plugin_block_view.dart` 里渲染为空）。新增积木要前后端一起改。提示条和紧跟着的按钮是在问用户一件事，合成一组，刚出现时滚到整组都看得见（`plugin_block_view.dart` 的 `_Question`）。
+- **图**：`chart` 积木有三种画法，自建插件按记的内容自动选：只看最近一次的数画折线（`line`），要加起来的数画柱子（`bar`），是/否画格子（`month`，一行一周，从周一排起）。数、文字和刻度都由服务端算好（`backend/src/plugins/recipes/recipe-chart.ts`），App（`frontend/lib/pages/plugins/widgets/plugin_chart_view.dart`，位置在 `chart_layout.dart`）和网页版（`web/src/chat/Chart.tsx`）只负责画，不引图表库。名字 `AppText.captionStrong`、`textSecondary`，大字 `title`、`textPrimary`，小字和说明 `caption`、`textSecondary`，刻度、日期和星期 `micro`、`textWeak`，格子里的几号 `micro`、`textSecondary`；线、柱子和打勾的格子用 `primary`，网格线和没做的格子用 `border`，还没到的日子只有 `border` 边框。画图区高 140，线宽 2，柱子不宽过 24、顶上圆角 4，格子不大过 40。点一天在那一天上方出提示（`ink` 底，数用 `onInk`、日期用 `onInkWeak`，圆角 `sm`），松手不收，再点同一天或者点图外面才收；折线和柱子能横着滑，竖着滑留给页面滚动。复制图上面的文字：App 长按，网页版点图旁边的「复制」。规格在变更 `add-record-charts` 里（`plugin/page`「图的画法」、`plugin/recipes`「记过的内容自动画成图」），归档后移进 `openspec/specs/plugin/`。
 - **聊天里的插件卡片**：随助手消息一起保存，在气泡里画出，点开进插件页或插件详情页（`pages/chat/widgets/message_bubble.dart`）。
 - **卡片可以带专供复制的全文**：卡片格式有一个可选字段 `copy_text`（不超过 2000 字，计入整份说明书的 64 KB 上限），不显示在卡片上、不朗读、不交给模型，只在长按复制时用；没有这个字段的卡片按显示的内容复制。飞书笔记在笔记比卡片显示的更长时填它，插件页上全文合计有上限（`backend/src/plugins/feishu-notes/feishu-notes.page.ts`）；聊天里搜笔记、看最近的笔记，以及「记一条」之后的确认卡片，也在笔记比卡片显示的更长时填它（`feishu-notes.provider.ts`）。规格见 `user/copy-text`，复制的交互见第 4c 节。
 - **新建、编辑插件的文字用大白话**：界面和后端返回的原因里不出现内容池、提示词、记录本、插件页、模型（英文 pool、prompt、record book、plugin page、model），由 `test/l10n_parity_test.dart` 和 `recipe-package.spec.ts` 检查。
```

改 `openspec/prd.md`：

```diff
--- a/openspec/prd.md
+++ b/openspec/prd.md
@@ -41,7 +41,7 @@
 | `notification` | Android 和 iOS 上任务开始时由 App 本地弹通知 | `task-reminder` |
 | `ops` | 生产 ERROR 日志自动分诊成脱敏的 Issue；给负载均衡器用的健康检查 | `error-triage`、`health-check` |
 | `planning` | 每晚为活跃用户补排近期还没排的日子；对有方案的目标按方案周排对应阶段的练习；三条硬检查：已有排期的日子不动、避开手动任务时间段、同一目标同一天不重复；把过期没完成的日级任务挪到后面并标出原日期 | `nightly-batch` |
-| `plugin` | 官方插件目录、安装和卸载、按页面说明书画出的插件页面、秘书调用插件的能力；「每日AI新闻」；「飞书笔记」（需要连接账号，`add-feishu-notes-plugin`）；拆解方案类插件（单一语言，只对同语言用户可见，`add-goal-plans`）——方案内容和按方案填任务由 `plugins/goal-plans/` 提供，不引用任务模块；用户自建插件（白名单用户可建，只供本人使用，`add-plugin-recipes`；先选用途、只问相关的几步，AI 写的可以先试写一次，`redesign-plugin-builder`）——插件包存成 JSON，通用执行器 `RecipeProvider` 按积木生成能力和页面，记录本 `plugin_records` 通用存储 | 在变更 `add-plugin-framework` 里：`catalog`、`page`、`chat`、`ai-news`；飞书笔记见 `add-feishu-notes-plugin`；方案插件规格见 `add-goal-plans/specs/`；自建插件规格见变更 `add-plugin-recipes/specs/`，新建流程和之后的改动见 `redesign-plugin-builder/specs/`；测试账户的插件可见性和飞书笔记前缀见 `test-account`（在 `openspec/specs/plugin/`） |
+| `plugin` | 官方插件目录、安装和卸载、按页面说明书画出的插件页面、秘书调用插件的能力；「每日AI新闻」；「飞书笔记」（需要连接账号，`add-feishu-notes-plugin`）；拆解方案类插件（单一语言，只对同语言用户可见，`add-goal-plans`）——方案内容和按方案填任务由 `plugins/goal-plans/` 提供，不引用任务模块；用户自建插件（白名单用户可建，只供本人使用，`add-plugin-recipes`；先选用途、只问相关的几步，AI 写的可以先试写一次，`redesign-plugin-builder`；记过的数字和打卡自动画成图，插件页和聊天卡片里都有，`add-record-charts`）——插件包存成 JSON，通用执行器 `RecipeProvider` 按积木生成能力和页面，记录本 `plugin_records` 通用存储 | 在变更 `add-plugin-framework` 里：`catalog`、`page`、`chat`、`ai-news`；飞书笔记见 `add-feishu-notes-plugin`；方案插件规格见 `add-goal-plans/specs/`；自建插件规格见变更 `add-plugin-recipes/specs/`，新建流程和之后的改动见 `redesign-plugin-builder/specs/`，趋势图见 `add-record-charts/specs/`；测试账户的插件可见性和飞书笔记前缀见 `test-account`（在 `openspec/specs/plugin/`） |
 | `robot` | 机器人底盘、机械臂、摄像头控制的行为契约；代码保留，暂不接入 | `control` |
 | `task` | 年、月、周、日四级任务，聊天里编辑，日级任务可勾选完成和直接删除 | `hierarchy` |
 | `user` | 跟随系统的深浅色外观、中英文语言、个人资料和作息设置、账号注销；长按气泡、插件卡片、文字块，点备注旁的按钮和关于页的联系邮箱，一键复制；测试账户的清空和客户端测试模式 | `appearance`、`language`、`profile-settings`、`copy-text`、`test-account-mode`、`test-account-reset` |
```

- [ ] **Step 2: 检查**

```bash
grep -n "八种积木" openspec/design.md        # 没有结果
grep -n "recipe-chart.ts" openspec/design.md    # 有结果
grep -n "add-record-charts" openspec/prd.md     # 有结果
```

- [ ] **Step 3: 勾上 tasks.md 的 5.1，提交**

```bash
git add openspec/design.md openspec/prd.md openspec/changes/add-record-charts/tasks.md
git commit -m "趋势图：设计规范写上图的画法，产品文档补上趋势图" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### Task 5.2: 说明文档

> **对应 tasks.md 5.2**：`docs/agent-architecture.md` 里"看最近"一句写明会附图、结果里的 `note`。验证：和 `recipe.provider.ts` 的返回内容逐项核对

**Files:**
- Modify: `docs/agent-architecture.md:186`

**Interfaces:** 无（只改文档）。

- [ ] **Step 1: 改文档**

改 `docs/agent-architecture.md`：

```diff
--- a/docs/agent-architecture.md
+++ b/docs/agent-architecture.md
@@ -183,7 +183,7 @@ flowchart TD
 
 `PluginChatBridge.buildTools(user, providers, cards, language)` 把已安装插件的能力变成 LangChain 工具注入 `streamChat`。工具执行结果的卡片走旁路：写进 `cards` 数组（最多 3 张），**不**进交给模型的工具结果，避免 token 浪费和提示词注入。已经有 3 张时，后面那张不存，结果里多一个 `cardNotShown`，要秘书把内容写进回复。不合格的卡片（不通过 `validateChatCard`）静默丢弃，文字照常下发。
 
-自建插件（`RecipeProvider`）的本事有四种：`add_record`（记一条到记录本）、`show_recent`（查记录本最近 N 天，按全部记录算合计或最近一次；另给从周一算起的 `thisWeek`、`lastWeek`，问"这周""上周"时和每日卡片对得上）、`ask_model`（让模型按作者提示词处理材料，输出最多 2000 字，超过时末尾写明后面没放下；全文放在能复制的卡片上，结果里要求秘书只回一句话）、`suggest_tasks`（让模型给出建议任务列表，日期、时间写得不对的只去掉那一项；不附卡片，结果里要求秘书在回复里带序号逐条列出、问过再建）。插件同时有记录本和 `suggest_tasks` 时自动多两项：`list_records`（只读，列出还存着的内容和编号，最多 50 条）和 `remove_records`（按编号拿走 1–20 条，算改动数据，附“已拿走”卡片）。`suggest_tasks` 的结果只含建议文本，不含任何任务工具调用；是否建任务完全由系统提示词规则（规则 13/19）和用户的回答决定。
+自建插件（`RecipeProvider`）的本事有四种：`add_record`（记一条到记录本）、`show_recent`（查记录本最近 N 天，按全部记录算合计或最近一次；另给从周一算起的 `thisWeek`、`lastWeek`，问"这周""上周"时和每日卡片对得上；有数字或是/否可画时，卡片放走势图、不再逐天列，结果里每天的数照给，另多一个 `note` 告诉秘书图已经在回复下方，不用逐天复述，也不要用文字画图）、`ask_model`（让模型按作者提示词处理材料，输出最多 2000 字，超过时末尾写明后面没放下；全文放在能复制的卡片上，结果里要求秘书只回一句话）、`suggest_tasks`（让模型给出建议任务列表，日期、时间写得不对的只去掉那一项；不附卡片，结果里要求秘书在回复里带序号逐条列出、问过再建）。插件同时有记录本和 `suggest_tasks` 时自动多两项：`list_records`（只读，列出还存着的内容和编号，最多 50 条）和 `remove_records`（按编号拿走 1–20 条，算改动数据，附“已拿走”卡片）。`suggest_tasks` 的结果只含建议文本，不含任何任务工具调用；是否建任务完全由系统提示词规则（规则 13/19）和用户的回答决定。
 
 AI 每天现写的卡片一天只写一次：还没写完又来取的等同一份（记在进程里，后端只有一个实例）。
 
```

- [ ] **Step 2: 检查**

```bash
grep -n "图已经在回复下方" docs/agent-architecture.md   # 有结果；再和 recipe.provider.ts 里 show_recent 的返回内容逐项核对
```

- [ ] **Step 3: 勾上 tasks.md 的 5.2，提交**

```bash
git add docs/agent-architecture.md openspec/changes/add-record-charts/tasks.md
git commit -m "趋势图：说明文档写上看最近会附图" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### Task 5.3: 收尾：审查攒下的小问题

> **对应 tasks.md 5.3**：收尾：各任务审查时攒下的小问题一起改。同一天混进一条超过 1 万亿的数时只去掉那一条；算刻度的循环有上限，两个很大又几乎一样的数刻度也不重复；画图要的记录没取到时只是没有图；警告日志里不带别的错误的文字；能力说明写成"有数可画时"才附图；英文"再记一天"的说法改顺。补上审查指出测试拦不住的地方。验证：`vitest run src/plugins src/chat/llm.service.plugins.spec.ts` 通过——规格「同一天里混进一个大得离谱的数」；真的连库点一条、确认、删掉走一遍

**Files:**
- Test: `backend/src/chat/llm.service.plugins.spec.ts:120`
- Modify: `backend/src/i18n/messages.ts:75, 338`
- Test: `backend/src/plugins/plugin-output.spec.ts:456, 470`
- Test: `backend/src/plugins/recipes/recipe-chart.spec.ts:60, 99, 113, 179, 225, 237`
- Modify: `backend/src/plugins/recipes/recipe-chart.ts:6, 44-49, 59-62, 70, 80, 138-149`
- Test: `backend/src/plugins/recipes/recipe-manifest.spec.ts:291-292`
- Modify: `backend/src/plugins/recipes/recipe-preview.ts:69-71`
- Test: `backend/src/plugins/recipes/recipe-sample.spec.ts:92-100`
- Modify: `backend/src/plugins/recipes/recipe-sample.ts:148-153`
- Modify: `backend/src/plugins/recipes/recipe-texts.ts:36`
- Test: `backend/src/plugins/recipes/recipe.provider.spec.ts:1-3, 1263, 1468`
- Modify: `backend/src/plugins/recipes/recipe.provider.ts:1-2, 55, 526-527`
- Test: `backend/src/plugins/recipes/recipes.framework.http.spec.ts:98`
- Test: `backend/src/plugins/recipes/user-plugins.http.spec.ts:242-246`
- Modify: `openspec/changes/add-record-charts/tasks.md`（5.3 打勾）

**Interfaces:**
- Consumes: 1.1–2.4 的全部后端代码。
- Produces: 行为见上面那一项；导出的函数和类型不变。先跑测试时，「不是有限的数」那一例会让进程一直算下去（这正是要修的问题），Step 2 的命令带了 `-t` 把它排除在外。

- [ ] **Step 1: 写会失败的测试**

改 `backend/src/chat/llm.service.plugins.spec.ts`：

```diff
--- a/backend/src/chat/llm.service.plugins.spec.ts
+++ b/backend/src/chat/llm.service.plugins.spec.ts
@@ -117,7 +117,7 @@ describe('PluginChatBridge.buildTools', () => {
     expect(await call('zh')).toEqual({
       ...result, cardNotShown: '一条回复最多显示 3 张卡片，这一张没有显示出来，用户看不到。结果里说内容已经在卡片上、不用重复的，这次不算：把这次的内容全部写进你的回复里。',
     });
-    expect((await call('en')).cardNotShown).toBe("A reply shows at most 3 cards, so this one isn't shown and the user can't see it. If this result says the text is already on the card or not to repeat it, that doesn't apply this time: put the whole result in your reply.");
+    expect((await call('en')).cardNotShown).toBe("A reply shows at most 3 cards, so this one isn't shown and the user can't see it. If this result says the content is already on the card or not to repeat it, that doesn't apply this time: put the whole result in your reply.");
   });
 
   it('运行时抛错时返回带 error 字段的 JSON，原因是错误的 message', async () => {
```

改 `backend/src/plugins/plugin-output.spec.ts`：

```diff
--- a/backend/src/plugins/plugin-output.spec.ts
+++ b/backend/src/plugins/plugin-output.spec.ts
@@ -453,6 +453,7 @@ describe('图', () => {
     expect(() => pageOf({ ...line, points: [line.points[1]] })).not.toThrow();
     expect(() => pageOf({ ...line, points: [] })).not.toThrow();
     expect(() => pageOf({ ...month, from: '2026-12-25', to: '2026-12-25', points: [] })).not.toThrow();
+    expect(() => pageOf({ ...month, from: '2028-02-29', to: '2028-02-29', points: [] })).not.toThrow();
   });
 
   it('Scenario 图里的日期不对：有一天在起止日期外面，整份不合格', () => {
@@ -467,6 +468,7 @@ describe('图', () => {
     ['同一天有两个数', { ...line, points: [line.points[0], line.points[0]] }, '从早到晚'],
     ['有一天比第一天还早', { ...bar, points: [{ day: '2026-12-11', value: 2 }, ...bar.points] }, '起止日期之间'],
     ['日期不存在', { ...line, points: [{ day: '2026-11-31', value: 62 }] }, 'YYYY-MM-DD'],
+    ['这一年没有 2 月 29 日', { ...line, from: '2026-02-29', to: '2026-03-01', points: [] }, 'YYYY-MM-DD'],
     ['日期写法不对', { ...line, from: '2026-12-6', points: [] }, 'YYYY-MM-DD'],
     ['日期后面带着时间', { ...line, to: '2026-12-25T00:00:00Z', points: [] }, 'YYYY-MM-DD'],
     ['开始比结束还晚', { ...line, from: '2026-12-26', points: [] }, '1 到 62 天'],
```

改 `backend/src/plugins/recipes/recipe-chart.spec.ts`：

```diff
--- a/backend/src/plugins/recipes/recipe-chart.spec.ts
+++ b/backend/src/plugins/recipes/recipe-chart.spec.ts
@@ -57,6 +57,18 @@ describe('刻度', () => {
       }
     }
   });
+
+  it('两个很大又几乎一样的数：刻度也不重复', () => {
+    const ticks = ticksFor(19_546_880_962.596348, 19_546_880_962.59635);
+    expect(new Set(ticks).size).toBe(ticks.length);
+    expect(ticks[0]).toBeLessThanOrEqual(19_546_880_962.596348);
+    expect(ticks[ticks.length - 1]).toBeGreaterThanOrEqual(19_546_880_962.59635);
+  });
+
+  it('不是有限的数：报错，不会一直算下去', () => {
+    expect(() => ticksFor(0, Infinity)).toThrow('算不出刻度');
+    expect(() => ticksFor(NaN, NaN)).toThrow('算不出刻度');
+  });
 });
 
 describe('每天的数', () => {
@@ -96,6 +108,13 @@ describe('每天的数', () => {
     expect(chart.points).toHaveLength(20);
   });
 
+  it('格子从这一周的周一往前 4 周画起：今天是周一、周日、闰年 2 月底都对', () => {
+    const fromOf = (today: string) => chartData(checkin, saved([today, true]), today)!.from;
+    expect(fromOf('2026-12-21')).toBe('2026-11-23');
+    expect(fromOf('2026-12-27')).toBe('2026-11-23');
+    expect(fromOf('2028-02-29')).toBe('2028-01-31');
+  });
+
   it('问的天数比平时画的多就画那么多天，不够时照平时画；格子总是 5 周', () => {
     const fromOf = (field: RecipeField, asked: number) =>
       chartData(field, saved(['2026-12-25', field.type === 'boolean' ? true : 1]), TODAY, asked)!.from;
@@ -110,6 +129,12 @@ describe('每天的数', () => {
     expect(chartData(weight, saved(['2026-12-23', 63], ['2026-12-24', 9e20]), TODAY)!.points).toEqual([{ day: '2026-12-23', value: 63 }]);
     expect(chartData(water, saved(['2026-12-24', 9e20]), TODAY)).toBeNull();
   });
+
+  it('同一天有一条大得离谱：只去掉那一条，别的照样算；几条加起来才超过的也不画', () => {
+    expect(chartData(water, saved(['2026-12-24', 3], ['2026-12-24', 9e20]), TODAY)!.points).toEqual([{ day: '2026-12-24', value: 3 }]);
+    expect(chartData(weight, saved(['2026-12-24', 62.5], ['2026-12-24', 9e20]), TODAY)!.points).toEqual([{ day: '2026-12-24', value: 62.5 }]);
+    expect(chartData(water, saved(['2026-12-24', 6e11], ['2026-12-24', 6e11], ['2026-12-25', 1]), TODAY)!.points).toEqual([{ day: '2026-12-25', value: 1 }]);
+  });
 });
 
 describe('画图要取多早的记录', () => {
@@ -176,6 +201,18 @@ describe('图上的文字', () => {
     expect(average({ ...water, unit: '元' }, 100, 101)).toBe('101 元一天');
     expect(average({ ...water, unit: undefined }, 3, 4)).toBe('3.5 一天');
     expect(average({ ...water, unit: 'km' }, 5, 5.4)).toBe('5.2 km 一天');
+    expect(average({ ...water, unit: '元' }, -100, -101.4)).toBe('-101 元一天');
+    expect(average({ ...water, unit: '元' }, 99.96)).toBe('100 元一天');
+  });
+
+  it('小数加起来不带一长串尾巴', () => {
+    expect(words([water], saved(['2026-12-23', 0.1], ['2026-12-24', 0.2], ['2026-12-25', 0.3]))).toEqual([['0.2 杯一天', '最近 14 天一共 0.6 杯，记了 3 天']]);
+  });
+
+  it('打卡：连着的日子比格子还早也数得到；只记了"否"的那天不算做了', () => {
+    const long = Array.from({ length: 50 }, (_, i): [string, boolean] => [subDays(TODAY, 50 - i), true]);
+    expect(words([checkin], saved(...long))).toEqual([['50 天连续', '最近 5 周做了 32 天']]);
+    expect(words([checkin], saved(['2026-12-22', false], ['2026-12-23', true], ['2026-12-24', true]))).toEqual([['2 天连续', '最近 5 周做了 2 天']]);
   });
 
   it('打卡：大字是连续几天，和每日卡片同一个算法；说明写最近 5 周做了几天', () => {
@@ -222,6 +259,15 @@ describe('图上的文字', () => {
     expect(warn.mock.calls[0][0]).not.toMatch(/8642|步/);
   });
 
+  it('算的时候出了别的错：警告里只写错误的名字，不带里面的文字', () => {
+    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
+    const odd = { id: '1', day: TODAY, createdAt: new Date(0), get data(): Record<string, unknown> { throw new TypeError('记的是 8642 步'); } };
+    expect(chartsOf([weight], [odd])).toEqual([]);
+    expect(warn).toHaveBeenCalledTimes(1);
+    expect(warn.mock.calls[0][0]).toContain('TypeError');
+    expect(warn.mock.calls[0][0]).not.toContain('8642');
+  });
+
   it('英文：读得通，没有汉字', () => {
     const kg: RecipeField = { key: 'f1', label: 'Weight', type: 'number', unit: 'kg', agg: 'latest' };
     const cups: RecipeField = { key: 'f1', label: 'Water', type: 'number', unit: 'cups' };
@@ -234,7 +280,7 @@ describe('图上的文字', () => {
     ];
     expect(all).toEqual([
       ['62.4 kg', '12-24, down 1.6 kg from 11-26'], ['62.4 kg', '12-24, up 0.4 kg from 11-26'],
-      ['62 kg', '12-24, same as 11-26'], ['62.5 kg', '12-25. Save another day to draw a line'],
+      ['62 kg', '12-24, same as 11-26'], ['62.5 kg', '12-25. Record one more day to draw a line'],
       ['4 cups a day', 'Last 14 days: 8 cups. Days saved: 2'], ['3 a day', 'Last 14 days: 3. Days saved: 1'],
       ['2 days in a row', 'Days done in the last 5 weeks: 2'], ['1 day in a row', 'Days done in the last 5 weeks: 1'],
     ]);
```

改 `backend/src/plugins/recipes/recipe-manifest.spec.ts`：

```diff
--- a/backend/src/plugins/recipes/recipe-manifest.spec.ts
+++ b/backend/src/plugins/recipes/recipe-manifest.spec.ts
@@ -288,8 +288,8 @@ describe('recipeCapabilityDescription', () => {
       record: { fields: types.map((type, i) => ({ key: `f${i + 1}`, label: `第${i + 1}项`, type, ...(type === 'choice' ? { options: ['甲', '乙'] } : {}) })) },
     }, recent);
     const withChart = {
-      zh: '用户问最近记了什么时：查这个插件记录本里最近几天的记录，回复下方会附一张走势图；用户要看变化、看走势、要图时也用它',
-      en: "用户问最近记了什么时: Looks up this plugin's records from the last few days, with a chart below the reply. Also use it when the user asks for a trend or chart",
+      zh: '用户问最近记了什么时：查这个插件记录本里最近几天的记录，有数可画时回复下方附走势图；用户要看变化、看走势、要图时也用它',
+      en: "用户问最近记了什么时: Looks up this plugin's recent records; if any can be charted, a chart appears below the reply. Also use it when asked for a trend or chart",
     };
     expect(describeWith('text', 'number')).toEqual(withChart);
     expect(describeWith('boolean')).toEqual(withChart);
```

改 `backend/src/plugins/recipes/recipe-sample.spec.ts`：

```diff
--- a/backend/src/plugins/recipes/recipe-sample.spec.ts
+++ b/backend/src/plugins/recipes/recipe-sample.spec.ts
@@ -89,15 +89,19 @@ describe('前两周的示例：看得出图的样子', () => {
   const valuesOf = (field: Partial<RecipeField>, value: unknown) =>
     samplesBefore([{ key: 'f1', label: '项', type: 'number', ...field } as RecipeField], { f1: value }).map(day => day?.f1);
 
-  it('从昨天往前 13 天，空两天；要加起来的是那句话里的数的一到四倍', () => {
+  it('从昨天往前 13 天，空两天；要加起来的是那句话里的数的二到四倍', () => {
     expect(valuesOf({}, 2)).toEqual([6, 4, 8, 4, undefined, 6, 6, 4, 8, undefined, 6, 6, 4]);
     expect(valuesOf({}, 0.1)[2]).toBe(0.4);
   });
 
-  it('只看最近一次的按那句话里最后一位慢慢变：62.5 差零点几，130 不会冒出小数', () => {
+  it('那句话里是 0（今天抽了 0 支）：前几天按 1 推，图不是平的', () => {
+    expect(valuesOf({}, 0).slice(0, 4)).toEqual([3, 2, 4, 2]);
+  });
+
+  it('只看最近一次的按那句话里最后一位慢慢变，最多差 3 个：62.5 差零点几，130 不会冒出小数', () => {
     expect(valuesOf({ agg: 'latest' }, 62.5)).toEqual([62.5, 62.6, 62.6, 62.5, undefined, 62.7, 62.6, 62.7, 62.8, undefined, 62.7, 62.8, 62.8]);
     expect(Math.max(...valuesOf({ agg: 'latest' }, 62.5).filter((v): v is number => v !== undefined))).toBeLessThan(62.5 * 1.01);
-    expect(valuesOf({ agg: 'latest' }, 130).slice(0, 4)).toEqual([130, 131, 131, 130]);
+    expect(valuesOf({ agg: 'latest' }, 130)).toEqual([130, 131, 131, 130, undefined, 132, 131, 132, 133, undefined, 132, 133, 133]);
   });
 
   it('是/否、文字、选项照那句话里的；那句话里没有的不写', () => {
```

改 `backend/src/plugins/recipes/recipe.provider.spec.ts`：

```diff
--- a/backend/src/plugins/recipes/recipe.provider.spec.ts
+++ b/backend/src/plugins/recipes/recipe.provider.spec.ts
@@ -1,6 +1,7 @@
 // backend/src/plugins/recipes/recipe.provider.spec.ts
 import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
 import type { DataSource } from 'typeorm';
+import { Logger } from '@nestjs/common';
 import { z } from 'zod';
 import { AIMessage } from '@langchain/core/messages';
 import { validateChatCard, validatePage } from '../plugin-output';
@@ -1260,7 +1261,9 @@ describe('Scenario: 删除一条记录要确认', () => {
     });
 
     it('点第一条、点最后一条：不留空的列表', async () => {
-      expect((await pick(1)).lists).toEqual([days(1, 1), days(2, 50)]);
+      const first = await pick(1);
+      expect(first.types).toEqual(['text', 'text', 'chart', 'card_list', 'notice', 'buttons', 'card_list']);
+      expect(first.lists).toEqual([days(1, 1), days(2, 50)]);
       const last = await pick(50);
       expect(last.types).toEqual(['text', 'text', 'chart', 'card_list', 'notice', 'buttons']);
       expect(last.lists).toEqual([days(1, 50)]);
@@ -1465,6 +1468,31 @@ describe('插件页上的图', () => {
     expect((await blocksOf(inbox)).map(b => b.type)).not.toContain('chart');
   });
 
+  it('没有能画的、还没有记录时，不多查一次', async () => {
+    const readsOf = async (pkg: RecipePackage, value?: unknown) => {
+      const [p, book] = makeProvider(pkg);
+      if (value !== undefined) await book.add('2026-12-23', { f1: value }, pkg.record!.fields, 'zh');
+      const recent = vi.spyOn(book, 'recent');
+      await blocksOf(p);
+      return recent.mock.calls.length;
+    };
+    expect(await readsOf({ ...inboxPkg, page: { show: 'records' } }, '交报销单')).toBe(1);
+    expect(await readsOf(waterPkg)).toBe(1);
+    expect(await readsOf(waterPkg, 2)).toBe(2);
+  });
+
+  it('画图要的记录没取到：只是没有图，列表照常打开；警告里只写错误的名字', async () => {
+    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
+    const [p, book] = makeProvider(waterPkg);
+    await book.add('2026-12-23', { f1: 2 }, waterPkg.record!.fields, 'zh');
+    const list = await book.recent('1970-01-01', 50);
+    vi.spyOn(book, 'recent').mockResolvedValueOnce(list).mockRejectedValueOnce(new Error('Query read timeout: 杯数'));
+    expect((await blocksOf(p)).map(b => b.type)).toEqual(['text', 'text', 'card_list']);
+    expect(warn).toHaveBeenCalledTimes(1);
+    expect(warn.mock.calls[0][0]).toBe('自建插件 u-test0001 没取到画图要的记录：Error');
+    warn.mockRestore();
+  });
+
   it('没选"显示最近的记录"的不放图；每日卡片也没有图', async () => {
     const [p, book] = makeProvider({ ...waterPkg, page: { show: 'text', text: '说明' }, daily: { source: 'records_summary' } });
     await book.add('2026-12-22', { f1: 6 }, waterPkg.record!.fields, 'zh');
```

改 `backend/src/plugins/recipes/recipes.framework.http.spec.ts`：

```diff
--- a/backend/src/plugins/recipes/recipes.framework.http.spec.ts
+++ b/backend/src/plugins/recipes/recipes.framework.http.spec.ts
@@ -95,6 +95,25 @@ describe.skipIf(!ds)('自建插件接入插件框架（Task 5.2）', () => {
     expect(toolNames).toContain(toolNameFor(id, 'add_record'));
   });
 
+  it('点一条记录、确认删除：记录真的存在库里，编号来回都对得上', async () => {
+    const id = await insertRecipe(ds!, userA, WATER, { install: true });
+    await ds!.query(
+      `INSERT INTO plugin_records (user_id, plugin_id, day, data) VALUES ($1, $2, CURRENT_DATE - 1, '{"f1": 2}'), ($1, $2, CURRENT_DATE - 2, '{"f1": 3}')`,
+      [userA, id],
+    );
+    const act = async (action: { id: string; payload?: object }) => {
+      const res = await request(ctx.baseUrl).post(`/api/plugins/${id}/actions`).set(auth(userA)).send({ action: action.id, payload: action.payload });
+      return res.body.page.blocks as any[];
+    };
+    const shown = (await request(ctx.baseUrl).get(`/api/plugins/${id}/page`).set(auth(userA))).body.blocks as any[];
+    const asking = await act(shown.find(b => b.type === 'card_list').items[0].action);
+    expect(asking.map(b => b.type)).toEqual(['text', 'chart', 'card_list', 'notice', 'buttons', 'card_list']);
+    expect(asking[2].items.map((i: any) => i.title)).toEqual(['杯数 2杯']);
+    expect(asking[3].text).toBe('删除这条记录？ 杯数 2杯');
+    const left = await act(asking[4].buttons[0].action);
+    expect(left.find(b => b.type === 'card_list').items.map((i: any) => i.title)).toEqual(['杯数 3杯']);
+  });
+
   it('每日卡片：有每日卡片的自建插件出一张，没有的不出也不报错', async () => {
     const dailyId = await insertRecipe(ds!, userA, DAILY_LINE, { install: true });
     const waterId = await insertRecipe(ds!, userA, WATER, { install: true });
```

改 `backend/src/plugins/recipes/user-plugins.http.spec.ts`：

```diff
--- a/backend/src/plugins/recipes/user-plugins.http.spec.ts
+++ b/backend/src/plugins/recipes/user-plugins.http.spec.ts
@@ -239,11 +239,22 @@ describe.skipIf(!ds)('POST /api/plugins/mine/preview 和 POST /api/plugins/mine
       }
     });
 
+    it('能整理成任务、又记数字的：图同样看得出高低，不是只有两天', async () => {
+      await startAllowingA();
+      const draft = exampleDraft('inbox', 'inbox');
+      const priced = { ...draft, record: { fields: [...draft.record!.fields, { label: '花多少', type: 'number', unit: '元' }] } };
+      const page = (await preview(priced)).find(s => s.type === 'page')!;
+      const chart = page.blocks.find((b: any) => b.type === 'chart');
+      expect(chart.points.length).toBeGreaterThan(10);
+      expect(new Set(chart.points.map((p: any) => p.value)).size).toBeGreaterThan(2);
+    });
+
     it('日期按用户的时区：世界标准时间还是 24 号，上海已经是 25 号', async () => {
       vi.setSystemTime(new Date('2026-12-24T17:00:00Z'));
       await startAllowingA();
       const page = (await preview(exampleDraft('log', 'water'))).find(s => s.type === 'page')!;
       expect(page.blocks[1].items.map((i: any) => i.meta)).toEqual(['2026-12-25', '2026-12-24', '2026-12-23']);
+      expect(page.blocks[0]).toMatchObject({ from: '2026-12-12', to: '2026-12-25' });
     });
 
     it('英文界面用英文', async () => {
```

- [ ] **Step 2: 跑测试，确认按预期失败**

```bash
cd backend && ./node_modules/.bin/vitest run src/plugins/plugin-output.spec.ts src/plugins/recipes/recipe-chart.spec.ts src/plugins/recipes/recipe.provider.spec.ts src/plugins/recipes/recipe-manifest.spec.ts src/plugins/recipes/recipe-sample.spec.ts src/plugins/recipes/user-plugins.http.spec.ts src/plugins/recipes/recipes.framework.http.spec.ts src/chat/llm.service.plugins.spec.ts -t '^(?!.*不是有限的数).*$'
```

预期失败：

```text
× 那句话里是 0（今天抽了 0 支）：前几天按 1 推，图不是平的
× 两个很大又几乎一样的数：刻度也不重复
× 同一天有一条大得离谱：只去掉那一条，别的照样算；几条加起来才超过的也不画
× 算的时候出了别的错：警告里只写错误的名字，不带里面的文字
× 英文：读得通，没有汉字
× "看最近"：能画图的写明会附图、要看走势时也用它；只记文字和选项的照旧
× 画图要的记录没取到：只是没有图，列表照常打开；警告里只写错误的名字
× 卡片放不下时告诉秘书这张没显示，要把内容写进回复；放得下时不带这句
× 能整理成任务、又记数字的：图同样看得出高低，不是只有两天
AssertionError: expected 'A reply shows at most 3 cards, so thi…' to be 'A reply shows at most 3 cards, so thi…' // Object.is equality
AssertionError: expected 2 to be 3 // Object.is equality
TypeError: Cannot read properties of null (reading 'points')
AssertionError: expected '自建插件 u-abcd1234 的 f1 画不出图：记的是 8642 步' to contain 'TypeError'
Test Files  6 failed | 2 passed (8)
Tests  9 failed | 395 passed | 2 skipped (406)
```

- [ ] **Step 3: 写实现**

改 `backend/src/i18n/messages.ts`：

```diff
--- a/backend/src/i18n/messages.ts
+++ b/backend/src/i18n/messages.ts
@@ -72,7 +72,7 @@ export const MESSAGES = {
   'plugin.badOutput': { zh: '插件返回的内容有问题，暂时打不开', en: "The plugin sent something we can't show right now." },
   'plugin.cardNotShown': {
     zh: '一条回复最多显示 {max} 张卡片，这一张没有显示出来，用户看不到。结果里说内容已经在卡片上、不用重复的，这次不算：把这次的内容全部写进你的回复里。',
-    en: "A reply shows at most {max} cards, so this one isn't shown and the user can't see it. If this result says the text is already on the card or not to repeat it, that doesn't apply this time: put the whole result in your reply.",
+    en: "A reply shows at most {max} cards, so this one isn't shown and the user can't see it. If this result says the content is already on the card or not to repeat it, that doesn't apply this time: put the whole result in your reply.",
   },
   'plugin.payloadTooLarge': { zh: '附带数据超过 4 KB', en: 'The attached data is larger than 4 KB.' },
   'plugin.aiNews.cardTitle': { zh: '今日 AI 新闻', en: "Today's AI News" },
@@ -335,7 +335,7 @@ export const MESSAGES = {
   'recipe.chart.less': { zh: '{day}，比 {first} 少了 {n}', en: '{day}, down {n} from {first}' },
   'recipe.chart.more': { zh: '{day}，比 {first} 多了 {n}', en: '{day}, up {n} from {first}' },
   'recipe.chart.same': { zh: '{day}，和 {first} 一样', en: '{day}, same as {first}' },
-  'recipe.chart.single': { zh: '{day}，再记一天就能连成线', en: '{day}. Save another day to draw a line' },
+  'recipe.chart.single': { zh: '{day}，再记一天就能连成线', en: '{day}. Record one more day to draw a line' },
   'recipe.chart.total': { zh: '最近 {days} 天一共 {n}，记了 {count} 天', en: 'Last {days} days: {n}. Days saved: {count}' },
   'recipe.chart.done': { zh: '最近 {weeks} 周做了 {count} 天', en: 'Days done in the last {weeks} weeks: {count}' },
   'recipe.page.say': { zh: '你可以说{examples}', en: 'You can say {examples}' },
```

改 `backend/src/plugins/recipes/recipe-chart.ts`：

```diff
--- a/backend/src/plugins/recipes/recipe-chart.ts
+++ b/backend/src/plugins/recipes/recipe-chart.ts
@@ -3,7 +3,7 @@
 import { Logger } from '@nestjs/common';
 import type { Language } from '../../i18n/language';
 import { t } from '../../i18n/messages';
-import { validateChatCard, type PluginChart } from '../plugin-output';
+import { PluginOutputError, validateChatCard, type PluginChart } from '../plugin-output';
 import type { RecipeField } from './recipe-package';
 import type { RecipeRecord } from './recipe-records.service';
 import { latestOf, mondayOf, round6, streakOf, subDays, sumOf } from './recipe-stats';
@@ -41,12 +41,14 @@ export function chartRecordsFrom(fields: RecipeField[], today: string, askedDays
   return days.length > 0 ? days.sort()[0] : null;
 }
 
-/** 刻度：1、2、5 乘 10 的几次方里最小、又不超过 4 个刻度的那一档，上下各取到整格 */
+/** 刻度：1、2、5 乘 10 的几次方里最小、又不超过 4 个刻度的那一档，上下各取到整格。算不出来时抛错 */
 export function ticksFor(min: number, max: number): number[] {
   // 只有一个数或者全都一样：上下各放宽 1，线画在中间；都是 0 时画 0 到 1
   const [low, high] = min < max ? [min, max] : min === 0 ? [0, 1] : [min - 1, max + 1];
-  // 数都收到了 6 位小数，一格最小就是 0.000001
-  for (let power = Math.max(-6, Math.floor(Math.log10(high - low)) - 1); ; power++) {
+  // 数都收到了 6 位小数，一格最小就是 0.000001；数很大时浮点数分不出那么细，一格也跟着变大，免得相邻两个刻度一样
+  const finest = Math.max(-6, Math.floor(Math.log10(Math.max(Math.abs(low), Math.abs(high)))) - 14);
+  // 数都是有限的，十几档以内一定找得到；写上头，是怕万一传进来无穷大时停不下来，把整个后端卡住
+  for (let power = Math.max(finest, Math.floor(Math.log10(high - low)) - 1); power <= 20; power++) {
     for (const unit of [1, 2, 5]) {
       const at = (i: number) => round6(i * unit * 10 ** power);
       let first = Math.round(low / at(1));
@@ -56,10 +58,14 @@ export function ticksFor(min: number, max: number): number[] {
       if (last - first < 4) return Array.from({ length: last - first + 1 }, (_, i) => at(first + i));
     }
   }
+  throw new RangeError('算不出刻度');
 }
 
 export type ChartData = Pick<PluginChart, 'kind' | 'from' | 'to' | 'ticks' | 'points'>;
 
+/** 这条记录里这一项的数大得离谱，不画 */
+const isHuge = (r: RecipeRecord, key: string) => typeof r.data[key] === 'number' && Math.abs(r.data[key]) > MAX_VALUE;
+
 /** 一个字段的图上每天的数和刻度；records 新的在前。这段时间一天都没有数、或者这个字段不画时是 null */
 export function chartData(field: RecipeField, records: RecipeRecord[], today: string, askedDays = 0): ChartData | null {
   const kind = chartKind(field);
@@ -67,7 +73,10 @@ export function chartData(field: RecipeField, records: RecipeRecord[], today: st
   const from = startOf(kind, today, askedDays);
   const byDay = new Map<string, RecipeRecord[]>();
   for (const r of records) {
-    if (r.day >= from && r.day <= today) byDay.set(r.day, [...(byDay.get(r.day) ?? []), r]);
+    if (r.day < from || r.day > today || isHuge(r, field.key)) continue;
+    const ofDay = byDay.get(r.day);
+    if (ofDay) ofDay.push(r);
+    else byDay.set(r.day, [r]);
   }
   const numberOf = (ofDay: RecipeRecord[]): number | undefined => {
     if (kind === 'line') return latestOf(field.key, ofDay);
@@ -77,6 +86,7 @@ export function chartData(field: RecipeField, records: RecipeRecord[], today: st
   };
   const points = [...byDay].flatMap(([day, ofDay]) => {
     const value = numberOf(ofDay);
+    // 每条都不大、一天加起来却超过的也不画
     return value === undefined || Math.abs(value) > MAX_VALUE ? [] : [{ day, value: round6(value) }];
   }).sort((a, b) => (a.day < b.day ? -1 : 1));
   if (points.length === 0) return null;
@@ -135,18 +145,20 @@ function chartWords(
 export function recipeCharts(
   pluginId: string, fields: RecipeField[], records: RecipeRecord[], today: string, language: Language, askedDays = 0,
 ): PluginChart[] {
-  const drawn: Array<{ label: string; chart: PluginChart }> = [];
+  const drawn: PluginChart[] = [];
   for (const field of fields) {
     if (drawn.length === MAX_CHARTS) break;
     try {
       const data = chartData(field, records, today, askedDays);
       if (data === null) continue;
-      const chart: PluginChart = { type: 'chart', ...data, ...chartWords(field, data, records, language) };
+      const chart: PluginChart = { type: 'chart', title: field.label, ...data, ...chartWords(field, data, records, language) };
       validateChatCard({ blocks: [chart] });
-      drawn.push({ label: field.label, chart });
+      drawn.push(chart);
     } catch (err) {
-      logger.warn(`自建插件 ${pluginId} 的 ${field.key} 画不出图：${(err as Error).message}`);
+      // 检查报的原因里没有记录的内容；别的错误不一定，只写名字
+      logger.warn(`自建插件 ${pluginId} 的 ${field.key} 画不出图：${err instanceof PluginOutputError ? err.message : (err as Error).name}`);
     }
   }
-  return drawn.map(({ label, chart }) => (drawn.length > 1 ? { ...chart, title: label } : chart));
+  // 只有一张时不用写是哪一项
+  return drawn.length > 1 ? drawn : drawn.map(({ title: _title, ...chart }) => chart);
 }
```

改 `backend/src/plugins/recipes/recipe-preview.ts`：

```diff
--- a/backend/src/plugins/recipes/recipe-preview.ts
+++ b/backend/src/plugins/recipes/recipe-preview.ts
@@ -66,9 +66,9 @@ export async function previewScenes(pkg: RecipePackage, ctx: PluginUserContext):
   const sampleOf = (example = '') =>
     sampleValues(fields, example, text(organizes ? 'recipe.scene.firstItem' : 'recipe.preview.sampleText'));
   const sample = sampleOf(saves?.example);
-  // 前几天的示例：能画图的给两周，看得出图的样子；只记文字的给两条；收集箱给一条，换成另一件事
+  // 前几天的示例：能画图的给两周，看得出图的样子；不能画图的，收集箱给一条、别的给两条。收集箱里的文字换成另一件事
   const secondItem = Object.fromEntries(fields.filter(f => organizes && f.type === 'text').map(f => [f.key, text('recipe.scene.secondItem')]));
-  const earlier = samplesBefore(fields, sample).slice(0, organizes ? 1 : fields.some(f => chartKind(f) !== null) ? undefined : 2);
+  const earlier = samplesBefore(fields, sample).slice(0, fields.some(f => chartKind(f) !== null) ? undefined : organizes ? 1 : 2);
   const seed = (n: number, data: Record<string, unknown>): RecipeRecord =>
     ({ id: `${100 + n}`, day: subDays(today, n), data, createdAt: ctx.now });
   const book = memoryBook(fields.length === 0 ? [] : [
```

改 `backend/src/plugins/recipes/recipe-sample.ts`：

```diff
--- a/backend/src/plugins/recipes/recipe-sample.ts
+++ b/backend/src/plugins/recipes/recipe-sample.ts
@@ -145,12 +145,12 @@ const BEFORE: Array<{ times: number; more: number } | null> = [
 /** 那句话里的数的最后一位是多少：62.5 是 0.1，130 是 1 */
 const lastDigit = (n: number) => 10 ** -(`${n}`.split('.')[1]?.length ?? 0);
 
-/** 前两周每天的示例，从昨天往前，没记的那天是 null。由那句话里的数（sampleValues 的结果）推出来，有高有低，看得出图的样子 */
+/** 前两周每天的示例，从昨天往前，没记的那天是 null。由那句话里的数（sampleValues 的结果）推出来，有高有低，看得出图的样子；是 0 时按 1 推 */
 export function samplesBefore(fields: RecipeField[], sample: Record<string, unknown>): Array<Record<string, unknown> | null> {
   return BEFORE.map(day => day && Object.fromEntries(fields.flatMap((f): Array<[string, unknown]> => {
     const said = sample[f.key];
     if (said === undefined) return [];
     if (typeof said !== 'number') return [[f.key, said]];
-    return [[f.key, round6(f.agg === 'latest' ? said + day.more * lastDigit(said) : said * day.times)]];
+    return [[f.key, round6(f.agg === 'latest' ? said + day.more * lastDigit(said) : (said || 1) * day.times)]];
   })));
 }
```

改 `backend/src/plugins/recipes/recipe-texts.ts`：

```diff
--- a/backend/src/plugins/recipes/recipe-texts.ts
+++ b/backend/src/plugins/recipes/recipe-texts.ts
@@ -33,7 +33,7 @@ export const RECIPE_TEXTS = {
     add_record_save_only: { zh: '把用户说的记进这个插件的记录本，字段按用户的话填；这时只存下来，不要建任务', en: "Saves what the user said into this plugin's record book, filling its fields. Only save it here; don't create a task" },
     show_recent:          { zh: '查这个插件记录本里最近几天的记录', en: "Looks up this plugin's records from the last few days" },
     // 有能画图的字段时用这一条：用户说"画个图""看看走势"也该用它，不是让秘书自己拿文字画
-    show_recent_chart:    { zh: '查这个插件记录本里最近几天的记录，回复下方会附一张走势图；用户要看变化、看走势、要图时也用它', en: "Looks up this plugin's records from the last few days, with a chart below the reply. Also use it when the user asks for a trend or chart" },
+    show_recent_chart:    { zh: '查这个插件记录本里最近几天的记录，有数可画时回复下方附走势图；用户要看变化、看走势、要图时也用它', en: "Looks up this plugin's recent records; if any can be charted, a chart appears below the reply. Also use it when asked for a trend or chart" },
     ask_model:            { zh: '把用户的原话或你整理的材料交给这个插件，它按自己的提示词写一段', en: "Passes the user's words or material you prepared to this plugin, which writes a reply from its own prompt" },
     suggest_tasks:        { zh: '把材料交给这个插件，它给出建议任务；拿到后逐条问用户，同意后再用 create_task 建', en: 'Passes material to this plugin, which suggests tasks; ask the user about each one and create only the agreed ones with create_task' },
     // 带着存着的内容一起整理时用这一条：不说会自动带上，秘书会先列一遍、再当材料交进来，同一件事就成了两条
```

改 `backend/src/plugins/recipes/recipe.provider.ts`：

```diff
--- a/backend/src/plugins/recipes/recipe.provider.ts
+++ b/backend/src/plugins/recipes/recipe.provider.ts
@@ -1,5 +1,6 @@
 // backend/src/plugins/recipes/recipe.provider.ts
 import { createHash } from 'crypto';
+import { Logger } from '@nestjs/common';
 import { z } from 'zod';
 import type { EntityManager } from 'typeorm';
 import type { Language } from '../../i18n/language';
@@ -52,6 +53,8 @@ export function shuffledOrder(pluginId: string, round: number, size: number): nu
   return order;
 }
 
+const logger = new Logger('RecipeProvider');
+
 /** 比任何记录都早的合法日期，取"全部记录"时用（PostgreSQL 没有公元 0 年，'0000-01-01' 会报错） */
 const FIRST_DAY = '1970-01-01';
 /** 看最近、带给模型、列出还存着的、插件页最多各取这么多条 */
@@ -523,8 +526,14 @@ export class RecipeProvider implements PluginProvider {
     const today = dateToCN(ctx.now, ctx.timezone);
     const from = chartRecordsFrom(fields, today);
     if (from === null) return [];
-    const records = await this.deps.records.bookFor(ctx.userId, this.id).recent(from, RECIPE_LIMITS.records);
-    return recipeCharts(this.id, fields, records, today, ctx.language);
+    try {
+      const records = await this.deps.records.bookFor(ctx.userId, this.id).recent(from, RECIPE_LIMITS.records);
+      return recipeCharts(this.id, fields, records, today, ctx.language);
+    } catch (err) {
+      // 下面的列表已经取到了：没有图也让人看得到、删得掉
+      logger.warn(`自建插件 ${this.id} 没取到画图要的记录：${(err as Error).name}`);
+      return [];
+    }
   }
 
   /** 插件页下面的内容：最近的记录（上面放图）、全部内容或一段说明；没选显示什么时是空的 */
```

- [ ] **Step 4: 跑测试和静态检查，确认通过**

```bash
cd backend && ./node_modules/.bin/vitest run src/plugins/plugin-output.spec.ts src/plugins/recipes/recipe-chart.spec.ts src/plugins/recipes/recipe.provider.spec.ts src/plugins/recipes/recipe-manifest.spec.ts src/plugins/recipes/recipe-sample.spec.ts src/plugins/recipes/user-plugins.http.spec.ts src/plugins/recipes/recipes.framework.http.spec.ts src/chat/llm.service.plugins.spec.ts
npx tsc --noEmit -p tsconfig.build.json && npx oxlint src/plugins src/i18n
```

预期：

```text
Test Files  8 passed (8)
Tests  406 passed (406)
```

类型检查没有输出、退出码 0；lint 不多出警告。

- [ ] **Step 5: 勾上 tasks.md 的 5.3，提交**

```bash
git add backend/src/chat/llm.service.plugins.spec.ts \
  backend/src/i18n/messages.ts \
  backend/src/plugins/plugin-output.spec.ts \
  backend/src/plugins/recipes/recipe-chart.spec.ts \
  backend/src/plugins/recipes/recipe-chart.ts \
  backend/src/plugins/recipes/recipe-manifest.spec.ts \
  backend/src/plugins/recipes/recipe-preview.ts \
  backend/src/plugins/recipes/recipe-sample.spec.ts \
  backend/src/plugins/recipes/recipe-sample.ts \
  backend/src/plugins/recipes/recipe-texts.ts \
  backend/src/plugins/recipes/recipe.provider.spec.ts \
  backend/src/plugins/recipes/recipe.provider.ts \
  backend/src/plugins/recipes/recipes.framework.http.spec.ts \
  backend/src/plugins/recipes/user-plugins.http.spec.ts \
  openspec/changes/add-record-charts/tasks.md
git commit -m "趋势图：收尾：离谱的数只去掉那一条，算不出刻度就停，没取到数只是没有图" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### Task 5.4: App 收尾：审查攒下的小问题

> **对应 tasks.md 5.4**：App 收尾：各任务审查时攒下的小问题一起改。屏幕窄、字很大、刻度又很长时，头尾两个日期各自缩小、不叠在一起；系统开了粗体文字时，左边给刻度留的地方跟着变宽；量文字用的对象用完就释放；画图区变了也重画。补上审查指出测试拦不住的地方。验证：`flutter test test/plugin_chart_view_test.dart test/plugin_models_test.dart test/plugin_builder_page_test.dart` 通过——宽 320、字放大一倍、刻度到 100000、31 根柱子时文字都在图里；同一页两张图，点第二张收起第一张的提示

**Files:**
- Modify: `frontend/lib/models/plugin_page.dart:211`
- Modify: `frontend/lib/pages/plugins/widgets/chart_layout.dart:45`
- Modify: `frontend/lib/pages/plugins/widgets/plugin_chart_view.dart:90-97, 136, 151-152, 217-218, 259, 289`
- Test: `frontend/test/plugin_builder_page_test.dart:846-847`
- Test: `frontend/test/plugin_chart_view_test.dart:185, 286-306, 359`
- Test: `frontend/test/plugin_models_test.dart:195, 214`
- Modify: `openspec/changes/add-record-charts/tasks.md`（5.4 打勾）

**Interfaces:**
- Consumes: 3.1–3.3 的 `ChartBlock`、`ChartLayout`、`PluginChartView`。
- Produces: `ChartLayout.cells`（要画几个格子，原来两处各算一遍）；其余行为见上面那一项，用法不变。

- [ ] **Step 1: 写会失败的测试**

改 `frontend/test/plugin_builder_page_test.dart`：

```diff
--- a/frontend/test/plugin_builder_page_test.dart
+++ b/frontend/test/plugin_builder_page_test.dart
@@ -843,8 +843,8 @@ void main() {
       final records = [for (final text in ['杯数 2杯', '杯数 6杯', '杯数 4杯']) tester.getTopLeft(find.text(text)).dy];
       expect([tester.getBottomLeft(chart).dy, ...records], [tester.getBottomLeft(chart).dy, ...records]..sort());
       expect(find.textContaining(RegExp(r'^杯数 \d+杯$')), findsNWidgets(3));
-      expect(find.ancestor(of: chart, matching: find.byType(Card)), findsOneWidget);
-      expect(find.ancestor(of: find.text('杯数 4杯'), matching: find.byType(Card)), findsOneWidget);
+      final card = tester.element(find.ancestor(of: chart, matching: find.byType(Card)));
+      expect(tester.element(find.ancestor(of: find.text('杯数 4杯'), matching: find.byType(Card))), same(card), reason: '图和记录在同一张卡片里');
     });
 
     testWidgets('每天给我一条：卡片，和想看全部内容时', (tester) async {
```

改 `frontend/test/plugin_chart_view_test.dart`：

```diff
--- a/frontend/test/plugin_chart_view_test.dart
+++ b/frontend/test/plugin_chart_view_test.dart
@@ -182,6 +182,24 @@ void main() {
         expect(tester.getSize(find.byType(PluginChartView)).width, 288);
       });
     }
+
+    testWidgets('宽 320、字放大一倍、刻度很长、31 根柱子：文字都在图里，头尾两个日期不叠，柱子分得开', (tester) async {
+      final month = {...waterJson, 'from': '2026-11-25', 'ticks': [0, 50000, 100000], 'points': pointsFrom('2026-11-25', [for (var i = 0; i < 31; i++) 90000])};
+      await pumpChart(tester, chartOf(month), width: 320, textScale: 2);
+      final box = tester.getRect(plot);
+      for (final text in ['0', '50000', '100000', '11-25', '12-25']) {
+        final at = tester.getRect(find.text(text));
+        expect(at.left >= box.left - 0.01 && at.right <= box.right + 0.01 && at.bottom <= box.bottom + 0.01, isTrue, reason: '$text 在 $at，图在 $box');
+      }
+      expect(tester.getRect(find.text('11-25')).right, lessThan(tester.getRect(find.text('12-25')).left));
+      final bars = <Rect>[];
+      expect(painted(tester), paints..everything((method, args) {
+        if (method == #drawRRect) bars.add((args[0] as RRect).outerRect);
+        return true;
+      }));
+      expect(bars, hasLength(31));
+      expect([for (var i = 1; i < 31; i++) bars[i].left - bars[i - 1].right], everyElement(greaterThan(1)));
+    });
   });
 
   group('点一天看那天的数', () {
@@ -283,27 +301,45 @@ void main() {
       expect(said(tester), '8 杯  12-24');
     });
 
-    testWidgets('手指在图上竖着滑，照样能滚动页面', (tester) async {
-      await pumpChart(tester, chartOf(waterJson));
-      tester.view.physicalSize = const Size(390, 200);
+    for (final (name, json, day) in [('折线', weightJson, '2026-12-08'), ('柱子', waterJson, '2026-12-16'), ('格子', checkinJson, '2026-12-09')]) {
+      testWidgets('$name：手指在图上竖着滑，照样能滚动页面', (tester) async {
+        await pumpChart(tester, chartOf(json));
+        tester.view.physicalSize = const Size(390, 200);
+        await tester.pump();
+        await tester.dragFrom(at(tester, json, day), const Offset(0, -60));
+        await tester.pump();
+        expect(tester.state<ScrollableState>(find.byType(Scrollable)).position.pixels, greaterThan(20));
+        expect(tip, findsNothing);
+      });
+    }
+
+    testWidgets('同一页有两张图：点第二张，第一张的提示就收起', (tester) async {
+      await tester.pumpWidget(testMaterialApp(
+        theme: AppTheme.light,
+        home: Scaffold(body: ListView(children: [PluginChartView(chart: chartOf(weightJson)), PluginChartView(chart: chartOf(waterJson))])),
+      ));
+      await tester.tapAt(tester.getCenter(plot.first));
       await tester.pump();
-      await tester.dragFrom(at(tester, waterJson, '2026-12-16'), const Offset(0, -60));
+      expect(find.descendant(of: plot.first, matching: tip), findsOneWidget);
+      await tester.tapAt(tester.getCenter(plot.last));
       await tester.pump();
-      expect(tester.state<ScrollableState>(find.byType(Scrollable)).position.pixels, greaterThan(20));
-      expect(tip, findsNothing);
+      expect(tip, findsOneWidget);
+      expect(find.descendant(of: plot.last, matching: tip), findsOneWidget);
     });
 
     for (final (name, json, first, last) in [
       ('折线', weightJson, '2026-11-26', '2026-12-24'), ('柱子', waterJson, '2026-12-12', '2026-12-25'), ('格子', checkinJson, '2026-11-23', '2026-11-29'),
     ]) {
-      testWidgets('$name：点最左、最右那天，提示都不出图的边', (tester) async {
-        await pumpChart(tester, chartOf(json), width: 320);
-        for (final day in [first, last]) {
-          await tester.tapAt(at(tester, json, day));
-          await tester.pump();
-          final (box, inside) = (tester.getRect(plot), tester.getRect(tip));
-          expect(inside.left, greaterThanOrEqualTo(box.left - 0.01), reason: day);
-          expect(inside.right, lessThanOrEqualTo(box.right + 0.01), reason: day);
+      testWidgets('$name：点最左、最右那天，提示都不出图的边；字放大一倍也一样', (tester) async {
+        for (final textScale in [1.0, 2.0]) {
+          await pumpChart(tester, chartOf(json), width: 320, textScale: textScale);
+          for (final day in [first, last]) {
+            await tester.tapAt(at(tester, json, day));
+            await tester.pump();
+            final (box, inside) = (tester.getRect(plot), tester.getRect(tip));
+            expect(inside.left, greaterThanOrEqualTo(box.left - 0.01), reason: '$day，字放大 $textScale 倍');
+            expect(inside.right, lessThanOrEqualTo(box.right + 0.01), reason: '$day，字放大 $textScale 倍');
+          }
         }
       });
     }
@@ -356,6 +392,7 @@ void main() {
 
     testWidgets('读屏念得到图上面的文字和每天的数，不念刻度', (tester) async {
       await pumpChart(tester, chartOf({...checkinJson, 'title': '完成'}));
+      expect(tester.getSemantics(find.byType(PluginChartView)).getSemanticsData().hasAction(SemanticsAction.longPress), isTrue, reason: '读屏时也能长按复制');
       final label = tester.getSemantics(find.byType(PluginChartView)).label;
       expect(label, startsWith('完成\n1 天连续\n最近 5 周做了 24 天\n11-23 做了'));
       expect(label, contains('12-23 没做'));
```

改 `frontend/test/plugin_models_test.dart`：

```diff
--- a/frontend/test/plugin_models_test.dart
+++ b/frontend/test/plugin_models_test.dart
@@ -192,6 +192,7 @@ void main() {
       expect(line.ticks, [62.0, 62.5, 63.0]);
       expect(line.points, {DateTime.utc(2026, 11, 26): 64.0, DateTime.utc(2026, 12, 24): 62.4});
       expect(line.days, 30);
+      expect(line.points[line.dayAt(28)], 62.4, reason: '按第几天算出来的日期查得到数');
       expect(line.copyText, '体重\n62.4 公斤\n12-24，比 11-26 少了 1.6 公斤');
       for (final (name, kind) in [('bar', ChartKind.bar), ('month', ChartKind.month)]) {
         final chart = PluginBlock.fromJson({'type': 'chart', 'kind': name, 'value': '3', 'from': '2026-12-25', 'to': '2026-12-25', 'points': []});
@@ -211,6 +212,10 @@ void main() {
     test('Scenario 不认识的图：以后新加的画法按不认识的积木跳过', () {
       final chart = PluginBlock.fromJson({'type': 'chart', 'kind': 'radar', 'value': '3', 'from': '2026-12-25', 'to': '2026-12-25', 'points': []});
       expect(chart, isA<UnsupportedBlock>());
+      for (final kind in [null, 3]) {
+        final odd = PluginBlock.fromJson({'type': 'chart', 'kind': kind, 'value': '3', 'from': '2026-12-25', 'to': '2026-12-25', 'points': []});
+        expect(odd, isA<UnsupportedBlock>(), reason: 'kind 是 $kind');
+      }
     });
 
     test('不认识的积木类型：返回 UnsupportedBlock，不抛错', () {
```

- [ ] **Step 2: 跑测试，确认按预期失败**

```bash
cd frontend && flutter test test/plugin_chart_view_test.dart test/plugin_models_test.dart test/plugin_builder_page_test.dart
```

预期失败：

```text
× 画出来 宽 320、字放大一倍、刻度很长、31 根柱子：文字都在图里，头尾两个日期不叠，柱子分得开
```

- [ ] **Step 3: 写实现**

改 `frontend/lib/models/plugin_page.dart`：

```diff
--- a/frontend/lib/models/plugin_page.dart
+++ b/frontend/lib/models/plugin_page.dart
@@ -208,7 +208,8 @@ final class ChartBlock extends PluginBlock {
     required this.points,
   });
 
-  /// 不认识的画法返回 null：以后服务端新加一种，旧版 App 跳过它
+  /// 不认识的画法返回 null：以后服务端新加一种，旧版 App 跳过它。
+  /// 别的必填字段服务端下发前检查过，缺了照样抛错
   static ChartBlock? tryParse(Map<String, dynamic> json) {
     final kind = ChartKind.values.asNameMap()[json['kind']];
     if (kind == null) return null;
```

改 `frontend/lib/pages/plugins/widgets/chart_layout.dart`：

```diff
--- a/frontend/lib/pages/plugins/widgets/chart_layout.dart
+++ b/frontend/lib/pages/plugins/widgets/chart_layout.dart
@@ -42,6 +42,9 @@ class ChartLayout {
 
   int get rows => ((_lead + chart.days) / 7).ceil();
 
+  /// 要画几个格子：从第一天到最后一周的周日
+  int get cells => rows * 7 - _lead;
+
   double yOf(double value) {
     final (low, high) = (chart.ticks.first, chart.ticks.last);
     return plot.bottom - plot.height * (value - low) / (high - low);
```

改 `frontend/lib/pages/plugins/widgets/plugin_chart_view.dart`：

```diff
--- a/frontend/lib/pages/plugins/widgets/plugin_chart_view.dart
+++ b/frontend/lib/pages/plugins/widgets/plugin_chart_view.dart
@@ -87,14 +87,15 @@ class _PlotState extends State<_Plot> {
     final _Plot(:chart, :width) = widget;
     final c = context.colors;
     final scaler = MediaQuery.textScalerOf(context);
-    // 和 Text 一样并上外面的样式：量出来的宽度才包括主题里的字间距
-    final style = DefaultTextStyle.of(context).style.merge(AppText.micro.copyWith(color: c.textWeak));
-    Size measure(String text) => (TextPainter(
-          text: TextSpan(text: text, style: style),
-          textDirection: TextDirection.ltr,
-          textScaler: scaler,
-        )..layout())
-            .size;
+    // 和 Text 一样并上外面的样式、跟着系统的粗体设置：量出来的宽度才和画出来的一样
+    var style = DefaultTextStyle.of(context).style.merge(AppText.micro.copyWith(color: c.textWeak));
+    if (MediaQuery.boldTextOf(context)) style = style.copyWith(fontWeight: FontWeight.bold);
+    Size measure(String text) {
+      final painter = TextPainter(text: TextSpan(text: text, style: style), textDirection: TextDirection.ltr, textScaler: scaler)..layout();
+      final size = painter.size;
+      painter.dispose();
+      return size;
+    }
     final isMonth = chart.kind == ChartKind.month;
     final line = measure('0').height;
     final layout = ChartLayout(chart, width, ChartLabels(
@@ -133,7 +134,7 @@ class _PlotState extends State<_Plot> {
                     rect: Rect.fromLTWH(layout.cellOf(0).width * i + ChartLayout.cellGap * i, 0, layout.cellOf(0).width, line),
                     child: Center(child: label(name)),
                   ),
-                for (var i = 0; i < layout.rows * 7 - (chart.from.weekday - 1); i++)
+                for (var i = 0; i < layout.cells; i++)
                   if (chart.points[chart.dayAt(i)] != 1)
                     Positioned.fromRect(
                       rect: layout.cellOf(i),
@@ -148,8 +149,20 @@ class _PlotState extends State<_Plot> {
                     top: layout.yOf(t) - line / 2,
                     child: label(chartNumber(t)),
                   ),
-                Positioned(left: layout.plot.left, bottom: 0, child: label(_monthDay(chart.from))),
-                Positioned(right: 0, bottom: 0, child: label(_monthDay(chart.to))),
+                // 字很大、刻度又很长时两个日期放不下：各缩小一点，不叠在一起
+                Positioned(
+                  left: layout.plot.left,
+                  right: 0,
+                  bottom: 0,
+                  child: Row(
+                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
+                    children: [
+                      Flexible(child: FittedBox(fit: BoxFit.scaleDown, child: label(_monthDay(chart.from)))),
+                      const SizedBox(width: 8),
+                      Flexible(child: FittedBox(fit: BoxFit.scaleDown, child: label(_monthDay(chart.to)))),
+                    ],
+                  ),
+                ),
               ],
               if (_picked case final day?)
                 Positioned.fill(
@@ -214,8 +227,8 @@ class _ChartPainter extends CustomPainter {
   @override
   void paint(Canvas canvas, Size size) {
     final chart = layout.chart;
-    final days = [for (final MapEntry(key: day, :value) in chart.points.entries) (day.difference(chart.from).inDays, value)];
     if (chart.kind == ChartKind.month) return _paintCells(canvas);
+    final days = [for (final MapEntry(key: day, :value) in chart.points.entries) (day.difference(chart.from).inDays, value)];
     final grid = Paint()..color = colors.border;
     for (final t in chart.ticks) {
       canvas.drawLine(Offset(layout.plot.left, layout.yOf(t)), Offset(size.width, layout.yOf(t)), grid);
@@ -256,7 +269,7 @@ class _ChartPainter extends CustomPainter {
 
   void _paintCells(Canvas canvas) {
     final chart = layout.chart;
-    for (var i = 0; i < layout.rows * 7 - (chart.from.weekday - 1); i++) {
+    for (var i = 0; i < layout.cells; i++) {
       final cell = layout.cellOf(i);
       final box = RRect.fromRectAndRadius(cell, const Radius.circular(AppRadius.smValue));
       // 哪天算还没到看图上的最后一天，不看手机今天几号：聊天里的图过几天再看，还是当时的样子
@@ -286,5 +299,9 @@ class _ChartPainter extends CustomPainter {
 
   @override
   bool shouldRepaint(_ChartPainter old) =>
-      old.layout.chart != layout.chart || old.layout.size != layout.size || old.colors != colors || old.picked != picked;
+      old.layout.chart != layout.chart ||
+      old.layout.size != layout.size ||
+      old.layout.plot != layout.plot ||
+      old.colors != colors ||
+      old.picked != picked;
 }
```

- [ ] **Step 4: 跑测试和静态检查，确认通过**

```bash
cd frontend && flutter test test/plugin_chart_view_test.dart test/plugin_models_test.dart test/plugin_builder_page_test.dart
dart analyze --no-fatal-warnings lib test
```

预期：

```text
+196: All tests passed!
```

静态检查没有 error 和 warning（info 级别的提示不算）。

- [ ] **Step 5: 勾上 tasks.md 的 5.4，提交**

```bash
git add frontend/lib/models/plugin_page.dart \
  frontend/lib/pages/plugins/widgets/chart_layout.dart \
  frontend/lib/pages/plugins/widgets/plugin_chart_view.dart \
  frontend/test/plugin_builder_page_test.dart \
  frontend/test/plugin_chart_view_test.dart \
  frontend/test/plugin_models_test.dart \
  openspec/changes/add-record-charts/tasks.md
git commit -m "趋势图：App 收尾：字很大时头尾两个日期不叠在一起，系统开了粗体时刻度也放得下" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### Task 5.5: 整体审查提的几处

> **对应 tasks.md 5.5**：整体审查提的几处一起改："看最近"的结果带上图上写的大字和说明，秘书说的和图对得上；能画图的插件这次没有图时写明没有；英文给一句现成的说法；App 读不出来的图跳过、不抛错；网页版竖着滑时横着抖了一下的不留提示，切到别的应用再回来不自己弹出最后一天。验证：`vitest run src/plugins/recipes src/chat/claim-guard.recipes.spec.ts` 通过——规格 `plugin/recipes`「问连续几天」「好几天没记再问」；`flutter test test/plugin_models_test.dart` 通过；`npx vitest run src/chat` 通过

**Files:**
- Test: `backend/src/chat/claim-guard.recipes.spec.ts:1-11`
- Modify: `backend/src/i18n/messages.ts:273-274`
- Modify: `backend/src/plugins/recipes/recipe-chart.ts:140`
- Test: `backend/src/plugins/recipes/recipe.provider.spec.ts:436`
- Modify: `backend/src/plugins/recipes/recipe.provider.ts:15, 283`
- Modify: `docs/agent-architecture.md:186`
- Modify: `frontend/lib/models/plugin_page.dart:211-230`
- Test: `frontend/test/plugin_models_test.dart:198, 221`
- Test: `web/src/chat/Chart.test.tsx:143-148, 223, 245-249, 257`
- Modify: `web/src/chat/Chart.tsx:39, 65-66, 84-88`
- Modify: `openspec/changes/add-record-charts/tasks.md`（5.5 打勾）

**Interfaces:**
- Consumes: 1–4 组和 5.3、5.4 的全部代码。
- Produces: `recipe-chart.ts` 多 `chartSentence(chart: PluginChart, language: Language): string`；`show_recent` 的结果有图时多 `chart: string[]`（图上写的大字和说明，一张图一句）；文字键 `recipe.recent.noChart`；`ChartBlock.tryParse` 读不出来时返回 null，不再抛错。

- [ ] **Step 1: 写会失败的测试**

改 `backend/src/chat/claim-guard.recipes.spec.ts`：

```diff
--- a/backend/src/chat/claim-guard.recipes.spec.ts
+++ b/backend/src/chat/claim-guard.recipes.spec.ts
@@ -1,14 +1,14 @@
 import { describe, expect, it } from 'vitest';
 import { claimsChangeAfterLookup, claimsTaskChange, claimsUndoChange, correctionPrompt, lookupCorrectionPrompt } from './claim-guard';
 
-// 自建插件"让模型写"交给秘书的说明里给的说法：写完只回一句话，不能被当成没办事却说办好了，不然会多调一次模型
+// 自建插件"让模型写"和"看最近"交给秘书的说明里给的说法：写完只回一句话，不能被当成没办事却说办好了，不然会多调一次模型
 describe('防编造守卫：插件写好文字之后的一句话', () => {
-  it.each(['Here it is.', 'Here it is!', "Here's your report."])('英文 %s 不算声称办好', (text) => {
+  it.each(['Here it is.', 'Here it is!', "Here's your report.", "Here's your chart."])('英文 %s 不算声称办好', (text) => {
     expect(claimsTaskChange(text, 'en')).toBe(false);
     expect(claimsChangeAfterLookup(text, 'en')).toBe(false);
   });
 
-  it.each(['写好了', '写好了，在下面。'])('中文 %s 不算声称办好', (text) => {
+  it.each(['写好了', '写好了，在下面。', '画好了，图在下面。', '已经连着打了 23 天，图在下面。'])('中文 %s 不算声称办好', (text) => {
     expect(claimsTaskChange(text, 'zh')).toBe(false);
     expect(claimsChangeAfterLookup(text, 'zh')).toBe(false);
   });
```

改 `backend/src/plugins/recipes/recipe.provider.spec.ts`：

```diff
--- a/backend/src/plugins/recipes/recipe.provider.spec.ts
+++ b/backend/src/plugins/recipes/recipe.provider.spec.ts
@@ -433,7 +433,49 @@ describe('看最近：数字怎么算', () => {
     const { result, card } = await recentOf(p);
     const onPage = (await p.getPage(makeCtx(), 'home')).blocks.find(b => b.type === 'chart');
     expect(card.blocks).toEqual([onPage, more]);
-    expect(result.note).toBe('走势图已经在回复下方的卡片上，用户看得到。直接回答用户问的，不用逐天复述，也不要用文字画图');
+    expect(result.note).toBe('走势图已经在回复下方的卡片上，用户看得到。chart 是图上写的字：说到最近一次、平均、连续几天时用它的数；用户问的是别的几天时，用 days、thisWeek、lastWeek 的。直接回答用户问的，不用逐天复述，也不要用文字画图；图上没有的内容（比如备注）用户问到照常说');
+  });
+
+  describe('秘书拿得到图上写的字：说的和图对得上', () => {
+    const checkinPkg: RecipePackage = { ...waterPkg, record: { fields: [{ key: 'f1', label: '完成', type: 'boolean' }] } };
+    const weightPkg: RecipePackage = { ...waterPkg, record: { fields: [{ key: 'f1', label: '体重', type: 'number', unit: '公斤', agg: 'latest' }] } };
+
+    it('Scenario 问连续几天：只查了 7 天，也知道已经连着 23 天', async () => {
+      const [p, book] = makeProvider(checkinPkg);
+      for (let n = 23; n >= 1; n--) await book.add(subDays('2026-12-23', n), { f1: true }, checkinPkg.record!.fields, 'zh');
+      const { result, card } = await recentOf(p);
+      expect(result.days).toHaveLength(6);
+      expect(card.blocks[0]).toMatchObject({ value: '23', suffix: '天连续' });
+      expect(result.chart).toEqual(['23 天连续，最近 5 周做了 23 天']);
+    });
+
+    it('Scenario 好几天没记再问：这几天是空的，也说得出最近一次是多少', async () => {
+      const [p, book] = makeProvider(weightPkg);
+      await book.add('2026-12-01', { f1: 64 }, weightPkg.record!.fields, 'zh');
+      await book.add('2026-12-12', { f1: 62.4 }, weightPkg.record!.fields, 'zh');
+      const { result } = await recentOf(p);
+      expect(result.days).toEqual([]);
+      expect(result.chart).toEqual(['62.4 公斤，12-12，比 12-01 少了 1.6 公斤']);
+    });
+
+    it('有几张图时每一条写明是哪一项；英文插件用英文的标点', async () => {
+      const fields: RecipePackage['record'] = { fields: [
+        { key: 'f1', label: 'Weight', type: 'number', unit: 'kg', agg: 'latest' }, { key: 'f2', label: 'Water', type: 'number', unit: 'cups' },
+      ] };
+      const [p, book] = makeProvider({ ...waterPkg, language: 'en', record: fields });
+      await book.add('2026-12-22', { f1: 62.5, f2: 4 }, fields!.fields, 'en');
+      const { result } = await p.capabilities.find(c => c.name === 'show_recent')!.invoke(makeCtx({ language: 'en' }), {}) as { result: any };
+      expect(result.chart).toEqual(['Weight: 62.5 kg; 12-22. Record one more day to draw a line', 'Water: 4 cups a day; Last 14 days: 4 cups. Days saved: 1']);
+      expect(result.note).toContain('"Here\'s your chart."');
+    });
+
+    it('能画图的插件这次没有数可画：告诉秘书下面没有图，免得它说有', async () => {
+      const [p] = makeProvider(waterPkg);
+      const { result, card } = await recentOf(p);
+      expect(card.blocks.map((b: any) => b.type)).toEqual(['text']);
+      expect(result).not.toHaveProperty('chart');
+      expect(result.note).toBe('这几天没有数可画，回复下方没有图，不要说有图');
+    });
   });
 
   it('Scenario 问得比平时画的久：图画到问的那么多天；问得少时照平时画', async () => {
```

改 `frontend/test/plugin_models_test.dart`：

```diff
--- a/frontend/test/plugin_models_test.dart
+++ b/frontend/test/plugin_models_test.dart
@@ -195,7 +195,9 @@ void main() {
       expect(line.points[line.dayAt(28)], 62.4, reason: '按第几天算出来的日期查得到数');
       expect(line.copyText, '体重\n62.4 公斤\n12-24，比 11-26 少了 1.6 公斤');
       for (final (name, kind) in [('bar', ChartKind.bar), ('month', ChartKind.month)]) {
-        final chart = PluginBlock.fromJson({'type': 'chart', 'kind': name, 'value': '3', 'from': '2026-12-25', 'to': '2026-12-25', 'points': []});
+        final chart = PluginBlock.fromJson({
+          'type': 'chart', 'kind': name, 'value': '3', 'from': '2026-12-25', 'to': '2026-12-25', 'points': [], if (name == 'bar') 'ticks': [0, 1],
+        });
         expect((chart as ChartBlock).kind, kind);
       }
     });
@@ -218,6 +220,19 @@ void main() {
       }
     });
 
+    test('图缺了必填的、或者写法变了：只跳过这一张，不连累整段聊天记录', () {
+      const ok = {'type': 'chart', 'kind': 'line', 'value': '62.4', 'from': '2026-12-24', 'to': '2026-12-25', 'ticks': [62, 63], 'points': [{'day': '2026-12-24', 'value': 62.4}]};
+      expect(PluginBlock.fromJson(ok), isA<ChartBlock>());
+      for (final (name, change) in [
+        ('没有大字', {'value': null}), ('大字变成了数', {'value': 62.4}), ('没有起始日', {'from': null}), ('日期写法变了', {'to': '2026/12/25'}),
+        ('没有每天的数', {'points': null}), ('每天的数变成了文字', {'points': [{'day': '2026-12-24', 'value': '62.4'}]}), ('折线没有刻度', {'ticks': null}), ('只有一个刻度', {'ticks': [62]}),
+      ]) {
+        final card = PluginChatCard.fromJson({'blocks': [{...ok, ...change}, {'type': 'text', 'text': '看全部'}]});
+        expect(card.blocks.first, isA<UnsupportedBlock>(), reason: name);
+        expect(card.blocks.last, isA<TextBlock>(), reason: name);
+      }
+    });
+
     test('不认识的积木类型：返回 UnsupportedBlock，不抛错', () {
       final b = PluginBlock.fromJson({'type': 'fancy_widget', 'data': 'x'});
       expect(b, isA<UnsupportedBlock>());
```

改 `web/src/chat/Chart.test.tsx`：

```diff
--- a/web/src/chat/Chart.test.tsx
+++ b/web/src/chat/Chart.test.tsx
@@ -140,12 +140,16 @@ describe('图', () => {
   });
 
   describe('选一天看那天的数', () => {
+    let byKeyboard = true;
+    beforeEach(() => { byKeyboard = true; });
     /** 没有量宽度的浏览器里图是 300 宽，坐标可以直接用 */
     const open = (chart: ChartBlock) => {
       const box = show(chart), svg = box.querySelector('svg')!;
       const [width, height] = at(svg, 'width', 'height');
       svg.getBoundingClientRect = () => ({ left: 0, top: 0, width, height, right: width, bottom: height, x: 0, y: 0, toJSON: () => '' });
       const move = (x: number, y = 50) => fireEvent.pointerMove(svg, { clientX: x, clientY: y, pointerType: 'mouse' });
+      // jsdom 分不清焦点是键盘带来的还是点上去的（一律当成键盘），测试里替它说；真的浏览器里另外验过
+      svg.matches = ((selector: string) => selector === ':focus-visible' && byKeyboard) as typeof svg.matches;
       return { box, svg, move, tip: () => box.querySelector('.tip')?.textContent ?? null };
     };
 
@@ -220,6 +224,7 @@ describe('图', () => {
       if (end === 'cancel') fireEvent.pointerCancel(svg, on(points[points.length - 1]));
       else fireEvent.pointerUp(svg, on(points[points.length - 1]));
       fireEvent.pointerLeave(svg, { pointerType: 'touch' });
+      byKeyboard = false;
       if (end === 'up') { fireEvent.focus(svg); fireEvent.click(svg, on(points[points.length - 1])); }
     };
 
@@ -242,11 +247,31 @@ describe('图', () => {
         expect(tip()).toBeNull();
         cleanup();
       }
+      // 起手时横着抖了一下，浏览器才认出是在滚动：已经弹出来的也收起
+      const { svg, tip } = open(water);
+      touch(svg, [[150, 90], [158, 91], [160, 60]], 'cancel');
+      expect(tip()).toBeNull();
+    });
+
+    it('点过图以后切到别的应用再回来：浏览器把焦点还给图，不自己弹出最后一天', () => {
+      const { svg, tip } = open(water);
+      touch(svg, [[299, 50]]);
+      fireEvent.blur(svg);
+      fireEvent.focus(svg);
+      expect(tip()).toBeNull();
     });
 
     it('触屏上按住横着滑：折线和柱子一天一天跟着变，松手后还留着；竖着滑仍归页面', () => {
       const { svg, tip } = open(water);
-      touch(svg, [[100, 50], [120, 50], [299, 52]]);
+      const on = (x: number, y: number) => ({ clientX: x, clientY: y, pointerType: 'touch' });
+      fireEvent.pointerDown(svg, on(120, 50));
+      expect(tip()).toBeNull();
+      fireEvent.pointerMove(svg, on(280, 51));
+      expect(tip()).toBe('8 杯12-24');
+      fireEvent.pointerMove(svg, on(299, 52));
+      expect(tip()).toBe('3 杯12-25');
+      fireEvent.pointerUp(svg, on(299, 52));
+      fireEvent.pointerLeave(svg, { pointerType: 'touch' });
       expect(tip()).toBe('3 杯12-25');
       expect(svg.classList.contains('slide')).toBe(true);
       cleanup();
@@ -254,6 +279,7 @@ describe('图', () => {
     });
 
     it('点还没到的日子、点星期那一行：没有反应，也不会因为得到焦点就跳出最后一天', () => {
+      byKeyboard = false;
       for (const pointerType of ['touch', 'mouse']) {
         const { svg, tip } = open(checkin);
         for (const [x, y] of [[290, 220], [20, 8]]) {
```

- [ ] **Step 2: 三处各跑一遍，确认按预期失败**（前后端不要同时跑）

```bash
cd backend && ./node_modules/.bin/vitest run src/plugins/recipes/recipe.provider.spec.ts src/chat/claim-guard.recipes.spec.ts
cd ../frontend && flutter test test/plugin_models_test.dart
cd ../web && npx vitest run src/chat/Chart.test.tsx
```

预期失败：

```text
后端 5 例：Scenario 问最近情况时给图…、Scenario 问连续几天：只查了 7 天，也知道已经连着 23 天、Scenario 好几天没记再问…、有几张图时每一条写明是哪一项…、能画图的插件这次没有数可画…
App 1 例：图缺了必填的、或者写法变了：只跳过这一张，不连累整段聊天记录（type 'Null' is not a subtype of type 'String' in type cast）
网页版 2 例：触屏上竖着滑是要滚动页面：经过图时不弹出提示、点过图以后切到别的应用再回来：浏览器把焦点还给图，不自己弹出最后一天
```

- [ ] **Step 3: 写实现**

改 `backend/src/i18n/messages.ts`：

```diff
--- a/backend/src/i18n/messages.ts
+++ b/backend/src/i18n/messages.ts
@@ -270,8 +270,13 @@ export const MESSAGES = {
   'recipe.recent.none': { zh: '这几天没有记录', en: 'No records in these days' },
   // 只给秘书看：它看不到卡片
   'recipe.recent.chartNote': {
-    zh: '走势图已经在回复下方的卡片上，用户看得到。直接回答用户问的，不用逐天复述，也不要用文字画图',
-    en: "The chart is already on the card below your reply and the user can see it. Just answer what they asked; don't list the days one by one or draw a chart in text",
+    zh: '走势图已经在回复下方的卡片上，用户看得到。chart 是图上写的字：说到最近一次、平均、连续几天时用它的数；用户问的是别的几天时，用 days、thisWeek、lastWeek 的。直接回答用户问的，不用逐天复述，也不要用文字画图；图上没有的内容（比如备注）用户问到照常说',
+    en: 'The chart is already on the card below your reply and the user can see it. `chart` is the text shown on it: use those numbers for the latest value, the average or the days in a row, and days, thisWeek and lastWeek when the user asks about other days. Just answer what they asked; if they only want the chart, say something short like "Here\'s your chart." Don\'t list the days one by one or draw a chart in text. If they ask about something that isn\'t on the chart, such as notes, answer as usual',
+  },
+  // 能画图的插件，这次没有数可画
+  'recipe.recent.noChart': {
+    zh: '这几天没有数可画，回复下方没有图，不要说有图',
+    en: "There's nothing to chart for these days, so there's no chart below your reply. Don't say there is one",
   },
   'recipe.ask.note': {
     zh: '全文已经在回复下方的卡片上，用户看得到。你只回一句话（比如"写好了"），不要重复全文',
```

改 `backend/src/plugins/recipes/recipe-chart.ts`：

```diff
--- a/backend/src/plugins/recipes/recipe-chart.ts
+++ b/backend/src/plugins/recipes/recipe-chart.ts
@@ -137,6 +137,12 @@ function chartWords(
   };
 }
 
+/** 图上写的字连成一句，交给秘书：它看不到图，说的数要和图上的一样 */
+export function chartSentence({ title, value, suffix, note }: PluginChart, language: Language): string {
+  const said = [[value, suffix].filter(Boolean).join(' '), note].filter(Boolean).join(language === 'zh' ? '，' : '; ');
+  return title ? `${title}${language === 'zh' ? '：' : ': '}${said}` : said;
+}
+
 /**
  * 记过的内容画成图，最多 3 张，按字段的先后取有数的；有几张时每张写明是哪一项。
  * records 新的在前，要从 chartRecordsFrom 那天取起。
```

改 `backend/src/plugins/recipes/recipe.provider.ts`：

```diff
--- a/backend/src/plugins/recipes/recipe.provider.ts
+++ b/backend/src/plugins/recipes/recipe.provider.ts
@@ -12,7 +12,7 @@ import { PLUGIN_LIMITS, validateActionResult, validateChatCard, validatePage } f
 import {
   buildRecipeManifest, recipeCapabilityNames, recipeCapabilityDescription, storedCapabilityDescription,
 } from './recipe-manifest';
-import { chartRecordsFrom, recipeCharts } from './recipe-chart';
+import { chartKind, chartRecordsFrom, chartSentence, recipeCharts } from './recipe-chart';
 import { RECIPE_LIMITS, saveExample, type RecipePackage, type RecipeField, type RecipeDaily } from './recipe-package';
 import type { AuthorPromptOutput, RecipeModel } from './recipe-model';
 import { runAuthorPrompt, parseSuggestions } from './recipe-model';
@@ -280,7 +280,10 @@ export class RecipeProvider implements PluginProvider {
                 thisWeek: weekOf(monday, today),
                 lastWeek: weekOf(lastMonday, subDays(monday, 1)),
                 records: recordsOut,
-                ...(charts.length > 0 ? { note: t('recipe.recent.chartNote', {}, ctx.language) } : {}),
+                // 秘书看不到图：把图上写的字也给它，免得文字说"最近没有记录"、图上写着 62.4 公斤
+                ...(charts.length > 0
+                  ? { chart: charts.map(c => chartSentence(c, ctx.language)), note: t('recipe.recent.chartNote', {}, ctx.language) }
+                  : pkg.record!.fields.some(f => chartKind(f) !== null) ? { note: t('recipe.recent.noChart', {}, ctx.language) } : {}),
               },
               card,
             };
```

改 `docs/agent-architecture.md`：

```diff
--- a/docs/agent-architecture.md
+++ b/docs/agent-architecture.md
@@ -183,7 +183,7 @@ flowchart TD
 
 `PluginChatBridge.buildTools(user, providers, cards, language)` 把已安装插件的能力变成 LangChain 工具注入 `streamChat`。工具执行结果的卡片走旁路：写进 `cards` 数组（最多 3 张），**不**进交给模型的工具结果，避免 token 浪费和提示词注入。已经有 3 张时，后面那张不存，结果里多一个 `cardNotShown`，要秘书把内容写进回复。不合格的卡片（不通过 `validateChatCard`）静默丢弃，文字照常下发。
 
-自建插件（`RecipeProvider`）的本事有四种：`add_record`（记一条到记录本）、`show_recent`（查记录本最近 N 天，按全部记录算合计或最近一次；另给从周一算起的 `thisWeek`、`lastWeek`，问"这周""上周"时和每日卡片对得上；有数字或是/否可画时，卡片放走势图、不再逐天列，结果里每天的数照给，另多一个 `note` 告诉秘书图已经在回复下方，不用逐天复述，也不要用文字画图）、`ask_model`（让模型按作者提示词处理材料，输出最多 2000 字，超过时末尾写明后面没放下；全文放在能复制的卡片上，结果里要求秘书只回一句话）、`suggest_tasks`（让模型给出建议任务列表，日期、时间写得不对的只去掉那一项；不附卡片，结果里要求秘书在回复里带序号逐条列出、问过再建）。插件同时有记录本和 `suggest_tasks` 时自动多两项：`list_records`（只读，列出还存着的内容和编号，最多 50 条）和 `remove_records`（按编号拿走 1–20 条，算改动数据，附“已拿走”卡片）。`suggest_tasks` 的结果只含建议文本，不含任何任务工具调用；是否建任务完全由系统提示词规则（规则 13/19）和用户的回答决定。
+自建插件（`RecipeProvider`）的本事有四种：`add_record`（记一条到记录本）、`show_recent`（查记录本最近 N 天，按全部记录算合计或最近一次；另给从周一算起的 `thisWeek`、`lastWeek`，问"这周""上周"时和每日卡片对得上；有数字或是/否可画时，卡片放走势图、不再逐天列，结果里每天的数照给，另多 `chart`（图上写的大字和说明，一张图一句，秘书说最近一次、平均、连续几天时用它，和图对得上）和 `note`（图已经在回复下方，不用逐天复述，也不要用文字画图；能画图、这次却没有数可画时写明没有图））、`ask_model`（让模型按作者提示词处理材料，输出最多 2000 字，超过时末尾写明后面没放下；全文放在能复制的卡片上，结果里要求秘书只回一句话）、`suggest_tasks`（让模型给出建议任务列表，日期、时间写得不对的只去掉那一项；不附卡片，结果里要求秘书在回复里带序号逐条列出、问过再建）。插件同时有记录本和 `suggest_tasks` 时自动多两项：`list_records`（只读，列出还存着的内容和编号，最多 50 条）和 `remove_records`（按编号拿走 1–20 条，算改动数据，附“已拿走”卡片）。`suggest_tasks` 的结果只含建议文本，不含任何任务工具调用；是否建任务完全由系统提示词规则（规则 13/19）和用户的回答决定。
 
 AI 每天现写的卡片一天只写一次：还没写完又来取的等同一份（记在进程里，后端只有一个实例）。
 
```

改 `frontend/lib/models/plugin_page.dart`：

```diff
--- a/frontend/lib/models/plugin_page.dart
+++ b/frontend/lib/models/plugin_page.dart
@@ -208,26 +208,32 @@ final class ChartBlock extends PluginBlock {
     required this.points,
   });
 
-  /// 不认识的画法返回 null：以后服务端新加一种，旧版 App 跳过它。
-  /// 别的必填字段服务端下发前检查过，缺了照样抛错
+  /// 读不出来的返回 null：不认识的画法，或者少了哪一项、写法变了。
+  /// 图存在聊天记录里，抛错会让整段记录都打不开；以后服务端改了，旧版 App 只是少一张图
   static ChartBlock? tryParse(Map<String, dynamic> json) {
     final kind = ChartKind.values.asNameMap()[json['kind']];
     if (kind == null) return null;
-    return ChartBlock(
-      kind: kind,
-      title: json['title'] as String?,
-      value: json['value'] as String,
-      suffix: json['suffix'] as String?,
-      unit: json['unit'] as String?,
-      note: json['note'] as String?,
-      from: _day(json['from']),
-      to: _day(json['to']),
-      ticks: [for (final t in json['ticks'] as List<dynamic>? ?? []) (t as num).toDouble()],
-      points: {
-        for (final p in (json['points'] as List<dynamic>).cast<Map<String, dynamic>>())
-          _day(p['day']): (p['value'] as num).toDouble(),
-      },
-    );
+    try {
+      final ticks = [for (final t in json['ticks'] as List<dynamic>? ?? []) (t as num).toDouble()];
+      if (kind != ChartKind.month && ticks.length < 2) return null;
+      return ChartBlock(
+        kind: kind,
+        title: json['title'] as String?,
+        value: json['value'] as String,
+        suffix: json['suffix'] as String?,
+        unit: json['unit'] as String?,
+        note: json['note'] as String?,
+        from: _day(json['from']),
+        to: _day(json['to']),
+        ticks: ticks,
+        points: {
+          for (final p in (json['points'] as List<dynamic>).cast<Map<String, dynamic>>())
+            _day(p['day']): (p['value'] as num).toDouble(),
+        },
+      );
+    } catch (_) {
+      return null;
+    }
   }
 
   /// 只有日期，按世界标准时间存：换算天数时不受夏令时影响
```

改 `web/src/chat/Chart.tsx`：

```diff
--- a/web/src/chat/Chart.tsx
+++ b/web/src/chat/Chart.tsx
@@ -36,7 +36,7 @@ function said(chart: ChartBlock, day: string) {
 function usePick(chart: ChartBlock, width: number, order: string[], at: (x: number, y: number) => string | null | undefined, anchor: (day: string) => number[]) {
   const [day, setDay] = useState<string | null>(null);
   const svg = useRef<SVGSVGElement>(null);
-  // 按下去的地方，和有没有横着滑起来；点完清掉，之后再得到焦点就是键盘来的
+  // 手指按下去的地方，和有没有横着滑起来
   const press = useRef<{ x: number; y: number; slid: boolean } | null>(null);
   const slides = chart.kind !== 'month', height = heightAt(chart, width);
   const dayOf = (e: React.PointerEvent) => {
@@ -62,8 +62,8 @@ function usePick(chart: ChartBlock, width: number, order: string[], at: (x: numb
   };
   const lift = (e: React.PointerEvent) => {
     if (e.pointerType === 'mouse') return;
-    if (press.current?.slid) { press.current = null; return; }
-    const next = dayOf(e);
+    const next = press.current?.slid ? null : dayOf(e); // 滑完抬手，停在最后那天
+    press.current = null;
     if (next) setDay((now) => (now === next ? null : next)); // 再点一次收起
   };
   const step = (e: React.KeyboardEvent) => {
@@ -81,11 +81,12 @@ function usePick(chart: ChartBlock, width: number, order: string[], at: (x: numb
       'aria-label': [chartText(chart), ...chart.points.map((p) => `${p.day.slice(5)} ${said(chart, p.day)}`)].join('\n'),
       onPointerDown: (e: React.PointerEvent) => { press.current = { x: e.clientX, y: e.clientY, slid: false }; },
       onPointerMove: move, onPointerUp: lift, onKeyDown: step,
-      onPointerCancel: () => { press.current = null; }, // 浏览器接手去滚动页面了
+      // 浏览器接手去滚动页面了：起手时横着抖了一下、已经弹出来的也收起
+      onPointerCancel: () => { if (press.current?.slid) setDay(null); press.current = null; },
       onPointerLeave: (e: React.PointerEvent) => { if (e.pointerType === 'mouse') setDay(null); }, // 触屏松手后还留着
-      onClick: () => { press.current = null; },
-      onFocus: () => { if (!press.current) setDay((now) => now ?? order[order.length - 1] ?? null); },
-      onBlur: () => { press.current = null; setDay(null); },
+      // 只有键盘走过来的才先选最后一天：点上去的、切到别的应用再回来的都不算
+      onFocus: (e: React.FocusEvent) => { if (e.currentTarget.matches(':focus-visible')) setDay(order[order.length - 1] ?? null); },
+      onBlur: () => setDay(null),
     },
     // 横着往回挪的比例和位置一样：在最左时左边对齐、最右时右边对齐，文字多长都不出图的左右边
     tip: day && (
```

- [ ] **Step 4: 跑测试和静态检查，确认通过**

```bash
cd backend && ./node_modules/.bin/vitest run src/plugins/recipes src/chat/claim-guard.recipes.spec.ts && npx tsc --noEmit -p tsconfig.build.json && npx oxlint src/plugins src/i18n
cd ../frontend && flutter test test/plugin_models_test.dart test/plugin_block_view_test.dart test/plugin_chart_view_test.dart test/message_bubble_plugin_card_test.dart && dart analyze --no-fatal-warnings lib test
cd ../web && npx vitest run src/chat && npx tsc -b && npm run lint && npm run build
```

预期：三处测试全过；类型检查、lint、静态检查没有 error，不多出警告。

- [ ] **Step 5: 勾上 tasks.md 的 5.5，分三个提交**

```bash
git add backend docs/agent-architecture.md
git commit -m "趋势图：秘书拿得到图上写的字，说的和图对得上；没有图时写明没有" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
git add frontend
git commit -m "趋势图：App 读不出来的图跳过，不连累整段聊天记录" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
git add web openspec/changes/add-record-charts/tasks.md
git commit -m "趋势图：网页版竖着滑时抖一下不留提示，切走再回来不自己弹出" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### Task 5.6: 合进主线，把网页的插件页接上

> **对应 tasks.md 5.6**：合进主线，把网页的插件页接上：主线多了第 3A 批（#123），网页有了自己的插件页，手机和网页收到新页面都会回到顶部。合并冲突；图的组件挪到 `web/src/plugins/`，插件页和聊天卡片共用；动作换来的页面在问用户一件事时留在原来的位置、滚到看得见，答完也留在原处；网页上的图和记录一样宽，「复制」不压住日期，点图不出现焦点框；规格 `plugin/page`、`web/plugins` 接着第 3A 批的改。验证：`flutter test test/plugin_page_test.dart test/plugin_page_connection_test.dart test/plugin_block_view_test.dart` 通过——规格 `plugin/page`「往下翻着点一条记录」；`npx vitest run src/pluginpage.test.tsx src/plugins src/chat` 通过——规格 `web/plugins`「删除自建插件的一条记录」「插件页上的图」「卡片里有图」；真的后端加真的浏览器，桌面宽、手机宽、测试模式各走一遍，对照 design.md [F4]、[F5]

**Files:**
- Move（合并时）: `web/src/chat/Chart.tsx`、`Chart.test.tsx`、`chart.fixtures.ts` → `web/src/plugins/`
- Modify: `frontend/lib/models/plugin_page.dart:264`
- Modify: `frontend/lib/pages/plugins/plugin_page.dart:57-62, 95-99`
- Modify: `frontend/lib/pages/plugins/widgets/plugin_block_view.dart:31-34`
- Test: `frontend/test/plugin_page_test.dart:229-243, 330-338, 508-525, 535-545, 579-580, 782`
- Modify: `openspec/design.md:171-173`
- Modify: `web/src/pages/PluginPage.tsx:20-26`
- Test: `web/src/pluginpage.test.tsx:9, 86, 234, 262, 349, 415-420 等 8 处`
- Modify: `web/src/plugins/Blocks.tsx:120`
- Modify: `web/src/theme.css:92, 142-148`
- Modify: `openspec/changes/add-record-charts/tasks.md`（5.6 打勾）

**Interfaces:**
- Consumes: 主线 `d8389bb`（#121、#123 网页版第 3A 批、#124、#125）；3.4 的 `_Question`；4.1、4.2 的 `Chart`、`ChartBlock`；第 3A 批的 `web/src/plugins/Blocks.tsx`、`web/src/pages/PluginPage.tsx`、App 的 `PluginPageState.version`、`fromAction` 和 `_PageBlocks`。
- Produces: 图的组件、示例和测试在 `web/src/plugins/`（`Chart.tsx`、`Chart.test.tsx`、`chart.fixtures.ts`），`ChartBlock` 在 `web/src/plugins/types.ts`；App 的 `PluginPageSpec.asks` 和 `PluginPageSpec.isQuestion(blocks, i)`；网页上要问的一组外面是 `.question`。

- [ ] **Step 1: 合并主线，解决冲突，单独提交**

这是一个合并提交，不是补丁。`git merge --no-commit --no-ff origin/main` 有 6 个文件冲突，逐个这样解决：

| 文件 | 怎么解决 |
|---|---|
| `frontend/lib/pages/plugins/plugin_page.dart` | 两边都留：第 3A 批的 `key: ValueKey(state.version)` 和 `_PageBlocks`，加上本变更底下给系统导航栏留的 `padding` |
| `frontend/test/plugin_page_test.dart` | 两边的用例都留；「本来就看得见时，页面不动」先去掉，Step 2 换个写法放回来 |
| `web/src/chat/Chat.tsx`、`web/src/types.ts` | 用主线的。第 3A 批把卡片挪到了 `web/src/plugins/PluginCard.tsx` 和 `Blocks.tsx`，类型在 `web/src/plugins/types.ts` |
| `web/src/chat/Chat.test.tsx` | 主线的，加上本变更「卡片里有图」那一例，选择器换成 `.plugincard` |
| `openspec/design.md` | 第 5 节两边都留：九种积木和图的画法，加上第 3A 批的「动作之后」 |

图的三个文件从 `web/src/chat/` 挪到 `web/src/plugins/`，`ChartBlock` 放进 `web/src/plugins/types.ts` 并加进 `PluginBlock`，`Blocks.tsx` 的 `switch` 里加一行 `case 'chart': return <Chart chart={block} />;`。

```bash
cd frontend && flutter test test/plugin_page_test.dart test/plugin_page_connection_test.dart test/plugin_block_view_test.dart
cd ../web && npx vitest run src/plugins src/chat src/pluginpage.test.tsx && npx tsc -b && npm run lint
```

预期：全过。这时测试是绿的，页面还不对：网页点了靠下的一条会跳回顶部，看不到确认。下面几步补上。

- [ ] **Step 2: 写会失败的测试**

第 3A 批的示例页面把确认放在列表最上面，后端现在是放在点的那条下面，所以先把示例改对。

改 `frontend/test/plugin_page_test.dart`：

```diff
--- a/frontend/test/plugin_page_test.dart
+++ b/frontend/test/plugin_page_test.dart
@@ -226,21 +226,29 @@ void main() {
           ],
         ]);
 
-    // 自建插件的插件页（recipe.provider.ts）：50 条记录，点一条就在记录上面问要不要删
-    Map<String, dynamic> recordsPage({String? asking}) => pageJson(title: '喝水', blocks: [
-          {'type': 'text', 'text': '记下每天喝了几杯水'},
-          if (asking != null) ...[
-            {'type': 'notice', 'tone': 'warning', 'text': '删除这条记录？ $asking'},
-            {'type': 'buttons', 'buttons': [
-              {'label': '删除', 'style': 'primary', 'action': {'id': 'delete_record'}},
-              {'label': '取消', 'style': 'secondary', 'action': {'id': 'cancel'}},
-            ]},
-          ],
-          {'type': 'card_list', 'items': [
-            for (var i = 1; i <= 50; i++)
-              {'title': '第 $i 杯', 'meta': '2026-12-25', 'action': {'id': 'pick_record', 'payload': {'recordId': '$i'}}},
+    // 自建插件的插件页（recipe.provider.ts）：50 条记录，点一条就在它下面问要不要删；gone 是删掉的那条
+    Map<String, dynamic> recordsPage({int? asking, int? gone}) {
+      Map<String, dynamic> records(int from, int to) => {
+            'type': 'card_list',
+            'items': [
+              for (var i = from; i <= to; i++)
+                if (i != gone)
+                  {'title': '第 $i 杯', 'meta': '2026-12-25', 'action': {'id': 'pick_record', 'payload': {'recordId': '$i'}}},
+            ],
+          };
+      return pageJson(title: '喝水', blocks: [
+        {'type': 'text', 'text': '记下每天喝了几杯水'},
+        records(1, asking ?? 50),
+        if (asking != null) ...[
+          {'type': 'notice', 'tone': 'warning', 'text': '删除这条记录？ 第 $asking 杯'},
+          {'type': 'buttons', 'buttons': [
+            {'label': '删除', 'style': 'primary', 'action': {'id': 'delete_record'}},
+            {'label': '取消', 'style': 'secondary', 'action': {'id': 'cancel'}},
           ]},
-        ]);
+          records(asking + 1, 50),
+        ],
+      ]);
+    }
 
     // onAction、status：点了动作之后服务端返回什么
     Future<void> open(
@@ -327,15 +335,59 @@ void main() {
       });
     }
 
-    testWidgets('Scenario 往下翻着点一条记录：回到顶部，看得到「删除这条记录？」', (tester) async {
-      await open(tester, recordsPage(), onAction: {'page': recordsPage(asking: '第 40 杯')});
+    testWidgets('Scenario 往下翻着点一条记录：留在原来的位置，确认就在那一条下面', (tester) async {
+      await open(tester, recordsPage(), onAction: {'page': recordsPage(asking: 40)});
       await tester.ensureVisible(find.text('第 40 杯'));
       await tester.pump();
+      final before = tester.getRect(find.text('第 40 杯'));
       await tester.tap(find.text('第 40 杯'));
       await tester.pumpAndSettle();
-
+      expect(tester.getRect(find.text('第 40 杯')), before);
       final screenHeight = tester.view.physicalSize.height / tester.view.devicePixelRatio;
-      expect(tester.getTopLeft(find.text('删除这条记录？ 第 40 杯')).dy, inInclusiveRange(0, screenHeight));
+      expect(tester.getRect(find.text('删除这条记录？ 第 40 杯')).top, greaterThan(before.bottom));
+      expect(tester.getRect(find.widgetWithText(OutlinedButton, '取消')).bottom, lessThanOrEqualTo(screenHeight));
+    });
+
+    for (final (label, page) in [('取消', recordsPage()), ('删除', recordsPage(gone: 40))]) {
+      testWidgets('接着点「$label」：还在原来的位置，不跳回顶部', (tester) async {
+        await open(tester, recordsPage(), onAction: {'page': recordsPage(asking: 40)});
+        await tester.ensureVisible(find.text('第 40 杯'));
+        await tester.pump();
+        final before = tester.getRect(find.text('第 39 杯'));
+        await tester.tap(find.text('第 40 杯'));
+        await tester.pumpAndSettle();
+        await tester.pump(const Duration(milliseconds: 500)); // 刚出来的半秒里点了不算
+        http.bodyOf = (_) => {'page': page};
+        await tester.tap(find.text(label));
+        await tester.pumpAndSettle();
+        expect(find.textContaining('删除这条记录？'), findsNothing);
+        expect(find.text('第 40 杯'), label == '取消' ? findsOneWidget : findsNothing);
+        expect(tester.getRect(find.text('第 39 杯')), before);
+      });
+    }
+
+    testWidgets('新页面只有提示条、没有要选的按钮：照旧回到顶部', (tester) async {
+      final blocks = [
+        ...recordsPage()['blocks'] as List,
+        {'type': 'notice', 'tone': 'warning', 'text': '最近的笔记没取到'},
+        {'type': 'text', 'text': '过一会儿再试'},
+      ];
+      await open(tester, recordsPage(), onAction: {'page': {...recordsPage(), 'blocks': blocks}});
+      await tester.ensureVisible(find.text('第 40 杯'));
+      await tester.pump();
+      await tester.tap(find.text('第 40 杯'));
+      await tester.pumpAndSettle();
+      expect(find.text('最近的笔记没取到'), findsOneWidget);
+      expect(tester.state<ScrollableState>(find.byType(Scrollable).first).position.pixels, 0);
+    });
+
+    testWidgets('打开时就有提示和按钮的（比如飞书没连上），不是在问刚点的那条：点了别的照旧回到顶部', (tester) async {
+      await open(tester, recordsPage(asking: 1), onAction: {'page': recordsPage()});
+      await tester.ensureVisible(find.text('第 40 杯'));
+      await tester.pump();
+      await tester.tap(find.text('第 40 杯'));
+      await tester.pumpAndSettle();
+      expect(tester.state<ScrollableState>(find.byType(Scrollable).first).position.pixels, 0);
     });
 
     testWidgets('翻到下面点一条，只返回提示：停在原来的位置', (tester) async {
@@ -505,24 +557,29 @@ void main() {
   });
 
   group('连点两下只算一次：第二下不点中新页面上刚出现的按钮', () {
-    /// 自建插件的插件页（recipe.provider.ts）：开头两行，然后是记录；点一条，就在记录上面问要不要删
-    Map<String, dynamic> records({bool asking = false}) => pageJson(title: '喝水', blocks: [
-          {'type': 'text', 'text': '记下每天喝了几杯水'},
-          {'type': 'text', 'text': '你可以说"喝了两杯水"'},
-          if (asking) ...[
-            {'type': 'notice', 'tone': 'warning', 'text': '删除这条记录？'},
-            {'type': 'buttons', 'buttons': [
-              {'label': '删除', 'style': 'primary', 'action': {'id': 'delete_record'}},
-              {'label': '取消', 'style': 'secondary', 'action': {'id': 'cancel'}},
-            ]},
-          ],
-          {'type': 'card_list', 'items': [
-            for (var i = 1; i <= 50; i++) {'title': '第 $i 条：早上起床先喝了一杯温水，下午又喝了两杯', 'action': {'id': 'pick_record'}},
+    /// 自建插件的插件页（recipe.provider.ts）：开头两行，然后是记录；点一条，就在它下面问要不要删
+    Map<String, dynamic> records({int? asking}) {
+      Map<String, dynamic> list(int from, int to) => {'type': 'card_list', 'items': [
+            for (var i = from; i <= to; i++)
+              {'title': '第 $i 条：早上起床先喝了一杯温水，下午又喝了两杯', 'action': {'id': 'pick_record', 'payload': {'recordId': i}}},
+          ]};
+      return pageJson(title: '喝水', blocks: [
+        {'type': 'text', 'text': '记下每天喝了几杯水'},
+        {'type': 'text', 'text': '你可以说"喝了两杯水"'},
+        list(1, asking ?? 50),
+        if (asking != null) ...[
+          {'type': 'notice', 'tone': 'warning', 'text': '删除这条记录？'},
+          {'type': 'buttons', 'buttons': [
+            {'label': '删除', 'style': 'primary', 'action': {'id': 'delete_record'}},
+            {'label': '取消', 'style': 'secondary', 'action': {'id': 'cancel'}},
           ]},
-        ]);
+          list(asking + 1, 50),
+        ],
+      ]);
+    }
 
-    /// 评审重现时的屏幕和位置：点中一条记录，确认出来以后同一个位置是「删除」
-    const spot = Offset(100, 225);
+    /// 屏幕最下面：点中的那条下面放不下确认，页面往上让，同一个位置变成「删除」
+    const spot = Offset(100, 885);
 
     Future<void> openRecords(WidgetTester tester) async {
       tester.view
@@ -532,17 +589,18 @@ void main() {
       http.bodyOf = (o) => !o.path.contains('/actions')
           ? records()
           : (o.data as Map)['action'] == 'pick_record'
-              ? {'page': records(asking: true)}
+              ? {'page': records(asking: ((o.data as Map)['payload'] as Map)['recordId'] as int)}
               : {'page': records(), 'toast': '已删除'};
       await pumpPluginPage(tester, 'u-1');
       await tester.pumpAndSettle();
     }
 
-    /// 点一下 [spot]，0.1 秒后确认已经出来了
+    /// 点一下 [spot]，0.1 秒后确认出来，再过 0.2 秒页面让好了位置
     Future<void> pickRecord(WidgetTester tester) async {
       await tester.tapAt(spot);
       await tester.pump(const Duration(milliseconds: 100));
       await tester.pump();
+      await tester.pump(const Duration(milliseconds: 200));
       expect(tester.getRect(find.widgetWithText(FilledButton, '删除')).contains(spot), isTrue);
     }
 
@@ -576,8 +634,8 @@ void main() {
 
     testWidgets('新页面出来 0.3 秒时再点还不算，过了半秒点「删除」照常删除', (tester) async {
       await openRecords(tester);
-      await pickRecord(tester);
-      await tester.pump(const Duration(milliseconds: 300));
+      await pickRecord(tester); // 这时已经出来 0.2 秒
+      await tester.pump(const Duration(milliseconds: 100));
       await tester.tapAt(spot);
       await tester.pump(const Duration(milliseconds: 100)); // 要是算了，请求这时已经送到
       expect(sent('action'), ['pick_record']);
@@ -779,6 +837,16 @@ void main() {
       expect(tester.getRect(find.text('取消')).bottom, lessThanOrEqualTo(inside.bottom));
     });
 
+    testWidgets('本来就看得见时，页面不动', (tester) async {
+      await openRecords(tester);
+      final middle = seen(tester)[2];
+      final before = tester.getRect(find.text('第 $middle 条'));
+      await tester.tap(find.text('第 $middle 条'));
+      await tester.pumpAndSettle();
+      expect(find.text('删除这条记录？'), findsOneWidget);
+      expect(tester.getRect(find.text('第 $middle 条')), before);
+    });
+
     testWidgets('手机底下有系统导航栏：按钮要滚到导航栏上面，不是压在它底下', (tester) async {
       tester.view.padding = FakeViewPadding(bottom: 48 * tester.view.devicePixelRatio);
       addTearDown(tester.view.reset);
```

改 `web/src/pluginpage.test.tsx`：

```diff
--- a/web/src/pluginpage.test.tsx
+++ b/web/src/pluginpage.test.tsx
@@ -6,6 +6,7 @@ import { App } from './App';
 import { tokens } from './api';
 import { setLang } from './i18n';
 import { Blocks } from './plugins/Blocks';
+import { water } from './plugins/chart.fixtures';
 import { PluginBlock, PluginDetail, PluginPageSpec } from './plugins/types';
 
 const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
@@ -83,6 +84,10 @@ const copied = () => writeText.mock.calls.at(-1)?.[0];
 const note = { title: '王老师推荐的书', body: '《置身事内》，先看前三章。', meta: '09:12', tags: ['读书', '经济'],
   link: { url: 'https://example.feishu.cn/base/1', label: '在飞书打开' } };
 const record = (id: number) => ({ title: `杯数 ${id}`, meta: '2026-12-25', action: { id: 'pick_record', payload: { recordId: `r${id}` } } });
+const list = (...items: object[]): PluginBlock => ({ type: 'card_list', items });
+const records = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => record(from + i));
+/** 自建插件（recipe.provider.ts）：点了第 n 条，在它下面问要不要删 */
+const asking = (n: number) => page('喝水', list(...records(1, n)), { type: 'notice', tone: 'warning', text: `删除这条记录？ 杯数 ${n}` }, buttons, list(...records(n + 1, 50)));
 const input = (extra = {}): PluginBlock =>
   ({ type: 'input', placeholder: '写一条笔记', multiline: true, submitLabel: '记下', action: { id: 'add_note' }, ...extra });
 const search = (extra = {}): PluginBlock => ({ type: 'search', placeholder: '搜笔记', action: { id: 'search' }, ...extra });
@@ -231,7 +236,7 @@ describe('打开插件自己的页面', () => {
   });
 });
 
-describe('八种积木', () => {
+describe('九种积木', () => {
   it('按说明书的顺序显示，文字原样、换行保留', async () => {
     await show(
       input(), search({ value: '周会' }), { type: 'section', title: '12月25日' }, { type: 'card_list', items: [note, { title: '周会要点' }] },
@@ -259,7 +264,7 @@ describe('八种积木', () => {
     expect([tone('还没有连接飞书'), tone('飞书暂时不可用')]).toEqual([false, true]);
   });
   it('不认识的积木跳过，其余照常', async () => {
-    await show({ type: 'section', title: '上面' }, { type: 'chart', points: [1] } as unknown as PluginBlock, { type: 'section', title: '下面' });
+    await show({ type: 'section', title: '上面' }, { type: 'map', points: [1] } as unknown as PluginBlock, { type: 'section', title: '下面' });
     expect(heading('上面')).toBeTruthy();
     expect(heading('下面')).toBeTruthy();
   });
@@ -346,7 +351,6 @@ describe('动作', () => {
   const defer = () => { let resolve!: (r: Response) => void; const promise = new Promise<Response>((r) => { resolve = r; }); return { promise, resolve }; };
   const settle = async (slow: ReturnType<typeof defer>, res: Response) => { await act(async () => slow.resolve(res)); await flush(); };
   const hold = () => { const slow = defer(); respond = () => slow.promise; return slow; };
-  const list = (...items: object[]): PluginBlock => ({ type: 'card_list', items });
 
   it('记一条笔记：发出原文；成功后列表有这条，输入框清空，底部有提示', async () => {
     respond = ({ text }) => ({ page: page('我的笔记', input(), list({ title: text!.trim() })), toast: '已记到飞书' });
@@ -412,12 +416,12 @@ describe('动作', () => {
     expect(box('写一条笔记').readOnly).toBe(false);
   });
   it('点一条记录：带上它的数据，新页面里有确认，再点删除', async () => {
-    respond = ({ action }) => (action === 'pick_record'
-      ? { page: page('喝水', { type: 'notice', tone: 'warning', text: '删除这条记录？ 杯数 40' }, buttons, list(record(40))) }
-      : { page: page('喝水'), toast: '已删除' });
-    await show(list(...Array.from({ length: 50 }, (_, i) => record(i + 1))));
+    respond = ({ action }) => (action === 'pick_record' ? { page: asking(40) } : { page: page('喝水'), toast: '已删除' });
+    await show(list(...records(1, 50)));
     await click(button(/^杯数 40/));
-    expect(screen.getByText('删除这条记录？ 杯数 40')).toBeTruthy();
+    const [picked, question, next] = [button(/^杯数 40/), screen.getByText('删除这条记录？ 杯数 40'), button(/^杯数 41/)];
+    const before = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
+    expect([before(picked, question), before(question, next)]).toEqual([true, true]);
     await click(button('删除'));
     expect(sent()).toEqual([
       { action: 'pick_record', payload: { recordId: 'r40' } }, { action: 'delete_record', payload: { recordId: 'r1' } },
@@ -608,6 +612,18 @@ describe('动作', () => {
     expect(sent()).toHaveLength(1);
   });
 
+  it('Scenario 插件页上的图：画在记录上面，点一天看得到那天的数，不发请求；不认识的图跳过', async () => {
+    await show(water, { ...water, kind: 'radar' } as never, list(record(1)));
+    const charts = [...document.querySelectorAll('.chart')];
+    expect(charts).toHaveLength(1);
+    expect(charts[0].compareDocumentPosition(button(/^杯数 1/)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
+    const svg = charts[0].querySelector('svg')!;
+    svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 300, height: 160 }) as DOMRect;
+    await act(async () => { fireEvent.pointerMove(svg, { clientX: 299, clientY: 50, pointerType: 'mouse' }); });
+    expect(charts[0].querySelector('.tip')?.textContent).toBe('3 杯12-25');
+    expect(sent()).toEqual([]);
+  });
+
   describe('回到顶部', () => {
     const scrollIntoView = vi.fn();
     beforeEach(() => { scrollIntoView.mockReset(); Element.prototype.scrollIntoView = scrollIntoView; });
@@ -627,5 +643,37 @@ describe('动作', () => {
       await click(button('取消'));
       expect(scrollIntoView).toHaveBeenCalledTimes(2);
     });
+
+    it('Scenario 删除自建插件的一条记录：滚到问的那一组看得见，本来就看得见时不动；答完留在原处', async () => {
+      respond = ({ action }) => ({ page: action === 'pick_record' ? asking(40) : page('喝水', list(...records(1, 50))) });
+      await show(list(...records(1, 50)));
+      await click(button(/^杯数 40/));
+      expect(scrollIntoView).toHaveBeenCalledTimes(1);
+      const group = scrollIntoView.mock.contexts[0] as Element;
+      expect([group.contains(screen.getByText('删除这条记录？ 杯数 40')), group.contains(button('删除')), group.contains(button(/^杯数 41/))]).toEqual([true, true, false]);
+      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' }); // 已经看得见时浏览器不滚
+      // 答完也留在原处；之后别的动作换来的页面照旧回到顶部
+      await click(button('取消'));
+      expect(scrollIntoView).toHaveBeenCalledTimes(1);
+      respond = () => ({ page: page('喝水', list(record(1))) });
+      await click(button(/^杯数 40/));
+      expect(scrollIntoView).toHaveBeenCalledTimes(2);
+      expect(scrollIntoView.mock.contexts[1]).toBe(document.querySelector('.page')!.firstElementChild);
+    });
+
+    it('新页面只有提示条、没有要选的按钮：照旧回到顶部', async () => {
+      respond = () => ({ page: page('我的笔记', { type: 'notice', tone: 'warning', text: '最近的笔记没取到' }, list(note), buttons) });
+      await show(list(...records(1, 50)));
+      await click(button(/^杯数 40/));
+      expect(scrollIntoView.mock.contexts).toEqual([document.querySelector('.page')!.firstElementChild]);
+    });
+
+    it('打开页面时本来就有提示和按钮（比如去连接飞书）：不滚；点了以后照旧回到顶部', async () => {
+      respond = () => ({ page: page('我的笔记', list(note)) });
+      await show({ type: 'notice', tone: 'info', text: '还没连接飞书' }, buttons);
+      expect(scrollIntoView).not.toHaveBeenCalled();
+      await click(button('取消'));
+      expect(scrollIntoView.mock.contexts).toEqual([document.querySelector('.page')!.firstElementChild]);
+    });
   });
 });
```

- [ ] **Step 3: 两处各跑一遍，确认按预期失败**

```bash
cd frontend && flutter test test/plugin_page_test.dart
cd ../web && npx vitest run src/pluginpage.test.tsx
```

预期失败：

```text
App 4 例：Scenario 往下翻着点一条记录：留在原来的位置，确认就在那一条下面、接着点「取消」：还在原来的位置，不跳回顶部、接着点「删除」：还在原来的位置，不跳回顶部、本来就看得见时，页面不动
网页版 1 例：Scenario 删除自建插件的一条记录：滚到问的那一组看得见，本来就看得见时不动；答完留在原处（AssertionError: expected [ false, false, false ] to deeply equal [ true, true, false ]）
```

- [ ] **Step 4: 写实现**

改 `frontend/lib/models/plugin_page.dart`：

```diff
--- a/frontend/lib/models/plugin_page.dart
+++ b/frontend/lib/models/plugin_page.dart
@@ -261,6 +261,13 @@ class PluginPageSpec {
 
   const PluginPageSpec({required this.title, required this.blocks});
 
+  /// 在问用户一件事，比如要不要删这条记录
+  bool get asks => Iterable<int>.generate(blocks.length).any((i) => isQuestion(blocks, i));
+
+  /// 第 i 块是不是一问的开头：提示条，紧跟着让用户选的按钮
+  static bool isQuestion(List<PluginBlock> blocks, int i) =>
+      blocks[i] is NoticeBlock && i + 1 < blocks.length && blocks[i + 1] is ButtonsBlock;
+
   factory PluginPageSpec.fromJson(Map<String, dynamic> json) => PluginPageSpec(
         title: json['title'] as String? ?? '',
         blocks: (json['blocks'] as List<dynamic>? ?? [])
```

改 `frontend/lib/pages/plugins/plugin_page.dart`：

```diff
--- a/frontend/lib/pages/plugins/plugin_page.dart
+++ b/frontend/lib/pages/plugins/plugin_page.dart
@@ -54,12 +54,12 @@ class PluginPageScreen extends ConsumerWidget {
     final page = state.page;
     if (page == null) return const SizedBox.shrink();
 
-    return SingleChildScrollView(
-      // 收到新页面就从头画：输入框和搜索框按新页面重来，回到顶部
-      key: ValueKey(state.version),
-      // 底下留出系统导航栏的地方：最后一条记录、点它出来的按钮都不压在导航栏下面
-      padding: EdgeInsets.only(bottom: MediaQuery.paddingOf(context).bottom),
+    return _PageScroll(
+      version: state.version,
+      asks: state.fromAction && page.asks,
       child: _PageBlocks(
+        // 收到新页面就从头画：输入框和搜索框按新页面重来
+        key: ValueKey(state.version),
         fromAction: state.fromAction,
         blocks: page.blocks,
         busy: state.busy,
@@ -92,11 +92,43 @@ class PluginPageScreen extends ConsumerWidget {
   }
 }
 
+/// 收到新页面就回到顶部。动作换来的页面在问用户一件事（要不要删这条记录）时留在原处：
+/// 问的就在刚点的那条下面，由那一组自己滚到看得见；答完也留在原处，好接着往下看
+class _PageScroll extends StatefulWidget {
+  const _PageScroll({required this.version, required this.asks, required this.child});
+
+  final int version;
+  final bool asks;
+  final Widget child;
+
+  @override
+  State<_PageScroll> createState() => _PageScrollState();
+}
+
+class _PageScrollState extends State<_PageScroll> {
+  int _fromTop = 0; // 从顶部看起过几次；变了就换一个新的滚动区
+
+  @override
+  void didUpdateWidget(_PageScroll old) {
+    super.didUpdateWidget(old);
+    if (widget.version != old.version && !widget.asks && !old.asks) _fromTop++;
+  }
+
+  @override
+  Widget build(BuildContext context) => SingleChildScrollView(
+        key: ValueKey(_fromTop),
+        // 底下留出系统导航栏的地方：最后一条记录、点它出来的按钮都不压在导航栏下面
+        padding: EdgeInsets.only(bottom: MediaQuery.paddingOf(context).bottom),
+        child: widget.child,
+      );
+}
+
 /// 页面上的积木。动作换来的新页面刚出现的半秒里，手指按下的不触发动作：多半是双击的第二下，
 /// 落在了用户还没看到的按钮上，比如「删除」。只拦动作，滚动、点输入框照常；
 /// 读屏软件和键盘没有「按下」这一步，也照常
 class _PageBlocks extends StatefulWidget {
   const _PageBlocks({
+    super.key,
     required this.fromAction,
     required this.blocks,
     required this.busy,
```

改 `frontend/lib/pages/plugins/widgets/plugin_block_view.dart`：

```diff
--- a/frontend/lib/pages/plugins/widgets/plugin_block_view.dart
+++ b/frontend/lib/pages/plugins/widgets/plugin_block_view.dart
@@ -28,10 +28,10 @@ class PluginBlocksView extends ConsumerWidget {
     Widget viewOf(PluginBlock b) => _PluginBlockView(block: b, onAction: onAction, busy: busy);
     final views = <Widget>[];
     for (var i = 0; i < blocks.length; i++) {
-      final next = i + 1 < blocks.length ? blocks[i + 1] : null;
-      if (blocks[i] is NoticeBlock && next is ButtonsBlock) {
+      if (PluginPageSpec.isQuestion(blocks, i)) {
+        final buttons = blocks[i + 1];
         // 换了一份页面就是新的一问；同一份页面重画（等结果时按钮变灰）不算
-        views.add(_Question(key: ObjectKey(next), children: [viewOf(blocks[i]), viewOf(next)]));
+        views.add(_Question(key: ObjectKey(buttons), children: [viewOf(blocks[i]), viewOf(buttons)]));
         i++;
       } else {
         views.add(viewOf(blocks[i]));
```

改 `openspec/design.md`：

```diff
--- a/openspec/design.md
+++ b/openspec/design.md
@@ -168,9 +168,9 @@
 - **入口**：聊天页左上角的按钮打开插件抽屉（`pages/chat/chat_page.dart` 的 `drawer`，内容在 `pages/chat/widgets/plugin_drawer.dart`），列出已安装的插件、「全部插件」和「管理插件」；「我的」页有插件分区。
 - **自建插件入口**：`GET /plugins/builder` 的 `canCreate` 为真时，插件列表页 AppBar 右侧显示文字按钮"新建插件"（主色），点击进 `/plugins/new`。
 - **自建插件标签和详情页**：自建插件在列表里带"我建的"标签（`subtle` 底、全圆角、`AppText.micro`、`textWeak` 字）；包格式不合格时改显示"需要修改"（`warningSoft` 底、`warning` 字）；点击"需要修改"时：`canCreate` 为真进编辑页，否则弹删除确认。自建插件详情页标题下显示"我建的"标签；按钮区在"打开/卸载"下面加一行"编辑"（`canCreate` 为真时显示，进 `/plugins/:id/edit`）和"删除"（描边按钮，文字 `danger` 色）；删除用内联确认块，文字"删除后，这个插件和它记下的内容都会删除"，确认后调 `DELETE /plugins/mine/:id`，回到上一页（从插件列表进来的回到列表）。
-- **页面只用规定的积木**：插件页由后端返回的页面说明书画出，只能用九种积木：分组标题 `section`、文字 `text`、卡片列表 `card_list`、按钮行 `buttons`、搜索框 `search`、输入框 `input`、空状态 `empty`、提示条 `notice`、图 `chart`。服务端先用 `backend/src/plugins/plugin-output.ts` 检查，不合格的不下发；前端遇到不认识的积木类型就不显示它（`models/plugin_page.dart` 的 `UnsupportedBlock`，`plugin_block_view.dart` 里渲染为空），网页同样跳过（`web/src/plugins/Blocks.tsx`）。新增积木要后端、手机和网页一起改。提示条和紧跟着的按钮是在问用户一件事，合成一组，刚出现时滚到整组都看得见（`plugin_block_view.dart` 的 `_Question`）。
+- **页面只用规定的积木**：插件页由后端返回的页面说明书画出，只能用九种积木：分组标题 `section`、文字 `text`、卡片列表 `card_list`、按钮行 `buttons`、搜索框 `search`、输入框 `input`、空状态 `empty`、提示条 `notice`、图 `chart`。服务端先用 `backend/src/plugins/plugin-output.ts` 检查，不合格的不下发；前端遇到不认识的积木类型就不显示它（`models/plugin_page.dart` 的 `UnsupportedBlock`，`plugin_block_view.dart` 里渲染为空），网页同样跳过（`web/src/plugins/Blocks.tsx`）。新增积木要后端、手机和网页一起改。提示条和紧跟着的按钮是在问用户一件事，合成一组，刚出现时滚到整组都看得见（手机 `plugin_block_view.dart` 的 `_Question`，网页 `Blocks.tsx` 的 `.question`）。
 - **图**：`chart` 积木有三种画法，自建插件按记的内容自动选：只看最近一次的数画折线（`line`），要加起来的数画柱子（`bar`），是/否画格子（`month`，一行一周，从周一排起）。数、文字和刻度都由服务端算好（`backend/src/plugins/recipes/recipe-chart.ts`），App（`frontend/lib/pages/plugins/widgets/plugin_chart_view.dart`，位置在 `chart_layout.dart`）和网页版（`web/src/plugins/Chart.tsx`）只负责画，不引图表库。名字 `AppText.captionStrong`、`textSecondary`，大字 `title`、`textPrimary`，小字和说明 `caption`、`textSecondary`，刻度、日期和星期 `micro`、`textWeak`，格子里的几号 `micro`、`textSecondary`；线、柱子和打勾的格子用 `primary`，网格线和没做的格子用 `border`，还没到的日子只有 `border` 边框。画图区高 140，线宽 2，柱子不宽过 24、顶上圆角 4，格子不大过 40。点一天在那一天上方出提示（`ink` 底，数用 `onInk`、日期用 `onInkWeak`，圆角 `sm`），松手不收，再点同一天或者点图外面才收；折线和柱子能横着滑，竖着滑留给页面滚动。复制图上面的文字：App 长按，网页版点图旁边的「复制」。规格在变更 `add-record-charts` 里（`plugin/page`「图的画法」、`plugin/recipes`「记过的内容自动画成图」），归档后移进 `openspec/specs/plugin/`。
-- **动作之后**：返回新页面时，手机和网页都整页替换、回到顶部、清空输入框；只返回提示或动作失败时，保留原来的页面和已输入的文字。输入框没有内容时不能提交。
+- **动作之后**：返回新页面时，手机和网页都整页替换、回到顶部、清空输入框；新页面在问用户一件事（提示条和紧跟着的按钮）时不回顶部，留在原来的位置，那一组看不见时滚到看得见，答完也留在原处；只返回提示或动作失败时，保留原来的页面和已输入的文字。输入框没有内容时不能提交。
 - **账号连接状态变了**：在这台手机上连接、重新连接或断开账号之后，插件页重新取；发现授权过期、或者在别处断开时不重取，页面上没记下的内容还在（`providers/plugin_page_provider.dart`）。
 - **聊天里的插件卡片**：随助手消息一起保存，在气泡里画出，点开进插件页或插件详情页（`pages/chat/widgets/message_bubble.dart`）。
 - **卡片可以带专供复制的全文**：卡片格式有一个可选字段 `copy_text`（不超过 2000 字，计入整份说明书的 64 KB 上限），不显示在卡片上、不朗读、不交给模型，只在长按复制时用；没有这个字段的卡片按显示的内容复制。飞书笔记在笔记比卡片显示的更长时填它，插件页上全文合计有上限（`backend/src/plugins/feishu-notes/feishu-notes.page.ts`）；聊天里搜笔记、看最近的笔记，以及「记一条」之后的确认卡片，也在笔记比卡片显示的更长时填它（`feishu-notes.provider.ts`）。规格见 `user/copy-text`，复制的交互见第 4c 节。
```

改 `web/src/pages/PluginPage.tsx`：

```diff
--- a/web/src/pages/PluginPage.tsx
+++ b/web/src/pages/PluginPage.tsx
@@ -17,13 +17,19 @@ function Page({ id, user }: { id: string; user: User }) {
   const [latest, setLatest] = useState<{ n: number; page?: PluginPageSpec }>({ n: 0 });
   const [toast, setToast] = useState<{ text: string } | null>(null);
   const root = useRef<HTMLDivElement>(null);
+  const asked = useRef(false); // 上一份新页面在问用户一件事
   const navigate = useNavigate();
   const { state } = useLocation(); // 列表是从哪个入口进来的，带着走
   const page = latest.page ?? data;
 
   useLayoutEffect(() => {
-    // 平时滚动的是窗口，测试模式下是 .page 自己。让里面最上面的那个露出来，两种都管用
-    if (latest.n) root.current?.firstElementChild?.scrollIntoView?.();
+    // 平时滚动的是窗口，测试模式下是 .page 自己。让要看的那个露出来，两种都管用
+    if (!latest.n) return;
+    const question = root.current?.querySelector('.question');
+    // 在问用户一件事（要不要删这条记录）：就在刚点的那条下面，让整组露出来，已经露着就不动
+    if (question) question.scrollIntoView?.({ block: 'nearest' });
+    else if (!asked.current) root.current?.firstElementChild?.scrollIntoView?.(); // 刚答完的留在原处，其余回到顶部
+    asked.current = !!question;
   }, [latest.n]);
   useEffect(() => {
     if (!toast) return;
```

改 `web/src/plugins/Blocks.tsx`：

```diff
--- a/web/src/plugins/Blocks.tsx
+++ b/web/src/plugins/Blocks.tsx
@@ -117,5 +117,11 @@ function Block({ block, onAction, busy = false }: Props & { block: PluginBlock }
 // 插件页和聊天卡片共用。不传 onAction 时只能看：带动作的卡片是普通卡片，按钮、搜索、输入不画。
 // 积木之间的间距由外层定
 export function Blocks({ blocks, ...rest }: Props & { blocks: PluginBlock[] }) {
-  return blocks.map((block, i) => <Block key={i} block={block} {...rest} />);
+  const draw = (i: number) => <Block key={i} block={blocks[i]} {...rest} />;
+  // 提示条和紧跟着的按钮是在问用户一件事，合成一组，插件页好让整组都露出来
+  const asks = (i: number) => blocks[i]?.type === 'notice' && blocks[i + 1]?.type === 'buttons';
+  return blocks.map((_, i) => {
+    if (asks(i)) return <div key={i} className="question">{draw(i)}{draw(i + 1)}</div>;
+    return asks(i - 1) ? null : draw(i); // 上一块是提示条的，按钮已经画了
+  });
 }
```

改 `web/src/theme.css`：

```diff
--- a/web/src/theme.css
+++ b/web/src/theme.css
@@ -89,7 +89,7 @@ dialog .notes{max-height:40dvh;overflow:auto;overflow-wrap:anywhere}
 .plot{position:relative;width:300px;max-width:100%;margin-top:8px}.plot svg{display:block;overflow:visible}.plot .slide{touch-action:pan-y pinch-zoom} /* 横着滑留给图，竖着滑、捏合归页面 */
 .plot text{fill:var(--weak);font-size:11px;font-weight:500}.plot .day{fill:var(--text2)}
 .plot .rule{stroke:var(--border)}.plot .mark{fill:var(--primary)}.plot .blank{fill:var(--border)}.plot .future{fill:none;stroke:var(--border)}
-.plot .cross{stroke:var(--weak)}.plot .dim{opacity:.6}.plot svg:focus-visible{outline:2px solid var(--primary);outline-offset:4px;border-radius:4px}
+.plot .cross{stroke:var(--weak)}.plot .dim{opacity:.6}.plot svg:focus{outline:none}.plot svg:focus-visible{outline:2px solid var(--primary);outline-offset:4px;border-radius:4px}
 .tip{position:absolute;display:flex;gap:6px;padding:3px 10px;border-radius:8px;font-size:12px;white-space:nowrap;pointer-events:none;background:var(--text);color:var(--background)}
 .plot .stroke,.plot .tick{fill:none;stroke:var(--primary);stroke-width:2;stroke-linecap:round;stroke-linejoin:round}.plot .tick{stroke:var(--on-primary)}
 /* 反馈和关于 */
@@ -139,13 +139,17 @@ a[aria-disabled=true]{opacity:.5;cursor:default}
 .page .bar>a:last-child{flex:none;font-size:13px}
 .blocks{display:flex;flex-direction:column;gap:12px;padding:16px;overflow-wrap:anywhere}
 .blocks>p{margin:0}.blocks>h3{margin:8px 0 0;font-size:13px;color:var(--text2)}
-.blocks>.copyable>.copybox:not(.always){display:inline-flex;margin:-4px 0 -4px 8px} /* 负边距：不把这一行撑高 */
+.question{display:flex;flex-direction:column;gap:12px;scroll-margin:16px 0} /* 提示条和它的按钮；滚过来时离屏幕边留一点 */
+:is(.blocks,.question)>.copyable>.copybox:not(.always){display:inline-flex;margin:-4px 0 -4px 8px} /* 负边距：不把这一行撑高 */
 @media (hover:hover){
   /* 平时藏着的不能放在文字后面：正好写满一行时会空出一行。浮在右下角，和卡片一样 */
-  .blocks>.copyable{position:relative}
-  .blocks>.copyable>.copybox:not(.always){position:absolute;right:0;bottom:-2px;margin:0;border-radius:8px;background:var(--card)}
-  .blocks>.notice>.copybox:not(.always){right:8px;bottom:7px}
+  :is(.blocks,.question)>.copyable{position:relative}
+  :is(.blocks,.question)>.copyable>.copybox:not(.always){position:absolute;right:0;bottom:-2px;margin:0;border-radius:8px;background:var(--card)}
+  :is(.blocks,.question)>.notice>.copybox:not(.always){right:8px;bottom:7px}
 }
+/* 图和手机一样铺满一行（聊天气泡的宽度跟着内容，那里还是 300）；右下角是最后一天的日期，「复制」放右上角 */
+.blocks>.chart{position:relative}.blocks>.chart>.plot{width:auto}
+.blocks>.chart>.copybox:not(.always){position:absolute;inset:0 0 auto auto;margin:0}
 .toasts{position:fixed;z-index:2;inset:auto 16px 24px;display:flex;justify-content:center;pointer-events:none}
 .toast{max-width:480px;padding:8px 16px;border-radius:12px;background:var(--text);color:var(--card);font-size:13px}
 @media (prefers-color-scheme:dark){.toast{border:1px solid var(--border);background:var(--subtle);color:var(--text)}}
```

- [ ] **Step 5: 跑测试和静态检查，确认通过**

```bash
cd frontend && flutter test test/plugin_page_test.dart test/plugin_page_connection_test.dart test/plugin_block_view_test.dart && dart analyze --no-fatal-warnings lib test
cd ../web && npx vitest run src/pluginpage.test.tsx src/plugins src/chat && npx tsc -b && npm run lint && npm run build
```

预期：App 104 例、网页版 274 例全过；静态检查、类型检查、lint 没有 error 和 warning。

- [ ] **Step 6: 真的后端、真的浏览器里走一遍**

组件测试量不到位置，页面停在哪、「复制」压没压住字，只有真的浏览器才看得出来。先存四个脚本（检查用的，不进仓库）：

`/tmp/charts-check/web/run.sh`：

```bash
#!/bin/zsh
# 用法：run.sh <编译好的后端> <打包好的网页> <截图放哪> [desktop phone test testphone]。HOLD=1 时后端先不停，等 <截图目录>/stop 出现
set -u
BE=$1; WEB=$2; OUT=$3; shift 3; LOOKS=($@); [ $#LOOKS = 0 ] && LOOKS=(desktop phone test testphone); HERE=${0:A:h}
DB=mysecretary_webpage_$$_test; PORT=3979; SITE=5201; RUN=$(mktemp -d /tmp/charts-check.XXXX); mkdir -p $OUT; rm -f $OUT/stop $OUT/state.json
psql -q postgresql://localhost:5432/postgres -c "CREATE DATABASE \"$DB\"" || exit 1
cat > $RUN/config.yaml <<Y
app: { port: $PORT, env: development, mode: dev_test }
jwt: { secret: boot-check-secret, access_token_expires_in: 2h, refresh_token_expires_in: 30d }
database: { url: "postgresql://localhost:5432/$DB" }
redis: { url: "redis://localhost:6379" }
llm: { provider: deepseek }
deepseek: { api_key: not-a-key, base_url: "http://127.0.0.1:9/v1", model: deepseek-chat }
email: { provider: mock }
user_plugins: { allowed_user_ids: ["*"] }
Y
(cd $RUN && exec node $BE/dist/main.js > $RUN/server.log 2>&1) & PID=$!
for i in {1..240}; do curl -s -o /dev/null http://localhost:$PORT/health && break; kill -0 $PID 2>/dev/null || break; sleep 0.25; done
echo "后端启动用了 ${SECONDS} 秒"
psql -q postgresql://localhost:5432/$DB -c "INSERT INTO users (id, email, password_hash, is_test) VALUES (1, 'boot@example.com', 'x', false), (2, 'boot2@example.com', 'x', true)"
T=($(cd $BE && node -e "for (const sub of ['1', '2']) console.log(require('jsonwebtoken').sign({ sub, email: 'boot@example.com' }, 'boot-check-secret', { expiresIn: '60m' }))"))
node $HERE/prepare.mjs $PORT $DB $WEB $OUT/state.json $SITE $T & S=$!
for i in {1..60}; do [ -f $OUT/state.json ] && break; kill -0 $S 2>/dev/null || break; sleep 0.25; done
FAIL=0; P=()
# 两个两个跑：四个浏览器一起开，机器忙的时候会互相拖到超时
for a b in $LOOKS; do
  P=(); for l in $a $b; do (exec node $HERE/look.mjs $OUT/state.json $OUT $l > $OUT/$l.log 2>&1) & P+=($!); done
  for p in $P; do wait $p || FAIL=1; done
done
for l in $LOOKS; do echo "—— $l"; cat $OUT/$l.log; done
rm -rf $OUT/profile-*(N)
grep -E "ERROR|EntityMetadataNotFound" $RUN/server.log | cut -c1-240 | head -8
[ "${HOLD:-}" = 1 ] && { echo "停着，等 $OUT/stop"; until [ -f $OUT/stop ]; do sleep 0.5; done; }
kill $S $PID; wait $S $PID 2>/dev/null
psql -q postgresql://localhost:5432/postgres -c "DROP DATABASE IF EXISTS \"$DB\" WITH (FORCE)"
echo "一共 ${SECONDS} 秒"; exit $FAIL
```

`/tmp/charts-check/web/prepare.mjs`：

```js
// 给两个用户各建三个插件、记很多天，再把打包好的网页和后端接在一个地址上
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const [, , API, DB, WEB, STATE, PORT, ...tokens] = process.argv;
const day = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date(Date.now() + n * 864e5));
const users = [];
for (const [i, token] of tokens.entries()) {
  const api = async (method, path, body) => (await fetch(`http://127.0.0.1:${API}/api${path}`, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'Accept-Language': 'zh' }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
  const { purposes } = await api('GET', '/plugins/builder'), ids = {}, rows = [];
  for (const e of ['water', 'weight', 'checkin']) ids[e] = (await api('POST', '/plugins/mine', purposes.find((p) => p.id === 'log').examples.find((x) => x.id === e).draft)).id;
  for (let d = 0; d < 14; d++) for (let k = 0; k < 4; k++) if (d !== 5) rows.push([ids.water, day(-d), { f1: 1 + ((d * 5 + k * k + (d % 3)) % 4) }]);
  for (let d = 0; d < 30; d += 3) rows.push([ids.weight, day(-d), { f1: +(62.4 + d * 0.05 + (d % 2) * 0.3).toFixed(1) }]);
  for (let d = 0; d < 33; d++) if (d % 4) rows.push([ids.checkin, day(-d), { f1: true }]);
  const sql = `INSERT INTO plugin_records (user_id, plugin_id, day, data) VALUES ${rows.map(([p, d, v]) => `('${i + 1}','${p}','${d}','${JSON.stringify(v)}')`).join(',')}`;
  if (spawnSync('psql', ['-q', '-v', 'ON_ERROR_STOP=1', `postgresql://localhost:5432/${DB}`, '-c', sql], { stdio: 'inherit' }).status) process.exit(1);
  // 聊天里的卡片：图和插件页上的一样，下面一句「打开插件」由界面自己写
  const names = { water: '喝水记录', weight: '体重记录', checkin: '打卡本' }, cards = [];
  for (const [e, id] of Object.entries(ids)) cards.push({ pluginId: id, pluginName: names[e], card: { title: names[e], blocks: [(await api('GET', `/plugins/${id}/page`)).blocks.find((b) => b.type === 'chart'), { type: 'text', text: '点"打开插件"看全部' }] } });
  const said = `INSERT INTO chat_messages (user_id, role, content, plugin_cards) VALUES ('${i + 1}', 1, '最近怎么样', NULL), ('${i + 1}', 2, '图在下面。', '${JSON.stringify(cards).replaceAll("'", "''")}')`;
  if (spawnSync('psql', ['-q', '-v', 'ON_ERROR_STOP=1', `postgresql://localhost:5432/${DB}`, '-c', said], { stdio: 'inherit' }).status) process.exit(1);
  users.push({ id: i + 1, token, ids, terms: (await api('GET', '/legal/version')).termsVersion });
}
const type = { js: 'text/javascript', css: 'text/css', html: 'text/html', svg: 'image/svg+xml', png: 'image/png' };
http.createServer((q, s) => {
  if (q.url.startsWith('/api')) {
    const p = http.request({ port: API, path: q.url, method: q.method, headers: q.headers }, (r) => { s.writeHead(r.statusCode, r.headers); r.pipe(s); });
    p.on('error', () => { s.writeHead(502); s.end(); }); q.pipe(p); return;
  }
  const f = `${WEB}/dist${q.url.split('?')[0]}`, file = existsSync(f) && /\.\w+$/.test(f) ? f : `${WEB}/dist/index.html`;
  s.writeHead(200, { 'Content-Type': type[file.split('.').pop()] ?? 'application/octet-stream' }); s.end(readFileSync(file));
}).listen(PORT, () => writeFileSync(STATE, JSON.stringify({ port: PORT, users, today: day(0).slice(5) })));
```

`/tmp/charts-check/web/chrome.mjs`：

```js
// 起一个真的 Chrome，给出几个动作：打开、点、移、截图
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export const until = async (what, f, n = 100) => { for (let i = 0; i < n; i++) { try { const v = await f(); if (v) return v; } catch { /* 还没好 */ } await wait(200); } throw new Error(`等太久：${what}`); };
export async function open(statePath, out, name, debugPort, userAt, width, height, touch) {
  const state = JSON.parse(readFileSync(statePath)), user = state.users[userAt], base = `http://127.0.0.1:${state.port}`;
  const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${out}/profile-${name}`, 'about:blank'], { stdio: 'ignore' });
  process.on('exit', () => chrome.kill()); // 半路出错也要关掉
  const tab = await until('Chrome', async () => (await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json()).find((t) => t.type === 'page'));
  const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
  let id = 0; const pending = new Map(), errors = [];
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text); if (pending.has(d.id)) { pending.get(d.id)(d.result ?? d); pending.delete(d.id); } };
  const cdp = (method, params = {}) => new Promise((r) => { pending.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  const js = async (e) => { const r = await cdp('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result?.value; };
  await cdp('Runtime.enable'); await cdp('Page.enable'); await cdp('Page.bringToFront');
  await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: touch });
  if (touch) await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  const theme = async (v) => { await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: v }] }); await wait(80); };
  await theme('light');
  // Chrome 刚起来时，第一次跳转可能被它自己打开的空白页顶掉：没到就再跳
  await until('登录页', async () => { await cdp('Page.navigate', { url: `${base}/login` }); await wait(300); return js('location.pathname === "/login" && document.readyState === "complete"'); }, 40);
  await js(`localStorage.setItem('access', ${JSON.stringify(user.token)}); localStorage.setItem('refresh', 'x'); localStorage.setItem('terms:${user.id}', ${JSON.stringify(user.terms)})`);
  const go = async (which) => { await js('window.old = true'); await cdp('Page.navigate', { url: `${base}/plugin/${user.ids[which]}` }); await until(which, () => js('!window.old && !!document.querySelector(".cards")')); await wait(150); };
  const home = async () => { await js('window.old = true'); await cdp('Page.navigate', { url: `${base}/` }); await until('主页', () => js('!window.old && document.querySelectorAll(".plugincard .chart").length === 3')); await wait(300); };
  const shot = async (file, full = false) => {
    const clip = full && { x: 0, y: 0, width, height: Math.min(await js('document.documentElement.scrollHeight'), 900), scale: 1 };
    writeFileSync(`${out}/${file}.png`, Buffer.from((await cdp('Page.captureScreenshot', clip ? { captureBeyondViewport: true, clip } : {})).data, 'base64'));
  };
  const click = async (x, y) => {
    if (touch) { await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await wait(40); await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); return; }
    for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
  };
  const middleOf = (sel) => js(`(() => { const r = [...document.querySelectorAll(${JSON.stringify(sel)})].at(-1).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  return { state, cdp, js, theme, go, home, shot, click, middleOf, errors, close: () => { ws.close(); chrome.kill(); } };
}
let failed = 0;
export const ok = (name, cond, got) => { if (!cond) failed++; console.log(`${cond ? '✓' : '✗'} ${name}${cond ? '' : '  ' + JSON.stringify(got)?.slice(0, 500)}`); };
export const finish = (name) => { console.log(failed ? `${name}：${failed} 项没通过` : `${name}：全部通过`); process.exit(failed ? 1 : 0); };
export const crash = (e) => { failed++; console.log('✗ 没跑完', e.stack); };
```

`/tmp/charts-check/web/look.mjs`：

```js
import { crash, finish, ok, open, until, wait } from './chrome.mjs';
const [, , STATE, OUT, name] = process.argv;
const kinds = { water: '喝水', weight: '体重', checkin: '打卡' };
const setups = { desktop: [9341, 0, 1000, 800, false], phone: [9342, 0, 390, 844, true], test: [9343, 1, 1000, 800, false], testphone: [9344, 1, 390, 844, true] };
const [debugPort, userAt, width, height, touch] = setups[name], isTest = name.startsWith('test');
const c = await open(STATE, OUT, name, debugPort, userAt, width, height, touch); const { js, cdp } = c;
// 平时滚动的是窗口，测试模式下是 .page 自己
const scroller = isTest ? 'document.querySelector(".page")' : 'document.scrollingElement', at = () => js(`Math.round(${scroller}.scrollTop)`);
try {
  if (!isTest) for (const [e, title] of Object.entries(kinds)) {
    await c.go(e);
    const g = await js(`(() => { const s = document.querySelector('.blocks .chart svg').getBoundingClientRect(), l = document.querySelector('.cards').getBoundingClientRect(); return { left: Math.round(s.left - l.left), right: Math.round(l.right - s.right), w: Math.round(s.width), h: Math.round(s.height), above: s.bottom <= l.top, wide: document.documentElement.scrollWidth <= innerWidth }; })()`);
    ok(`${title}：图在记录上面，和记录一样宽，页面不能左右滑`, g.above && !g.left && !g.right && g.wide, g);
    for (const t of ['light', 'dark']) { await c.theme(t); await c.shot(`${name}-${e}-${t}`, true); } await c.theme('light');
  }
  await c.go('water');
  if (isTest) ok('进了测试模式', await js('!!document.querySelector(".testmode")'));
  const pick = async (which) => { // 屏幕里露出来的第几条，-1 是最下面那条
    const [x, y] = await js(`(() => { const all = [...document.querySelectorAll('.cards>.card')].map((e) => e.getBoundingClientRect()).filter((r) => r.top > 60 && r.top < innerHeight - 12); const r = all.at(${which}); return [r.left + 60, Math.min(r.top + 10, innerHeight - 4)]; })()`);
    await c.click(x, y); await until('确认', () => js('!!document.querySelector(".question")')); await wait(150);
    return js(`(() => { const r = document.querySelector('.question').getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), h: innerHeight }; })()`);
  };
  await js(`${scroller}.scrollTop = 1600`); await wait(150); const y0 = await at();
  let q = await pick(2);
  ok('点屏幕中间的一条：页面不动，确认看得见', y0 > 1000 && (await at()) === y0 && q.top >= 0 && q.bottom <= q.h, { q, y0, now: await at() }); await c.shot(`${name}-ask-middle`);
  await wait(400); await c.click(...await c.middleOf('.question button.outlined')); await until('取消以后', () => js('!document.querySelector(".question")')); await wait(150);
  ok('点「取消」：留在原处', (await at()) === y0, [y0, await at()]);
  await js(`${scroller}.scrollTop = 1600`); await wait(150); const y1 = await at();
  q = await pick(-1);
  ok('点屏幕最下面的一条：往下滚一点，确认和两个按钮都看得见', (await at()) > y1 && (await at()) < y1 + 250 && q.bottom <= q.h && q.top >= 0, { q, y1, now: await at() }); await c.shot(`${name}-ask-bottom`);
  const y3 = await at();
  await wait(400); await c.click(...await c.middleOf('.question button.primary')); await until('删掉以后', () => js('!document.querySelector(".question")')); await wait(150);
  ok('点「删除」：留在原处，图还在', Math.abs((await at()) - y3) < 120 && await js('!!document.querySelector(".blocks .chart")'), [y3, await at()]);
  // 图上选一天，和「复制」放在哪
  await c.go('water');
  const [x, y] = await js('(() => { const r = document.querySelector(".chart svg").getBoundingClientRect(); return [r.right - 4, r.top + 60]; })()');
  if (touch) await c.click(x, y); else await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await wait(1200); const tip = await js('document.querySelector(".tip")?.textContent');
  ok(`${touch ? '点' : '鼠标移到'}最右那天：显示那天的数和日期`, !!tip?.includes('杯') && tip.includes(c.state.today), tip); await c.shot(`${name}-tip`);
  if (!touch) await c.click(x, y);
  const ring = () => js('(() => { const s = document.querySelector(".chart svg"); return [document.activeElement === s, getComputedStyle(s).outlineStyle]; })()');
  const tapped = await ring(); ok('点图：图外面不出现焦点框', tapped[1] === 'none', tapped);
  const copy = await js(`(() => { const b = document.querySelector('.chart .copybox'), r = b.getBoundingClientRect(), over = [...document.querySelectorAll('.chart svg text, .chart>div:not(.plot)>*, .chart>div.weak')].filter((e) => { const g = document.createRange(); g.selectNodeContents(e); const t = g.getBoundingClientRect(); return t.right > r.left && t.left < r.right && t.bottom > r.top + 1 && t.top < r.bottom - 1; }).map((e) => e.textContent); const next = document.querySelector('.cards').getBoundingClientRect(); return { opacity: getComputedStyle(b).opacity, over, gap: Math.round(next.top - r.bottom), text: b.innerText }; })()`);
  ok('「复制」看得到，没有压在图的字上，也没压着记录', copy.opacity === '1' && !copy.over.length && copy.gap >= 0, copy);
  await js('document.activeElement.blur(); document.querySelector(".chart>div").tabIndex = -1; document.querySelector(".chart>div").focus()');
  for (const type of ['rawKeyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type, key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await wait(150); const tabbed = await ring(); ok('用键盘走到图上：有焦点框', tabbed[0] && tabbed[1] === 'solid', tabbed);
  // 聊天里的卡片
  await c.home();
  const cards = await js(`(() => [...document.querySelectorAll('.plugincard')].filter((k) => k.querySelector('.chart')).map((k) => { const s = k.querySelector('.chart svg').getBoundingClientRect(), r = k.getBoundingClientRect(), b = (k.querySelector('.chart>.copybox') ?? k.querySelector('.copybox')).getBoundingClientRect(); const over = [...k.querySelectorAll('.chart svg text')].filter((e) => { const t = e.getBoundingClientRect(); return t.right > b.left && t.left < b.right && t.bottom > b.top + 1 && t.top < b.bottom - 1; }).map((e) => e.textContent); return { inside: s.left >= r.left && s.right <= r.right, w: Math.round(s.width), card: Math.round(r.width), over, out: Math.round(b.right - innerWidth) }; }))()`);
  ok('聊天卡片：三张图都在卡片里，「复制」不压图上的字、不出屏幕', cards.length === 3 && cards.every((k) => k.inside && !k.over.length && k.out <= 0), cards); console.log('   ', JSON.stringify(cards));
  for (const i of [0, 1, 2]) { await js(`document.querySelectorAll('.plugincard')[${i}].scrollIntoView({ block: 'end' })`); await wait(120); await c.shot(`${name}-chat-${i}`); }
  const chatAt = await js('(() => { const k = document.querySelectorAll(".plugincard .chart svg")[2]; k.scrollIntoView({ block: "center" }); const r = k.getBoundingClientRect(); return [r.left + r.width * 3.5 / 7, r.top + 40]; })()'); await wait(200);
  if (touch) await c.click(...chatAt); else await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: chatAt[0], y: chatAt[1] });
  await wait(300); const said = await js('document.querySelector(".plugincard .tip")?.textContent'); ok('聊天卡片：选一天，显示那天', /做了|没记/.test(said ?? ''), said);
  ok('页面没有报错', !c.errors.length, c.errors);
} catch (e) { crash(e); } finally { c.close(); }
finish(name);
```

```bash
cd backend && npm run build && cd ../web && npm run build && cd ..
chmod +x /tmp/charts-check/web/run.sh
/tmp/charts-check/web/run.sh "$PWD/backend" "$PWD/web" /tmp/charts-check/shots
```

预期：桌面宽、手机宽、测试模式的桌面和手机四份都是「全部通过」，约 40 秒到 1 分半。再打开 `/tmp/charts-check/shots/` 里的截图，对照 design.md [F4]、[F5]，浅色和深色都看一眼。

- [ ] **Step 7: 勾上 tasks.md 的 5.6，提交**

规格、设计、提案跟着这一步的行为改，已经和计划一起提交。

```bash
git add frontend web openspec/design.md openspec/changes/add-record-charts/tasks.md
git commit -m "趋势图：网页的插件页也有图；问要不要删时留在原来的位置，答完也不跳回顶部" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

---

## 6. 整体验证与上线

### Task 6.1: 整体通过

> **对应 tasks.md 6.1**：整体通过（前后端按顺序跑，不并行）：`cd backend && npm test && npm run lint && npm run build && npx tsc --noEmit -p tsconfig.build.json`，然后 `cd frontend && dart analyze --no-fatal-warnings && flutter test`，再 `cd web && npm ci && npm run lint && npm test && npm run build`，`openspec validate add-record-charts --strict`。验证：全部成功，lint 警告数不超过 main；用应用真实的模块配置启动后端，新建一个喝水插件、记三天、取插件页，返回的第一张图三根柱子和记的数一样

**Files:**
- Create: `/tmp/charts-check/charts_check.sh`、`/tmp/charts-check/charts_e2e.mjs`（检查用的脚本，不进仓库）
- Modify: `openspec/changes/add-record-charts/tasks.md`（6.1 打勾）

**Interfaces:** 无。

- [ ] **Step 1: 后端整套**

```bash
cd backend && npm test && npm run lint && npm run build && npx tsc --noEmit -p tsconfig.build.json
```

预期：测试全过（原本就跳过的 1 条照旧跳过）；lint 警告数不超过 main 的 7；编译和类型检查没有输出错误。

- [ ] **Step 2: 前端整套**（等上一步跑完再跑）

```bash
cd frontend && dart analyze --no-fatal-warnings && flutter test
```

预期：没有 error 和 warning；测试全过。

- [ ] **Step 3: 网页版整套**

```bash
cd web && npm ci && npm run lint && npm test && npm run build
```

预期：全部成功。

- [ ] **Step 4: 真的启动后端，建插件、记几天、看图**

单元测试用的是内存里的记录和拼好的模块，只有真启动才看得出模块登记、存库再取出来这些环节有没有问题。先存两个脚本：

`/tmp/charts-check/charts_check.sh`：

```bash
#!/bin/zsh
# 用法：charts_check.sh <编译好的后端目录>。用应用真实的模块配置启动后端，连本机一个临时库和一个假的模型服务，
# 跑同目录的 charts_e2e.mjs。配置里都是假值，不连外部服务；结束时停掉自己起的进程、删掉自己建的库
set -u
BE=$1; HERE=${0:A:h}; DB=mysecretary_charts_$$_test; PORT=3989; LLM=3990; RUN=$(mktemp -d /tmp/charts-check.XXXX)
psql -q postgresql://localhost:5432/postgres -c "CREATE DATABASE \"$DB\"" || exit 1
cat > $RUN/config.yaml <<Y
app: { port: $PORT, env: development, mode: dev_test }
jwt: { secret: boot-check-secret, access_token_expires_in: 2h, refresh_token_expires_in: 30d }
database: { url: "postgresql://localhost:5432/$DB" }
redis: { url: "redis://localhost:6379" }
llm: { provider: deepseek }
deepseek: { api_key: not-a-key, base_url: "http://127.0.0.1:$LLM/v1", model: deepseek-chat }
email: { provider: mock }
user_plugins: { allowed_user_ids: ["*"] }
Y
# LangChain 用完一次模型会去网上取词表，取不到要等很久：让它马上失败
cat > $RUN/offline.cjs <<'J'
// 只用在检查里：公司网络连不上词表站点，让这一个下载立刻失败（带 404，LangChain 就不重试），改用估算
const real = globalThis.fetch;
globalThis.fetch = (url, ...rest) => (String(url?.url ?? url).includes('tiktoken')
  ? Promise.reject(Object.assign(new Error('offline'), { status: 404, response: { status: 404 } })) : real(url, ...rest));
J
cd $RUN && NODE_OPTIONS="--require $RUN/offline.cjs" node $BE/dist/main.js > $RUN/server.log 2>&1 &
PID=$!
for i in {1..240}; do curl -s -o /dev/null http://localhost:$PORT/health && break; kill -0 $PID 2>/dev/null || break; sleep 0.5; done
TOKEN=$(cd $BE && node -e "console.log(require('jsonwebtoken').sign({ sub: '1', email: 'boot@example.com' }, 'boot-check-secret', { expiresIn: '10m' }))")
psql -q postgresql://localhost:5432/$DB -c "INSERT INTO users (id, email, password_hash) VALUES (1, 'boot@example.com', 'x'); INSERT INTO user_credits (user_id, balance) VALUES ('1', 50000)"
node $HERE/charts_e2e.mjs $PORT $LLM $TOKEN; FAIL=$?
grep -E "ERROR|EntityMetadataNotFound" $RUN/server.log | cut -c1-240 | head -8
kill $PID; wait $PID 2>/dev/null
psql -q postgresql://localhost:5432/postgres -c "DROP DATABASE IF EXISTS \"$DB\" WITH (FORCE)"
exit $FAIL
```

`/tmp/charts-check/charts_e2e.mjs`：

```js
// 真启动的后端 + 假的模型服务（OpenAI 接口的流式格式，按剧本回话）：建三个插件，对秘书说话记几天，看插件页和聊天卡片里的图
import http from 'node:http';
import { isDeepStrictEqual as same } from 'node:util';
const [, , PORT, LLM_PORT, TOKEN] = process.argv;
const ids = {}, asked = []; let failed = 0;
const ok = (name, cond, got) => { if (!cond) failed++; console.log(`${cond ? '✓' : '✗'} ${name}${cond ? '' : '  ' + JSON.stringify(got)?.slice(0, 700)}`); };
const day = n => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date(Date.now() + n * 864e5));
const call = (kind, cap, args) => ({ name: `plugin_${ids[kind].replace(/-/g, '_')}__${cap}`, args });
// 用户说的话 → 秘书先调用什么，再说什么
const script = {
  '前天喝了四杯': [() => call('water', 'add_record', { f1: 4, date: day(-2) }), '记好了'],
  '昨天喝了三杯': [() => call('water', 'add_record', { f1: 3, date: day(-1) }), '记好了'],
  '今天喝了五杯': [() => call('water', 'add_record', { f1: 5 }), '记好了'],
  '这几天喝了多少水': [() => call('water', 'show_recent', {}), '这三天一共 12 杯。'],
  '昨天 63.1 公斤': [() => call('weight', 'add_record', { f1: 63.1, date: day(-1) }), '记好了'],
  '今天 62.5 公斤': [() => call('weight', 'add_record', { f1: 62.5 }), '记好了'],
  '昨天打卡了': [() => call('checkin', 'add_record', { f1: true, date: day(-1) }), '记好了'],
  '最近打卡怎么样': [() => call('checkin', 'show_recent', {}), '已经连着打了几天，图在下面。'],
  '最近体重怎么样': [() => call('weight', 'show_recent', {}), '图在下面。'],
  '记一条很早的体重': [() => call('weight', 'add_record', { f1: 64, date: day(-20) }), '记好了'],
};
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', c => { body += c; }); req.on('end', () => {
    const { messages, tools, stream_options: so } = JSON.parse(body);
    const at = messages.map(m => m.role).lastIndexOf('user');
    const text = m => (typeof m.content === 'string' ? m.content : (m.content ?? []).map(p => p.text ?? '').join(''));
    const said = Object.keys(script).find(k => text(messages[at]).includes(k)); const results = messages.slice(at + 1).filter(m => m.role === 'tool').map(text);
    if (said) asked.push({ said, results, tools });
    const step = said ? script[said][results.length ? 1 : 0] : '好';
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const send = (delta, finish = null) => res.write(`data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: 'fake', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
    if (typeof step === 'string') { send({ role: 'assistant', content: step }); send({}, 'stop'); } else {
      const { name, args } = step();
      send({ role: 'assistant', content: '', tool_calls: [{ index: 0, id: `call_${Date.now()}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }] }); send({}, 'tool_calls');
    }
    if (so?.include_usage) res.write(`data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: 'fake', choices: [], usage: { prompt_tokens: 100, completion_tokens: 60, total_tokens: 160 } })}\n\n`);
    res.end('data: [DONE]\n\n');
  });
});
await new Promise(r => server.listen(Number(LLM_PORT), '127.0.0.1', r));
const api = async (method, path, body) => {
  const res = await fetch(`http://127.0.0.1:${PORT}/api${path}`, { method, headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json', 'Accept-Language': 'zh' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const text = await res.text(); let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, json };
};
const page = async id => (await api('GET', `/plugins/${id}/page`)).json.blocks;
const chat = async said => {
  await api('POST', '/chat/messages', { content: said, inputType: 1 });
  // 历史从旧到新，最后一条就是刚收到的回复
  return (await api('GET', '/chat/messages?limit=1')).json[0]?.pluginCards?.[0].card.blocks;
};

const { purposes } = (await api('GET', '/plugins/builder')).json;
const draft = id => purposes.find(p => p.id === 'log').examples.find(e => e.id === id).draft;
const scenes = (await api('POST', '/plugins/mine/preview', draft('water'))).json.scenes;
const sample = scenes.find(s => s.type === 'page').blocks;
ok('新建最后一步：点开插件那一块先是柱子图，再是 3 条记录', sample[0].kind === 'bar' && sample[1].items.length === 3, sample);
for (const id of ['water', 'weight', 'checkin']) ids[id] = (await api('POST', '/plugins/mine', draft(id))).json.id;
ok('建好三个插件', Object.values(ids).every(id => /^u-[a-z0-9]{8}$/.test(id ?? '')), ids);
ok('还没记过：没有图', !(await page(ids.water)).some(b => b.type === 'chart'));

for (const said of ['前天喝了四杯', '昨天喝了三杯', '今天喝了五杯', '昨天 63.1 公斤', '今天 62.5 公斤', '昨天打卡了']) await chat(said);
const water = await page(ids.water), bars = water.find(b => b.type === 'chart');
ok('喝水：图在记录上面，三根柱子和记的数一样', same(bars?.points, [-2, -1, 0].map((n, i) => ({ day: day(n), value: [4, 3, 5][i] }))) && water.indexOf(bars) < water.findIndex(b => b.type === 'card_list'), water);
ok('喝水：平均一天 4 杯，一共 12 杯', bars?.value === '4' && bars.suffix === '杯一天' && bars.note === '最近 14 天一共 12 杯，记了 3 天', bars);
const line = (await page(ids.weight)).find(b => b.type === 'chart');
ok('体重：折线，写着少了 0.6 公斤', line?.kind === 'line' && line.value === '62.5' && line.note.endsWith('少了 0.6 公斤'), line);
const cells = (await page(ids.checkin)).find(b => b.type === 'chart');
ok('打卡：格子，今天还没打也是连续 1 天', cells?.kind === 'month' && cells.value === '1' && !cells.ticks, cells);

const card = await chat('这几天喝了多少水');
ok('问最近：卡片里的图和插件页一样，没有逐天的列表', same(card?.[0], bars) && card.length === 2 && card[1].text.includes('打开插件'), card);
const last = asked.filter(a => a.said === '这几天喝了多少水').at(-1);
ok('问最近：告诉秘书图已经在下面，数也给全了', JSON.parse(last.results[0]).note?.includes('不用逐天复述') && JSON.parse(last.results[0]).totals['杯数'] === 12, last.results);
ok('能力说明写着要图时也用它', last.tools.some(t => t.function.name.endsWith('show_recent') && t.function.description.includes('要图时也用它')), last.tools.map(t => t.function.name));

const toolResult = said => JSON.parse(asked.filter(a => a.said === said).at(-1).results[0]);
const wordsOn = c => [[c.value, c.suffix].filter(Boolean).join(' '), c.note].filter(Boolean).join('，');
const cells2 = await chat('最近打卡怎么样');
ok('问打卡：秘书拿到的和图上写的字一样', same(toolResult('最近打卡怎么样').chart, [wordsOn(cells2[0])]) && toolResult('最近打卡怎么样').chart[0].startsWith('1 天连续'), toolResult('最近打卡怎么样'));
await chat('记一条很早的体重');
const line2 = await chat('最近体重怎么样');
ok('问体重：图往前看 30 天，秘书拿到的也是图上那句', same(toolResult('最近体重怎么样').chart, [wordsOn(line2[0])]) && toolResult('最近体重怎么样').chart[0].includes('少了 1.5 公斤'), toolResult('最近体重怎么样'));
const second = water.find(b => b.type === 'card_list').items[1];
const picked = (await api('POST', `/plugins/${ids.water}/actions`, { action: second.action.id, payload: second.action.payload })).json.page.blocks;
ok('点第二条：确认在它下面，图还在原处', picked.map(b => b.type).join() === 'text,text,chart,card_list,notice,buttons,card_list' && picked[3].items.length === 2, picked.map(b => b.type));
const remove = picked[5].buttons[0].action;
const gone = (await api('POST', `/plugins/${ids.water}/actions`, { action: remove.id, payload: remove.payload })).json.page.blocks;
ok('删掉以后图跟着变：只剩两根', gone.find(b => b.type === 'chart')?.points.length === 2, gone);
server.close(); console.log(failed ? `${failed} 项没通过` : '全部通过'); process.exit(failed ? 1 : 0);
```

Step 1 编译过之后，在仓库根执行：

```bash
zsh /tmp/charts-check/charts_check.sh "$PWD/backend"
```

预期（约 15 秒，退出码 0）：

```text
✓ 新建最后一步：点开插件那一块先是柱子图，再是 3 条记录
✓ 建好三个插件
✓ 还没记过：没有图
✓ 喝水：图在记录上面，三根柱子和记的数一样
✓ 喝水：平均一天 4 杯，一共 12 杯
✓ 体重：折线，写着少了 0.6 公斤
✓ 打卡：格子，今天还没打也是连续 1 天
✓ 问最近：卡片里的图和插件页一样，没有逐天的列表
✓ 问最近：告诉秘书图已经在下面，数也给全了
✓ 能力说明写着要图时也用它
✓ 问打卡：秘书拿到的和图上写的字一样
✓ 问体重：图往前看 30 天，秘书拿到的也是图上那句
✓ 点第二条：确认在它下面，图还在原处
✓ 删掉以后图跟着变：只剩两根
全部通过
```

- [ ] **Step 5: 规格检查**

```bash
openspec validate add-record-charts --strict
```

预期：`Change 'add-record-charts' is valid`（关于归档顺序的 INFO 是正常的，见 6.3）。

- [ ] **Step 6: 勾上 tasks.md 的 6.1，提交**

```bash
git add openspec/changes/add-record-charts/tasks.md
git commit -m "趋势图：整体验证通过" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
```

### Task 6.2: 真机验收（开发者）

> **对应 tasks.md 6.2**：真机验收（需要开发者）：装上新版 App，打开已经在用的插件，上面有图；体重、喝水、打卡各看一个，点几天看数；对秘书说"最近体重怎么样""把这个月喝水画个图"，卡片里有图、秘书不逐天念、不用字符画图；翻到很靠下、点屏幕最下面的一条删除；浅色、深色各看一遍；英文界面看一个；用浏览器打开网页版，看同一条回复和这个插件的页面，在网页上翻到下面删一条。验证：开发者逐条确认

**Files:** 无代码改动；发现问题另开任务。

**Interfaces:** 无。

- [ ] **Step 1: 合并并发布后，装上新版 App**。这次没有数据库迁移
- [ ] **Step 2: 按上面那一项逐条试**，每条记下看到了什么；对秘书说的两句各试两次，因为模型每次说的不一定一样
- [ ] **Step 3: 开发者逐条确认后勾上 tasks.md 的 6.2**

### Task 6.3: 归档

> **对应 tasks.md 6.3**：归档：顺序为 `add-plugin-framework` → `add-feishu-notes-plugin` → `add-goal-plans` → `add-plugin-recipes` → `redesign-plugin-builder` → `add-web-app-plugins` → 本变更。验证：前六个都归档后才归档本变更；归档后 `openspec validate --all` 通过

**Files:** `openspec/changes/` 下的五个前置变更和本变更。

**Interfaces:** 无。

- [ ] **Step 1: 按顺序归档**，每个都等前一个归档完：`add-plugin-framework` → `add-feishu-notes-plugin` → `add-goal-plans` → `add-plugin-recipes` → `redesign-plugin-builder` → `add-record-charts`，用 `/opsx:archive <名字>`。前三个归档前要先把主规格里测试账户的几个场景抄进它们的 MODIFIED 块；`add-goal-plans` 改的「三阶段排期流程」在主规格里已改名「四阶段排期流程」，要手工合并
- [ ] **Step 2: 检查**

```bash
openspec validate --all
```

预期：全部通过。
