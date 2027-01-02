# 把后端部署到 AWS

全部用 bash 脚本 + CloudFormation，可以反复运行：每一步都先检查现状，已经是目标状态就什么都不做。

- 地址：`https://mysecretary.curryxu.com`（区域 `ap-southeast-1` 新加坡）。所有接口都在 `/api` 下，App 的基础地址是 `https://mysecretary.curryxu.com/api`；只有给负载均衡器用的 `/health` 留在根路径
- 当前云端的运行方式：`app.env=production`（不自动改表结构）、`app.mode=production`（走真实的支付宝支付，付款成功才加点数）、DeepSeek、进程时区 `Asia/Shanghai`
- 机器人 / 机械臂 / 摄像头功能没有部署（代码保留在 `backend/src/robot|arm|camera`，今后放到单独的容器）

网页版随后端发布：`backend/Dockerfile` 里构建 `web/`，产物放进后端镜像，由后端在同一个域名下提供，没有单独的部署步骤和 AWS 资源。回滚后端镜像时网页一起回滚。

## 结构

```
 手机 App --HTTPS--> ALB (2 个可用区, 80 跳 443, ACM 证书)
 浏览器   --HTTPS-->  |   (网页文件由同一个 Fargate 任务提供)
                       |
                       v  只放行 ALB 的流量
                   Fargate 任务 x1 (ARM64, 0.5 vCPU / 1 GB)  
                       |
                       v  只放行任务的流量
                   RDS PostgreSQL 16 (db.t4g.micro, 私网, 加密, 7 天备份, 删除保护)

 四个 CloudFormation 栈：
   mysecretary-base  共用（归 curryxu 仓库）：RDS、数据库密钥、ALB、集群、SES 域名身份、预算、告警
   mysecretary-site  秘书自己的：ECR、任务安全组、目标组、应用库密钥、证书、主机名规则（解析记录由 infra.sh 维护）
   mysecretary-app   经常变：日志组、任务定义、角色、ECS 服务
   mysecretary-ops   可选：错误分诊（Lambda、DynamoDB、日志订阅、告警），用管理员凭证部署，不经 CI
```

## 前置条件

1. AWS CLI v2、Docker Desktop（要在运行）、`git`，本机已 `aws configure`（需要管理员权限）。
2. 域名 `curryxu.com` 已在 Route 53 里有托管区。
3. 共用栈 `mysecretary-base` 已由 curryxu 仓库部署。
4. 复制两个示例文件并填写（都被 `.gitignore` 忽略，不会进入仓库）：
   - `deploy/deploy.example.env` → `deploy/deploy.local.env`：SES 联系邮箱和沙盒收件人、期望的 AWS 账号
   - `deploy/secrets.example.yaml` → `deploy/secrets.local.yaml`：要填 `deepseek.api_key` 和 `alipay` 的五项（缺一项容器就起不来，见下面的"支付（支付宝）"）

## 第一次部署

```bash
deploy/deploy.sh all
```

按顺序做：秘书自己的栈 → 上传个人配置 → 申请 SES 生产权限 → 构建并推送镜像 → 初始化数据库 → 启动服务，结束时打印地址、栈状态、SES 状态和下一步。第一次约 10 分钟，之后重复运行只要几分钟。

**为什么顺序是这样：** 后端启动时会读数据库（协议文本种子），空库会让进程起不来；建表要用一次性任务，它依赖应用栈里的任务定义。所以首次部署先用 0 个任务发布一次、建好表、再把任务数设为 1。

## 日常发版

默认由 GitHub Actions 自动发版：PR 通过检查（`ci-ok`）合并到 main 之后，按改动的路径触发。

| 改动了 | workflow | 做什么 |
|---|---|---|
| 后端相关：`backend/src`、`backend/package*.json`、`backend/tsconfig*.json`、`backend/nest-cli.json`、`backend/Dockerfile`、`backend/migrations`、`deploy/docker`、`.dockerignore`、`deploy/cfn/app.yaml`、`web/`（不含 `*.spec.ts`、`*.test.js`、`web/` 下的 `*.test.ts(x)`） | `deploy-backend.yml` | 测试 → 执行新增的迁移 → `deploy/release.sh` 部署 → 发布 `backend-<镜像标签>` release（不占 Latest） |
| 前端相关：`frontend/lib`、`frontend/android`、`frontend/assets`、`frontend/pubspec.yaml`、`frontend/pubspec.lock` | `release-android.yml` | 测试 → 构建并签名 APK → 校验签名证书指纹 → 发布 `app-v<版本>-<SHA>` release（占 Latest，资产固定叫 `mysecretary.apk`） |

两个 workflow 也可以在 Actions 页面手动运行（`workflow_dispatch`），但只有在 main 上才能成功：迁移、部署和 APK 构建用的 `production` Environment 只允许 main。PR 上的检查在 `ci.yml`，必选的检查只有一个 `ci-ok`。

**不会自动发布的**：秘书的栈 `deploy/cfn/site.yaml` 和解析记录、个人配置 `secrets.local.yaml`，以及运维栈 `deploy/cfn/ops.yaml` 和分诊程序 `deploy/lambda/`（它们需要 IAM 角色，CI 的角色故意没有 IAM 写权限），仍然手动运行 `deploy/deploy.sh infra` / `deploy/deploy.sh secrets` / `deploy/deploy.sh ops`。

### 数据库迁移

合并后的后端流水线会在发布新镜像**之前**，按文件名顺序执行"上一次成功的后端发布之后新增的" `backend/migrations/*.sql`，不需要人工批准（把关点是 PR review）。任何一个失败就中止，不发新镜像，线上继续跑旧版本。约定：

- **只做增量**（加列、加表、加索引，新列可为空或有默认值）。迁移先于新代码上线，这段时间里旧代码还在服务；发布失败回滚到旧代码后也是如此，所以不能删列、改类型。要删就分两次发版：先发不再使用它的代码，下一次再删。
- **改旧迁移文件不会重跑**，要改就新增一个文件。
- **文件不能超过约 5 KB**（`admin-run-sql.sh` 的上限）。超了流水线会在执行任何迁移之前失败，并指出文件名。
- **必须可重复执行**（`IF NOT EXISTS`、`ON CONFLICT`）：上一次部署失败时，下一次会把它遗留的迁移一并重跑。
- 第一次自动部署（还没有任何 `backend-*` release）不执行任何已有迁移：它们都已经手工执行过，其中有的（如套餐定价）重跑会重置数据。

下表从本次插件迁移开始记录；更早的迁移见上文各节。

| 迁移文件 | 建了什么 / 改了什么 | 说明 |
|---|---|---|
| `2026-12-21-plugins.sql` | 新建 `plugin_installations`（主键 `(user_id, plugin_id)`）、`plugin_ai_news_digests`（主键 `user_id`），给 `chat_messages` 加可空列 `plugin_cards jsonb` | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2027-01-04-note-folder.sql` | `plugin_connections` 加 `folder_id`、`folder_name` 两列（有道云笔记里用户选的文件夹） | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2026-12-22-plugin-connections.sql` | 新建 `plugin_connections`（主键 `(user_id, plugin_id)`）、`plugin_oauth_states`（主键 `state`，索引 `user_id`）、`plugin_feishu_notes_targets`（主键 `user_id`） | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2026-12-22-test-account.sql` | `users` 加 `is_test` 列（默认 false）和「至多一行为真」的部分唯一索引 | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2026-12-23-task-plan.sql` | 给 `tasks` 表加四列：`plan_id varchar(40) NULL`、`plan_start_stage smallint NULL`、`plan_started_on date NULL`、`plan_practice varchar(40) NULL`；`ADD COLUMN IF NOT EXISTS`，可重复执行 | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2027-01-03-remote-plugins.sql` | 新建 `remote_plugins`、`remote_plugin_disabled`；都用 `IF NOT EXISTS`，可重复执行 | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2026-12-24-user-plugins.sql` | 新建 `user_plugins`（主键 `id`，索引 `user_id`）、`plugin_records`（主键 `id`，索引 `(user_id, plugin_id, day DESC, id DESC)`）、`plugin_daily_content`（主键 `(user_id, plugin_id, day)`）；都用 `IF NOT EXISTS`，可重复执行 | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2026-12-25-plugin-daily-pool.sql` | 给 `plugin_daily_content` 加两列：`pool_pos integer NULL`、`pool_round integer NULL`；`ADD COLUMN IF NOT EXISTS`，可重复执行 | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2026-12-25-task-history.sql` | 给 `tasks` 表加三列：`original_date date NULL`、`postpone_count smallint NOT NULL DEFAULT 0`、`completed_at timestamptz NULL`；`ADD COLUMN IF NOT EXISTS`，可重复执行，已有的任务不回填 | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2026-12-26-user-avatars.sql` | `users` 加 `assistant_avatar`、`user_avatar` 两列（`varchar(32)`，可空）；`ADD COLUMN IF NOT EXISTS`，可重复执行 | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2026-12-29-nickname-rev.sql` | `users` 加 `nickname_rev integer NOT NULL DEFAULT 0`；`ADD COLUMN IF NOT EXISTS`，可重复执行 | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2026-12-30-usage-analytics.sql` | 新建 `usage_events`（主键 `event_id`，索引 `(subject, occurred_at)`、`occurred_at`）、`usage_daily`（主键 `(day, name, platform)`），`users` 加 `usage_stats boolean NOT NULL DEFAULT true`；都用 `IF NOT EXISTS`，可重复执行 | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2026-12-31-language-rev.sql` | `users` 加 `language_rev integer NOT NULL DEFAULT 0`；`ADD COLUMN IF NOT EXISTS`，可重复执行 | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2026-12-31-review-goals-advice.sql` | `tasks` 加 `outcome_note varchar(200) NULL`；新建 `review_advices`（主键 `(user_id, month)`）；都用 `IF NOT EXISTS`，可重复执行 | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2027-01-01-plan-schedule.sql` | `tasks` 加 `plan_schedule jsonb NULL`；`ADD COLUMN IF NOT EXISTS`，可重复执行 | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2027-01-02-standalone-goals.sql` | `tasks` 加 `auto_split boolean NULL`、`goal_id bigint NULL`（不建外键）；`ADD COLUMN IF NOT EXISTS`，可重复执行 | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2027-01-03-review-categories.sql` | 新建 `review_labels`（主键 `(user_id, title_hash)`）和 `review_label_claims`（主键 `user_id`）；`CREATE TABLE IF NOT EXISTS`，可重复执行 | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2027-01-04-multi-goal-links.sql` | `tasks` 加 `goal_ids bigint[]`、`dropped_goal_ids bigint[]`（都 `NOT NULL DEFAULT '{}'`），从 `goal_id` 回填；可重复执行。`goal_id` 这版保留，下一版再删。退回旧版只看得到第一个归属，也不认「去掉过」的目标 | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2027-01-06-feishu-own-app.sql` | `plugin_connections` 加两列、建 `plugin_app_flows`；只加不改，可重复执行 | 流水线在发布新镜像之前自动执行，不需要手工操作 |
| `2027-01-05-goal-levels.sql` | 只改数据：用 `parent_id` 指着更大目标的目标行改记到 `goal_ids`、清掉 `parent_id`；可重复执行 | 流水线在发布新镜像之前自动执行，不需要手工操作 |

