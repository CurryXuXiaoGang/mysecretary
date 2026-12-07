## 1. 迁移脚本和迁移测试

- [x] 1.1 修改 `backend/migrations/2026-12-02-alipay-package-pricing.sql`：starter 一行改为 `100, ..., 100, 100`（点数、iOS 价格、Android 价格都是 100），头部注释里的价格改为"入门 ¥1 / 100 点"，并补一句"以后改价就改这个文件，再重新执行"。验证：打开文件，starter 三个数字都是 100，其余三行的值与改动前完全一致，文件里不再出现"入门 ¥5 / 500 点"
- [x] 1.2 修改 `backend/src/billing/alipay-package-pricing.migration.spec.ts`：`NEW` 里的 starter 改为 `credit_count: 100, price_android_cents: 100, price_ios_cents: 100`；新增一个用例：先写入"生产库现在的样子"（starter 为 500 点 / 500 / 500，其余三个为最终值），执行迁移后，starter 变成 100 点 / ¥1，其余三行保持不变。保留"老订单 500 分 / 600 点不被改动"那条用例。验证：用 node 24 运行该测试文件，全部通过且没有被跳过（需要测试数据库）

## 2. 后端测试夹具和断言

- [x] 2.1 修改 `backend/src/billing/alipay/testing/orders-fixture.ts`：starter 改为 `creditCount: 100, price: 100`。验证：此后依赖该夹具的测试里凡是取自 starter 的金额和点数都以 100 为准
- [x] 2.2 修改 `alipay/alipay-orders.create.spec.ts` 里按套餐逐个下单的表格：starter 一行改为 `['starter', 100, 100, '1.00']`。验证：该文件测试通过
- [x] 2.3 修改 `alipay/billing.http.spec.ts`：支付通知表格里 starter 一行改为 `'1.00'`、100 点；套餐列表断言里 starter 改为 `points: 100, priceCents: 100`。验证：该文件测试通过
- [x] 2.4 确认其余后端测试不依赖夹具里的 starter：`alipay/order-refund.http.spec.ts`、`alipay/order-refund.service.spec.ts`、`alipay/refund-eligibility.spec.ts`、`users/account-purge.service.spec.ts` 里的 500 点 / ¥5 / `'5.00'` 都是各自构造的任意订单（`paid(500, 500)`、`order('1', 500, ...)`、`insertOrder`），没有引用 starter 套餐，按设计决策 3 保持不动；纯格式化测试（`alipay.service.spec.ts` 里 `centsToYuanString(500)`）同样不动。验证：这几个文件里 grep 不到 `starter`，node 24 下运行完整后端测试全部通过
- [x] 2.5 对断言做反向检查：把夹具里的 starter 临时改回 500 点 / 500 分，验证 `alipay-orders.create.spec.ts` 和 `billing.http.spec.ts` 里依赖 starter 的三条断言会失败；再改回 100 并验证这两个文件全部通过

## 3. 前端测试

- [x] 3.1 修改 `frontend/test/support/billing_fakes.dart`：入门包改为 `points: 100, priceCents: 100`。验证：文件里 starter 一行为 100 / 100，其余三行不变
- [x] 3.2 修改 `frontend/test/billing_page_test.dart`（约第 87–91 行）：入门包的断言从 `'500 点'`、`'¥5'` 改为 `'100 点'`、`'¥1'`。验证：该测试文件通过，且 `find.text('¥1')` 只匹配到一个控件
- [x] 3.3 修改 `frontend/test/billing_records_test.dart`（约第 62、63、219 行）：名为"入门包"的记录改为 `cents: 100, points: 100`，相关断言同步。验证：该测试文件通过
- [x] 3.4 运行前端完整测试，验证全部通过（实际：108 个用例全部通过；另把假数据里的入门包临时改回 500，验证 `billing_page_test.dart` 的新断言会失败，改回 100 后恢复通过）

## 4. 手册、规格和残留检查

- [x] 4.1 修改 `backend/SETUP.md` 第 91 行附近：入门 ¥5 / 500 点 改为 入门 ¥1 / 100 点。验证：`grep -n "¥5 / 500" backend/SETUP.md` 没有结果
- [x] 4.2 校验增量规格：运行 `openspec validate reduce-starter-pack-to-1-yuan --strict`（node 24），验证通过。主规格 `openspec/specs/billing/topup`、`order-refund` 不在这里手改，归档时由增量规格同步
- [x] 4.3 全仓库扫描残留（排除 `openspec/changes/archive/`、`node_modules`、构建产物）：搜索 `入门包`、`starter`、`500 点`、`¥5`、`5.00`，逐条确认要么已改，要么是刻意保留的（格式化测试、老订单快照测试、订单历史说明）。验证：没有意外残留，`README.md` 和 `docs/` 里没有需要改的价格数字

- [x] 4.4 （你在实施中追加）修正 `backend/SETUP.md` 第 39 行"不会覆盖你手动改过的套餐"的不准确说法：`2026-12-02-alipay-package-pricing.sql` 每次都会覆盖 4 个套餐的名称、点数、价格和排序，只保留 `is_active`。验证：该行改后写明了覆盖范围和"改价就改这个文件再重新执行"，`grep -rn "不会覆盖你手动改过的套餐" backend/SETUP.md docs deploy` 没有结果

## 5. 本地验证

- [x] 5.1 本机有开发库时：执行改后的迁移，查询 `credit_packages`，验证 starter 为 100 点 / 100 / 100，其余三行不变；再执行一次，验证结果相同（可重复执行）。本机没有开发库时，以 1.2 的迁移测试为准，并在这里注明（实际：本机开发库 `mysecretary` 的套餐表原本是空的，执行两次后都是 4 行、starter 为 100 / 100 / 100；"其余三行不变"由 1.2 的迁移测试覆盖）

## 6. 上线到生产库（每一步都需要你在执行当时明确同意）

- [x] 6.1 先查现状：把 `SELECT code, name, credit_count, price_android_cents, price_ios_cents, is_active, sort_order FROM credit_packages ORDER BY sort_order;` 写成临时文件，用 `deploy/admin-run-sql.sh` 执行。验证：输出 4 行，starter 为 500 / 500 / 500，其余三行与迁移文件一致；有出入先停下来问你
- [x] 6.2 执行 `deploy/admin-run-sql.sh backend/migrations/2026-12-02-alipay-package-pricing.sql`。验证：输出里 `BEGIN`、`INSERT 0 4`、`COMMIT` 依次出现，没有报错（实际：2026-12-07 19:27 执行，执行器把 `INSERT 0 4` 显示为 `INSERT 4`，其余一致，无报错）
- [x] 6.3 再执行 6.1 的查询。验证：只有 starter 变为 100 / 100 / 100，其他三行和 `is_active`、`sort_order` 都没变
- [x] 6.4 在手机上打开"我的 → 充值"，验证入门包显示"100 点 / ¥1"，其余三档不变。不需要重新打包 APK，也不需要后端发版（你已在手机上确认）
- [x] 6.5 可选：用第二个支付宝账号付一笔 ¥1 的入门包，验证到账 100 点、记录页出现该订单，再申请退款，验证余额回到付款前、流水一正一负相抵

## 7. 收尾

- [x] 7.1 全部完成后归档本变更（`/opsx:archive`），验证 `openspec/specs/billing/topup/spec.md` 里 Starter 为 100 点数 / ¥1，`order-refund/spec.md` 的示例为入门包 100 点
