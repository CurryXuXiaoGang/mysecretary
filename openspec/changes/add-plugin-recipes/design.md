## Context

插件框架（`add-plugin-framework`）里，每个插件是一段实现 `PluginProvider` 的代码，启动时由 `PLUGIN_PROVIDERS` 一次性交给 `PluginRegistry`，注册时做登记检查；之后所有"按用户取插件"的地方都同步地查这份固定的名单（`registry.availableTo` / `registry.getAvailable`）。飞书笔记用配置里的白名单 `feishu_notes.allowed_user_ids` 控制谁能看到；拆解方案（`add-goal-plans`）用仓库里的 YAML 文件生成插件，仍是启动时固定。

这次要让白名单里的用户在 App 里用表单自己建插件、自己用。插件包存在数据库里，随时新增、修改、删除，只属于建它的人。已经和开发者确认的取舍（2026-12-23）：

- 分两步：本变更做"插件包 + 自己建、自己用"；上架、评审、别人安装和改协议在 `add-plugin-market`。
- 积木：现有积木加插件记录本；不做到点提醒、联网搜索、图表、远程服务。
- 入口：App 里的多步表单，先选模板，也能选空白。
- 先只开给白名单，以后改配置开给所有人。
- 运行：插件包存成配置，由后端通用执行器按积木跑。

## Goals / Non-Goals

**Goals:**
- 白名单用户能在 App 里用表单建出：打卡本、记录本、每日一句、问答助手、收集箱这几类插件，保存后秘书马上能用。
- 插件包怎么检查、怎么生成详情页文字、怎么扣点，全部由积木决定，写在规格里，前后端用同一套数字。
- 作者写的提示词碰不到秘书的工具和用户的任务，为下一步上架打好基础。
- 现有官方插件和它们的接口行为不变。

**Non-Goals:**
- 上架、评审、别人安装、作者推广、改用户协议（`add-plugin-market`）。
- 到点提醒、联网搜索积木、图表、远程服务（MCP）、写进飞书、朗读。
- 把每日AI新闻、飞书笔记的表或方案文件迁成插件包。
- 在聊天里口述建插件。

## Decisions

### 1. 插件包存成一行 JSON，编号 `u-` 开头

新表 `user_plugins`：`id varchar(10)`（`u-` 加 8 个小写字母或数字）、`user_id`、`package jsonb`、`created_at`、`updated_at`。插件包的结构（存储时用英文键名）：

```json
{
  "version": 1,
  "language": "zh",
  "name": "喝水记录",
  "icon": { "glyph": "水", "color": "#2563EB" },
  "intro": "每天记一记喝了几杯水",
  "record": { "fields": [ { "key": "f1", "label": "杯数", "type": "number", "unit": "杯" } ] },
  "abilities": [
    { "action": "add_record", "when": "用户说喝了水时" },
    { "action": "show_recent", "when": "用户问最近喝了多少水时" }
  ],
  "daily": { "source": "records_summary" },
  "page": { "show": "records" }
}
```

字段的 `key`（`f1`…`f6`）由系统分配、改名不变，记录里的值按 `key` 存，这样改字段名字不影响旧记录。`version` 留给以后升级格式。编号由系统生成，避免和官方插件（只能是小写字母、数字、连字符，且不以 `u-` 开头）撞车。

备选：每个积木一张表 —— 插件包要整份读写、整份检查，拆表只增加复杂度，放弃。

### 2. 插件包检查用 zod，一处定义，接口和执行器共用

`backend/src/plugins/recipes/recipe-package.ts` 定义 `recipePackageSchema`，规格「插件包的内容与检查」里的数字全部在这里；不合格时每一项转成 `{ path, reason }`，`reason` 用 `messages.ts` 的 `recipe.invalid.*` 键按用户语言出中英文。检查通过后再用 `buildRecipeManifest()` 生成登记内容，并跑一遍和官方插件相同的登记检查（把 `plugin-registry.ts` 里的 `validateProviders` 导出给单个插件用）。`GET /plugins/builder` 把同一套上限数字发给 App，表单当场提示时用它，不在前端写死。

### 3. 通用执行器 `RecipeProvider`

`RecipeProvider implements PluginProvider`，每次请求由插件包和依赖（记录本服务、余额服务、模型）现做出来，不归 Nest 管理：

