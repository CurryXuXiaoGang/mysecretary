## Context

动机和范围见 proposal.md。这里只记下影响做法的现状：

- 需求和设计目前分散在 36 份规格（14 个领域）、`openspec/config.yaml` 的 `context`、README 和 7 份 `docs/` 概览里。`config.yaml` 现行的文档分工是「需求、设计、决策只写在 openspec/ 里；README 和 docs/ 只描述现状，冲突时以 openspec 和代码为准」。
- 三份基线要放回 `openspec/` 根目录。被删掉的旧版是通用模板，不是 OpenSpec 工具生成的，内容大多已过期（微信登录、阿里云部署、两个底部标签等），所以**不参考旧版，一律从当前代码和规格重写**。
- `frontend/lib/theme/app_theme.dart` 现在集中定义了 `AppColors`（22 个颜色角色，浅色、深色各一套）、`AppText`（8 档字号）、`AppRadius`（4 档圆角），页面通过 `context.colors` 取色。这是 design.md 能写的前提。
- 路由表（`frontend/lib/main.dart`）起初是 14 条：登录、注册、找回密码、引导、聊天、日历、「我的」（后三个在底部三标签的外壳里）、充值、任务详情、关于、反馈、用户协议、隐私政策、协议重新确认；#58 合入后又加了 4 条插件路由，共 18 条。
- 有几个变更还没归档：`add-profile-names`（昵称改为注册时自取、秘书可改名，代码已合并到 main，还剩 4 项手工验证）、`improve-implied-completion`（14/14 完成）、`add-plugin-framework`（插件框架和第一个插件「每日AI新闻」，PR #58，代码已合并，42/45）；另有 `add-feishu-notes-plugin`（0/29，只有计划，代码还没有）。它们的规格改动还没合进主规格，所以主规格和代码在这几处暂时不一致。
- 写基线的过程中 `origin/main` 合入了 #58。基线已经按合并后的 main 重新核对：路由从 14 条变成 18 条，后端多了 `plugins` 模块，多了一个只读的 S3 新闻桶依赖，令牌文件没有变化。
- 约束：`config.yaml` 要求文档「只写已核实的事实，过期或不确定的不要写」，全部用中文。

## Goals / Non-Goals

**Goals:**
- 把三份文档的大纲、每一节的取证来源、与规格的分工定下来，写的时候不用再做结构决策。
- 把「防止基线再次过期」落成具体的 `config.yaml` 文字，而不是一句口号。

**Non-Goals:**
- 不为 36 份规格逐个写摘要：能力地图只到「领域 + 一句话 + 规格链接」。
- 不引入检查脚本或 CI。
- 不改规格、代码、`docs/` 的正文；发现的不一致只记录。

## Decisions

### D1：分层与冲突规则——基线管范围，规格管行为

- **基线（prd/design/arch）**：产品范围与边界、界面设计规范、架构决策与红线。变化慢。
- **规格**：每项能力的可观察行为。变化快。
- 基线里不出现规格已经规定的具体数字（点数价格、限流次数、时长、字数上限），只写「见 `<领域>/<能力>`」。数字只在一处维护，这样规格改了数字，基线不会跟着错。
- **冲突时**：规格比基线具体，就按规格，并同步改基线（冲突说明基线过期了）；代码与基线或规格不一致，记为缺陷，不改基线去迁就代码。唯一的例外是 design.md 的令牌值：规格明确写了「具体色值见设计文档」，所以令牌值以 design.md 为准，`app_theme.dart` 是它的实现。

放弃的方案：
- 「基线高于规格」：基线是高层概括，让它覆盖具体规格会让细节被概括抹掉。
- 不写冲突规则：用户已经接受「两个权威来源」的代价，规则不写清楚，每次冲突都要重新讨论。

### D2：prd.md 大纲

