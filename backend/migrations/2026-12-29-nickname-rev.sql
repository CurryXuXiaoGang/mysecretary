-- 昵称和 curryxu.com 账号共用：记下这份昵称副本对应账号的第几次修改。可重复执行。
ALTER TABLE users ADD COLUMN IF NOT EXISTS nickname_rev integer NOT NULL DEFAULT 0;