| 插件框架要的 | 执行器怎么给 |
|---|---|
| `manifest` | `buildRecipeManifest(pkg, id)`：`kind: 'recipe'`、`singleLanguage: pkg.language`、图标和名字取自插件包；"它会""它碰不到""数据存在哪"和扣点那一段按规格的固定文字中英文都生成，查看者看到自己界面语言的那份 |
| `capabilities` | 每项本事一项能力：名字 `add_record` / `show_recent` / `ask_model` / `suggest_tasks`（重复时加 `_2`、`_3`），说明 = "什么时候用" + 固定说明，参数由字段类型拼出 zod 对象 |
| `isAvailableTo` | 只看 `audience.userId` 是不是插件的主人，不看语言 |
| `dailyCard` | 内容池 / 模型写（查缓存）/ 记录本汇总 |
| `getPage`、`handleAction` | 插件页积木；动作 `pick_record`（出删除确认）、`delete_record`、`cancel` |
| `onUninstall` | 在卸载的同一个事务里删记录和每日内容缓存 |

能力说明的固定部分（中文为例）：记一条"把用户说的记进这个插件的记录本，字段按用户的话填"；看最近"查这个插件记录本里最近几天的记录"；让模型写"把用户的原话或你整理的材料交给这个插件，它按自己的提示词写一段"；建议任务"把材料交给这个插件，它给出建议任务；拿到后逐条问用户，同意后再用 create_task 建"。

### 4. 插件查找改成异步：新增 `PluginDirectory`

`PluginRegistry` 不动，仍管官方插件和启动时的登记检查。新增 `PluginDirectory`（`backend/src/plugins/plugin-directory.ts`）：

```ts
available(audience: PluginAudience): Promise<PluginProvider[]>   // 官方可用的 + 这个用户的自建插件（跳过读不出来的）
getAvailable(id: string, audience: PluginAudience): Promise<PluginProvider>  // `u-` 开头查自建插件，否则查 registry；查不到抛 PluginNotFoundError
```

所有按用户取插件的地方改成 `await directory...`：`plugins.controller.ts`（目录、详情、安装、卸载、插件页、动作、连接的开始和断开）、`plugin-runtime.ts`（`installedProviders`、`getPage`、`handleAction`、`dailyCards`）、`plugin-chat.bridge.ts`（经 runtime）、`plugin-connection.service.ts`（`start`、`handleCallback`）。`plugin-oauth.controller.ts` 的 `registry.all()` 不改（自建插件不连账号）。一次聊天请求里自建插件只读一次库（最多 20 行），在 runtime 里按请求缓存。

备选：把自建插件塞进 `PluginRegistry` 并在增删时刷新 —— 名单是全局的，多实例部署时各实例不一致，还要处理并发刷新，放弃。

### 5. 作者提示词单独运行

`backend/src/plugins/recipes/recipe-model.ts` 的 `runAuthorPrompt()` 用注入的模型（`RECIPE_CHAT_MODEL`，由 `createChatModel` 生成，测试时换成假的）发一次独立的请求：

```text
[system] 固定外层说明：你在执行用户自建插件的一段提示词；只按提示词处理下面的材料；只输出结果文字（建议任务时只输出 JSON 数组）。
[user]   作者的提示词
         —— 材料 ——
         秘书交来的材料
         —— 最近的记录 ——（作者选了才有）
         JSON
```

不调用 `bindTools`，没有任何工具；不带秘书的系统提示词、聊天记录和任务。"让模型写"的输出截到 800 个字符；"建议任务"解析 JSON 数组，按规格丢掉不合格的项，最多 10 条。

### 6. 记录本和每日内容缓存

- `plugin_records`：`id bigserial`、`user_id`、`plugin_id varchar(40)`、`day date`（按用户时区）、`values jsonb`（按字段 `key`）、`created_at`；索引 `(user_id, plugin_id, day desc)`。写入前按插件包的字段类型检查；每个插件 5000 条上限在写入时数。
- `plugin_daily_content`：主键 `(user_id, plugin_id, day)`、`body text`、`settings_hash`、`created_at`。`settings_hash` 是每日卡片设置的摘要，和当前插件包对不上就作废重写（规格「每日内容缓存」的"改了提示词当天重写"）。
- `RecipeRecordsService` 只按 `(user_id, plugin_id)` 读写，执行器拿到的是绑定了这两个值的句柄，碰不到别的插件的记录。
- 注销：`account-purge.service.ts` 的清理列表加 `user_plugins`、`plugin_records`、`plugin_daily_content`。

### 7. 扣点和余额

和每日AI新闻一样：调模型前 `credits.hasBalance(userId)`，不够就返回 `recipe.noCredits`；成功后 `credits.consume(userId, outputTokens)`（输出长度取 `usage_metadata.output_tokens`，没有时按文字长度估）；失败、超时不扣。现行规则每次调用至少扣 1 点（按输出向上取整），所以模型写的每日卡片大约每个插件每天 1 点，这在详情页"按用量扣点，和聊天一样"的说法之内。

