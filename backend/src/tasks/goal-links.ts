// 一条日级任务算在哪些目标里：上级链里最近的那个目标（拆出来的），加上 goalIds 和旧列 goalId（归过来的）。
// 目标删了编号会悬着：读的时候滤掉，写的时候原样留着，撤销删目标后自己又连上
import { EntityManager, In } from 'typeorm';
import { Task } from './entities/task.entity';
import { isGoal } from './goal-levels';

export const MAX_GOALS_PER_TASK = 10;

type Linked = Partial<Pick<Task, 'goalIds' | 'goalId'>>;
type Child = Pick<Task, 'parentId'>;

/** 归过来的那些编号，含发版时旧版本只写在 goalId 里的；不保证目标还在 */
export const linkedIds = ({ goalIds, goalId }: Linked): string[] =>
  [...new Set([...(goalIds ?? []), ...(goalId ? [goalId] : [])].map(String))];

/** 从哪个目标拆出来的：顺着上级往上第一个目标。parents 记着不是目标的那些上级各自的上级。seen 防环 */
export function sourceGoalId(task: Child, goals: { has(id: string): boolean }, parents: Map<string, string | null>): string | null {
  const seen = new Set<string>();
  for (let id = task.parentId; id && !seen.has(id); id = parents.get(id) ?? null) {
    if (goals.has(id)) return id;
    seen.add(id);
  }
  return null;
}

export interface CountedGoals {
  source: Task | null;
  linked: Task[];
}

/** 这个用户的这些上级任务各自的上级，一层层查到目标或没有上级为止 */
export async function parentsOf(
  manager: EntityManager, userId: string, ids: string[], goals: { has(id: string): boolean },
): Promise<Map<string, string | null>> {
  const parents = new Map<string, string | null>();
  for (let wanted = ids; wanted.length > 0;) {
    const missing = [...new Set(wanted)].filter((id) => !goals.has(id) && !parents.has(id));
    if (missing.length === 0) break;
    const rows = await manager.getRepository(Task).find({ select: { id: true, parentId: true }, where: { userId, id: In(missing) } });
    for (const row of rows) parents.set(String(row.id), row.parentId ? String(row.parentId) : null);
    wanted = rows.flatMap((row) => (row.parentId ? [String(row.parentId)] : []));
  }
  return parents;
}

/** 这些任务各算在哪些目标里。只认这个用户自己的目标和任务 */
export async function countedGoals(
  manager: EntityManager, userId: string, tasks: Array<Child & Linked & Pick<Task, 'id'>>,
): Promise<Map<string, CountedGoals>> {
  const repo = manager.getRepository(Task);
  const rows = new Map<string, Task>();
  let wanted = tasks.flatMap((task) => [...linkedIds(task), ...(task.parentId ? [String(task.parentId)] : [])]);
  while (wanted.length > 0) {
    const ids = [...new Set(wanted)].filter((id) => !rows.has(id));
    const found = ids.length > 0 ? await repo.find({ where: { userId, id: In(ids) } }) : [];
    for (const row of found) rows.set(String(row.id), row);
    // 上级是任务的接着往上找
    wanted = found.filter((row) => !isGoal(row.level) && row.parentId).map((row) => String(row.parentId));
  }
  const goals = new Map([...rows].filter(([, row]) => isGoal(row.level)));
  const parents = new Map([...rows].map(([id, row]) => [id, row.parentId ? String(row.parentId) : null]));
  return new Map(tasks.map((task) => {
    const source = sourceGoalId(task, goals, parents);
    return [String(task.id), {
      source: source ? goals.get(source)! : null,
      linked: linkedIds(task).filter((id) => id !== source && goals.has(id)).map((id) => goals.get(id)!),
    }];
  }));
}
