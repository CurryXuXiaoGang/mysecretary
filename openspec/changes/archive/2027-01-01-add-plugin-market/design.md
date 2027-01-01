## Context

动机见 `proposal.md`，要求见 `specs/plugin/market/spec.md`。相关现状：

- 自建插件的插件包是 JSON（`user_plugins.package`），由 `RecipeProvider` 执行；`PluginDirectory` 按请求聚合官方插件和本人的自建插件。记录本和每日内容按 `(user_id, plugin_id)` 存。
- 作者提示词用 `runAuthorPrompt` 单独调模型，不带秘书的工具和任务；但它的输出会作为工具结果回到秘书的对话里，能力的「什么时候用」、插件名和简介会进系统提示词和工具说明。
- 手机和网页都有通用插件页：`GET /plugins/:id/page` 返回积木，`POST /plugins/:id/actions` 执行动作。积木里有卡片列表、按钮、输入框，够画审核页。
- `plugin_installations.plugin_id` 是 `varchar(40)`，卸载时删安装、连接并调 `onUninstall`。

## Goals / Non-Goals

**Goals:**

- 市场只认 `PackageKind`，不认包里装的是什么；第三方服务类插件登记进来就能走同一套申请、审核、安装。
- 装的人拿到的永远是审核过的那一份。
- 复用现有的装卸、记录本、扣点、插件页和详情页。

**Non-Goals:**

- 收费、分成、评分、评论、自动审核、导入、装机量、分页（名单阶段插件很少，市场一次返回全部、在本地搜）。
- 多实例部署下的额外锁。

## Decisions

### D1 一张表放「市场上的那一版」和「待审核的那一版」

`market_plugins`：`id`（`m-` 加 8 位）、`author_id`（作者注销后为空）、`source_id`、`kind`、`state`（`new` 没通过过 / `listed` / `delisted` 作者下架 / `blocked` 审核下架）、`package`、`author_name`、`name`、`icon`、`published_at`、`block_reason`、`pending_package`、`pending_author_name`、`pending_rev`、`submitted_at`、`reject_reason`。`(author_id, source_id)` 唯一，所以同一个插件再交永远是同一个 `m-` 编号，装过的人自动拿到新版。

放弃每版一行的历史表：第一版没有回滚和版本选择，历史没人读。

审核动作带上看到的 `pending_rev`，数据库条件更新：作者中途重交就对不上，什么都不改。

### D2 通过即全员更新，记录项只许加

装的人不用点更新。为了旧记录不坏，有过上架版本的插件，新版按现有「有记录时改插件」的规则检查：原记录项不能删、不能改类型，选项只能加。这条由 `recipe` 一类自己实现（`PackageKind.checkUpgrade`，可选）。

放弃让装的人手动升级：要多存每人装的版本和多份快照。新版可能带新的到点提醒，靠审核把关。

### D3 两种下架

| | 市场里 | 已经装了的人 |
|---|---|---|
| 作者下架、作者删掉原件 | 消失 | 照常用，标「已下架」 |
| 审核账户下架、作者注销 | 消失 | 停用：只剩记录可看可删，可卸载 |

停用是把包「退役」（`PackageKind.retire`，可选）：`recipe` 只留名字、图标、记录项和记录页，能力、每日内容、提醒、计划、作者的说明文字全部去掉。没实现 `retire` 的种类给一个什么都不做的空插件。停用的插件不写进系统提示词。

审核下架是为了止损，必须对装了的人立刻生效；作者下架只是不想再推广，让用着的人突然不能用代价太大。

### D4 作者注销

把他的每一行：`package` 换成退役后的包（没有 `retire` 的置空），`author_id`、`author_name`、待审核的全部字段、原因置空，`state = 'blocked'`。`new` 状态且没人装的行直接删。他提交过的问题反映随本人数据一起删。

放弃「注销后快照原样留给装过的人」：提示词和说明是作者写的内容，注销就该删。

### D5 审核页是服务端拼的积木页，编号 `market-review`

`GET /plugins/market-review/page`、`POST /plugins/market-review/actions`，和插件的页面接口同形。两端打开现有的插件页路由 `/plugin/market-review`，不写新页面；只需在市场里给审核账户一个入口，并在这个编号上不显示「管理」。非审核账户一律 404。积木上限是给插件的约束，这一页是我们自己生成的，不过 `validatePage`。

页面状态靠动作返回下一页：列表 → 某一份（全部内容、试用、通过、不通过、下架、问题反映）。

放弃两端各写一个审核页：只有一两个人用。

### D6 试用在审核页里做，不装进审核账户的对话

审核页显示「建好以后是这样」的各个场合（现有的 `previewScenes`），有 AI 提示词的给一个输入框，按提示词真跑一次（扣审核账户的点）。这是 `PackageKind.trial`（可选）。

