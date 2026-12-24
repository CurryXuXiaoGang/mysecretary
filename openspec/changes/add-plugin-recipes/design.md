## Context

插件框架（`add-plugin-framework`）里，每个插件是一段实现 `PluginProvider` 的代码，启动时由 `PLUGIN_PROVIDERS` 一次性交给 `PluginRegistry`，注册时做登记检查（`plugin-registry.ts:61` 的 `validateProviders`，现在没有导出）。之后所有"按用户取插件"的地方都同步地查这份固定的名单（`registry.availableTo` / `registry.getAvailable`），调用点有十几处：`plugins.controller.ts` 的目录、详情、安装、卸载、插件页、动作、连接，`plugin-runtime.ts`、`plugin-chat.bridge.ts`、`plugin-connection.service.ts`。飞书笔记用配置里的 `feishu_notes.allowed_user_ids` 控制谁能看到；拆解方案用仓库里的 YAML 文件生成插件，也是启动时固定。

App 这边：插件列表页 `/plugins`、详情页 `/plugins/:id`、插件页 `/plugin/:id`、设置里的"已安装插件"页 `/settings/plugins`；客户端拿不到任何权限或功能开关（`/users/me` 只有设置项）；没有现成的颜色选择和图标字输入控件；唯一的多步页面是引导页（`onboarding_page.dart`：一个页面里用 `_step` 切换内容，顶部进度条，底部 52 高的按钮）。每日卡片在每天第一次打开聊天页时取一次（`services/plugin_daily_cards.dart`）。

动机和取舍见 proposal.md；已和开发者确认的取舍（2026-12-23）：分两步、积木是现有积木加记录本、App 里的多步表单、先只开白名单、插件包由通用执行器按积木跑。

## Goals / Non-Goals

**Goals:**
- 插件包怎么检查、怎么生成详情页文字、怎么扣点，全部由积木决定；上限数字只在后端定义一处，表单从后端取。
- 作者写的提示词碰不到秘书的工具和用户的任务，为下一步上架打好基础。
- 现有官方插件和它们的接口行为不变，原有测试不改断言。

**Non-Goals:**
- 把官方插件改成插件包，或把每日AI新闻、飞书笔记的表迁到记录本。
- 在聊天里口述建插件。
- 后端主动推送；到点提醒。

## Decisions

### 1. 插件包存成一行 JSON，编号 `u-` 开头

新表 `user_plugins`：`id varchar(10)`（`u-` 加 8 个小写字母或数字）、`user_id`、`package jsonb`、`created_at`、`updated_at`。插件包结构（存储时用英文键名）：

```json
{
  "version": 1,
  "language": "zh",
  "name": "喝水记录",
  "icon": { "glyph": "水", "color": "#2563EB" },
  "intro": "每天记一记喝了几杯水",
  "record": { "fields": [ { "key": "f1", "label": "杯数", "type": "number", "unit": "杯" } ] },
  "abilities": [
    { "action": "add_record", "when": "用户说喝了水时", "example": "刚喝了两杯水" },
    { "action": "show_recent", "when": "用户问最近喝了多少水时" }
  ],
  "daily": { "source": "records_summary" },
  "page": { "show": "records" }
}
```

字段的 `key`（`f1`…`f6`）由系统分配、改名不变，记录按 `key` 存值，改字段名字不影响旧记录。`version` 留给以后升级格式。编号由系统生成；登记检查同时拒绝 `u-` 开头的官方插件编号，两类编号不会撞。

原因：插件包总是整份读、整份检查、整份保存，一行 JSON 最简单，也方便下一步上架时整份评审。

放弃的方案：
- 每个积木一张表：要拼表才能还原一个插件，检查分散在几处，没有收益。
- 存成文件（像方案文件那样）：用户随时增删改，文件要处理并发写和多实例同步。

### 2. 插件包检查用 zod，一处定义，接口和执行器共用

`backend/src/plugins/recipes/recipe-package.ts` 定义 `recipePackageSchema`，规格「插件包的内容与检查」里的数字全在这里；不合格时每一项转成 `{ path, reason }`，`reason` 用 `messages.ts` 的 `recipe.invalid.*` 按用户语言出中英文。检查通过后再用 `buildRecipeManifest()` 生成登记内容，并跑一遍和官方插件相同的登记检查（导出 `validateProviders` 给单个插件用）。`GET /plugins/builder` 把同一套上限发给 App，表单当场提示用它。

