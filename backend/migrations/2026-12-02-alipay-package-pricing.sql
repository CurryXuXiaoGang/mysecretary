-- 套餐改价：入门 ¥1 / 100 点、标准 ¥10 / 1200 点、高级 ¥25 / 3000 点、专业 ¥40 / 5000 点。
-- 在 2026-12-01-alipay-orders.sql 之后执行。可以重复执行；只改这 4 个套餐的名称、点数、价格和排序，
-- 不动你手动改过的 is_active（下架的套餐不会被重新上架）。已有的订单自己记着当时的金额和点数，不受影响。
-- 开发库用同样的两个文件（先 alipay-orders 再这个）；生产库用 deploy/admin-run-sql.sh 执行。
-- 这个文件永远是"最终价格表"：以后改价就改这里的数字，再重新执行一次，不要另建迁移文件
-- （否则有人重跑这个旧文件，价格会被改回去）。

BEGIN;

INSERT INTO credit_packages
  (code, name, credit_count, billing_type, validity_days, price_ios_cents, price_android_cents, ios_product_id, is_active, sort_order)
VALUES
  ('starter',      '入门包', 100,  2, NULL,  100,  100, NULL, true, 1),
  ('standard',     '标准包', 1200, 2, NULL, 1000, 1000, NULL, true, 2),
  ('premium',      '高级包', 3000, 2, NULL, 2500, 2500, NULL, true, 3),
  ('professional', '专业包', 5000, 2, NULL, 4000, 4000, NULL, true, 4)
ON CONFLICT (code) DO UPDATE SET
  name                = EXCLUDED.name,
  credit_count        = EXCLUDED.credit_count,
  price_ios_cents     = EXCLUDED.price_ios_cents,
  price_android_cents = EXCLUDED.price_android_cents,
  sort_order          = EXCLUDED.sort_order;

COMMIT;
