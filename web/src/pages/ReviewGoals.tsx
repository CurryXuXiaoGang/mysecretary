import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api } from '../api';
import { getLang, Key, t } from '../i18n';
import { dateKey } from '../calendar/model';
import { onTap } from '../onTap';
import { placeOf } from './reviewPlace';
import { goalKinds, perView, ReviewView } from './reviewText';

export type ReviewGoal = {
  id: string; title: string; level: number; periodEnd: string; outcome: string; note: string | null; split: boolean; practices: number;
};
export type GoalCounts = { total: number; achieved: number; unconfirmed: number };
// period：那个目标自己级别、按它到期日所在的那一期（2027-Q1、2027-01、2027W02）
type Child = { id: string; title: string; level: number; outcome: string; period: string; periodEnd: string };
type TreeGoal = ReviewGoal & { upper: { id: string; title: string } | null; children: Child[]; skipped: Child[] };
// goals 是和视图同级的，standalone 是不在任何卡片里的下一级；个数是服务端数的，每组最多列 20 个
export type GoalTree = GoalCounts & { level: number; goals: TreeGoal[]; standalone: TreeGoal[]; standaloneTotal: number };
const outcomes: Record<string, Key> = {
  achieved: 'reviewGoalAchieved', missed: 'reviewGoalMissed', unconfirmed: 'reviewGoalUnconfirmed', ongoing: 'reviewGoalOngoing',
};
const known = <T extends { outcome: string }>(goals: T[]) => goals.filter((x) => Object.hasOwn(outcomes, x.outcome));
// 和服务端一样按到期日算：过了还没标的是「还没确认」
const overdue = (periodEnd: string) => periodEnd < dateKey(new Date());

// 到期日和正在看的那一期不在同一年的，写上年份
function line({ level, periodEnd, outcome, note, split }: ReviewGoal, year: string) {
  const date = new Date(`${periodEnd}T00:00:00`).toLocaleDateString(getLang() === 'zh' ? 'zh-CN' : 'en-US',
    { year: periodEnd.startsWith(`${year}-`) ? undefined : 'numeric', month: 'short', day: 'numeric' });
  // 结果从下面的三个按钮上看得出来，说明里只写没做到的原因
  const extra = [split === false && t('reviewGoalNoSplit'), outcome === 'missed' && note].filter(Boolean).join(' · ');
  const what = { level: t(goalKinds[level]), date };
  return extra ? t('reviewGoalLineNote', { ...what, note: extra }) : t('reviewGoalLine', what);
}

type Marked = Pick<ReviewGoal, 'id' | 'title' | 'periodEnd' | 'outcome' | 'note' | 'practices'>;

// 进行中（过了到期日写还没确认）、达成了、没做到，三个选一个，点当前的不做事。不先改界面：记上了整页重取，没记上写原因、还是原来的样子
// onMarked：记上了，重取之前先告诉外面记成了什么
export function GoalMarks<G extends Marked>({ goal, onSaved, onMarked }: { goal: G; onSaved: () => unknown; onMarked?: (next: G) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async (status: 1 | 2 | 4, note?: string) => {
    setBusy(true);
    setError('');
    try {
      await api(`/tasks/${goal.id}/outcome`, 'PATCH', { status, note });
      // 和服务端一样：改回未完成的按到期日算；记成没做到会删掉没练的练习
      onMarked?.({
        ...goal,
        outcome: status === 2 ? 'achieved' : status === 4 ? 'missed' : overdue(goal.periodEnd) ? 'unconfirmed' : 'ongoing',
        note: status === 4 ? (note === undefined ? goal.note : note || null) : null,
        practices: status === 4 ? 0 : goal.practices,
      });
    } catch (e) {
      setError((e as Error).message);
    }
    await onSaved(); // 没成功也重取：请求可能已经在服务端生效
    setBusy(false);
  };
  const achieved = goal.outcome === 'achieved', missed = goal.outcome === 'missed';
  // 没标结果的照服务端说的写；标过的按到期日算
  const late = goal.outcome === 'unconfirmed' || ((achieved || missed) && overdue(goal.periodEnd));
  const button = (label: Key, on: boolean, run: () => void) => (
    <button type="button" aria-pressed={on} disabled={busy} onClick={onTap(() => { if (!on) run(); })}>{t(label)}</button>
  );
  return (
    <div className="marks" role="group" aria-label={goal.title}>
      {button(late ? 'reviewGoalUnconfirmed' : 'reviewGoalOngoing', !achieved && !missed, () => void save(1))}
      {button('reviewGoalAchieved', achieved, () => void save(2))}
      {button('reviewGoalMissed', missed, () => {
        // 照计划排的目标记成没做到会连带删练习，先说清楚
        if (goal.practices > 0 && !window.confirm(t('reviewGoalDropConfirm', { count: goal.practices }))) return;
        void save(4);
      })}
      {missed && <NoteForm key={goal.note ?? ''} initial={goal.note ?? ''} busy={busy} onSave={(note) => void save(4, note)} />}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}

function NoteForm({ initial, busy, onSave }: { initial: string; busy: boolean; onSave: (note: string) => void }) {
  const [note, setNote] = useState(initial);
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSave(note.trim()); }}>
      <input aria-label={t('reviewGoalNote')} placeholder={t('reviewGoalNote')} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
      <button disabled={busy}>{t('save')}</button>
    </form>
  );
}

