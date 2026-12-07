## 1. 本机前置

- [x] 1.1 启动 Docker Desktop，把 AWS CLI 升级到 v2，安装 `shellcheck` 和 `cfn-lint`；验证 `docker info` 正常、`aws --version` 以 `aws-cli/2` 开头、`shellcheck --version` 与 `cfn-lint --version` 有输出（实际：本机 Homebrew 是不受支持的 Intel 配置，`awscli` / `cfn-lint` 要从源码编译而失败；改为 AWS CLI v2 官方安装包装到 `~/aws-cli`、链接到 `~/.local/bin/aws`，`cfn-lint` 装进 `~/.venvs/cfn-lint`，`shellcheck` 用 Homebrew 的现成包）

## 2. 后端代码改动

- [x] 2.1 新增 `backend/src/health/health.controller.ts`（`GET /health`，`@Public()`，只返回 `{ status: 'ok' }`，不注入任何服务）并注册进 `AppModule`；新增 `health.controller.spec.ts`，验证：无 Authorization、过期 token、已注销账号的 token 都返回 200 和 `status: "ok"`；控制器没有数据库依赖
- [x] 2.2 暂时注释掉机器人接线：`chat/chat.module.ts` 里 `RobotModule` / `ArmModule` / `CameraModule` 的引用，`chat/llm.service.ts` 里三个服务的注入和 `control_robot` / `control_arm` / `capture_image` 三个工具，`llm.service.spec.ts` 里针对这三个工具的用例；`backend/package.json` 把 `zeromq` 从 `dependencies` 移到 `devDependencies`；`robot/`、`arm/`、`camera/` 源码和它们自己的单元测试保留。验证：工具列表不含这三个而其余工具仍在；`npm ci --omit=dev` 之后 `node dist/main` 能启动（没有 `zeromq` 也不报错）；`robot` 和 `arm` 的单元测试在本机仍然通过
- [x] 2.3 在 `backend/SETUP.md` 里加一条说明：机器人、机械臂、摄像头功能已暂时从后端移除，源码保留在 `robot/`、`arm/`、`camera/`，今后放到单独容器；验证说明存在，且这三个目录的源码仍在
- [x] 2.4 运行后端 `npm run build`、`npm run lint`、`npm test`；验证全部通过，且新增测试覆盖 `ops/health-check` 与 `chat/robot-tools` 的每条 Scenario

## 3. 容器镜像

- [x] 3.1 新增 `deploy/docker/entrypoint.js`：解析 `APP_CONFIG_YAML`，叠加数据库连接串（`DB_HOST`、`DB_NAME`、`DB_USER`、`DB_PASSWORD`、`DB_SSLMODE`）、`JWT_SECRET`、强制的云端设置（`app.env=production`、`app.mode=dev_test`、`llm.provider=deepseek`、`email.provider=ses`、`aws_ses.*`），校验必填项，缺失时打印缺哪一项并以非 0 退出，成功则写出 `/app/config.yaml` 并启动 `node dist/main`；用 `node --test` 写测试，验证：叠加结果正确、你的 YAML 不能覆盖强制项、缺 DeepSeek key 时退出码非 0 且输出里有该配置名
- [x] 3.2 新增 `backend/Dockerfile`（多阶段、`node:24-bookworm-slim`、`npm ci --legacy-peer-deps`、`npm prune --omit=dev`、`USER node`、`TZ=Asia/Shanghai`、内置 RDS CA 证书包）和仓库根目录的白名单 `.dockerignore`（构建上下文是仓库根目录，因为入口脚本在 `deploy/docker/`；只放行构建需要的文件，`config.yaml`、`.env`、测试都不会进镜像）；验证 `docker build --platform linux/arm64 -f backend/Dockerfile .` 成功（实际：本机到 Docker Hub 的连接被重置，基础镜像改用 ECR Public 上同内容的 `public.ecr.aws/docker/library/node:24-bookworm-slim`）
- [x] 3.3 **早期验证，先于任何 AWS 操作：** 在本机运行构建出的镜像；验证：镜像里没有 `zeromq`（`ls node_modules/zeromq` 不存在）且后端照常启动、镜像里没有 `config.yaml`（`docker run --entrypoint ls`）、配好环境变量并连本机 Postgres（`DB_SSLMODE=disable`）后 `GET /health` 返回 200、缺 DeepSeek key 时容器立刻退出且提示缺失项
- [x] 3.4 新增 `deploy/docker/db-init.js`（表 `users` 不存在才对 `dist/**/*.entity.js` 执行 `synchronize()`）和 `deploy/docker/admin/list-users.js`（只输出邮箱、状态、创建时间）；在本机临时库上验证：第一次创建全部表，第二次明确输出"已初始化，跳过"且不改任何东西；用户列表输出里没有 `password_hash`

