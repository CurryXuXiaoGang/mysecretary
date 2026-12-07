## Context

动机和范围见 `proposal.md`，行为要求见 `specs/`。现状（均已核对）：

- 后端是 NestJS，配置只从工作目录下的 `config.yaml` 读取（`app.module.ts`），**不读环境变量**；没有 Dockerfile。
- `app.env` 控制 TypeORM 的 `synchronize`（非 production 才自动改表），`app.mode` 只管两件事：充值是否直接到账、是否禁止 mock 邮件。
- Redis 在后端代码里零引用；限流用的是进程内存。
- `RobotService` / `ArmService` 写死 `tcp://localhost:5556/5557`，且只在被调用时才连接；`CameraService` 调树莓派专用的 `rpicam-jpeg`。三个工具在 `LlmService.buildTools` 里无条件构建。但 `robot.service.ts` 顶部的 `import 'zeromq'` 会在启动时加载原生模块。
- 夜间批量排期是 `@Cron('0 2 * * *')`，没有指定时区，按进程本地时区算。
- AWS 账号（`ap-southeast-1`）里：域名 `curryxu.com` 与托管区的名称服务器一致，默认 VPC 有 3 个公有子网，ECS / RDS / ECR / ALB / ACM / SES 身份都是空的，SES 在沙盒。AWS CLI 是 1.32（太老），Docker 守护进程当前没启动。

## Goals / Non-Goals

**Goals:**

- 一条命令能从空账号部署到可访问，再跑一遍什么都不改；失败后重跑能接着补齐。
- 有状态的东西（数据库）和常变的东西（应用版本）分开，日常发版碰不到数据库。
- 不改应用现有的配置加载方式和数据库访问代码，后端代码改动只限健康检查和暂时注释掉机器人接线。

**Non-Goals:**

- 不做 CI/CD、多环境、WAF、CloudFront、数据库多可用区。
- 不解决机器人上云，不做注册限制（见 proposal 的 Non-goals）；不为树莓派保留机器人控制，直到机器人拆到单独容器。
- 不做数据库迁移框架：基线靠一次性初始化，之后的表结构变更用 SQL 文件手工执行。

## Decisions

### D1：两个 CloudFormation 栈，bash 只做模板管不了的事

```
 mysecretary-base  (慢、有状态、很少动)       mysecretary-app  (快、常变)
 ----------------------------------------     ------------------------------
 ECR 仓库(标签不可变)  安全组                  日志组(保留 14 天)
 RDS + 子网组 + 参数                           任务定义(ARM64)  执行/任务角色
 Secrets: 数据库密码、JWT 密钥                 ECS 服务(断路器回滚)
 ACM 证书(DNS 验证自动写记录)                  服务注册进 base 里的目标组
 ALB + 80→443 跳转 + 监听器 + 目标组
 Route53 别名记录
 SES 域名身份 + DKIM + DMARC
 ECS 集群   Budgets 预算告警
```

- `base` 的输出（子网、安全组、ALB 监听器、目标组、数据库地址、密钥 ARN）用 `Fn::ImportValue` 给 `app` 用；`app` 里每次发版会变的参数只有 `ImageTag`（另有不变的 `SubnetIds`、`AppConfigSecretArn`，由脚本查出后传入）。目标组和监听器跟着 ALB 放在 `base`，`app` 的服务只负责注册进去。
- 备选：只写 AWS CLI 的 bash。放弃原因：更新、回滚、销毁都得自己写判断；CloudFormation 本身就是幂等的，没变化就什么都不做。
- 备选：单栈。放弃原因：服务要等镜像才能起来，而镜像仓库在同一个栈里创建，会造成先后依赖；拆开后"建仓库 → 推镜像 → 建服务"顺理成章，也避免发版时 CloudFormation 去评估数据库。
- 栈内的 ACM 证书会等到签发完成才继续，**不需要**脚本里自己轮询。

### D2：计算与网络

