# 产品基线

> 范围：产品是什么、给谁用、边界在哪，只写已对照代码和规格核实的现状。
> 与规格的分工：每项能力的具体行为在 `openspec/specs/`；本文不重复规格里的具体数字（价格、限流、时长、字数上限），只链接过去，数字只在规格里维护。冲突时规格比本文具体，按规格，并同步改本文。
> 界面设计见 [design.md](design.md)，技术架构见 [arch.md](arch.md)。

## 1. 产品定位

「我的秘书」（英文名 mysecretary）是面向个人用户的 AI 私人日程秘书，有手机 App 和网页版。用户用自然语言说想做的事，秘书把年、月、周、日四级任务逐级拆解成具体日程，排进日历，并同步到手机系统日历。

- **用户**：个人用户；界面和助手支持中文和英文，选过的语言和 curryxu.com 账号共用（`user/language`）。
- **怎么开始**：账号在 curryxu.com（邮箱加验证码注册、自己取昵称，和博客共用），之后在秘书里可以改昵称和秘书的名字；昵称和 curryxu.com 账号共用，改一处另一处跟着变（测试账户的昵称除外）；界面语言同样和账号共用：账号选过就以账号为准，只有在语言入口点选才写账号，测试账户跟主人的语言；第一次进入秘书先走一遍基础设置（时区、问候时间、睡眠和工作时段、日历权限、任务提醒），然后在聊天里排日程。
- **平台**：官方只提供 Android 安装包，发布在 GitHub Releases；iOS 工程在仓库里，没有对外发布，作者用 Xcode 直接装自己的 iPhone（见第 5 节）。另有网页版，和 App 用同一套账号、同一段对话，功能范围见第 5 节。
- **插件**：官方插件目录里的插件装上后，可以给秘书增加能力、在聊天里出卡片、有自己的页面；官方插件由我们自己写，目前有「每日AI新闻」、「飞书笔记」（需要连接飞书账号，只对白名单用户可见）和拆解方案类插件（如《表达力 12 周》，按界面语言展示，装过或有任务记着它的换语言后照常可用）；白名单用户还可以在 App 和网页上按用途一步步自建插件、只供自己使用（见第 3 节 `plugin`）。
- **运营**：云端服务是作者个人运营的，不承诺长期可用（README）。想连自己的后端要自己部署。

## 2. 核心原则

这几条是产品的骨架，改动它们等于改产品，需要走变更并同步改本文。

1. **任务内容的编辑只走聊天（含页面内嵌的聊天框）。** 任务的创建、修改、删除（除下文说明的例外）、拆解都只走聊天；聊天可以在聊天页进行，也可以在日历页和任务详情页底部的内嵌聊天框里进行，还可以在插件到点提醒的提问页里回答，四处共用同一段对话（`chat/inline-chat`）。页面上可以直接做的只有两件事：勾选日级任务的完成状态、删除日级任务（删除记入撤销历史，可以用「撤销上一次修改」恢复）（`task/hierarchy`）。代码里 `/tasks` 有查询接口、`PATCH :id/completion` 和 `DELETE :id`（`backend/src/tasks/tasks.controller.ts`）。
2. **秘书说「办好了」，必须真的改了数据。** 回复里声称办好、这一轮却没有成功调用修改任务的工具时，这条回复不会发给用户，系统让模型纠正一次，仍然不行就如实告诉用户任务没有变化，不会只在嘴上答应（`backend/src/chat/claim-guard.ts`；`chat/llm-tools`、`chat/assistant-behavior`）。
3. **夜间排期只补还没排的日子，不碰用户已经有的安排；唯一的例外是把过期没完成的任务挪到后面。** 已经有夜间排期任务的日子整天不动，补排时避开用户手动任务占用的时间段，同一目标同一天已有子任务就不再补排，这三条是代码里的硬保护，不靠模型自觉（`backend/src/batch-compute/planned-days.ts`、`manual-task-conflict.ts`；`planning/nightly-batch`）。过期没完成的日级任务由代码原地挪到后面的日子，标题加上原日期，只改日期、钟点和标题，并记一次延期，不调用模型（`backend/src/batch-compute/overdue-reschedule.ts`；`planning/nightly-batch`）。
4. **所有提醒都由手机或者开着的网页自己发，不做服务端推送。** 日历同步、任务到点通知和插件的到点提醒都由客户端自己完成；前端依赖里只有本地通知，没有任何推送服务（`notification/task-reminder`、`notification/plugin-reminder`、`calendar/sync`）。网页关掉以后不响，手机照常响（`web/reminders`，变更 `add-web-reminders`）。
5. **用量按点数计费，钱和点数只在服务端确认后变动。** 价格由服务端定，付款以验签通知或服务端查单为准，每个订单只入账一次（`billing/*`）。
6. **录音不落盘。** 语音输入的音频只经后端转发给识别服务，不保存（`voice/input`）。

