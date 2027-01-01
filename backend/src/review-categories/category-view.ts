import { createHash } from 'crypto';
import type { Task } from '../tasks/entities/task.entity';
import { bySize, goalRank, isGoal } from '../tasks/goal-levels';
import { linkedIds, sourceGoalId } from '../tasks/goal-links';
import { upperIdOf } from '../tasks/goal-tree';
import { splitOverduePrefix } from '../tasks/overdue-title';
import { VIEW_RANK, type Period } from '../tasks/review-period';
import type { ReviewLabel } from './entities/review-label.entity';
import { canonicalMajor, GROW_AT, GROWN_MAX, isBuiltIn, MAJORS, OTHER_SUBS_SENT, type Major } from './majors';

export interface CategoryItem {
  title: string;
  count: number;
  minutes: number;
  major: Major | null;
  sub: string | null;
  taskIds: string[];
  /** 算在几个目标里时是第一个；合在一行的几件目标不一样时不写 */
  goal: { goalId: string; title: string; guessed: boolean } | null;
  /** 这一行算在几个目标下面；没写目标时是 0 */
  goalCount: number;
  /** 这个名字历来打过勾的日级任务件数 */
  sameName: number;
}
export interface Totals { count: number; minutes: number }
export interface GoalGroup extends Totals { goalId: string; title: string; level: number; items: CategoryItem[] }
export interface MajorGroup extends Totals { major: Major | null; items: CategoryItem[] }
export interface CategoryView {
  period: string;
  total: Totals & { untimed: number };
  pending: number;
  /** 同时出现在几个目标下面的有几件：各目标加起来会比 total 多 */
  shared: number;
  /** 把现在待归类的都归完要几批 */
  estimatedPoints: number;
  goals: GoalGroup[];
  others: MajorGroup[];
  categories: MajorGroup[];
  subs: Record<Major, string[]>;
  /** 至少有一件打过勾的事的自定义大类 */
  majors: string[];
}

export type DoneTask = Pick<Task, 'id' | 'title' | 'parentId' | 'goalId' | 'goalIds' | 'droppedGoalIds' | 'periodStart' | 'originalDate' | 'startTime' | 'endTime' | 'estimatedDurationMin'>;
export type GoalRow = Pick<Task, 'id' | 'title' | 'level' | 'parentId' | 'goalIds' | 'status' | 'periodStart' | 'periodEnd'>;

/** 一件做完的事，算好了名字、时间、归属和还要不要问模型 */
export interface Entry {
  id: string;
  title: string;
  hash: string;
  date: string;
  minutes: number | null;
  sameName: number;
  label: ReviewLabel | undefined;
  /** 在哪几个目标下面显示，拆出来的那个在前；猜的只有一个 */
  goals: Array<{ row: GoalRow; guessed: boolean }>;
  /** 盖得住它日期、可以问模型的目标；任务已经算在目标里时为空 */
  options: GoalRow[];
  pending: boolean;
}

/** 一批最多几个名字、几个候选目标 */
const BATCH_NAMES = 40;
const BATCH_GOALS = 60;

/** 同名算一件事：去掉逾期前缀、压空白 */
export const nameOf = (title: string): string => splitOverduePrefix(title).title.replace(/\s+/g, ' ').trim();
export const hashOf = (name: string): string => createHash('sha256').update(name.toLowerCase()).digest('hex');

const minuteOfDay = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

// 写了时长用时长；没有就用起止时间的差，跨零点加一天；都没有返回空
function minutesOf({ estimatedDurationMin, startTime, endTime }: DoneTask): number | null {
  if (estimatedDurationMin != null && estimatedDurationMin > 0) return estimatedDurationMin;
  if (!startTime || !endTime) return null;
  const diff = minuteOfDay(endTime) - minuteOfDay(startTime);
  return diff < 0 ? diff + 24 * 60 : diff;
}

// 挂着的上级；取消了的也接着往上找，以前没按级别挂的 parent_id 照认
const upperOf = (goal: GoalRow, goals: Map<string, GoalRow>): string | null => upperIdOf(goal, goals) ?? goal.parentId;

