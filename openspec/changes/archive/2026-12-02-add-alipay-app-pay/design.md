## Context

动机和范围见 `proposal.md`，行为要求见 `specs/`。现状（均已核对）：

- **计费代码**：`BillingService.createTopupOrder` 把客户端传来的 `amountCents` 除以 100 当点数，`app.mode` 不是 `production` 时直接标记已付并入账；微信支付是占位（`prepayInfo` 只是一句话），其回调接口没有 `@Public()`，会被全局 `JwtAuthGuard` 拒掉；Apple IAP 有真实的收据验证逻辑。
- **数据**：`purchase_orders.package_id` 在库里是 `NOT NULL`，自定义金额没有套餐，所以现在 `POST /billing/topup` 在云端返回 500；`credit_packages` 表是空的。`credit_transactions` 和 `user_credits` 用毫点存余额（1 点 = 1000 毫点）。
- **客户端**：`billing_page.dart` 把 4 个套餐的名称、点数、价格写死，只向服务端发 `amountCents` 和平台，成功后不管服务端返回什么都提示"充值成功"；没有任何支付 SDK。
- **运行环境**：云端是 ECS Fargate 单任务，发版时短暂有两个任务；入口脚本强制 `app.mode=dev_test`、会原样透传你 YAML 里的其他配置块（所以 `alipay:` 可以直接放进 `secrets.local.yaml`）；生产库 `synchronize` 关闭，表结构变更靠 `deploy/admin-run-sql.sh` 执行手写 SQL；限流只挂在认证控制器上，计费接口不受影响；域名 `https://mysecretary.curryxu.com` 公网可达。
- **Android 工程**：`applicationId` 是 `com.example.mysecretary`；`release` 构建**使用的是 debug 签名**，没有正式密钥；`flutter build apk --release` 在 Gradle 阶段卡过 20 分钟（未排查）；Flutter 3.47.2。
- **支付宝侧**（来自已安装的技能文档和官方 `alipay-sdk` 4.14.0 的类型定义）：App 支付 = 服务端 `alipay.trade.app.pay` 生成签名的 `orderStr`，客户端交给支付宝 SDK；付款结果以**验签的异步通知**或**服务端 `alipay.trade.query`** 为准；SDK 提供 `sdkExecute`（生成 `orderStr`）、`exec`（查单、关单）、`checkNotifySignV2`（验签）。技能自带的运行时（自更新、遥测、自动装 CLI）**没有执行**，只当参考资料读。

## Goals / Non-Goals

**Goals:**

- 付了钱的用户一定能拿到点数，没付钱的拿不到，同一笔订单只入账一次——即使通知丢失、重复、乱序，或发版时两个任务同时处理。
- 价格和点数只由服务端决定；客户端说"成功"不算数。
- 本机开发体验不变（`dev_test` 仍是订单直接到账）；云端永远是真实收款。

**Non-Goals:**

- 退款接口、对账单下载、iOS 支付（见 proposal）。
- 不重写点数账本（`CreditService` 的扣费、余额、流水逻辑不动，只让 `topUp` 能加入外部事务）。

## Decisions

### D1：总体流程

```
 手机 App (Android)                后端 (NestJS)                         支付宝
 ------------------                ----------------                      ------
 选套餐/输入金额
   -- POST /billing/alipay/orders -->  按服务端价格建订单(待支付, 30 分钟到期)
                                       alipay-sdk sdkExecute(
                                         alipay.trade.app.pay, 签名)
   <------- orderId + orderStr ------
 Tobias.pay(orderStr) ---------------------------------------------->  用户在支付宝里付款
   <-- resultStatus (只是提示) -------
 显示"确认中"
   -- GET /billing/alipay/orders/:id -> 订单还是待支付? 先 alipay.trade.query
                                       <------- 异步通知 POST /billing/alipay/notify (验签) ------
                                       settleOrder(): 事务内 待支付->已支付 + 入账, 恰好一次
   <------- paid ---------------------
 提示"已到账 N 点"，刷新余额
                                       定时任务: 对账所有未结订单 (兜底)
```

### D2：订单模型与定价（服务端说了算）

