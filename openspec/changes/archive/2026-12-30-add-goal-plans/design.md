## Context

动机见 proposal.md。这里只写和做法有关的现状与约束（2026-12-22 对照代码核实）：

- **插件**：插件都是代码里的 `PluginProvider`，后端启动时由 `plugins.module.ts` 的 `PLUGIN_PROVIDERS` 工厂收进数组，`PluginRegistry` 构造时一次性检查（编号正则、登记表中英文、图标字、简介长度、每插件最多 5 项能力、每项说明 200 字、`changesData` 必填）。可用性用 `isAvailableTo(userId)` 判断，只拿得到用户编号。安装记录 `plugin_installations` 只有 `(user_id, plugin_id, installed_at)`。
- **红线**：插件的上下文只有用户编号、时区、语言和当前时间，插件模块不引用任务服务（`arch.md` 红线、`prd.md` 第 6 节）。
- **聊天里的拆解**：系统提示词「处理任务的规则」第 3 条要求年/月/周目标立刻拆，最近 30 天建好再汇报（`system-prompt.zh.ts:37`、`.en.ts:38`）。`decompose_task` 写 `level=4`、`source=1` 的子任务，可以带 `description`；"最多 30 条"只写在参数说明里，没有强制。没有"等用户确认"的机制，确认只能靠用户下一条消息；聊天历史只带最近 20 条。
- **防编造检查**：`· 名称 · 时间` 格式的行被当成声称办好（`claim-guard.ts` 的 `REPORT_LINE`），客户端也会把这种行渲染成任务卡片（`design.md` 聊天约定）。
- **夜间排期**（`batch-compute/`）：读 `status=1` 的 level 1/2/3 目标；`source=2/3` 任务所在的日子整天不动；只有 `source=1` 任务的日子仍会补，而聊天拆出的子任务正是 `source=1`。生成任务只写标题、时间、时长、父目标，`description` 恒为空。窗口起点用 `new Date().toISOString()` 取 UTC 日期，北京时间 02:00 运行时取到的是前一天。线上从没产出过任务，直接原因是没有年月周目标。
- **撤销**：`task-undo.service.ts` 用明确列出的列（`TASK_COLUMNS` / `taskSelect`）记快照和恢复，新增的列要加进去才会被撤销覆盖。
- **任务详情页**：备注用普通 `Text` 显示，链接不能点（`pages/calendar/task_detail_page.dart:240-245`）。插件卡片和插件页里的链接已经能点，用 `services/link_opener.dart` 以系统浏览器打开。
- **规格位置**：`plugin/*` 规格还在未归档的 `add-plugin-framework`、`add-feishu-notes-plugin` 里，`openspec/specs/` 下没有 `plugin/`。

## Goals / Non-Goals

**Goals:**

- 方案内容由数据文件决定，加一份方案不用写代码，只加一个文件。
- 按方案生成的任务内容确定：标题、时长、备注由系统按方案填，不靠模型抄写。
- 预览和确认之前不写任何任务数据。
- 夜间排期按方案接着排时，次数和阶段由代码硬检查，不靠模型自觉；聊天建的和夜间补的不重复。
- 插件红线不变：方案插件不读写任务。

**Non-Goals:**

- 方案存数据库、作者提交、评审后台、版本管理（留给开放作者的下一阶段，那时把"数据文件"换成"数据库里评审过的那一版"）。
- 用户中途改起步阶段或暂停方案的专门功能（这一版靠对话里改任务；要换阶段可以撤销后重新开始）。
- 方案带每日卡片、带进度统计页。

## Decisions

### 1. 方案写成仓库里的 YAML 文件，启动时生成插件