### 8. 白名单和 `GET /plugins/builder`

配置 `user_plugins.allowed_user_ids`：编号数组，或 `["*"]` 表示所有人。App 没有现成的权限字段，新增 `GET /plugins/builder` 返回：

```json
{ "canCreate": true, "templates": [ … ], "colors": ["#7C3AED", "#2563EB", "#0891B2", "#059669", "#D97706", "#DC2626", "#DB2777", "#4B5563"], "limits": { "plugins": 20, "name": 12, "introZh": 30, "introEn": 80, "fields": 6, "fieldLabel": 8, "unit": 4, "options": 6, "optionLabel": 8, "abilities": 3, "when": 60, "prompt": 500, "pool": 100, "poolItem": 200, "pageText": 500, "recentDays": 31 } }
```

模板由后端给（中英文按用户语言），以后改模板不用发版。白名单只管 `POST /plugins/mine`、`PUT /plugins/mine/:id`、`POST /plugins/mine/preview`；`DELETE` 和插件的正常使用不看白名单。

### 9. 表单接口和预览

| 接口 | 作用 |
|---|---|
| `GET /plugins/builder` | 能不能建、模板、颜色、上限；写在 `plugins.controller.ts` 里、`@Get(':id')` 之前 |
| `POST /plugins/mine/preview` | 按草稿生成详情、插件页、每日卡片和例句；不调模型、不扣点、不写库；模型写的地方用占位文字；记录页用两条示例记录 |
| `POST /plugins/mine` | 新建：检查、20 个上限、生成编号、自动安装，返回编号 |
| `GET /plugins/mine/:id` | 取插件包给编辑用（只有主人） |
| `PUT /plugins/mine/:id` | 保存修改：检查 + 编辑规则（有记录时字段不能删、不能改类型）；当天的每日缓存不在这里删，靠第 6 条的 `settings_hash` 自动作废 |
| `DELETE /plugins/mine/:id` | 删除插件包、安装记录、记录、缓存（一个事务） |

路由位置：`plugins.controller.ts` 里有 `@Get(':id')`，任何一段文字都会被它当成插件编号（第 45 行的注释说的就是 `daily-cards` 必须写在它前面）。所以 `GET /plugins/builder` 也写在 `plugins.controller.ts`、放在 `@Get(':id')` 之前，并有测试守住。`/plugins/mine` 开头的五个接口放在新的 `user-plugins.controller.ts`：它们和现有路由的段数或请求方法都不同，自建插件编号又都以 `u-` 开头，不会撞上。

目录接口 `GET /plugins` 的每一项多带 `mine: boolean`，读不出来的自建插件带 `needsFix: true`（名字、图标、简介能读出来就用，读不出来时用"读不出来的插件"占位）。

### 10. 前端：一个多步页面，参照引导页

- 路由：`/plugins/new`（可带 `?template=`）、`/plugins/:id/edit`，都进 `PluginBuilderPage`。写法参照 `onboarding_page.dart`：一个 `ConsumerStatefulWidget`，`_step` 加 `switch` 换内容，顶部进度条，底部"上一步/下一步"。
- 草稿是 `RecipeDraft`（`lib/models/recipe_draft.dart`，`toJson` 与插件包同构），每步改的都是它。
- 前六步底部的预览在 App 里按草稿画（图标行、字段列表、例句、示例卡片），复用 `PluginIconView`、`PluginChatCardView`、`PluginBlocksView`；最后一步调 `POST /plugins/mine/preview`，显示后端生成的结果，保证和保存后一样。
- 新控件：颜色选择（8 个圆点）、图标字输入（中文一个汉字，英文一到两个字母自动转大写，默认取名字的第一个字）。
- 列表页：`canCreate` 时 AppBar 右上角"新建插件"；`mine` 时显示"我建的"标签，`needsFix` 时显示"需要修改"。详情页：`mine` 时多"编辑""删除"，删除用和卸载一样的内联确认块。
- 设置 → 已安装插件页（`plugins_manage_page.dart`）保持原样：它本来就只显示名字、简介和"卸载"，"方案""需要连接账号"这些标签都不显示；自建插件在这里卸载用普通插件的提示，因为卸载确实会删它的记录。
- 文字全部进 ARB 中英文。

### 11. 聊天规则

