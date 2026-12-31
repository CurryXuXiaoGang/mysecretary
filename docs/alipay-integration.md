# 支付宝集成：用 alipay-aipay skill 接入 App 支付

> 概览文档，记录这个项目是怎么把支付宝收款接起来的。需求与行为以 [`openspec/specs/billing/alipay-app-pay`](../openspec/specs/billing/alipay-app-pay/spec.md) 和 [`billing/order-refund`](../openspec/specs/billing/order-refund/spec.md) 为准，设计取舍见归档变更 [`2026-12-02-add-alipay-app-pay/design.md`](../openspec/changes/archive/2026-12-02-add-alipay-app-pay/design.md)，运维（退款、告警、手动 SQL）见 [`deploy/README.md`](../deploy/README.md)。

## 1. 结论先行

| 项 | 选择 |
|---|---|
| 收款产品 | 支付宝 AI 付 · Vibe Pay 基础收款 · **AI 移动应用收款**（原生 App 内支付，接口 `alipay.trade.app.pay`） |
| 平台 | 只做 Android；iOS 的支付宝入口提示「暂未开放」 |
| 商家身份 | 个人支付宝账号（支付宝 skill 的流程只支持个人账号） |
| 服务端 | NestJS + 官方 `alipay-sdk` 4.14.0 |
| 客户端 | Flutter + `tobias` 6.0.0（支付宝官方 Android SDK 的封装） |
| 付款确认 | 只认**验签通过的异步通知**，或服务端主动 `alipay.trade.query` 的结果；App 自己说「成功」不算数 |
| 退款 | 用户在 App 内自助整单退款；商家后台全额退款也会自动扣回点数 |
| 状态 | 2026-12-02 正式上线并完成真实付款与退款验证 |

上面是手机的。网页充值用同一个支付宝账号下的另一个应用（AI 网页应用收款，接口 `alipay.trade.page.pay`，电脑和手机浏览器都用它），要另外签约；行为见 `billing/alipay-web-pay`（变更 [`add-web-topup`](../openspec/changes/archive/2026-12-31-add-web-topup/proposal.md)），怎么开通见 [`deploy/README.md`](../deploy/README.md) 的「开通网页充值」。

## 2. 官方资料

