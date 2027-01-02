# 数据库设计

PostgreSQL，共 24 张表，由 TypeORM 实体（`backend/src/**/entities/*.entity.ts`）定义，实体是表结构的唯一来源。本页只做概览，字段细节和约束以实体和 `openspec/specs/` 为准。

## 1. 关系图

```mermaid
erDiagram
  users ||--o{ tasks : "拥有"
  tasks ||--o{ tasks : "parent_id 上下级"
  users ||--o{ task_undo_batches : "任务改动批次"
  task_undo_batches ||--o{ task_undo_operations : "改动记录"
  users ||--o{ review_advices : "复盘建议"
  users ||--o{ review_labels : "复盘归类"
  users ||--o{ chat_messages : "拥有"
  users ||--o{ purchase_orders : "下单"
  credit_packages ||--o{ purchase_orders : "package_id 可空"
  users ||--o| user_credits : "余额"
  users ||--o{ credit_transactions : "流水"
  purchase_orders ||--o{ credit_transactions : "related_order_id"
  users ||--o{ batch_compute_logs : "夜间排期记录"
  users ||--o{ calendar_sync_acks : "日历同步记录"
  users ||--o{ user_feedback : "提交反馈"
  users ||--o{ plugin_installations : "已安装插件"
  users ||--o| plugin_ai_news_digests : "每日AI新闻摘要"
  users ||--o{ plugin_connections : "已连接的账号"
  users ||--o{ plugin_oauth_states : "授权中的连接"
  users ||--o| plugin_feishu_notes_targets : "飞书笔记表位置"
  users ||--o{ user_plugins : "自建插件"
  user_plugins ||--o{ plugin_records : "记录本"
  user_plugins ||--o{ plugin_daily_content : "每日卡片缓存"
```

账号、邮箱和密码在登录服务自己的 `curryxu` 库里；本库的 `users` 只是秘书资料，编号来自访问令牌。`user_credits`、`credit_transactions` 的 `user_id` 和 `credit_transactions.related_order_id` 是普通字符串列，没有外键约束；`usage_events`、`usage_daily` 里没有用户编号，和 `users` 没有关联；`user_feedback.user_id`、`task_undo_batches.user_id` 也是没有外键的普通列。`task_undo_operations.batch_id` 外键指向 `task_undo_batches`，批次删除时其中的操作记录级联删除。

## 2. 用户资料

### `users`

| 字段 | 说明 |
|---|---|
| `id` | bigint 主键，取访问令牌里的用户编号，不自增；0 是测试账户 |
| `nickname` | curryxu.com 账号昵称的副本（测试账户的昵称只属于秘书）。建资料时取访问令牌里的昵称（1–20 个字符，允许重名）；2026-12-20 之前注册的账号这一列被迁移清空（为 NULL），由用户自己取 |
| `nickname_rev` | 这份昵称副本对应账号的第几次修改，整数，默认 0；只往大写，旧令牌不会让昵称回退 |
| `assistant_name` | 用户给助手起的名字（1–20 个字符）；NULL 表示用默认名（中文「小白」，英文 `Xiaobai`）。助手提示词和聊天页顶部使用 |
| `avatar_url` | 资料 |
| `assistant_avatar`、`user_avatar` | 选中的预置头像编号（秘书 20 个、用户 12 个，见 `backend/src/users/avatar-ids.ts`），手机和网页同步；NULL 表示没选过 |
| `timezone` | 默认 `Asia/Shanghai`，App 会自动同步；助手按它换算「现在几点」 |
| `language` | 界面、助手回复使用的语言，`zh` 或 `en`，默认 `zh`；账号选过时是账号语言的副本，用户在 App 或网页点选时更新，夜间排期等没有请求的任务读它 |
| `language_rev` | 这份语言副本对应账号的第几次修改，整数，默认 0（账号没选过）；账号的值只在次数更大时写入。测试账户这两列抄自主人 |
| `usage_stats` | 「使用数据统计」开关，默认 true；改成 false 时不再记，并删掉该用户已有的 `usage_events` |
| `sleep_start_time`/`sleep_end_time` | 睡眠时段，默认 23:00–07:00，排期避开 |
| `work_start_time`/`work_end_time` | 工作时段，默认 09:00–18:00，自动任务避开 |
| `morning_greeting_time`、`night_summary_time` | 晨间问候 07:00、晚间总结 21:00 的触发时间 |
| `voice_reply_enabled` | 是否朗读助手回复 |
| `user_prompt_habit` | 助手记住的习惯文本（多行追加），注入系统提示词 |
| `status` | 1 正常、2 已注销（封禁只在登录服务做） |
| `is_test` | 测试账户标记，默认 false；全库至多一行为真（部分唯一索引）；测试账户只存在于秘书，名单内用户带 `X-Test-Account` 头进入 |

