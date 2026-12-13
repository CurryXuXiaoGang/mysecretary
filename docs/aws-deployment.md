# 部署到 AWS

把后端部署到你自己的 AWS 账号：一条命令，约 20 分钟，之后每次发版一条命令（本仓库已经配好了 GitHub Actions：合并到 main 后后端改动会自动部署，见 [`deploy/README.md`](../deploy/README.md)「日常发版」；下面讲的是第一次从零部署，以及不用流水线时怎么发版）。全部是 bash + CloudFormation，可以反复运行（每一步先检查现状，已经是目标状态就什么都不做）。架构图和资源清单见 [技术与部署架构](architecture.md)；日常运维、退款、费用明细、故障排查见 [`deploy/README.md`](../deploy/README.md)，这里只讲「从零到上线」。

> 部署脚本的默认值（域名 `mysecretary.curryxu.com` 等）是作者自己的。**你必须在 `deploy.local.env` 里改成自己的**，见第 3 步。

## 1. 开始前要准备的

| 项 | 说明 |
|---|---|
| AWS 账号 | 本机已 `aws configure`（或 `aws sso login`），凭证需要管理员权限 |
| AWS CLI v2、Docker Desktop、git | 部署前要把 Docker 启动好；构建的是 `linux/arm64` 镜像，Docker Desktop 自带跨架构构建 |
| 一个域名，并且在**同一个 AWS 账号**的 Route 53 里有托管区 | 用来签发证书、解析后端地址、验证发信域名。注意：发信身份用的是整个托管区域名（如 `example.com`），后端地址是它下面的子域名（如 `mysecretary.example.com`） |
| DeepSeek API Key | https://platform.deepseek.com/api_keys ，云端固定用 DeepSeek |
| 支付宝开放平台应用 | **必需**，见第 2 步。云端永远是真实计费模式，五项支付宝配置缺一个容器就起不来 |
| 区域 | 固定 `ap-southeast-1`（新加坡），脚本会拒绝其他区域；默认 VPC 里至少要有两个可用区的子网 |

域名在该区域的 SES 里还没有身份，也没有 `_dmarc` TXT 记录最省心；已经有的话 CloudFormation 创建会冲突，需要先删掉或自行改 `deploy/cfn/base.yaml`。

## 2. 申请支付宝应用（拿到五项配置）

