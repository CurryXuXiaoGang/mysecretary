import type { Task } from './entities/task.entity';

/** 目标的层级，从大到小：年、季、月、周。季是后加的，编号 5，所以编号顺序不等于大小顺序 */
export const GOAL_LEVELS = [1, 5, 2, 3];

export const isGoal = (level: number): boolean => GOAL_LEVELS.includes(level);

/** 年 4、季 3、月 2、周 1，其他 0 */
export const goalRank = (level: number): number => (isGoal(level) ? GOAL_LEVELS.length - GOAL_LEVELS.indexOf(level) : 0);

/** 大的排前面；同样大的保持原来的顺序 */
export const bySize = (a: { level: number }, b: { level: number }): number => goalRank(b.level) - goalRank(a.level);

/** 没记过的是上线前就有的目标，算拆 */
export const isSplit = (task: Pick<Task, 'autoSplit'>): boolean => task.autoSplit !== false;