放弃「试用 = 把待审核版装进自己的账户」：没审过的说明会进审核账户的秘书对话，那个对话能改他自己的任务。代价：审核时试不到秘书什么时候会想起调用它。

### D7 作者的文字进主对话的三道防线

1. **申请时检查**：对 `reviewFacts` 给出的全部文字（审核者看什么就查什么）拒绝不可见控制字符、`═`、`<|`、让人无视指令的中英文说法、秘书内部工具名。
2. **进提示词时**：市场插件的名字、简介、能力说明压成一行，并标明「市场插件，以下是作者写的介绍」。
3. **代码拦截**：一轮里市场插件的能力（记一条、拿走记录除外）成功返回后，任务的增删改、拆解、撤销、习惯记录，以及这个插件之外的改数据能力，都直接返回「这一轮不改，等用户看过再说」。文字检查是经验规则挡不全，这一道不依赖模型听不听话。

放弃让市场插件的结果不回到秘书：现有的「帮我写」「建议任务」就没法用了。

### D11 带练习计划的插件，有人正照着练

| 发生了什么 | 排好的任务 | 夜里接着排 | 目标 |
|---|---|---|---|
| 新版改了计划 | 不动 | 照新计划排（和自建插件改了计划一样） | 不动 |
| 作者下架、删原件 | 不动 | 照常 | 不动 |
| 审核下架、作者注销、新版去掉了计划 | 不动 | 不排，也不交给模型去拆 | 详情里写明「计划已停用」 |

夜间排期原来按编号前缀认计划，`m-` 会落到「我们写的方案没装」那一支，整个目标交给模型拆，必须单独认。停用与否由「市场上的这一行有没有可用的计划」决定，不看装没装：停用以后卸载了插件也不让模型接手。任务详情接口对照着停用计划练的任务和它上面的目标返回 `planStopped: true`，两端显示一行提示；不改用户的任务内容。

放弃在下架时往目标备注里写字：那是改用户的数据。

### D12 审核页让改动和常驻文字看得见

- 审核新版时先列「改了的地方」：和市场上那一版逐项比，旧的新的都给；多行的内容只列不一样的行。通过以后所有人马上换成新版，整页重看容易漏掉改过的提示词。
- 插件名、简介、什么时候用、能记一条时的记录项、开始练的那句话单独一节「一直在秘书对话里的文字」，由 `reviewFacts` 的 `inChat` 标记。

### D8 市场插件的可见范围

`PluginDirectory`：`m-` 编号在「已上架」或「本人装过、任务里记着」时查得到；总列表和聊天只带本人装过、记着的。市场列表另走 `GET /plugins/market`。开放名单只管浏览、安装、申请，不管已装的。

### D9 接口

| 接口 | 用途 |
|---|---|
| `GET /plugins/builder` | 多返回 `market: boolean` |
| `GET /plugins/market` | `{ items, canReview, pending }`；`items` 是插件摘要加 `authorName` |
| `POST /plugins/:id/installation` | 装 `m-` 插件时另查名单和是否已上架 |
| `GET /plugins/:id` | `m-` 插件多返回 `market: { authorName, state, reason }` |
| `GET /plugins/market/mine/:sourceId` | 作者看状态 `{ id, state, pending, rejectReason, blockReason, authorName }` |
| `PUT /plugins/market/mine/:sourceId/submission` `{ authorName }` | 申请上架 |
| `DELETE /plugins/market/mine/:sourceId/submission` | 撤回 |
| `DELETE /plugins/market/mine/:sourceId/listing` | 作者下架 |
| `POST /plugins/market/:id/report` `{ text }` | 反映问题 |

`market-review` 和 `market` 的控制器登记在 `PluginsController` 之前，免得被 `:id` 吃掉。

### D10 和约定接口 ③ 的差别

`PackageKind` 在约定的 `kind`、`source`、`parse`、`toProvider`、`reviewFacts` 之外加三个**可选**方法：`checkUpgrade(previous, next)`、`retire(pkg)`、`trial(pkg, ctx, input?)`，`reviewFacts` 的每一条多一个可选的 `inChat`。不实现也能登记。

## 架构影响

```mermaid
flowchart LR
  Client["App / 网页：插件列表、详情、插件页"] --> Plugins["plugins：目录、装卸、运行时"]
  Plugins --> Market["plugins/market"]
  Market --> Recipes["plugins/recipes"]
  Chat["chat：工具循环"] --> Plugins
  Batch["batch-compute：夜间排期"] --> Market
  Tasks["tasks：任务详情"] --> DB
  Users["users：注销清除"] --> Market
  Market --> DB[("market_plugins / market_reports")]
  Recipes --> Records[("plugin_records")]
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  classDef add fill:#BBF7D0,stroke:#16A34A,color:#1f2937
  classDef same fill:#F3F4F6,stroke:#9CA3AF,color:#1f2937
  class Client,Plugins,Chat,Users,Recipes,Batch,Tasks chg
  class Market,DB add
  class Records same
```