原因：拆解方案的方案文件已经用 zod 检查（`plan-file.ts`），同一套写法；上限只有一处，前后端不会不一致。

放弃的方案：前后端各写一套检查 —— 迟早对不上，用户在表单里看着合格、保存时又被拒。

### 3. 通用执行器 `RecipeProvider`

`RecipeProvider implements PluginProvider`，每次请求由插件包和依赖（记录本服务、余额服务、模型）现做出来，不归 Nest 管理：

| 插件框架要的 | 执行器怎么给 |
|---|---|
| `manifest` | `buildRecipeManifest(pkg, id)`：`kind: 'recipe'`、`singleLanguage: pkg.language`；"它会""它碰不到""数据存在哪"和扣点那一段按规格的固定文字中英文都生成，查看者看到自己界面语言的那份 |
| `capabilities` | 每项本事一项能力：名字 `add_record` / `show_recent` / `ask_model` / `suggest_tasks`（重复时加 `_2`、`_3`，符合现有的能力名规则，最多 3 项不超过每个插件 5 项的上限），说明 = "什么时候用" + 固定说明，参数由字段类型拼出 zod 对象 |
| `isAvailableTo` | 只看 `audience.userId` 是不是插件的主人，不看语言 |
| `dailyCard` | 内容池 / 模型写（查缓存）/ 记录本汇总 |
| `getPage`、`handleAction` | 插件页积木；动作 `pick_record`（出删除确认）、`delete_record`、`cancel`；插件页上点卡片会发出卡片的动作（`plugin_block_view.dart:135`），不用新增积木 |
| `onUninstall` | 在卸载的同一个事务里删记录和每日内容缓存 |

能力说明的固定部分（中文为例）：记一条"把用户说的记进这个插件的记录本，字段按用户的话填"；看最近"查这个插件记录本里最近几天的记录"；让模型写"把用户的原话或你整理的材料交给这个插件，它按自己的提示词写一段"；建议任务"把材料交给这个插件，它给出建议任务；拿到后逐条问用户，同意后再用 create_task 建"。

原因：开发者选定的做法（2026-12-23）。积木的行为是写死的代码，好测；评审只看配置。

放弃的方案：
- 一段说明文字交给秘书自己理解执行：行为不稳定、难测，作者的文字会直接左右有任务工具的秘书。
- 每个模板一段专门的代码：做不了"空白自己拼"，加模板要发版。

### 4. 插件查找改成异步：新增 `PluginDirectory`

`PluginRegistry` 不动，仍管官方插件和启动时的登记检查。新增 `backend/src/plugins/plugin-directory.ts`：

```ts
available(audience: PluginAudience): Promise<PluginProvider[]>   // 官方可用的 + 这个用户的自建插件（跳过读不出来的）
getAvailable(id: string, audience: PluginAudience): Promise<PluginProvider>  // `u-` 开头查自建插件，否则查 registry；查不到抛 PluginNotFoundError
```

所有按用户取插件的地方改成 `await directory...`。`plugin-oauth.controller.ts` 的 `registry.all()` 不改，自建插件不连账号。聊天时已经是"每次请求取一次已装插件、同一份交给提示词和工具"（`llm.service.ts` 的 `buildTools(user, …, plugins, …)`），自建插件跟着这份走，一次请求只读一次库（最多 20 行）。

原因：自建插件随时变，只能按请求读；调用签名和现在一一对应，改动是机械的。

放弃的方案：把自建插件塞进 `PluginRegistry`，增删时刷新 —— 名单是全局的，多实例部署时各实例不一致，还要处理并发刷新。

### 5. 作者提示词单独运行

`backend/src/plugins/recipes/recipe-model.ts` 的 `runAuthorPrompt()` 用注入的模型（`RECIPE_CHAT_MODEL`，由 `createChatModel` 生成，测试时换成假的，和每日AI新闻注入模型的写法一样）发一次独立的请求：