## 4. CloudFormation 模板

- [x] 4.1 新增 `deploy/cfn/base.yaml`，包含 design D1 的全部有状态资源（ECR 标签不可变加删除时清空、安全组、RDS（`Snapshot` 策略、删除保护、7 天备份、非公网）、Secrets 里的数据库密码和 JWT 密钥、ACM 证书（DNS 验证写入现有托管区）、ALB 与 80→443 跳转、Route53 别名记录、SES 域名身份加 DKIM 加 DMARC、ECS 集群、Budgets）；验证 `cfn-lint` 无错误、`aws cloudformation validate-template` 通过
- [x] 4.2 新增 `deploy/cfn/app.yaml`：日志组 14 天、ARM64 任务定义（密钥通过 `secrets` 注入，不出现明文）、任务角色（只给限定到该域名身份、且限定发件地址的 `ses:SendEmail`）、执行角色（只读取三个 Secret）、ECS 服务（单任务、100%/200%、断路器回滚、60 秒宽限期，注册进 `base` 里的目标组；30 秒注销延迟设在 `base` 的目标组上）；验证 `cfn-lint` 与 `validate-template` 通过
- [x] 4.3 逐条对照 spec 的 `deploy/aws-hosting` 检查两个模板；验证模板里没有任何密钥明文、数据库安全组只引用任务安全组、任务安全组只引用 ALB 安全组

## 5. 部署脚本

