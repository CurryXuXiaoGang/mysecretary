-- users.is_test：测试账户标记。全库至多一行为真，由部分唯一索引保证。
-- 只加列和索引，可以重复执行。
BEGIN;

ALTER TABLE users ADD COLUMN IF NOT EXISTS is_test boolean NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS uq_users_single_test_account ON users (is_test) WHERE is_test;

COMMIT;
