## 1. 前置核对

> 提醒（不计入进度，不阻塞实施）：你决定先不备份 keystore。`~/.android-keystores/mysecretary/` 下的 `release.jks`、`key.properties`、`README.txt` 目前只有本机一份，这台 Mac 没有配置 Time Machine。丢失的后果是无法再给已安装的用户发更新，支付宝也要重新登记。想备份时，把整个目录复制到这台电脑之外，再对比 `release.jks` 的 `shasum -a 256`，并用 `keytool -list -v -keystore <副本>` 确认别名是 `mysecretary`、SHA-256 为 `2A:34:69:04:32:DF:AF:2E:3B:53:90:1A:23:AB:1D:36:11:87:C6:0F:71:D1:5B:A2:08:93:22:3E:8A:C4:F1:C6`。

- [x] 1.1 核对两个运行环境假设：`ubuntu-24.04-arm` 对公开仓库是否免费可用；`flutter-action` 能否装上 Flutter 3.47.2（Java 17）。验证：在 design.md 的 Open Questions 里补上结论和依据（官方文档或一次试跑的链接）；任何一个不成立，就按 design 决策 6 的退路改写对应任务。

## 2. AWS 与 GitHub 凭证配置（一次性，由我用本机已登录的 `aws` 和 `gh` 执行，你只审阅权限策略）

- [x] 2.1 从 `deploy/cfn/app.yaml` 和 `deploy/*.sh`、`deploy/lib/common.sh` 实际调用的 AWS 命令推导部署角色的最小权限策略，写成可审阅的 JSON 文件放在 `deploy/ci/` 下，资源按 `mysecretary-*` 名称前缀限定。把权限策略和 2.2 的信任策略全文贴给你，**等你明确同意之后才进入 2.2**。验证：每条权限在文件旁的说明里都对应到一个脚本命令或模板资源；你已明确同意。
- [x] 2.2 （在你同意 2.1 之后）由我用本机已登录的 `aws` 创建 GitHub OIDC 身份提供商和部署角色，并附上 2.1 的策略；信任策略限定受众，且 `sub` 为 `repo:CurryXuXiaoGang@363370841/mysecretary@1487132900:environment:production`（仓库用的是不可变主体声明，带账号和仓库 ID；最初写成按名字的格式，第一次真实发布时被 AWS 拒绝才发现，见 design 决策 12）。验证：`aws iam get-role` 显示的信任策略里有这个 `sub` 条件；`aws iam list-attached-role-policies`（或内联策略）里只有 2.1 的策略；`aws iam list-open-id-connect-providers` 里出现 GitHub 的提供商。
- [x] 2.3 由我用本机已登录的 `gh`（`CurryXuXiaoGang` 账号）创建 `production` Environment，部署分支限定为 `main`，写入 secrets（`AWS_ROLE_ARN`、`EXPECTED_ACCOUNT_ID`、`ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`）和变量（`ANDROID_CERT_SHA256`）。密钥库和三个值直接从 `~/.android-keystores/mysecretary/` 下的文件经管道写入 GitHub，不显示在输出里，也不经过我的对话；`EXPECTED_ACCOUNT_ID` 由 `aws sts get-caller-identity` 取得。验证：`gh api repos/CurryXuXiaoGang/mysecretary/environments/production` 显示部署分支策略仅 `main`；`gh secret list --env production` 列出上述 6 项；`gh variable list --env production` 有 `ANDROID_CERT_SHA256`；仓库级别的 `gh secret list` 为空。

## 3. 仓库内的准备改动

- [x] 3.1 从 `.gitignore` 去掉 `frontend/pubspec.lock` 并提交该文件。验证：`git check-ignore frontend/pubspec.lock` 无输出，`git ls-files frontend/pubspec.lock` 有输出，在 `frontend/` 下运行 `flutter pub get --enforce-lockfile` 成功。
- [x] 3.2 把 `README.md` 下载区写死的版本号、大小、SHA-256 去掉，只保留 `releases/latest/download/mysecretary.apk` 下载链接和 Releases 页面链接。验证：`grep -nE "1\.0\.0|54 MB|8aa936a9" README.md` 在下载区没有命中，链接仍在。