- Fargate，`ARM64`，0.5 vCPU / 1 GB，任务数 1。ARM64 与你的 Mac 同架构，本地构建的镜像和线上是同一份，且单价更低。
- 任务放默认 VPC 的公有子网并分配公网 IP（省掉每月约 30 美元以上的 NAT）；安全组只放行 ALB 的安全组访问 3000 端口，所以公网 IP 本身没有用。
- 滚动发布：最小健康 100%、最大 200%，开启部署断路器并自动回滚；目标组注销延迟调到 30 秒（默认 300 秒会拖慢发布）；服务设 60 秒健康检查宽限期。
- ALB 目标组健康检查走 `GET /health`，匹配 200。
- 单任务意味着任务崩溃或发布瞬间会有短暂的服务中断，对自己使用可接受。

### D3：数据库

- PostgreSQL 16、`db.t4g.micro`、gp3 20 GB、单可用区、备份保留 7 天、`PubliclyAccessible: false`、开启删除保护；`DeletionPolicy` 和 `UpdateReplacePolicy` 都设成 `Snapshot`，被替换或删除前都会留快照。
- 子网组用默认 VPC 的 3 个子网；安全组只放行任务的安全组访问 5432。
- 主密码**自己生成**（`GenerateSecretString` 存进 Secrets Manager），**不用** RDS 托管密码，因为托管密码默认定期轮换，会让写进配置的连接串失效。
- 连接要加密：镜像里放入 RDS 的 CA 证书包，连接串用 `sslmode=verify-full` 并带 `sslrootcert`。具体能否用这组参数需要实测（见 tasks 的早期验证项），不行再降到 `no-verify`。

### D4：配置与密钥，不改应用代码

```
 Secrets Manager                          ECS 任务定义
 ----------------------------             --------------------------------
 mysecretary/db     {username,password}   secrets: DB_USER, DB_PASSWORD,
 mysecretary/jwt    {secret}      -----+          JWT_SECRET, APP_CONFIG_YAML
 mysecretary/app-config  (你的 YAML)    |  env:    DB_HOST DB_NAME TZ ...
                                        v
                          容器入口脚本 (node)
                          1. 解析 APP_CONFIG_YAML
                          2. 叠加数据库连接串、JWT 密钥、固定的云端设置
                          3. 校验必填项，缺了就报错退出
                          4. 写出 /app/config.yaml，然后启动 node dist/main
```

- `db` 和 `jwt` 由 `base` 栈生成并保存；`app-config` 是你自己的 DeepSeek key 等，由脚本从本地的 `deploy/secrets.local.yaml`（在 `.gitignore` 里，仓库里只放 `secrets.example.yaml`）上传，只有内容变化时才写入新版本。
- 固定的云端设置由入口脚本强制覆盖，不依赖你的 YAML：`app.env=production`、`app.mode=dev_test`、`llm.provider=deepseek`、`email.provider=ses`、`aws_ses.*`。
- 入口脚本是 `deploy/docker/entrypoint.js`，用镜像里已有的 `js-yaml`，不引入新依赖。
- 备选：让应用直接读环境变量。放弃原因：要改配置加载代码，且和本地开发的方式不一致。

### D5：镜像

- 多阶段构建，基础镜像 `node:24-bookworm-slim`（Debian，glibc，原生模块兼容性比 alpine 稳）。
- 构建阶段：`npm ci --legacy-peer-deps`（项目已知的 peer 冲突）；`npm run build`；`npm prune --omit=dev`（`zeromq` 在 `devDependencies` 里，所以不会进镜像，镜像里不需要编译工具链）。
- 运行阶段：复制 `dist`、`node_modules`、入口脚本、数据库初始化和管理脚本；`USER node`；`TZ=Asia/Shanghai`；RDS CA 证书包。
- `.dockerignore` 排除 `config.yaml`、`node_modules`、`dist`、`.git`、测试和本地文档，保证镜像里没有任何密钥。
- ECR 标签设为不可变，标签是 `git 短 SHA`；工作区有未提交改动时是 `<sha>-dirty-<哈希>`，哈希只覆盖会进入镜像的文件（与 `.dockerignore` 白名单一致），所以改文档不会触发重新发布；保留最近 10 个镜像。不可变标签正好支撑"这个标签已经存在就不重复推送"。

### D6：邮件