## 3. 任务与对话

### `tasks`

年、季、月、周目标和日级任务用同一张表，靠 `parent_id` 自引用串成树。

| 字段 | 说明 |
|---|---|
| `user_id`、`parent_id` | 所属用户、上级任务（日级可为空） |
| `level` | 1 年、5 季、2 月、3 周、4 日（季是后加的，编号顺序不等于大小顺序） |
| `auto_split` | 目标拆不拆（`boolean`，可空）：`false` 不拆，`true` 和空都算拆（空是上线前就有的目标）；日级任务为空 |
| `goal_ids` | 目标行：上级目标（最多一个）。日级任务：另外算在哪些目标里（`bigint[]`，默认空）：「算在哪些目标里」是上级链里最近的目标加上这一列；不建外键，目标删掉后编号悬着，读时按同一用户、是目标来核对，撤销删除后又连上 |
| `dropped_goal_ids` | 从它拆出来、后来被用户去掉了的目标（`bigint[]`，默认空）：只给夜间排期用，不给它在这一天再补 |
| `goal_id` | 旧列，下一版删：写目标时记 `goal_ids` 的第一个，读时并进 `goal_ids` |
| `title`、`description` | 标题、详细描述 |
| `period_start`、`period_end` | 覆盖的起止日期（`date`）；日级两者相同 |
| `start_time`、`end_time`、`estimated_duration_min` | 仅日级使用：当天几点到几点、预计耗时 |
| `status` | 1 未完成、2 已完成、3 已取消、4 没做到（只用于年、季、月、周目标） |
| `outcome_note` | 没做到的原因（`varchar(200)`，可空）；只有状态 4 才有，改成别的状态时清空 |
| `source` | 1 用户聊天创建、2 上级任务拆解、3 系统夜间排期。当前聊天里（包括 `decompose_task`）创建的都写 1，夜间排期写 3；夜间排期只会改过期未完成任务的日期、起止时间和标题，并记一次延期（`source` 不变），以及照练习计划排的目标的最后一天和 `plan_schedule`，不改别的 |
| `source_message_id` | 来自哪条聊天消息 |
| `synced_to_system_calendar`、`last_synced_at` | 是否已写入手机系统日历 |
| `plan_id` | 目标照哪份练习计划排（`varchar(40)`，可空），官方方案或自建插件的编号；日级任务不使用 |
| `plan_start_stage` | 起步阶段序号（`smallint`，可空，从 1 起）；与 `plan_id` 一起记录，日级任务不使用 |
| `plan_started_on` | 计划的第 1 天（`date`，可空，`YYYY-MM-DD`）：第一次练习那天，哪一周属于哪一段从它算起 |
| `plan_practice` | 练习代号（`varchar(40)`，可空）；仅日级任务使用，用来认出这是照计划排的练习：过期不往后挪、不算系统任务 |
| `plan_schedule` | 说好的日子和时间（`jsonb`，可空），只有照计划排的目标有值：`days`（1 是周一）、`byUser`（日子是不是用户自己说的）、`time`、`through`（排到了哪天）、`weeks`（一共几周）、`preview`（照哪条消息里给看过的那份排的） |
| `original_date` | 初定日期（`date`，可空）：日级任务第一次改到更晚日期之前的 `period_start`；没延期过为 NULL，读的时候用 `original_date ?? period_start` |
| `postpone_count` | 延期次数（`smallint`，默认 0）：日级任务改到更晚日期的累计次数，聊天里改的和夜间排期挪的都算；提前不算，年、月、周任务不记 |
| `completed_at` | 完成时间（`timestamptz`，可空）：标记为已完成的时刻；重复标记不变，改回未完成或取消时清空 |