// 这个目标和它的上级链里没取消的，近的在前。seen 防环
function chainOf(goals: Map<string, GoalRow>, id: string | null): GoalRow[] {
  const seen = new Set<string>();
  const chain: GoalRow[] = [];
  for (let row = goals.get(id as string); row && !seen.has(row.id); row = goals.get(upperOf(row, goals) as string)) {
    seen.add(row.id);
    if (row.status !== 3) chain.push(row);
  }
  return chain;
}

// 看哪一期显示哪一级：不超过这一级的里面最大的；都比它大就取最小的
function shownGoal(goals: GoalRow[], rank: number): GoalRow | undefined {
  const sorted = [...goals].sort(bySize);
  return sorted.find((goal) => goalRank(goal.level) <= rank)
    ?? sorted.find((goal) => goal.level === sorted[sorted.length - 1].level);
}

const covers = (goal: GoalRow, date: string) => goal.periodStart <= date && date <= goal.periodEnd;

/**
 * goalRows 是这个用户全部的目标（含取消的，沿链要用）；labels 是他全部的分类；sameName 按名字摘要记着历来的件数；
 * parents 记着不是目标的那些上级任务各自的上级
 */
export function entriesOf(
  tasks: DoneTask[], goalRows: GoalRow[], labels: ReviewLabel[], view: Period['view'], sameName: Map<string, number>,
  parents: Map<string, string | null> = new Map(),
): Entry[] {
  const goals = new Map(goalRows.filter((goal) => isGoal(goal.level)).map((goal) => [goal.id, goal]));
  const active = [...goals.values()].filter((goal) => goal.status !== 3);
  const byHash = new Map(labels.map((label) => [label.titleHash, label]));
  const rank = VIEW_RANK[view];
  // 问过它，或问过它上级的：从问过的目标拆出来的不用再问
  const askedAbout = (goal: GoalRow, asked: Set<string>) => {
    const seen = new Set<string>();
    for (let row: GoalRow | undefined = goal; row && !seen.has(row.id); row = goals.get(upperOf(row, goals) as string)) {
      if (asked.has(row.id)) return true;
      seen.add(row.id);
    }
    return false;
  };

  return tasks.map((task) => {
    const title = nameOf(task.title);
    const hash = hashOf(title);
    const date = task.originalDate ?? task.periodStart;
    const label = byHash.get(hash);
    // 每个归属各沿上级链取这一期要看的那一级，落到同一个目标的只留一个
    const source = sourceGoalId(task, goals, parents);
    const own = [...new Set([...(source ? [source] : []), ...linkedIds(task)]
      .flatMap((id) => shownGoal(chainOf(goals, id), rank) ?? []))];
    // 只给一个目标都没有的事猜（从取消了的目标拆出来的不猜）；用户从它身上去掉过的不再猜
    const dropped = new Set(task.droppedGoalIds);
    const options = own.length || source ? [] : active.filter((goal) => covers(goal, date) && !dropped.has(goal.id));

    const asked = new Set(label?.askedGoalIds);
    const rejected = new Set(label?.rejectedGoalIds);
    const guessed = new Set(options
      .filter((goal) => label?.goalIds.includes(goal.id) && !rejected.has(goal.id))
      .flatMap((goal) => chainOf(goals, goal.id)));
    const guess = shownGoal(active.filter((goal) => guessed.has(goal) && !rejected.has(goal.id)), rank);
    return {
      id: task.id,
      title,
      hash,
      date,
      minutes: minutesOf(task),
      sameName: sameName.get(hash) ?? 0,
      label,
      goals: own.length ? own.map((row) => ({ row, guessed: false })) : guess ? [{ row: guess, guessed: true }] : [],
      options,
      pending: !label || (!guess && options.some((goal) => !askedAbout(goal, asked))),
    };
  });
}

export interface Batch {
  /** 交给模型的目标，大的在前 */
  goals: GoalRow[];
  /** offered 是这次给它选的，covering 是盖得住它的全部（都记作问过） */
  names: Array<{ hash: string; title: string; offered: GoalRow[]; covering: GoalRow[] }>;
}