- 位置：`backend/src/plugins/goal-plans/plans/<方案编号>.yaml`，一份方案一个文件。
- 启动时：读取目录下全部文件，用 zod 检查（规则见规格「方案文件的内容与检查」），合格的每份生成一个 `GoalPlanProvider`，并入 `PLUGIN_PROVIDERS`；不合格的记 ERROR 日志后跳过。
- CI：单元测试加载仓库里的全部方案文件，任何一份不合格就失败。这样线上几乎不会遇到"启动时跳过"的情况，跳过只是最后一道保护，不让一份写错的方案拖垮整个后端。
- 用 YAML 而不用 JSON：方案正文是大段中文，YAML 好读好改；后端已经依赖 `js-yaml`（读配置用）。
- 放弃的方案：
  - 存数据库：要做录入界面或手工 SQL。这一版只有开发者自己写，放仓库里有版本记录、走 PR 审阅，更省事。开放作者时再迁。
  - 每份方案写一个 TypeScript 类：加方案要写代码，也不利于以后换成数据库。
  - 现在就做成通用的"插件包 + 积木"格式（`kind: recipe`，`components` 里放 `plan`、以后放"定时内容"等）：开发者 2026-12-22 决定先按方案专用格式做完上线，以后做"每日一笑"这类插件时再统一，到时把方案文件迁一次。

方案文件格式（节选）：

```yaml
id: plan-expression-12w
language: zh
name: 表达力 12 周
icon: { glyph: 讲, color: "#7C3AED" }
intro: 12 周每天十几二十分钟，说得清楚、有条理
description: 用 12 周、每周约 1–1.5 小时……例子：在聊天里说"今年想锻炼一下表达能力"。
fitFor: [想在工作汇报、会议发言中说得更清楚的上班族, ……]
notFitFor: [有口吃需要矫正的人：请咨询言语治疗师, ……]
questions:
  - text: 你现在表达最头疼的是哪一步？
    options: [一开口就紧张、脑子空白, 能说但别人常听不懂, 能说清楚但平淡]
startRule: 问题 1 选第一项从第一阶段开始……
stages:
  - name: 开口与声音
    weeks: 3
    outcome: 连续朗读 3 分钟不卡顿……
    practices:
      - code: s1-read
        title: 朗读3分钟并录音
        minutes: 20
        timesPerWeek: 3
        howTo: 先做 3 分钟腹式呼吸……
    links:
      - { label: Julian Treasure《如何让人愿意听你说话》, url: "https://www.ted.com/talks/…" }
```

### 2. 方案插件复用插件框架，按语言决定可见

- `GoalPlanProvider` 实现现有的 `PluginProvider`：登记表由方案文件生成，`dataLocation`、`willDo`、`cannotDo` 用规格里的固定文字；能力只有一项 `view_plan`（"看方案"，`changesData: false`）；插件页按规格「方案的插件页」用现有积木生成；`onUninstall` 什么都不做。
- 登记表增加 `kind: 'plugin' | 'plan'`，目录和详情接口带上它（前端据此显示"方案"标签）。
- 单一语言：登记表文字类型从"必须中英文都有"放宽为"方案插件只填自己那一种语言"。实现上方案插件把另一种语言的字段填成同一份内容，并标记 `singleLanguage: 'zh'`；登记检查对 `singleLanguage` 插件只检查那一种语言。这样接口和前端取文字的代码都不用改。
- 可用性：`isAvailableTo` 改成接收 `{ userId, language }`，`PluginRegistry.availableTo` / `getAvailable` 改成传入用户（编号和语言），所有调用处一起改：目录、详情、安装、插件页、动作、聊天接入，以及 `plugin-connection.service.ts` 的 `start()`（传 `user.language`）和 `handleCallback()`（传它已经从库里读出的 `language`）。`plugin-oauth.controller.ts` 里的 `registry.all()` 是有意不按用户过滤的（身份已由 state 验证），不改。方案插件按语言判断；飞书笔记仍按白名单；每日AI新闻对所有人可用。
- 能力说明（中文，200 字以内，定稿在实现时测长度）大意：用户说出和这份方案对得上的宽泛目标、要拆解时先调用；有开始前的问题就一个一个问，再按方案给预览（阶段、每周次数和时长、打算排在哪几天几点、前 30 天建几条），预览里不要用「· 名称 · 时间」的行；用户同意后才用 `create_task` 建带方案的目标、用 `decompose_task` 按练习代号建前 30 天；用户说不用方案就照常自己拆。
- 放弃的方案：做一个"方案库"插件，所有方案都是它的能力。每个插件最多 5 项能力，而且一个插件只能整体装或卸，不满足"每份方案单独安装"。

### 3. 方案记在目标任务上，不记在插件这边

