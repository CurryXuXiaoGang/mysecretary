## Why

现在用户碰到的问题只有两条路能传到我们这里：后端自己写出 ERROR 日志（错误分诊会把它开成 Issue），或者用户自己想办法联系我们。助手回复不对、日历同步少了任务、界面哪里别扭，这些用户看得见、后端却不一定报错的问题，没有任何渠道。所以在「我的」页加一个反馈入口：用户写下问题，先存进数据库，再变成 GitHub Issue。

现在做，是因为错误分诊刚上线：Issue 仓库、GitHub 令牌、脱敏和兜底闸门、每日上限、新 Issue 邮件通知、故障告警都是现成的，反馈直接接进同一个 Lambda，增量最小。后端也不用另外持有 GitHub 令牌：它是面向公网的服务，不该拿着公开仓库的写权限。

代价要认下来：Issue 开在公开仓库 `CurryXuXiaoGang/mysecretary`，用户写的文字会公开。这次不改隐私政策版本，靠反馈页提交按钮旁的常驻提示（「内容会匿名公开在 GitHub，请勿填写个人信息」）取得用户在提交时的单独同意，是否够用由你自行判断；Issue 里不放用户编号、邮箱、昵称。

## What Changes

- 「我的」页的「关于」块新增「意见反馈」入口，进入新的反馈页：一个文本框（去掉首尾空白后 1 到 2000 字）、分类（问题 / 建议 / 其他，默认「问题」），提交按钮旁常驻公开提示。
- 新增接口 `POST /api/feedback`（登录用户）：校验、限流（每用户每天 5 条，北京时间日界），写入新表 `user_feedback`（状态 `pending`），立即返回，用户不等 GitHub。
- 后端新增定时同步：每分钟取出 `pending` 的反馈，同步调用错误分诊 Lambda 的新入口；Lambda 返回 Issue 编号后写回数据库（状态 `created`）。失败留在 `pending` 继续重试，连续失败到上限后标为 `failed` 并写一条 ERROR 日志（只含反馈编号和状态码，不含正文）。
- 错误分诊 Lambda 新增第二个入口（原有的日志订阅入口不动）：复用现有的脱敏和兜底闸门、公开仓库确认、条件占位、邮件通知。用反馈编号做占位键，同一条反馈被重复送来只返回已有的 Issue 编号，不会多开。反馈有单独的每日新 Issue 上限（默认 30，不和错误的 10 个共用）。
- 反馈 Issue 带 `user-feedback`、`project:mysecretary` 和分类标签，**不带 `auto-triage`**。自动修复 agent 只信带 `auto-triage` 的 Issue，反馈是任意用户写的自由文本，不能让它被当成可信输入。
- 运维栈新增参数 `DailyFeedbackLimit`（可设为 0，作为不删栈就能暂停反馈开 Issue 的开关）；应用栈的任务角色新增对分诊 Lambda 这一个函数的调用权限，并由部署自动把函数名注入后端，不需要手填。
- 注销账号时，`user_feedback` 的行整行删除；已经公开的 Issue 因为本来就匿名，保留。
- 没配置分诊函数名时（本地开发、`dev_test` 模式），反馈只存库，不调用 Lambda。
- 客户端随提交带上平台和 App 版本号。前端目前没有读取版本号的手段，所以新增依赖 `package_info_plus`；不想引入这个原生插件的话，可以只带平台。
- 同步文档：`docs/database.md`、`docs/architecture.md`、`docs/configuration.md`、`deploy/README.md`、`backend/config.example.yaml`。

**不做什么：**

- 不做截图和附件：要存储、要脱敏图片内容，风险和成本都远大于文字。
- 不做「我的反馈」列表和处理状态展示；不把 GitHub 上的评论回传给用户；不收集联系方式，所以我们无法回复用户。
- 不做自动修复 agent 本身，也不替它决定怎么处理反馈。本次只保证反馈 Issue 带 `user-feedback`、不带 `auto-triage`，让 agent 能把它们区分出来。
- 不改隐私政策版本，不触发全员重新确认。
- 不让后端持有 GitHub 令牌，不新建令牌：沿用分诊用的那一个。
- 不让未登录用户提交。
- 不把反馈走日志订阅送进 Lambda：那样原文会进 CloudWatch 日志，失败了也无法对账。
- 不改错误分诊「只有 ERROR 日志才会开 Issue」的行为，不重命名 Lambda 和运维栈（名字略失真，但改名要重建栈，不值得）。
- 不改脱敏规则本身。

