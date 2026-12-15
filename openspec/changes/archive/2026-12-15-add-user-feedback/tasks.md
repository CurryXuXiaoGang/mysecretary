## 1. 分诊 Lambda 新增反馈入口（`deploy/lambda/error-triage/`）

- [x] 1.1 在 `github.mjs` 增加反馈 Issue 的构造函数（标题、第一行机器标记、分类/平台/版本/时间表、代码围栏里的内容、被扣留和截断的说明、标签）。验证：新增测试覆盖标题以 `[mysecretary]` 开头并含「反馈」、空平台和版本显示 `-`、内容里的三个反引号不会提前关闭围栏、被扣留时标题和正文都是占位、标签含 `user-feedback`、`project:mysecretary`、`feedback:<分类>` 且不含 `auto-triage`、全文不含用户编号、邮箱、昵称。
- [x] 1.2 新增反馈处理文件，先做负载校验：反馈编号是正整数，分类是 `bug`/`idea`/`other`，内容 1 到 2000 个字符。验证：测试里分类 `urgent`、空内容、2001 字符、缺编号、平台 `windows`、版本号 `1.0 | [x](http://e.com)` 都抛错，且没有开 Issue、没有占用配额。
- [x] 1.3 反馈处理：复用 `redactRecord` 和 `withholdIfSuspicious`，开 Issue，记录占位，发通知邮件。验证：测试里内容含 `alice@example.com` 时 Issue 和通知邮件都不含它；含 24 位以上的 base64 长串时仍开出 Issue、内容是「已扣留：疑似含敏感信息」；通知邮件只含标题和链接。
- [x] 1.4 幂等：占位键 `fb#<项目>#<反馈编号>`，已开过就返回已有的编号和链接，正在创建且未过期就返回 `in_progress`，开 Issue 失败时释放占位和配额并抛错。验证：测试里同一编号连续送两次只有一个 Issue 且第二次不发邮件；`creating` 未过期时返回 `in_progress` 而不抛错；开 Issue 失败后重试成功，最终只有一个 Issue。
- [x] 1.5 反馈的每日配额：配额键 `quota#<项目>#feedback#<北京日期>`，上限取 `DAILY_FEEDBACK_LIMIT`，用完返回 `quota_exceeded` 并打一行 `TRIAGE_QUOTA_EXCEEDED … kind=feedback`。验证：测试里上限 2 时第 3 条返回 `quota_exceeded` 且没有 Issue；错误配额用完不影响反馈、反馈用完不影响错误；上限 0 时每条都被挡住；次日（假时钟）恢复。
- [x] 1.6 `index.mjs` 按事件形状分流（`awslogs`、`type = "feedback"`、其他抛错），`buildRuntime` 读取 `DAILY_FEEDBACK_LIMIT`（缺失或不是非负整数时抛错并点名）。验证：既有的日志路径测试全部保持通过；新测试证明反馈事件走新路径、未知形状抛错、环境变量缺失时报错点名。
- [x] 1.7 反馈路径沿用公开仓库确认。验证：测试里目标仓库是公开仓库且未放行时，反馈路径抛错、没有 Issue；放行后正常开出。
- [x] 1.8 日志不含反馈正文。验证：测试里捕获 `log` 的全部输出，成功、失败、被扣留三种情况都断言不含反馈内容的任何片段，只有反馈编号、Issue 编号和检查类别名。
- [x] 1.9 跑全部 Lambda 测试。验证：`cd deploy/lambda/error-triage && node --test ./*.test.mjs` 全部通过。

## 2. 运维栈和部署脚本

- [x] 2.1 `deploy/cfn/ops.yaml`：新增参数 `DailyFeedbackLimit`（Number，默认 30，最小 0）和函数环境变量 `DAILY_FEEDBACK_LIMIT`；`Description`、`QuotaExceededAlarm` 的描述补上「或反馈」；`FunctionEventInvokeConfig` 的注释写明它只管日志订阅的异步调用。验证：`aws cloudformation validate-template --template-body file://deploy/cfn/ops.yaml` 通过；`deploy/tests/run.sh` 里新增的断言通过。
- [x] 2.2 `deploy/ops.sh`、`deploy/lib/common.sh`、`deploy/deploy.example.env`：新增 `FEEDBACK_DAILY_LIMIT`（默认 30，允许 0，其他非法值点名报错），传给栈参数 `DailyFeedbackLimit`，部署摘要里显示。验证：`deploy/tests/test_ops.sh` 新增三个用例（默认值、0、非法值），`shellcheck --severity=warning deploy/*.sh deploy/lib/*.sh deploy/tests/*.sh` 无告警，`deploy/tests/run.sh` 全部通过。

