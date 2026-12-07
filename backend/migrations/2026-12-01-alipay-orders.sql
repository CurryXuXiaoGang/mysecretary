-- add-alipay-app-pay：支付宝 App 支付
-- 只放宽和新增，不删除任何旧列或旧数据；回滚时旧代码忽略新列即可，所以可以先于发版执行。
-- 可以重复执行：每一步都先判断是否已经做过，套餐种子遇到已有的 code 就跳过（不覆盖你手动改过的）。
-- production 的 synchronize 是关闭的，需要手工执行（deploy/admin-run-sql.sh）；开发环境由 TypeORM 自动同步。

BEGIN;

-- 自定义金额的订单没有套餐
ALTER TABLE purchase_orders ALTER COLUMN package_id DROP NOT NULL;

-- 渠道：已有的订单都来自 Apple IAP（微信支付从来没有真正实现过）
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS channel    varchar(16) NOT NULL DEFAULT 'apple_iap';
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS trade_no   varchar(64);
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS paid_at    timestamptz;
ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS expires_at timestamptz;

-- 支付宝交易号唯一；允许多个空值（还没付款的订单没有交易号）
CREATE UNIQUE INDEX IF NOT EXISTS uq_purchase_orders_trade_no ON purchase_orders (trade_no);

-- 每个订单最多一条购买流水：入账逻辑已经保证恰好一次，这是数据库层面的第二道保险
CREATE UNIQUE INDEX IF NOT EXISTS uq_credit_tx_purchase_order
  ON credit_transactions (related_order_id) WHERE reason = 'purchase';

-- 4 个固定套餐（billing_type=2 是单次购买；价格是人民币分；iOS 价格暂时与 Android 相同，不会被用到）
INSERT INTO credit_packages
  (code, name, credit_count, billing_type, validity_days, price_ios_cents, price_android_cents, ios_product_id, is_active, sort_order)
VALUES
  ('starter',      '入门包', 100,  2, NULL,  100,  100, NULL, true, 1),
  ('standard',     '标准包', 600,  2, NULL,  500,  500, NULL, true, 2),
  ('premium',      '高级包', 1500, 2, NULL, 1000, 1000, NULL, true, 3),
  ('professional', '专业包', 4000, 2, NULL, 2000, 2000, NULL, true, 4)
ON CONFLICT (code) DO NOTHING;

COMMIT;