`outcome_note`、`original_date`、`postpone_count`、`completed_at` 的规则写在 `backend/src/tasks/task-history.ts`，聊天修改、勾选和夜间挪动都经过它；撤销时按改动前的快照原样写回。加后三列之前的任务不回填。

索引：`(user_id, level, period_start, period_end)`、`(parent_id)`。删除一个任务时，任意深度的已完成后代保留并解除挂载，其余后代全部删除（挂在已完成后代下面的也删）。

### `task_undo_batches` / `task_undo_operations`

按一次用户消息（或页面上的一次删除）把任务改动分成批次，供用户说「撤销刚才的修改」整批回退。

| 表 | 字段 | 说明 |
|---|---|---|
| `task_undo_batches` | `user_id`、`batch_key` | 所属用户；一轮对话生成一个 `batch_key`，页面上的每次删除也各生成一个，`(user_id, batch_key)` 唯一 |
| | `source_message_id` | 触发这轮改动的用户消息编号；页面上的删除没有来源消息，为 NULL |
| | `undone_at` | 撤销时间；为 NULL 表示尚未撤销，撤销时只取最近一批 |
| | `created_at` | 批次第一次改动的时间 |
| `task_undo_operations` | `batch_id` | 所属批次，外键级联删除 |
| | `kind`、`task_id` | `create` / `update` / `delete` 和目标任务编号 |
| | `before_state`、`after_state` | 改动前/后的任务整行快照（jsonb） |
| | `payload` | 删除操作保存的受影响子树快照（jsonb） |
| | `created_at` | 改动发生时间；撤销时按编号倒序回退 |

索引：`(user_id, batch_key)`（唯一）、`(user_id, undone_at, id)`、`(batch_id)`。只有发生实际任务改动时才会创建批次；撤销操作本身不记新批次。

### `review_advices`

秘书按一期复盘数据写的建议，每人每期一行，主键 `(user_id, month)`。列名还叫 `month`，存的是周期编号：周 `2026W53`、月 `2026-12`、季 `2026-Q4`、年 `2026`。`body`（几行纯文字，还没写成过时为空）、`data_hash`（写的时候用的数据的 SHA-256，对不上就是数字变了）、`written_at`、`claimed_at`（正在写时是开始的时刻，超过 2 分钟可以重新占，写完或没写成都清空）。重写时覆盖。写建议的请求带着用户看过的那份的 `written_at`，存着更晚的就直接返回，不再写、不再扣点。

### `review_labels`、`review_label_claims`

`review_labels` 是复盘归类的结果，每人每个事情名字一行，主键 `(user_id, title_hash)`。`title_hash` 是标题（去掉逾期前缀、压空白、转小写）的 SHA-256，没有加盐，不是匿名数据；不另存标题原文。`major`（自带大类的键或自定义类名）、`sub`、`by_user`（用户改过，不再被覆盖）、`grown`（从「其他」长出来的大类）、`asked_goal_ids`、`goal_ids`（AI 猜的）、`rejected_goal_ids`、`updated_at`。删单个任务不删这里的行。`review_label_claims` 每人最多一行，是正在归类的占位，超过 2 分钟可以重新占。

### `chat_messages`

| 字段 | 说明 |
|---|---|
| `role` | 1 用户、2 助手 |
| `content` | 消息正文 |
| `input_type` | 1 文字、2 语音转文字 |
| `related_task_ids` | jsonb，这条助手回复涉及的任务编号 |
| `is_proactive_greeting` | 主动问候标记 |
| `plugin_cards` | jsonb，可空；本条助手回复中插件能力返回的卡片列表，每项含 `pluginId`、`pluginName`、`card`（聊天卡片积木），最多 3 项 |
| `counted_in_quota` | 是否计入额度 |

索引：`(user_id, created_at)`。

## 4. 点数与支付

点数以「毫点」整数存储（1 点 = 1000 毫点）。扣点公式 `⌈output_tokens / 4500⌉` 点，注册赠送 50 点；入账和扣点都用单条条件更新保证恰好一次，余额不会被并发请求扣成负数（退款扣回除外，退款允许余额变负，之后充值先抵扣）。

### `credit_packages`

