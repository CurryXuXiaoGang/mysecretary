## 1. 数据库、配置、常量

- [x] 1.1 新增迁移 `backend/migrations/2026-12-22-test-account.sql`：`users` 加 `is_test boolean NOT NULL DEFAULT false`，再建部分唯一索引（只在 `is_test` 为真时唯一），全部可重复执行；`User` 实体加 `isTest`。验证：新增迁移测试（仿 `profile-names.migration.spec.ts`）断言列和索引存在、连续执行两次不报错、插入第二个 `is_test` 行被拒绝
- [x] 1.2 把迁移写进 `deploy/README.md` 的迁移表和 `docs/database.md`（`users` 的字段说明）。验证：两处都能搜到文件名和 `is_test`
- [x] 1.3 新增配置项 `test_account.owner_user_ids`（用户编号，字符串或数字都认，缺省视为空），写进 `backend/config.example.yaml`、`docs/configuration.md`，并提供读取名单的小服务。验证：单元测试覆盖数字、字符串、空数组、缺省、不是数组五种输入（仿 `feishu.client.spec.ts` 里 `allowed_user_ids` 的几条）
- [x] 1.4 把新用户赠点数抽成常量，`initNewUser` 和后面的清空共用，数值保持 50 不变。验证：现有 `billing` 的点数测试全部通过，新增一条断言常量值

## 2. 后端：切换与会话

- [x] 2.1 新增模块 `test-account` 并挂进 `AppModule`：提供「取或创建测试账户」，创建时昵称「测试账户」、无邮箱无密码、`status=1`、时区和语言取自发起者、赠初始点数；并发创建靠唯一索引兜底，冲突时重读。验证：单元测试覆盖首次创建、复用、两个并发首次调用只产生一行（`auth/test-account` 前三个场景）
- [x] 2.2 新增 `POST /test-account/switch`（不标 `@Public()`）：名单内且自己不是测试账户才签发令牌并返回登录同形的响应，其余 403，名单没配或为空时 403。验证：HTTP 测试覆盖 `auth/test-account`「只有名单里的用户能切换到测试账户」的五个场景，并断言 `@Public()` 白名单不增加（`auth/session-guard` 的白名单测试仍然通过）
- [x] 2.3 会话规则例外：`isSessionRevoked` 对 `is_test` 账户不再因无邮箱而失效，刷新同样放行，`status` 不为 1 仍失效。验证：补 `session-guard`、`password-login` 修改规格里的新增场景测试（测试账户通过、旧微信账户仍 401），现有的 `session.util` 测试全部通过
- [x] 2.4 `GET /users/me` 和 `POST /auth/login` 响应的用户资料增加 `isTestAccount`、`canUseTestAccount`；`DELETE /users/me` 对测试账户返回 403 且不改任何数据。验证：HTTP 测试覆盖 `auth/test-account`「当前用户资料带出两个标记」三个场景和 `user/profile-settings`「测试账户不能注销」，原有字段不变
- [x] 2.5 回归测试：测试账户没有邮箱和密码摘要，任何邮箱、任何密码登录都得不到它的令牌，找回密码和注册验证码也不会指向它。验证：`auth/test-account`「无法用密码登录」场景的测试通过

## 3. 后端：清空

- [x] 3.1 先对一遍 `add-feishu-notes-plugin`、`add-plugin-framework` 合并后的表清单。把 `AccountPurgeService` 的 `PERSONAL_TABLES` 抽成可共用的清单，注销沿用全表，测试账户用「全表减去 `plugin_connections` 和 `plugin_feishu_notes_targets`」。验证：现有 `account-purge.service.spec.ts` 和 `users.delete-account.http.spec.ts` 全部通过（注销行为不变），新增断言：保留项恰好是这两张表
- [x] 3.2 实现清空服务：同一个事务里删数据、恢复资料（昵称「测试账户」，秘书名字、头像、习惯清空，问候和作息时段、朗读开关回默认，时区、语言、协议记录不动）、点数恢复到初始值并记 `test_account_reset` 流水（差额为零不记，余额高于初始值时记负数）。验证：覆盖 `user/test-account-reset` 前两条要求的全部场景，含「只清测试账户」「失败整体回滚」
- [x] 3.3 新增 `POST /test-account/reset`，只有测试账户自己能成功，其他账户 403，不经过点数检查。验证：HTTP 测试覆盖「我的页按钮和接口也能清空」的三个场景，含余额为 0 时仍成功
- [x] 3.4 每天 `Asia/Shanghai` 04:00 自动清空（测试账户不存在时什么也不做，失败只记错误日志）。验证：测试里直接调用定时方法覆盖「清空」「不存在」「失败」三种情况，并断言 cron 表达式是 `0 4 * * *`
- [x] 3.5 聊天工具：测试账户多一个 `reset_test_account`（说明里写明只在明确要求清理、清空、重置时调用），普通账户没有；`sync_calendar` 对测试账户返回「测试账户不写系统日历、不发通知」。验证：工具目录测试覆盖三种组合（普通 8 个、普通加联网搜索 9 个、测试账户 9 个或 10 个）；系统提示词黄金文件测试不改文件仍通过
- [x] 3.6 声称办好检查：`reset_test_account` 成功算修改类工具；认「已清理」「清空好了」「清掉了」「重置好了」和英文 "cleared"、"wiped"、"reset" 这类说法。验证：`claim-guard` 新增测试覆盖 `user/test-account-reset` 最后一条要求的三个场景，现有 `claim-guard` 测试全部通过
- [x] 3.7 清空发生在聊天一轮中间时，随后保存助手回复、记点数不报错，聊天里只剩这条回复。验证：集成测试模拟模型调用 `reset_test_account` 后继续回复，断言聊天记录只有一条助手消息、余额为初始值减去本轮扣点；如果本轮用户消息被删导致保存失败，让工具在本轮结束之后才真正清空，并更新这条任务

