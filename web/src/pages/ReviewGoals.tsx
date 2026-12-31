import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { getLang, Key, t } from '../i18n';
import { onTap } from '../onTap';
import { goalKinds, perView, ReviewView } from './reviewText';

export type ReviewGoal = {
  id: string; title: string; level: number; periodEnd: string; outcome: string; note: string | null; split: boolean; practices: number;
};
export type GoalCounts = { total: number; achieved: number; unconfirmed: number };
// 这些结果在按钮上看不出来，写在说明里
const states: Record<string, Key | null> = {
  achieved: null, missed: null, unconfirmed: 'reviewGoalUnconfirmed', ongoing: 'reviewGoalOngoing',
};

// 到期日和正在看的那一期不在同一年的，写上年份
function line({ level, periodEnd, outcome, note, split }: ReviewGoal, year: string) {
  const date = new Date(`${periodEnd}T00:00:00`).toLocaleDateString(getLang() === 'zh' ? 'zh-CN' : 'en-US',
    { year: periodEnd.startsWith(`${year}-`) ? undefined : 'numeric', month: 'short', day: 'numeric' });
  const state = states[outcome];
  const extra = [split === false && t('reviewGoalNoSplit'), outcome === 'missed' ? note : state && t(state)].filter(Boolean).join(' · ');
  const what = { level: t(goalKinds[level]), date };
  return extra ? t('reviewGoalLineNote', { ...what, note: extra }) : t('reviewGoalLine', what);
}

type Marked = Pick<ReviewGoal, 'id' | 'title' | 'outcome' | 'note' | 'practices'>;

// 「达成了」「没做到」，再点一次已选的回到未完成。不先改界面：记上了整页重取，没记上写原因、还是原来的样子
export function GoalMarks({ goal, onSaved }: { goal: Marked; onSaved: () => unknown }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async (status: 1 | 2 | 4, note?: string) => {
    setBusy(true);
    setError('');
    try {
      await api(`/tasks/${goal.id}/outcome`, 'PATCH', { status, note });
    } catch (e) {
      setError((e as Error).message);
    }
    await onSaved(); // 没成功也重取：请求可能已经在服务端生效
    setBusy(false);
  };
  const missed = goal.outcome === 'missed';
  const button = (label: Key, on: boolean, run: () => void) => (
    <button type="button" aria-pressed={on} disabled={busy} onClick={onTap(run)}>{t(label)}</button>
  );
  return (
    <div className="marks" role="group" aria-label={goal.title}>
      {button('reviewGoalAchieved', goal.outcome === 'achieved', () => void save(goal.outcome === 'achieved' ? 1 : 2))}
      {button('reviewGoalMissed', missed, () => {
        // 照计划排的目标记成没做到会连带删练习，先说清楚
        if (!missed && goal.practices > 0 && !window.confirm(t('reviewGoalDropConfirm', { count: goal.practices }))) return;
        void save(missed ? 1 : 4);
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
function List({ goals, total, year, onSaved, unconfirmed = 0 }: { goals: ReviewGoal[]; total: number; year: string; onSaved: () => unknown; unconfirmed?: number }) {
  const listed = goals.filter((x) => x.outcome in states); // 不认识的结果跳过，算在没列出来的里面
  const more = total - listed.length;
  return (
    <ul className="card group list goals">
      {listed.map((x) => (
        <li key={x.id}>
          <Link className="open" to={`/task/${x.id}`}>
            <span className="grow">{x.title}<span className="weak">{line(x, year)}</span></span>
          </Link>
          <GoalMarks goal={x} onSaved={onSaved} />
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
};

// 之前到期还没确认的、这一期到期的、以后到期的。空的组不显示；当前这一期一个目标都没有时写一句怎么定
export function ReviewGoals({ view, year, now, onSaved, goals, counts, overdue, overdueCount, later, laterCount }: Props) {
  return (
    <>
      {overdueCount > 0 && (
        <>
          <h3>{t('reviewOverdueTitle')}</h3>
          <List goals={overdue} total={overdueCount} year={year} onSaved={onSaved} />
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