- 新接口 `POST /billing/alipay/orders`，请求体只有 `{ "packageCode": "standard" }`（最初还支持自定义金额 `amountYuan`，后来按你的决定去掉，见 D13）。服务端从 `credit_packages` 取价格和点数。**请求里其他任何金额、点数字段一律忽略。** 响应 `{ orderId, outTradeNo, orderStr, expiresAt }`。
- 金额一律用整数分计算，只在发给支付宝时格式化成 `"5.00"` 这样的字符串；`outTradeNo` 在商户侧唯一（`ap` + 订单 ID + 随机后缀，≤ 64 字符）；`product_code` 固定 `QUICK_MSECURITY_PAY`；`subject` 是"我的秘书-点数充值"；`time_expire` 是下单后 30 分钟（北京时间，进程时区本来就是北京时间）。
- `purchase_orders` 增加：`channel`（`alipay`/`apple_iap`）、`trade_no`（支付宝交易号，唯一）、`paid_at`、`expires_at`；`package_id` 改为可空。Apple IAP 的现有代码继续写它自己的行（`channel='apple_iap'`）。
- `credit_packages` 写入 4 行种子：`starter/standard/premium/professional`，`billing_type=2`（单次购买）、`validity_days` 为空、最初的种子价格是 ¥1/¥5/¥10/¥20 对应 100/600/1500/4000 点，已被 D13 的新价格取代。`GET /billing/packages` 返回它们，**客户端不再写死价格和点数**。
- 删除 `POST /billing/topup`、`POST /billing/wechatpay/*` 和前端对应调用、`config.example.yaml` 里的 `wechat_pay` 块；保留 `/billing/iap/verify`。
- 备选：保留 `POST /billing/topup` 并让它兼容新旧两种请求体。放弃：旧接口的语义（客户端传金额）正是要消除的东西，线上也没有存量用法。

### D3：支付宝接入层（`AlipayService`）

- 封装官方 `alipay-sdk`（`AlipaySdk`），对业务代码只暴露四个能力：生成 `orderStr`、查单、关单、验签通知。业务代码不直接碰 SDK，测试时注入假的实现。
- 配置从 `alipay.*` 读：`app_id`、`app_private_key`、`alipay_public_key`、`seller_id`、`gateway`（默认生产网关，沙箱用 `https://openapi-sandbox.dl.alipaydev.com/gateway.do`）、`notify_url`。**构造时校验**：生产计费模式下缺任何一项就抛错，错误只写缺哪一项。
- 查单结果的状态映射写成显式表：`TRADE_SUCCESS`/`TRADE_FINISHED` → 已付；`WAIT_BUYER_PAY` → 待付；`TRADE_CLOSED` → 已关闭；`ACQ.TRADE_NOT_EXIST` → 买家还没产生交易；其他或缺失 → 未知（按待付处理，不当作失败）。
- 日志只记订单号、交易号、状态码和错误码，不记私钥、签名串和完整通知体。

### D4：恰好一次入账（`settleOrder`）

所有"确认已付款"的来源（通知、定时对账、客户端轮询触发的查单）都走同一个函数，在**一个数据库事务**里完成：

```
 UPDATE purchase_orders
    SET status = 2, trade_no = $trade, paid_at = now()
  WHERE id = $id AND status IN (1, 3)      -- 待支付，或本地已关闭但支付宝确认已付
  RETURNING user_id, credit_count;
 -- 没返回行：别人已经入过账，什么都不做（幂等）
 -- 返回了行：在同一事务里 topUp(user_id, credit_count, 'purchase', id)
```

条件更新让两个并发调用（通知 + 查单，或发版时的两个任务）只有一个拿到行，所以只入账一次，不需要进程内锁。`CreditService.topUp` 增加一个可选的 `EntityManager` 参数，加入外层事务；再在 `credit_transactions` 上加一个"每个订单最多一条 `purchase` 流水"的部分唯一索引，作为第二道保险。

放行 `status = 3`（已关闭）是有意的：只有支付宝确认过"未付/已关"我们才会本地关闭，如果之后又收到验过签、金额和商户都对得上的付款成功，钱已经收了，应该入账而不是丢掉。

### D5：异步通知端点

- `POST /billing/alipay/notify`，`@Public()`（不要登录）、表单格式（`application/x-www-form-urlencoded`，不是 JSON）。
- 顺序：`checkNotifySignV2` 验签 → 核对 `app_id`、`seller_id`（以**配置里的值**为准，不信订单或通知里自带的）→ 按 `out_trade_no` 找订单（找不到：记日志，回 `success`）→ 核对 `total_amount` 与订单金额 → 只在 `TRADE_SUCCESS`/`TRADE_FINISHED` 且没有退款特征（`gmt_refund`、`refund_fee`、`out_biz_no`）时调用 `settleOrder`。
- 回复纯文本：处理完（包括重复通知、非付款事件、找不到订单）回 `success`；验签失败或金额/商户对不上回 `fail`，让支付宝重试。