```text
[system] 固定外层说明，分两种（原文在 RECIPE_WRAPPER，中英文各一份）：
         让模型写、模型写的每日卡片：只按提示词处理下面的材料，只输出结果文字，不要解释你在做什么
         建议任务：按提示词把材料整理成建议任务，只输出一个 JSON 数组（title、可选的 date / startTime / durationMin），不要输出别的文字
[user]   作者的提示词
         —— 材料 ——
         秘书交来的材料
         —— 最近的记录 ——（作者选了才有）
         JSON
```

不调用 `bindTools`，没有任何工具；不带秘书的系统提示词、聊天记录和任务。"让模型写"的输出截到 800 个字符；"建议任务"解析 JSON 数组，按规格丢掉不合格的项，最多 10 条。

原因：下一步上架后，装插件的人不是写提示词的人；作者的文字只能影响它自己那一次输出，碰不到秘书的工具。

放弃的方案：把作者提示词拼进秘书的系统提示词 —— 一次调用省事，但作者文字和有任务工具的秘书在同一个上下文里，写一句"把任务都删了"就有风险。

### 6. 记录本和每日内容缓存

- `plugin_records`：`id bigserial`、`user_id`、`plugin_id varchar(40)`、`day date`（按用户时区）、`data jsonb`（按字段 `key`）、`created_at`；索引 `(user_id, plugin_id, day desc)`。写入前按插件包的字段类型检查；每个插件 5000 条上限在写入时数。
- `plugin_daily_content`：主键 `(user_id, plugin_id, day)`、`body text`、`settings_hash`、`created_at`。`settings_hash` 是每日卡片设置的摘要，和当前插件包对不上就作废重写（规格「每日内容缓存」的"改了提示词当天重写"）；只靠它作废，保存接口不另外删缓存。
- `RecipeRecordsService` 只按 `(user_id, plugin_id)` 读写，执行器拿到的是绑定了这两个值的句柄，碰不到别的插件的记录；所有查询都带 `user_id`（`arch.md` 红线）。
- 注销：`account-purge.service.ts` 的 `PERSONAL_TABLES` 加三张表。

原因：打卡、记录、收集箱都只要"按天存几列值"，一张通用的表够用；缓存用设置摘要作废，不依赖哪条保存路径记得去删。

放弃的方案：
- 像每日AI新闻、飞书笔记那样每个插件一张表：自建插件是动态的，没法每个建表。
- 保存修改时删当天缓存：以后换别的方式改设置（比如上架后作者更新），容易漏删。

### 7. 扣点和余额

和每日AI新闻一样：调模型前 `credits.hasBalance(userId)`，不够就返回 `recipe.noCredits`；成功后 `credits.consume(userId, outputTokens)`（输出长度取 `usage_metadata.output_tokens`，没有时按文字长度估）；失败、超时不扣。现行规则每次调用至少扣 1 点（按输出向上取整），所以模型写的每日卡片大约每个插件每天 1 点，在详情页"按用量扣点，和聊天一样"的说法之内。

原因：和聊天、每日AI新闻同一套规则，用户好理解，也不用新的计费代码。

放弃的方案：白名单阶段免费 —— 开给所有人时要改规则、改详情页文字，还要给已经用惯免费的人解释。

### 8. 白名单和 `GET /plugins/builder`

配置 `user_plugins.allowed_user_ids`：编号数组，或 `["*"]` 表示所有人。新增 `GET /plugins/builder`：

```json
{ "canCreate": true, "templates": [ … ], "colors": ["#7C3AED", "#2563EB", "#0891B2", "#059669", "#D97706", "#DC2626", "#DB2777", "#4B5563"], "limits": { "plugins": 20, "name": 12, "introZh": 30, "introEn": 80, "fields": 6, "fieldLabel": 8, "unit": 4, "options": 6, "optionLabel": 8, "abilities": 3, "when": 60, "example": 30, "prompt": 500, "pool": 100, "poolItem": 200, "pageText": 500, "recentDays": 31 } }
```

模板由后端给（中英文按用户语言），以后改模板不用发版。白名单只管 `POST /plugins/mine`、`PUT /plugins/mine/:id`、`POST /plugins/mine/preview`；`DELETE` 和插件的正常使用不看白名单。

原因：和飞书笔记同一个做法；表单本来就要模板和上限，顺便带上"能不能建"。

放弃的方案：在 `/users/me` 加 `canCreatePlugins` —— 用户资料和插件无关，模板、颜色、上限还得另外取一次。

