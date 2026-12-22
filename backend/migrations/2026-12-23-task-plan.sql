-- task-plan: 给 tasks 表加四列记录绑定的拆解方案。
-- 幂等：ADD COLUMN IF NOT EXISTS，可以重复执行。

ALTER TABLE tasks ADD COLUMN IF NOT EXISTS plan_id          varchar(40) NULL;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS plan_start_stage smallint    NULL;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS plan_started_on  date        NULL;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS plan_practice    varchar(40) NULL;