// total 是服务端数的：每组最多只列 20 个
type ListProps = { goals: ReviewGoal[]; total: number; year: string; onSaved: () => unknown; unconfirmed?: number; onMarked?: (goal: ReviewGoal, index: number) => void };
function List({ goals, total, year, onSaved, unconfirmed = 0, onMarked }: ListProps) {
  const listed = known(goals); // 不认识的结果跳过，算在没列出来的里面
  const more = total - listed.length;
  return (
    <ul className="card group list goals">
      {listed.map((x, i) => (
        <li key={x.id}>
          <Link className="open" to={`/task/${x.id}`}>
            <span className="grow">{x.title}<span className="weak">{line(x, year)}</span></span>
          </Link>
          <GoalMarks goal={x} onSaved={onSaved} onMarked={onMarked && ((next: ReviewGoal) => onMarked(next, i))} />
        </li>
      ))}
      {more > 0 && <li className="weak">{t('reviewGoalsMore', { count: more })}</li>}
      {unconfirmed > 0 && <li className="weak">{t('reviewGoalsUnconfirmed', { count: unconfirmed })}</li>}
    </ul>
  );
}

// 下级那一行前面的时间：第一季、1月、到1月17日。和正在看的那一期不在同一年的带上年份
function when({ level, period, periodEnd }: Child, year: string) {
  // 周目标写到哪天为止：按它的到期日，年份也看到期日
  const due = level === 3 ? new Date(`${periodEnd}T00:00:00`) : undefined;
  const y = due ? due.getFullYear() : Number(period.slice(0, 4)), other = String(y) !== year;
  const date = (d: Date, options: Intl.DateTimeFormatOptions) =>
    d.toLocaleDateString(getLang() === 'zh' ? 'zh-CN' : 'en-US', { year: other ? 'numeric' : undefined, ...options });
  if (level === 5) {
    const quarter = t(`reviewQuarter${Number(period.slice(6)) as 1 | 2 | 3 | 4}`);
    return other ? t('reviewQuarterOfYear', { year: y, quarter }) : quarter;
  }
  if (level === 2) return date(new Date(y, Number(period.slice(5)) - 1, 1), { month: 'short' });
  return t('reviewChildUntil', { date: date(due!, { month: 'short', day: 'numeric' }) });
}
const childViews: Record<number, ReviewView> = { 5: 'quarter', 2: 'month', 3: 'week' };

// 点了跳到它那一期；新开一条历史，返回回到原来那一期
function ChildLink({ child, year }: { child: Child; year: string }) {
  return (
    <Link className="child" to={`/review?view=${childViews[child.level]}&period=${child.period}&focus=${child.id}`} state={{ direct: false }}>
      <span>{when(child, year)} {child.title}</span>
      <span className="weak">{t(outcomes[child.outcome])}<i aria-hidden>›</i></span>
    </Link>
  );
}

const insideTitles: Record<number, Key> = { 5: 'reviewInsideQuarter', 2: 'reviewInsideMonth', 3: 'reviewInsideWeek' };
const moreTitles: Record<number, Key> = { 2: 'reviewSkippedMonth', 3: 'reviewSkippedWeek' };

// 里面的下一级列出来；直接算在这个目标里的更小级别按级别收起来
function Inside({ goal, year }: { goal: TreeGoal; year: string }) {
  const { key } = useLocation();
  const [open, setOpen] = useState<number[]>(() => placeOf(key).open[goal.id] ?? []); // 后退回来还是展开的
  useEffect(() => { placeOf(key).open[goal.id] = open; }, [key, goal.id, open]);
  const children = known(goal.children), skipped = known(goal.skipped);
  if (!children.length && !skipped.length) return null;
  return (
    <div className="inside">
      {children.length > 0 && (
        <div className="weak">{t(insideTitles[children[0].level], { achieved: children.filter((x) => x.outcome === 'achieved').length, total: children.length })}</div>
      )}
      {children.map((x) => <ChildLink key={x.id} child={x} year={year} />)}
      {[2, 3].flatMap((level) => {
        const list = skipped.filter((x) => x.level === level);
        if (!list.length) return [];
        const shown = open.includes(level);
        return [
          <button key={level} type="button" className="fold" aria-expanded={shown}
            onClick={() => setOpen((all) => (shown ? all.filter((x) => x !== level) : [...all, level]))}>
            <span>{t(moreTitles[level], { count: list.length })}</span>{' '}<span>{t(shown ? 'reviewSkippedHide' : 'reviewSkippedShow')}</span>
          </button>,
          ...(shown ? list.map((x) => <ChildLink key={x.id} child={x} year={year} />) : []),
        ];
      })}
    </div>
  );
}