- [x] 5.1 新增 `deploy/lib/common.sh`：前置检查（AWS CLI v2、Docker 在跑、凭证有效、区域为 `ap-southeast-1`）、查栈状态、统一日志函数、跑一次性 Fargate 任务并取回日志和退出码；写 `deploy/tests/` 下的桩测试（用假的 `aws` / `docker` 放进 `PATH` 最前面并记录每次调用；`deploy/tests/run.sh` 运行全部），验证：Docker 没启动、CLI 是 v1、凭证无效、区域不对时都以非 0 退出，且在此之前没有调用任何会改资源的 `aws` 子命令
- [x] 5.2 新增 `deploy/infra.sh`（部署 `base` 栈，先清理 `ROLLBACK_COMPLETE` / `CREATE_FAILED` 的栈，`ROLLBACK_FAILED` 先关数据库删除保护再清理，`*_IN_PROGRESS` 就等待，`--no-fail-on-empty-changeset`；已有的栈沿用当前数据库版本，新栈取 PostgreSQL 16 的最新小版本；首次创建前清掉处于删除等待期的同名密钥）；桩测试验证栈处于各种状态时的处理分支
- [x] 5.3 新增 `deploy/ses-access.sh` 和 `deploy/ses/use-case.txt`：提交 `put-account-details`（`TRANSACTIONAL`、网站 `https://github.com/CurryXuXiaoGang`、英文用途描述），先查状态，已开通、待审、已拒绝都不重复提交只打印状态；按本地配置为沙盒收件人创建邮箱身份（已存在跳过）；桩测试验证：未申请时提交一次、待审或已开通时不提交、请求参数里的类型和网站地址正确
- [x] 5.4 新增 `deploy/secrets.sh`（密钥处理）：读取 `deploy/secrets.local.yaml`（内容通过 `file://` 上传，不出现在命令行参数里），拒绝被 git 跟踪或缺少必填项的文件，只有内容变化时才写入 Secrets Manager；加 `.gitignore` 条目和 `secrets.example.yaml`、`deploy.example.env`；在临时 git 仓库里验证：文件被跟踪时退出且什么都没上传、缺 DeepSeek key 时报出缺的项、内容没变时不产生新的密钥版本
- [x] 5.5 新增 `deploy/db-init.sh`、`deploy/admin-list-users.sh`、`deploy/admin-run-sql.sh`（都走一次性任务，SQL 以 base64 放进环境变量覆盖，超过约 5 KB 的上限时在调用任何 AWS 之前就明确报错）；桩测试验证：任务的退出码就是脚本的退出码、网络配置用任务安全组和默认 VPC 子网、日志打印到本机、没有任务定义时提示先发布；`shellcheck` 通过，真实效果在第 6 组验证
- [x] 5.6 新增 `deploy/release.sh`：镜像标签为 git 短 SHA（工作区有改动时是 `<sha>-dirty-<改动内容的哈希>`，因为仓库的标签不可变，只写 `-dirty` 会让第二次不同内容的脏构建被误当成"已推送"而跳过），标签已在 ECR 就不重复推送，部署 `app` 栈（`DESIRED_COUNT` 环境变量控制任务数，默认 1），等待稳定并确认服务只剩一个已完成、用的是这次任务定义的主部署，失败或回滚时以非 0 退出；桩测试验证：标签计算（干净、dirty、同样改动得到同一标签、不同改动得到不同标签）、标签已存在时跳过推送、同一提交发布两次只推送一次
- [x] 5.7 新增 `deploy/teardown.sh`（输入项目名确认、先留最终快照再关数据库删除保护、按固定名字只删本项目资源、保留域名和托管区）、`deploy/status.sh`（各栈状态、SES 申请状态、地址）、`deploy/deploy.sh all`（按 infra → secrets → ses → release → db-init → release 串联：后端启动时会读库，空库会启动失败，而建表要用应用栈里的任务定义，所以首次部署先用 0 个任务发布一次，建好表再把任务数设为 1；结束时打印地址、栈状态、SES 状态和下一步）；桩测试验证：确认输入不对时不调用任何删除命令、快照先于删库、首次部署的顺序、重复运行不再走 0 个任务那一步
- [x] 5.8 对所有脚本运行 `shellcheck`，对所有脚本加 `set -euo pipefail`；验证 `shellcheck deploy/**/*.sh` 无警告，`bash -n` 全部通过

## 6. 首次真实部署与验证

