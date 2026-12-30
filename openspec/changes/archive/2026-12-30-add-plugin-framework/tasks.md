## 1. 后端：表结构与插件运行时

- [x] 1.1 新增迁移 `backend/migrations/<日期>-plugins.sql`：建 `plugin_installations`（主键 `(user_id, plugin_id)`、`installed_at`）、`plugin_ai_news_digests`（主键 `user_id`、`digest_date`、`status`、`items`、`output_tokens`、`generated_at`、`claimed_at`），给 `chat_messages` 加可空的 `plugin_cards jsonb`；补实体并注册到 `app.module.ts`。验证：`cd backend && npx vitest run src/plugins/plugins.migration.spec.ts` 通过——两张表的列、主键和 `status` 的取值约束都对，`plugin_cards` 可空，连续执行两次不报错，文件小于 5 KB（显示 skipped 说明没连上库，不算通过）
- [x] 1.2 实现说明书检查：页面、动作结果、聊天卡片三种格式，八种积木的判别联合，丢弃多余字段，长度和数量上限，只允许 `https:` 链接，整体不超过 64 KB，不合格时抛出带原因的错误。验证：`npx vitest run src/plugins/plugin-output.spec.ts` 通过——每种积木的合格样例都能通过，不认识的积木被拒，`http://` 链接被拒，多余字段被去掉，聊天卡片里出现按钮行被拒，超长标题、卡片超过 50 张、按钮超过 3 个、超过 64 KB 都被拒，动作编号 `app:open_detail` 通过而其他 `app:` 开头的被拒
- [x] 1.3 实现插件方接口、登记处和运行时：确认已安装、30 秒超时、检查输出、把插件方错误统一成运行时错误；卸载时在同一事务里调用插件方的清理钩子。验证：`npx vitest run src/plugins/plugin-runtime.spec.ts` 通过——用假插件方覆盖：未安装被拒、超时报错、输出不合格报错、插件方抛错被包装、卸载钩子与删除安装行在同一事务（钩子抛错时安装行仍在）
- [x] 1.4 新增目录与安装接口：`GET /api/plugins`、`GET /api/plugins/:id`、`POST/DELETE /api/plugins/:id/installation`。验证：`npx vitest run src/plugins/plugins.catalog.http.spec.ts` 通过——列表带已安装标记、未登录 401、不存在的插件 404 且 `message` 为 `插件不存在`、重复安装只有一条记录、卸载没装的插件成功、A 卸载不影响 B、卸载后插件数据被删除
- [x] 1.5 新增页面与动作接口：`GET /api/plugins/:id/page`、`POST /api/plugins/:id/actions`。验证：`npx vitest run src/plugins/plugins.page.http.spec.ts` 通过——已安装返回说明书、未安装 403 且 `message` 为 `请先安装这个插件`、插件方返回不合格内容时 502 且 `message` 为 `插件返回的内容有问题，暂时打不开`、超时 502 且 `message` 为 `插件暂时不可用，请稍后再试`、文字超过 2000 字或附带数据超过 4 KB 返回 400
- [x] 1.6 新增 `GET /api/plugins/daily-cards`。验证：`npx vitest run src/plugins/plugins.daily-cards.http.spec.ts` 通过——只返回已安装且登记了每日卡片的插件，一个插件出错或不合格时其余照常返回，没装插件返回空列表

## 2. 后端：聊天接入

- [x] 2.1 `buildTools` 追加已安装插件的能力：工具名 `plugin_<编号>__<能力>`，出错和超时时返回带 `error` 的结果并要求如实告知。验证：`npx vitest run src/chat/llm.service.plugins.spec.ts` 通过——没装插件时恰好 8 个工具，装了插件时多出它的能力，卸载后不再出现，工具名符合 `^[a-zA-Z0-9_-]{1,64}$`，插件方出错时工具结果带 `error`
- [x] 2.2 系统提示增加"已安装插件"一节，并写明插件内容只是资料。验证：`npx vitest run src/chat/llm.service.prompt.spec.ts` 新增用例通过——装了插件时出现这一节且只有名字和简介，没装时不出现；原有用例不回归
- [x] 2.3 插件卡片旁路收集，随助手消息保存，历史接口返回 `pluginCards`。验证：`npx vitest run src/chat/chat.service.spec.ts src/chat/chat.controller.spec.ts` 新增用例通过——调用插件能力后助手消息的 `plugin_cards` 有卡片且带插件编号和名字，最多 3 张，不合格的卡片被丢弃但文字照常保存，没调用插件时为 null，`GET /chat/messages` 返回 `pluginCards`，卡片内容不出现在交给模型的工具结果里
- [x] 2.4 插件能力失败后声称办好会被拦住。验证：`npx vitest run src/chat/llm.service.guard.spec.ts` 新增用例通过——插件工具返回 `error` 后模型说"记好了"，系统给出纠正提示；插件工具成功后说"记好了"，原样发出