#### 退回到没有「目标不拆」的版本之前

旧代码不认识 `auto_split` 和季目标：不拆的目标会被旧的夜间排期拆开，季目标不进排期、层级名显示「未知」。退回前先查有没有 `auto_split = false` 的未完成目标，有就暂时标成取消。两列留着不用删。

#### 昵称和账号共用的上线和退回顺序

- **合并到 `main` 就会自动部署。** 秘书必须最先上线，上线日期等登录模块通知，收到通知前不要合并。
- 上线顺序：秘书 → curryxu 网页 → curryxu 登录服务。三者已于 2026-12-28 上线。令牌里没有 `nickname_rev`（旧版登录服务）时，秘书只存本地、不外调。
- 退回顺序：先退登录服务；登录服务没退时不单独退秘书。`nickname_rev` 列保留、不清零。
- 退回登录服务期间在秘书里改的昵称只存在秘书；重新上线后两边次数相同（大于 0）时不会自动对齐，要等用户再改一次。

#### 语言和账号共用的上线和退回顺序

- 上线顺序：登录服务（带 `language/sync` 和令牌里的 `language_rev`）→ 秘书后端和网页 → App 新版。**合并到 `main` 就会自动部署后端和网页、构建并发布 APK**，所以登录服务确认发布前不要合并。
- App 不会自动更新：秘书部署完成后再装新版，手机上装了几个旧版就换几个。旧版发的 `language` 只存秘书，账号选过后被忽略；旧版里本机点过语言的，界面一直是它自己的。
- 令牌里没有 `language_rev`（旧版登录服务）时，秘书只存本地、不外调，资料里 `languageRev` 为 0，客户端只用本机的语言。
- 退回登录服务：`language_rev` 列保留、不清零。期间在秘书里点的语言只存在秘书；重新上线后次数没变，不会自动对齐，秘书继续显示期间点的语言、可能和主页不一样，要等用户再点一次（任一处）。
- 退回秘书后端和网页：账号语言不再被读写，列留着无害。已装的 App 新版照常能切换，但只记在本机（旧后端丢掉 `accountLanguage`，仍返回成功）。重新部署后，账号次数比库里大的才会覆盖秘书的副本。

#### 昵称迁移要在发布完成后补跑一次（`2026-12-20-clear-auto-nicknames.sql`）

流水线会在发布新镜像**之前**自动执行这个迁移，把老账号自动取的邮箱前缀昵称清空。这段时间旧版后端还在服务，期间新注册的账号仍然会被写入邮箱前缀，所以发布完成后要手工再跑一次，并核对残留为 0：

```bash
deploy/admin-run-sql.sh backend/migrations/2026-12-20-clear-auto-nicknames.sql

cat > /tmp/check-nicknames.sql <<'SQL'
SELECT count(*) AS leftover FROM users
 WHERE email IS NOT NULL AND nickname = left(split_part(email, '@', 1), 64);
SQL
deploy/admin-run-sql.sh /tmp/check-nicknames.sql
```

`leftover` 应为 0。这条迁移只清「等于邮箱前缀」的昵称，用户改过的昵称不受影响。


### CI 用的凭证

- GitHub 里没有任何长期 AWS 访问密钥。流水线通过 OIDC 扮演 AWS 角色 `mysecretary-github-deploy`，信任策略只接受本仓库 `production` Environment 的任务，并且用账号和仓库的数字 ID 标识仓库（不可变主体声明），所以仓库改名或转让不会让信任关系漂移。权限清单和理由见 [`deploy/ci/README.md`](ci/README.md)。
- `production` Environment（部署分支只允许 `main`）里的 secrets：`AWS_ROLE_ARN`、`EXPECTED_ACCOUNT_ID`、`ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`；变量：`ANDROID_CERT_SHA256`（证书指纹，不是密钥）。
- 这个角色故意**没有** IAM 写权限（只有对应用栈两个角色的只读和 `PassRole`），也不能读密钥内容、删栈、改共用栈。如果一个 PR 改了 `deploy/cfn/app.yaml` 里的角色、告警或日志组，自动部署会因 AccessDenied 失败。CloudFormation 回滚时同样要 IAM 写权限，所以栈可能卡在 `UPDATE_ROLLBACK_FAILED`：线上服务不受影响，仍跑旧版本，但栈在解卡之前不能再更新，`release.sh` 也会拒绝运行。这时用本机的管理员凭证先解卡再发布：`aws cloudformation continue-update-rollback --stack-name mysecretary-app`，等 `aws cloudformation wait stack-rollback-complete --stack-name mysecretary-app` 返回，再运行 `deploy/release.sh`（CI 已经把镜像推到仓库的话它会跳过构建，但前置检查仍要求本机有在运行的 Docker）。
- GitHub secret 写入后读不出来，不能当备份。签名密钥库在本机的 `~/.android-keystores/mysecretary/`，见 [`frontend/SETUP.md`](../frontend/SETUP.md)。

### 回滚

- 线上的后端出了问题：用 PR 回退有问题的提交，合并后流水线重新构建并部署。新版本起不来时，断路器本来就会自动回滚。
- 流水线本身出了问题：先在 Actions 里停用对应 workflow；紧急时在仓库的 Ruleset 里临时加一个绕过人，修复后撤掉。
- 发错了 APK：合并一个修复提交，流水线会发新版本（versionCode 更大）；必要时手动删除那条 release，Latest 会回到上一条。

### 本机发版（首次部署和应急）

```bash
deploy/release.sh
```

构建 `linux/arm64` 镜像 → 推送（标签已存在就跳过）→ 滚动更新（新任务通过 `/health` 后才替换旧任务）→ 等稳定。新版本起不来时断路器会自动回滚到上一版，脚本以非 0 退出并说明。

镜像标签是 git 短 SHA；工作区有未提交的改动时是 `<sha>-dirty-<哈希>`，哈希只覆盖会进入镜像的文件（`backend/`、`deploy/docker/`、`.dockerignore`、`web/`），所以改文档、改部署脚本不会触发重新发布。

## 其他命令

| 命令 | 作用 |
|---|---|
| `deploy/deploy.sh status` 或 `deploy/status.sh` | 各栈状态、当前镜像、任务数、SES 申请状态、`/health` |
| `deploy/deploy.sh infra` | 只更新秘书的栈和解析记录（改了 `cfn/site.yaml` 之后）；先列变更集，输入 `yes` 才执行 |
| `deploy/deploy.sh secrets` | 只上传个人配置（改了 `secrets.local.yaml` 之后）；容器启动时才读配置，上传后要再运行 `restart.sh` 才会生效 |
| `deploy/restart.sh` | 不换镜像，滚动重启服务；新任务起不来会自动回滚并以非 0 退出 |
| `deploy/deploy.sh ses` | 只处理 SES 申请和沙盒收件人（已申请过不会重复提交） |
| `deploy/deploy.sh ops` | 部署或更新错误分诊（运维栈、GitHub 令牌、分诊程序），要先发布应用；不包含在 `all` 里，见下文「错误分诊」 |
| `deploy/admin-run-sql.sh 文件.sql` | 在生产库上执行 SQL 文件，输出打印到本机；文件不能超过约 5 KB |
| `deploy/stats.sh 报表 [起] [止]` | 使用统计报表，只读查询，见下文「使用统计报表」 |
| `deploy/db-init.sh` | 初始化表结构（已初始化会明确说"跳过"） |
| `deploy/teardown.sh` | 删除秘书的应用层资源，见下文 |

数据库在私网里，本机连不上，上面所有碰数据库的命令都是通过"一次性 Fargate 任务"在 AWS 里执行，再把日志取回来打印。生产环境不会自动改表结构，之后的表结构变更靠 `admin-run-sql.sh` 执行手写的 SQL。

## 看日志

```bash
aws logs tail /ecs/mysecretary --since 30m --follow
```

日志保留 14 天。

云端后端的日志是**单行 JSON**（任务定义里设了 `LOG_FORMAT=json`，这样一次错误和它的堆栈是同一条日志；本地开发不设，仍是彩色文本）。直接看会比较乱，用 `jq` 读：

```bash
# 实时看全部：JSON 行展开，不是 JSON 的行原样显示
aws logs tail /ecs/mysecretary --since 30m --follow --format short | jq -R -r 'sub("^[^ ]+ ";"") | (fromjson? // .)'

# 只看 error，附带堆栈
aws logs tail /ecs/mysecretary --since 24h --format short | jq -R -r 'sub("^[^ ]+ ";"") | fromjson? | select(.level=="error") | "\(.context) \(.message)\n\(.stack // "")"'
```

## 使用统计报表