## 4. PR 检查 workflow

- [x] 4.1 新增 `.github/workflows/ci.yml`：`pull_request` 到 main 触发（不用 `pull_request_target`，也不设 `paths`），顶层权限只读；第一个 job 用 `git diff --name-only` 判断后端、前端、部署脚本三组是否有改动，改了 `.github/**` 时三组全跑；判断逻辑放进 `deploy/ci/` 下的脚本里以便测试。验证：新增桩测试 `deploy/tests/test_ci_changes.sh`，覆盖"只改前端""只改文档""只改 deploy/""改了 .github/"四种输入，`deploy/tests/run.sh` 通过。
- [x] 4.2 后端检查组：Postgres 服务容器、设置 `TEST_DATABASE_URL`（库名以 `_test` 结尾）、跑测试前先连一次库、连不上就失败，然后依次 `npm run lint`、`npm test`、`npm run build`。验证：在 `backend/` 下对本机 Postgres 运行同样的三条命令全部通过；把 `TEST_DATABASE_URL` 临时指向不可达地址时，预连库步骤失败而不是继续跑测试。
- [x] 4.3 前端检查组：固定 Flutter 3.47.2，`flutter pub get --enforce-lockfile`、`flutter analyze`（只让 error 失败，原因见 design 决策 2）、`flutter test`。验证：本机在 `frontend/` 下同样三条命令通过。
- [x] 4.4 部署脚本检查组：运行 `deploy/tests/run.sh` 和对 `deploy/*.sh`、`deploy/lib`、`deploy/tests` 的 shellcheck。验证：本机运行这两项通过；shellcheck 无新增告警。
- [x] 4.5 聚合检查 `ci-ok`：`if: always()`，任何被触发的检查失败或被取消就失败，被跳过不算失败。第三方 action 全部固定到完整提交 SHA。验证：用 `actionlint` 检查三个 workflow 无错误；`ci-ok` 的判断逻辑放进脚本，桩测试覆盖"全部通过""有跳过""有失败""有取消"四种情况，`deploy/tests/run.sh` 通过。

## 5. 后端发布 workflow

- [x] 5.1 新增 `.github/workflows/deploy-backend.yml` 的框架：`push` 到 main 加 design 决策 4 列出的 `paths`（含排除 `**/*.spec.ts`、`**/*.test.js`）、`workflow_dispatch`、并发组 `backend-deploy`（不取消进行中的）、顶层权限只读、超时。验证：`actionlint` 通过；`paths` 清单与 spec 里"后端相关路径"逐条对照一致。
- [x] 5.2 合并后测试 job：在 main 上跑后端测试（带 Postgres，同 4.2 的预连库）和构建，通过后才允许进入部署。验证：workflow 里部署 job 有 `needs` 指向它；本机等价命令通过。
- [x] 5.3 迁移范围脚本 `deploy/ci/migrations-to-run.sh`：起点为 HEAD 祖先里最近的 `backend-*` tag，只列起点之后新增的 `backend/migrations/*.sql`，按文件名升序；没有任何 `backend-*` tag 时输出为空；对全部待执行文件做大小预检（编码后超过 7000 字符就失败并指出文件名）。验证：新增桩测试 `deploy/tests/test_ci_migrations.sh`，覆盖"没有 tag""有 tag 且有新增""只修改旧文件不重跑""多个文件按序""超限文件在执行任何迁移之前失败""上次失败后遗留的迁移被一并列出"，`deploy/tests/run.sh` 通过。
- [x] 5.4 迁移 job 与部署 job：迁移 job 用 `production` Environment、OIDC 取凭证、逐个调用 `deploy/admin-run-sql.sh`，任何一个失败就中止；部署 job 依赖迁移 job，设置 `AWS_REGION=ap-southeast-1` 和 `EXPECTED_ACCOUNT_ID`，调用 `deploy/release.sh`，运行前检查 `git status --porcelain` 为空。作业权限只在需要处声明 `id-token: write`。验证：`actionlint` 通过；`git status` 在调用 `release.sh` 之前的检查步骤存在；迁移 job 失败时部署 job 不会运行（workflow 里 `needs` 关系可见）。
- [x] 5.5 后端 release 脚本 `deploy/ci/backend-release.sh`：创建标签 `backend-<镜像标签>`、`--latest=false`、`--target` 指向本次提交，说明含镜像标签、迁移文件名（没有则写明没有）和按后端相关路径过滤的提交标题；没有上一条 `backend-*` tag 时只含本次提交。验证：新增桩测试 `deploy/tests/test_ci_backend_release.sh`（用假的 `gh`，记录调用参数），覆盖"带迁移""无迁移""只改前端的提交不出现在说明里""首次没有上一条 tag"，`deploy/tests/run.sh` 通过。

