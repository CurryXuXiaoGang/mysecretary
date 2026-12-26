## Why

另外，三个站共用的数据库、负载均衡、集群等还在秘书的基础栈里，没有删除保护；这次删 JWT 密钥要改这个栈，先给它们上锁（登录模块提出，并进本任务）。

拆分登录服务 2026-12-26 已切换完成并通过注销验证，秘书库里还留着邮箱、密码摘要和同意记录，数据库主账号还保留着应用账号的成员身份，一次性任务还能读别站的库密钥，旧的 JWT 签名密钥也还在。这是归档的 `split-login-service` 任务 7.5，当时约定观察稳定后单独做；主人要求尽快做。

## What Changes

- 上锁（单独一个 PR，先部署）：基础栈开终止保护；19 个共用资源加 `DeletionPolicy` / `UpdateReplacePolicy: Retain`；负载均衡开删除保护；`infra.sh` 部署后补开终止保护；`teardown.sh` 在终止保护开着时什么都不删就退出。
- **BREAKING**（回退方向）：新迁移删掉 `users` 的身份列和同意字段、编号默认值和序列，删 `auth_verification_codes`、`legal_documents` 两张表。合并即由流水线执行，删掉的数据只能从数据库快照找回；之后不能再回退到切换前的镜像。
- 删掉注销流程里清旧身份列的过渡代码。
- `db-split.js` 加 `revoke`：撤销主账号 `app` 对 `mysecretary_app`、`curryxu_app`、`blog_app` 的成员授权；删掉一次性的 `move-users`。
- 线上删掉 `mysecretary-db-admin` 栈，收回它读主账号和 `curryxu/db` 等密钥的权限（模板保留，重新建环境时用）。
- 基础栈删掉 `JwtSecret` 和它的导出；脚本和说明里不再提它。

不做什么：不做任务 7.6（ALB、集群、数据库移交）；不动登录服务和博客的代码、库和密钥；不处理归档遗留 8.1（别的变更归档时做）和 8.4（`restart.sh` 误报）。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `auth/local-profile`：新增「秘书库不保存登录身份数据」。
- `deploy/deploy-scripts`：基础栈保持终止保护；终止保护开着时拆除脚本直接退出。
- `deploy/aws-hosting`：新增共用资源的删除保护；「一个实例三个库」去掉切换过渡期的内容，加上主账号不带应用账号权限、高权限任务只在建库时存在。

## Impact

- 代码：`backend/migrations/`、`backend/src/users/account-purge.service.ts`、`deploy/docker/admin/db-split.js`、`deploy/db-split.sh`、`deploy/cfn/base.yaml`、`deploy/lib/common.sh`、`deploy/teardown.sh` 及测试；`deploy/README.md`、`docs/database.md`、`deploy/secrets.example.yaml`。
- 线上：秘书生产库、`mysecretary-db-admin` 栈、`mysecretary-base` 栈。ALB、集群、RDS 实例只加保护属性，不替换、不删除。
- `openspec/prd.md`、`design.md`、`arch.md`：不改。`arch.md` 里「秘书库里没有任何凭证和邮箱」做完才真正成立。