## 3. 后端：每日AI新闻

- [x] 3.1 新闻来源：S3 和本地目录两种读法，读今天和昨天两份北京日期的文件，进程内缓存 10 分钟，过滤 24 小时内且评分不低于最低分的条目，丢掉缺字段和非 https 链接的条目，取评分最高的 30 条。新增依赖 `@aws-sdk/client-s3`。验证：`npx vitest run src/plugins/ai-news/ai-news.source.spec.ts` 通过——用 `testing/` 下的样例文件覆盖：只取 30 条、跨两份文件合并、24 小时外的被丢、低分被丢、一份文件缺失时用另一份、两份都缺失返回空列表、S3 返回 403/404 时按读不到处理（S3 客户端用假实现）
- [x] 3.2 每人一行的抢占：新的一天、失败、生成超过 2 分钟未完成时可以重新抢占，否则返回现有那一份或"正在生成"。验证：`npx vitest run src/plugins/ai-news/ai-news.digest.spec.ts` 通过（真实数据库）——同时两次抢占只有一次成功，`ready` 当天不能再抢，`failed` 可以重新抢，`generating` 超过 2 分钟可以重新抢，换日后覆盖旧的那一份
- [x] 3.3 生成与扣点：没有候选时不调用模型、不扣点、不保存；余额为零时不调用模型；生成时模型不带工具；丢掉链接不在候选里的条目，一条不剩按失败；成功后写成 `ready` 再按 ⌈token/4500⌉ 扣点并记消费流水；扣点失败只记日志。验证：`npx vitest run src/plugins/ai-news/ai-news.generate.spec.ts` 通过（假模型 + 真实数据库），覆盖以上每一种情况，以及"返回已有的那一份不扣点"
- [x] 3.4 插件方：登记表（每日卡片、一项能力"查看今日 AI 新闻"）、首页（已生成、未生成带"生成今日新闻"按钮、四种提示）、"生成"动作、每日卡片（标题"今日 AI 新闻"和四种提示文案）、能力结果（标题和说明 + 卡片）、卸载钩子删除该用户的那一行。验证：`npx vitest run src/plugins/ai-news/ai-news.provider.spec.ts` 通过，所有输出都能通过 1.2 的检查，文案与规格逐字一致
- [x] 3.5 配置与注册：`ai_news` 配置一节写进 `backend/config.example.yaml`，`source=s3` 缺少桶名时插件返回"新闻来源未配置"而不是让后端启动失败；在插件模块里注册每日AI新闻。验证：`npx vitest run src/plugins/plugins.module.spec.ts` 通过——缺配置时模块能启动，登记处里有 `ai-news`

## 4. 后端：注销清理与整体

- [x] 4.1 注销清理：`PERSONAL_TABLES` 加 `plugin_installations`、`plugin_ai_news_digests`，`purge-entities.ts` 加对应实体。验证：`npx vitest run src/users/account-purge.service.spec.ts src/users/users.delete-account.http.spec.ts` 新增用例通过——注销后这两张表里该用户的行不存在，其他用户的不受影响，04:00 补扫也会清掉
- [x] 4.2 后端整体通过。验证：`cd backend && npm test && npm run lint && npm run build` 全部成功，原有测试不回归

## 5. 前端：数据层

