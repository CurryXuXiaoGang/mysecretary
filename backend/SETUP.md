# 后端配置与启动说明

需求和设计以仓库根目录的 `openspec/` 为准，这里只写怎么配置和运行。

## 1. 前置要求

- Node.js 20+
- PostgreSQL（本地开发）或云端的 AWS RDS PostgreSQL（见第 6 节）
- Redis：当前代码没有用到（`ioredis` 依赖和配置示例里的 `redis.url` 是以前留下的），可以不装

## 2. 配置文件

```bash
# 复制示例配置文件
cp config.example.yaml config.yaml
```

然后编辑 `config.yaml`，填写以下必填配置：

| 配置项 | 获取方式 |
|--------|---------|
| `deepseek.api_key` | https://platform.deepseek.com/api_keys |
| `tavily.api_key`（可选） | https://app.tavily.com ，填了才有联网搜索；不填就关闭，后端照常启动 |
| `aws_transcribe.region` / `languages` / `preferred_language` / `partial_results_stability` | 可选，语音输入用；默认区域 `ap-southeast-1`，默认语言 `zh-CN,en-US`（中英自动识别，只写一种就固定用它）。本地调试语音要有 AWS 凭证（例如 `AWS_PROFILE=xxx npm run start:dev`）和 `transcribe:StartStreamTranscription` 权限 |
| `app.public_url` | 秘书自己的地址（网页打开它的地址），必填；本机 `http://localhost:5173` |
| `auth.login_url` | 登录服务地址，默认 `https://curryxu.com`；本机联调写主页地址 `http://localhost:5174`，并且要先启动主页 |
| `database.url` | 本地：`postgresql://postgres:密码@localhost:5432/mysecretary` |
| `redis.url` | 本地：`redis://localhost:6379` |
| `alipay.*` | 仅 `app.mode: production` 时需要，开发模式不用；获取方法见第 8 节 |
| `app.mode` | 开发用 `dev_test`（充值直接到账，不走真实支付）；不写时按 `production` 处理 |
| `apple_iap.shared_secret` | App Store Connect → App → In-App Purchases |

## 3. 数据库初始化

启动时 TypeORM 会自动在开发模式下创建表（`synchronize: true`）。

`app.env: production` 时 `synchronize` 是关闭的，表结构变更靠 `migrations/` 下的 SQL：线上由合并到 main 后的流水线自动执行新增的文件（约定和限制见 `deploy/README.md`「日常发版」→「数据库迁移」），本地开发库按下面的命令手工执行。
邮箱登录对应的是 `migrations/2026-11-30-email-password-login.sql`（只放宽和新增，不删除旧数据）。

充值套餐（入门 / 标准 / 高级 / 专业，价格和点数以数据库为准，App 从 `GET /api/billing/packages` 读取）由迁移文件灌入。**开发库第一次启动后**执行一次（可以重复执行；注意第二个文件每次都会把 4 个套餐的名称、点数、价格和排序写成文件里的值，你手动改过的这几项会被覆盖，只有上下架开关 `is_active` 保留。要改价就改这个文件，再重新执行）：

```bash
psql "postgresql://postgres:密码@localhost:5432/mysecretary" -f migrations/2026-12-01-alipay-orders.sql
psql "postgresql://postgres:密码@localhost:5432/mysecretary" -f migrations/2026-12-02-alipay-package-pricing.sql   # 套餐的最终价格
```

支付宝支付对应的是 `migrations/2026-12-01-alipay-orders.sql`（新增订单渠道、交易号等列和唯一索引，只放宽和新增，不删除旧数据）和 `migrations/2026-12-02-alipay-package-pricing.sql`（把 4 个套餐调成最终的点数和价格）。云端生产库的执行方法见 `deploy/README.md` 的"支付（支付宝）"。

## 4. 启动服务

```bash
# 安装依赖
npm install

# 开发模式（热重载）
npm run start:dev

# 生产模式
npm run build && npm run start:prod
```

## 5. API 文档

启动后访问：http://localhost:3000/api/docs

**接口路径约定**：除了给负载均衡器用的 `GET /health`，所有接口都带 `/api` 前缀（`app.setup.ts` 里的 `setGlobalPrefix`）。本地是 `http://localhost:3000/api/...`，云端是 `https://mysecretary.curryxu.com/api/...`；文档和规格里写的 `/billing/...`、`/auth/...` 都是相对 `/api` 的路径。

## 6. 部署到 AWS

后端部署在 AWS（新加坡区）：ECS Fargate + RDS PostgreSQL + ALB，域名 `https://mysecretary.curryxu.com`，全部由 `deploy/` 下的脚本完成，可重复运行：

```bash
deploy/deploy.sh all    # 第一次部署（约 20 分钟）
deploy/release.sh       # 之后每次发版（本仓库合并到 main 后由 GitHub Actions 自动运行，本机运行用于应急）
```

前置条件、各个命令、销毁、费用和常见问题见 [`deploy/README.md`](../deploy/README.md)。云端用的配置不是这里的 `config.yaml`：容器启动时由 `deploy/docker/entrypoint.js` 用 Secrets Manager 里的值现场生成，生成时强制 `app.env=production`、`app.mode=production`（走真实的支付宝支付）、`llm.provider=deepseek`，并要求 `alipay` 的五项配置都填好。

## 7. 登录