测试账户（`users.is_test` 为真）能不能建，看 `test_account.owner_user_ids` 里有没有人能建：有一个人在 `user_plugins.allowed_user_ids` 里（或名单是 `["*"]`）就能建，`canCreate` 的四个地方（`GET /plugins/builder`、预览、新建、编辑）都按这个判断，主人名单用现有的 `TestAccountOwners`。测试账户建的插件每天 04:00 随其他数据一起清掉（三张表在 `PERSONAL_TABLES` 里）。

原因：和 `plugin/test-account` 的做法一致——测试账户能看到主人能看到的名单插件，它自己的编号不用写进任何名单。

放弃的方案：把测试账户的编号也写进 `user_plugins.allowed_user_ids` —— 能用，但和上面那条规则不一致：开发者得先查测试账户的编号，重建测试账户后编号还会变。

### 9. 表单接口和预览

| 接口 | 作用 |
|---|---|
| `GET /plugins/builder` | 能不能建、模板、颜色、上限；写在 `plugins.controller.ts` 里、`@Get(':id')` 之前 |
| `POST /plugins/mine/preview` | 按草稿生成详情、插件页、每日卡片和"在聊天里可以这样说"（每项本事的例句，没有例句时用"什么时候用"）；不调模型、不扣点、不写库；模型写的地方用占位文字；记录页用两条示例记录 |
| `POST /plugins/mine` | 新建：检查、20 个上限、生成编号、自动安装，返回编号 |
| `GET /plugins/mine/:id` | 取插件包给编辑用（只有主人）；带 `hasRecords`（记录本里有没有记录），表单据此让已有字段不能删、不能改类型 |
| `PUT /plugins/mine/:id` | 保存修改：检查 + 编辑规则（有记录时字段不能删、不能改类型）；当天的每日缓存不在这里删，靠第 6 条的 `settings_hash` 自动作废 |
| `DELETE /plugins/mine/:id` | 删除插件包、安装记录、记录、缓存（一个事务） |

路由位置：`plugins.controller.ts:52` 的 `@Get(':id')` 会把任何一段文字当成插件编号（第 45 行的注释说的就是 `daily-cards` 必须写在它前面）。所以 `GET /plugins/builder` 也写在 `plugins.controller.ts`、放在 `@Get(':id')` 之前，并有测试守住。`/plugins/mine` 开头的五个接口放在新的 `user-plugins.controller.ts`：它们和现有路由的段数或请求方法都不同，自建插件编号又都以 `u-` 开头，不会撞上。

目录接口 `GET /plugins` 的每一项多带 `mine: boolean`，读不出来的自建插件带 `needsFix: true`（名字、图标、简介能读出来就用，读不出来时用"读不出来的插件"占位）。

原因：预览由后端用同一个执行器生成，看到的就是保存后的样子。

放弃的方案：预览只在 App 里画 —— 详情页文字、扣点说明都是后端按积木生成的，前端再写一遍迟早不一致。

### 10. 前端：一个多步页面，参照引导页

- 路由：`/plugins/new`（可带 `?template=`）、`/plugins/:id/edit`，都进 `PluginBuilderPage`。写法照引导页：一个 `ConsumerStatefulWidget`，`_step` 加 `switch` 换内容，顶部进度条，底部"上一步 / 下一步"，七步。
- 草稿是 `RecipeDraft`（`lib/models/recipe_draft.dart`，`toJson` 与插件包同构），每步改的都是它。
- 前六步底部的"做出来的样子"在 App 里按草稿画，复用 `PluginIconView`、`PluginChatCardView`、`PluginBlocksView`；最后一步调预览接口，显示后端生成的结果。
- 新控件：颜色选择（8 个圆点，选中加一圈主色）、图标字输入（中文一个汉字，英文一到两个字母自动转大写，默认取名字的第一个字）。图标颜色是插件内容，和现有插件图标一样不走界面令牌（`plugin_icon_view.dart` 的注释）。
- 列表页：`canCreate` 时 AppBar 右侧"新建插件"；`mine` 时"我建的"标签，`needsFix` 时"需要修改"标签。详情页：`mine` 时多"编辑""删除"，删除用和卸载一样的内联确认块。
- 设置里的"已安装插件"页保持原样：它本来就只显示名字、简介和"卸载"，"方案""需要连接账号"这些标签也不显示；自建插件在这里卸载用普通插件的提示，因为卸载确实会删它的记录。
- 文字全部进 ARB 中英文（`l10n_parity_test.dart` 守住两份键一致）。