- [x] 5.1 模型：插件摘要和详情、页面说明书和积木、聊天卡片；`ChatMessage` 增加 `pluginCards`（可空）和 `isPluginDailyCard`。验证：`cd frontend && flutter test test/plugin_models_test.dart` 通过——每种积木都能解析，不认识的积木解析成"不支持"占位而不抛错，老格式的历史消息（没有 `pluginCards`）照常解析
- [x] 5.2 `ApiService` 新增插件接口调用（列表、详情、安装、卸载、页面、动作、每日卡片）。验证：`flutter test test/plugin_api_test.dart` 通过——路径、方法、请求体正确，403/404/502 抛出带中文 `message` 的错误，`errorMessageOf` 能取到
- [x] 5.3 `pluginsProvider`：持有目录和安装状态，安装和卸载后刷新，失败时保持原状态并抛错。验证：`flutter test test/plugins_provider_test.dart` 通过
- [x] 5.4 新增 `url_launcher`，封装"用系统浏览器打开链接"，打不开时提示"打不开这个链接"。验证：`flutter test test/plugin_link_opener_test.dart` 通过（注入假的启动器，断言用的是 `externalApplication`），`flutter pub get` 后 `pubspec.lock` 已更新

## 6. 前端：界面

- [x] 6.1 积木渲染组件：八种积木各一个，样式只用 `context.colors`、`AppText`、`AppRadius`；聊天卡片只画三种积木。验证：`flutter test test/plugin_block_view_test.dart` 通过——每种积木的关键文字都显示，卡片链接点击调用链接打开器，浅色和深色主题下都能渲染
- [x] 6.2 通用插件页 `/plugin/:id`：加载中、失败带"重试"、动作等待时不可再次提交、提示用底部提示条显示，`app:open_detail` 在本地打开详情页而不请求服务端。验证：`flutter test test/plugin_page_test.dart` 通过，覆盖以上五点和输入框提交带文字
- [x] 6.3 插件列表页 `/plugins` 和详情页 `/plugins/:id`：列表显示安装状态和是否需要连账号，详情显示三块说明，安装后按钮变为"打开"和"卸载"，失败时提示并保持原状态。验证：`flutter test test/plugin_catalog_pages_test.dart` 通过
- [x] 6.4 聊天页抽屉：标题栏左侧按钮打开抽屉，列出已安装插件，点击打开插件页，底部有"全部插件"和"管理插件"，没装插件时显示"还没有安装插件"；日历页和"我的"页没有这个按钮。验证：`flutter test test/chat_plugin_drawer_test.dart` 通过
- [x] 6.5 "我的"页"插件"分区（在"助手设置"之后，显示已安装数量）和管理页 `/settings/plugins`：卸载前确认，取消不发请求。验证：`flutter test test/settings_plugins_test.dart` 通过
- [x] 6.6 聊天气泡画插件卡片：在文字下方按顺序画，顶部显示插件名，底部"打开插件"（已安装打开插件页，未安装打开详情页）。验证：`flutter test test/message_bubble_plugin_card_test.dart` 通过，没有卡片的消息渲染与改动前一致
- [x] 6.7 每日卡片：问候之后请求，同一台设备同一天只显示一次，失败不记为已显示，没装插件不显示，卡片带"每日卡片"标签、不进 TTS。验证：`flutter test test/chat_daily_cards_test.dart` 通过，覆盖以上每一点
- [x] 6.8 前端整体通过。验证：`cd frontend && flutter analyze --no-fatal-infos --no-fatal-warnings && flutter test` 全部成功，不新增 error，原有测试不回归

## 7. 云端、文档与上线

