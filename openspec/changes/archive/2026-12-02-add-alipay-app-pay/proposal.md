## Why

点数充值现在**不能真正收钱**：云端跑在 `dev_test` 模式（订单一创建就到账，等于免费加点，目前只是被另一个 `package_id` 非空的 bug 意外挡成了 500）；微信支付和 Apple IAP 只是占位代码；套餐的价格和点数写死在客户端，服务端只收一个 `amountCents` 再除以 100；微信回调没有 `@Public()`，会被全局鉴权直接拒掉。你决定用**支付宝**收款（个人支付宝账号），现在要让 Android 用户能真实付款买点数，并把云端从"免费加点"切到"验签后才入账"。

## What Changes

- **新增支付宝 App 支付（后端）**：服务端按套餐定价并下单（`alipay.trade.app.pay`），返回 `orderStr`；接收支付宝异步通知（验签、校验订单/金额/商户、幂等入账）；对未确认的订单主动查单兜底；未付款订单到期关闭。
- **订单模型调整**：`purchase_orders` 增加渠道、支付宝交易号、支付/到期时间；`package_id` 改为可空（联调期间下过没有套餐的自定义金额订单，历史订单保留）；写入 4 个固定套餐（最终价格见设计 D13）。生产库不自动改表，用手写 SQL 执行。
- **移除微信支付占位**（接口、配置示例、前端调用）。**保留** Apple IAP（iOS 不在本次范围）。
- **Android 客户端**：集成支付宝 SDK 插件；充值页拉起支付，**只有服务端确认已付款才提示成功**，处理取消和结果未知两种情况。
- **云端运行模式**：入口脚本不再强制 `app.mode=dev_test`，改为 `production`；缺少支付宝配置时容器启动即失败并点名缺项；支付宝私钥等放进 Secrets Manager。本机开发仍可用 `dev_test`（订单直接到账，不联系支付宝）。
- **非代码前置（需要你操作）**：确定正式的 `applicationId` 并创建发布签名密钥；支付宝商家开通（个人账号）、创建 Android 应用并过审；沙箱联调；隐私政策把支付宝列为第三方处理者。
- **BREAKING**：`POST /billing/topup` 的请求和响应变化（不再由客户端传金额，返回 `orderStr`）；云端 `app.mode` 从 `dev_test` 变为 `production`。当前线上该接口本来就返回 500，没有可兼容的存量用法。

## Non-goals

- 不做退款接口（有需要时在支付宝商家后台手动处理）、不下载对账单、不做订阅/自动续费（Token Pay）、不做按量付费（Machine Pay）。
- 不做 iOS 支付（App Store 要求数字商品走苹果内购，现有 IAP 代码保持不动）。
- 不把支付宝 AI 付技能自带的运行时（自更新、遥测、自动安装 CLI）作为工程的一部分；技能只作参考资料，商家开通那一步需要用它的 CLI 时再单独决定。

## Capabilities

### New Capabilities
- `billing/alipay-app-pay`: 支付宝 App 支付——服务端定价下单、验签通知、主动查单兜底、恰好一次入账、订单状态查询、Android 客户端支付流程、配置与密钥。

### Modified Capabilities
- `billing/topup`: 固定套餐改为服务端定价并提供；"立即到账"改为"验证付款后立即到账"，客户端上报的结果不能触发入账；幂等要求覆盖"通知与主动查单同时到达"。
- `deploy/aws-hosting`: 云端运行配置从开发计费模式改为生产计费模式；支付宝密钥属于必须放在密钥库的机密；生产计费模式下缺少支付宝配置时容器启动即失败。

## Impact

- **后端**：`backend/src/billing/`（新增 `alipay.service.ts`、订单对账任务、通知接口；重写 `billing.service.ts` 的下单逻辑；删除微信相关代码）、`purchase-order.entity.ts`、`credit-package.entity.ts` 种子；新增依赖 `alipay-sdk`；`backend/migrations/` 新增一份 SQL。
- **前端**：`frontend/lib/pages/billing/billing_page.dart`、`frontend/lib/services/api_service.dart`、`pubspec.yaml`（支付宝 Flutter 插件）、`android/app/src/main/AndroidManifest.xml`、`applicationId` 与发布签名配置。
- **部署**：`deploy/docker/entrypoint.js` 及其测试、`deploy/secrets.example.yaml`、`deploy/README.md`；云端需要执行一次建表/种子 SQL；支付宝的异步通知地址是 `https://mysecretary.curryxu.com/api/billing/alipay/notify`（已公网可达）。
- **费用**：支付宝按官方费率从每笔收款里扣手续费；不增加 AWS 费用。
- **风险**：个人账号能否开通 App 支付、需要的资质和审核时间由支付宝决定，工程上无法绕过；这一项是本变更的最大不确定性，见 design。
