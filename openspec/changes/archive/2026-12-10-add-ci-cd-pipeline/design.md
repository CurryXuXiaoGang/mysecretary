## Context

动机见 proposal.md 的 Why。和方案直接相关的现状：

- 后端发布已经是一个脚本 `deploy/release.sh`：构建 `linux/arm64` 镜像、推 ECR、`aws cloudformation deploy` 部署应用栈、等服务稳定、失败自动回滚。镜像标签是 git 短 SHA（8 位），标签已存在就跳过。脚本开头的前置检查读环境变量 `EXPECTED_ACCOUNT_ID`，凭证不属于预期账号就中止。应用密钥在 AWS Secrets Manager，不需要进 GitHub。
- 数据库迁移是 `backend/migrations/` 下的 SQL，由 `deploy/admin-run-sql.sh` 通过一次性 Fargate 任务在生产库执行；单个文件编码后上限约 7000 字符（约 5 KB）。现有 3 个迁移都可重复执行，但 `2026-12-02-alipay-package-pricing.sql` 用 `ON CONFLICT DO UPDATE`，重跑会把套餐价格重置。
- 后端测试里依赖数据库的部分，连不上 Postgres 时会**静默跳过**（`createTestDataSource` 返回 null）。
- 前端发布签名由 `frontend/android/key.properties` 指向仓库外的 jks；没有该文件时 release 包不签名。`frontend/pubspec.lock` 被 `.gitignore` 忽略。本机 Flutter 是 3.47.2。
- 仓库公开，你是管理员；main 无保护，无 `.github/`，无 secrets。已有 release `v1.0.0`（资产 `mysecretary.apk`，versionCode 2），它的提交和现在的 main 没有共同祖先。README 里写死了 `releases/latest/download/mysecretary.apk`。

## Goals / Non-Goals

**Goals：**

- 合并到 main 的每一次改动都经过 PR 检查，发布完全由 main 上的流水线完成，本机不再需要管理员凭证和 keystore。
- 流水线失败时线上不受影响：部署沿用现有回滚，迁移失败不发新镜像，APK 失败不动 Latest。

**Non-Goals：**

- 不重写 `deploy/*.sh`，不改它们的行为；不引入新的发布工具（release-please、semantic-release 等）。
- 不处理基础栈、个人配置上传、iOS、应用商店、预发环境。
- 不为迁移引入"已执行记录表"（见决策 7 放弃的方案）。

## Decisions

### 1. 用 Ruleset 保护 main，而不是经典分支保护

Ruleset 的绕过名单默认为空，管理员同样受约束，也能在应急时临时加一个绕过人并随后撤掉，比经典保护的"包含管理员"开关更好审计。规则：必须走 PR、审批数 0、必选检查 `ci-ok`、禁止强推和删除、只允许 squash。

不开"合并前必须与 main 保持最新"：单人开发很少出现基底落后，开了反而每次都要重新跑；"合并结果没测过"的风险由决策 5 的"部署前再测一次"补上。

放弃的方案：经典分支保护（管理员例外开关容易被误开）；要求 1 个审批（作者批不了自己的 PR，会把自己锁死）。

### 2. PR 检查永远运行，用一个聚合检查做唯一必选项

workflow 层面的 `paths` 过滤会让没触发的检查一直停在 Pending，必选检查就永远过不了。所以 PR 上的 `ci.yml` 不设 `paths`，第一个 job 用 `git diff --name-only` 判断改了哪些路径，后续三组 job 按结果决定运行或跳过，最后 `ci-ok` 这个 job 始终运行（`if: always()`），只要有被触发的 job 失败或被取消就失败。

三组的路径：

| 组 | 触发路径 | 内容 |
|---|---|---|
| 后端 | `backend/**`、`deploy/docker/**`、`.dockerignore` | `npm run lint`、`npm test`（带 Postgres）、`npm run build` |
| 前端 | `frontend/**` | `flutter analyze`、`flutter test` |
| 部署脚本 | `deploy/**` | `deploy/tests/run.sh`、对 `deploy/*.sh` 和 `deploy/lib`、`deploy/tests` 的 shellcheck（沿用 `deploy/.shellcheckrc`） |

