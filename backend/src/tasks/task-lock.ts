import type { EntityManager } from 'typeorm';

/**
 * 每个用户一把锁，事务结束才放。照计划排、撤销、改任务、删任务都是先读再改，同时来会各改各的
 * （同一天排出两次练习，撤销时退错）或者互相卡死，所以一个一个来：事务一开头就拿，拿到以后再读
 */
export async function lockPlans(manager: EntityManager, userId: string): Promise<void> {
  await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`plan:${userId}`]);
}

/** 打勾不走上面那把锁，所以接着把要先读再改的行（没做完的目标和练习）逐行锁住：不然刚打的勾会跟着换掉、删掉的那条没了 */
export async function lockPlanRows(manager: EntityManager, userId: string): Promise<void> {
  await manager.query(
    'SELECT 1 FROM tasks WHERE user_id = $1 AND status = 1 AND (plan_schedule IS NOT NULL OR plan_practice IS NOT NULL) FOR UPDATE',
    [userId],
  );
}