- [x] 6.1 填写本地的 `secrets.local.yaml` 和 `deploy.local.env`，运行 `deploy/deploy.sh all`；验证退出码 0，输出里有 `https://mysecretary.curryxu.com`、各栈状态和 SES 申请状态；在邮箱里点 SES 的确认链接 （实际：第一次创建因 RDS 子网组描述含中文被拒绝并回滚，改成英文后脚本自动清理失败的栈并重建成功；基础栈约 9 分钟，全流程退出码 0；SES 申请提交后几分钟内就被批准，生产权限已开通，无需再点沙盒确认链接）
- [x] 6.2 **早期验证，数据库连接：** 一次性任务里用真实的 RDS 和镜像里的 CA 证书包试连接；验证 `sslmode=verify-full` 能连上，不行就按 design 降到 `no-verify` 并更新入口脚本和 design （实际：`db-init` 和 `admin-*` 一次性任务都在真实 RDS 上用 `sslmode=verify-full` 连通，不需要降级到 `no-verify`）
- [x] 6.3 验证 HTTPS 与跳转：`curl -sI https://mysecretary.curryxu.com/health` 返回 200 且证书有效；`curl -sI http://…/health` 返回跳转到 HTTPS （实际：本机 `curl` 看到的证书签发者是公司网络的 CA，因为公司网络对 HTTPS 做了解密再签发；证书改用 ACM 接口确认状态 ISSUED、签发者 Amazon、到 2027-06-17，并用一次性 Fargate 任务从 AWS 内部发起 TLS，`authorized=true`；HTTP 返回 301 跳转到同一路径的 HTTPS）
- [x] 6.4 验证 DNS 与发信认证：`dig` 能查到 3 条 DKIM 的 CNAME 和 `_dmarc` 的 TXT；SES 里 `curryxu.com` 身份显示已验证 （实际：3 条 DKIM CNAME 和 `_dmarc` TXT 都查到，SES 身份 `VerifiedForSendingStatus=True`、DKIM `SUCCESS`）
- [x] 6.5 验证网络隔离：从本机直连数据库地址的 5432 超时失败；直连任务的公网 IP 的 3000 端口失败 （实际：以本机直连 ALB:443 能通作为对照；数据库 5432、任务公网 IP:3000 都不可达；数据库地址解析到私网 IP、`PubliclyAccessible=false`；安全组逐级只引用上一级）
- [x] 6.6 验证注册与发信：在 SES 沙盒内已验证的邮箱上通过手机 App 或 curl 注册，验证码邮件送达；`admin-list-users.sh` 能看到该账号且没有密码哈希 （实际：验证码邮件送达 <你的邮箱>（该邮箱在 SES 里是未验证状态，生产权限已开通所以照样能收）；在手机上完成注册后，`admin-list-users.sh` 只输出邮箱、状态、创建时间，库里该用户 `password_hash` 是 scrypt 格式、协议版本是当前版本，没有任何明文密码）
- [x] 6.7 验证幂等：再运行一次 `deploy.sh all`；验证退出码 0、两个栈都"无变化"、没有新的 SES 申请、数据库初始化被跳过、镜像没有重复推送、任务没有被替换 （实际：退出码 0、两个栈都是 "No changes to deploy"、密钥内容无变化、没有重复提交 SES、数据库初始化被跳过、镜像没有重复构建推送、运行中的任务 ID 和任务定义版本前后一致）
- [x] 6.8 验证回滚：故意发布一个起不来的镜像标签；验证脚本以非 0 退出并说明已回滚，期间 `/health` 一直返回 200，最终服务回到上一版任务定义 （实际：用临时的 `process.exit(1)` 构建坏镜像发布；脚本退出码 1 并提示已回滚，ECS 事件为 deployment failed: tasks failed to start → rolling back，栈 `UPDATE_ROLLBACK_COMPLETE`，回滚期间 150 次 `/health` 全部 200，服务回到原任务定义；坏镜像标签已从 ECR 删除，`main.ts` 已还原并核对一致）
- [x] 6.9 验证流式回复：用域名发起一个会让模型长时间输出的聊天请求；验证连接保持超过 60 秒不被切断，并收到最终的 `done` 事件 （实际：助手的系统提示要求简短直接，普通模型的回复只有几秒；所以临时把 `deepseek.model` 改成 `deepseek-reasoner` 并重启服务，发一个需要大量推理的问题：流式连接持续了 221.9 秒（超过 ALB 的 120 秒空闲超时），期间 110 次心跳、最长静默 2.8 秒，最后正常收到 `done` 事件；测试后个人配置已逐字节还原并再次重启，线上回到原模型，临时测试账号及其数据已删除。过程中发现并修复了一个既有问题：`llm.service.ts` 用的 `openAIApiKey` 在 `@langchain/openai` 1.x 里被忽略，线上聊天报 `Missing credentials`，改成 `apiKey` 并加了回归测试；还发现 README 里"改了个人配置再 `release.sh` 就生效"不对（标签不变时 `release.sh` 不会重启任务），所以新增了 `deploy/restart.sh`（强制滚动重启、用部署编号识别被回滚）和对应的桩测试。）
- [x] 6.10 验证运行配置与保障：一次性任务里 `date` 显示 `+0800`；日志组保留 14 天；RDS 备份 7 天且删除保护开启；Budgets 里有月度预算；ECS 服务稳态下恰好 1 个运行中的任务；`admin-run-sql.sh` 执行 `select 1` 并回显 （实际：发现数据库时区是 UTC，3 个 `timestamp without time zone` 列用 `now()` 默认值会比实际时间早 8 小时；已让入口脚本的连接串带 `options=-c timezone=Asia/Shanghai`，并在线上确认 `show timezone` 为 `Asia/Shanghai`；这是规格之外的小改动，见 design D7）
- [x] 6.11 验证销毁保护：运行 `teardown.sh` 并输入错误的项目名；验证没有任何资源被删除 （实际：错误项目名和空输入都以退出码 1 返回，两个栈、数据库及其删除保护、服务、3 个密钥全部原样）