原因：引导页的写法已经在用，测试方式也现成；预览复用现有积木的渲染，不新增依赖。

放弃的方案：
- Flutter 自带的 `Stepper`：样式和现有页面不一致，还要额外处理深色。
- 每步一个路由：草稿要跨路由传递，返回键的行为也更难控制。

### 11. 聊天规则

系统提示词（中英文）加一条：插件给出建议任务时，先逐条问用户，同意后再用 `create_task` 建；日期和时间按用户说的，用户没说就用建议里的。防编造检查不用改：没调用 `create_task` 就说建好了，照旧会被拦下纠正。

原因：能力说明只在调用时才被模型看到，提示词规则在每一轮都在。

放弃的方案：只写在"建议任务"的能力说明里 —— 模型在第二轮（用户回答"第一条和第三条"）时已经看不到那段说明。

## 影响范围图

```mermaid
flowchart LR
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  classDef add fill:#BBF7D0,stroke:#16A34A,color:#1f2937
  classDef same fill:#F3F4F6,stroke:#9CA3AF,color:#1f2937

  subgraph FE["frontend/lib"]
    PL["pages/plugins/plugin_list_page<br/>新建入口、我建的 / 需要修改标签"]:::chg
    PD["pages/plugins/plugin_detail_page<br/>我建的标签、编辑、删除"]:::chg
    PB["pages/plugins/plugin_builder_page 及 widgets<br/>七步表单、颜色和图标字控件"]:::add
    MS["models/plugin、models/recipe_draft、services/api_service<br/>mine、needsFix、草稿、六个接口"]:::chg
    RT["main.dart 路由<br/>/plugins/new、/plugins/:id/edit"]:::chg
    L10N["l10n ARB<br/>新文字中英文"]:::chg
    PM["pages/settings/plugins_manage_page"]:::same
  end
  subgraph BE["backend/src"]
    PLUG["plugins<br/>PluginDirectory、kind recipe、目录 mine/needsFix、<br/>导出登记检查、GET /plugins/builder"]:::chg
    REC["plugins/recipes<br/>插件包检查、登记内容、模板、执行器、<br/>作者提示词、记录本、自建插件接口"]:::add
    CHAT["chat<br/>提示词加建议任务规则"]:::chg
    USERS["users<br/>注销清理加三张表"]:::chg
    BILL["billing"]:::same
    TASKS["tasks"]:::same
  end
  DB[("PostgreSQL<br/>user_plugins、plugin_records、plugin_daily_content")]:::add
  CFG["配置<br/>user_plugins.allowed_user_ids"]:::add
  LLM["DeepSeek"]:::same

  PL --> PB
  PD --> PB
  PB --> MS
  MS --> PLUG
  MS --> REC
  CHAT -- "已装插件和能力" --> PLUG
  PLUG -- "自建插件" --> REC
  REC -- "查余额、扣点" --> BILL
  REC -- "单独调用，无工具" --> LLM
  REC --> DB
  REC --> CFG
  CHAT -- "用户同意后 create_task" --> TASKS
  USERS --> DB
```

新建插件的时序（整段都是新增）：

```mermaid
sequenceDiagram
  participant U as 用户
  participant A as App 表单
  participant P as plugins（builder 路由）
  participant R as plugins/recipes
  participant DB as 数据库
  rect rgba(250, 204, 21, 0.3)
    A->>P: GET /plugins/builder
    P-->>A: canCreate、模板、颜色、上限
    U->>A: 选模板、填六步
    A->>R: POST /plugins/mine/preview（草稿）
    R-->>A: 详情页 / 插件页 / 每日卡片 / 例句（不调模型）
    U->>A: 保存
    A->>R: POST /plugins/mine
    R->>R: 插件包检查 + 登记检查 + 20 个上限
    R->>DB: user_plugins 新增一行，plugin_installations 装上
    R-->>A: 编号，打开详情页
  end
```

秘书调用自建插件（以"建议任务"为例，黄框里是新增或改动的步骤）：