/** 现在待归类的分成几批：一批最多 40 个名字，候选目标合起来不超过 60 个（至少放一个名字） */
export function planBatches(entries: Entry[]): Batch[] {
  const names = new Map<string, { title: string; covering: Set<GoalRow> }>();
  for (const { hash, title, options } of entries) {
    const name = names.get(hash) ?? { title, covering: new Set<GoalRow>() };
    for (const goal of options) name.covering.add(goal);
    names.set(hash, name);
  }

  const batches: Batch[] = [];
  let union = new Set<GoalRow>();
  for (const hash of new Set(entries.filter((entry) => entry.pending).map((entry) => entry.hash))) {
    const { title, covering } = names.get(hash)!;
    const offered = [...covering].sort(bySize).slice(0, BATCH_GOALS);
    let batch = batches[batches.length - 1];
    if (!batch || batch.names.length === BATCH_NAMES || new Set([...union, ...offered]).size > BATCH_GOALS) {
      batches.push((batch = { goals: [], names: [] }));
      union = new Set();
    }
    for (const goal of offered) union.add(goal);
    batch.names.push({ hash, title, offered, covering: [...covering] });
    batch.goals = [...new Set([...batch.goals, ...offered])].sort(bySize);
  }
  return batches;
}

// 同名合一行。猜的和不是猜的分开：点「对」只能带上猜的那几件
function itemsOf(entries: Entry[]): CategoryItem[] {
  const rows = new Map<string, CategoryItem>();
  // 每行的几件算在的目标全一样才写目标
  const goalsOfRow = new Map<string, string>();
  for (const { id, title, hash, minutes, sameName, label, goals } of entries) {
    const first = goals[0];
    const key = first?.guessed ? `${hash}:${first.row.id}` : hash;
    const ids = goals.map(({ row }) => row.id).join();
    const goal = first ? { goalId: first.row.id, title: first.row.title, guessed: first.guessed } : null;
    const row = rows.get(key);
    if (row) {
      row.count++;
      row.minutes += minutes ?? 0;
      row.taskIds.push(id);
      if (goalsOfRow.get(key) !== ids) {
        row.goal = null;
        row.goalCount = 0;
      }
    } else {
      goalsOfRow.set(key, ids);
      rows.set(key, { title, count: 1, minutes: minutes ?? 0, major: label?.major ?? null, sub: label?.sub ?? null, taskIds: [id], goal, goalCount: goals.length, sameName });
    }
  }
  return [...rows.values()];
}

const totalsOf = (entries: Entry[]): Totals => ({
  count: entries.length,
  minutes: entries.reduce((sum, entry) => sum + (entry.minutes ?? 0), 0),
});

const byTime = (a: Totals, b: Totals) => b.minutes - a.minutes || b.count - a.count;

// 同一个小类的排在一起：小类按合计时间排，没有小类的在最后
function clusterBySub(items: CategoryItem[]): CategoryItem[] {
  const clusters = new Map<string | null, CategoryItem[]>();
  for (const item of [...items].sort(byTime)) clusters.set(item.sub, [...(clusters.get(item.sub) ?? []), item]);
  const sum = (list: CategoryItem[]) => list.reduce((all, i) => ({ count: all.count + i.count, minutes: all.minutes + i.minutes }), { count: 0, minutes: 0 });
  return [...clusters]
    .sort(([a, x], [b, y]) => Number(a === null) - Number(b === null) || byTime(sum(x), sum(y)))
    .flatMap(([, list]) => list);
}

// 排列：自带的（不含其他）、自定义的、其他、还没归类；空的不给
function majorGroups(entries: Entry[], majors: string[], order: (items: CategoryItem[]) => CategoryItem[]): MajorGroup[] {
  return [...MAJORS.filter((major) => major !== 'other'), ...majors, 'other', null].flatMap((major) => {
    const own = entries.filter((entry) => (entry.label?.major ?? null) === major);
    return own.length ? [{ major, ...totalsOf(own), items: order(itemsOf(own)) }] : [];
  });
}