## Capabilities

### New Capabilities

- `feedback/submit`: 用户在「我的」页提交反馈：入口和公开提示、提交接口、内容和分类的校验、每用户每日限流、写入数据库、注销时清除。
- `feedback/issue-sync`: 把已存库的反馈变成 GitHub Issue：定时同步和重试、状态流转、Lambda 端的脱敏、幂等、单独的每日上限、标签约定、新 Issue 通知，以及日志里不出现反馈正文。

### Modified Capabilities

- `ops/error-triage`: 「Issue 的约定格式」限定为错误 Issue（反馈 Issue 不带 `auto-triage`）；「每日新 Issue 数量有上限」限定为错误 Issue 的上限（反馈有自己的上限）。其余要求不变。
- `user/profile-settings`: 「账户注销」要清除的个人数据里加上用户的反馈记录。

## Impact

- 新增文件：后端 `backend/src/feedback/`（实体、控制器、服务、同步任务及测试），迁移 `backend/migrations/<日期>-user-feedback.sql`；前端 `frontend/lib/pages/feedback/feedback_page.dart` 及测试。
- 修改文件：
  - 后端：`backend/src/app.module.ts`（注册实体和模块）、`backend/src/users/account-purge.service.ts` 和 `backend/src/users/testing/purge-entities.ts`（注销清除）、`backend/package.json`（新增 `@aws-sdk/client-lambda`）、`backend/config.example.yaml`。
  - 前端：`frontend/lib/pages/settings/settings_page.dart`（入口）、`frontend/lib/main.dart`（路由）、`frontend/lib/services/api_service.dart`（提交接口）、`frontend/pubspec.yaml`（新增 `package_info_plus`）。
  - Lambda：`deploy/lambda/error-triage/` 下的 `index.mjs`、`github.mjs`，以及新增的反馈处理文件和对应测试。
  - 部署：`deploy/cfn/ops.yaml`（新参数、环境变量、额度告警描述）、`deploy/cfn/app.yaml`（任务角色权限、环境变量 `FEEDBACK_SYNC_FUNCTION`）、`deploy/docker/entrypoint.js` 及其测试（把环境变量映射成配置）、`deploy/ops.sh`、`deploy/lib/common.sh`、`deploy/deploy.example.env`、`deploy/tests/test_ops.sh`。
- 部署影响：三条渠道，顺序有要求。
  1. 先在本机用管理员凭证运行 `deploy/deploy.sh ops`，让 Lambda 支持反馈事件，没有调用方时无害；
  2. 合并 PR：CI 的迁移任务会先建表，随后部署任务因为改了 `app.yaml` 的 IAM 而 AccessDenied 并自动回滚，线上不受影响，这是 `deploy/README.md` 已写明的行为；
  3. 再用管理员凭证运行一次 `deploy/release.sh`，应用栈加权限、新镜像上线。
- 需要你手工做的事：运行上面两条管理员命令；在 `mysecretary` 仓库里补建标签 `user-feedback`、`feedback:bug`、`feedback:idea`、`feedback:other`；发一个新的 Android 包。
- 风险：
  - 反馈文字公开，脱敏漏网会公开泄露（缓解：复用分诊的脱敏和兜底闸门，被扣留时 Issue 只写「已扣留」，原文留在数据库，按反馈编号查；每日上限；提交时的单独同意提示）。
  - 反馈是任意用户写的自由文本，可能含针对 agent 的提示词注入（缓解：不带 `auto-triage`，正文放进代码围栏，agent 只信 `auto-triage`）。
  - 登录用户可以刷反馈（缓解：每用户每日 5 条、反馈每日新 Issue 上限 30）。