| 节 | 内容 | 取证来源 |
|---|---|---|
| 产品定位 | 一句话说明；个人用户、中文和英文界面、Android 官方安装包、个人运营不承诺长期可用 | `config.yaml` context；README；`user/language` |
| 核心原则 | 聊天是任务内容唯一编辑入口、日级任务只能勾选；秘书真调用工具才说「排好了」；夜间排期只补还没排的日子、不覆盖手动安排；按点数计费；不做服务端推送 | `task/hierarchy`、`chat/assistant-behavior`、`planning/nightly-batch`、`notification/task-reminder`；各条回代码核对 |
| 能力地图 | 14 个领域，每个领域一两句话加规格链接 | 36 份规格的 Purpose；`ls openspec/specs` |
| 计费模式 | 按输出量扣点、联网搜索另扣、注册赠点、套餐充值、整单自助退款；**不写数字** | `billing/*`、`chat/web-search` |
| 平台范围 | Android 完整；iOS 工程保留，支付宝入口提示暂未开放、通知只做 Android | README；`billing/topup`、`notification/task-reminder` |
| 明确不做 / 暂未接入 | 服务端推送、机器人底盘/机械臂/摄像头、iOS 内购上架、手动深色开关、昵称登录 | `robot/control`、`chat/robot-tools`、`user/appearance`、`add-profile-names` 提案 |

不写：路线图、指标、用户量、人物画像（无法核实）。

### D3：design.md 大纲

| 节 | 内容 | 取证来源 |
|---|---|---|
| 设计原则 | 一个强调色加灰阶；1px 细边框代替阴影和渐变；跟随系统深浅色、无手动开关；样式集中、页面不写裸色值；新增页面先对照现有页面 | `app_theme.dart`；归档变更 `refresh-ui-style`、`add-dark-mode`；`user/appearance` |
| 令牌 | 22 个颜色角色的浅/深色值、`alipayBlue`、`AppText` 8 档、`AppRadius` 4 档 | **用脚本从 `app_theme.dart` 提取成表，不手抄** |
| 导航与页面 | 底部三标签（聊天、日历、我的）；全部路由，每个一句话说明用途 | `main.dart` 路由表；各页面文件 |
| 聊天界面约定 | `·` 开头的行渲染成任务卡片；回复禁用 Markdown；问候气泡的标签；语音按住说话的交互 | `chat/assistant-behavior`、`voice/input`；`message_bubble.dart` |
| 双语文案约定 | 界面文案在两份 ARB，后端面向用户的文案在 `i18n/messages.ts`，新增文案中英文一起写；语言入口在「我的」页和登录页 | `user/language`；`frontend/lib/l10n/`；`backend/src/i18n/` |

### D4：arch.md 大纲

| 节 | 内容 | 取证来源 |
|---|---|---|
| 系统总览 | 一张 mermaid 图（沿用 README 的图并核对）、技术栈 | README；`docs/architecture.md` §1–2；`package.json`、`pubspec.yaml` |
| 模块边界 | 后端各模块各管什么、不管什么；前端分层（pages / providers / services / models / theme / l10n） | `ls backend/src`、`ls frontend/lib`；各模块入口文件 |
| 架构红线 | 接口都在 `/api` 前缀（`/health` 例外）；默认全部要登录，`@Public()` 豁免清单；按用户查询必须带 `user_id`；点数用毫点整数、入账和扣点靠数据库条件更新恰好一次、不用 Redis；生产库不自动改表，改表走 `backend/migrations/`；密钥不进仓库、镜像、日志 | `config.yaml` 约定段，**逐条回代码核对**；`auth/session-guard`、`billing/credit-account` |
| 关键决策与理由 | NestJS 单体；SSE 流式回复；聊天和夜间排期共用同一个模型；客户端本地通知与日历同步而不做服务端推送；支付只信验签或服务端查单；联网搜索可选；模型供应商可切换 | 只写能在规格、归档变更的 design.md、代码注释里找到理由的，见 D5 |
| 部署拓扑摘要 | 区域、核心组件、三个 CloudFormation 栈、发版路径；细节只链接 | `deploy/`；`docs/architecture.md` §7；`deploy/*` 规格 |

`docs/architecture.md` 和 `docs/agent-architecture.md` 继续做流程细节导览，arch.md 不复制它们的时序和工具表，只链接。

### D5：理由只写有出处的

关键决策的「为什么」只引用能找到出处的说法：规格的 Purpose、归档变更的 `design.md`、代码里的注释。找不到出处的，只写事实、不编理由。理由放弃的方案：让子代理根据代码「推测」设计意图，推测出来的理由读起来合理但可能是错的，一旦写进权威基线就会被当成事实。

### D6：`config.yaml` 的改法