充值套餐，App 通过 `GET /api/billing/packages` 读取，价格和点数以这张表为准。`code` 唯一（`starter`、`standard`、`premium`、`professional`）；`credit_count` 点数；`price_android_cents`、`price_ios_cents` 价格（分）；`billing_type`（1 包月、2 单次）；`is_active` 下架开关；`sort_order` 排序。套餐数据由迁移脚本灌入，不是应用启动时灌的，见第 6 节。

### `purchase_orders`

| 字段 | 说明 |
|---|---|
| `user_id`、`package_id` | 谁买的、买的哪个套餐（可空） |
| `platform`、`channel` | `ios` / `android` / `web`（查单和退款按它挑支付宝应用）；`apple_iap` / `alipay` |
| `channel_order_id` | 支付宝的商户订单号 `out_trade_no`（苹果是交易号） |
| `trade_no` | 支付宝交易号，付款确认后写入，唯一 |
| `idempotency_key` | 幂等键，唯一，防止重复入账 |
| `status` | 1 待支付、2 已付款（点数已入账）、3 已关闭、4 已退款、5 退款中（点数已扣，等支付宝确认） |
| `amount_cents`、`credit_count` | 下单时的金额（分）和点数，之后改价不影响已有订单 |
| `paid_at`、`expires_at` | 付款时间；未付款订单的失效时间（30 分钟） |
| `raw_receipt` | 苹果内购原始凭据；账号注销时清空 |

### `user_credits`

每个用户一行：`user_id` 唯一、`balance` 毫点（bigint）。

### `credit_transactions`

不可变的流水账本，每次余额变动一行。

| 字段 | 说明 |
|---|---|
| `delta_milli_points` | 变化量，正为入账、负为扣减 |
| `reason` | `purchase`、`consume`、`gift_new_user`、`refund`、`refund_reversal`（退款被支付宝拒绝时加回）、`search`（联网搜索扣点，负数、没有 `output_tokens`）、`search_refund`（搜索失败退回，正数） |
| `related_order_id` | 关联订单（购买、退款用） |
| `output_tokens` | 消费流水记录当次输出量 |
| `balance_after` | 变动后的余额快照 |

唯一部分索引 `uq_credit_tx_purchase_order`：每个订单最多一条 `purchase` 流水，是「恰好一次入账」在数据库层面的第二道保险。

### `quota_usage_logs`

历史遗留（按次数计费时代的每日免费额度记录）。实体仍在，当前代码不再写入；账号注销时会清掉它。

## 5. 夜间排期、日历与反馈

| 表 | 说明 |
|---|---|
| `batch_compute_logs` | 夜间排期每个用户每次一行：`run_date`、`window_start/end`、`status`（1 成功、2 失败、3 部分成功）、`tasks_created/updated`（`updated` 是当晚挪动的逾期未完成任务条数，没有挪动时为 0）、`error_message`、`duration_ms`。索引 `(user_id, run_date)` |
| `calendar_sync_acks` | 客户端同步系统日历后的确认：`sync_date`、`task_count`、`status`（1 成功、2 失败） |
| `user_feedback` | 用户在「我的」页提交的意见反馈。`category`（`bug` / `idea` / `other`）、`content`（1 到 2000 字）、`platform`、`app_version`；同步状态 `status`（`pending` 待同步、`syncing` 同步中、`created` 已同步、`failed` 放弃）、`attempts`、`next_attempt_at`、`claimed_at`；同步成功后的 `issue_number`、`issue_url`、`synced_at`。索引 `(user_id, created_at)`、`(status, next_attempt_at)`。由后端定时任务同步成 GitHub Issue，见 [技术架构](architecture.md) 的 7.5 |

## 6. 插件