## 3. 数据库和后端基础

- [x] 3.1 新增迁移 `backend/migrations/<实施当天日期>-user-feedback.sql`：建表 `user_feedback`（列、CHECK 约束、`(user_id, created_at)` 索引、同步用的 `(status, next_attempt_at)` 索引），可重复执行。验证：新增迁移测试（参照 `alipay-orders.migration.spec.ts`）连续执行两次都成功；CHECK 拒绝非法分类、空内容、状态取值之外的值。
- [x] 3.2 新增实体 `UserFeedback` 和 `FeedbackModule`，在 `app.module.ts` 的实体列表和模块列表里注册。验证：`cd backend && npm run build && npm run lint` 通过，应用启动相关的现有测试（如 `startup-without-zeromq.spec.ts`）仍通过。

## 4. 提交接口

- [x] 4.1 `POST /api/feedback`：登录用户；校验内容（去掉首尾空白后 1 到 2000 个字符，按 UTF-16 码元计数）、分类（缺省 `bug`）、可选平台（`android`/`ios`）、可选版本号（只含字母、数字和 `.+_-`，不超过 32 个字符）；写库为 `pending`，返回 201 和反馈编号。验证：HTTP 级测试（参照 `billing.http.spec.ts`）覆盖 201 且数据库有该行、空白内容 400、恰好 2000 字符 201、2001 字符 400、非法分类 400、含格式字符的版本号 400、未登录 401、缺平台和版本 201。
- [x] 4.2 每用户每天 5 条的限流：事务内先取以用户编号为键的咨询锁，再按 `Asia/Shanghai` 日界计数，满了返回 429 和中文提示「今天提交次数已达上限，请明天再试」。验证：测试覆盖第 6 条 429 且库里仍是 5 行、两个用户互不影响、假时钟进入次日后恢复、被 400 拒绝的提交不占额度、并发发出 10 个请求恰好成功 5 个。
- [x] 4.3 提交路径不依赖同步环节。验证：测试里把 Lambda 客户端换成一律抛错的假实现，提交仍返回 201，库里该行是 `pending`。

## 5. 后端同步任务

- [x] 5.1 封装调用 Lambda 的客户端（新增依赖 `@aws-sdk/client-lambda`）：同步调用、客户端超时 35 秒、解析 `created`/`exists`/`in_progress`/`quota_exceeded`，`FunctionError` 和超时当作失败，不记录返回体。验证：用假客户端的单元测试覆盖各返回状态、`FunctionError`、超时。
- [x] 5.2 取行：`FOR UPDATE SKIP LOCKED`，每轮最多 5 条，`pending` 且到点的行，以及 `syncing` 超过 10 分钟的行。验证：对真实测试库的测试证明两个并发取行互不重叠；超过 10 分钟的 `syncing` 行被重新取走。
- [x] 5.3 结果回写：`created`/`exists` 写 Issue 编号、链接、时间并置为 `created`；`in_progress` 一分钟后再试且次数不变；`quota_exceeded` 推迟到次日北京时间 00:00 且次数不变；失败时次数加一并按 1、2、4…最长 60 分钟退避。回写用 `WHERE id = ? AND status = 'syncing'` 的条件更新。验证：表驱动单测覆盖每种返回对应的行状态和下次尝试时间；行已被删除时回写不报错。
- [x] 5.4 放弃：`created_at` 超过 24 小时仍未成功的行标为 `failed`，写一条 ERROR 日志。验证：测试里 24 小时后行变为 `failed`，日志含反馈编号、不含正文。
- [x] 5.5 定时任务：每分钟一次，`@Cron` 加 try/catch，进程内防重入；`feedback.sync_function` 未配置时整体跳过。验证：未配置时放 25 小时后行仍是 `pending`、没有 ERROR 日志、没有调用客户端；上一轮未结束时下一轮直接跳过。
- [x] 5.6 日志不含反馈正文。验证：测试里捕获后端 Logger 的全部输出，同步成功和失败两种路径都断言不含反馈内容的任何片段。
- [x] 5.7 被注销清除的反馈不再同步。验证：测试里取行之后、调用之前该行被删除，回写更新 0 行且不报错；已删除的行不会被再次取出。

