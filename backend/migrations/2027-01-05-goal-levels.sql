-- goal-levels: 目标可以算在一个更大的目标里，记在它自己的 goal_ids 上（最多一个）。
-- 以前模型建目标时可能用 parent_id 指着更大的目标：改成同一种关系，删上级就不会连带删它。只认同一用户、级别确实更大的。
-- 幂等：改过的行 parent_id 已经是空，再执行匹配不到。级别：1=年 5=季 2=月 3=周。
UPDATE tasks c SET goal_ids = ARRAY[p.id], parent_id = NULL
FROM tasks p
WHERE c.parent_id = p.id AND c.user_id = p.user_id
  AND (CASE c.level WHEN 5 THEN 3 WHEN 2 THEN 2 WHEN 3 THEN 1 END)
    < (CASE p.level WHEN 1 THEN 4 WHEN 5 THEN 3 WHEN 2 THEN 2 END);