- [x] 7.1 `deploy/cfn/app.yaml` 的任务角色加 ai-daily 桶 `news-data/*` 的 `s3:GetObject`（桶名作为栈参数），`deploy/README.md` 写明迁移文件、新配置项、以及改任务角色后 CI 卡住时的处理步骤。验证：`git diff deploy/` 里只有这条权限和参数；`deploy/README.md` 能找到新迁移文件名和 `ai_news` 配置说明
- [x] 7.2 同步文档：`docs/architecture.md`（插件模块）、`docs/agent-architecture.md`（插件工具、系统提示一节、插件卡片）、`docs/database.md`（两张新表和 `plugin_cards` 列）、`docs/configuration.md`（`ai_news`）、`README.md` 功能概览。验证：`grep -rn "8 个" docs/agent-architecture.md` 的每一处都已说明插件能力；`grep -n "plugin_installations" docs/database.md` 有结果
- [x] 7.3 变更文档校验。验证：`openspec validate add-plugin-framework --strict` 通过
- [ ] 7.4 真机验证（需要用户配合）：用自己的账号安装「每日AI新闻」，打开聊天页看到卡片并被扣 1 点；在聊天里问"今天有什么 AI 新闻"得到卡片；卸载后再装会重新生成；把界面切到 English，抽屉、插件页和卡片上的固定文字都是英文，第二天的新闻是英文。验证：用户确认以上每一步，并在点数流水里看到对应的消费记录（归档时未完成：2026-12-30 主人让先归档。中文界面里装上、看卡片、问新闻主人一直在用；英文界面的新闻和点数流水没有专门核对过。）
- [x] 7.5 上线顺序：先合并后端（迁移自动执行），再由管理员更新应用栈和 Secrets Manager 里的 `ai_news` 配置并重启，最后发客户端。推送、开 PR 之前征得用户同意。验证：线上 `GET /api/plugins` 返回「每日AI新闻」，CloudWatch 日志里没有"新闻来源未配置"（2026-12-22 已上线，新闻桶的配置补好以后一直能取到；2026-12-30 查近 10 天线上日志，没有"新闻来源未配置"。）
- [x] 7.6 归档顺序与归档后的修改：本变更必须在 `add-web-search`、`add-ui-i18n-language` 和 `add-profile-names` 归档之后再归档（`chat/llm-tools` 的增量以联网搜索那版为基础；`plugin/*` 引用了 `user/language`；`user/profile-settings` 的「账户注销」以 `add-profile-names` 的版本为基础，含秘书名字）。归档之后改 `openspec/specs/chat/llm-tools/spec.md` 的 Purpose，写明"8 个固定工具、联网搜索启用时的 `web_search`，加已安装插件的能力"；`openspec/config.yaml` 项目背景补一句插件机制，属于工作流配置，动手前单独征得用户同意。验证：归档前 `ls openspec/changes/archive | grep -E "add-web-search|add-ui-i18n-language|add-profile-names"` 三个都有结果；归档后 `grep -n "已安装插件" openspec/specs/chat/llm-tools/spec.md` 有结果，且同一文件里仍有 `web_search`（2026-12-30：前三个早已归档，本变更排第一个。Purpose 已改；`openspec/config.yaml` 那句由主人决定，没有改。`legal/consent` 和「账户注销」两份增量没有并入：前者 2026-12-26 随登录拆分移到 curryxu 仓库的 `legal-documents`，隐私政策里已写明插件保存的数据；后者改成了「注销在登录服务发起、秘书清除数据」，里面已含插件安装记录和插件数据。）

## 8. 合入 main 后的整合（联网搜索、中英文界面）