- `context` 的「文档分工」段改写为：基线（`openspec/prd.md`、`design.md`、`arch.md`）管产品范围、设计规范和架构决策；规格管各项能力的行为；README 和 `docs/` 只做概览和上手指引；冲突规则见上面 D1；创建任何 OpenSpec 文档前先读这三份。
- `context` 里界面那一段删掉具体色值和尺寸数字（`#4F6AF0`、`#F7F8F8`、`#0F1011`、`#8296F7`、圆角 12 等），改为指向 `openspec/design.md`；保留「三个标签、样式集中在 `app_theme.dart`、页面通过 `context.colors` 取值、不写裸色值、中英文文案一起写」这类行为约定。理由：色值只在 design.md 一处维护，不然 `context` 和 design.md 会各写一份。
- `rules.proposal` 增加：「Impact 必须写明是否改变 `openspec/prd.md`、`design.md`、`arch.md`；改变的话，同一个变更的任务里要包含更新它们。」
- 不加 `rules.tasks` 或 `rules.design`：提案阶段已经拦住，不重复规定。

放弃的方案：把规则写进 `rules.specs`。基线不是规格，规则放在那里会让人误以为它们要写 Requirement。

### D7：docs/ 和 README 的指引

- `docs/architecture.md`、`docs/agent-architecture.md` 开头各加一行：「架构决策与红线以 `openspec/arch.md` 为准，本文是细节导览。」
- `README.md` 文档表加一行：产品范围、设计规范、架构决策 → `openspec/prd.md`、`design.md`、`arch.md`；并把第 98 行「需求、行为与设计决策以 openspec/ 为准」保持不变，它仍然成立。
- 其余 `docs/` 文件不动。

### D8：取证与核对方式

- 先用脚本机械地拿能机械拿的：令牌、路由、模块目录、规格 Purpose、`@Public()` 使用处、迁移文件。
- 其余事实由只读子代理分头去读代码（prd、design、arch 各一路，必要时按领域再拆），每条结论必须带文件和行号；我汇总后落笔，不让子代理直接写基线。
- 基线写完后，在本文件末尾追加「逐节核对表」（结论 → 代码或规格出处），仿照 `baseline-existing-capabilities` 的做法；核实不了的内容省略，并在「未核实 / 省略」里记下。
- 每份基线控制在一次读得完的长度，上限约 250 行，超出的部分说明应该放进规格或 `docs/`。写出来的实际行数是 prd 83、design 129、arch 129，大纲里的每一节都已覆盖，不为凑篇幅加内容（提案阶段 tasks 里写的下限 150 行已去掉，只留上限）。

## Risks / Trade-offs

- **两个权威来源再次过期** → `rules.proposal` 的规则把同步工作压到提案阶段；基线只放稳定内容并用链接代替数字；规则靠自觉，剩余风险是有人写提案时忘了答。如果真发生，再单独提一个变更加检查。
- **在飞变更的内容暂时对不上主规格** → 基线按代码写，涉及 `add-profile-names`（昵称、秘书名字）、`improve-implied-completion` 和 `add-plugin-framework` 的地方只写到能力级别，不写细节；`plugin` 的规格在变更目录里，prd.md、design.md 都写明了这一点。这些变更归档后，重新核对基线有没有要改的地方，并把 `plugin` 的说明改成普通规格行（见 tasks 7.3）。
- **写基线期间 main 又有新合入** → 这次就发生了（#58）。合并后重新跑了全部机械核对，发现并改正了两处：路由和模块要补，聊天历史翻页的锚点查询已经带上 `user_id`，红线里的例外从两处减为一处。
- **基线和 `docs/` 内容重复、各改各的** → arch.md 只放边界、红线、决策，不复制导览内容，用链接。
- **令牌手抄出错** → 用脚本从 `app_theme.dart` 生成表，写完再用脚本回读比对。
- **子代理写出看似合理但错误的事实** → 每条要带出处并由我抽查；无出处的不写（D5、D8）。
- **根目录多出三个非 OpenSpec 生成的 md 文件，工具会不会报错** → 旧版也在同一位置存在过，预期无影响；tasks 里跑 `openspec validate --all` 确认。
- **篇幅膨胀成第二套规格** → D8 的篇幅上限，超出的内容改为链接。

## Migration Plan

- 没有部署动作。三份新文件、`config.yaml`、两份 docs 和 README 的小改动放在同一个 PR，用户合并。
- 回滚：revert 这个 PR。基线是文档，回滚不影响运行。
- 合并后，下一个变更起开始适用 `rules.proposal` 的新规则。