// 一个目标一张卡片。从下级那一行跳过来的那张描边并滚到看得见
function Card({ goal, year, focused, onSaved }: { goal: TreeGoal; year: string; focused: boolean; onSaved: () => unknown }) {
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => { if (focused) ref.current?.scrollIntoView?.({ block: 'nearest' }); }, [focused]);
  return (
    <li ref={ref} className={focused ? 'card focus' : 'card'} aria-current={focused || undefined}>
      <Link className="open" to={`/task/${goal.id}`}>
        <span className="grow">{goal.title}<span className="weak">{line(goal, year)}</span></span>
      </Link>
      {goal.upper && <Link className="upper" to={`/task/${goal.upper.id}`}>{t('reviewGoalUpper', { title: goal.upper.title })}</Link>}
      <GoalMarks goal={goal} onSaved={onSaved} />
      <Inside goal={goal} year={year} />
    </li>
  );
}

type CardsProps = { goals: TreeGoal[]; total: number; year: string; focus: string | null; onSaved: () => unknown; unconfirmed?: number };
function Cards({ goals, total, year, focus, onSaved, unconfirmed = 0 }: CardsProps) {
  const listed = known(goals);
  const more = total - listed.length;
  return (
    <ul className="list goals tree">
      {listed.map((x) => <Card key={x.id} goal={x} year={year} focused={x.id === focus} onSaved={onSaved} />)}
      {more > 0 && <li className="weak">{t('reviewGoalsMore', { count: more })}</li>}
      {unconfirmed > 0 && <li className="weak">{t('reviewGoalsUnconfirmed', { count: unconfirmed })}</li>}
    </ul>
  );
}

const standaloneTitles: Partial<Record<ReviewView, Key>> = { year: 'reviewStandaloneQuarter', quarter: 'reviewStandaloneMonth', month: 'reviewStandaloneWeek' };

type Props = {
  view: ReviewView; year: string; now: boolean; onSaved: () => unknown; // now：看的是当前这一期
  tree: GoalTree; focus: string | null;
  overdue: ReviewGoal[]; overdueCount: number; later: ReviewGoal[]; laterCount: number;
  onOverdueMarked: (goal: ReviewGoal, index: number) => void;
};

// 之前到期还没确认的、本级的、单独的下一级、以后到期的。空的组不显示；当前这一期本级和单独的都没有时写一句怎么定
export function ReviewGoals({ view, year, now, onSaved, tree, focus, overdue, overdueCount, later, laterCount, onOverdueMarked }: Props) {
  const standalone = standaloneTitles[view];
  return (
    <>
      {overdueCount > 0 && (
        <>
          <h3>{t('reviewOverdueTitle')}</h3>
          <List goals={overdue} total={overdueCount} year={year} onSaved={onSaved} onMarked={onOverdueMarked} />
        </>
      )}
      {tree.total > 0 && (
        <>
          <h3>{t(perView('reviewGoalsTitle', view), { achieved: tree.achieved, total: tree.total })}</h3>
          <Cards goals={tree.goals} total={tree.total} year={year} focus={focus} onSaved={onSaved} unconfirmed={tree.unconfirmed} />
        </>
      )}
      {standalone && tree.standaloneTotal > 0 && (
        <>
          <h3>{t(standalone)}</h3>
          <Cards goals={tree.standalone} total={tree.standaloneTotal} year={year} focus={focus} onSaved={onSaved} />
        </>
      )}
      {now && !tree.total && !tree.standaloneTotal && (
        <>
          <h3>{t(`${perView('reviewGoalsTitle', view)}None`)}</h3>
          <div className="card weak">{t(perView('reviewGoalsHint', view))}</div>
        </>
      )}
      {laterCount > 0 && (
        <>
          <h3>{t('reviewLaterTitle')}</h3>
          <List goals={later} total={laterCount} year={year} onSaved={onSaved} />
        </>
      )}
    </>
  );
}