改了 `.github/**` 时三组全跑，因为无法判断这次改动影响哪一组。

判断路径用自己写的 `git diff`，不引入第三方的路径过滤 action：少一个依赖，而且这类 action 会读 token。

前端的 `flutter analyze` 只让 error 导致失败（`--no-fatal-infos --no-fatal-warnings`）。写这份 design 时没有核对现状；实施时发现现有代码有 5 条 warning 和 16 条 info，按默认严格度（info 也算失败）第一个前端 PR 就会变红。先让存量问题不阻塞，清理这 21 条之后再收紧。

部署脚本组的 `shellcheck` 同样只让 warning 及以上导致失败（`--severity=warning`）：runner 上的 shellcheck 版本不固定，第一次 PR 就因为它对已有脚本报了 info 级的 SC2119（`preflight` 本来就是带可选参数的函数）而变红。info 级提示随工具版本变化，不该让 runner 镜像一更新就拦住所有 PR。测试步骤用 `if: !cancelled()`，shellcheck 失败时它也照常运行，一次就能看到全部问题。

放弃的方案：给每个检查都设为必选（跳过的检查仍会卡住）；把 `paths` 直接写在 workflow 上（同样卡住）。

### 3. 后端检查带真实 Postgres，并在测试前先确认能连上

后端检查的 job 用 Postgres 服务容器，设置 `TEST_DATABASE_URL`（库名必须以 `_test` 结尾，这是 `test-db.ts` 的约束）。因为测试代码在连不上时会静默跳过，job 在跑测试前先主动连一次库，连不上就直接失败，让 spec 里"不能把跳过当通过"成立。不改测试代码本身。

### 4. 三个 workflow，部署用 push + paths，调用现有脚本

- `ci.yml`：`pull_request` 到 main，决策 2。
- `deploy-backend.yml`：`push` 到 main + `paths`，另加 `workflow_dispatch`，便于首次验证和需要时重发；因为被限制在 `production` Environment，只能从 main 运行。
- `release-android.yml`：`push` 到 main + `paths`，同样加 `workflow_dispatch`。

`push` 的 `paths` 在这里没有必选检查的问题，可以直接用。后端路径写成"正向列表再加排除"：`backend/src/**`、`backend/package*.json`、`backend/tsconfig*.json`、`backend/nest-cli.json`、`backend/Dockerfile`、`backend/migrations/**`、`deploy/docker/**`、`.dockerignore`、`deploy/cfn/app.yaml`，排除 `**/*.spec.ts` 和 `**/*.test.js`。这和 `common.sh` 里 `IMAGE_INPUT_PATHS` 描述的镜像输入一致，再加上应用栈模板和迁移目录；`.dockerignore` 本身也已经把 spec 和 test 文件排除在镜像之外。前端路径：`frontend/lib/**`、`frontend/android/**`、`frontend/assets/**`、`frontend/pubspec.yaml`、`frontend/pubspec.lock`。

前后端同时变化时两个 workflow 并行，它们没有共享状态。如果一次改动里有"后端接口破坏性变更 + 前端适配"，APK 先于后端上线的窗口由 PR 纪律控制，不由流水线解决。

### 5. 部署前在合并后的 main 上再测一次

squash 合并后的 main 和 PR 检查时的基底可能不同（决策 1 没开"保持最新"）。所以 `deploy-backend.yml` 的第一个 job 在 main 上跑后端测试和构建（同样带 Postgres），`release-android.yml` 的第一个 job 跑 `flutter analyze` 和 `flutter test`，通过后才继续。这是你确认的 12 项之外我加的一步，代价是每次多几分钟；不要的话删掉这个前置 job 即可，不影响其他部分。

### 6. 后端部署：直接调用 `deploy/release.sh`，用 arm64 原生 runner

- 在 `ubuntu-24.04-arm` 上运行，镜像是 `linux/arm64`，不需要 QEMU 模拟。公开仓库使用它是否免费，实施时核对；不行就退回 x86 runner 加 buildx。
- 工作流设置环境变量 `AWS_REGION=ap-southeast-1` 和 `EXPECTED_ACCOUNT_ID`，直接调用 `deploy/release.sh`，前置检查、镜像标签、回滚报告都沿用。
- 调用前工作区必须是干净的，否则镜像标签会带 `dirty`；所以安装依赖、写临时文件的步骤都不能落在被 git 跟踪的路径上。
- 作业设置超时（`timeout-minutes`），覆盖 `aws ecs wait` 的等待上限。

