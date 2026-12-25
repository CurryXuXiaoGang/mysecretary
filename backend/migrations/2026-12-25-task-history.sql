-- task-history: 给 tasks 表加三列，记录初定日期、延期次数和完成时间。
-- 幂等：ADD COLUMN IF NOT EXISTS，可以重复执行；已有的任务不回填。

ALTER TABLE tasks ADD COLUMN IF NOT EXISTS original_date  date        NULL;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS postpone_count smallint    NOT NULL DEFAULT 0;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS completed_at   timestamptz NULL;
