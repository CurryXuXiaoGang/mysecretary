-- 账号记录选中的预置头像编号，手机和网页同步；NULL 表示没选过。可重复执行
BEGIN;
ALTER TABLE users ADD COLUMN IF NOT EXISTS assistant_avatar varchar(32);
ALTER TABLE users ADD COLUMN IF NOT EXISTS user_avatar varchar(32);
COMMIT;