| 表 | 说明 |
|---|---|
| `plugin_installations` | 用户的插件安装记录。主键 `(user_id, plugin_id)`；`plugin_id` 只含小写字母、数字和连字符；`installed_at` 安装时间。安装用 `INSERT ... ON CONFLICT DO NOTHING`；卸载在同一事务里删除安装行并调用插件方的清理钩子。 |
| `plugin_ai_news_digests` | 每日AI新闻的生成记录，每个用户一行（主键 `user_id`）。`digest_date` 为用户时区的日期；`status`（`generating` / `ready` / `failed`）；`items`（jsonb，生成的新闻列表）；`output_tokens`、`generated_at`、`claimed_at`。换日直接覆盖，不需要清理任务。 |
| `plugin_connections` | 用户与插件的账号连接记录。主键 `(user_id, plugin_id)`；`status` 只能是 `connected` 或 `needs_reauth`；`access_token_enc`、`refresh_token_enc` 为 AES-256-GCM 密文（带版本前缀）；`access_expires_at`、`refresh_expires_at`、`scopes`、`consented_at`。断开连接或卸载时删除行，注销时一并清除；`app_id`、`app_secret_enc`（密文）是用户自己的飞书应用，空表示用全局应用的老连接；`folder_id`、`folder_name` 是有道云笔记里用户选的文件夹（只存编号和名字，选回默认、断开、卸载、注销时删） |
| `plugin_app_flows` | 进行中（或刚失败）的两步飞书连接，主键 `(user_id, plugin_id)`；应用编号和密钥、设备码、令牌（密钥、设备码、令牌为密文）、链接、笔记表建到哪了。连上、断开、卸载、注销时删；没连完的 7 天后由夜里的任务删。 |
| `plugin_oauth_states` | OAuth 授权流程的 PKCE state 表，每次发起授权写一行。主键 `state`（32 字节 base64url，网页发起的前面加 `w.`）；存 `code_verifier`、`user_id`、`plugin_id`、`consented_at`、`expires_at`（10 分钟）。回调时 `DELETE ... RETURNING` 抢占，每个 state 只能用一次；过期超过一天的行由 `start` 接口顺手清理。 |
| `plugin_feishu_notes_targets` | 飞书笔记插件的表位置记录，每个用户一行（主键 `user_id`）。`app_token`（多维表格 token）、`table_id`（数据表 ID）、`table_url`（在飞书里打开的地址）；首次连接建表时写入，断开后保留（重连时复用）；卸载时删除（但断开不删）；注销时一并清除。 |
| `user_plugins` | 用户自建插件包。主键 `id`（`varchar(10)`，`u-` 加 8 个小写字母或数字）；`user_id bigint`；`package jsonb`（插件包，读出来先过 `checkRecipePackage`）；`created_at`、`updated_at`。索引 `user_id`。每人最多 20 个。 |
| `remote_plugins` | 用户接的外部服务插件。主键 `id`（`r-` 加 8 位）、`user_id`、`package`（地址、密钥方式、所选功能的样子，不含密钥）；注销时删 |
| `remote_plugin_disabled` | 因对方改动而停用的功能。主键 `(user_id, plugin_id, tool)`；卸载、删除、注销时删 |
| `market_plugins` | 插件市场：市场上的快照和待审核的那一版。主键 `id`（`m-` 加 8 位）；`author_id` 作者注销后为空；`state` 是 `new`、`listed`、`delisted`、`blocked`。 |
| `market_reports` | 装的人反映的问题，主键 `(user_id, market_id)`。 |
| `plugin_records` | 自建插件记录本。主键 `id bigserial`；`user_id`、`plugin_id varchar(40)`；`day date`（按用户时区）；`data jsonb`（按字段 `key` 存值）；`created_at`。索引 `(user_id, plugin_id, day DESC, id DESC)`。每个插件最多 5000 条。 |
| `plugin_daily_content` | 自建插件每天的卡片内容。联合主键 `(user_id, plugin_id, day)`；`body text`（AI 写的，或者自己写好的那一条）；`settings_hash varchar(64)`（插件包每日卡片设置的 SHA-256；AI 写的对不上时作废重写，自己写好的当天出过之后改了内容、对不上时，在新内容里取同一个位置）；`pool_pos`、`pool_round`（自己写好的内容出到第几轮的第几个，从 0 起，AI 写的为空）；`created_at`。以前各天的行留着：接着往后出、避免重复都要用。 |

账号注销时，以上八张插件表随其他个人表一并清除（见第 9 节）。

## 7. 使用统计