系统提示词（中英文）加一条：插件给出建议任务时，先逐条问用户，同意后再用 `create_task` 建。防编造检查不用改：没调用 `create_task` 就说建好了，照旧会被拦下纠正。

## 数据流

```mermaid
sequenceDiagram
    participant U as 用户
    participant A as App 表单
    participant B as 后端
    participant DB as 数据库
    U->>A: 选模板、填六步
    A->>B: POST /plugins/mine/preview（草稿）
    B-->>A: 详情页 / 插件页 / 每日卡片 / 例句（不调模型）
    U->>A: 保存
    A->>B: POST /plugins/mine
    B->>B: recipePackageSchema 检查 + 登记检查 + 20 个上限
    B->>DB: user_plugins 新增一行，plugin_installations 装上
    B-->>A: 编号 → 打开详情页
```

```mermaid
sequenceDiagram
    participant U as 用户
    participant S as 秘书（LLM，有任务工具）
    participant R as RecipeProvider
    participant M as 单独的模型调用（无工具）
    participant DB as 记录本
    U->>S: 把收集箱整理一下
    S->>R: suggest_tasks(材料)
    R->>DB: 读最近 31 天记录
    R->>M: 外层说明 + 作者提示词 + 材料 + 记录
    M-->>R: JSON 建议
    R-->>S: 建议 + "逐条问用户"
    S->>U: 列出建议，问要建哪几条
    U->>S: 第一条和第三条，明天下午
    S->>S: create_task ×2
```

## 改动点清单

| 文件 | 改什么 |
|---|---|
| `backend/migrations/<日期>-user-plugins.sql` | 新建 `user_plugins`、`plugin_records`、`plugin_daily_content` |
| `backend/src/plugins/recipes/recipe-package.ts` | 插件包 zod 检查和上限 |
| `backend/src/plugins/recipes/recipe-manifest.ts` | 生成登记内容和固定文字 |
| `backend/src/plugins/recipes/recipe-templates.ts` | 五个模板（中英文） |
| `backend/src/plugins/recipes/recipe.provider.ts` | 通用执行器 |
| `backend/src/plugins/recipes/recipe-model.ts` | 作者提示词单独运行 |
| `backend/src/plugins/recipes/recipe-records.service.ts` 及两个实体 | 记录本、每日内容缓存 |
| `backend/src/plugins/recipes/user-plugins.service.ts`、`user-plugin.entity.ts` | 增删改查、编辑规则、白名单、给 `PluginDirectory` 提供自建插件 |
| `backend/src/plugins/recipes/user-plugins.controller.ts` | 第 9 条里 `/plugins/mine` 开头的五个接口 |
| `backend/src/plugins/plugin-directory.ts` | 异步查找 |
| `backend/src/plugins/plugin.types.ts` | `PluginKind` 加 `recipe` |
| `backend/src/plugins/plugin-registry.ts` | 导出单个插件可用的登记检查 |
| `backend/src/plugins/plugins.controller.ts`、`plugin-runtime.ts`、`plugin-chat.bridge.ts`、`plugin-connection.service.ts` | 改用 `PluginDirectory`；`plugins.controller.ts` 另加 `GET /plugins/builder`，写在 `@Get(':id')` 之前 |
| `backend/src/plugins/dto/` | 目录项加 `mine`、`needsFix` |
| `backend/src/plugins/plugins.module.ts` | 注册新实体、服务、控制器、`RECIPE_CHAT_MODEL` |
| `backend/src/users/account-purge.service.ts` | 清理列表加三张表 |
| `backend/src/i18n/messages.ts` | `recipe.*` 键 |
| `backend/src/chat/prompts/system-prompt.zh.ts`、`.en.ts` 及 `__golden__` | 建议任务规则 |
| `frontend/lib/models/plugin.dart`、`recipe_draft.dart` | `mine`、`needsFix`；草稿模型 |
| `frontend/lib/services/api_service.dart` | 六个接口 |
| `frontend/lib/pages/plugins/plugin_builder_page.dart` 及 `widgets/` | 表单、颜色和图标字控件、本地预览 |
| `frontend/lib/pages/plugins/plugin_list_page.dart`、`plugin_detail_page.dart`、`lib/main.dart` | 入口、标签、编辑删除、路由 |
| `frontend/lib/l10n/app_zh.arb`、`app_en.arb` | 新文字 |
| `openspec/prd.md`、`openspec/arch.md`、`docs/*.md`、`deploy/README.md` | 见 tasks.md 第 9 节 |

## 前端线框

### [F1] 插件列表页