- `tasks` 新增四列：目标上的 `plan_id varchar(40) NULL`、`plan_start_stage smallint NULL`、`plan_started_on date NULL`，日级任务上的 `plan_practice varchar(40) NULL`（按方案生成时记下练习代号，夜间排期据此数每周次数）。新迁移 `backend/migrations/<日期>-task-plan.sql`，`ADD COLUMN IF NOT EXISTS`，可重复执行。
- 由聊天里的 `create_task` 写入（`chat` 已经依赖 `tasks` 和 `plugins`）：检查方案已安装、对该用户可用、起步阶段在范围内、同一方案没有别的未完成目标在用；`plan_started_on` 取用户时区的当天；目标的 `period_end` 由系统按方案算成最后一周的最后一天（覆盖模型给的值），这样方案排完、目标也到期，不会留下一个空着的长期目标。日级任务带方案参数直接报错。
- 撤销：四列加进 `TASK_COLUMNS` 和 `taskSelect`，快照和恢复自动覆盖；撤销建目标那一批时目标被删，记录随之消失。
- 原因：
  - 守住红线：方案插件不碰任务，绑定由聊天模块写在任务上。
  - 撤销一致：绑定和目标在同一行，撤销天然一起回退。
  - 夜间排期本来就读目标，不用多查一张表。
- 放弃的方案：
  - 在 `plugin_installations` 加列或新建 `goal_plan_bindings` 表：插件这边要知道目标编号，等于让插件模块引用任务；撤销时还要额外同步。
  - 把方案内容复制进目标的备注：夜间排期读不到结构，模型也看不到 `description`（`batch-compute.service.ts:157` 只传标题和日期）。

### 4. 预览靠"看方案"的卡片加文字，确认靠用户下一条消息

- 预览这一轮：模型调用 `view_plan`，系统把阶段卡片附在这条回复下方；模型用文字补充起步阶段、每周哪几天几点、前 30 天建几条，并问"这样排可以吗"。这一轮没有任何写操作，防编造检查不会被触发（文字里不说"排好了"、没有「· 名称 · 时间」行）。
- 确认那一轮：用户说"行"，模型调用 `create_task`（带 `plan_id`、`plan_start_stage`）和 `decompose_task`（每条带 `plan_practice`），成功后按原来的汇报格式回复，这时用「· 名称 · 时间」没问题。
- 原因：不新增"待确认"状态和接口；聊天历史带最近 20 条，预览和确认通常紧挨着，够用。
- 放弃的方案：服务端存一份"待确认的计划"，用户点按钮确认。要新状态、新接口、新按钮，第一版不值。风险见下文。

### 5. 标题、时长、备注由系统按练习代号填

- `decompose_task` 的每条子任务新增可选 `plan_practice`。父目标记着方案时，带了 `plan_practice` 的子任务由系统查方案：标题 = 练习标题，预估时长 = 每次几分钟，备注 = 做法 + 阶段的参考链接（每个一行"名字 地址"）+ "来源：《方案名》· 阶段名"。模型给的标题和时长被忽略。
- 父目标记着方案、方案仍安装并对用户可用时，有子任务没带 `plan_practice`，或代号不存在，整次调用失败（返回 `error`，不写任何子任务），让模型改正后重来。方案已卸载或语言不符时，这个目标按普通目标拆，不要求 `plan_practice`，避免模型看不到方案却被要求填代号。
- 写入时同时记下 `plan_practice`。已上线方案的练习代号不能改名或删除：仓库里放一份 `plans/practice-codes.lock`，列出每份方案已上线的代号，测试检查锁里的代号在方案文件里都还在；新增代号时同时更新锁文件。
- 夜间排期复用同一个"按方案填任务"的函数（放在 `plugins/goal-plans/`，只读，不碰数据库）。
- 原因：链接和来源一字不差，以后作者上架时也要求"评审过的原文原样出现"。
- `decompose_task` 的 30 条上限顺便改成硬检查（超了整次失败），方案目标一次只建前 30 天，正常不会超。

### 6. 夜间排期按方案周排，并加两条硬检查