## 3. 能力地图

下表按 `openspec/specs/` 下的领域列出全部规格，只说用户或运维得到什么，具体要求看规格。新增规格时要在这里补一行。`plugin` 的规格还在进行中的变更里，归档后会移进 `openspec/specs/plugin/`，到时把那一行的说明改成普通规格行。

| 领域 | 用户或运维得到什么 | 规格 |
|---|---|---|
| `auth` | 账号由登录服务管理；秘书校验它的令牌、按需建资料、接收注销通知；App 有自己的登录页；作者自用的测试账户 | `session-guard`、`local-profile`、`account-events`、`app-sign-in`、`test-account` |
| `billing` | 点数账户、套餐充值（Android 用支付宝）、整笔订单自助退款 | `topup`、`credit-account`、`alipay-app-pay`、`order-refund` |
| `calendar` | 打开 App 或每次对话结束后，把近期有具体时间的日程写进手机系统日历 | `sync` |
| `chat` | 流式回复；秘书的人格、规则和回复格式；模型可用的工具；点数不足时的拦截和提示；可选的联网搜索；机器人相关工具暂时排除；日历页和任务详情页底部的内嵌聊天框（`chat/inline-chat`）及聊天请求携带的页面上下文（`chat/page-context`） | `streaming-reply`、`assistant-behavior`、`llm-tools`、`quota-check`、`web-search`、`robot-tools`、`inline-chat`、`page-context` |
| `deploy` | 后端和 Android 安装包的自动构建发布、`main` 分支保护、流水线凭证存放、部署脚本、AWS 托管要求 | `backend-pipeline`、`android-pipeline`、`branch-protection`、`ci-credentials`、`deploy-scripts`、`aws-hosting` |
| `feedback` | 在「我的」页提交意见反馈，定时脱敏后同步成 GitHub Issue | `submit`、`issue-sync` |
| `legal` | 用户协议和隐私政策的查阅、版本化，协议升版后要求重新确认 | `consent` |
| `notification` | Android 和 iOS 上由 App 本地弹通知：任务开始时；自建插件设的时间到了，点开回一句就行 | `task-reminder`；`plugin-reminder` 在变更 `add-plugin-reminders` 里 |
| `ops` | 生产 ERROR 日志自动分诊成脱敏的 Issue；给负载均衡器用的健康检查；发布版网页和 App（Dart 层）出错时把错误类型和代码位置上报给后端，并进同一套分诊（原生崩溃还没做）；使用统计：记录用了哪些功能（不记内容），运维用脚本看活跃、留存、事件量、漏斗、时段和单个账号的操作顺序，没有查看的页面和接口；用户能在设置里关掉 | `error-triage`、`health-check`；`client-crash-reporting` 在变更 `add-client-crash-reporting` 里；`usage-analytics` 在变更 `add-usage-analytics` 里，归档后移进 `openspec/specs/ops/` |
| `planning` | 每晚为活跃用户补排近期还没排的日子；对有方案的目标按方案周排对应阶段的练习；三条硬检查：已有排期的日子不动、避开手动任务时间段、同一目标同一天不重复；把过期没完成的日级任务挪到后面并标出原日期 | `nightly-batch` |
| `plugin` | 官方插件目录、安装和卸载、按页面说明书画出的插件页面、秘书调用插件的能力；「每日AI新闻」；「飞书笔记」（需要连接账号，`add-feishu-notes-plugin`）；拆解方案类插件（单一语言，没用过的人只看得到同语言的，用过的换语言后照常可用，`add-goal-plans`、`keep-goal-plans-across-language`）——方案内容和按方案填任务由 `plugins/goal-plans/` 提供，不引用任务模块；用户自建插件（白名单用户可建，只供本人使用，`add-plugin-recipes`；先选用途、只问相关的几步，AI 写的可以先试写一次，`redesign-plugin-builder`；记过的数字和打卡自动画成图，插件页和聊天卡片里都有，`add-record-charts`；能设到点提醒，`add-plugin-reminders`）——插件包存成 JSON，通用执行器 `RecipeProvider` 按积木生成能力和页面，记录本 `plugin_records` 通用存储 | 在变更 `add-plugin-framework` 里：`catalog`、`page`、`chat`、`ai-news`；飞书笔记见 `add-feishu-notes-plugin`；方案插件规格见 `add-goal-plans/specs/`；自建插件规格见变更 `add-plugin-recipes/specs/`，新建流程和之后的改动见 `redesign-plugin-builder/specs/`，趋势图见 `add-record-charts/specs/`，到点提醒见 `add-plugin-reminders/specs/`；测试账户的插件可见性和飞书笔记前缀见 `test-account`（在 `openspec/specs/plugin/`） |
| `robot` | 机器人底盘、机械臂、摄像头控制的行为契约；代码保留，暂不接入 | `control` |
| `task` | 年、月、周、日四级任务，聊天里编辑，日级任务可勾选完成和直接删除；在复盘页按月看安排和打勾了多少、什么时段最容易做完、延期最多的任务 | `hierarchy`；`monthly-review` 在变更 `add-review-page` 里，归档后移进 `openspec/specs/task/` |
| `user` | 跟随系统的深浅色外观、中英文语言、个人资料和作息设置、账号注销；长按气泡、插件卡片、文字块，点备注旁的按钮和关于页的联系邮箱，一键复制；测试账户的清空和客户端测试模式 | `appearance`、`language`、`profile-settings`、`copy-text`、`test-account-mode`、`test-account-reset` |
| `voice` | 手机上按住说话、网页上点一下说话（中英文混说也能识别），回复可语音朗读 | `input`；网页的是 `web/voice`（在变更 `add-web-app-voice` 里，归档后移进来） |
| `web` | 网页版：用 curryxu.com 的登录、聊天、月历和任务详情、按月复盘、设置和新手引导、反馈、关于、注销账号、复制、测试账户、使用和新建插件、开着网页时到点提醒；和 App 同一套账号 | `access`、`chat`、`calendar`、`account`、`test-account`；`plugins` 在变更 `add-web-app-plugins` 里，`plugin-builder` 在 `add-web-plugin-builder` 里，`review` 在 `add-web-review-and-parity` 里，`reminders` 在 `add-web-reminders` 里，归档后移进 `openspec/specs/web/` |