```text
┌──────────────────────────────────────┐
│ ←  插件                     [＋新建] │ ← 1 canCreate 时才有
├──────────────────────────────────────┤
│ [新] 每日AI新闻               已安装 │
│ [讲] 表达力 12 周  方案         安装 │
│ [水] 喝水记录    我建的       已安装 │ ← 2 mine
│ [?]  读不出来的插件  需要修改 已安装 │ ← 3 needsFix
└──────────────────────────────────────┘
```

### [F2] 表单：基本信息（第 1 步）

```text
┌──────────────────────────────────────┐
│ ←  新建插件            ▓▓░░░░░ 2/7   │
│ 名字      [喝水记录          ] 4/12  │
│ 图标上的字 [水]                      │
│ 颜色      ● ● ● ● ● ● ● ●            │
│ 一句话简介 [每天记一记喝了几杯水] 10/30│
│ ─────────── 做出来的样子 ─────────── │
│ [水] 喝水记录                        │
│      每天记一记喝了几杯水            │
│            [上一步]   [下一步]       │
└──────────────────────────────────────┘
```

### [F3] 表单：秘书的本事（第 3 步）

```text
┌──────────────────────────────────────┐
│ 秘书的本事（最多 3 项）               │
│ ┌ 1 ─────────────────────────────┐   │
│ │ 做法  ◉记一条 ○看最近 ○让模型写 ○建议任务│
│ │ 什么时候用 [用户说喝了水时    ] 7/60│
│ └────────────────────────────────┘   │
│ [＋ 再加一项]                         │
│ ─────────── 做出来的样子 ─────────── │
│ 你可以对秘书说："刚喝了两杯水"        │
└──────────────────────────────────────┘
```

### [F4] 表单：预览并保存（第 7 步）

```text
┌──────────────────────────────────────┐
│ [详情页] [插件页] [每日卡片] [聊天里] │ ← 后端生成的预览
│ 它会：                               │
│ · 用户说喝了水时：记一条记录          │
│ · 每天第一次打开 App 时出一张卡片     │
│ 它碰不到：你的任务和聊天记录          │
│ 数据存在哪：你在这个插件里记下的内容…  │
│            [上一步]   [保存]          │
└──────────────────────────────────────┘
```

### [F5] 自建插件的详情页

```text
┌──────────────────────────────────────┐
│ [水] 喝水记录                        │
│      每天记一记喝了几杯水  我建的     │
│ （它会 / 它碰不到 / 数据存在哪）       │
│ [打开]  [编辑]  [卸载]                │
│ [删除]                                │ ← 内联确认："删除后，这个插件和它记下的内容都会删除"
└──────────────────────────────────────┘
```

## Risks / Trade-offs

- **改动面大的是"查找改成异步"**：十几处调用都要 `await`。风险是漏改或改出时序问题。缓解：签名和现在一一对应，原有测试全部保留并通过；新增"官方插件 + 自建插件"的接口测试覆盖每个调用点。
- **每次聊天多一次读库**：最多 20 行，按请求缓存，开销可以忽略。
- **作者提示词写得差**：只影响自己，这一步可以接受；单独运行保证它碰不到工具和任务。
- **模型写的每日卡片每天约扣 1 点**：详情页写明"按用量扣点"；用户觉得贵可以改成内容池。
- **编辑规则**：有记录后不能删字段、不能改类型，用户可能想"重来"——可以删插件重建，界面在报错里说明。
- **表单是前端最大的一块**：七步、几种新控件。缓解：步骤写法沿用引导页，预览复用现有的积木渲染，不新增依赖。

## Migration Plan

1. 合并后流水线自动执行迁移（三张新表，`CREATE TABLE IF NOT EXISTS`），旧功能不受影响。
2. 开发者在线上配置加 `user_plugins.allowed_user_ids`（先只填自己），按 `deploy/README.md` 上传配置；不填时谁都不能新建，等于功能关闭。
3. 回退：清空白名单即可停止新建；已建的插件可以由用户删除，表留着不影响其他功能。

## Open Questions

- **隐私政策**：记录本里可能有热量、睡眠、体重这类健康信息。白名单阶段只有开发者和几位试用者，不改协议；开给所有人之前，隐私政策要写明"你在自建插件里记下的内容存在你的账号里、注销时删除"，是否需要单独提示，届时按大白话和开发者确认。
- **官方插件迁到记录本**：每日AI新闻、飞书笔记各自的表要不要迁到 `plugin_records`，留到做到点提醒那一步再定。
- **每日卡片的"随机"**：按日期和编号算出来的"随机"在连续几天可能重复同一条，若用户在意，以后改成"不重复地轮完再洗牌"。
