import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { getLang, Key, t } from '../i18n';
import { dateKey } from '../calendar/model';
import { onTap } from '../onTap';
import { goalKinds, perView, ReviewView } from './reviewText';

export type ReviewGoal = {
  id: string; title: string; level: number; periodEnd: string; outcome: string; note: string | null; split: boolean; practices: number;
};
export type GoalCounts = { total: number; achieved: number; unconfirmed: number };
const states = new Set(['achieved', 'missed', 'unconfirmed', 'ongoing']);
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
  const listed = goals.filter((x) => states.has(x.outcome)); // 不认识的结果跳过，算在没列出来的里面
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

type Props = {
  view: ReviewView; year: string; now: boolean; onSaved: () => unknown; // now：看的是当前这一期
  goals: ReviewGoal[]; counts: GoalCounts;
  overdue: ReviewGoal[]; overdueCount: number; later: ReviewGoal[]; laterCount: number;
  onOverdueMarked: (goal: ReviewGoal, index: number) => void;
};

// 之前到期还没确认的、这一期到期的、以后到期的。空的组不显示；当前这一期一个目标都没有时写一句怎么定
export function ReviewGoals({ view, year, now, onSaved, goals, counts, overdue, overdueCount, later, laterCount, onOverdueMarked }: Props) {
  return (
    <>
      {overdueCount > 0 && (
        <>
          <h3>{t('reviewOverdueTitle')}</h3>
          <List goals={overdue} total={overdueCount} year={year} onSaved={onSaved} onMarked={onOverdueMarked} />
        </>
      )}
      {counts.total > 0 ? (
        <>
          <h3>{t(perView('reviewGoalsTitle', view), { achieved: counts.achieved, total: counts.total })}</h3>
          {view !== 'week' && <div className="weak">{t('reviewGoalsNested')}</div>}
          <List goals={goals} total={counts.total} year={year} onSaved={onSaved} unconfirmed={counts.unconfirmed} />
        </>
      ) : now && (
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