## 6. APK 发布 workflow

- [x] 6.1 新增 `.github/workflows/release-android.yml` 的框架：`push` 到 main 加前端 `paths`（`frontend/lib/**`、`frontend/android/**`、`frontend/assets/**`、`frontend/pubspec.yaml`、`frontend/pubspec.lock`）、`workflow_dispatch`、并发组 `android-release`（不取消进行中的）、顶层权限只读。验证：`actionlint` 通过；`paths` 清单与 spec 里"前端相关路径"逐条一致。
- [x] 6.2 合并后测试 job：`flutter pub get --enforce-lockfile`、`flutter analyze`、`flutter test`，通过后才进入构建。验证：构建 job 有 `needs` 指向它；本机等价命令通过。
- [x] 6.3 版本号脚本 `deploy/ci/android-version.sh`：versionName 取自 `frontend/pubspec.yaml` 的 `x.y.z`（丢掉 `+N`），versionCode 为自 2026-01-01 00:00 UTC（1767225600）起的分钟数。验证：新增桩测试 `deploy/tests/test_ci_android_version.sh`，覆盖"从 `1.0.0+2` 取出 `1.0.0`""versionCode 大于 2""给定两个递增的时间得到递增的 versionCode"，`deploy/tests/run.sh` 通过。
- [x] 6.4 构建与签名步骤：用 `production` 的 secret 还原密钥库到 `RUNNER_TEMP` 下的临时文件，写出 `frontend/android/key.properties`，运行 `flutter build apk --release --build-name … --build-number …`（不带沙箱标记、不覆盖后端地址），`if: always()` 步骤删除临时密钥库和 `key.properties`；任何产物上传步骤都不包含它们。验证：`actionlint` 通过；workflow 里没有 `upload-artifact` 指向密钥库或 `key.properties`；构建命令里没有 `ALIPAY_SANDBOX` 和 `API_BASE_URL`。
- [x] 6.5 签名指纹校验脚本 `deploy/ci/verify-apk-cert.sh`：用 `apksigner verify --print-certs` 取证书 SHA-256，与 `ANDROID_CERT_SHA256` 比较，不一致就失败。验证：新增桩测试 `deploy/tests/test_ci_verify_apk_cert.sh`，覆盖"一致""不一致""没有签名"三种情况，`deploy/tests/run.sh` 通过。
- [x] 6.6 APK release 脚本 `deploy/ci/android-release.sh`：标签 `app-v<versionName>-<sha8>`、`--latest`、资产改名为 `mysecretary.apk`、说明含 versionName/versionCode、最低 Android 8.0（API 26）、SHA-256、按前端路径过滤的提交标题；同一标签已存在就失败且不覆盖。验证：新增桩测试 `deploy/tests/test_ci_android_release.sh`（假的 `gh`），覆盖"正常发布""标签已存在""没有上一条 APK release""说明里的 SHA-256 等于资产文件的 SHA-256"，`deploy/tests/run.sh` 通过。

## 7. 合并、开启保护与端到端验证