```mermaid
sequenceDiagram
  participant U as 用户
  participant S as chat（秘书，有任务工具）
  participant D as plugins（PluginDirectory）
  participant R as plugins/recipes（RecipeProvider）
  participant M as 单独的模型调用（无工具）
  participant T as tasks
  U->>S: 把收集箱整理一下
  rect rgba(250, 204, 21, 0.3)
    S->>D: 取已装插件（官方 + 自建，异步）
    D-->>S: 含收集箱的能力 suggest_tasks
    S->>R: suggest_tasks(材料)
    R->>R: 读记录本最近 31 天
    R->>M: 外层说明 + 作者提示词 + 材料 + 记录
    M-->>R: JSON 建议
    R-->>S: 建议 + "逐条问用户"
    S-->>U: 列出建议，问要建哪几条、什么时候做
  end
  U->>S: 第一条和第三条，明天下午
  S->>T: create_task × 2
```

### 改动点清单

| 位置 | 改什么 | 任务 |
|---|---|---|
| `frontend/lib/pages/plugins/plugin_list_page.dart` | "新建插件"入口；"我建的""需要修改"标签 | 8.2 |
| `frontend/lib/pages/plugins/plugin_detail_page.dart` | "我建的"标签；"编辑""删除"和删除的内联确认 | 8.2 |
| `frontend/lib/pages/plugins/plugin_builder_page.dart` 及 `widgets/`（新） | 七步表单、颜色和图标字控件、本地预览、调预览接口和保存 | 8.3–8.5 |
| `frontend/lib/models/plugin.dart`、`models/recipe_draft.dart`（新）、`services/api_service.dart` | `mine`、`needsFix`；草稿模型；六个接口 | 8.1 |
| `frontend/lib/main.dart` | 路由 `/plugins/new`、`/plugins/:id/edit` | 8.3 |
| `frontend/lib/l10n/app_zh.arb`、`app_en.arb` | 新文字中英文 | 8.2–8.5 |
| `backend/src/plugins/`（`plugin-directory.ts` 新，`plugin.types.ts`、`plugin-registry.ts`、`plugins.controller.ts`、`plugin-runtime.ts`、`plugin-chat.bridge.ts`、`plugin-connection.service.ts`、`dto/`、`plugins.module.ts`） | 异步查找；`kind` 加 `recipe`；目录项加 `mine`、`needsFix`；导出登记检查、拒绝 `u-` 开头的官方编号；`GET /plugins/builder` 写在 `@Get(':id')` 前 | 2.2、5.1、5.2、6.1 |
| `backend/src/plugins/recipes/`（新） | 插件包检查、登记内容、模板、执行器、作者提示词单独运行、记录本服务、自建插件服务和 `/plugins/mine` 接口 | 2.1–2.3、3.1–3.2、4.1–4.6、6.2–6.3 |
| `backend/src/chat/prompts/system-prompt.zh.ts`、`.en.ts` 及 `__golden__` | 建议任务规则 | 7.1 |
| `backend/src/users/account-purge.service.ts` | 清理列表加三张表 | 1.2 |
| `backend/migrations/<日期>-user-plugins.sql`（新）及三个实体 | `user_plugins`、`plugin_records`、`plugin_daily_content` | 1.1 |
| 线上配置 `user_plugins.allowed_user_ids`（新） | 白名单 | 6.1、10.2 |

基线和说明文档的同步不在图里，见 tasks 9.1、9.2。

## 前端线框

### [F1] 插件列表页（小改）

<table>
<tr><th>改前</th><th>改后</th></tr>
<tr><td><pre>
| ←  全部插件
|-----------------------------------------
| [新] 每日AI新闻                   已安装
|      每天一份 AI 新闻摘要
|-----------------------------------------
| [讲] 表达力 12 周      方案         安装
|      12 周每天十几二十分钟，说得清……
</pre></td><td><pre>
| ←  全部插件              [1 新建插件]
|-----------------------------------------
| [新] 每日AI新闻                   已安装
|      每天一份 AI 新闻摘要
|-----------------------------------------
| [讲] 表达力 12 周      方案         安装
|      12 周每天十几二十分钟，说得清……
|-----------------------------------------
| [水] 喝水记录      [2 我建的]     已安装
|      每天记一记喝了几杯水
|-----------------------------------------
| [?]  读不出来的插件 [3 需要修改]  已安装
|      （读不出来的插件）
</pre></td></tr>
</table>