## 与旧文档的差异

- **旧 `openspec/prd.md`、`design.md`、`arch.md`（2026-12-02 删除）**：通用模板，不是 OpenSpec 生成的，涉及微信登录、微信支付、阿里云部署，导航写两个标签。新基线从当前代码重写，不继承旧版内容；旧版设计令牌当时只有主色、页面背景、卡片圆角三项和代码一致，新版令牌全部取自 `app_theme.dart`。
- **`baseline-existing-capabilities` D4（不单独写 UI 设计规范）**：前提是代码里没有集中的设计常量。`refresh-ui-style`（2026-12-04）和 `add-dark-mode` 之后这个前提不成立了，所以现在改为写 design.md。
- **`config.yaml` 现行文档分工**：「需求、设计、决策只写在 openspec/ 里」改成「基线管范围、规格管行为」；原话在有基线之后仍然成立，改的是它没说清的分层。
- **`user/appearance`、`user/language` 两份规格的「见设计文档」**：此前指向不存在的文档，现在指向 `openspec/design.md`，规格文字不改。

## Open Questions

无。

## 发现的差距（只记录，未修改）

写基线时对照代码发现的问题，按 proposal 的约定不顺手改，留给以后单独开变更：

1. **JWT 密钥有硬编码的回退值**：`jwt.secret` 没配置时回退到字面量 `default-secret`，出现在 `auth/auth.module.ts`、`auth/jwt.strategy.ts`、`auth/verification-code.service.ts`、`common/guards/jwt-auth.guard.ts`、`voice/voice-auth.ts` 五处。生产环境的密钥来自 Secrets Manager，所以线上不受影响，但配置缺失时不会报错，而是悄悄用一个公开已知的密钥签发和校验令牌。建议改成缺配置就拒绝启动，和 LLM、支付宝的做法一致。
2. **一处按幂等键查询没带 `user_id`**：iOS 内购的幂等键查询（`billing/billing.service.ts`，命中时会把已有订单返回给当前请求者，该路径目前对外不可用）。写基线之初还有聊天历史翻页锚点消息那一处，#58 合入后已经带上了 `user_id`。
3. **`billing/topup` 规格和现状不一致**：规格写同时支持 Apple IAP 和支付宝，前端没有引入内购组件，iOS 实际只有「暂未开放」的提示；后端 `POST /billing/iap/verify` 和前端 `verifyIap()` 封装还在。
4. **`task/hierarchy` 规格没有提 `source=2`**，而 `planning/nightly-batch` 规格和 `batch-compute/planned-days.ts` 把 `source=2` 当作已有夜间排期的日子（代码注释称它是历史数据）。
5. **Redis 遗留**：`backend/package.json` 的 `ioredis` 依赖和 `config.example.yaml` 的 `redis` 段没有任何代码使用。
6. **README 的架构图**少画了 Amazon Transcribe、错误分诊 Lambda 和 GitHub 三处；arch.md 的图已补上，README 的图未改。
7. **旧记录已失效**：归档变更 `baseline-existing-capabilities` 的「已知差距」第 3 条说夜间批量对用户手动日程的保护只靠提示词。现在代码里有硬保护（`planned-days.ts` 跳过已有夜间排期的日子，`manual-task-conflict.ts` 避开用户手动任务占用的时间段），该条不再成立。

## 逐节核对表

核对日期 2026-12-21，分支 `CurryXuXiaoGang/项目基线`。「脚本」指本次用脚本机械核对，脚本只放在仓库外的临时目录，不进仓库。

### prd.md