放弃的方案：把 `release.sh` 拆成多个 action 步骤（逻辑分散，`deploy/tests/` 的覆盖失效）；在 x86 runner 上用 QEMU 构建 arm64（慢很多）；用 CloudFormation 服务角色缩小权限（要改 `cfn_deploy`，超出本变更，见风险）。

### 7. 迁移：以"上一条成功的后端 release"为起点，只执行新增文件

迁移作业在同一个 workflow 里，先于发布作业运行，使用同一个 Environment。要执行的文件范围：

```
 起点 = 当前 HEAD 的祖先里最近的 backend-* tag 所指的提交
 范围 = 起点..HEAD 之间"新增(A)"的 backend/migrations/*.sql
 顺序 = 文件名升序（文件名以日期开头）
 没有任何 backend-* tag（首次）= 范围为空
```

不用 push 事件的前后 SHA，是因为被取代的排队运行、失败的运行都会让某些提交没有被成功发布；以"最近一次成功发布"为起点，这些提交里的迁移会在下一次一并执行（迁移本身可重复执行）。只看"新增"的文件，所以改旧迁移文件不会重跑，要改动就新增文件。执行前先对全部待执行文件做大小预检，按 `admin-run-sql.sh` 同样的规则（编码后超过 7000 字符就算超限），有超限的就在执行任何迁移之前失败。逐个调用 `deploy/admin-run-sql.sh`，任何一个失败就中止，不进入发布作业。

约定（写进 `deploy/README.md`）：迁移只做增量（加列、加表、加索引、可为空或有默认值），不删列不改类型；删除要分两次发版。原因是迁移先于新代码上线，旧代码在这个窗口里仍在服务，必须兼容新结构；发布失败回滚到旧代码后也是如此。

放弃的方案：
- 每次部署重跑所有迁移：定价迁移会重置套餐价格。
- 建 `schema_migrations` 记录表并让工具记账：更规范，但要改 `admin-run-sql.sh` 和数据库，超出本变更；等迁移文件多到难以人工管理时再做。
- 有迁移就停在 Environment 的"需要批准"：你明确选择不要，把关点是 PR review。

### 8. 排队：每个 workflow 一个并发组，不取消进行中的

`deploy-backend.yml` 用并发组 `backend-deploy`，`release-android.yml` 用 `android-release`，都不取消进行中的运行。GitHub 在一个并发组里只保留一个等待中的运行，更新的等待者会取代更早的；被取代的提交没有自己的 release，但它的提交标题会出现在下一条 release 的说明里（范围从上一条 release 开始），它的迁移也会被决策 7 的范围覆盖。

### 9. release：用 `gh` 创建，按路径从提交历史生成说明

用 `gh release create` 配合 `GITHUB_TOKEN`，明确指定 `--target` 为本次提交。

- 后端：标签 `backend-<sha8>`（与镜像标签一一对应），`--latest=false`。说明 = 镜像标签 + 迁移文件列表 + `git log --format='- %s' <上一条 backend-* tag>..HEAD -- <后端相关路径>`。
- APK：标签 `app-v<x.y.z>-<sha8>`，`--latest`，资产固定名 `mysecretary.apk`。说明 = versionName/versionCode + 最低 Android 8.0（API 26）+ SHA-256 + 同样方式按前端路径生成的提交标题。
- squash 合并后提交标题就是 PR 标题，所以说明读起来就是 PR 标题列表。

放弃的方案：`--generate-notes`（会把前后端的 PR 混在一起，而且 `v1.0.0` 与 main 没有共同祖先，没法作为起点）；release 工具链（过重）。`v1.0.0` 保持不动，也不参与"上一条 release"的查找，因为只查前缀匹配的 tag。

### 10. versionCode：自 2026-01-01 00:00 UTC 起的分钟数