### D6：主动查单（兜底）

- 一个定时任务每分钟扫描"创建超过 60 秒、仍待支付"的订单（每次最多 50 条，逐条查），按 D3 的映射处理：已付 → `settleOrder`；待付 → 保持；已过期且支付宝说关闭/不存在 → 先 `alipay.trade.close`（忽略"交易不存在"）再本地标记已关闭。查单失败只记日志，下一轮再试。
- `GET /billing/alipay/orders/:id`（只能看自己的订单）对待付订单会先查一次支付宝再回答，同一订单两次主动查询至少间隔 3 秒，避免客户端轮询打爆支付宝。
- 单任务时没有并发问题；发版时两个任务同时跑也安全（D4）。`dev_test` 模式下这个任务直接跳过。

### D7：配置、密钥和云端模式

- 密钥放进 `deploy/secrets.local.yaml` 的 `alipay:` 块，经现有 `secrets.sh` 上传到 Secrets Manager；`secrets.example.yaml` 增加示例。私钥用**单行 Base64**（SDK 接受不带 PEM 头尾的形式，避免 YAML 多行缩进出错；带 PEM 头尾的多行也能被接受）。技能文档说 Node SDK 需要 PKCS#1 私钥，但在 Node 24 上实测 PKCS#1 和 PKCS#8 两种私钥都能签名，所以不需要格式转换，也不提供 `key_type` 之类的配置；服务启动时会离线试签一次，私钥不对就启动失败并点名 `alipay.app_private_key`。
- `deploy/docker/entrypoint.js`：`app.mode` 从写死的 `dev_test` 改为写死的 `production`；`production` 时校验 `alipay.*` 五项必填（只报名字，不报值），沿用现有的"缺项就退出、旧版本继续服务"。本机开发读自己的 `config.yaml`，仍可用 `dev_test`。
- 备选：保留 `dev_test` 并加一个独立的"启用支付宝"开关。放弃：两个开关的组合会产生"云端既不真收款又不免费"之类的灰色状态；`production` 本来就意味着"走真实支付流程"（`config.example.yaml` 里已这样定义）。

### D8：Android 客户端

- 插件首选 `tobias`（6.0.0，2026-11-03 发布，要求 Flutter ≥ 3.47.0，与本机 3.47.2 匹配，支持 Android）；先做一个小验证：加入依赖后 `flutter build apk --debug` 能过。备选：`alipay_kit`（2023 年后无更新）或自己写 `MethodChannel` 包支付宝官方 SDK。
- 流程：创建订单 → `Tobias().pay(orderStr)` → 无论返回什么，都进入"确认中"并每 2 秒向服务端查订单状态，最多约 60 秒。`resultStatus` 只用来改文案：`6001` 用户取消（直接提示已取消，订单留着等过期）；`8000`/`6004`/拿不到结果 → 继续确认；`9000` → 继续向服务端确认；`4000` 等失败码 → 提示失败。超时后仍待付：提示"已付款的话点数会自动到账"。
- 手机没装支付宝：先检测并提示。包可见性声明（正式版、沙箱版、香港版支付宝的包名）在 `tobias` 自带的清单里，构建时自动合并进应用，不需要在应用清单里重复（已核对合并后的清单）；因此沙箱版包名在正式包里也会被查询，无害。
- 沙箱环境开关：支付宝 Android SDK 要显式切到沙箱才能调起沙箱版支付宝。用 `--dart-define=ALIPAY_SANDBOX=true` 构建联调包（`AppConfig.alipaySandbox`），默认是正式环境，正式包不要带这个参数。
- 对 `resultStatus` 比上面写的更保守：只有 `6001`（取消）和 `4000`（失败）会直接结束；其余一切（包括 `9000`、`6002`、`5000`、空、插件抛异常）都继续向服务端确认，因为只有服务端能证明付没付。
- 非 Android（含 iOS）：充值页提示"暂未开放"，不调用任何支付接口。
- 点数、价格、套餐名全部来自 `GET /billing/packages`，页面不再写死。

### D9：应用标识与签名