## 4. 后端：夜间排期与插件

- [x] 4.1 夜间排期只处理 `status=1` 且 `is_test` 为假的用户。验证：`planning/nightly-batch` 新增的「测试账户被跳过」场景测试：测试账户有年、月、周任务时不调用模型、不写日志
- [x] 4.2 先对一遍 `add-plugin-framework`、`add-feishu-notes-plugin` 合并后的代码。`PluginRegistry.availableTo` 多收「是不是测试账户」：是的话，对有 `isAvailableTo` 的插件在主人名单里逐个问，任一为真就放行；`PluginUserContext` 加 `isTestAccount`，运行时填充。验证：`plugin/test-account` 可见性要求的四个场景测试通过，普通账户的可见性测试全部不变
- [x] 4.3 飞书写入前缀：在 `writeNote` 入口，测试账户的标题加「【测试账户添加】」，聊天的 `add_note`（含没给标题时取内容前 20 个字）和插件页添加两条路径都覆盖，返回的卡片标题与写入一致，内容、标签、来源不动。验证：`plugin/test-account` 前缀要求的五个场景测试通过
- [x] 4.4 集成测试：清空后飞书连接和笔记表位置仍在、安装记录没了；重新安装后插件显示已连接，记笔记写进原来的表且不新建表。验证：`plugin/test-account`「清空之后飞书笔记照常写进原来的表」场景测试通过，并断言清空没有调用飞书客户端的任何删除或撤销方法
- [x] 4.5 后端文案：`reset_test_account` 返回给模型的结果文字和 `sync_calendar` 的测试账户提示，中英文一起写进 `backend/src/i18n/messages.ts`（前缀「【测试账户添加】」是固定中文数据，不进文案表）。验证：i18n 现有的中英文对齐测试通过

## 5. 前端

