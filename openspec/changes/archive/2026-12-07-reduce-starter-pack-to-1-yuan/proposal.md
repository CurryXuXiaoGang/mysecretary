## Why

入门包现在是 ¥5 / 500 点，产品决定把它改成 ¥1 / 100 点。单价不变（都是 0.01 元/点），变的是最低付款额：用户最少只要付 ¥1 就能充值。套餐的价格和点数全部来自服务端的 `credit_packages` 表，所以这次改动主要是数据，加上规格、手册和测试里写着旧数字的地方。

## What Changes

- 入门包（`starter`）从 500 点 / ¥5 改成 100 点 / ¥1；名称"入门包"、排序、上下架状态不变。Android 价格和 iOS 价格两列都改成 100 分（iOS 没有配置内购商品，这一列实际不生效，只为保持一致）。
- 直接修改现有迁移 `backend/migrations/2026-12-02-alipay-package-pricing.sql`（它本来就是"4 个套餐的最终点数和价格"，可重复执行），并在生产库重新执行一次，不新建迁移文件。
- 主规格 `billing/topup` 里的套餐表改为 Starter（100 点数 / ¥1）。
- 主规格 `billing/order-refund` 里"入门包 500 点"的示例改成 100 点（场景结论不变）。
- 运维手册 `backend/SETUP.md` 里"入门 ¥5 / 500 点"改成"入门 ¥1 / 100 点"。
- 后端和前端里按真实套餐目录写的测试、夹具和断言，同步改成 100 点 / ¥1。

没有 **BREAKING** 变更：接口、表结构、客户端行为都不变。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `billing/topup`：四种固定套餐里 Starter 的点数和价格由 500 点数 / ¥5 改为 100 点数 / ¥1。
- `billing/order-refund`：消耗顺序场景里的示例订单"入门包 500 点"改为"入门包 100 点"，判定结论不变。

## 不做什么

- 不改标准包、高级包、专业包的点数和价格。
- 不改后端业务代码、前端代码，不发后端新版本，不重新打包 APK（客户端显示的是服务端返回的内容）。
- 不改用户协议和隐私政策（条款只写"充值价格以本软件内实时公示为准"），所以不升法律版本，用户不会被要求重新同意。
- 不动 `openspec/changes/archive/` 里的历史记录。
- 不改历史订单：已付款订单、已退款订单、改价时尚未付款的订单，都按订单当时记下的金额和点数处理。
- 不改与套餐无关的纯格式化类测试（例如 `centsToYuanString(500)` 得到 `"5.00"`）。
- 不新建迁移文件，也不调整 `docs/`、`deploy/README.md` 里"先执行哪两个迁移"的清单。

## Impact

- **数据库**：生产库和开发库的 `credit_packages` 表里 `starter` 一行（`credit_count`、`price_android_cents`、`price_ios_cents`）。
- **迁移脚本**：`backend/migrations/2026-12-02-alipay-package-pricing.sql`。
- **规格**：`openspec/specs/billing/topup/spec.md`、`openspec/specs/billing/order-refund/spec.md`（归档时由本变更的增量规格同步）。
- **手册**：`backend/SETUP.md`。
- **测试**：后端 `alipay-package-pricing.migration.spec.ts`、`alipay/testing/orders-fixture.ts`、`alipay/alipay-orders.create.spec.ts`、`alipay/billing.http.spec.ts`；`order-refund.*.spec.ts`、`refund-eligibility.spec.ts`、`users/account-purge.service.spec.ts` 里的 500 点 / ¥5 是各自构造的任意订单，不引用 starter 套餐，保持不动；前端 `test/support/billing_fakes.dart`、`test/billing_page_test.dart`、`test/billing_records_test.dart`。
- **上线**：只需要在生产库执行一次迁移，由你明确同意后进行；不需要发版或重新打包。