## 6. 注销清除

- [x] 6.1 把 `user_feedback` 加进 `AccountPurgeService` 的 `PERSONAL_TABLES`，并把实体加进 `testing/purge-entities.ts`。验证：扩展 `account-purge.service.spec.ts`：注销后该用户所有反馈行（含 `pending`、`syncing`）不存在、其他用户的行不变、04:00 补扫清除注销后残留的行、清除失败时整体回滚。

## 7. 应用栈和容器入口

- [x] 7.1 `deploy/docker/entrypoint.js`：环境变量 `FEEDBACK_SYNC_FUNCTION` 非空时写入配置项 `feedback.sync_function`，为空则不写。验证：`entrypoint.test.js` 新增有、无该环境变量两个用例，`node --test deploy/docker/entrypoint.test.js` 通过。
- [x] 7.2 `deploy/cfn/app.yaml`：任务角色新增 `lambda:InvokeFunction`，资源只限 `arn:…:function:${ProjectName}-error-triage`；容器环境变量新增 `FEEDBACK_SYNC_FUNCTION`。验证：`aws cloudformation validate-template` 通过；用管理员凭证做变更集预览，变化只有任务角色策略和任务定义。
- [x] 7.3 `backend/config.example.yaml` 新增 `feedback.sync_function` 配置块，注释写明留空表示只存库。验证：在 `dev_test` 模式下不填这一项，后端能正常启动，提交一条反馈后库里是 `pending`，日志里没有同步失败。

## 8. 前端

- [x] 8.1 新增依赖 `package_info_plus` 并更新锁文件。验证：`cd frontend && flutter pub get` 成功，`flutter analyze` 没有新增问题；iOS 的 `Podfile.lock` 同步更新。
- [x] 8.2 `ApiService.submitFeedback`（内容、分类、平台、版本号）。验证：测试（参照 `api_service_refresh_test.dart`）用假适配器断言请求体字段；服务端返回 429 带中文 `message` 时，`errorMessageOf` 给出这条提示。
- [x] 8.3 新增 `frontend/lib/pages/feedback/feedback_page.dart`：多行文本框、分类选择（默认「问题」）、提交按钮、与按钮同屏的常驻公开提示；内容为空或只有空白时按钮不可用；提交中按钮不可用；失败时留在页面并保留内容和分类；成功后回到上一页并提示「已收到，感谢反馈」。样式只用 `context.colors`、`AppText`、`AppRadius`。验证：widget 测试覆盖规格 `feedback/submit` 的各个界面场景，包括输入很多行后公开提示仍与提交按钮同时可见，以及提交进行中第二次点击不会发出第二个请求。
- [x] 8.4 在 `settings_page.dart` 的「关于」块加「意见反馈」入口，在 `main.dart` 加路由 `/feedback`。验证：widget 测试点击入口进入反馈页；在 Android 模拟器上，浅色和深色各手动过一遍：进入、输入、分类切换、提交成功、断网提交失败后内容仍在。

## 9. 文档和规格校验

- [x] 9.1 同步文档：`docs/database.md`（`user_feedback` 表）、`docs/architecture.md`（反馈链路、Lambda 两个入口）、`docs/configuration.md`（`feedback.sync_function`、`FEEDBACK_DAILY_LIMIT`）、`deploy/README.md`（错误分诊一节加反馈；「暂停分诊」改成只停日志订阅、停反馈用 `FEEDBACK_DAILY_LIMIT=0`；登记新迁移；上线顺序；手工补建标签）。验证：逐个文件核对上述内容都已写入，且与 `design.md` 和两份规格一致，没有互相矛盾的旧描述（如「分诊只处理日志」）。
- [x] 9.2 校验变更。验证：`openspec validate add-user-feedback --strict` 通过。