| 表 | 说明 |
|---|---|
| `usage_events` | 一条使用记录一行，只说明做了哪一步，没有用户内容和用户编号。主键 `event_id`（客户端事件由客户端生成，重复送达只存一份）；`subject`（用户编号的 HMAC-SHA256，密钥是配置 `analytics.subject_key`）；`name`（事件名，清单在 `backend/src/analytics/events.json`）；`occurred_at`、`received_at`；`platform`（`android` / `ios` / `web`）、`app_version`、`language`、`session_id`，不是客户端请求触发的可为空；`seq`（会话内的序号，只有客户端事件有）；`props`（jsonb，清单里规定的字段）。索引 `(subject, occurred_at)`、`(occurred_at)`。每天 03:30 删掉满 180 天的 |
| `usage_daily` | 按北京日历日的汇总，不含任何用户标识，长期保留。主键 `(day, name, platform)`；`events` 次数、`users` 人数。`platform` 除了三个平台，还有 `none`（没有平台的）和 `all`（合计） |

`usage_daily.name` 是事件名，或者下面这几个下划线开头的（除 `_active` 外只有 `all` 行）：

| 名字 | 含义 |
|---|---|
| `_active` | 当天用过的人数，分平台和合计 |
| `_active_7d`、`_active_30d` | 往前数 7 天、30 天（含当天）的去重人数；`events` 是人天 |
| `_new` | 当天首次出现的人数；140 天没用过再来的也算 |
| `_kept_1d`、`_kept_7d`、`_kept_30d` | 当天首次出现的人里，第 1、7、30 天又来的人数；还没到那天的没有行 |

「用过」只算有会话编号的事件，夜间排期、支付通知记的不算。汇总每次从上次算到的那天往回退 7 天重算（客户端的事件最多晚 7 天到），漏跑的会一起补上；重算出来比已有的小就保留已有的，所以有人关掉开关或注销、旧事件删了，已经算好的汇总不变。代码在 `backend/src/analytics/usage-rollup.service.ts`，报表是 `deploy/stats.sh`（用法见 `deploy/README.md`「使用统计报表」）。

## 8. 表结构怎么管理

| 环境 | 做法 |
|---|---|
| 本地开发（`app.env` 非 `production`） | TypeORM `synchronize: true`，启动时自动建表、改表 |
| 云端首次部署 | `deploy/db-init.sh`（部署脚本会自动调用）：只有连的是 `mysecretary` 库且里面一张表都没有时才按实体建表；有任何一张表就跳过，绝不对有数据的库再 `synchronize` |
| 云端之后的变更 | `app.env=production` 时 `synchronize` 关闭，表结构变更靠手写、可重复执行的 SQL：`deploy/admin-run-sql.sh 文件.sql` |

`backend/migrations/` 下的脚本都可以重复执行：

