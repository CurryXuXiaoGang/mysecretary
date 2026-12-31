// 别的模块要在自己的事务里动市场数据时用这里的函数，不用注入市场服务
import type { EntityManager } from 'typeorm';
import type { RecipePackage } from '../recipes/recipe-package';
import { retireRecipe } from './recipe-retire';

/** 作者删掉原件：市场里下架（装过的照常用），等审核的一起撤掉 */
export async function delistBySource(manager: EntityManager, userId: string, sourceId: string): Promise<void> {
  await manager.query(
    `UPDATE market_plugins
        SET state = CASE WHEN state = 'listed' THEN 'delisted' ELSE state END,
            pending_package = NULL, pending_author_name = NULL, submitted_at = NULL
      WHERE author_id = $1 AND source_id = $2`,
    [userId, sourceId],
  );
}

/**
 * 作者注销：scope 是「哪些账号」的子查询。没人装着、任务里也没记着的整行删掉；
 * 有人用着的停用，去掉作者的编号、名字和写的话。注销者自己的安装行调用前已经删掉了
 */
export async function purgeMarketAuthors(em: EntityManager, scope: string, params: unknown[]): Promise<number> {
  const rows: Array<{ id: string; kind: string; package: unknown; used: boolean }> = await em.query(
    `SELECT m.id, m.kind, m.package,
            (EXISTS (SELECT 1 FROM plugin_installations i WHERE i.plugin_id = m.id)
             OR EXISTS (SELECT 1 FROM tasks t WHERE t.plan_id = m.id)) AS used
       FROM market_plugins m WHERE m.author_id IN (${scope})`,
    params,
  );
  for (const row of rows) {
    if (!row.used || !row.package) {
      await em.query('DELETE FROM market_reports WHERE market_id = $1', [row.id]);
      await em.query('DELETE FROM market_plugins WHERE id = $1', [row.id]);
      continue;
    }
    // 第三方类的包里有什么这里不知道，整个去掉，装过的人看到一个空插件
    const left = row.kind === 'recipe' ? JSON.stringify(retireRecipe(row.package as RecipePackage)) : null;
    await em.query(
      `UPDATE market_plugins
          SET state = 'blocked', package = $2, author_id = NULL, author_name = NULL, source_id = '', block_reason = NULL,
              pending_package = NULL, pending_author_name = NULL, submitted_at = NULL, reject_reason = NULL
        WHERE id = $1`,
      [row.id, left],
    );
  }
  return rows.length;
}