/** 每个大类已经有的小类。用 Map 攒：大类名是用户写的，可能叫 constructor */
export function subsOf(labels: ReviewLabel[]): Record<Major, string[]> {
  const subs = new Map<Major, Set<string>>();
  for (const { major, sub } of labels) {
    if (sub) subs.set(major, (subs.get(major) ?? new Set()).add(sub));
  }
  return Object.fromEntries([...subs].map(([major, list]) => [major, [...list].sort()]));
}

// 「其他」下模型分的各个小类打过勾几件。用户自己放进来的不算
function otherSubCounts(labels: ReviewLabel[], sameName: Map<string, number>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { major, sub, titleHash, byUser } of labels) {
    if (major === 'other' && sub && !byUser) counts.set(sub, (counts.get(sub) ?? 0) + (sameName.get(titleHash) ?? 0));
  }
  return counts;
}

/** 给模型的已有小类：「其他」下的只带用得最多的 30 个 */
export function subsForModel(labels: ReviewLabel[], sameName: Map<string, number>): Record<Major, string[]> {
  const subs = subsOf(labels);
  if (subs.other) {
    const counts = otherSubCounts(labels, sameName);
    subs.other = [...subs.other].sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0)).slice(0, OTHER_SUBS_SENT);
  }
  return subs;
}

/** 打过勾的事里用到的自定义大类 */
export const customMajorsOf = (labels: ReviewLabel[], sameName: Map<string, number>): string[] =>
  [...new Set(labels.filter((label) => !isBuiltIn(label.major) && sameName.has(label.titleHash)).map((label) => label.major))].sort();

/** 「其他」下要换大类的一个小类 */
export interface Growth {
  sub: string;
  major: Major;
  grown: boolean;
}

/** 哪些小类攒够了。和自带的同义的并到自带的；已经有的大类直接并进去；新长出来的最多 5 个，件数多的先 */
export function growthsOf(labels: ReviewLabel[], sameName: Map<string, number>): Growth[] {
  const counts = otherSubCounts(labels, sameName);
  const grown = new Set(labels.filter((label) => label.grown).map((label) => label.major));
  const custom = new Set(customMajorsOf(labels, sameName));
  return [...counts]
    .filter(([, count]) => count >= GROW_AT)
    .sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
    .flatMap(([sub]): Growth[] => {
      const major = canonicalMajor(sub);
      // 叫「其他」的小类留在原处
      if (major === 'other') return [];
      if (isBuiltIn(major)) return [{ sub, major, grown: false }];
      if (grown.has(major)) return [{ sub, major, grown: true }];
      if (custom.has(major)) return [{ sub, major, grown: false }];
      if (grown.size >= GROWN_MAX) return [];
      grown.add(major);
      return [{ sub, major, grown: true }];
    });
}

export function viewOf(period: string, entries: Entry[], labels: ReviewLabel[], majors: string[]): CategoryView {
  const byGoal = new Map<GoalRow, Entry[]>();
  for (const entry of entries) {
    for (const { row } of entry.goals) byGoal.set(row, [...(byGoal.get(row) ?? []), entry]);
  }
  const goals = [...byGoal]
    .map(([row, own]) => ({ goalId: row.id, title: row.title, level: row.level, ...totalsOf(own), items: itemsOf(own).sort(byTime) }))
    .sort((a, b) => goalRank(b.level) - goalRank(a.level) || byTime(a, b));
  return {
    period,
    total: { ...totalsOf(entries), untimed: entries.filter((entry) => entry.minutes === null).length },
    pending: entries.filter((entry) => entry.pending).length,
    shared: entries.filter((entry) => entry.goals.length > 1).length,
    estimatedPoints: planBatches(entries).length,
    goals,
    others: majorGroups(entries.filter((entry) => entry.goals.length === 0), majors, (items) => items.sort(byTime)),
    categories: majorGroups(entries, majors, clusterBySub),
    subs: subsOf(labels),
    majors,
  };
}