- SES 身份用域名 `curryxu.com`，发件人 `no-reply@curryxu.com`。模板里的 `AWS::SES::EmailIdentity` 会产出 3 组 DKIM 的名称和值，直接用 `Fn::GetAtt` 写成 Route53 的 CNAME 记录；另外加一条 `_dmarc` 的 TXT 记录（`p=none`，先观察，不拦截）。
- 任务角色只给 `ses:SendEmail`，且限定到这个域名身份。
- **生产权限申请**不能用 CloudFormation，由脚本调用 `aws sesv2 put-account-details`：邮件类型 `TRANSACTIONAL`，网站地址 `https://github.com/CurryXuXiaoGang`，联系语言英文，用途描述放在 `deploy/ses/use-case.txt`（个人使用的手机日程助手，只发验证码，只在用户自己点"获取验证码"时发送，预计每天不到 100 封，同一地址 60 秒冷却、每小时最多 5 封，无营销邮件）。提交前先用 `get-account` 看当前状态：已开通、待审或已拒绝都不重复提交，只打印状态。
- 沙盒期间收件人要在 SES 里验证：脚本按本地配置里的邮箱列表逐个创建邮箱身份（已存在就跳过），你会收到一封确认邮件，点一下链接。这部分放在 bash 而不是模板，因为它是临时的，生产权限通过后就用不上了。

### D7：数据库初始化和管理工具，用一次性 Fargate 任务

RDS 在私网，你电脑连不上，所以所有要碰数据库的动作都用同一个镜像、同一套网络配置，通过 `aws ecs run-task` 以命令覆盖的方式跑一次性任务，脚本等任务结束，从 CloudWatch Logs 读出输出打印到本地，并把容器退出码作为脚本退出码。不依赖 `session-manager-plugin`。

- **初始化**（`deploy/docker/db-init.js`）：先查 `to_regclass('public.users')`，表存在就跳过；不存在才用 TypeORM 按 `dist/**/*.entity.js` 执行一次 `synchronize()`。表结构因此与开发时完全一致，不需要维护 `pg_dump` 基线。`backend/migrations/` 里现有的 SQL 对新库**不用**执行，因为实体里已包含。套餐种子数据也不需要（`credit_packages` 在开发库里就是空的）；协议文本由 `LegalSeed` 在启动时写入。注意：我原先以为自定义金额充值不依赖套餐表，部署后实测发现 `purchase_orders.package_id` 是 `NOT NULL` 而代码插入 null，充值接口会 500（开发库同样如此）——这是应用的既有问题，不属于本次变更，记在 tasks 8.3。
- **查用户**（`admin/list-users.js`）：只输出邮箱、状态、创建时间，不输出密码哈希。
- **执行 SQL**：SQL 文件内容 base64 后放进命令覆盖里，容器里解码执行。覆盖总长度有上限（约 8 KB），对手工维护的几条 SQL 足够，超出就报错并提示。
- 之后的表结构变更靠 `run-sql` 执行手写的 SQL 文件，因为 production 下 `synchronize` 是关的。
- **数据库时区**：RDS 默认时区是 UTC，而后端进程是 `Asia/Shanghai`。有 3 个 `timestamp without time zone` 列（`credit_transactions.created_at`、`user_credits.created_at/updated_at`）用数据库的 `now()` 做默认值，不处理的话读出来会比实际时间早 8 小时（其余 22 个时间列是 `timestamptz`，不受影响）。做法是入口脚本拼的连接串带 `options=-c timezone=Asia/Shanghai`，让应用和一次性任务的每个连接都用北京时间：不用改数据库、不用重启 RDS、没有手工状态。放弃的做法：RDS 参数组（要重启，且是第二处要维护的配置）、`ALTER DATABASE`（手工状态，销毁重建后会丢）。

### D8：后端的两处代码改动