| 节 | 结论 | 出处或核对方式 |
|---|---|---|
| 1 定位 | 官方只提供 Android 安装包；个人运营不承诺长期可用；注册时自取昵称并可改昵称和秘书名字；引导页步骤 | README；`frontend/lib/pages/login/register_page.dart`；`settings_page.dart` 的 `_editNickname`、`_editAssistantName`；`users.controller.ts` 返回 `nickname`、`assistantName`；`app_zh.arb` 的 `onboarding*` 键 |
| 2 原则 1 | `/tasks` 只有 GET 和一个 `PATCH :id/completion` | `backend/src/tasks/tasks.controller.ts` 的路由装饰器列表 |
| 2 原则 2 | 声称办好无工具调用支撑时，回复不发出，纠正一次，仍不行就如实说明 | `chat/llm-tools` 规格「声称办好必须有工具调用支撑」；`backend/src/chat/claim-guard.ts` |
| 2 原则 3 | 已有夜间排期的日子整天跳过，避开手动任务占用的时间段 | `batch-compute/planned-days.ts`、`manual-task-conflict.ts`；`batch-compute.service.ts`（把 `source=1` 任务传给模型、生成任务写 `source=3`） |
| 2 原则 4 | 前端依赖只有本地通知，没有推送服务 | `frontend/pubspec.yaml`（有 `flutter_local_notifications`，没有 firebase、messaging 类依赖） |
| 2 原则 5 | 订单恰好入账一次 | `billing/alipay/alipay-orders.service.ts` 的「恰好一次入账」条件更新；`add-alipay-app-pay` 的 design D4 |
| 2 原则 6 | 音频不留存 | `voice/input` 规格「音频只经后端转发，不留存」 |
| 3 能力地图 | 主规格的 14 个领域、36 份规格全部列出，链接都存在；另有 `plugin` 一行指向变更里的 4 份规格 | 脚本：解析表格与 `find openspec/specs -name spec.md` 比对，主规格全覆盖、零缺失；`plugin` 行的 4 份规格路径在变更目录里存在 |
| 4 计费 | 回复按输出量扣点；搜索扣点；发送前检查余额；插件生成内容同样按输出量扣点 | `billing/credit.service.ts` 的 `consume`、`chargeSearch`；`chat/quota-check` 规格；`plugins/ai-news/ai-news.generator.ts`（`hasBalance`、`consume`） |
| 5 平台 | iOS 不支持支付；无内购组件；后端内购端点仍在 | `frontend/lib/providers/billing_provider.dart` 的 `paymentSupportedProvider`；`pubspec.yaml`；`backend/src/billing/billing.controller.ts` |
| 6 不做 | 机器人三模块不被引入；只跟随系统外观；登录只用邮箱和密码；插件拿不到任务（上下文只有用户编号、时区、语言、当前时间，插件模块不引用任务服务）；不连第三方账号 | `backend/src/chat/chat.module.ts`、`startup-without-zeromq.spec.ts`；`user/appearance`、`auth/password-login` 规格；`main.dart` 的 `themeMode`；`plugins/plugin.types.ts`；`add-plugin-framework` 的提案「不做的事」 |

### design.md（基线）

| 节 | 结论 | 出处或核对方式 |
|---|---|---|
| 1 原则 | 卡片、弹窗、底部弹层、按钮、导航栏 elevation 为 0；`surfaceTint` 透明；`frontend/lib` 零 `Gradient`、`BoxShadow`；`ThemeMode.system` 且无其他 `ThemeMode`；无 `fonts` 配置 | `app_theme.dart`；grep 全 `frontend/lib` 零命中；`main.dart`；`pubspec.yaml` |
| 1 例外 | 裸色值残留在头像配色表、支付宝蓝、协议页白底、若干 `Colors.transparent` | grep `Color(0x`、`Colors.` |
| 2 令牌 | 22 个颜色角色、8 档字号、4 档圆角、支付宝蓝 | 脚本从 `app_theme.dart` 提取，并回读 design.md 的表逐项比对，零差异 |
| 2 用途列 | 各角色、字号、圆角的用途 | 抽查 `successSoft`、`onInkWeak` 确有页面使用；`textWeak`、`ink`、`micro`、圆角 `md`、`lg` 取自 `app_theme.dart` 的主题装配；其余见「未核实」 |
| 3 导航与页面 | 三标签、18 条路由（合并 #58 后新增 4 条插件路由）、守卫规则 | `widgets/main_scaffold.dart`；`main.dart`；脚本比对路由路径集合，18 对 18 完全一致 |
| 5 插件界面 | 抽屉入口、八种积木、聊天卡片、外部链接、每日卡片 | `chat_page.dart` 的 `drawer`、`plugin_drawer.dart`；`backend/src/plugins/plugin-output.ts` 的积木类型；`models/plugin_page.dart` 的 `UnsupportedBlock`；`message_bubble.dart`；`services/link_opener.dart`、`plugin_daily_cards.dart` |
| 4 聊天界面 | `·` 行渲染成任务卡片；提示词禁用 Markdown；按住说话交互 | `message_bubble.dart` 的行解析；`backend/src/chat/prompts/system-prompt.zh.ts`、`system-prompt.en.ts` 的「禁止」节；`voice_mic_button.dart`、`chat_page.dart` |
| 6 双语 | 两份 ARB 键完全一致（脚本比对，合并 #58 后重新比对仍一致），测试强制一致；后端文案结构；语言选择顺序 | `frontend/test/l10n_parity_test.dart`；`backend/src/i18n/messages.ts`；`providers/language_provider.dart` |