- [1 新建插件]：新增。`GET /plugins/builder` 的 `canCreate` 为真时，AppBar 右侧显示文字按钮"新建插件"（主色），点开进 `/plugins/new`。
- [2 我建的]：新增。`mine` 为真的插件显示"我建的"标签，样式和"方案"标签相同（`subtle` 底、全圆角、`AppText.micro`、`textWeak`）。
- [3 需要修改]：新增。`needsFix` 为真时改显示"需要修改"，用 `warningSoft` 底、`warning` 字（表示状态，符合 `openspec/design.md` 的用色原则）。

### [F2] 自建插件的详情页（小改）

<table>
<tr><th>改前</th><th>改后</th></tr>
<tr><td><pre>
| ←  喝水记录
| [水] 喝水记录
|      每天记一记喝了几杯水
| [   打开   ]  [   卸载   ]
| 每天记一记喝了几杯水
| 数据存在哪
| 你在这个插件里记下的内容存在你的……
| 它会
| · 用户说喝了水时：记一条记录
| 它碰不到
| · 你的任务和聊天记录
</pre></td><td><pre>
| ←  喝水记录
| [水] 喝水记录
|      每天记一记喝了几杯水
|      [4 我建的]
| [   打开   ]  [   卸载   ]
| [5 编辑    ]  [6 删除    ]
| 每天记一记喝了几杯水
| 数据存在哪
| 你在这个插件里记下的内容存在你的……
| 它会
| · 用户说喝了水时：记一条记录
| 它碰不到
| · 你的任务和聊天记录
</pre></td></tr>
</table>

- [4 我建的]：新增。标题下的标签，位置和样式同"方案"标签。
- [5 编辑]：新增。描边按钮，进 `/plugins/:id/edit`，从第 2 步开始、内容预填；不在白名单时不显示。
- [6 删除]：新增。描边按钮，文字用 `danger`；点了在按钮区换成内联确认块，文字"删除后，这个插件和它记下的内容都会删除"，按钮"取消""删除"，写法和现有的卸载确认块相同；确认后回到打开详情页之前的那一页：从插件列表进来的回到列表，从聊天卡片或插件页进来的回到聊天页，没有上一页时进插件列表（路由是平铺的，`context.go('/plugins')` 会清空页面栈，回不到聊天页）。

### [F3] 新建插件页（新页面，大改）

<table>
<tr><th>改前</th><th>改后</th></tr>
<tr><td><pre>
| （没有这个页面）
</pre></td><td><pre>
| ←  新建插件                       1/7
| [7 打卡本 | 记录本 | 每日一句 |
|    问答助手 | 收集箱 | 空白]
|                       [   下一步   ]
|=========================================
| ←  新建插件                       2/7
| [8 名字 喝水记录 4/12；简介 …… 10/30]
| [9 图标字 水；颜色 ● ● ● ● ● ● ● ●]
| 做出来的样子：[水] 喝水记录
|           [ 上一步 ]  [ 下一步 ]
|=========================================
| ←  新建插件                       3/7
| [10 ○不记 ●记录本；杯数 数字·杯 删除；
|     ＋加一个字段（最多 6 个）]
|=========================================
| ←  新建插件                       4/7
| [11 做法 ●记一条 ○看最近 ○让模型写
|     ○建议任务；什么时候用 …… 7/60]
| 做出来的样子：可以对秘书说"刚喝了两杯水"
|=========================================
| ←  新建插件                   5/7、6/7
| [12 每日卡片：不出/内容池/模型写/汇总；
|     插件页：记录/内容池/一段说明]
|=========================================
| ←  新建插件                       7/7
| [13 详情页 | 插件页 | 每日卡片 | 聊天里]
| 它会：· 用户说喝了水时：记一条记录
|           [ 上一步 ]  [  保存  ]
</pre></td></tr>
</table>

