-- users.language：界面、助手和邮件使用的语言（zh / en）。老账号落在默认值 zh。
-- 只加列，带默认值；可以重复执行。
BEGIN;

ALTER TABLE users ADD COLUMN IF NOT EXISTS language varchar(5) NOT NULL DEFAULT 'zh';

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_users_language') THEN
    ALTER TABLE users ADD CONSTRAINT chk_users_language CHECK (language IN ('zh', 'en'));
  END IF;
END $$;

COMMIT;