`versionCode = (当前 UNIX 秒 - 1767225600) / 60`。现在约 49 万，远大于 2，在 32 位整数范围内能用几千年。构建时用 `--build-name` 传入 pubspec 的 `x.y.z`、`--build-number` 传入这个值，覆盖 pubspec 里 `+N` 的部分（`+N` 此后不再有意义，`frontend/SETUP.md` 里注明）。

放弃的方案：`run_number` 加偏移（workflow 改名或重建会归零）；提交数（这个仓库的历史已经被重写过一次）；每个前端 PR 手动改 pubspec 的 `+N`（容易忘，两个并行 PR 会冲突）；`YYMMDDHH` 形式（同一小时内撞号）。

### 11. APK 构建：用现有的 gradle 签名逻辑，加指纹校验

- 密钥库 base64 存在 `production` 的 secret 里，构建时还原到 `RUNNER_TEMP` 下的临时文件，写出 `frontend/android/key.properties`（指向该临时文件），不改 `build.gradle.kts`；构建后用 `if: always()` 的步骤删除这两个文件。`key.properties` 已被 `.gitignore` 忽略，不会让工作区变脏。
- 构建后用 `apksigner verify --print-certs` 取证书 SHA-256，和 Environment 变量 `ANDROID_CERT_SHA256` 比较；预期值是 v1.0.0 的证书指纹 `2a34690432dfaf2e3b53901a23ab1d361187c60f71d15ba20893223e8ac4f1c6`（它是公开信息，不是密钥）。这条校验能防止用错密钥库。
- Flutter 钉在 3.47.2（本机现版本），Java 17（`build.gradle.kts` 的 `sourceCompatibility` 是 17）；提交 `pubspec.lock`，用 `flutter pub get --enforce-lockfile`。
- 构建命令：`flutter build apk --release --build-name … --build-number …`，**不带** `--dart-define=ALIPAY_SANDBOX`，也不覆盖 `API_BASE_URL`。

### 12. 凭证：OIDC 角色 + `production` Environment 双重限制

- GitHub 里只存 `AWS_ROLE_ARN`、`EXPECTED_ACCOUNT_ID`（后端用），`ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`（APK 用），都放在 `production` Environment，且该 Environment 的部署分支限定为 `main`。
- AWS 角色信任策略：身份提供商是 GitHub OIDC，条件限定受众，且 `sub` 为 `repo:CurryXuXiaoGang@363370841/mysecretary@1487132900:environment:production`（用了 Environment 之后 `sub` 里是 Environment 名，而不是分支名）。
  `sub` 里带账号和仓库的数字 ID，是因为这个仓库的 OIDC 主体声明是不可变格式（`gh api repos/<仓库>/actions/oidc/customization/sub` 里 `use_immutable_subject` 为 true）。最初按名字写成 `repo:CurryXuXiaoGang/mysecretary:…`，第一次真实发布时 AWS 拒绝扮演角色，才发现格式不对。用 ID 比用名字更安全：仓库改名、转让，或别人抢注同名仓库，都不会让信任关系漂移。再加上 Environment 本身只允许 `main`，所以实际只有 main 上的发布任务能扮演它。
