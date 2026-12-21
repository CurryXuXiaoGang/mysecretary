-- users.assistant_name：用户给秘书起的名字；为空表示使用默认名（中文「小白」，英文 Xiaobai）。
-- 只加列，可以重复执行。
BEGIN;

ALTER TABLE users ADD COLUMN IF NOT EXISTS assistant_name varchar(64);

COMMIT;