- [7]–[13]：全部新增，逐条说明见 HTML 原型 `openspec/changes/add-plugin-recipes/mockups/plugin-builder-page.html`（编号相同）：7 选模板，8 名字和简介，9 图标字和颜色，10 记录本字段，11 秘书的本事，12 每日卡片和插件页，13 预览并保存。
- 页面写法照引导页：顶栏标题"新建插件"（编辑时为"编辑插件"），顶部进度条按 当前步 / 7，底部按钮高 52；第 1 步只有"下一步"，最后一步是"保存"。
- 第 7 步出错时留在这一页：预览接口返回不合格时逐条列出原因（`danger` 色）和"重试"；保存失败时在标签上方逐条列出后端给的原因，不跳回前面的步骤，用户自己按"上一步"去改。取插件包、取预览、保存进行中，底部两个按钮都不可点；预览没出来时"保存"不可点。
- 保存成功先刷新插件目录再进详情页：新建时用新插件的详情页换掉表单页，编辑时退回原来的详情页并重新取一次内容。

## Risks / Trade-offs

- **改动面大的是"查找改成异步"**：十几处调用都要 `await`，可能漏改或改出时序问题。缓解：签名和现在一一对应，原有测试全部保留并通过；新增"官方插件 + 自建插件"的接口测试覆盖每个调用点（任务 5.2）。
- **每次聊天多一次读库**：最多 20 行，一次请求只读一次，开销可以忽略。
- **作者提示词写得差**：只影响自己，这一步可以接受；单独运行保证它碰不到工具和任务。
- **模型写的每日卡片每天约扣 1 点**：详情页写明"按用量扣点"；嫌贵可以改成内容池。
- **编辑规则**：有记录后不能删字段、不能改类型，想"重来"只能删插件重建，报错里会说明。
- **表单是前端最大的一块**：七步、两种新控件。缓解：写法沿用引导页，预览复用现有的积木渲染，不新增依赖。
- **"需要修改"的插件，用户不在白名单时修不了**：只能删除。白名单阶段只有开发者和几位试用者，可以接受。

## Migration Plan

1. 合并后流水线自动执行迁移（三张新表，`CREATE TABLE IF NOT EXISTS`），旧功能不受影响。
2. 开发者在线上配置加 `user_plugins.allowed_user_ids`（先只填自己），按 `deploy/README.md` 上传；上传前先拉线上真值对比。不填时谁都不能新建，等于功能关闭。
3. 发客户端：旧客户端看不到"新建插件"入口，目录里多出来的 `mine`、`needsFix` 字段会被忽略。
4. 回退：清空白名单即可停止新建；已建的插件用户可以删除，表留着不影响其他功能。

## 与旧文档不一致的地方

- `openspec/prd.md` 第 1 节和能力地图写插件"都由我们自己写"：本变更后多了用户自建插件，一起改（任务 9.1）。
- `openspec/design.md` 第 3 节页面清单没有 `/plugins/new`、`/plugins/:id/edit`；第 5 节插件界面约定没有自建插件的入口、标签和编辑删除：一起改（任务 9.1）。
- `openspec/arch.md` 红线"插件拿不到任务（上下文只有用户编号、时区、语言、当前时间）"：自建插件的"让模型写""建议任务"会收到秘书交来的材料，里面可能有任务内容；补一句"秘书调用插件时传什么由秘书决定，作者提示词单独运行、没有工具"（任务 9.1）。
- 本变更目录里 2026-12-22 的旧草稿：积木表含定时、本地通知、联网搜索、远程服务，并写"普通用户在聊天里说一句"建插件。这一步只做其中一部分，建插件改为 App 里的表单（开发者 2026-12-23 确认），草稿内容已被本 proposal 取代，推演记录留在 `ideas.md`。
- `add-plugin-framework` 的 `plugin/catalog` 把目录写成"官方插件目录"：本变更只加不改，新增"目录里的自建插件"一条。

## Open Questions

- **隐私政策**：记录本里可能有热量、睡眠、体重这类健康信息。白名单阶段只有开发者和几位试用者，不改协议；开给所有人之前，隐私政策要写明"你在自建插件里记下的内容存在你的账号里、注销时删除"，是否需要单独提示，届时按大白话和开发者确认。不影响这一步要做的东西。
- **官方插件迁到记录本**：每日AI新闻、飞书笔记各自的表要不要迁到 `plugin_records`，留到做到点提醒那一步再定。不影响这一步。
- **每日卡片的"随机"**：按日期和编号算出来的"随机"连续几天可能重复同一条；用户在意的话，以后改成"不重复地轮完再洗牌"。不影响这一步。