- **`GET /health`**：新增 `HealthController`，`@Public()`，只返回 `{ "status": "ok" }`，不查数据库。注册进 `AppModule`。原来没注册的 `AppController`（`GET /`）保持原样不碰。
- **暂时注释掉机器人接线**（不是开关）：`chat.module.ts` 里注释 `RobotModule` / `ArmModule` / `CameraModule` 的 import 和 imports 条目；`llm.service.ts` 里注释三个服务的注入和 `control_robot` / `control_arm` / `capture_image` 三个工具定义；`package.json` 把 `zeromq` 移到 `devDependencies`。这样编译产物里虽然仍有 `robot/*.js`，但没有任何东西引用它们，启动时不会加载 `zeromq`。`robot/`、`arm/`、`camera/` 的源码和它们自己的单元测试保留（`zeromq` 仍在 `devDependencies`，本机测试照跑）；`llm.service.spec.ts` 里针对这三个工具的用例同步注释掉。之后机器人拆到单独容器时，再决定这些代码怎么搬。
- 取舍：放弃了"配置开关"的方案（缺省开、云端关，同一份代码两边都能用）。原因是你已经决定机器人今后放在别的容器，开关会留下一个没人用的配置项和一个仍要加载原生模块的启动路径。

### D9：脚本组织与幂等

```
 deploy/
   deploy.sh              all = infra + secrets + ses + release(首次 0 个任务) + db-init + release
   infra.sh               部署 base 栈
   secrets.sh             上传个人配置（DeepSeek key 等），内容没变不写
   ses-access.sh          生产权限申请 + 沙盒收件人
   db-init.sh             初始化（已有表则跳过）
   release.sh             构建、推送、部署 app 栈
   restart.sh             不换镜像，滚动重启（改了个人配置后让它生效）
   tests/                 桩测试（假的 aws / docker），run.sh 运行全部
   status.sh              各栈状态 + SES 状态 + 地址
   admin-list-users.sh    admin-run-sql.sh
   teardown.sh
   lib/common.sh          前置检查、日志、查栈状态、跑一次性任务
   cfn/base.yaml  cfn/app.yaml
   docker/entrypoint.js  db-init.js  admin/list-users.js
   ses/use-case.txt  secrets.example.yaml
```

- **首次部署的顺序**：后端启动时 `LegalSeed` 会读写数据库，空库没有 `legal_documents` 表会让进程启动失败；而建表要用一次性任务，它依赖应用栈里的任务定义。所以 `deploy.sh all` 在应用栈还没有时，先用 `DESIRED_COUNT=0` 发布一次（只建出任务定义，不启动任务），再 `db-init`，最后用 `DESIRED_COUNT=1` 发布。应用栈已存在时跳过第一步，`db-init` 仍会运行但发现表已存在就跳过。
- **镜像标签**：干净工作区是 git 短 SHA；有改动时是 `<sha>-dirty-<改动内容的哈希>`。哈希是必须的：仓库标签不可变，只写 `-dirty` 会让第二次不同内容的脏构建被当成"已推送"而跳过，部署出旧内容。
- **栈被删后同名密钥**：CloudFormation 删除的密钥会进入等待期，等待期里无法重建同名密钥。`infra.sh` 首次创建前会强制清掉处于等待期的数据库和 JWT 密钥（它们属于已不存在的栈），`teardown.sh` 也直接强制删除，不留等待期。
- **失败的首次创建**：`ROLLBACK_COMPLETE` / `CREATE_FAILED` 的栈先删再建；`ROLLBACK_FAILED`（数据库有删除保护导致回滚删不掉）先关删除保护再删。`ROLLBACK_FAILED` 只会发生在从未创建成功的栈上，里面没有有价值的数据；`DELETE_FAILED` 和 `UPDATE_ROLLBACK_FAILED` 可能发生在有数据的栈上，脚本不自动处理，只给出提示。
- 前置检查：AWS CLI 为 v2、Docker 在跑、凭证有效、区域是 `ap-southeast-1`，任何一项不满足就在改动任何资源之前退出。
- 所有 `cloudformation deploy` 都带 `--no-fail-on-empty-changeset`，"没变化"就是成功。
- 部署前先查栈状态：`ROLLBACK_COMPLETE` 或 `CREATE_FAILED` 的栈必须先删掉再建（这是 CloudFormation 的限制，也是最容易漏掉的幂等点）；`*_IN_PROGRESS` 就等待。
- 资源按固定名字加 `Project=mysecretary` 标签，销毁时只删这些。
- 本地配置 `deploy/deploy.local.env`（同样在 `.gitignore` 里）放预算邮箱、预算阈值、沙盒收件人列表、secrets 文件路径。
- 销毁：要求输入项目名确认；先关数据库删除保护、留最终快照，再删 `app` 栈和 `base` 栈；ECR 里有镜像时删不掉，模板里设删除时清空，若该属性不被支持则脚本先清空仓库；不碰域名和托管区。