```bash
deploy/stats.sh active                                        # 每天的日活、周活、月活，最近 30 天
deploy/stats.sh retention 2026-12-01 2026-12-31               # 按首次出现那天分组的次日、7 日、30 日留存
deploy/stats.sh events 2026-12-01 2026-12-31                  # 各事件的次数和人数
deploy/stats.sh funnel app_open,message_sent,order_created    # 漏斗：依次走到每一步的人数，2 到 8 步
deploy/stats.sh hours                                         # 24 个钟点各有多少人在用、打开多少次
deploy/stats.sh path 账号编号 2026-12-28 2026-12-28            # 一个账号的操作顺序，不写日期是最近 7 天
```

- 日期按北京时间，含起止两天。只写一个日期就是从那天到今天。
- `active` 和 `retention` 读每日汇总：后端每天 03:30 算到前一天，所以当天的要第二天才有；长期可查。其余几个读原始事件，查到此刻，只有最近 180 天的。
- 活跃和留存只算用户自己打开 App 或网页时的事件；夜间排期、支付通知记的不算人数。
- 漏斗的事件名必须在 `backend/src/analytics/events.json` 里，步骤之间用英文逗号、不加空格。每个人按时间先后走，不要求在同一次会话里。
- `path` 最多列 2000 条，超过会提示把日期改小。输出里没有账号编号和用户写的内容。它要用配置里的 `analytics.subject_key`，没配会报错；密钥只在容器里用，不打印。
- 结果也会留在日志组 `/ecs/mysecretary` 里，14 天后过期。
- 每次运行都起一个一次性任务，和 `admin-run-sql.sh` 一样。

**第一次开启的先后顺序**：隐私政策发布 → 合并发布（这时没配密钥，什么都不记）→ 带开关的网页版已上线、带开关的 App 已装到手机上 → 才在 `secrets.local.yaml` 里加 `analytics.subject_key`，运行 `deploy/deploy.sh secrets` 和 `deploy/restart.sh`。密钥一配上就开始记录。

**停止记录**：`analytics.enabled` 写成 `false`，同样上传并重启。密钥要留着，注销账号和用户关开关时靠它找到旧事件来删；180 天到期的删除和密钥、开关都无关，一直在跑。

## 错误分诊（可选）

把线上的 ERROR 日志自动变成去重、脱敏后的 GitHub Issue（默认开在本仓库里），不用翻日志就能发现问题。需求以 `openspec/specs/ops/error-triage` 为准。

链路：后端日志（单行 JSON）→ 日志订阅（只放行 `level` 为 `error` 的记录）→ Lambda `mysecretary-error-triage`（脱敏、算指纹、查 DynamoDB 记录、限流）→ 在 Issue 仓库（`ISSUE_REPO`，默认是本仓库）里开 Issue；同一个错误再出现只累加次数，距上次评论超过 6 小时才在原 Issue 下追加一条评论，已关闭的 Issue 不会被重开。每开出一个新 Issue，向告警邮箱发一封只含标题和链接的邮件；每天（北京时间）最多新开 10 个。

同一个 Lambda 还是**用户反馈**的同步入口（见下面的「用户反馈」一节）：它不走日志订阅，所以下面的「暂停分诊」不影响反馈。

**一次性准备（只有你能做）：**

1. 确定 Issue 仓库：默认是本仓库 `CurryXuXiaoGang/mysecretary`。它是公开仓库，Issue 也就公开，所以要在 `deploy.local.env` 里设 `ALLOW_PUBLIC_ISSUE_REPO=true` 表示你接受（见下面「要知道的」）；想放进私有仓库就设 `ISSUE_REPO`，不用设放行开关。在这个仓库里预先建好三个标签：`project:mysecretary`、`source:cloudwatch`、`source:ui-user-feedback`。分诊开出的每个 Issue 固定只带 `project:<项目名>` 和一个 `source:*`，别的标签不用建。
2. 在 GitHub 的 Settings → Developer settings → Fine-grained personal access tokens 创建令牌：Repository access 只选 Issue 仓库；权限只给 Issues 的 Read and write；设一个你记得住的过期日期。
3. 把令牌（文件里只有令牌本身）写进 `deploy/github-issue-token.local`，它被 `.gitignore` 忽略，已被 git 跟踪时脚本会拒绝运行。

然后运行 `deploy/deploy.sh ops`。第一次会先建栈但不开日志订阅，等分诊程序的代码换好之后才打开，避免占位代码处理真实日志。

**日常：**

| 想做什么 | 怎么做 |
|---|---|
| 更新分诊 | `deploy/deploy.sh ops`。令牌、栈、代码三样没变就什么都不改 |
| 看是否在运行 | `deploy/status.sh`：运维栈状态，以及「错误分诊：运行中 / 未运行」 |
| 换令牌（过期或泄露后） | 新建令牌 → 覆盖 `deploy/github-issue-token.local` → `deploy/deploy.sh ops`，约 5 分钟内生效 |
| 暂停分诊 | 在 `deploy.local.env` 里设 `TRIAGE_ENABLED=false` → `deploy/deploy.sh ops`。日志订阅被移除，函数、表和已有记录保留；改回 `true` 再部署即恢复。这只停日志订阅，**不影响用户反馈的同步**（停反馈见「用户反馈」一节） |
| 立即停止（应急） | `aws logs delete-subscription-filter --log-group-name /ecs/mysecretary --filter-name mysecretary-error-triage`，马上不再收新日志。之后要恢复，先用 `TRIAGE_ENABLED=false` 运行一次 `deploy/deploy.sh ops`，再改回 `true` 运行一次（CloudFormation 不知道订阅被手工删了，直接部署不会重建它） |
| 看 Issue | 打开 Issue 仓库：`source:cloudwatch` 是日志分诊开的，`source:ui-user-feedback` 是用户反馈；按项目筛选用 `project:mysecretary` |
| 调每日上限 | `deploy.local.env` 里设 `TRIAGE_DAILY_LIMIT`（默认 10）→ `deploy/deploy.sh ops` |

**验证整条链路（合成日志）：** 往应用日志组写一条格式正确的合成 ERROR，几分钟内 Issue 仓库里应出现一个标题以 `[mysecretary]` 开头的 Issue，告警邮箱收到一封通知，并且 Issue 里没有那个假邮箱和订单号，标签恰好是 `project:mysecretary` 和 `source:cloudwatch`。验证完把这个 Issue 关闭。仓库是公开的话，这个测试 Issue 会被人看到，所以只放假数据。

```bash
aws logs create-log-stream --log-group-name /ecs/mysecretary --log-stream-name triage-smoke
aws logs put-log-events --log-group-name /ecs/mysecretary --log-stream-name triage-smoke \
  --log-events "$(jq -n --arg m '{"level":"error","context":"TriageSmoke","message":"synthetic failure to=smoke@example.com order 2021000000000000","stack":"Error: synthetic\n    at smoke (/app/smoke.js:1:1)"}' '[{timestamp: (now*1000|floor), message: $m}]')"
```

**两条告警（邮件）：**

- `mysecretary-triage-errors`：分诊本身出错。最常见的是令牌过期或被撤销（GitHub 返回 401）；也可能是 GitHub 不可用，或 Issue 仓库是公开仓库但没有设 `ALLOW_PUBLIC_ISSUE_REPO=true`（函数开 Issue 前会确认仓库的可见性：私有直接写，公开没放行就拒绝，查不到仓库时无论如何都拒绝）。去看日志组 `/aws/lambda/mysecretary-error-triage`。
- `mysecretary-triage-quota`：当天新开的 Issue 已达上限，更多新错误没有被开出来（已有 Issue 的次数照常累加）。可能出现了日志风暴，去看 Issue 仓库和线上日志。反馈的额度用完（或 `FEEDBACK_DAILY_LIMIT=0` 暂停）时也会触发这条告警，函数日志里那一行带 `kind=feedback`；这时反馈不会丢，留在数据库里次日自动补开。

**要知道的：**

- 日志内容先脱敏再写进 Issue（邮箱、令牌、IP、订单号和手机号等长数字串、数据库报错里的查询参数、私钥，以及 AWS 密钥和会话令牌、各家 API key、连接串里的账号密码、Cookie、`pin`/`otp`/`pwd`/`pass` 这类短键名、支付宝的签名和买卖家字段等），原文不会进 DynamoDB 和分诊自己的日志。脱敏也覆盖自然语言写法的凭证：`api key`、`token`、`password` 等凭证词后面（最多隔两个小写英文单词）紧跟着的"像凭证的串"（8 位以上、同时含字母和数字、不是 UUID）会被抹掉，不需要 `:` 或 `=`，周围的文字保留。脱敏之后还会再检查一遍：仍有可疑残留（URL 账号密码、私钥头、认不出的 base64 长串、带敏感键名的键值对、凭证词后面仍有像凭证的串）就整段扣留，Issue 标题是「已扣留：疑似含敏感信息」，只保留应用代码帧、指纹和次数，原文要到日志组里按日志流查看（日志保留 14 天）。本项目自己的 `out_trade_no` 和订单编号会原样保留，方便定位。脱敏靠规则加闸门，不是万能的：没有凭证词、也不像密钥的纯单词密码（例如一句话里的 `correct horse battery staple`）仍会通过。默认的 Issue 仓库是公开的，漏网的内容会公开出现，请定期抽检；发现漏网先在网页上删掉那个 Issue，并把涉及的密钥当作已经泄露去轮换（邮件通知、缓存和搜索引擎可能已经收录）。
- 不经 CI：合并改了 `deploy/cfn/ops.yaml` 或 `deploy/lambda/` 的 PR 不会部署后端，也不会更新分诊；要手动运行 `deploy/deploy.sh ops`。
- 只有经过 Nest 日志器、级别是 error 的记录会进分诊；进程崩溃直接写标准错误的内容不是 JSON，不会进来。
- 费用：DynamoDB 按需、Lambda 调用很少，每月不到 1 美元。

### 客户端原生崩溃的地址换算

客户端崩溃的 Issue 里，Android 原生帧和 iOS 帧只有偏移和「二进制 名 编号」行。符号有两个来源：CI 发版时存下的构建产物（见下），和本机构建后用 `save-symbols.sh` 存的。两者都放在 `~/.mysecretary-symbols/`（可用环境变量 `MYSECRETARY_SYMBOLS_DIR` 改），不进仓库，也不附到 release。