- `fetchData`：对每个记着方案的未完成目标，检查方案仍安装、对用户可用（语言），是的话通过 `plugins` 模块的只读方案目录取方案内容，算出窗口里每一天属于第几个方案周、哪个阶段。
- `generateSchedule`：在发给模型的内容里，给这类目标附上"窗口里每个方案周要做的练习（代号、标题、每次几分钟、每周几次）和已有子任务数"，要求返回的每条任务带上 `practice`。普通目标照旧。
- `writeTasks`：在现有两道硬检查（已排好的日子、与手动任务重叠）之外，再加：
  1. **同一目标同一天不重复**：本次运行开始时，某目标在某天已有子任务，就丢弃为它在这天生成的任务。对所有目标生效。
  2. **按方案的检查**：练习必须属于那天所在阶段；每项练习在一个方案周里的总数（这个目标已有的、`plan_practice` 是这个代号的子任务，加上新生成的）不超过每周次数；超出、不属于、代号不存在的都丢弃。用户删掉的任务不在库里、不计数，同一方案周里会被补上，规格里写明了这一点。
  - 方案周只按日期相减计算（`(某天 − plan_started_on) ÷ 7`），不涉及时区。
  - 方案目标的任务用决定 5 的函数填标题、时长、备注。丢弃数量记日志（和现有两类丢弃一样写 Logger）。
- 窗口起点改用 `Asia/Shanghai` 的当天日期（现有规格本来就写"运行当天"，代码偏了）。
- 依赖：`batch-compute` 新增依赖 `plugins`（只用方案目录这一个只读服务），`arch.md` 模块表要改。
- 放弃的方案：让模型自己按方案控制次数。模型漏调工具、数错次数都发生过，次数这类可数的规则放在代码里。

### 7. 系统提示词加一句例外

- 「处理任务的规则」第 3 条（中英文）后面加一句："如果用户装了和这个目标对得上的拆解方案，按方案能力的说明先问、先预览，用户同意后再建。" 详细流程写在 `view_plan` 的能力说明里，只有装了方案的人才看得到；提示词只放这一句，避免没装方案的人也多读一段。
- 提示词逐字对比的测试要跟着更新。

### 8. 前端两处小改

- 插件列表页、详情页：`kind` 为方案时，在"需要连接账号"标签的位置显示"方案"标签（同样的样式）。
- 任务详情页：备注里的 `https://` 地址显示成链接，点开调用 `link_opener` 用系统浏览器打开；其他文字照旧。
- 方案的插件页和聊天里的阶段卡片都用现有积木，前端不用改。

## 影响范围图

```mermaid
flowchart LR
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  classDef add fill:#BBF7D0,stroke:#16A34A,color:#1f2937
  classDef same fill:#F3F4F6,stroke:#9CA3AF,color:#1f2937

  App["Flutter App"]:::same
  subgraph FE["frontend/lib"]
    PL["pages/plugins<br/>列表、详情（方案标签）"]:::chg
    TD["pages/calendar/task_detail_page<br/>备注链接可点"]:::chg
  end
  subgraph BE["backend/src"]
    CHAT["chat<br/>提示词第 3 条、纠正提示、create_task / decompose_task 方案参数"]:::chg
    TASKS["tasks<br/>四列、撤销快照"]:::chg
    PLUG["plugins<br/>registry 按语言可用、单一语言检查、kind"]:::chg
    GP["plugins/goal-plans<br/>方案文件、GoalPlanProvider、按方案填任务"]:::add
    BATCH["batch-compute<br/>按方案周排、两条硬检查、上海日期"]:::chg
    USERS["users"]:::same
  end
  DB[("PostgreSQL<br/>tasks 表新增四列")]:::chg
  LLM["DeepSeek"]:::same

  App --> PL
  App --> TD
  CHAT --> TASKS
  CHAT --> PLUG
  PLUG --> GP
  BATCH --> CHAT
  BATCH -- "新增：只读方案目录" --> GP
  CHAT --> LLM
  BATCH --> LLM
  TASKS --> DB
  CHAT --> USERS
```

聊天里按方案拆解的时序（黄框里是新增的步骤）：

```mermaid
sequenceDiagram
  participant U as 用户
  participant C as chat（LlmService）
  participant P as plugins/goal-plans
  participant T as tasks
  U->>C: 今年想锻炼一下表达能力
  rect rgba(250, 204, 21, 0.3)
    C->>P: view_plan（看方案）
    P-->>C: 方案全文 + 阶段卡片
    C-->>U: 问开始前的问题
    U->>C: 回答
    C-->>U: 预览（不写任何任务）+ 这样排可以吗
    U->>C: 行
    C->>T: create_task(level=1, plan_id, plan_start_stage)
    T-->>C: 目标（记着方案）
    C->>P: 按练习代号取标题、时长、备注
    C->>T: decompose_task(前 30 天, 每条带 plan_practice)
  end
  C-->>U: · 朗读3分钟并录音 · 20:00 ……
```

