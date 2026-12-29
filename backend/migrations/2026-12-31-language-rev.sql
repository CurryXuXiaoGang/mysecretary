-- 界面语言和 curryxu.com 账号共用：记下这份语言副本对应账号的第几次修改，0 是没选过。可重复执行。
ALTER TABLE users ADD COLUMN IF NOT EXISTS language_rev integer NOT NULL DEFAULT 0;