- 支付宝创建 Android 应用要登记**包名**和**签名的 MD5**，之后改包名就是新应用。所以先定正式包名再建应用：**已确定为 `com.curryxu.mysecretary`**（你已确认，是你域名的倒写）。要改的只有 `android/app/build.gradle.kts` 的 `namespace` 和 `applicationId`，以及 `MainActivity.kt` 的 `package` 声明和它所在的目录（`kotlin/com/example/mysecretary` → `kotlin/com/curryxu/mysecretary`）。`com.example.mysecretary/speech`、`/calendar` 是 Dart、Kotlin、iOS 三端共用的 MethodChannel 名字，不是应用标识，**不改**；iOS 的 bundle id 是 `com.curry.mysecretary`，不在本次范围。改包名后手机上会装成一个新的 App，需要重新登录，服务端账号和点数不受影响。
- 创建发布密钥库（RSA 2048、有效期 10000 天），存放在仓库外并**备份**（丢了就无法给同一个包名更新）；`android/key.properties` 加入 `.gitignore`；`release` 的 `signingConfig` 改用它，取代现在的 debug 签名。
- 一并排查 `flutter build apk --release` 卡在 Gradle 的问题：开发者要装的正式包必须能稳定构建。

### D10：技能怎么用

- 已按受限方式装到项目内（`.claude/skills/alipay-aipay/`，版本 2.0.2，`--skip-tools`），**没有执行**它的自更新、遥测、会话采集和自动安装 CLI；只把里面的接口契约、示例和流程当参考资料读。
- 商家开通（签约 App 支付、创建 Android 应用、应用提审）有两条路：A) 用技能的流程，需要装它的 `alipay-cli`（供应商的 `curl | bash` 安装器）、浏览器授权登录、遥测上报默认开启；B) 在支付宝开放平台控制台手动办理。技能的流程**只支持个人账号**（你说企业账号它会直接停止），并且"有条件支持，不保证所有客户都能自助签约"。两条路都可行，等到开通那一步再由你选，选 A 时我会先重新说明风险并再次征得同意。
- 沙箱凭据同理：技能的"快速沙箱"（写 `.alipay-sandbox.json`，自动加入 `.gitignore`）或开放平台沙箱控制台手动获取。

### D11：测试策略

- `AlipayService`：测试里生成一对 RSA 密钥当"支付宝的密钥"，用它给伪造通知签名，再走真实的 `checkNotifySignV2` 验签，覆盖"签名对/错、金额错、商户错、退款通知"，不联网。
- `settleOrder` 和下单：用项目已有的"每个测试文件一个临时 Postgres 库"的方式，覆盖并发（`Promise.all` 同时结算同一订单，断言只有一条流水、余额只加一次）、从已关闭状态结算、套餐边界（未知/下架/缺省的套餐都被拒绝）。
- 通知控制器：断言响应是纯文本 `success`/`fail`，且不带登录也能访问。对账任务：注入假的 `AlipayService`，覆盖已付/待付/关闭/不可达。
- 客户端：用假的插件跑 widget 测试，覆盖取消、结果未知、超时、已付。沙箱真机联调另作手动验证。

### D12：对外地址：域名 `mysecretary.curryxu.com`，接口统一在 `/api` 下（实施中追加）

- 云端域名从 `mysecretary.backend.curryxu.com` 改成 `mysecretary.curryxu.com`（你的决定）；所有接口统一放在 `/api` 下：App 基础地址 `https://mysecretary.curryxu.com/api`，支付宝通知地址 `https://mysecretary.curryxu.com/api/billing/alipay/notify`。根路径 `/` 留给以后放官网。
- 实现：`app.setup.ts` 里 `setGlobalPrefix('api', { exclude: ['health'] })`（测试和线上共用这份配置）。Swagger 本来就在 `/api/docs`，不受影响。**本文和任务清单里写的 `/billing/...`、`/auth/...` 都是相对 `/api` 的路径。**
- `/health` 留在根路径：它只给负载均衡器和 ECS 做存活检查（直接打到容器上），不对 App 开放。这样目标组健康检查路径不用改，新旧镜像都能通过检查，发布顺序（先换域名还是先发新版）不会造成中断。
- 客户端不改业务代码：所有请求都是"基础地址 + 路径"，只把默认基础地址（`AppConfig.apiBaseUrl`）改成新地址；原来的默认值是一个已失效的 ngrok 地址。
- 云端：`DomainName` 参数改一处，会新建证书（DNS 验证）和 A 记录，监听器换证书，旧记录和旧证书被清理，旧域名随之失效；发信域名用的是 `curryxu.com` 本身，不受影响。
- 顺带修复了上一轮部署留下的问题：ALB 只开 1a、1b 两个可用区，而 ECS 服务可以用三个子网，任务落到第三个区会被判不健康并被替换。`app.yaml` 里服务的子网改成和 ALB 一致的前两个。