夜间排期的变化（黄色是改动的步骤）：

```mermaid
flowchart TD
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  A["窗口：上海时区的今天起 30 天"]:::chg --> B["fetchData：目标 + 窗口内日任务<br/>+ 方案目标的方案内容和每天所属方案周"]:::chg
  B --> C["generateSchedule：模型生成<br/>方案目标的任务带 practice"]:::chg
  C --> D{"已排好的日子？"}
  D -- 是 --> X["丢弃并计数"]
  D -- 否 --> E{"与手动任务重叠？"}
  E -- 是 --> X
  E -- 否 --> F{"该目标这天已有子任务？"}:::chg
  F -- 是 --> X
  F -- 否 --> G{"方案目标：练习属于这天的阶段、<br/>本方案周次数未超？"}:::chg
  G -- 否 --> X
  G -- 是 --> H["写入；方案目标按方案填标题、时长、备注"]:::chg
```

### 改动点清单

| 位置 | 改什么 | 任务 |
|---|---|---|
| `backend/migrations/<日期>-task-plan.sql`、`tasks/entities/task.entity.ts` | `tasks` 加 `plan_id`、`plan_start_stage`、`plan_started_on`、`plan_practice` | 1.1 |
| `tasks/task-undo.service.ts` | 四列加进快照和恢复 | 1.2 |
| `plugins/plugin.types.ts`、`plugin-registry.ts` 及各调用处（含 `plugin-connection.service.ts`） | `kind`、单一语言检查、`isAvailableTo({userId, language})` | 2.1、2.2 |
| `plugins/goal-plans/`（新） | 方案文件检查、`GoalPlanProvider`、插件页、`view_plan`、按方案填任务、只读方案目录 | 3.1–3.5 |
| `plugins/goal-plans/plans/plan-expression-12w.yaml`（新） | 第一份方案 | 4.1 |
| `chat/llm.service.ts` | `create_task` 方案参数和检查；`decompose_task` 的 `plan_practice`、30 条硬上限 | 5.1、5.2 |
| `chat/prompts/system-prompt.zh.ts`、`.en.ts` | 第 3 条加例外 | 5.3 |
| `chat/claim-guard.ts` | 纠正提示加"在等确认的预览就重新给预览" | 5.4 |
| `batch-compute/` | 上海日期窗口、读方案、按方案周生成、两条硬检查 | 6.1–6.4 |
| `frontend/lib/pages/plugins/` | "方案"标签 | 7.1 |
| `frontend/lib/pages/calendar/task_detail_page.dart` | 备注链接可点 | 7.2 |

基线和说明文档的同步不在图里，见 tasks 8.1、8.2。

## 前端线框

### [F1] 插件列表页的一行

<table>
<tr><th>改前</th><th>改后</th></tr>
<tr><td><pre>
| [图标] 每日AI新闻                 已安装
|        每天一份 AI 新闻摘要
|-----------------------------------------
| [图标] 飞书笔记       需要连接账号  安装
|        说一句就记下，存进你的飞书
</pre></td><td><pre>
| [图标] 每日AI新闻                 已安装
|        每天一份 AI 新闻摘要
|-----------------------------------------
| [图标] 飞书笔记       需要连接账号  安装
|        说一句就记下，存进你的飞书
|-----------------------------------------
| [讲]   表达力 12 周      [1 方案]   安装
|        12 周每天十几二十分钟，说得清……
</pre></td></tr>
</table>

- [1 方案]：新增。`kind` 为方案的插件显示"方案"标签，样式和"需要连接账号"标签相同（`AppText.micro`、`textWeak`）。详情页标题下同样显示这个标签。

### [F2] 任务详情页的备注