### D10：费用与可见性

- `AWS::Budgets::Budget`：月度成本预算，实际花费超过 80% 或预测超过 100% 时发邮件；阈值和邮箱来自本地配置（现在设的是 50 美元）。
- **月费用实际约 71 美元**（2026-12-01 用 AWS 价格接口查的新加坡区按需价格）：ALB 18.4 + LCU 约 1 + 公网 IPv4 10.9（ALB 2 个、任务 1 个，每个 $0.005/小时）+ Fargate ARM 0.5 vCPU/1 GB 18.0 + RDS db.t4g.micro 18.3 + 存储 20 GB 2.8 + 3 个密钥 1.2。所以 50 美元的预算告警部署后不久就会触发。ALB 必须跨至少两个可用区（AWS 硬性要求），模板里只用两个，不用默认 VPC 的三个，省一个 IPv4。
- 日志保留 14 天。
- 打上 `Project` 标签，成本分配标签在控制台里可以按它筛选。

## Risks / Trade-offs

- **[SES 生产权限被拒或迟迟不批]** → 沙盒下只有你验证过的邮箱能注册，其他人收不到验证码。缓解：先用自己的邮箱即可测试；被拒后可以补充说明再提交一次（脚本需要你手动清除记录后重新申请，不会自动重复提交）。
- **[注释掉的机器人代码日后和主干脱节]** → `robot/`、`arm/`、`camera/` 源码和测试都保留并继续被编译，类型问题会在构建时暴露；真正拆容器时再整体处理。
- **[数据库 SSL 参数不对]** → 应用连不上数据库。缓解：早期验证项里先在一个一次性任务里试连接；备选降级为 `no-verify`。
- **[中国大陆访问新加坡区的延迟和稳定性]** → 我没有测过。缓解：部署后用手机实测；若不理想，换区域需要重做，所以区域写成脚本里的常量。
- **[注册不设限加充值直接到账]** → 任何人注册后可无限充点，消耗你的 DeepSeek 额度。已由你决定接受，上限靠 DeepSeek 账户的限额；`admin-list-users.sh` 用来检查谁注册了。
- **[单任务]** → 崩溃或发布瞬间服务短暂不可用；发布时会有短暂两个任务并存，若恰好在凌晨 2 点会让夜间批量跑两次。接受，发布避开这个时间。
- **[控制台手改导致与模板不一致]** → CloudFormation 不会自动发现。缓解：只通过脚本改动；以后需要可以加漂移检测。
- **[ALB 是最大的固定开销]** → 已确认可以承受；销毁脚本用来在不用时停掉全部费用。
- **[首次部署耗时长]** → RDS 创建约 10 分钟，加上证书和 ALB，总共大约 20 分钟；幂等设计保证中途失败重跑即可。

## Migration Plan

1. 本地准备：启动 Docker Desktop，升级 AWS CLI 到 v2，复制 `secrets.example.yaml` 和 `deploy.example.env` 为本地文件并填写。
2. 先做早期验证：本机构建镜像并运行，确认镜像里没有 `zeromq` 也能正常启动、`/health` 返回 200、入口脚本缺配置时会报错退出。
3. 运行 `deploy.sh all`：部署 base 栈 → 提交 SES 申请并创建沙盒收件人身份 → 在邮箱里点确认链接 → 初始化数据库 → 构建推送镜像 → 部署 app 栈。
4. 验证：`curl https://mysecretary.curryxu.com/health`；用手机 App 构建指向该域名的包注册一次，验证码邮件应送达你验证过的邮箱。
5. 等 SES 审批通过后，任何邮箱都可以注册。
6. 回滚与退出：单次发布失败由断路器自动回滚；整体不想要了运行 `teardown.sh`，数据库留有最终快照。

## Open Questions

- 预算阈值和告警邮箱：已定为 50 美元/月、<你的邮箱>（本地配置里，不影响设计）。
- RDS 的 PostgreSQL 具体小版本在部署时选当时的最新可用版。
- 管理工具里"执行 SQL"如果以后要跑更大的文件，需要改成先传到 S3 再让任务下载。
