-- 账号移到独立的登录服务。可重复执行。身份字段留到切换稳定后的下一个迁移再删。
BEGIN;
-- 只在第一次加列时把已有账号记为「基础设置已完成」，重跑不会把后来的新账号也记上
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = current_schema() AND table_name = 'users' AND column_name = 'onboarded_at') THEN
    ALTER TABLE users ADD COLUMN onboarded_at timestamptz;
    UPDATE users SET onboarded_at = created_at;
  END IF;
END $$;
-- 测试账户改用编号 0、由请求头进入。旧的那一行停用保留（它名下可能有订单记录），个人数据由每天 04:00 的补扫清掉
UPDATE users SET is_test = false, status = 2, updated_at = now() WHERE is_test = true AND id <> 0;
COMMIT;