账号、密码、验证码和令牌签发都在登录服务（curryxu 仓库），本后端只拿公钥校验令牌，取公钥的地址从 `auth.login_url` 得出。本机联调时三个项目的地址和启动顺序见 [`docs/local-development.md`](../docs/local-development.md)。

## 8. 支付（支付宝：Android App 和网页）

App 下单后由后端向支付宝要一个签好名的支付串，手机上的支付宝完成付款；网页下单后由后端给出支付宝付款页的地址，在支付宝的网页上付；**只有支付宝服务器发来的、验签通过的异步通知**（或后端主动向支付宝查询的结果）才会给用户加点数，App 自己报告的、支付宝带回网页的"成功"都不算数。价格和点数全部由服务端决定，客户端只告诉后端买哪个套餐（入门 ¥1 / 100 点、标准 ¥10 / 1200 点、高级 ¥25 / 3000 点、专业 ¥40 / 5000 点，价格以数据库为准），没有自定义金额。

- **本地开发**：`app.mode: dev_test`。下单后订单直接标记已付并入账，不联系支付宝，也不需要 `alipay` 配置，App 上点充值就能看到点数增加。
- **生产模式**：`app.mode: production`（不写也是它），`alipay` 的五项必须全部填好，缺一项后端拒绝启动，并且只点名缺哪一项：

  | 配置项 | 说明 |
  |---|---|
  | `alipay.app_id` | 应用 ID，16 位数字，YAML 里要加引号 |
  | `alipay.app_private_key` | 应用私钥（RSA2，2048 位），PKCS#1 / PKCS#8 都行，单行 Base64 或带头尾的 PEM |
  | `alipay.alipay_public_key` | 支付宝公钥（在开放平台上传"应用公钥"之后换取，**不是**应用公钥） |
  | `alipay.seller_id` | 商户 PID，2088 开头；通知里的收款方必须等于它 |
  | `alipay.notify_url` | 公网可访问的 https 地址，固定是 `https://<后端域名>/api/billing/alipay/notify`（云端是 `https://mysecretary.curryxu.com/api/billing/alipay/notify`） |
  | `alipay.gateway`（可选） | 不写 = 正式环境；沙箱联调写 `https://openapi-sandbox.dl.alipaydev.com/gateway.do` |

- **接口**（都在 `/api` 下）：`GET /api/billing/packages`（套餐）、`POST /api/billing/alipay/orders`（手机下单，返回 `orderStr`）、`POST /api/billing/alipay/web-orders`（网页下单，返回付款地址 `payUrl`）、`GET /api/billing/alipay/orders/:id`（按订单标识或订单号查自己的订单）、`POST /api/billing/alipay/notify`（支付宝回调，不需要登录，靠验签保护）。订单 30 分钟内不付款就关闭；通知漏了也不要紧，后端每分钟会向支付宝查询还没结果的订单。
- **退款**：用户在充值页（App 和网页都行）对符合条件的订单（付款后两个月内、点数一点没用）点「申请退款」，系统先扣点数再向支付宝退全款（接口 `GET /billing/orders`、`POST /billing/orders/:id/refund`）。你在支付宝商家平台手动全额退款也可以，支付宝的 `TRADE_CLOSED` 通知会让后端自动扣回点数；部分退款和通知没送达的情况，以及「退款中」「退款失败」的处理，见 `deploy/README.md` 的“退款”一节。
- **网页**：用另一个支付宝应用，写在 `alipay.web` 下（`app_id`、`app_private_key`、`alipay_public_key`），商家号、网关、通知地址和上面共用。整组不写也能启动，网页下单会回「还没开通」；只写一部分拒绝启动。本地开发（`dev_test`）不用写，网页上点付款直接到账。
- **手机端联调**：沙箱要用沙箱版支付宝和沙箱买家账号，并且用 `--dart-define=ALIPAY_SANDBOX=true` 构建 App（见 `frontend` 的 `AppConfig.alipaySandbox`）；正式包不要加这个参数。
- 云端部署用的配置和上线步骤见 `deploy/README.md` 的"支付（支付宝）"。

## 9. 国际化（i18n）

面向用户的文案（报错信息、邮件正文等）集中在 `src/i18n/messages.ts`，以 `t('key')` 读取当前请求的语言（通过 `AsyncLocalStorage` 注入）。新增文案时必须同时填写中文（`zh`）和英文（`en`）两项，保持文件里 key 完整。

## 10. 运行后端测试

`npm test` 里有一部分测试要连真实的 PostgreSQL。每个测试文件会在本机建一个临时库、跑完删除，连接信息取自环境变量 `TEST_DATABASE_URL`（默认 `postgresql://localhost:5432/mysecretary_test`，库名必须以 `_test` 结尾；这个库本身只用来提供主机和账号，需要事先 `createdb mysecretary_test`）。连不上时这些测试会被跳过并在输出里给出提示。

## 11. 机器人功能（暂时移出后端）

机器人底盘、机械臂、摄像头功能已**暂时从后端移除**：`chat.module.ts` 不再引入 `RobotModule` / `ArmModule` / `CameraModule`，`llm.service.ts` 不再提供 `control_robot` / `control_arm` / `capture_image` 三个工具，`zeromq` 也从 `dependencies` 移到了 `devDependencies`（所以生产镜像里没有它）。

`src/robot/`、`src/arm/`、`src/camera/` 的源码和它们自己的单元测试都保留，今后机器人会放到单独的容器里。在那之前，从这份代码构建的后端**不能**控制机器人（树莓派上已经部署的旧版本不受影响，直到你重新部署它）。
