# 事件清单

实现时落成 `events.json`（后端校验、两端常量、测试都读它）。

公共字段（每条都有，不在下表重复）：`event_id`、`name`、`occurred_at`、`platform`（android/ios/web）、`app_version`、`language`、`session_id`、`seq`（客户端事件）、`subject`（用户摘要，服务端填）。

「记」一列：客=客户端记，服=后端记。「端」一列：A=App，W=网页版。

## 打开和浏览

| 事件 | 记 | 端 | 字段 | 为什么要 |
|---|---|---|---|---|
| `app_open` | 客 | A W | `source`：icon、task_reminder、plugin_reminder、web；`cold` | 日活、留存、使用时段；提醒有没有把人拉回来 |
| `app_background` | 客 | A W | `duration_s` | 每次用多久 |
| `screen_view` | 客 | A W | `screen`：页面模板；`from` | 页面路径、漏斗、没人进的页面 |

| `app_error` | 客 | A W | `kind`：dart、js、native | 让操作路径能看出在哪一步出错；详情看错误上报，两边不互相带标识 |

说明：
- `app_open` 每次从后台回到前台都记（`cold` 为假）。没登录时先留在内存里，登录后记到这个账号；登录页上的其他动作不记。
- 离开前台超过 30 分钟再回来，新会话里在 `app_open` 之后补一条正在看的页面，不带 `from`。
- `app_error` 为 native 的，时间是下次启动补报的时间。

## 新手和账号

| 事件 | 记 | 端 | 字段 | 为什么要 |
|---|---|---|---|---|
| `account_first_seen` | 服 | A W | - | 新增用户，留存的起点 |
| `onboarding_step` | 客 | A W | `step`、`result`：done、skipped | 引导在哪一步流失 |
| `permission_result` | 客 | A | `permission`：calendar、notification、microphone；`granted` | 授权率决定提醒和同步能不能用 |
| `signed_out` | 客 | A W | - | 流失信号 |
| `setting_changed` | 服 | A W | `key`：字段名枚举，不记新旧值 | 哪些设置有人改 |

说明：
- `permission_result` 同一个账号在同一台手机上，结果变了才记：麦克风每次按住都会查一次权限，不能次次记。
- `onboarding_step` 的 calendar 一步，没有授权日历就点完成的记 skipped。

## 聊天和语音

| 事件 | 记 | 端 | 字段 | 为什么要 |
|---|---|---|---|---|
| `message_sent` | 服 | A W | `entry`：chat、calendar_inline、task_inline、plugin_ask；`input`：text、voice；`length_bucket` | 核心使用量、语音占比、内嵌框有没有用 |
| `reply_finished` | 服 | A W | `ok`、`duration_ms`、`tool_count`、`output_tokens` | 回复成败和快慢影响留存 |
| `reply_blocked` | 服 | A W | `reason`：insufficient_credits | 付费漏斗第一步 |
| `tool_used` | 服 | A W | `tool`：工具名枚举；`ok` | 秘书实际帮用户做了什么 |
| `voice_input` | 客 | A | `result`：filled、cancelled、failed；`duration_s` | 语音好不好用（发没发出去看 `message_sent.input`） |
| `reply_spoken` | 客 | A | - | 朗读有没有人用 |
| `text_copied` | 客 | A W | `what`：message、card、note、email | 复制是内容有用的信号 |

说明：`voice_input` 没听清、没有权限、连不上都算 failed。

## 任务、日历、复盘

| 事件 | 记 | 端 | 字段 | 为什么要 |
|---|---|---|---|---|
| `task_created` | 服 | A W | `level` 1-4；`via`：chat、nightly、plugin | 排程量和来源 |
| `task_changed` | 服 | A W | `level`；`change`：rescheduled、edited；`via` | 改期是计划不合适的信号 |
| `task_completion_toggled` | 服 | A W | `done`；`days_from_plan` | 完成率，产品最关键的结果 |
| `task_deleted` | 服 | A W | `level`；`via`：page、chat | 排得多删得也多说明排得不好 |
| `change_undone` | 服 | A W | - | 秘书改错的信号 |
| `overdue_moved` | 服 | A W | `count` | 自动挪期有多常见 |
| `calendar_viewed` | 客 | A W | `view`：month、day | 日历页怎么用 |
| `calendar_synced` | 服 | A | `ok`、`count` | 同步成功率 |
| `reminder_opened` | 客 | A | `kind`：task、plugin | 提醒点击率 |
| `review_viewed` | 客 | A W | `month_offset` | 复盘页有没有人看（网页版做出复盘页后两端都有） |

说明：
- `calendar_viewed`：打开日历页和翻月记 month，点某一天记 day。
- 网页版宽屏主页的日历一直显示着，只在对日历有动作时记（翻月记 month、点某天记 day），进主页不记；窄屏单独切到日历标签时记 month。
- 网页版宽屏主页里和日历并排的聊天框带着选中的日期，`message_sent.entry` 记 calendar_inline；任务详情里的记 task_inline。
- `month_offset` 是往前翻了几个月，当月是 0。
- `via` 为 plugin 指按拆解方案（插件）建的目标和练习；自建插件的「建议任务」由秘书在聊天里建，算 chat。
- 夜间自动挪过期任务只记 `overdue_moved`，不逐条记 `task_changed`；聊天里把日级任务标成完成记 `task_completion_toggled`。
- `days_from_plan` 按用户时区的今天减任务现在排的日期，早做是负数。

## 插件

| 事件 | 记 | 端 | 字段 | 为什么要 |
|---|---|---|---|---|
| `plugin_installed` / `plugin_uninstalled` | 服 | A W | `plugin`：官方插件编号，自建一律 `custom` | 哪些插件有人装、有人卸 |
| `plugin_action` | 服 | A W | `plugin`；`action`：固定动作名枚举；`ok` | 装了之后用不用 |
| `plugin_builder_step` | 客 | A（网页版做出后 W） | `step`、`purpose`：枚举 | 自建流程漏斗 |
| `plugin_created` | 服 | A W | `purpose`、`has_reminder` | 漏斗终点 |
| `plugin_record_added` | 服 | A W | `via`：chat、page、reminder | 记录类插件的留存 |
| `account_connection` | 服 | A W | `provider`：feishu；`result` | 授权成功率 |

说明：`plugin_builder_step` 只记新建，编辑已有插件不记；往回走也记，选用途那一步不带 `purpose`。

说明：`plugin_created.purpose` 按插件包的结构认，几类混着搭的认不出，不带这个字段。新建自建插件会自动装上，所以另有一条 `plugin_installed`。

## 充值和点数

| 事件 | 记 | 端 | 字段 | 为什么要 |
|---|---|---|---|---|
| `billing_viewed` | 客 | A | `from`：banner、settings | 付费漏斗 |
| `order_created` | 服 | A | `package`、`amount_cents` | 付费漏斗 |
| `order_paid` | 服 | A | `package`、`amount_cents` | 收入 |
| `order_refunded` | 服 | A | `package`、`amount_cents` | 退款率 |
| `credits_charged` | 服 | A W | `millipoints`；`kind`：chat、search、plugin | 成本和消耗节奏 |

说明：联网搜索没搜到、点数已退回的不记 `credits_charged`。

## 其他

| 事件 | 记 | 端 | 字段 | 为什么要 |
|---|---|---|---|---|
| `feedback_submitted` | 服 | A W | `category` | 反馈量 |

不记：夜间排期里没有用户动作的运行情况（已有 `batch_compute_logs`），测试账户，登录注册页（在 curryxu.com 或还没有用户身份；App 登录页的问题靠崩溃和错误上报看）。
