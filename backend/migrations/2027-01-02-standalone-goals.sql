-- standalone-goals: 给 tasks 表加两列。auto_split 记目标拆不拆（false 是不拆，空和 true 都算拆）；goal_id 记日级任务归到哪个目标。
-- goal_id 不建外键：目标删掉后它悬着，读的时候连不上就是没归，撤销把目标按原编号写回就又连上了。
-- 幂等：ADD COLUMN IF NOT EXISTS，可以重复执行。

ALTER TABLE tasks ADD COLUMN IF NOT EXISTS auto_split boolean NULL;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS goal_id bigint NULL;