## 7. 文档与手机端

- [x] 7.1 新增 `deploy/README.md`（前置条件、第一次部署步骤、日常发版、查看状态、管理工具、销毁、费用与预算、常见问题），并在 `backend/SETUP.md` 里加指向它的一节；验证文档里的命令与脚本实际参数一致 （`deploy/README.md` 已写；`backend/SETUP.md` 第 6 节的阿里云部署已换成指向它的 AWS 部署一节）
- [x] 7.2 构建指向云端的 Android 包（`--dart-define=API_BASE_URL=https://mysecretary.curryxu.com`）并在真机上注册、登录一次；验证整个流程通过域名走通，不再需要 `adb reverse` （实际：release 构建在 Gradle 阶段卡了 20 分钟没有产出，改用 debug 包，60 秒构建成功并安装到手机；你在手机上注册、登录、聊天都正常。库里能看到：1 个用户、4 条聊天扣费记录（每次 1 点，余额 50 → 46）、新用户赠送的 50 点；用户和积分账户的创建时间一致（都是 11:51:09Z），说明数据库时区修复生效。release 包卡住的问题没有排查，需要正式 release 包时再单独处理）

## 8. 外部收尾（上线后逐项确认，不属于代码）

- [x] 8.1 SES 生产权限审批通过后，用一个**没有**在 SES 里验证过的邮箱注册；验证验证码邮件能收到（并记录是否进垃圾箱） （实际：验证码邮件已送到 <你的邮箱>；该地址在 SES 里 `VerifiedForSendingStatus=False`，即未验证。）
- [x] 8.2 在 DeepSeek 后台设置用量或余额告警；验证告警已启用 （你已在 DeepSeek 后台确认。）
- [x] 8.3 （发现的既有应用问题，需要你决定怎么处理）自定义金额充值（`POST /billing/topup`）在云端和本机都会失败：`purchase_orders.package_id` 在库里是 `NOT NULL`，而 `createTopupOrder` 插入的是 null，接口返回 500；另外 `points = Math.floor(amountCents / 100)`，10 元（1000 分）只会得到 10 点，与既有规格 `billing/topup` 的"每元 100 点、10 元恰好 1000 点"不一致，也没有测试覆盖。修好之后再验证 `aws-hosting` 规格里的 "Top-up credits immediately" 场景（测试账号可以用 SQL 创建、用后删除）。 **（你决定：暂时不管，后续你自己处理。）**
  - 补记（2026-12-02）：已作废。自定义金额充值在 `add-alipay-app-pay` 里整个移除了：`POST /billing/topup` 不存在了（控制器里只剩套餐、支付宝下单和订单接口），客户端也没有自定义金额入口，价格和点数由数据库里的 4 个套餐决定，所以这里说的 500 错误和「10 元只得 10 点」都不会再出现。