| 资料 | 用途 |
|---|---|
| [支付宝开放平台文档中心 · 接入参考](https://opendocs.alipay.com/common/0j01km) | 开通、密钥、签约时对照阅读的官方文档 |
| [AI 移动应用收款接入指南](https://aipay.alipay.com/docs/vibe-pay/mobile-app-pay/app-pay-integration-guide-new.md) | 整体流程：支付、通知、查询、退款、对账、交易状态 |
| [`alipay.trade.app.pay` 接口](https://aipay.alipay.com/docs/vibe-pay/mobile-app-pay/ai-app-pay/alipay-trade-app-pay.md) | 服务端生成 `orderStr` 的参数 |
| [同步结果说明](https://aipay.alipay.com/docs/vibe-pay/mobile-app-pay/ai-app-pay/sync-result.md) | 客户端 `resultStatus` 各取值的含义 |
| [异步通知验签](https://aipay.alipay.com/docs/vibe-pay/mobile-app-pay/ai-app-pay/async-notify-verify.md) | 通知该怎么验、怎么回 |
| [支付宝开放平台](https://open.alipay.com) | 创建应用、签约能力、上传应用公钥、沙箱 |
| [支付宝商家平台](https://b.alipay.com) | 看交易、手动退款、核对到账 |

skill 内置的接口契约和示例就来自上面这些页面，所以两边是同一套口径。

## 3. alipay-aipay skill：它做什么、我们做什么

[`alipay-aipay`](https://aipay.alipay.com) 是支付宝官方发布的 Agent skill（npm 包 `@alipay/alipay-aipay`），覆盖产品选型、商家开通、工程集成、沙箱和排障。本项目装的是 2.0.2 版，放在 `.claude/skills/alipay-aipay/`，已加入 `.gitignore`（约 3 MB 第三方文件，随时可以重装），没有执行它的自更新。

### 3.1 安装

克隆仓库后 skill 不在里面，需要自己装（Node ≥ 18.17），在项目根目录执行：

```bash
npx -y @alipay/alipay-aipay@2.0.2 install --skills-dir .claude/skills
```

- `@2.0.2` 是本项目用的版本；去掉版本号（或写 `@latest`）会装最新版。
- `--skills-dir .claude/skills` 把它装进本项目。不带这个参数，安装器会装到用户目录（在 Claude Code 里运行就是 `~/.claude/skills/`），对所有项目生效。

装好以后直接对 Agent 说「用 alipay-aipay 帮我给项目接入支付宝 App 支付」即可。

> **别装错包**：支付宝文档中心里还能看到另一个包 `@alipay/alipay-payment-integration`（`npx @alipay/alipay-payment-integration install`）。它是按开放平台传统支付产品（当面付、App 支付、手机/电脑网站、JSAPI、预授权、周期扣款）做路由的接入指引包，npm 上最近一次发布在 2026-05（0.0.20），官方仓库 [`alipay/ai`](https://github.com/alipay/ai) 的 `skills/` 目录里也已经没有它。**本项目没有用它**，用的是上面的 `@alipay/alipay-aipay`，官方仓库 README 里商家与开发者接入的安装入口也是这个。

### 3.2 分工

| 环节 | 谁做 | 说明 |
|---|---|---|
| 产品选型 | skill 的产品决策表 | 「App 内收款」对应 AI 移动应用收款 |
| 接口契约 | skill 的本地资料 | `alipay.trade.app.pay`、查询、关单、退款、退款查询、异步通知的字段与处理链路 |
| 沙箱凭据 | skill 的快速沙箱 | 把沙箱配置写到项目根 `.alipay-sandbox.json`（已 `.gitignore`） |
| 商家开通 | skill 的 CLI 流程 | 签约 App 支付、创建 Android 应用、提审；结果以平台查询为准 |
| 服务端代码 | **我们** | 按契约用 `alipay-sdk` 实现，加上订单、入账、对账、退款的业务逻辑 |
| 客户端代码 | **我们** | skill 默认只改服务端、不实现 App 端 SDK，所以 Flutter 侧自己接 `tobias` |
| 密钥保管 | **我们** | skill 规定 Agent 不读取、不打印私钥；私钥放在仓库外，由本人通过脚本写进 `secrets.local.yaml`，不经过对话 |

使用时要知道的两点：

- **会话采集**：skill 首次使用会让你二选一，「同意采集」（把和 skill 相关的对话脱敏后上报）或「仅使用服务」，两种都能正常用。本项目作者选了同意；选择保存在本机，可以随时说「停止采集」撤回。
- **只当参考资料读**：不要让它改动工程之外的东西。本项目里它给的是契约和流程，业务逻辑（定价、恰好一次入账、对账、退款）是按自己的需求设计的。

## 4. 集成过程

### 4.1 选型与定规则（2026-12-01）

决定用支付宝 App 支付，只做 Android。先把三条规则写进规格再动手：

1. 价格和点数只由服务端决定，客户端只传套餐代码。
2. 点数只在「验签通知」或「服务端查单」确认付款后才入账。
3. 同一笔订单只入账一次，即使通知丢失、重复、乱序，或发版时两个任务同时处理。

### 4.2 先定应用标识和签名

支付宝创建 Android 应用要登记**包名**和**签名的 MD5**，登记后改包名就是另一个应用。所以最先做的是：

- 包名改为 `com.curryxu.mysecretary`；
- 创建发布密钥库（放仓库外并备份），`release` 构建改用它，取代 debug 签名；
- 从发布 APK 导出签名 MD5，开通时要填。

### 4.3 服务端

代码在 `backend/src/billing/`：

| 文件 | 内容 |
|---|---|
| `alipay/alipay.service.ts` | 封装 `alipay-sdk`，对业务只暴露：生成 `orderStr`、查单、关单、退款、退款查询、验签通知；构造时校验配置并离线试签一次 |
| `alipay/alipay-orders.service.ts` | 下单、`settleOrder`（恰好一次入账）、通知处理、每分钟对账 |
| `alipay/order-refund.service.ts` | 用户自助退款 |
| `billing.controller.ts` | 接口：`POST /billing/alipay/orders`、`GET /billing/alipay/orders/:id`、`POST /billing/alipay/notify`（`@Public()`，靠验签保护）、`POST /billing/orders/:id/refund` |

要点：

- **下单**：请求体只有 `packageCode`；金额从库里的 `credit_packages` 取，用整数分计算，只在发给支付宝时格式化成 `"5.00"`。`product_code` 固定 `QUICK_MSECURITY_PAY`，订单 30 分钟未付款就过期。
- **通知**：按顺序做「验签 → 核对 `app_id`、`seller_id`（以配置为准，不信通知自带的）→ 按 `out_trade_no` 找订单 → 核对金额 → 只有 `TRADE_SUCCESS`/`TRADE_FINISHED` 且没有退款特征才入账」。处理完回纯文本 `success`，验签或金额对不上回 `fail` 让支付宝重发。
- **恰好一次**：所有「确认已付款」的来源（通知、对账、查单）走同一个 `settleOrder`，在一个事务里做条件更新 `status 1/3 → 2` 并入账；另有「每个订单最多一条 purchase 流水」的部分唯一索引兜底。
- **兜底**：每分钟向支付宝查询超过 1 分钟还没结果的订单；客户端轮询时服务端也会先查一次（同一订单至少间隔 3 秒）。通知没到，点数最多晚一点，不会丢。
- **配置**：`alipay` 下五项必填（`app_id`、`app_private_key`、`alipay_public_key`、`seller_id`、`notify_url`），缺一项云端容器直接退出并点名缺哪项；沙箱才多写一行 `gateway`。云端永远是 `app.mode=production`，没有「免费加点」的开关。

### 4.4 客户端

代码在 `frontend/lib/services/alipay_payment.dart` 和 `frontend/lib/pages/billing/`：

- 流程：检测是否装了支付宝 → 下单拿 `orderStr` → `Tobias().pay(orderStr)` → 进入「确认中」，每 2 秒向服务端查订单状态，最多约 60 秒。
- `resultStatus` 只用来改提示文案：`6001`（取消）和 `4000`（失败）直接结束，其余（包括 `9000`、`8000`、`6004`、空、插件抛异常）都继续向服务端确认，因为只有服务端能证明付没付。
- 充值页是「先选套餐再付款」，页面上有「支付方式：支付宝」一行，这也是支付宝审核要求的「展示支付宝付款方式的支付页」。
- 联调包用 `--dart-define=ALIPAY_SANDBOX=true` 切到沙箱环境，**正式包不要带**。

### 4.5 沙箱联调

1. 用 skill 的快速沙箱拿到沙箱 `app_id`、密钥和买家账号，装沙箱版支付宝 App。
2. `deploy/secrets.local.yaml` 填沙箱的 `alipay:` 块和 `gateway: https://openapi-sandbox.dl.alipaydev.com/gateway.do`，`deploy/deploy.sh secrets` 上传后发版。
3. 真机逐项走一遍：付款成功到账、取消、付款后立刻返回 App（结果未知）。
4. **漏通知演练**：临时把 `notify_url` 改错再重启，付款后等几分钟，确认订单被定时对账补上；然后改回来。
5. 在沙箱后台确认支付宝对通知地址的投递记录是 HTTP 200 + `success`。

### 4.6 商家开通与上线

1. 准备材料：APP 名称、3 张 App 界面截图（来自正式签名的包）、经营类目、隐私政策链接。
2. 通过 skill 签约 App 支付，创建 Android 应用（包名、签名 MD5、应用公钥）并提审；**以平台查询为准**——签约状态生效、应用状态「已上线」，而不是凭提交回执。
3. 更新隐私政策的第三方处理者名单（加入支付宝）和与购买点数相关的用户协议条款，升版本号，旧用户登录时会被要求重新确认。
4. 换成正式配置：正式 `app_id`、密钥、`seller_id`，删掉 `gateway` 一行，`deploy/deploy.sh secrets && deploy/restart.sh`。沙箱和正式一次只能是其中一个。

### 4.7 真实付款与退款验证

- 用入门包真实付一笔：**付款人必须是和收款账号不同的另一个支付宝账号**，并且手机上装的是正式签名的 App 包。核对余额、只有一条 purchase 流水、订单为已付、商家后台能看到这笔。
- 退款先手动演练（商家后台退款 → 手动 SQL 调点数），再做成自动：全额退款的 `TRADE_CLOSED` 通知会自动扣回点数；随后上线了用户自助退款（`alipay.trade.refund`，固定 `out_request_no = rf-<订单id>`，先扣点再退钱，失败回滚）。

## 5. 官方要点 vs 本项目做法

| 官方指南的要求 | 本项目 |
|---|---|
| 签名和交易数据必须在服务端构造，私钥不能进客户端 | 私钥只在 Secrets Manager 和容器里，客户端只拿 `orderStr` |
| 客户端的金额不可信，以服务端为准 | 下单只收 `packageCode`，请求里的任何金额、点数字段一律忽略 |
| 同步结果只是简单通知，付款成败靠异步通知加查询 | `resultStatus` 只改文案，入账只来自验签通知或服务端查单 |
| 必须验证通知中的 `sign` | `checkNotifySignV2`，并核对 `app_id`、`seller_id`、金额 |
| 没收到通知必须调 `alipay.trade.query` | 每分钟对账 + 客户端轮询时查单 |
| 通知处理要幂等，处理成功回 `success` | `settleOrder` 条件更新 + 唯一索引；纯文本 `success`/`fail` |
| 部分退款每次用不同的 `out_request_no`，重试保持一致 | 目前只做整单退款，固定 `rf-<订单id>`，重试同一个号 |
| 对账单下载（可选） | 没做；用商家后台和 `trade_no` 人工对账 |

## 6. 踩过的坑

- **改包名等于新应用**：包名和签名 MD5 是创建应用时登记的，所以先定包名、建密钥库，再去开通。换了发布密钥库就要重新登记，否则拉不起支付。
- **付款人不能是收款人**：个人账号自己付自己会失败，测试要用第二个支付宝账号。
- **跨境网络时好时坏**：服务在 AWS 新加坡，到支付宝（大陆）的网络对个别出口 IP 时断时续，出现过两次：付款后点数晚到十几分钟，日志里是 `Connect Timeout`，ALB 访问日志里也看不到支付宝的通知。入账逻辑本身没问题。已做的缓解：App 在「确认中」结束后继续观察余额；后端连续连不上支付宝时打 `ALIPAY_OUTBOUND_DOWN` 并邮件告警；ALB 访问日志留 30 天；第一补救是 `deploy/restart.sh`（换一个任务和出口 IP）。
- **退款要求收款账号有余额**：账户余额不足时支付宝返回 `ACQ.SELLER_BALANCE_NOT_ENOUGH`，系统会回滚点数并报警，给收款账户补足余额后用户再点一次即可。
- **私钥格式**：skill 文档说 Node SDK 要 PKCS#1 私钥，实测在 Node 24 上 PKCS#1 和 PKCS#8 都能签名。私钥用单行 Base64 放进 YAML，避免多行缩进出错；服务启动时会离线试签一次，私钥不对就拒绝启动，并且只点名配置项、不输出密钥内容。
- **`dev_test` 与 `production` 不要混**：本机开发用 `app.mode: dev_test`（下单直接到账、不联系支付宝），云端写死 `production`。

## 7. 在自己的项目里复现

1. 定好包名，建发布密钥库，导出签名 MD5。
2. 按 [第 3.1 节](#31-安装) 安装 alipay-aipay skill，让它帮你选产品（App 内收款）和开通商家能力；私钥自己保管，不要贴进对话。
3. 用沙箱联调：服务端按 [第 4.3 节](#43-服务端) 的规则实现，客户端接 `tobias`。
4. 提审通过后换正式配置，用最小套餐真实付一笔，再退一笔。
5. 配置项和部署步骤见 [配置速查](configuration.md) 与 [AWS 部署](aws-deployment.md)，支付流程图见 [技术架构 第 5 节](architecture.md#5-支付流程支付宝)。