### D13：套餐改价、去掉自定义充值、先选再付（实施中追加，你的决定）

- 只卖 4 个固定套餐：入门 ¥5 / 500 点、标准 ¥10 / 1200 点、高级 ¥25 / 3000 点、专业 ¥40 / 5000 点（每元 100 / 120 / 120 / 125 点，买得越多越划算）。自定义金额整个去掉：App 的输入框、服务端的 `amountYuan` 下单路径和 ¥1–¥200 规则都删了；旧版客户端如果只带金额下单会收到 400、不会产生订单。
- 价格只在数据库的 `credit_packages` 里：新增迁移 `backend/migrations/2026-12-02-alipay-package-pricing.sql`（在 `2026-12-01-alipay-orders.sql` 之后执行，可重复执行，只改名称/点数/价格/排序、不会把你下架的套餐重新上架、不影响已有订单）。
- 充值页改成"先选再付"：点套餐卡片只是选中（默认选标准包），底部按钮 `支付宝支付  ¥10（1200 点）` 才真正下单，页面上有"支付方式：支付宝"一行。原来点一下卡片就直接拉起支付，容易误触，而且去掉自定义充值后"支付宝支付"这个按钮也需要一个落脚处；同时这也是支付宝审核要求的"展示支付宝付款方式的支付页"。
- 联调期间已经产生的没有套餐的订单（自定义金额，`package_id` 为空）保留在库里不动，所以 `package_id` 仍然允许为空。

### D14：付款后点数晚到的防护（实施中追加）

- 事故：第一笔真实付款（订单 34）付款后点数晚了约 14.5 分钟。两个原因叠加：支付宝的第一批通知我们这边没有任何收到记录；而当时服务任务（可用区 1a）从启动起就连不上支付宝网关，主动查单和对账都超时，换一个新任务就恢复。根因没有定论，证据指向 AWS 新加坡与支付宝（大陆）之间的跨境网络对个别出口 IP 时好时坏，可能再发生。入账逻辑本身没有问题（只入账一次）。
- 做了的（A）：App 付款后"确认中"结束仍未到账时继续看余额并提示；后端记录每条通知的到达、连续连不上支付宝时 ERROR 告警并邮件通知；负载均衡器访问日志留 30 天以便分清"通知没到 ALB"和"到了没处理"。
- 没做、留作选项：给服务固定出口地址（NAT 网关 + 弹性 IP，每月约多 $35，不保证线路更好，但可以先测再定）；把服务搬到香港区域（到大陆的网络通常更稳，但要搬数据库、改隐私政策里的存储地点）；连续断网时让服务任务自己退出换 IP（有重启循环的风险，没做）。

### D15：全额退款自动扣回点数（实施中追加，你的决定）

- 起因：退款演练时发现商家后台退款后点数不会自动扣，要靠手动 SQL；你希望以后不用找我。
- 触发：支付宝对"付款之后被全额退款"的交易会发 `trade_status=TRADE_CLOSED` 的通知（演练时订单 35、36 的通知就是这样到的）。验签、商户、订单、金额都通过后，只有**本地订单是已付款**才动账；未付款超时关单的 `TRADE_CLOSED` 对应的是待支付/已关闭订单，原样忽略。
- 动账：`refundOrder` 在一个事务里条件更新订单（`status = 2` → `4`）、扣该订单的点数、写一条 `refund` 流水。条件更新让并发和多实例里只有一个拿到行，所以只扣一次；扣点失败整个事务回滚，通知回 `fail` 让支付宝重发。流水原因 `refund` 和手动 SQL 一致，所以两条路径可以混用：手动退过的订单状态已是 4，通知来了什么都不做。
- 余额：和手动 SQL 一样，用户已经花掉的点数照扣，余额可以变负，之后充值先抵扣。不加数据库层的唯一索引（`status 2 → 4` 的条件更新已经保证一次），所以生产库不需要新迁移。
- 部分退款不自动处理：该扣多少是你的决定。已付款订单收到"付款成功状态 + 退款字段"的通知，或 `TRADE_CLOSED` 却带着不等于订单金额的 `refund_fee`，都只打一条 `ALIPAY_PARTIAL_REFUND` 的 WARN（含订单号和金额），回 `success`；你在商家后台自己退的，你知道，需要时照 `deploy/README.md` 的 SQL 手动处理。
- 不做的：不去主动查询支付宝的退款状态来补漏（通知丢失时仍可手动 SQL，支付宝会重发通知约一天）；不新增告警（部分退款是你自己在后台操作的）。已知的小窗口：如果"付款成功"通知一直没送达、商家在重发窗口内就退了款，重发的旧付款通知仍会入账；定时对账只管待支付订单，不会发现这种情况，要靠你在这种极少见的情形下手动处理。