- 角色权限用自定义策略，按资源名限定。依据是 2026-12-02 一次真实发版在 CloudTrail 里的 API 调用（含 CloudFormation 代发的）加上脚本里的命令，模板在 `deploy/ci/`：推送 ECR 镜像、更新应用栈、注册任务定义、更新服务、运行一次性任务、读 VPC/子网/目标组、读一次性任务日志、查应用配置密钥是否存在，只能传给 `ecs-tasks.amazonaws.com` 的 `iam:PassRole`，以及对应用栈两个角色的 4 个**只读** IAM 动作（`GetRole`、`GetRolePolicy`、`ListAttachedRolePolicies`、`ListRolePolicies`）：CloudFormation 替换任务定义时要解析执行角色的 ARN。
  最后这一项是第一次真实发布被拒绝后才补上的：IAM 是全局服务，它的事件只记录在 `us-east-1`，最初只查了 `ap-southeast-1` 的 CloudTrail，漏掉了。以后核对权限必须同时查这两个区域。
  第二次被拒绝是 `ecs:TagResource`：注册任务定义时顺带校验的隐含权限，CloudTrail 里看不到。之后改查 CloudFormation 资源类型注册表里 `AWS::ECS::TaskDefinition` 和 `AWS::ECS::Service` 处理器声明的权限，一次补齐：`ecs:TagResource`、`ecs:UntagResource`、`ecs:ListTagsForResource`（只覆盖后端服务和任务定义自己）和 `ecs:StopServiceDeployment`（缺了会让回滚也失败，栈卡在 `UPDATE_ROLLBACK_FAILED`）。这几条是写权限，但只能打标签和中止这一个服务的部署，不涉及 IAM、密钥或数据。
  **故意不含任何 IAM 写操作**（创建角色、改角色策略和信任关系、挂托管策略）：一次换镜像标签的常规发版用不到它，给了就等于这个角色能给自己提权；也不含读密钥内容、删栈、改基础栈、创建或删除服务。这是实施时对原先"含 IAM 创建和传递"的修改。代价是：PR 改了 `app.yaml` 里的角色、告警或日志组时，自动部署会因 AccessDenied 失败并自动回滚，改用本机管理员凭证运行一次 `deploy/release.sh`。
  放弃的方案：给 IAM 写权限再加权限边界（要改 `app.yaml`，超出本变更）。用 AWS 策略模拟器验证了 54 条放行和拒绝断言，其中包括 IAM 写操作、读密钥内容、对基础栈的变更都被拒绝。
- workflow 默认令牌权限为只读（顶层 `permissions: contents: read`），只有创建 release 的 job 声明 `contents: write`，取得 AWS 凭证的 job 声明 `id-token: write`。
- 第三方 action 一律固定到完整提交 SHA。数量保持最少：checkout、setup-node、setup-java、flutter-action、configure-aws-credentials。

放弃的方案：长期 Access Key（泄露后只能手动轮换，而且公开仓库里一个失误就会暴露）；只靠分支名限定 `sub`（用了 Environment 之后分支名不在 `sub` 里）；只设 Environment 不设信任策略（两层互为兜底，AWS 一侧的限制不依赖 GitHub 设置没被改错）。

## 与旧文档不一致的地方

- `deploy/README.md`「日常发版」写的是本机运行 `deploy/release.sh`。今后默认由流水线发版，本机脚本保留用于首次部署和应急。迁移的一节也要改：历史上的三个迁移仍是手工执行，今后新增的由流水线执行。
- `openspec/config.yaml` 的约定"生产环境数据库不自动改表结构，改表用 `backend/migrations/` 下可重复执行的 SQL"：应用本身不自动同步表结构这一点不变，变的只是执行迁移的人从"你手工"变成"合并后的流水线"。`aws-hosting` 规格里"schema 永不自动修改"指的是应用启动，所以那份规格不用改。
- `openspec/specs/deploy/deploy-scripts` 写的是"单一运维人员"在本机运行，前置检查里 AWS 凭证来自本机配置。在 CI 里 Docker、AWS CLI 由 runner 提供，凭证来自短期令牌；脚本本身的行为和这份规格一致，所以本变更不修改它。
- `README.md` 下载区写死了版本 1.0.0、约 54 MB 和 SHA-256，要改成只保留下载链接，这些信息放在每条 release 的说明里。
- `.gitignore` 忽略 `frontend/pubspec.lock`，要去掉这一行并提交该文件。
- `frontend/SETUP.md`「打包 Android 正式包」只描述本机打包；要补充 CI 打包的签名来源，并说明 pubspec 里的 `+N` 不再决定 versionCode。
- 旧的 `v1.0.0` 标签格式（`v<版本>`）和新的前缀格式不同，保持不动。

## Risks / Trade-offs