- [x] 7.1 把以上所有改动通过一个 PR 合并到 main（此时保护还没开）。验证：PR 页面上 `ci-ok` 出现并通过；合并后 main 上有三个 workflow 文件。
- [x] 7.2 用 `workflow_dispatch` 手动跑一次后端发布。验证：`deploy/status.sh` 显示服务运行在新的镜像标签上，ALB 的目标健康检查是 `healthy`（`aws elbv2 describe-target-health`；公司网络会拦截本机对 `https://mysecretary.curryxu.com/health` 的 `curl`，返回的是网关的拦截页，不能用它验证），仓库里出现标签为 `backend-<sha8>` 的 release，说明里写明没有迁移，且 Latest 仍是 `v1.0.0`。
- [x] 7.3 用 `workflow_dispatch` 手动跑一次 APK 发布。验证：出现 `app-v<x.y.z>-<sha8>` 的 Latest release，只有 `mysecretary.apk` 一个资产；下载 `releases/latest/download/mysecretary.apk` 后 `shasum -a 256` 与说明一致，`apksigner verify --print-certs` 的 SHA-256 等于 v1.0.0 的指纹，`aapt2 dump badging` 的 versionCode 大于 2；如有设备，在已安装 v1.0.0 的手机上 `adb install -r` 覆盖安装成功。
- [x] 7.4 创建 main 的 Ruleset（禁止直推、强推、删除；必须走 PR；审批数 0；必选检查 `ci-ok`；只允许 squash；合并后删分支；绕过名单为空）。验证：`gh api repos/CurryXuXiaoGang/mysecretary/rules/branches/main` 列出这些规则；向 main 推送一个空提交被拒绝（若意外成功，用 PR 回退，空提交没有内容）。
- [x] 7.5 走一遍真实的 PR 流程：只改文档的 PR 不触发任何发布，聚合检查仍通过并可合并；一个后端小改动的 PR 合并后自动部署并出现新的后端 release；一个前端小改动的 PR 合并后出现新的 APK release，并成为 Latest。验证：三个 PR 的结果与 spec 里对应的场景一致；`gh release list` 里 Latest 始终是最近的 APK release。
  实施时的覆盖情况：**文档的 PR**（#3、#4、#5）后端、前端检查被跳过、`ci-ok` 通过、合并后没有触发任何发布；**后端改动的 PR**（#6）合并后自动执行迁移、部署并发布 `backend-*` release，Latest 不变；**前端改动**：#1 合并时按前端路径自动触发了 APK 发布（当时被两个已修复的问题拦下，没有发布任何东西），修复后用 `workflow_dispatch` 完整跑通并发布（见 7.3），两段合起来覆盖了这个场景。没有为了演示再人为制造一次 APK 发布。
- [x] 7.6 用一个无副作用的迁移文件演练一次迁移路径（文件内容只有 `SELECT 1;`，文件头注明"CI 演练用，无副作用"）。验证：该 PR 合并后迁移 job 成功，后端 release 的说明里列出这个文件名，下一次后端部署不会再执行它。

## 8. 文档同步与收尾

- [x] 8.1 更新 `deploy/README.md`：「日常发版」改为默认由流水线发版、本机脚本用于首次部署和应急；新增迁移约定（只做增量，删列分两次发版；新增迁移文件会在合并后自动执行，改旧文件不会重跑）、CI 凭证与 `production` Environment、回滚方式。验证：文档里提到的 workflow 名、脚本名、secret 名与仓库实际一致（用 `grep` 逐个核对）。
- [x] 8.2 更新 `frontend/SETUP.md`：补充 CI 打包的签名来源，说明 pubspec 里 `+N` 不再决定 versionCode，本机打包流程不变。验证：文档里的命令与 workflow 里的构建命令一致。
- [x] 8.3 更新 `docs/aws-deployment.md` 和根 `README.md` 的相关段落，使其与新流程一致（不立规矩，只描述现状）。验证：两份文档里不再把"本机运行 release.sh"写成唯一发版方式。
- [x] 8.4 校验 change。验证：`openspec validate add-ci-cd-pipeline --strict` 通过。