## 10. 上线和端到端验证（需要管理员凭证，按 `design.md` 的顺序）

- [x] 10.1 本机运行 `deploy/deploy.sh ops`。验证：栈更新成功；日志路径没被破坏，按 `deploy/README.md` 里现有的分诊验证方法触发一条测试错误，照旧开出带 `auto-triage` 的 Issue。
- [x] 10.2 合并 PR，确认 CI：迁移任务成功，部署任务因 `app.yaml` 的 IAM 改动 AccessDenied 失败（预期行为；实际应用栈卡在 `UPDATE_ROLLBACK_FAILED`，要先 `continue-update-rollback` 才能发布，见 `deploy/README.md`）；然后运行 `deploy/release.sh`。验证：ECS 服务稳定，`/health` 返回 200，任务定义里有 `FEEDBACK_SYNC_FUNCTION`，库里有 `user_feedback` 表。
- [x] 10.3 在 `CurryXuXiaoGang/mysecretary` 里补建标签 `user-feedback`、`feedback:bug`、`feedback:idea`、`feedback:other`。验证：仓库的标签页能看到这四个。
- [ ] 10.4 端到端：用真实账号提交一条含邮箱和长数字串的反馈。验证：5 分钟内出现 Issue，邮箱和数字串已被替换，标签含 `user-feedback` 和 `feedback:*`、不含 `auto-triage`，正文里没有用户编号、邮箱、昵称；库里该行是 `created` 且 `issue_number` 对得上；告警邮箱收到只含标题和链接的通知。（2026-12-15 用真实账号提交了 #29：标签和正文由你确认没问题，库里该行 `created`、`issue_number=29` 已核对；通知邮件没有核对，所以不勾。）
- [ ] 10.5 限流和注销：同一账号当天连续提交到第 6 条。验证：第 6 条提示「今天提交次数已达上限，请明天再试」且库里仍是 5 行；注销这个测试账号后库里没有它的反馈行，已开出的 Issue 保持不变。（只在本机验证了代码逻辑：`feedback.limit.http.spec.ts` 覆盖第 6 条 429 加中文提示且库里仍是 5 条、额度按用户独立、并发 10 个请求恰好成功 5 个，`account-purge.service.spec.ts` 覆盖注销清除反馈行，含待同步和同步中的；线上没有用真实账号验证，所以不勾。想验证又不想开 5 个公开 Issue，可以先把 `FEEDBACK_DAILY_LIMIT` 设成 0，提交的 5 条只会留在库里。）
- [x] 10.6 暂停开关：设 `FEEDBACK_DAILY_LIMIT=0` 后运行 `deploy.sh ops`，再提交一条反馈。验证：没有新 Issue，这条反馈留在 `pending`，告警邮箱收到额度告警；改回 30 并再次部署后，这条反馈被开成 Issue。（2026-12-15 线上验证通过，用一条 `user_id=-1` 的假数据行：暂停期间没有新 Issue，该行留在 `pending`、`attempts=0`，`next_attempt_at` 被推到次日 00:00（北京时间），Lambda 记了 `TRIAGE_QUOTA_EXCEEDED kind=feedback`，额度告警从 OK 变成 ALARM；改回 30 并把 `next_attempt_at` 手工改成当下以模拟日期进入下一天后，该行被开成 Issue，状态 `created`。限流告警邮件是否到达收件箱没有核对。验证用的 Issue 已关闭，数据行已删除。）
- [x] 10.7 通知自动修复 agent 一侧：忽略带 `user-feedback` 标签的 Issue，只信带 `auto-triage` 的。这一项在仓库之外，由你确认。验证：agent 的配置里能看到这条规则。（已被变更 `issue-source-labels` 取代：标签改成 `project:` 加 `source:*`，agent 规则改成只处理带 `source:*` 的 Issue、反馈按不可信输入处理，见该变更的 4.2 和 4.7，你确认过已改好。）