规格路径都是 `openspec/specs/<领域>/<名称>/spec.md`。

## 4. 计费模式

- 秘书每次回复按输出量扣点；开启联网搜索后，每次成功的搜索另扣一份点数，失败不收费（`chat/web-search`）。
- 注册赠送点数；充值买固定套餐，价格只由服务端决定（`billing/topup`）。
- 发送消息前先检查余额，点数不足时聊天被拦住并提示（`chat/quota-check`）。
- 整笔订单的点数一点没用、且在期限内，可以在充值页自助退款，原路退回（`billing/order-refund`）。
- 插件里调用模型（如每日AI新闻）也按输出量扣该用户的点数，公式和聊天相同；余额不足时不生成（`backend/src/plugins/ai-news/ai-news.generator.ts`）。
- 点数以整数存储，入账和扣点靠数据库条件更新保证恰好一次，红线见 [arch.md](arch.md)。

具体点数、价格、期限都以规格为准。

## 5. 平台范围

| 功能 | Android | iOS | 网页 |
|---|---|---|---|
| 官方安装包 | 有（GitHub Releases） | 无，作者用 Xcode 直接装机 | 不需要安装，浏览器打开 |
| 登录注册、找回密码、协议确认、聊天、日历、任务详情 | 有 | 代码相同 | 有（账号页面和协议在 curryxu.com） |
| 按月复盘 | 有 | 代码相同 | 有 |
| 设置、新手引导、反馈、关于、注销账号、测试账户 | 有 | 代码相同 | 有（引导只有问候时间、睡眠和工作时段两步，设置里没有日历权限，任务提醒换成「在这台电脑上提醒我」） |
| 复制消息、插件卡片和任务备注 | 有 | 代码相同 | 有 |
| 语音输入与朗读 | 有 | 代码相同 | 有：点一下开始说、再点一下结束；朗读默认关，只记在这个浏览器里 |
| 插件 | 有 | 代码相同 | 能用：列表、详情和装卸、账号连接、插件页、聊天卡片和每日卡片、新建和修改自建插件 |
| 同步系统日历 | 有 | 有（iOS 用 EventKit，需要用户授予完整访问，`calendar/sync`） | 无 |
| 使用统计和它的开关 | 有，发布版才记 | 代码相同 | 有，生产构建才记 |
| 任务到点通知 | 有 | 有（`notification/task-reminder`） | 有：电脑上开着网页时弹，默认关，在设置里打开；手机浏览器里没有（`web/reminders`，变更 `add-web-reminders`） |
| 插件到点提醒 | 有 | 有（`notification/plugin-reminder`，变更 `add-plugin-reminders`） | 同上；点通知打开提问页，回一句就记好，打字、说话都行 |
| 支付宝充值 | 有 | 入口提示「暂未开放」（`frontend/lib/providers/billing_provider.dart` 只在 Android 上视为支持支付） | 无 |
| 苹果内购 | 无 | 后端 `POST /billing/iap/verify` 和前端调用封装还在，前端没有引入内购组件，实际用不了 | 无 |