- [x] 8.1 合入 main（#53–#57），解决 9 个文件的冲突：`LlmService` 构造参数加上 `SearchService`、`CreditService`，插件桥仍是可选的最后一个参数；`buildTools`、`buildSystemPrompt`、`streamChat` 的语言参数排在插件参数之前；`PromptContext.pluginSection` 插进中英文两份模板；纠正提示里插件那句放进 `claim-guard.ts` 的两种语言；`app.yaml` 两条策略都保留。验证：`cd backend && npm test && npm run lint && npm run build` 全部成功；`cd frontend && flutter test` 只剩 `no_hardcoded_cjk_test` 和"英文界面下'我的'页没有汉字"两项失败，由 8.5 解决
- [x] 8.2 登记表文字改成中英文两份：名字、图标上的字、简介、说明、"数据存在哪"、"它会"、"它碰不到"、能力说明都是 `{ zh, en }`；登记处检查两种语言都在、长度和图标规则都满足，缺了报出插件编号和字段；用户上下文带 `language`；目录、详情、每日卡片的插件名和交给模型的工具说明按请求语言取；插件接口的报错走 `messages.ts`。验证：`cd backend && npx vitest run src/plugins/plugin-registry.spec.ts src/plugins/plugins.catalog.http.spec.ts src/plugins/plugins.page.http.spec.ts` 新增用例通过——`Accept-Language: en` 时「每日AI新闻」的名字是 `Daily AI News`、图标上的字是 `AI`；英文请求不存在的插件返回 404 且提示为英文；缺英文简介的登记表被拒且错误里写明字段；中文请求的响应与改动前逐字一致
- [x] 8.3 每日AI新闻的固定文字（卡片标题、四种提示、"生成今日新闻"按钮、扣点说明、生成时间）按 `ctx.language` 给出，生成时间按用户时区显示；"已安装插件"一节和出错时的 `error` 文字按对话语言给出。验证：`npx vitest run src/plugins src/chat/llm.service.prompt.spec.ts src/chat/llm.service.plugins.spec.ts src/chat/prompts/system-prompt.spec.ts` 新增用例通过——英文时每日卡片标题、四种提示和首页按钮都是英文；英文系统提示的插件一节没有汉字；没装插件时中文黄金文件不变
- [x] 8.4 新闻按请求语言生成：提示词写明目标语言；英文标题截到 80 个字符、说明截到 160 个字符，来源名字原样；当天已有一份时换语言请求直接返回它，不调用模型、不扣点。验证：`npx vitest run src/plugins/ai-news/ai-news.generate.spec.ts` 新增用例通过——英文请求时交给模型的提示词要求英文输出；英文超长字段被截到上限；已有 `ready` 的中文一份时，英文请求返回这一份，模型没被调用，余额不变
- [x] 8.5 前端插件相关的界面文字全部迁到 `lib/l10n/app_zh.arb` 和 `app_en.arb`：抽屉、插件列表、详情、通用插件页、积木、聊天卡片、每日卡片、"我的"页插件分区和管理页、链接打不开的提示；改完运行 `flutter gen-l10n`。验证：`cd frontend && flutter test test/no_hardcoded_cjk_test.dart test/l10n_parity_test.dart test/settings_reminder_test.dart` 通过；插件相关的每个测试文件各加一个英文界面用例，断言界面上除服务端返回的内容外没有汉字
- [x] 8.6 整合后整体通过。验证：`cd backend && npm test && npm run lint && npm run build` 全部成功；`cd frontend && dart analyze --no-fatal-warnings && flutter test` 全部成功（中文路径下 `flutter analyze` 会崩溃，本机用 `dart analyze`，CI 照常跑 `flutter analyze`）；`openspec validate add-plugin-framework --strict` 通过
- [x] 8.7 再次合入 main（#59–#73），解决 4 个文件的冲突（`package-lock.json` 以 main 为准、用 `npm install --legacy-peer-deps` 补上 `@aws-sdk/client-s3`）；英文插件数量的复数改用 `{count}`（跟上 #60 的闸门）。验证：`cd backend && npm ci --legacy-peer-deps` 成功；`cd frontend && flutter test test/l10n_plural_test.dart` 通过
- [x] 8.8 插件能力声明会不会改动数据：`PluginCapability.changesData` 必填，登记处检查；`PluginChatBridge.dataChangingToolNames(providers)` 返回会改动数据的插件工具名；`streamChat` 把它们和任务修改工具一起算作"成功改动过"；"查看今日 AI 新闻"声明为只读。验证：`cd backend && npx vitest run src/plugins/plugin-registry.spec.ts src/chat/llm.service.plugins.spec.ts src/chat/llm.service.guard.spec.ts` 新增用例通过——没声明 `changesData` 的能力被拒；`dataChangingToolNames` 只含 `changesData: true` 的能力；会改动数据的插件工具成功后说"记好了"原样发出；只成功调用过 `query_tasks` 和只读插件工具时说"已经帮你删了"被纠正一次
- [x] 8.9 协议补上插件：隐私政策（中英文）新增"插件信息"、使用目的、保存期限两行、DeepSeek 一行；用户协议（中英文）服务清单加"插件（可选）"；`LEGAL_CURRENT_VERSION` 升到 `2026-12-23`（V2.2，叠加在 main #78 的 V2.1 之上）。验证：`cd backend && npx vitest run src/legal` 通过——版本号为 `2026-12-23`，四份文档标 V2.2 和 2026年12月23日（英文 December 23, 2026），V2.1 的说明保留在「此前」里，隐私政策写明插件安装记录、新闻摘要只留最近一天、卸载或注销时删除，用户协议的服务清单有插件，英文版没有汉字
- [x] 8.10 再次合入 main（#77–#78）：协议四份文件先采用 main 的 V2.1，插件信息叠加为 V2.2；`privacy-profile-names.spec.ts` 里写死「本次更新是 V2.1」的四条用例改为检查 V2.1 的说明保留在「此前」里。验证：`cd backend && npx vitest run src/legal` 全部通过