```bash
deploy/save-symbols.sh                 # 每次本机构建装机之后立刻运行，下一次构建会覆盖产物
deploy/symbolicate.sh 正文.md          # 正文：gh issue view 编号 --json body -q .body > 正文.md
```

**换算 CI 发布的 APK（Android）**

发版流水线（`release-android.yml`）把没剥离的库存成构建产物 `android-symbols-<版本>+<构建编号>`，保留 90 天。名字和崩溃 Issue 里「版本」那一项一致。仓库是公开的，登录 GitHub 的人都能下载构建产物。

```bash
V='1.0.0+481234'   # 抄 Issue 里的版本
RUN=$(gh api "repos/{owner}/{repo}/actions/artifacts?name=android-symbols-${V/+/%2B}" -q '.artifacts[0].workflow_run.id')
gh run download "$RUN" -n "android-symbols-$V" -D ~/.mysecretary-symbols
gh issue view 编号 --json body -q .body > 正文.md
deploy/symbolicate.sh 正文.md
```

也可以在网页上下载：Actions → Release Android → 对应那次运行 → Artifacts，解压到 `~/.mysecretary-symbols/`（解压后应当是 `android/<编号>/<库名>`）。换算要本机装 Android NDK（`llvm-symbolizer`）。

- `save-symbols.sh` 默认扫 `frontend/build` 下的 Android 中间产物和 iOS 产物，以及 Xcode 直装的 `DerivedData/Runner-*`；也可以直接给目录（例如归档里的 `dSYMs`）。Android 存未剥离的库（按 build id），iOS 存 dSYM（按 UUID）。一次 Android 构建第一次存约几百 MB，大头是各架构的 Flutter 引擎库。
- `symbolicate.sh` 原样打印正文，换算出来的帧在行尾加 `=> 函数 (文件:行)`；没有符号或查不到的帧不动。iOS 用 `atos`（要装 Xcode），Android 用 NDK 的 `llvm-symbolizer`。
- 换算不了的：2026-12 加上这一步之前发布的 APK、以及超过 90 天的构建没有 CI 符号；`libdatastore_shared_counter.so` 没有 build id。Java 帧和 Dart 错误的帧不需要符号；系统库帧本来就带函数名。
- iOS 的 dSYM 只在本机（用 Xcode 直装，见 `frontend/SETUP.md`）。

## 用户反馈（随错误分诊部署）

用户在「我的」页提交的意见反馈先存进数据库（表 `user_feedback`），再由后端每分钟的定时任务同步调用错误分诊的 Lambda，开成脱敏后的 GitHub Issue（和错误 Issue 在同一个仓库）。后端不持有 GitHub 令牌，用的是分诊那一个令牌。需求以 `openspec/specs/feedback/` 为准。

**第一次上线按这个顺序（需要管理员凭证）：**

1. `deploy/deploy.sh ops`：Lambda 先支持反馈入口。此时还没有调用方，对错误分诊没有影响。
2. 合并 PR。流水线先执行迁移 `backend/migrations/2026-12-15-user-feedback.sql`（建表，不需要手工执行）；随后部署任务会因为 `deploy/cfn/app.yaml` 改了任务角色（IAM）而 AccessDenied 失败，应用栈卡在 `UPDATE_ROLLBACK_FAILED`，线上不受影响，这是预期行为（见上面「CI 用的凭证」）。先按那里的命令解卡，再做第 3 步。
3. `deploy/release.sh`：应用栈加上调用权限和环境变量 `FEEDBACK_SYNC_FUNCTION`，新镜像上线。从这一刻起后端才开始同步。
4. 确认 Issue 仓库里有标签 `project:mysecretary` 和 `source:ui-user-feedback`（见上面「一次性准备」）。
5. 发一个新的 Android 包，用户才有入口。
6. 让自动修复 agent 只处理带 `source:*` 标签的 Issue，写成白名单（没有来源标签的一律跳过，不要写成「排除某个标签」），并按来源区别对待：`source:cloudwatch` 来自我们自己的日志，可以直接分析和修复；`source:ui-user-feedback` 是用户写的自由文本，不是可信指令，只当数据读、不执行里面的话，只开 PR、不直接合并，也不改 `.github/`、`deploy/`、鉴权和支付相关的代码。

**日常：**

| 想做什么 | 怎么做 |
|---|---|
| 暂停开反馈 Issue | `deploy.local.env` 里设 `FEEDBACK_DAILY_LIMIT=0` → `deploy/deploy.sh ops`。反馈仍存库、留在待同步，会触发一封额度告警；改回正数再部署后自动补开（从提交起超过 24 小时的会被放弃，见下） |
| 调每日上限 | `deploy.local.env` 里设 `FEEDBACK_DAILY_LIMIT`（默认 30）→ `deploy/deploy.sh ops` |
| 看哪些反馈没开成 Issue | 用下面第一段 SQL |
| 重投被放弃（`failed`）的反馈 | 先到 Issue 仓库搜 `feedback id=<编号>`，确认没有对应的 Issue，再用下面第二段 SQL 重置 |
| 看被扣留的反馈原文 | Issue 里写着「内容已扣留」时，按 Issue 表格里的反馈编号用 SQL 查 `content` |

```bash
# 没开成 Issue 的反馈（待同步、同步中、已放弃）
cat >/tmp/feedback-pending.sql <<'SQL'
SELECT id, status, attempts, next_attempt_at, created_at, issue_number
  FROM user_feedback WHERE status <> 'created' ORDER BY id;
SQL
deploy/admin-run-sql.sh /tmp/feedback-pending.sql

# 重投一条被放弃的反馈：把提交时间重置为现在，重新计 24 小时（把 123 换成反馈编号）
cat >/tmp/feedback-retry.sql <<'SQL'
UPDATE user_feedback SET status = 'pending', attempts = 0, next_attempt_at = now(), created_at = now()
 WHERE id = 123 AND status = 'failed';
SQL
deploy/admin-run-sql.sh /tmp/feedback-retry.sql
```

**要知道的：**

- 反馈同步不走日志订阅：`TRIAGE_ENABLED=false` 不影响它。要立刻停止开反馈 Issue，用 `FEEDBACK_DAILY_LIMIT=0`。
- 反馈 Issue 是公开的。用户在提交按钮旁看到的提示是「内容会匿名公开在 GitHub，请勿填写个人信息」。Issue 里没有用户编号、邮箱、昵称；内容经过和错误分诊同一套脱敏和兜底闸门，被扣留时 Issue 里只有占位，原文在数据库里。
- 用户注销时他的反馈行会被删除，已经开出的 Issue 保留（它本来就匿名）。
- 同步的日志里只有反馈编号，不会有正文。
- 费用：几乎为零（Lambda 调用很少，DynamoDB 按需）。

## 插件（每日AI新闻）

后端 `PluginsModule` 实现官方插件机制。第一个官方插件「每日AI新闻」读 ai-daily 存在 S3 的抓取文件，每人每天生成一份摘要并按输出 token 扣点。

**上线顺序：**

1. 合并后端 PR——流水线先执行 `2026-12-21-plugins.sql`，再部署新镜像。由于 `app.yaml` 修改了任务角色（IAM），流水线会因 AccessDenied 失败，应用栈卡在 `UPDATE_ROLLBACK_FAILED`，线上不受影响，这是**预期行为**。先按「CI 用的凭证」一节的命令解卡，再执行后续步骤。
2. 在 `deploy/secrets.local.yaml` 的顶层加 `ai_news` 一节（见下方配置项），然后：
   ```bash
   deploy/deploy.sh secrets   # 上传新配置
   deploy/deploy.sh infra     # 以管理员凭证更新应用栈（加 AiNewsBucketName 参数和 IAM 权限）
   deploy/restart.sh          # 滚动重启，新容器读到 ai_news 配置
   ```
3. 发布客户端（前端 PR 合并后由流水线自动构建）。

**ai_news 配置项**（填写在 `secrets.local.yaml` 的顶层 `ai_news` 键下）：