| 文件 | 作用 | 什么时候执行 |
|---|---|---|
| `2026-11-30-email-password-login.sql` | 给 `users` 加邮箱、密码、锁定列，新建 `auth_verification_codes` | 只有把旧的微信登录版本的库升级时才需要；全新部署用不到 |
| `2026-12-01-alipay-orders.sql` | `purchase_orders` 增加渠道、交易号、付款与失效时间，放宽 `package_id`，加唯一索引，并灌入套餐 | **全新部署后必须执行**（套餐表靠它灌数据） |
| `2026-12-02-alipay-package-pricing.sql` | 把 4 个套餐改成最终的点数和价格 | 紧接上一个执行 |
| `2026-12-15-user-feedback.sql` | 新建 `user_feedback` 表和两个索引 | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2026-12-15-task-undo.sql` | 新建 `task_undo_batches`、`task_undo_operations` 表和索引、级联外键 | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2026-12-19-user-language.sql` | `users` 增加 `language` 列（默认 `zh`，只允许 `zh` / `en`），老账号自然是中文 | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2026-12-19-legal-language.sql` | `legal_documents` 增加 `language` 列，默认 `zh`；表不存在时什么都不做 | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2026-12-20-assistant-name.sql` | `users` 增加 `assistant_name` 列（可空，空表示默认名） | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2026-12-20-clear-auto-nicknames.sql` | 把系统自动取的昵称（等于邮箱 `@` 前面的部分）清空 | 流水线在发布新镜像之前自动执行；**发布完成后还要手工再跑一次**，见 `deploy/README.md` |
| `2026-12-21-plugins.sql` | 新建 `plugin_installations`、`plugin_ai_news_digests`，给 `chat_messages` 加可空列 `plugin_cards` | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2027-01-04-note-folder.sql` | `plugin_connections` 加 `folder_id`、`folder_name` 两列（有道云笔记里用户选的文件夹） | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2026-12-22-plugin-connections.sql` | 新建 `plugin_connections`、`plugin_oauth_states`、`plugin_feishu_notes_targets` | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2026-12-22-test-account.sql` | `users` 增加 `is_test` 列和「至多一行为真」的部分唯一索引 | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2026-12-24-user-plugins.sql` | 新建 `user_plugins`、`plugin_records`、`plugin_daily_content` 三张表和索引 | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2026-12-25-plugin-daily-pool.sql` | `plugin_daily_content` 增加 `pool_pos`、`pool_round` 两列（可空） | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2026-12-25-task-history.sql` | `tasks` 增加 `original_date`、`postpone_count`（默认 0）、`completed_at` 三列，已有的任务不回填 | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2026-12-26-user-avatars.sql` | `users` 增加 `assistant_avatar`、`user_avatar` 两列（可空） | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2026-12-27-login-split.sql` | `users` 增加 `onboarded_at` 列；停用旧的测试账户行 | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2026-12-28-drop-login-legacy.sql` | 删 `users` 的身份列、同意字段和编号默认值，删 `auth_verification_codes`、`legal_documents` | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2026-12-29-nickname-rev.sql` | `users` 增加 `nickname_rev` 列（默认 0） | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2026-12-30-usage-analytics.sql` | 新建 `usage_events`、`usage_daily` 和索引，`users` 增加 `usage_stats` 列（默认 true） | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2026-12-31-language-rev.sql` | `users` 增加 `language_rev` 列（默认 0） | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2026-12-31-review-goals-advice.sql` | `tasks` 增加 `outcome_note` 列（可空），新建 `review_advices` | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2027-01-01-plan-schedule.sql` | `tasks` 增加 `plan_schedule` 列（可空） | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2027-01-02-standalone-goals.sql` | `tasks` 增加 `auto_split`、`goal_id` 两列（可空，不建外键） | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2027-01-03-review-categories.sql` | 新建 `review_labels`、`review_label_claims` | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2027-01-03-plugin-market.sql` | 新建 `market_plugins`、`market_reports` | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2027-01-04-multi-goal-links.sql` | `tasks` 增加 `goal_ids`、`dropped_goal_ids` 两列（`bigint[]`，默认空），从 `goal_id` 回填 | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2027-01-06-feishu-own-app.sql` | `plugin_connections` 加 `app_id`、`app_secret_enc`；新建 `plugin_app_flows` | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2027-01-05-goal-levels.sql` | 目标挂着更大目标的 `parent_id` 改记到 `goal_ids` | 流水线在发布新镜像之前自动执行，不需要手工操作 |

本地开发库和云端生产库用同一组脚本，本地用 `psql ... -f`，云端用 `admin-run-sql.sh`，具体命令见 [本地开发](local-development.md) 和 [AWS 部署](aws-deployment.md)。

## 9. 账号注销时数据怎么处理

注销在一个事务里完成，任何一步失败整体回滚：`users.status` 置 2，并删除该用户的 `chat_messages`、`tasks`、`task_undo_batches`（其下的 `task_undo_operations` 随之级联删除）、`calendar_sync_acks`、`market_reports`、`batch_compute_logs`、`quota_usage_logs`、`user_feedback`、`plugin_installations`、`plugin_ai_news_digests`、`plugin_connections`、`plugin_oauth_states`、`plugin_app_flows`、`plugin_feishu_notes_targets`、`user_plugins`、`plugin_records`、`plugin_daily_content`、`review_advices`、`review_labels`、`review_label_claims`，把 `users` 里的昵称、秘书名字、头像（含选中的预置头像编号）、习惯文本清空，清空订单里的苹果原始凭据，并按摘要删除该用户的 `usage_events`（要配着密钥才算得出摘要；`usage_daily` 不含用户标识，不动）。已经开成 GitHub Issue 的反馈不含任何用户标识，Issue 本身不会被删除或修改。

**保留**：`purchase_orders`、`credit_transactions`、`user_credits`，它们是交易记录，用于退款、对账和开票，注销后已无法关联到个人。每天 04:00 还会对所有已注销账号补扫一遍，清掉上线前就已注销的旧账号和注销之后才写进来的残留。规格见 `openspec/specs/user/profile-settings`。
