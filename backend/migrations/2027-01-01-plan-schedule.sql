-- plan-schedule: 给 tasks 表加一列，照计划排的目标上记着说好哪几天几点、排到了哪天。
-- 幂等：ADD COLUMN IF NOT EXISTS，可以重复执行。

ALTER TABLE tasks ADD COLUMN IF NOT EXISTS plan_schedule jsonb NULL;