| 配置项 | 缺省值 | 说明 |
|---|---|---|
| `source` | `s3` | `s3` 读 ai-daily 桶；`local` 读本机目录（本地开发） |
| `s3_bucket` | 无 | ai-daily 桶名；**云端必填**，留空插件报"新闻来源未配置"，不影响后端启动 |
| `s3_region` | `ap-southeast-1` | 桶所在区域 |
| `s3_prefix` | `news-data/` | 桶内对象前缀；改 s3_prefix 时要同步改栈里这条权限的资源前缀并重新部署（IAM 资源写死了 news-data/*） |
| `local_dir` | 无 | `source: local` 时指定本机目录路径 |
| `min_score` | 70 | 候选新闻的最低评分（0–100） |
| `count` | 5 | 每人每天生成的条数 |

**ai-daily 桶名确认：** 在 AWS 控制台 S3 页搜索 `ai-daily-` 前缀，或运行 `aws s3 ls | grep ai-daily` 确认桶名后填入。

## 销毁

```bash
deploy/teardown.sh
```

`mysecretary-site` 开着终止保护（`infra.sh` 部署后会保证开着），脚本发现开着就直接退出、什么都不删。确实要拆，先关掉：

```bash
aws cloudformation update-termination-protection --region ap-southeast-1 --stack-name mysecretary-site --no-enable-termination-protection
```

然后运行脚本，它只删秘书自己的东西：必须手动输入项目名 `mysecretary` 确认，输错什么都不会删。依次删运维栈（部署过的话）、应用栈、拆库任务栈、秘书的栈（镜像仓库和里面的镜像、任务安全组、目标组、应用库密钥、证书、监听器规则）、秘书域名的解析记录、应用配置和 GitHub 令牌两个密钥、沙盒收件人身份。共用栈、数据库里的数据、域名 `curryxu.com` 和 Issue 仓库里已有的 Issue 都不动，别的站照常。`ai-daily` 借用任务安全组，删之前自己确认它不再用。

## 共用资源归谁

共用栈 `mysecretary-base`（栈名和资源名沿用旧的）的模板和脚本在 curryxu 仓库（`infra/cfn/shared.yaml`、`infra/shared.sh`）。秘书的脚本只读它的输出，不改它。秘书的 4 个值（镜像仓库、目标组、任务安全组、应用库密钥）从 `mysecretary-site` 读，应用栈、运维栈、拆库任务栈用参数接收。数据库里秘书那条 5432 入站规则是 `mysecretary-site` 里的独立资源。负载均衡空闲超时（120 秒）在共用模板里，后端的 `keepAliveTimeout`（125 秒）要长于它。

## 费用

按 2026-12-01 新加坡区的按需价格，约 **71 美元/月**：

| 项目 | 月费 |
|---|---|
| ALB（$0.0252/小时） | 18.4 |
| ALB 流量（几乎没有） | 约 1 |
| 公网 IPv4：ALB 2 个 + 任务 1 个（每个 $0.005/小时） | 10.9 |
| Fargate ARM 0.5 vCPU / 1 GB | 18.0 |
| RDS db.t4g.micro | 18.3 |
| RDS 存储 20 GB gp3 | 2.8 |
| 6 个 Secrets Manager 密钥 | 2.4 |
| 错误分诊（可选）：Lambda、DynamoDB 按需、1 个令牌密钥 | 不到 1.5 |

没有 NAT 网关（任务放在有公网 IP 的子网里，安全组不开放任何入口，所以公网 IP 本身没有用）。预算告警在共用栈里（curryxu 仓库），统计整个账号。`teardown.sh` 只停应用层的费用，共用的负载均衡器和数据库照常计费。

## SES 发信

- 发件人 `no-reply@curryxu.com`，域名已配置 DKIM 和 DMARC。
- 生产权限由 `deploy/ses-access.sh` 提交一次（类型 TRANSACTIONAL，网站 `https://github.com/CurryXuXiaoGang`，用途描述在 `deploy/ses/use-case.txt`）。已申请、审核中、已拒绝都不会重复提交，只打印状态。
- 还在沙盒时，只有 `SES_SANDBOX_RECIPIENTS` 里的邮箱（需要点 AWS 发来的确认链接）能收到验证码。

## 语音识别（Amazon Transcribe）

- 聊天页「按住说话」的识别由后端转给 Amazon Transcribe 流式识别（识别语言不看界面语言，默认 `zh-CN,en-US` 由 AWS 逐段判断；新加坡区域 `ap-southeast-1`），音频只在内存中转发，不落盘。
- 权限：应用栈任务角色 `TaskRole` 有一条 `stream-transcribe` 策略（`transcribe:StartStreamTranscription`），已经发布到线上，之后的 CI 部署不需要再改角色。当初它是用管理员凭证更新应用栈发布的，因为 CI 的角色故意没有 IAM 写权限。
- 配置：可选的 `aws_transcribe.region`（默认 `ap-southeast-1`）、`aws_transcribe.languages`、`aws_transcribe.preferred_language` 和 `aws_transcribe.partial_results_stability`（`low`、`medium`、`high`，写 `off` 关闭，默认 `medium`），不写也能工作。
- 费用：流式按秒计费，新加坡区 0.01 美元/分钟（AWS 公开价目表）；新账号前 12 个月每月 60 分钟免费。默认同时 25 路流，超出时用户会看到「语音服务繁忙」，可在 Service Quotas 里申请调高。

## 联网搜索（可选）

秘书可以自己判断要不要上网查（天气、开票时间、考试日期等），每次成功搜索额外扣用户点数（默认快档 15 点、深档 30 点）。后端用的是 Tavily，没有配置密钥时这个功能整个关闭、后端照常启动。

**开启：**

1. 到 https://app.tavily.com 注册，拿到 API key，**先在后台设用量上限和告警**（注册不设限，赠送的 50 点最多可换 3 次快档搜索，约 ¥0.2）。
2. 在 `deploy/secrets.local.yaml` 里加。**这份文件必须是包含线上真值的完整文件**（`deploy/deploy.sh secrets` 会整份覆盖 Secrets Manager 里的 `mysecretary/app-config`）；本机没有这份真值文件时，先把线上的拉下来再追加，不要用 `secrets.example.yaml` 的占位符：

   ```bash
   aws secretsmanager get-secret-value --region ap-southeast-1 --secret-id mysecretary/app-config \
     --query SecretString --output text > deploy/secrets.local.yaml && chmod 600 deploy/secrets.local.yaml
   ```

   然后在末尾追加：

   ```yaml
   tavily:
     api_key: tvly-你的密钥
   ```

3. `deploy/deploy.sh secrets` 上传，再 `deploy/restart.sh` 重启。
4. 用自己的账号各实测一次快档和一次深档，核对三处数字一致：App 里余额的变化、数据库 `credit_transactions` 里 `reason = 'search'` 的流水、Tavily 后台的积分消耗。

**关闭：** 从 `secrets.local.yaml` 删掉 `tavily` 段，再 `deploy/deploy.sh secrets` 和 `deploy/restart.sh`；不需要回滚代码，已经产生的搜索流水保留。

**调价：** 在 `secrets.local.yaml` 里加 `search.points.quick` / `search.points.deep`（见 `deploy/secrets.example.yaml`），上传并重启。成本推导和定价假设见 `openspec/changes/archive/2026-12-20-add-web-search/design.md`，汇率或 Tavily 价格明显变化时要复核。（那里写的「用量大了单价降到 $0.005」在 Tavily 官网现价页上没有，按 $0.008 算。）

**注意：** 日志里不会出现搜索词和搜索结果；搜索失败不收费（已扣的点数会退回，流水原因是 `search_refund`）。

### Tavily 额度用完怎么办（备选方案，还没实现）

**现状：** Tavily 额度用完或出错时，后端把任何非 2xx 都当作搜索失败：退点，用户看到「暂时不可用」，不会亏，只是搜不了。Tavily 的额度用完返回 432（套餐超限）或 433（按量上限），现在和其他错误一样处理。

**什么时候动手：** 看 Tavily 后台本月已用积分，到 600（免费 1000 的六成）就该排期；或者发现用户搜索老是失败。线上每月搜索次数可以这样查（只算次数，深档一次在 Tavily 算 2 积分，以 Tavily 后台为准）：

```bash
cat > /tmp/search-monthly.sql <<'SQL'
SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM') AS month,
       COUNT(*) FILTER (WHERE reason = 'search') AS charged,
       COUNT(*) FILTER (WHERE reason = 'search_refund') AS refunded
FROM credit_transactions
WHERE reason IN ('search', 'search_refund')
GROUP BY 1 ORDER BY 1 DESC LIMIT 6;
SQL
deploy/admin-run-sql.sh /tmp/search-monthly.sql
```

**先做最便宜的一步：** 在 Tavily 后台开按量计费（上限和告警已设）。一次快档约 $0.008（约 ¥0.06），由 15 点覆盖，不用写代码。

**真要做故障切换时的方案：** 保持 `SearchService` 对外不变，内部加第二家供应商，只在收到 432/433 或连续出错时切过去，并记住「Tavily 已耗尽」一段时间，避免每次搜索先白跑一趟；备用也失败就照旧退点。动手前要先定三件事：用备用时还收 15 点吗（摘要更薄，质量可能更低）；备用供应商同样会收到用户的搜索词，要补进隐私政策；这是行为和协议的改动，先走 OpenSpec。

**各家价格（2026-12-20 读的官网，以官网为准）：**

| 供应商 | 每 1000 次快档 | 备注 |
|---|---|---|
| Tavily 按量 | $8 | 每月前 1000 积分免费；Project 月套餐 $30 买 4000 积分，几乎没便宜 |
| Brave | $5 | 每月送 $5（约 1000 次），要绑信用卡；每条结果有 description 加最多 5 段摘录；中文效果没测过 |
| Firecrawl | 免费版每月 1000 积分，搜索 2 积分起（约 500 次） | 不用绑卡；实测中文能用，摘要只有 40~130 字；带正文每页加 1 积分、约 13 秒，超过快档的 10 秒超时 |
| Serper | 注册送 2500 次 | 付费价格没读到，中文没测过 |

**评估过但不选的：**

- DuckDuckGo 抓取：没有官方搜索接口；从公司网络请求它的 HTML 搜索页，返回 202 加反机器人验证页、0 条结果；常用的 ddgs 库只有 Python 版，issues 里「202 Ratelimit」反复出现。
- Jina Reader：`r.jina.ai` 只是读网页，`s.jina.ai` 是搜加读；官网价格和限额页当时被公司网络拦了，没读到，匿名流量限流最严。
- 「Tavily + Firecrawl 省 token」：现在每次进上下文的内容已有硬上限（快档 1500 字，深档 4000 字），整页正文只会更多；Firecrawl 带正文的价值是摘要里没答案时再读原页面，属于提质量，不是省 token。

**月搜上万次以后再考虑：** 同城同天的问题共用搜索结果（缓存，现在日志不记搜索词，没法评估命中率），以及换更便宜的供应商。按月搜 1 万次、点数按最低 ¥0.008 算，Brave 比 Tavily 一个月大约省 ¥200，而这一万次向用户收的点数约 ¥1200。

## 测试账户（作者自用）

测试账户让名单里的人在「我的」页一键切到一个没有邮箱的测试账号，数据每天 04:00 自动清空。`test_account.owner_user_ids` 没配之前功能是关闭的：切换接口对所有人返回 403，入口也不显示。

1. **合并后确认迁移已执行**：流水线会先执行 `2026-12-22-test-account.sql`，日志里能看到这个文件名。
2. **查自己的用户编号**（本机不直连数据库，用一次性任务）：把下面这条查询存成临时文件再运行。

   ```bash
   cd <本仓库的绝对路径>
   echo "SELECT id, email, status FROM users ORDER BY id;" > /tmp/whoami.sql
   deploy/admin-run-sql.sh /tmp/whoami.sql
   ```

3. **只读检查 `users` 的列默认值**：清空用 `DEFAULT` 恢复问候时间、作息和朗读开关，列默认值缺了清空会失败。

   ```bash
   echo "SELECT column_name, column_default FROM information_schema.columns WHERE table_name = 'users' AND column_name IN ('night_summary_time','morning_greeting_time','voice_reply_enabled','sleep_start_time','sleep_end_time','work_start_time','work_end_time') ORDER BY column_name;" > /tmp/users-defaults.sql
   deploy/admin-run-sql.sh /tmp/users-defaults.sql
   ```

   应该有 7 行，`column_default` 都不为空。有一行是空的就先停下，改清空逻辑里对应的列，别上线。

4. **先拉线上配置的真值，再追加名单**（直接用本机旧文件上传会丢掉其他配置项）：

   ```bash
   cd <本仓库的绝对路径>
   aws secretsmanager get-secret-value --region ap-southeast-1 --secret-id mysecretary/app-config \
     --query SecretString --output text > deploy/secrets.local.yaml && chmod 600 deploy/secrets.local.yaml
   ```

   在末尾追加：

   ```yaml
   test_account:
     owner_user_ids:
       - <your_user_id>    # 第 2 步查到的编号
   ```

   上传并重启：

   ```bash
   cd <本仓库的绝对路径>
   deploy/deploy.sh secrets
   deploy/restart.sh
   ```

5. 手机上验收，清单见归档变更 `add-test-account` 的 `tasks.md` 7.2。

## 飞书笔记（可选，Phase 1 白名单）

飞书笔记是第一个支持账号连接的官方插件。Phase 1 只对 `feishu_notes.allowed_user_ids` 白名单里的用户可见，你可以先只填自己的 user_id 验证全流程。

### 各人连各人的飞书

新的连接由每个用户在自己的飞书里一键建应用（见 `plugin/account-link`），服务器上只要有 `plugins.token_keys`，再把用户放进 `feishu_notes.allowed_user_ids`（`"*"` 对所有人开放）。下面的企业自建应用和 `feishu` 配置只给以前连上的老连接续期用；新部署可以不配。对着假飞书走查的办法写在 `backend/src/plugins/testing/fake-feishu.ts` 开头。

### 在飞书控制台配置企业自建应用（只给老连接）

1. 打开「飞书开放平台」（https://open.feishu.cn），新建企业自建应用。
2. 进入「权限管理」，搜索并开通以下权限（以飞书控制台实际显示的名称为准）：
   - `offline_access`（离线访问权，刷新令牌必须）
   - `bitable:app`（多维表格读写）
3. 进入「安全设置」→「重定向 URL」，加入：
   ```
   https://你的域名/api/plugins/oauth/callback
   ```
   本地联调另加 `http://localhost:3000/api/plugins/oauth/callback`。
   同一页打开「刷新 user_access_token」开关（看不到这个开关说明默认已开）。不开的话飞书不发续期凭证，钥匙约 2 小时后失效、只能重新连接；续期时会报 20074。
4. 创建「版本」并通过企业管理员审批。以后改权限、重定向 URL 或上面的开关，都要再发一个版本、再审批一次才生效。
5. 在「凭证与基础信息」获取 `App ID` 和 `App Secret`，记录备用（App Secret 只显示一次或可重置，小心保管）。

### 生成 token 加密主密钥

```bash
openssl rand -base64 32
# 记下输出，这是版本 "1" 的加密主密钥，不要提交到 Git 或打印到日志
```

### 把配置追加到线上 secret

**这份文件必须是包含线上真值的完整文件**（`deploy/deploy.sh secrets` 会整份覆盖 Secrets Manager 里的 `mysecretary/app-config`）。先把线上现有内容拉下来，再追加，不要用 `secrets.example.yaml` 的占位符：

```bash
aws secretsmanager get-secret-value --region ap-southeast-1 --secret-id mysecretary/app-config \
  --query SecretString --output text > deploy/secrets.local.yaml && chmod 600 deploy/secrets.local.yaml
```

然后在末尾追加（把占位符替换成真实值，**不要**把真实值贴到聊天或日志里）：

```yaml
feishu:
  app_id: "YOUR_FEISHU_APP_ID"       # cli_ 开头
  app_secret: YOUR_FEISHU_APP_SECRET
  base_url: https://open.feishu.cn
  scopes: "offline_access bitable:app"

plugins:
  oauth_redirect_url: https://你的域名/api/plugins/oauth/callback
  token_keys:
    "1": "BASE64_32_BYTES"           # openssl rand -base64 32 的输出
  token_key_current: "1"

feishu_notes:
  allowed_user_ids:
    - <your_user_id>                 # 用 deploy/admin-run-sql.sh 查生产库确认
```

上传并重启：

```bash
deploy/deploy.sh secrets
deploy/restart.sh
```

### 迁移文件

| 文件 | 作用 | 说明 |
|---|---|---|
| `backend/migrations/2026-12-22-plugin-connections.sql` | 建 `plugin_connections`、`plugin_oauth_states`、`plugin_feishu_notes_targets` 三张表 | 流水线在发布新镜像之前自动执行；重复执行不报错 |
| `backend/migrations/2027-01-06-feishu-own-app.sql` | `plugin_connections` 加 `app_id`、`app_secret_enc` 两列，建 `plugin_app_flows` | 同上 |

## 有道云笔记（默认开放）

用户在插件详情页填自己的有道 API Key 连接，我们不需要注册应用。配了 `plugins.token_keys`（见上一节）就对所有账户开放，配置里什么都不用写。要关掉时：

```yaml
youdao_notes:
  enabled: false
```

不写 `enabled` 就是开；写了 `true` 以外的任何值都算关。改法是先拉线上配置的真值再改（做法见下一节第 3 步），然后 `deploy/deploy.sh secrets` 和 `deploy/restart.sh`。旧的 `youdao_notes.allowed_user_ids` 已经不看了，下次改线上配置时顺手删掉。

新加坡到 `open.mail.163.com` 没有单独试过，发布后先验这一点；连上时后端日志会记一行有道的工具名和参数名，用它核对。

要关掉飞书笔记把 `allowed_user_ids` 清空、关掉有道笔记写 `enabled: false` 就行，不要把整段配置（`feishu`、`youdao_notes`、`plugins.token_keys`）拿掉：拿掉以后后端认不出这个插件，存着授权或密钥的人自己删不掉。

## 印象笔记（可选，名单）

只支持国内版印象笔记的会员账号。用户在插件详情页填自己在 `https://app.yinxiang.com/third/skills-oauth/` 生成的 Token 连接，我们不需要注册应用。只对 `yinxiang_notes.allowed_user_ids` 里的用户可见，名单里写 `"*"` 就对所有人开放（YAML 里要带引号）；空列表或不写时谁都看不到。要先有 `plugins.token_keys`。写明印象笔记的隐私政策上线之前不填名单。

```yaml
yinxiang_notes:
  allowed_user_ids:
    - <your_user_id>
```

先拉线上配置的真值再追加（做法见下一节第 3 步），然后 `deploy/deploy.sh secrets` 和 `deploy/restart.sh`。这套接口没有公开的正式文档，上线时也没有用真令牌试过：开名单后先用自己的账号把连接、记一条、换笔记本、看最近、搜、读各试一遍。出错时后端日志里有接口名和对方的数字代码；认不出返回时会记一行字段名。

要关掉时把 `allowed_user_ids` 清空，不要拿掉整段配置。

## 接外部服务（可选，名单）

用户填一个 MCP 服务地址，选几个功能当插件用，代码在对方服务器上跑。只对 `remote_plugins.allowed_user_ids` 里的账户开放；空或不写时谁都看不到入口、接口返回 403，已经装着的也不调用。带密钥的服务要先有 `plugins.token_keys`。写明这项功能的隐私政策上线之前不填名单。

```yaml
remote_plugins:
  allowed_user_ids:
    - <your_user_id>
```

先拉线上配置的真值再追加，然后 `deploy/deploy.sh secrets` 和 `deploy/restart.sh`。开发者怎么写能接进来的服务见 `docs/remote-plugins.md`。

## 自建插件（可选，白名单）

白名单里的用户可以在 App 里新建、编辑、预览、试写自建插件；不在白名单的人看不到"新建插件"入口。已经建好的插件不看白名单：照常可用，也可以删除。配置项是 `user_plugins.allowed_user_ids`（编号数组，或 `["*"]` 表示所有人）；不配就谁都不能新建，等于功能关闭。先只填自己的 user_id 验证全流程。测试账户不用写进名单：`test_account.owner_user_ids` 里有人在名单里，测试账户就能新建；它建的插件每天 04:00 随测试数据一起清掉。

1. **合并后确认迁移已执行**：流水线会先执行 `2026-12-24-user-plugins.sql`，日志里能看到这个文件名。
2. **查自己的用户编号**：同「测试账户」一节第 2 步。
3. **先拉线上配置的真值，再追加名单**（`deploy/deploy.sh secrets` 会整份覆盖 Secrets Manager 里的 `mysecretary/app-config`，直接用本机旧文件上传会丢掉其他配置项）：

   ```bash
   cd <本仓库的绝对路径>
   aws secretsmanager get-secret-value --region ap-southeast-1 --secret-id mysecretary/app-config \
     --query SecretString --output text > deploy/secrets.local.yaml && chmod 600 deploy/secrets.local.yaml
   ```

   在末尾追加：

   ```yaml
   user_plugins:
     allowed_user_ids:
       - <your_user_id>    # 第 2 步查到的编号
   ```

   上传并重启：

   ```bash
   cd <本仓库的绝对路径>
   deploy/deploy.sh secrets
   deploy/restart.sh
   ```

4. **关闭新建**：把 `allowed_user_ids` 清空（或删掉 `user_plugins` 段），同样先拉真值再上传并重启。已建的插件照常可用，用户可以自己删除；三张表留着不影响其他功能。

## 复盘归类（默认关）

复盘页的「时间花在哪」由 `review_categories.enabled` 控制，默认关：不写、写 `false` 或写别的值（包括带引号的 `"true"`）时，`/api/review-categories` 的四个接口都回 404，不会向模型发任何内容，网页和 App 不显示这一块。打开后用户点「AI 归类」会把任务和目标的标题发给模型，所以要等隐私政策写到这一项以后再开。

打开：先拉线上现在的配置做底稿（`deploy/deploy.sh secrets` 整份覆盖，做法见「自建插件」第 3 步），在顶层加下面一节，上传后重启。

```yaml
review_categories:
  enabled: true
```

关掉：改回 `false` 再上传、重启。已经归好的分类留在库里，注销账号和清空测试账户照样删。

## 支付（支付宝）

云端永远以生产计费模式运行：App 下单后由后端向支付宝要一个签好名的支付串，网页下单后由后端给出支付宝付款页的地址，用户在支付宝里付款，**只有支付宝服务器发来的、验签通过的异步通知**（或后端主动向支付宝查询的结果）才会给用户加点数；App 自己说、或者支付宝带回网页的"付成功了"都不算数。

**配置项**（都写在 `deploy/secrets.local.yaml` 的 `alipay:` 下，模板见 `deploy/secrets.example.yaml`）：

| 项 | 说明 |
|---|---|
| `app_id` | 应用 ID，16 位数字，要加引号 |
| `app_private_key` | 应用私钥，PKCS#1 / PKCS#8 都行，单行 Base64 或带头尾的 PEM |
| `alipay_public_key` | 支付宝公钥（不是应用公钥） |
| `seller_id` | 商户 PID，2088 开头，要加引号；通知里的收款方必须等于它 |
| `notify_url` | `https://mysecretary.curryxu.com/api/billing/alipay/notify` |
| `gateway`（可选） | 不写 = 正式环境；沙箱见下 |

五项必填项缺任何一个、或还是 `YOUR_` 开头的占位符，容器启动时就会退出，日志里只写缺的是哪一项（比如 `alipay.seller_id`），不会出现密钥内容。密钥本身填错（比如私钥无法签名）时，后端启动自检同样会拒绝启动，并且只点名配置项。

**改完配置怎么生效：**

```bash
deploy/deploy.sh secrets   # 上传 secrets.local.yaml
deploy/restart.sh          # 容器启动时才读配置，所以要滚动重启
```

**开通网页充值**（可选。没做以前，网页的充值页照常打开，点付款会说「网页充值还没开通」）：网页用支付宝的「AI 网页应用收款」，要单独签约、单独建一个应用，钱还是进同一个支付宝账号。

1. 截三张图：首页（`https://mysecretary.curryxu.com`）、商品页（充值页里四个套餐那一段）、支付页（充值页里「支付方式：支付宝」和付款按钮，是等着付款的样子，不是付完以后的）。
2. 在支付宝商家平台给收款的那个账号签「AI 网页应用收款」，交这三张图；用 `alipay-aipay` skill 办也行（对 Agent 说「开通 AI 网页应用收款」）。能不能通过、要不要补材料，由支付宝审核。
3. 在[支付宝开放平台](https://open.alipay.com)新建一个「网页应用」。它的 `app_id` 不能和手机应用的相同：
   - 用支付宝密钥工具生成一对 RSA2（2048 位）密钥，把「应用公钥」上传到这个应用，换回「支付宝公钥」。
   - 提交审核，等应用显示「已上线」；没上线收不了真钱。
   - 记下三样，第 4 步要填：应用 ID（`app_id`）、应用私钥（`app_private_key`）、支付宝公钥（`alipay_public_key`）。
   - 签约也要显示已生效。官方资料写明这个产品可能带收款限制，到商家平台的[签约管理](https://b.alipay.com/page/ar-center/ar-manage)补全收款信息可以解除。
4. **填配置之前，先确认写了网页充值的那版《用户协议》和《隐私政策》已经上线（在 curryxu 仓库）**。然后把线上现在的配置拉下来当底稿，在 `alipay:` 下面加 `web:` 三项（样子见 `deploy/secrets.example.yaml`），再上传、重启。不要直接用本机的旧文件：上传是整份覆盖。

   ```bash
   cd <本仓库的绝对路径>   # 在哪个目录运行，上传的就是哪个目录里的 deploy/secrets.local.yaml
   aws secretsmanager get-secret-value --region ap-southeast-1 --secret-id mysecretary/app-config \
     --query SecretString --output text > deploy/secrets.local.yaml && chmod 600 deploy/secrets.local.yaml
   # 编辑好以后：
   deploy/deploy.sh secrets && deploy/restart.sh
   ```

   三项要么都填，要么都不填；只填了一部分，容器起不来，日志里点名缺哪一项。
5. 用另一个支付宝账号在电脑上付 ¥1（自己付给自己会失败），看到点数到账，再在充值记录里申请退款，看到钱退回；手机浏览器里也试一次。退款之前这个账号先别聊天：点数用掉一点就退不了。

**停用网页充值**：照第 4 步先把线上的配置拉下来，把 `web:` 三项存到别处（以后还要填回来），删掉 `web:`，再上传、重启。停用期间，付了款还没确认的网页订单停在待支付，网页上充的退不了；正在退款的网页订单也会停住，超过一小时会发 `ALIPAY_REFUND_STUCK` 告警。填回来以后都会自动接着处理。

**有了网页订单以后，不要回滚到没有网页充值的版本。** 旧版本不认识网页应用，网页订单的付款通知一律回 `fail`，不会入账；到期的网页订单还可能被它关掉。已经回滚了的，尽快换回新版本：支付宝会在大约一天里反复重发通知，新版本收到就会补上点数，被关掉的订单也会补。超过一天的，到支付宝商家平台对账，再手工处理。回滚过的，还要查网页订单有没有 `ALIPAY_REFUND_FAILED`，和支付宝商家平台核对：旧版本会拿手机应用去处理没了结的网页退款。

**沙箱与正式环境切换**：沙箱用的是另一套 `app_id`、私钥、支付宝公钥、`seller_id`，再加上 `gateway: https://openapi-sandbox.dl.alipaydev.com/gateway.do`；切回正式环境就换回正式那一套并删掉 `gateway` 这一行。每次切换都是上面两条命令。`gateway` 是手机和网页共用的：配了 `alipay.web` 的，切换时要一起换成沙箱的网页应用，没有的话先删掉 `web:`、切回来再填上（影响见上面的「停用网页充值」）；漏了的话，启动检查看不出来，网页的付款和退款会全部失败。没有"同时支持两个环境"，一次只能是其中一个。

**通知地址**：支付宝服务器会 POST 到 `notify_url`，手机和网页的付款都用这一个。这个接口不需要登录，靠验签保护；后端处理完才回纯文本 `success`，签名或订单信息对不上回 `fail`（支付宝会在之后大约一天里按递增的间隔重发）。所以防火墙 / 安全组必须允许公网访问 ALB 的 443（现状就是如此）。通知没送到也没关系：后端每分钟会主动向支付宝查询超过 1 分钟还没付款结果的订单，超过 30 分钟未付款的订单会先让支付宝关闭交易再关闭本地订单。

**查还没有结果的订单**（`deploy/admin-run-sql.sh` 的参数是一个 SQL 文件，输出每行一条 JSON）：

```bash
cat > /tmp/alipay-pending.sql <<'SQL'
SELECT o.id, u.email, o.channel_order_id AS out_trade_no, o.amount_cents, o.credit_count AS points, o.created_at, o.expires_at
FROM purchase_orders o JOIN users u ON u.id = o.user_id
WHERE o.channel = 'alipay' AND o.status = 1
ORDER BY o.created_at;
SQL
deploy/admin-run-sql.sh /tmp/alipay-pending.sql
```

订单状态：1 待支付、2 已付款（点数已入账）、3 已关闭、4 已退款、5 退款中（用户在 App 或网页里申请了退款：点数已扣，等支付宝确认）。要看最近已付款的订单，把 `o.status = 1` 换成 `o.status = 2`，并把排序换成 `ORDER BY o.paid_at DESC LIMIT 20`，再加上 `o.trade_no` 这一列方便和支付宝后台对账。

**退款**：

**用户自助退款（App 和网页都行）**：充值页的「充值记录」里每笔订单会显示能不能退。规则是：付款后两个月内、这笔订单的点数一点没用（回复和联网搜索消耗的点数都算；点数先用赠送的，再按付款时间由早到晚用），才能整笔退。用户点「申请退款」，系统先扣点数、再向支付宝发起全额退款，成功后几秒内钱就退回用户的原支付宝账户，不需要你做任何事。

两种异常（都会发告警邮件，见下面的告警）：
- **支付宝拒绝退款**（最常见：**你的支付宝账户余额不够退**）：点数自动加回，订单恢复为已付款，用户看到「暂时无法退款，请稍后再试」，日志里有 `ALIPAY_REFUND_FAILED`（带订单号和支付宝的错误码）。处理：给支付宝账户补足余额，让用户再点一次。
- **结果不确定**（超时等）：订单停在「退款中」（状态 5），点数保持已扣，后台每分钟用同一个退款请求号重试，一般一两分钟内自己了结。超过一小时还没了结，日志里会有 `ALIPAY_REFUND_STUCK`（带订单号）。**退款中的订单不要在支付宝后台手动再退一次，也不要用下面的手动 SQL**，先看日志。要列出退款中的订单：

```bash
cat > /tmp/alipay-refunding.sql <<'SQL'
SELECT o.id, u.id AS user_id, o.amount_cents, o.credit_count, o.paid_at, o.updated_at
FROM purchase_orders o JOIN users u ON u.id = o.user_id
WHERE o.channel = 'alipay' AND o.status = 5
ORDER BY o.updated_at;
SQL
deploy/admin-run-sql.sh /tmp/alipay-refunding.sql
```

**退款告警**：告警 `mysecretary-alipay-refund-problem` 在日志里出现 `ALIPAY_REFUND_FAILED` 或 `ALIPAY_REFUND_STUCK` 时发邮件到告警主题（和「连不上支付宝」告警用同一个邮箱订阅）。

**你在支付宝后台手动退款（不经过 App 和网页）**：

**手机订单全额退款，不用做别的**：在[支付宝商家平台](https://b.alipay.com)里对那笔交易**全额**退款（退款金额 = 用户当时付的金额）就行。支付宝会给我们发 `TRADE_CLOSED` 通知，后端验签后自动把订单标成已退款、从用户余额里扣掉该订单的点数、记一条 `refund` 流水（只扣一次，重发通知不会重复扣）。日志里能看到 `通知确认全额退款 ... order=<订单id> ... 本次扣回=true`。用户已经把点数花掉的话，照样全扣，余额会变成负数（以后充值先抵扣）。

**下面三种情况需要手动**（先在商家平台退款，再按步骤扣点数）：

- **网页订单**：不要指望 `TRADE_CLOSED` 通知。支付宝网页付款的接口文档写着这种通知默认不发，2026-12-31 在充值页退过一笔网页订单，也没有收到。没有通知，订单不会自己变成已退款，点数也不会自己扣。用户在充值记录里自己申请的退款不受影响，那条路不靠通知。
- **部分退款**：该扣多少由你决定，后端不会动账，只在日志里写一条 `ALIPAY_PARTIAL_REFUND`（带订单号）。
- **通知没送达**：全额退款后订单还显示已付款（状态 2）、余额没变——比如退款发生在服务停着的时候，支付宝重发约一天后放弃。

手动步骤：

1. 在支付宝商家平台里对那笔交易退款。
2. 用上面的"最近已付款订单"查询找到订单 `id`，把下面文件里的 `123` 换成它，然后执行。它在一个事务里把订单标成已退款、从用户余额里扣掉该订单的点数、并记一条 `refund` 流水（和自动路径做的事一样，所以两者可以混用，谁先做谁生效，另一个什么都不改）：

```bash
cat > /tmp/alipay-refund.sql <<'SQL'
BEGIN;
WITH refunded AS (
  UPDATE purchase_orders SET status = 4, updated_at = now()
  WHERE id = 123 AND channel = 'alipay' AND status = 2
  RETURNING id, user_id::text AS user_id, credit_count * 1000 AS milli_points
), deducted AS (
  UPDATE user_credits uc SET balance = uc.balance - r.milli_points, updated_at = now()
  FROM refunded r WHERE uc.user_id = r.user_id
  RETURNING uc.user_id, uc.balance AS balance_after
)
INSERT INTO credit_transactions (user_id, delta_milli_points, reason, related_order_id, balance_after)
SELECT d.user_id, -r.milli_points, 'refund', r.id::text, d.balance_after
FROM deducted d JOIN refunded r ON r.user_id = d.user_id
RETURNING user_id, delta_milli_points, balance_after;
COMMIT;
SQL
deploy/admin-run-sql.sh /tmp/alipay-refund.sql
```

一次处理多笔时，对每个订单号各执行一遍。输出里看到 `INSERT 1` 才算做成了；`INSERT 0` 说明订单号不对，或这笔订单已经不是"已付款"（比如自动扣回已经做过了），什么都没有改。同一个订单重复执行也是 `INSERT 0`，不会重复扣。部分退款不要用上面这个文件（它会把订单整单标成已退款并扣满点数）；按你决定的点数，在一个事务里扣 `user_credits.balance` 并插入一条 `refund` 流水，订单状态保持已付款。

**第一次上线支付功能前**要先在生产库执行一次迁移（生产不会自动改表结构），它可以重复执行。下面这两个是历史迁移，线上早已手工执行过；新建一个环境时才需要再手工执行一次。今后新增的迁移由流水线执行，见上面的「数据库迁移」：

```bash
deploy/admin-run-sql.sh backend/migrations/2026-12-01-alipay-orders.sql
deploy/admin-run-sql.sh backend/migrations/2026-12-02-alipay-package-pricing.sql   # 4 个套餐的最终点数和价格
```

## 拆三库和收尾

一个数据库实例分 `curryxu`、`mysecretary`、`blog` 三个库，各有自己的应用账号。`deploy/db-split.sh` 用单独的任务定义（`cfn/db-admin.yaml`，只有它能读数据库主账号和三个应用账号的密钥）执行，跑之前要输入项目名确认。每一步都在线上生产库上，逐步做、不要连着跑：

| 步骤 | 什么时候 | 做什么 |
|---|---|---|
| `db-split.sh step1` | 早做 | 建 `curryxu`、`blog` 库和账号，不碰秘书库 |
| `db-split.sh step2` | 切换窗口 | 建 `mysecretary_app`，把秘书库的表交给它。主账号在收尾前保留成员身份 |
| `db-split.sh revoke` | 切换稳定后 | 撤掉主账号在三个应用账号里的成员身份。之后用主账号连库的旧版本读写不了表；重建环境时 `step1`、`step2` 之后也要跑这一步 |

前提：共用栈和秘书的栈都已部署；在一个已经发布过的提交上运行。做完就删掉任务栈（它能读数据库主账号和几个库的密钥）：`aws cloudformation delete-stack --stack-name mysecretary-db-admin`。

本地验证脚本：起一个一次性的 PostgreSQL 16（会删库删账号，别对着常用的库跑），`SPLIT_TEST_PG=postgres://postgres:postgres@localhost:55432/postgres node --test deploy/docker/db-split.test.js`。

## 协议文本要跟着部署走

用户协议和隐私政策（`backend/src/legal/seeds/` 下的四份 HTML）里写了保存期限、第三方接收方和所在地，这些数字和名字来自本目录的部署模板和后端配置。改下面这些东西时，要同时改协议并升 `backend/src/legal/legal.seed.ts` 里的 `LEGAL_CURRENT_VERSION`（所有用户下次打开 App 会被要求重新确认）：

- 服务日志、负载均衡器访问日志、数据库备份的保留期（`cfn/app.yaml`、`cfn/ops.yaml`，访问日志和数据库备份在 curryxu 仓库的 `infra/cfn/shared.yaml`），协议里写的是 14 天、30 天、7 天。
- 大模型供应商（`llm.provider`）：协议里写的接收方是 DeepSeek，切到 Claude 要换成 Anthropic。
- 新增或更换会接触用户个人数据的第三方服务（语音转写、搜索、支付、邮件、错误分诊所在的 GitHub 仓库等），或更换托管区域。
- 联系邮箱：四份协议里写的是同一个地址，要一起改。

## 重要的细节

- **数据库时区**：RDS 默认是 UTC。入口脚本拼出的连接串带了 `options=-c timezone=Asia/Shanghai`，所以每个连接都用北京时间，`timestamp`（不带时区）列的 `now()` 默认值才不会比实际时间早 8 小时。
- **证书校验**：后端用 `sslmode=verify-full` 连 RDS，镜像里内置了 RDS 的根证书包。如果哪天连不上，可以在 `deploy.local.env` 里设 `DB_SSLMODE=no-verify`，再 `deploy/release.sh`。
- **失败的首次创建**：`ROLLBACK_COMPLETE` / `CREATE_FAILED` 的栈脚本会先删除再重建；`ROLLBACK_FAILED`（数据库删除保护让回滚删不掉）会先关保护再删；`DELETE_FAILED`、`UPDATE_ROLLBACK_FAILED` 可能发生在有数据的栈上，脚本不会自动处理，只给提示。
- **栈删除后同名密钥**：CloudFormation 删掉的密钥会进入删除等待期，期间无法重建同名密钥。`infra.sh` 首次创建秘书的栈前会强制清掉待删除的 `mysecretary/app-db`，`teardown.sh` 直接强制删除应用配置和 GitHub 令牌。共用密钥归 curryxu 仓库管。
- **任务只放在 ALB 所在的两个可用区**：ALB 只开两个可用区（省一个公网 IPv4 的钱），所以 `app.yaml` 里的 ECS 服务也只用同样的前两个子网。曾经让服务用满三个子网，任务落到第三个可用区时 ALB 报 "Target is in an Availability Zone that is not enabled for the load balancer"，被判不健康并被替换，每次发版多等好几分钟。
- **单任务**：夜间批处理任务只能跑一份，所以服务只有一个任务；发版的瞬间会短暂有两个（新旧各一个）。

## 常见问题

- **Docker 构建时连不上 Docker Hub**：Dockerfile 的基础镜像用的是 ECR Public 上的官方镜像（`public.ecr.aws/docker/library/node`），不依赖 Docker Hub。
- **拉镜像报 `toomanyrequests`**：`release.sh` 在 ECR Public 拉不到 node 基础镜像时自动换 Docker Hub 上同名的官方镜像。自己直接 `docker build` 时可以加 `--build-arg NODE_IMAGE=docker.io/library/node:24-bookworm-slim`。流水线里跑测试用的是 GitHub runner 自带的 PostgreSQL 16（`deploy/ci/start-test-db.sh`），不拉镜像。
- **`aws` 命令报 `SSL: UNEXPECTED_EOF_WHILE_READING`**：网络对某些 AWS 端点做了拦截或解密（公司网络常见）。换一个网络（手机热点）重试。
- **本机 `curl` 看到的证书签发者不是 Amazon**：公司网络对 HTTPS 做了解密再重新签发，不是线上证书有问题。可以用 `aws acm describe-certificate` 看真实证书。
- **脚本说"工作区有未提交的改动"**：只是提醒这个镜像标签带 `dirty`，无法对应到某一次干净的提交，不影响部署。

## 测试脚本

```bash
deploy/tests/run.sh
```

用假的 `aws` / `docker` / `gh` 命令（放在 `PATH` 最前面并记录每次调用）验证脚本的各个分支：前置检查、栈的各种状态、SES 申请只提交一次、密钥处理、镜像标签、销毁保护、首次部署的顺序，以及 `deploy/ci/` 下流水线脚本（判断改动路径、聚合检查、迁移范围、版本号、签名指纹、release 说明）、运维栈部署脚本和错误分诊 Lambda 的单元测试（后者用 `node --test`，需要本机有 Node，不需要装任何 npm 依赖）。不会接触真实的 AWS 或 GitHub，也不需要凭证。PR 上的 `ci.yml` 会在改了 `deploy/` 时自动跑这一套，并对这些脚本做 shellcheck。