- **部署角色能把任意镜像部署到生产服务**（也就能接触应用的数据库访问）→ 它没有 IAM 写权限，被盗用也不能提权到整个账号；信任策略加 Environment 双重限制，只有 main 上的发布任务能用。日后可改成 CloudFormation 服务角色把权限再收窄，需要改 `cfn_deploy`，不在本变更里。
- **keystore 只有本机一份**，而且 GitHub secret 写入后读不出来，不能当备份 → 你决定先不备份，不阻塞实施；风险保持存在（本机文件丢失后无法再给已安装的用户发更新，支付宝要重新登记），建议之后备份，提醒记在 tasks.md 第 1 组开头。
- **迁移成功但随后部署失败**：库已经是新结构，服务回滚到旧代码 → 靠"迁移只做增量"的约定保证旧代码兼容；下一次部署会再执行这个迁移（可重复执行，所以无害）。
- **违反增量约定的迁移**（如删列）会在回滚窗口里让旧代码出错 → 靠 PR review 把关，约定写进 `deploy/README.md`。
- **并发组只保留一个等待者**，中间被取代的提交没有独立 release → 它的标题会出现在下一条 release 说明里，迁移不丢（决策 7、8）。
- **`ubuntu-24.04-arm` 对公开仓库是否免费、Flutter 3.47.2 在 flutter-action 里是否可用**，目前没有核实 → 实施时先确认，不行就按决策 6 的退路。
- **versionCode 同一分钟内撞号**：两次发布不可能在同一分钟内产生（构建耗时远大于一分钟，且串行）；理论上有，实际不会发生。
- **公开仓库**：只有 `pull_request` 触发的检查，不用 `pull_request_target`；fork 的 PR 拿不到 secrets（GitHub 默认行为），所以改 workflow 的恶意 PR 读不到任何凭证。
- **第一个 workflow 必须先于保护规则合并**：必选检查要先跑出一次 `ci-ok` 才能被选中，所以顺序在 Migration Plan 里固定。

## Migration Plan

1. **备份（建议，不阻塞）**：当前 `~/.android-keystores/mysecretary/` 只有本机一份。你选择先不备份，流水线用的是写进 GitHub secret 的那份，不依赖备份；想备份时把整个目录复制到本机之外即可。
2. **AWS**（一次性）：创建 GitHub OIDC 身份提供商、部署角色和它的权限策略。
3. **GitHub 设置**：创建 `production` Environment（部署分支限定 `main`），写入 secrets 和变量（`ANDROID_CERT_SHA256` 是变量，不是 secret）。2、3 两步由我用本机已登录的 `aws` 和 `gh` 执行，你只审阅权限策略和信任策略，同意后才创建 AWS 资源。
4. **合并 workflow**：保护还没开，可以直接推送或走一个 PR 合并三个 workflow、`pubspec.lock` 和文档改动。
5. **验证**：开一个只改文档的 PR，确认 `ci-ok` 跑出并通过；用 `workflow_dispatch` 手动跑一次后端和 APK 发布，确认部署、release、Latest 链接都正确。第一次后端发布没有上一条 backend release，所以不会执行任何迁移。
6. **开启保护**：创建 Ruleset，把 `ci-ok` 设为必选检查。
7. **之后**：所有改动走 PR。

**回滚：**

- 流水线本身出问题：先停用对应 workflow；紧急时在 Ruleset 里临时加绕过人，修复后撤掉。
- 线上后端回滚：用 PR 回退有问题的提交，让流水线重新部署；`release.sh` 对不健康的新版本本来就会自动回滚。
- 已发布的错误 APK：新建一个修复提交让流水线发新版本（versionCode 会更大）；必要时手动删除那条 release，Latest 会回到上一条。

## Open Questions

- ~~`ubuntu-24.04-arm` 对公开仓库是否免费、Flutter 3.47.2 是否可用~~：已核对（2026-12-09）。GitHub 官方 runner 文档写明标准 GitHub-hosted runner 在公开仓库"free and unlimited"，`ubuntu-24.04-arm` 列在公开仓库的 Linux arm64 一行（4 CPU、16 GB）；Flutter 官方 Linux 发布清单里有 `3.47.2`（stable，Dart 3.13.2），`flutter-action` 能装到。后端部署用 arm64 runner；前端的 Flutter / Android 构建用 x86 的 `ubuntu-24.04`，因为 Android SDK 和 `apksigner` 在 x86 镜像上。
- 部署角色权限策略的精确清单：实施时从 `deploy/cfn/app.yaml` 和脚本用到的 AWS 命令推导。