<table>
<tr><th>改前</th><th>改后</th></tr>
<tr><td><pre>
| 备注
| 先做 3 分钟腹式呼吸……和上次比。
| Julian Treasure《如何让人愿意听你说话》
| https://www.ted.com/talks/julian_tr……
| 来源：《表达力 12 周》· 开口与声音
</pre></td><td><pre>
| 备注
| 先做 3 分钟腹式呼吸……和上次比。
| Julian Treasure《如何让人愿意听你说话》
| [2 https://www.ted.com/talks/julian_tr……]
| 来源：《表达力 12 周》· 开口与声音
</pre></td></tr>
</table>

- [2 链接]：修改。`https://` 地址用 `primary` 色加下划线显示，点开用系统浏览器打开；打不开时提示，和插件卡片里的链接一致。前端没有现成的"从文字里认出链接"的工具：用正则 `https://\S+` 切分备注，`RichText` + `TextSpan` 显示，可点的部分调用 `link_opener.dart` 已有的 `openLinkOrToast`；不新增依赖。

两处都是小改，不需要 HTML 原型。

## Risks / Trade-offs

- [模型不照流程走，没预览就建，或者没调"看方案"就自己拆] → 流程写在能力说明里，提示词第 3 条加一句；`create_task` 带方案时由代码检查；上线后按 tasks 9.2 真机走一遍。没有服务端的"待确认"状态，没法百分之百挡住"没确认就建"；建错了可以说"撤销上一次修改"。
- [预览里不小心写了「· 名称 · 时间」行，防编造检查把它当成声称办好，纠正提示又要求"立刻调用 create_task"，结果没确认就建了] → 能力说明里明确写预览不用这种行；纠正提示（中英文）加一句"如果你是在给预览、等用户确认，就重新给预览，不要说排好了，也不要建任务"（tasks 5.4）。
- [确认时模型忘了起步阶段或方案] → 预览和确认通常相邻，聊天历史有最近 20 条；`create_task` 缺参数或超范围会报错，模型会重问。
- [夜间排期第一次真正产出任务] → 线上一直没跑出过任务，这次会第一次写入。同一目标同一天不重复、按方案的次数检查，和现有两道检查一起兜底；上线后看一晚的日志和生成结果（tasks 9.2）。
- [同一目标同一天不重复，会改变普通目标的夜间排期] → 普通目标以前也可能在聊天建过的日子上再补一条同类任务，只是从没真正跑出来过，所以这条是加保护，不会让已有行为变差。
- [方案只有中文、链接都是英文页面] → 初稿注明了"英文，可开中文字幕"；开发者确认中英文链接都可以（见 `plans/expression-12w.md`「已定」）。
- [单一语言插件把另一种语言的字段填成同一份内容] → 只有方案插件这样做，并且只对同语言用户可见，另一种语言的字段不会被展示；登记检查按 `singleLanguage` 区分。
- [用户中途停练时"方案周"不准] → 方案周按日历算，不按完成情况算；用户停了一周，回来时会直接进入后面的周。这一版接受，用户可以在对话里让秘书调整。

## Migration Plan

1. 合并后端：流水线先执行 `tasks` 加四列的迁移（可重复执行，四列都可空，旧代码不读它们），再发布后端。
2. 方案文件随代码发布，没有新配置，不用改 Secrets Manager。
3. 发客户端：没有新客户端时，聊天里按方案拆解照样能用（阶段卡片是现有积木），只是列表里看不到"方案"标签、任务备注里的链接点不开。
4. 回滚：回滚后端后四列留着没人读；目标上的方案记录无效，夜间排期按普通目标排。

## 与旧文档不一致的地方

- `prd.md` 第 1 节"插件都由我们自己写，目前只有「每日AI新闻」"、能力地图 `plugin` 行，以及第 6 节"飞书笔记是后续变更，还没开始做"已经过时，本变更一起改（飞书笔记第一阶段已上线）。
- `prd.md` 核心原则 3 只列了两道夜间排期的硬保护，本变更加第三道（同一目标同一天不重复），要同步。
- `arch.md` 模块表 `batch-compute` 的依赖只写了 `chat`，要加 `plugins`。
- `chat/llm-tools` 规格写着 `decompose_task` "最多 30 条"，代码只在参数说明里写、没有强制，本变更改成硬检查。
- `planning/nightly-batch` 规格写"窗口起点为运行当天"，代码按 UTC 取日期，本变更改代码对齐规格，并在规格里写明按上海日期。

## Open Questions

- 无。《表达力 12 周》初稿里的三件事（链接语言、选 C 的起步阶段、图标颜色）已定，见 `plans/expression-12w.md`「已定」。