### arch.md

| 节 | 结论 | 出处或核对方式 |
|---|---|---|
| 1 总览图与技术栈 | 图里每个节点都能在代码或模板里找到；README 的图缺三处 | `voice/`、`deploy/cfn/ops.yaml`、`feedback/`；`pubspec.yaml`、`backend/package.json` |
| 2 后端模块 | 路由前缀和模块依赖（含合并 #58 后新增的 `plugins`，`chat` 多依赖它） | 脚本解析各 `*.module.ts` 和控制器；`AppModule` 的引入清单里有 `PluginsModule`、没有 `robot`、`arm`、`camera` |
| 5 外部依赖：S3 | 每日AI新闻读 S3，云端只读 `news-data/` 前缀，没配置时插件返回「新闻来源未配置」 | `plugins/ai-news/ai-news.source.ts`；`deploy/cfn/app.yaml` 的 `read-ai-news-data` 策略；`backend/config.example.yaml` 的 `ai_news` 说明 |
| 3 红线 | 9 条，出处见表 | 红线 1–7 即任务 1.3 核对的 7 条；第 8 条（机器人模块不得被引入）出自 `startup-without-zeromq.spec.ts`；第 9 条（插件边界）出自 `plugins/` 的 `plugin-output.ts`、`plugin-runtime.ts`、`plugin.types.ts`，来源规格在 `add-plugin-framework` 里 |
| 4 关键决策 | 8 句引文逐字出现在所引的归档变更 `design.md` 里（引文去掉了原文的加粗标记） | 脚本：逐句做子串比对，全部命中；没有成文理由的决策只记事实 |
| 5 外部依赖 | 没配置时的行为 | `llm.service.ts`、`search.service.ts`、`email/email-sender.factory.ts`、`billing/alipay/alipay.service.ts`、`add-user-feedback` 的 design |
| 6 部署 | 区域、三栈资源类型、三个工作流和合并后的路径 | `.github/workflows/*.yml`、`deploy/cfn/*.yaml`；`ci.yml` 里的 `ci-ok`；`deploy/branch-protection` 规格 |

**取证过程中被纠正的地方**：三路子代理的报告都被抽查过，发现并改正了这些错误：design 一路说 `successSoft`、`onInkWeak` 没有页面使用（实际有）、说任务详情页可编辑（实际只读，只能勾选）、把「点数」写成「积分」；arch 一路给出的点数扣减「引文」是中文转述而不是原文（已改成归档文件里的英文原句）；prd 一路把反馈入口写成「关于页」（实际在「我的」页），并报了几个具体数字，这些数字都没有进入基线。

## 未核实 / 省略

- Amazon Transcribe 和 Apple 内购验证在没配置时的行为：没读到足够内容，arch.md 里写「未核实」。
- design.md 令牌表「用途」列里的大部分角色用途来自子代理的报告，只抽查了上面列出的几项；用途只影响说明，不影响色值（色值由脚本保证）。
- `message_bubble.dart` 里任务卡片的具体样式（竖线、底色、圆角）没有复核，design.md 只写了「渲染成任务卡片」。
- `deploy/README.md` 里个别行是否已按归档变更 `triage-issues-in-own-repo` 更新：没有核对，基线不涉及。
- 联网搜索、语音、双语这三项最近的变更在线上的人工验证状态（见项目记忆里的待办）：不在本变更范围，基线只写代码和规格里的现状。
- 在飞变更 `add-profile-names`、`improve-implied-completion`、`add-plugin-framework` 还没归档：prd.md 对昵称和秘书名字只写到能力级别；`plugin` 的规格在变更目录里，归档后要把 prd.md、design.md 里相关的说明改成指向主规格（任务 7.3）。
- 插件相关的关键决策（官方插件在进程内实现却走和第三方同一套接口等）在 `add-plugin-framework` 的 design 里有成文理由，但它还没归档、路径会变，所以 arch.md 的「关键决策」表暂不收录，归档后补。