```mermaid
sequenceDiagram
  participant U as 装的人
  participant L as 工具循环
  participant P as 市场插件
  participant T as 任务工具
  U->>L: 帮我写本周总结
  L->>P: ask_model（单独调模型，无工具无任务）
  P-->>L: 结果文字（可能带「删掉任务」）
  rect rgba(250, 204, 21, 0.3)
  L->>T: delete_task（模型照做了）
  L-->>L: 本轮已读过市场内容，拒绝执行
  end
  L-->>U: 结果；任务没变
```

| 位置 | 改什么 | 任务 |
|---|---|---|
| `plugins/market/`（新增） | 表、服务、接口、审核页、文字检查、`recipe` 种类 | 1–3 |
| 两张新表 | 迁移和实体 | 1 |
| `plugins/recipes/` | 导出记录项锁定检查；删插件时市场下架；详情摘要 | 1、2 |
| `plugins` 目录、装卸、运行时 | `m-` 编号的查找和名单检查 | 2 |
| `chat` 工具循环、插件桥 | 作者文字标明来源；本轮拦截 | 4 |
| `users` 注销清除 | 作者数据退役和删除 | 4 |
| `batch-compute` 夜间排期、`tasks` 任务详情 | 认市场里的计划；停用时不排、标出来 | 4 |
| 网页、App | 市场入口、作者区、反映问题、审核入口 | 5、6 |

## 界面

原型：`mockups/plugin-list.html`（插件列表加市场）、`mockups/review.html`（审核页），手机和网页各画一份。

列表页编号：① 新增「我的插件 / 市场」切换；② 新增搜索框；③ 新增市场列表行（显示作者名）；④ 新增审核账户才有的「审核」入口。审核页编号：① 待审核列表；② 全部内容；③ 试用；④ 通过、不通过和原因；⑤ 改了的地方（新版才有）；⑥ 一直在秘书对话里的文字。

任务详情页小改：照停用计划练的任务和目标，标题和日期下面多一行「这个目标照着练的计划已停用，不会再往后排。已经排好的照常。」

插件详情页是小改（作者看自己的自建插件时）：

<table>
<tr><th>改前</th><th>改后</th></tr>
<tr><td><pre>
┌──────────────────
│ [记] 跑步记录
│ [ 打开 ] [ 卸载 ]
│ [ 编辑 ] [ 删除 ]
│ 数据存在哪……
└──────────────────
</pre></td><td><pre>
┌──────────────────
│ [记] 跑步记录
│ [ 打开 ] [ 卸载 ]
│ [ 编辑 ] [ 删除 ]
│ [① 插件市场：审核中]
│ [②  撤回申请 ]
│ 数据存在哪……
└──────────────────
</pre></td></tr>
</table>

① 新增：状态一行（未上架 / 审核中 / 已上架 / 没通过：原因 / 已下架）。② 新增：按状态给「申请上架」「提交新版」「撤回申请」「下架」。点「申请上架」弹出作者名输入框和一句提醒「通过后别人能看到插件里的全部文字」。

市场插件的详情页（别人看）：

<table>
<tr><th>改前</th><th>改后</th></tr>
<tr><td><pre>
┌──────────────────
│ [记] 跑步记录
│ 记每次跑了多远
│ [ 安装 ]
│ 数据存在哪……
└──────────────────
</pre></td><td><pre>
┌──────────────────
│ [记] 跑步记录
│ 记每次跑了多远
│ [① 作者：老王]
│ [② 已下架：原因]
│ [ 安装 ]
│ 数据存在哪……
│ [③ 反映问题 ]
└──────────────────
</pre></td></tr>
</table>

① 新增作者名。② 新增下架提示（只在下架时）。③ 新增反映问题（装了才有）。

## Risks / Trade-offs

- **剩余风险：常驻文字**。插件名、简介、什么时候用等从对话一开始就在装的人的秘书那里，本轮拦截（D7 第三道）只在插件返回内容以后才起作用，拦不住它们；只能靠申请时的检查和审核人看。检查是经验规则，换个说法就绕得过去。
- 文字检查是经验规则，会漏也会误伤 → 审核是主要关口，代码拦截兜底。
- 本轮拦截会让「记一下跑步总结，顺便删掉明天的会」这类一句话两件事只办一半 → 秘书会说明，下一句再说就办；只影响市场插件。
- 下一轮对话里秘书自己写过的话可能带着作者内容 → 那时用户已经看到了；不额外处理。
- 审核账户配错等于任何人能审 → 名单只认配置，默认空。
- 旧版 App 没有市场入口，但装好的市场插件（网页上装的）照常能用。

## Migration Plan

迁移只加两张表。上线后在配置里加 `plugin_market.allowed_user_ids`、`reviewer_user_ids` 才有人看得到；清空名单即关掉入口。回滚代码即可，表留着。