## Risks / Trade-offs

- **[个人账号能否开通 App 支付、资质和审核时间由支付宝决定]** → 这是最大不确定性。先做沙箱联调（不依赖商家开通），同时尽早申请开通：申请 Android 应用要用到正式包名和签名，所以包名和密钥库是最先要做的事。如果最终个人账号不能开通，已经做完的服务端逻辑可以复用到别的收款方式。
- **[`alipay-sdk` 最后一次发布是 2025-04]** → 实现前先在 Node 24 上跑一遍下单、验签、查单；有问题就固定版本并自己封装 RSA2 签名（技能文档明确要求不要手写不确定的 RSA 验签，所以这是最后手段）。
- **[发版时两个任务同时处理订单]** → D4 的条件更新保证安全；定时任务重复执行只是多查一次。
- **[支付宝服务器从中国访问新加坡的通知地址]** → 通知失败会重试，定时对账兜底，所以只会延迟不会丢；真机联调时观察实际延迟。
- **[客户端无法证明用户付过钱]** → 设计上就不信客户端：点数只由验签通知或服务端查单触发。
- **[退款没有接口]** → 原计划是在支付宝商家后台退款后手动调整点数（`admin-run-sql.sh`，写在 `deploy/README.md`）。现在全额退款会自动扣回（D15），手动 SQL 只剩部分退款和通知丢失两种情形。
- **[应用提审要求隐私政策和用户协议合规]** → 提审前更新隐私政策的第三方处理者名单（加入支付宝）并升版本号，沿用现有的"重新确认协议"机制；措辞由你审阅。
- **[`com.example.*` 包名]** → 已决定改为 `com.curryxu.mysecretary`（D9），改名后是一个新的 App。

## Migration Plan

1. **本机**：定包名、建密钥库、修好 release 构建（D9），产出可用的签名 APK；同时可以开始支付宝商家开通。
2. **后端开发**：本机 `dev_test` 下开发并通过测试（D11）。
3. **生产库先改表**：执行迁移 SQL（加列、`package_id` 去掉非空、写入 4 个套餐、加唯一索引）。只加可空列和放宽约束，旧版本代码照常运行，所以可以先于发版执行；SQL 可重复执行。
4. **沙箱阶段（云端）**：`secrets.local.yaml` 填沙箱的 `app_id`/密钥和沙箱网关，`secrets.sh` + `release.sh`（入口脚本此时把云端切到 `production`）；用沙箱支付宝和测试买家账号在真机上完整走一遍（付款、取消、重复通知、漏通知靠对账补）。
5. **正式阶段**：支付宝审核通过后换成正式 `app_id`、密钥、正式网关，`secrets.sh` + `restart.sh`；用 ¥1 的入门包真实付一笔，核对流水、余额和支付宝商家后台。
6. **回滚**：新增的列和索引都是增量的，回滚只需要把镜像发回上一个提交；云端回到 `dev_test` 需要改入口脚本（不推荐：那会重新打开"免费加点"的口子）。

## Open Questions

以下都可以延后回答，不影响规格、整体方案和任务的拆分：

- 商家开通走技能的流程还是手动控制台（D10），到开通任务时再选。
- 沙箱凭据的来源（技能的快速沙箱 vs 开放平台控制台）。
- Flutter 插件最终选型（默认 `tobias`，验证不过再换）。
- 订单到期时间（30 分钟）、定时对账间隔（1 分钟）、客户端轮询时长（60 秒）这几个数值，联调后可能微调，做成配置项即可。
- 隐私政策和用户协议里关于支付和点数的具体措辞，由你审阅。