- [x] 5.1 `AppUser` 加 `isTestAccount`、`canUseTestAccount`（缺省为假），`ApiService` 加切换和清空两个调用。验证：模型解析的单元测试覆盖字段缺省和为真两种情况；`dart analyze` 无新增告警（中文路径下不用 `flutter analyze`）
- [x] 5.2 `ApiService` 令牌另存：进入测试模式时先写 `owner_*` 再写当前令牌，切回时反过来；刷新令牌被拒时，存在另存令牌就换回我的令牌并通知界面，不再 `deleteAll()`；没有另存令牌时沿用原来的行为。验证：单元测试（假存储、假适配器）覆盖 `user/test-account-mode` 里「另存」「切回」「切换失败」「会话失效退回」「没有可切回的令牌」五个场景
- [x] 5.3 `AuthNotifier` 增加切换、切回、清空三个动作：成功后失效聊天、日历、点数、插件列表这几个 Provider，落到聊天页；对 `frontend/lib/providers/` 下每个 `StateNotifierProvider` 逐个判断是用户相关还是设备级，结论写进测试注释。验证：Provider 测试断言切换后聊天、日历、点数、插件列表都不含上一个账户的数据，语言和提醒状态不受影响
- [x] 5.4 全局横条：在 `MaterialApp.router` 的 `builder` 里包一层，横条处理状态栏的顶部安全区，下面的页面去掉重复的顶部内边距；文案「测试账户 · 每天 04:00 自动清空」「切回我的账户」。验证：widget 测试断言测试模式下 `/chat`、`/billing`、`/task/:id` 都有横条，普通模式没有；对照 `design.md` 第二张线框的编号 7 和 `mockups/settings.html` 的编号 2，颜色只用令牌，深浅色各看一遍
- [x] 5.5 「我的」页：按 `canUseTestAccount` 加「切换到测试账户」；测试模式下「账户」分组换成「切回我的账户」「清空测试数据」（清空先确认），隐藏「退出登录」「注销账户」「系统日历权限」「任务提醒」，原位置换一行说明；没有另存令牌时显示「退出登录」代替「切回我的账户」。验证：widget 测试覆盖 `user/test-account-mode` 里「入口」「账户分组」「日历权限和任务提醒两行不显示」「用按钮清空」「取消清空」场景；对照 `mockups/settings.html` 的编号 1、3、4、5、6 和 `design.md` 前两张线框
- [x] 5.6 三个出口关门：测试模式下 `calendar_provider.dart` 里写系统日历和重排通知的两次调用都不执行，`task_reminder_provider.dart` 的开关路径不执行；切换和切回不调用 `clearAll`。验证：provider 测试断言测试模式下聊天完成、日历初始化、勾选、删除都不调用同步和调度，普通模式下行为不变；`calendar/sync` 和 `notification/task-reminder` 现有测试全部通过
- [x] 5.7 测试模式下点开属于我的任务的通知：详情页显示任务不存在的提示，不崩溃，不自动切回。验证：现有 `task_detail_load_test.dart` 已覆盖（「服务端说任务已不存在（200 + error）：显示「任务不存在」，不崩溃」），未改代码
- [x] 5.8 聊天流里收到 `reset_test_account` 成功的 `tool_result` 后，客户端按 5.3 的方式整体刷新，余额显示初始值。验证：聊天 Provider 测试喂入该事件，断言触发刷新
- [x] 5.9 中英文文案一起写进 `app_zh.arb`、`app_en.arb`，包括横条、四个新行、清空确认对话框、任务不存在提示、切换失败提示。验证：`frontend/test/l10n_parity_test.dart` 通过

## 6. 基线文档和手册

- [x] 6.1 `openspec/prd.md`：能力地图补上 `auth/test-account`、`user/test-account-reset`、`user/test-account-mode`、`plugin/test-account`，第 6 节补「测试账户只是作者自用的内部工具，不是给用户的功能」。验证：新增的规格路径在能力地图里都能搜到
- [x] 6.2 `openspec/arch.md`：模块表加 `test-account`，更新 `auth`、`users`、`chat`、`plugins`、`batch-compute` 的依赖和职责列；红线表不变。验证：模块表和 `design.md` 的影响范围图一一对应
- [x] 6.3 `openspec/design.md`（界面基线）：第 3 节 `/settings` 一行补上测试账户的行，补一句顶部横条覆盖所有登录后的页面。验证：与 `mockups/settings.html` 一致，令牌表不改
- [x] 6.4 `docs/architecture.md` 补测试账户的切换和令牌另存，并在接口表里补两个新接口（`README.md` 没有接口概览，不用改）。验证：文中的接口路径和 `design.md` 一致
- [x] 6.5 `deploy/README.md` 补「启用测试账户」步骤：怎样用只读的一次性任务查出自己的用户编号，怎样先拉线上真值再改 `test_account.owner_user_ids`，上传命令带 `cd` 到本仓库的绝对路径，上传后重启任务。验证：步骤能照着从头走一遍，不需要读库密码

## 7. 联调与验收

- [ ] 7.1 本机顺序跑后端 `vitest` 全套和前端测试（不要并行，并行时后端连库会超时）；前端静态检查用 `dart analyze`。验证：全部通过；有零星超时的先单独重跑
- [ ] 7.2 手机验收（要作者自己在手机上做，这台 Mac 连不上线上域名）：(a) 名单内账户在「我的」页看到「切换到测试账户」，名单外的看不到；(b) 切过去后每个页面都有横条，聊天和日历是空的，切回后我的数据原样在；(c) 测试模式下新建一条带时间的任务，手机日历没有新事件、没有新通知，切换前已有的提醒到点照响；(d) 在聊天里说「清理数据」后聊天只剩一句回复，点数回到初始值；(e) 点数用完后在「我的」页点「清空测试数据」仍然成功；(f) 连上飞书后记一条笔记，标题带「【测试账户添加】」，清空后重新安装插件不用重新授权、笔记写进原来的表。验证：六项逐条打勾
- [ ] 7.3 上线：合并后确认流水线先执行了迁移、再部署；按 6.5 配好名单并重启任务后，再做 7.2。验证：流水线日志里有迁移文件名；名单没配时切换接口对所有人返回 403、入口不显示
