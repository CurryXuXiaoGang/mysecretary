-- multi-goal-links: 一条日级任务可以算在几个目标里。goal_ids 是归过去的目标；dropped_goal_ids 是从它拆出来、后来被用户去掉了的目标，只给夜间排期用。
-- 只加列和回填：goal_id 这一版保留，发版时还在跑的旧容器照常读写它，读的时候并上、写的时候写成 goal_ids 第一个，下一次再删。
-- 幂等：ADD COLUMN IF NOT EXISTS，回填只填还空着的，可以重复执行。

ALTER TABLE tasks ADD COLUMN IF NOT EXISTS goal_ids bigint[] NOT NULL DEFAULT '{}';
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS dropped_goal_ids bigint[] NOT NULL DEFAULT '{}';
UPDATE tasks SET goal_ids = ARRAY[goal_id] WHERE goal_id IS NOT NULL AND goal_ids = '{}';
