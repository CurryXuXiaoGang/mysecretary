import { describe, expect, it } from 'vitest';
import { buildGoalTree, upperIdOf, type TreeSource } from './goal-tree';
import { requirePeriod } from './review-period';

const TODAY = '2027-01-10';
let seq = 0;
const goal = (level: number, periodStart: string, periodEnd: string, over: Partial<TreeSource> = {}): TreeSource => ({
  id: String(++seq), title: `目标${seq}`, level, periodStart, periodEnd, status: 1, outcomeNote: null, autoSplit: false, parentId: null, goalIds: [], ...over,
});
const under = (upper: TreeSource) => ({ goalIds: [upper.id] });
const tree = (goals: TreeSource[], key: string, focus?: string) => buildGoalTree(goals, requirePeriod(key), TODAY, new Map(), focus);

const year = goal(1, '2027-01-01', '2027-12-31', { title: '身体变好' });
const q1 = goal(5, '2027-01-01', '2027-03-31', { title: '减重 4 公斤', ...under(year) });
const q2 = goal(5, '2027-04-01', '2027-06-30', { title: '跑完半马', status: 2, ...under(year) });
const loneQ = goal(5, '2027-01-01', '2027-03-31', { title: '考下驾照' });
const m1 = goal(2, '2027-01-01', '2027-01-31', under(q1));
const skip = goal(2, '2027-02-01', '2027-02-28', under(year));
const skipWeek = goal(3, '2027-01-11', '2027-01-17', under(year));
const loneM = goal(2, '2027-01-01', '2027-01-31', { title: '读 2 本书' });
const week = goal(3, '2027-01-04', '2027-01-10', under(m1));
const all = [year, q1, q2, loneQ, m1, skip, skipWeek, loneM, week];
const ids = (rows: Array<{ id: string }>) => rows.map((row) => row.id);

describe('buildGoalTree', () => {
  it('年视图只有年目标和季目标；跳级的单独收着', () => {
    const result = tree(all, '2027');
    expect(ids(result.goals)).toEqual([year.id]);
    expect(ids(result.goals[0].children)).toEqual([q1.id, q2.id]);
    expect(ids(result.goals[0].skipped)).toEqual([skip.id, skipWeek.id]);
    expect(ids(result.standalone)).toEqual([loneQ.id]);
    expect(result).toMatchObject({ level: 1, total: 1, achieved: 0, unconfirmed: 0, standaloneTotal: 1 });
    expect(result.goals[0].children[1]).toEqual({ id: q2.id, title: '跑完半马', level: 5, outcome: 'achieved', period: '2027-Q2', periodEnd: '2027-06-30' });
  });

  it('季视图：本级卡片写算在哪，里面是月目标；没挂的月目标单列', () => {
    const result = tree(all, '2027-Q1');
    expect(ids(result.goals)).toEqual([q1.id, loneQ.id]);
    expect(result.goals[0].upper).toEqual({ id: year.id, title: '身体变好' });
    expect(ids(result.goals[0].children)).toEqual([m1.id]);
    expect(result.goals[0].skipped).toEqual([]);
    // skip 挂在本页没有的年目标上，也不能不见
    expect(ids(result.standalone)).toEqual([loneM.id, skip.id]);
    expect(result.standalone[1].upper).toEqual({ id: year.id, title: '身体变好' });
  });

  it('月和周视图', () => {
    const month = tree(all, '2027-01');
    expect(ids(month.goals)).toEqual([m1.id, loneM.id]);
    expect(ids(month.goals[0].children)).toEqual([week.id]);
    expect(month.goals[0].children[0].period).toBe('2027W01');
    expect(ids(month.standalone)).toEqual([skipWeek.id]);
    const w = tree(all, '2027W01');
    expect(ids(w.goals)).toEqual([week.id]);
    expect(w).toMatchObject({ standalone: [], standaloneTotal: 0 });
  });

  it('跨年的周按到期日归：2026W53 到期在 2027-01-03', () => {
    const cross = goal(3, '2026-12-28', '2027-01-03');
    expect(ids(tree([cross], '2026W53').goals)).toEqual([cross.id]);
    const parent = goal(2, '2027-01-01', '2027-01-31');
    const inside = { ...cross, goalIds: [parent.id] };
    expect(tree([parent, inside], '2027-01').goals[0].children[0].period).toBe('2026W53');
    expect(tree([parent], '2027-Q1').standalone[0].id).toBe(parent.id);
  });

  it('跨季的周到期在下一季：挂在上级里仍在它里面', () => {
    const q = goal(5, '2027-04-01', '2027-06-30');
    const m = goal(2, '2027-06-01', '2027-07-31', under(q));
    expect(ids(tree([q, m], '2027-Q2').goals[0].children)).toEqual([m.id]);
  });

  it('上级取消或删了就当没挂；级别不够大的不认', () => {
    const dead = goal(1, '2027-01-01', '2027-12-31', { status: 3 });
    const a = goal(5, '2027-01-01', '2027-03-31', under(dead));
    const b = goal(5, '2027-01-01', '2027-03-31', { goalIds: ['999'] });
    const c = goal(5, '2027-01-01', '2027-03-31', under(a));
    const result = tree([dead, a, b, c], '2027-Q1');
    expect(ids(result.goals)).toEqual([a.id, b.id, c.id]);
    expect(result.goals.map((g) => g.upper)).toEqual([null, null, null]);
    expect(upperIdOf(c, new Map([a, c].map((g) => [g.id, g])))).toBeNull();
  });

  it('以前用 parent_id 挂的也认', () => {
    const p = goal(5, '2027-01-01', '2027-03-31');
    const child = goal(2, '2027-01-01', '2027-01-31', { parentId: p.id });
    expect(ids(tree([p, child], '2027-Q1').goals[0].children)).toEqual([child.id]);
  });

  it('最多 20 个，个数按全部数；点过来的那个排在外面也带上', () => {
    const many = Array.from({ length: 23 }, () => goal(2, '2027-01-01', '2027-01-31'));
    const result = tree(many, '2027-01', many[22].id);
    expect(result.total).toBe(23);
    expect(result.goals).toHaveLength(20);
    expect(ids(result.goals)).toContain(many[22].id);
    const lone = tree(many, '2027-Q1', many[22].id);
    expect(lone.standaloneTotal).toBe(23);
    expect(ids(lone.standalone)).toContain(many[22].id);
  });
});