在[支付宝开放平台](https://open.alipay.com)，用商家账号：

1. 创建「移动应用」，添加并签约「App 支付」能力。
2. 在应用里登记 Android 包名 `com.curryxu.mysecretary` 和你自己的发布密钥的签名 MD5（`keytool -list -v -keystore 你的.jks` 可以看到；怎么生成密钥库见 [本地开发](local-development.md) 第 4 节）。
3. 用支付宝密钥工具生成 RSA2（2048 位）密钥对，把「应用公钥」上传到开放平台，换回「支付宝公钥」；「应用私钥」自己保管。
4. 记下三项：应用 ID（`app_id`，16 位数字）、商户 PID（`seller_id`，2088 开头）、以及上面的两把密钥。
5. 应用审核上线后才能收真钱；联调阶段可以用开放平台的沙箱应用和沙箱买家账号，把 `gateway` 设为沙箱网关（见 `secrets.example.yaml` 里的注释）。

页面和流程以支付宝官方文档为准，这里只列出需要拿到的东西；用 alipay-aipay skill 办理开通和沙箱的完整过程见 [支付宝集成](alipay-integration.md)。

## 3. 要创建的两个配置文件

两个文件都被 `.gitignore` 忽略，不会进仓库。

### `deploy/deploy.local.env`

```bash
cp deploy/deploy.example.env deploy/deploy.local.env
```

模板里只有预算和 SES 收件人相关的几项，再把你自己的域名那几项补上：

```bash
# ---- 必填 ----
BUDGET_EMAIL=you@example.com            # 预算告警、SES 申请的联系邮箱
SES_SANDBOX_RECIPIENTS=you@example.com  # SES 还在沙盒时，只有这些邮箱收得到验证码（逗号分隔）

# ---- 必须改成你自己的（脚本默认值是作者的域名）----
DOMAIN_NAME=mysecretary.example.com     # 后端地址，必须在 HOSTED_ZONE_NAME 之下
HOSTED_ZONE_NAME=example.com            # Route 53 里的托管区域名
SES_FROM_ADDRESS=no-reply@example.com   # 发验证码的发件人，必须在 HOSTED_ZONE_NAME 之下
SES_WEBSITE_URL=https://你的主页         # 提交 SES 生产权限申请时填的网站

# ---- 可选 ----
BUDGET_LIMIT_USD=70                     # 月预算（美元），实际超 80% 或预测超 100% 发邮件
EXPECTED_ACCOUNT_ID=123456789012        # 限定只能在这个 AWS 账号里运行
# PROJECT_NAME=mysecretary              # 资源名前缀，一般不用改
# SECRETS_FILE=/path/to/secrets.yaml    # 个人配置文件位置，默认 deploy/secrets.local.yaml
# DB_SSLMODE=verify-full                # 连 RDS 的 TLS 校验，真连不上才改成 no-verify
```

另外 `deploy/ses/use-case.txt` 是提交 SES 生产权限申请时的用途描述，里面写的是作者的发件地址，请改成你的。

### `deploy/secrets.local.yaml`

```bash
cp deploy/secrets.example.yaml deploy/secrets.local.yaml
```

```yaml
deepseek:
  api_key: sk-你的key

alipay:
  app_id: "2021000000000000"          # 16 位数字，必须加引号
  app_private_key: 你的应用私钥        # PKCS#1 / PKCS#8 都行；单行 Base64 或带头尾的 PEM
  alipay_public_key: 支付宝公钥         # 注意不是「应用公钥」
  seller_id: "2088000000000000"       # 商户 PID，必须加引号
  notify_url: https://mysecretary.example.com/api/billing/alipay/notify   # 改成你的域名
  # gateway: https://openapi-sandbox.dl.alipaydev.com/gateway.do          # 沙箱联调才取消注释
```

整个文件会原样上传到 AWS Secrets Manager，容器启动时读出来。数据库密码、JWT 密钥由 CloudFormation 自动生成，**不需要你填**；`app.env`、`app.mode`、`llm.provider`、`email.provider` 由部署固定注入，写在这里也会被覆盖。五项支付宝配置缺任何一项（或还是 `YOUR_` 开头的占位符）都会让容器启动失败，日志里只点名缺了哪一项，不会出现密钥内容。

## 4. 部署

```bash
deploy/deploy.sh all
```

按顺序做：

1. **基础栈**（`infra.sh`）：数据库、负载均衡、证书、DNS、镜像仓库、发信域名（含 DKIM、DMARC）、预算告警。首次约 15–20 分钟，RDS 和证书最慢。
2. **上传个人配置**（`secrets.sh`）：把 `secrets.local.yaml` 存进 Secrets Manager。
3. **SES 生产权限**（`ses-access.sh`）：提交一次申请，并为沙盒收件人创建邮箱身份。**去 `SES_SANDBOX_RECIPIENTS` 的邮箱里点 AWS 发来的确认链接**，否则收不到验证码。
4. **构建并推送镜像**，先以 0 个任务发布一次（只为建出任务定义）。
5. **初始化数据库**（`db-init.sh`）：用一次性 Fargate 任务建表（已初始化会明确说「跳过」）。
6. **启动服务**：任务数设为 1，等新任务通过 `/health`。

顺序这样是因为后端启动时要读数据库，空库会让进程起不来。结束时会打印地址、栈状态、SES 状态和下一步。中途失败直接重新运行同一条命令即可。

### 部署后必做：灌入充值套餐

数据库初始化只建表，套餐数据要再执行两个迁移脚本，否则 App 的充值页是空的：

```bash
deploy/admin-run-sql.sh backend/migrations/2026-12-01-alipay-orders.sql
deploy/admin-run-sql.sh backend/migrations/2026-12-02-alipay-package-pricing.sql
```

输出里没有报错就好，两个脚本都可以重复执行。这是新建环境时的一次性步骤；之后新增的迁移文件，配了 GitHub Actions 的话会在合并后自动执行。生产库的 SQL 一律用 `admin-run-sql.sh`（数据库在私网里，它通过一次性 Fargate 任务执行，文件不能超过约 5 KB）。

### 验证

```bash
deploy/status.sh                          # 各栈状态、当前镜像、任务数、SES 状态、/health
curl https://你的域名/health              # {"status":"ok"}
aws logs tail /ecs/mysecretary --since 30m --follow     # 实时日志
```

确认发信：用一个不在沙盒名单里的邮箱注册一次，看是否收到验证码（含垃圾箱）。SES 生产权限审批通过之前，只有 `SES_SANDBOX_RECIPIENTS` 里的邮箱能收到。

### 可选：错误分诊

想让线上的 ERROR 日志自动变成 GitHub Issue，在应用发布之后再做这一步（`deploy.sh all` 不包含它）：

1. 确定 Issue 开在哪个仓库：默认是本项目的 `CurryXuXiaoGang/mysecretary`，改成你的就在 `deploy.local.env` 里设 `ISSUE_REPO`。目标是公开仓库时，Issue 也是公开的，要在 `deploy.local.env` 里再设 `ALLOW_PUBLIC_ISSUE_REPO=true` 表示你接受；目标是私有仓库则不需要。
2. 创建只授权这个仓库 Issues 读写的 GitHub 细粒度令牌，写进 `deploy/github-issue-token.local`。
3. 运行 `deploy/deploy.sh ops`。

标签约定、令牌更换、暂停和恢复、验证方法和告警见 [`deploy/README.md`](../deploy/README.md) 的「错误分诊」，原理见 [架构](architecture.md) 的 7.5。

## 5. 把 App 指向你的后端

GitHub Releases 里的 APK 连的是作者的云端，需要自己打包，见 [本地开发](local-development.md) 第 4 节：

```bash
cd frontend
flutter build apk --release --dart-define=API_BASE_URL=https://你的域名/api
```

在支付宝开放平台登记的签名 MD5 必须是你打这个包用的密钥库的。

## 6. 日常命令

| 命令 | 作用 |
|---|---|
| `deploy/release.sh` | 发版：构建 arm64 镜像 → 推送 → 滚动更新（新任务通过 `/health` 才替换旧任务）；新版本起不来会自动回滚并以非 0 退出。本仓库的 GitHub Actions 合并到 main 后会自动运行它，本机运行用于首次部署和应急 |
| `deploy/deploy.sh secrets` + `deploy/restart.sh` | 改了 `secrets.local.yaml` 后上传并滚动重启（容器启动时才读配置） |
| `deploy/deploy.sh infra` | 改了 `cfn/base.yaml` 后只更新基础栈 |
| `deploy/deploy.sh ops` | 部署或更新可选的错误分诊（要先发布应用）。改了 `cfn/ops.yaml` 或 `deploy/lambda/` 后也用它，这些不经 CI |
| `deploy/status.sh` | 查看状态 |
| `deploy/admin-list-users.sh` | 列出已注册用户（邮箱、状态、创建时间） |
| `deploy/admin-run-sql.sh 文件.sql` | 在生产库执行 SQL，结果打印到本机 |
| `deploy/teardown.sh` | 销毁本项目的全部资源：要手动输入项目名确认，先留一份数据库最终快照，不会删域名和托管区 |
| `deploy/tests/run.sh` | 发版前跑一遍部署脚本的离线测试，不碰真实 AWS |

退款、支付宝对账、告警、SES 发信细节、常见问题见 [`deploy/README.md`](../deploy/README.md)。

## 7. 上线后要留意

- **注册不设限**：后端没有白名单，任何人都能注册并消耗你的 DeepSeek 额度。到 DeepSeek 后台设用量或余额告警，并用 `deploy/admin-list-users.sh` 看看谁注册了。
- **费用约 71 美元/月**（ALB、公网 IPv4、Fargate、RDS 为大头）。`BUDGET_LIMIT_USD` 设置的预算告警默认 70，想提前收到提醒就设低一点。不用时 `deploy/teardown.sh` 可以停掉全部费用。
- **机器人功能没有部署**，云端后端不包含它。
- **没有 NAT 网关、不需要 VPN**：数据库在私网里，本机连不上；要看库里的数据只能通过 `admin-*` 脚本。
- 本机在公司网络上遇到 `SSL: UNEXPECTED_EOF_WHILE_READING`、`curl` 看到的证书不是 Amazon 签发等问题，是网络在解密 HTTPS，换个网络（如手机热点）重试，详见 `deploy/README.md` 的「常见问题」。
