## Why

现在发版全靠本机手工：后端要在你的电脑上用管理员凭证跑 `deploy/release.sh`，APK 要手工打包再手工传到 GitHub Release；唯一一份签名密钥库也只在这台电脑上。同时 main 没有任何保护，可以直接推送，改坏了没有任何检查拦着。

现在做，是因为仓库已经公开、已经有人下载 v1.0.0，后面会频繁迭代；而且 `v1.0.0` 这个 tag 和现在的 main 已经没有共同祖先，发布线需要趁早理清，不能继续靠手工记。

## What Changes

- 保护 main：禁止直接推送、禁止强推和删除，所有改动必须通过 PR 合并，只允许 squash merge，合并后自动删分支。保护对管理员同样生效；不要求审批数（单人开发，自己批不了自己的 PR）。
- PR 上始终运行检查：按改动路径决定跑后端、前端、部署脚本三组检查，最后由一个聚合检查 `ci-ok` 作为唯一的必选检查，没改到的部分直接跳过也算通过。
- 合并到 main 后按改动路径自动发布：
  - 后端相关路径有变化：先执行这次新增的数据库迁移 SQL（不设人工批准），再调用现有的 `deploy/release.sh` 部署到 AWS，最后发布一条 GitHub Release（后端 release，不占 Latest）。
  - 前端相关路径有变化：用保存在 GitHub 里的签名密钥库构建已签名的 release APK，发布一条带 `mysecretary.apk` 的 GitHub Release（占 Latest，README 里的下载链接继续有效）。
  - 两边同时变化时两条流水线并行，互不阻塞；后端部署自身排队，不并发。
- release 说明只列和该组件相关的变更（按路径过滤提交标题），后端附镜像标签和已执行的迁移文件，APK 附 SHA-256。
- 凭证保护：AWS 用 OIDC 角色，GitHub 里只存角色 ARN 和账号 ID，没有长期访问密钥；所有发布用的 secret 都放进只允许 `main` 分支使用的 `production` Environment，AWS 角色的信任策略再限定一次。
- 提交 `frontend/pubspec.lock` 并钉住 Flutter 版本，让 CI 打出的 APK 依赖和本机一致。
- versionCode 由时间推导（自固定日期起的分钟数），versionName 取自 pubspec 的 `x.y.z`。
- README 里写死的版本号、大小和 SHA-256 改成只放下载链接，SHA-256 由 CI 写进每个 release 的说明。

**不做什么：**

- 不自动部署基础栈（`deploy/cfn/base.yaml`：RDS、ALB、证书、DNS），仍然手动 `deploy/deploy.sh infra`。
- 不自动上传个人配置和密钥（`deploy/deploy.sh secrets`），应用密钥仍然只在 AWS Secrets Manager 里，不进 GitHub。
- 不改 `deploy/release.sh` 等现有部署脚本的行为，workflow 直接调用它们。
- 不做 iOS 构建和发布，不上架任何应用商店，不做预发环境。
- 不自动回滚数据库迁移；约定迁移只做增量（加列、加表、加索引），删列要分两次发版。
- 不动已有的 `v1.0.0` tag 和 release。
- 不改任何应用行为和接口。
- 不要求 PR 审批人数。

## Capabilities

### New Capabilities

- `deploy/branch-protection`: main 分支的保护规则，以及 PR 上的检查（含聚合检查 `ci-ok`）。
- `deploy/backend-pipeline`: 合并后按路径触发的后端自动部署，含迁移执行、排队、失败处理和后端 release。
- `deploy/android-pipeline`: 合并后按路径触发的 APK 构建、签名、版本号规则和 APK release。
- `deploy/ci-credentials`: AWS 凭证和签名密钥在 GitHub 里的存放与使用边界。

### Modified Capabilities

无。现有 `deploy/deploy-scripts` 和 `deploy/aws-hosting` 的要求不变：workflow 调用的仍然是同一套脚本，前置检查、镜像标签、回滚行为都沿用。

## Impact

- 新增 `.github/workflows/`：PR 检查、后端发布、APK 发布三个 workflow。
- GitHub 仓库设置（不是代码）：Ruleset、`production` Environment、secrets。由我用本机已登录的 `gh` 配置，你不需要手动操作。
- AWS（一次性）：新增 GitHub OIDC 身份提供商和一个部署角色。这个角色故意不含 IAM 写权限，只能做"换镜像标签"这类常规发版；改动 `deploy/cfn/app.yaml` 里的角色、告警或日志组时，自动部署会失败并自动回滚，改用本机管理员凭证运行 `deploy/release.sh`。再靠 Environment 和信任策略限制只有 `main` 能使用它。
- `.gitignore` 去掉 `frontend/pubspec.lock` 并提交该文件。
- 文档同步：`README.md`（下载区）、`deploy/README.md`、`frontend/SETUP.md`、`docs/aws-deployment.md`。
- 没有应用行为、接口和数据库表结构的变化。
- 风险：部署角色能把任意镜像部署到生产服务（但没有 IAM 写权限）；第一个 workflow 必须在开启分支保护之前合并，否则必选检查无处可选。