网页版只做上表「有」的部分，方向是和 App 功能一致，其余的是还没做；不做的只有两样：写系统日历（浏览器做不到），和网页关掉以后的提醒（不做服务端推送，见第 6 节）。选中的秘书头像和用户头像记在账号上，手机和网页一致（`user/profile-settings`）。

`billing/topup` 规格写的是同时支持 Apple IAP 和支付宝，与上面的现状不一致，已记录，未改规格。

## 6. 明确不做和暂未接入

- **服务端推送**：产品立场是不做（归档变更 `add-task-notifications` 的 design 里把它列为放弃的方案）。
- **机器人底盘、机械臂、摄像头**：源码保留在 `backend/src/robot`、`arm`、`camera`，没有被任何运行中的模块引入，模型看不到这些工具；等机器人控制迁到独立容器后再接入（`chat/robot-tools`、`robot/control`）。
- **iOS 上的支付宝充值、苹果内购**：见第 5 节；等 iOS 上架时再做。
- **手动切换深浅色**：App 内没有这个入口，只跟随系统（`user/appearance`）。
- **用昵称登录**：登录只用邮箱加密码（登录服务的规定）。
- **连接第三方账号、对外部开发者开放插件**：飞书笔记（`add-feishu-notes-plugin`，2026-12-22 上线）需要连接飞书账号，只对白名单用户可见；其余官方插件不连任何第三方账号。官方插件由我们自己写；白名单用户可以在 App 和网页上按用途一步步自建只给自己用的插件（`add-plugin-recipes`、`redesign-plugin-builder`）；上架给别人用、对外部开发者开放还没做（以后的变更 `add-plugin-market`）。
- **插件读写任务和日程**：插件拿到的上下文只有用户编号、时区、语言和当前时间，插件模块不引用任务服务（`backend/src/plugins/plugin.types.ts`）；任务内容的编辑仍只走聊天（含页面内嵌聊天框），插件没有这个能力。
- **在界面上编辑任务内容（创建、修改、拆解）**：只走聊天，见第 2 节原则 1。页面上可直接做的只有勾选完成和删除日级任务。
- **测试账户**：作者自用的内部工具，不是给用户的功能；只有配置名单里的用户在「我的」页（网页是设置页）看得到入口，App 在测试模式下不写系统日历、不发本地通知（`auth/test-account`、`user/test-account-mode`）。

## 7. 不在本文里的内容

路线图、成功指标、用户量、人物画像：无法从代码或规格核实，不写。技术栈、模块划分和部署见 [arch.md](arch.md)，更细的导览见 `docs/`。
