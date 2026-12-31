import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { hm, normalize, statusKind } from '../calendar/model';
import { NotesText } from '../calendar/NotesText';
import { TaskCheckbox } from '../calendar/TaskCheckbox';
import { useLoad } from '../calendar/useLoad';
import { useTaskActions } from '../calendar/useTaskActions';
import { Chat } from '../chat/Chat';
import { useChat } from '../chat/store';
import { useChanged, useComeback } from '../comeback';
import { CopyButton } from '../copy';
import { getLang, Key, t } from '../i18n';
import { onTap } from '../onTap';
import { Task, TaskDetail, User } from '../types';
import { GoalMarks } from './ReviewGoals';
import { goalKinds } from './reviewText';

// 目标的层级：季是后加的，编号 5
const levels: Record<number, Key> = { 1: 'levelYear', 5: 'levelQuarter', 2: 'levelMonth', 3: 'levelWeek' };

const locale = () => (getLang() === 'zh' ? 'zh-CN' : 'en-US');

function when(task: Task) {
  const day = (date: string, year: boolean) =>
    new Date(`${date}T00:00:00`).toLocaleDateString(locale(), { year: year ? 'numeric' : undefined, month: 'short', day: 'numeric' });
  const { periodStart, periodEnd } = task;
  const dates = periodStart === periodEnd
    ? day(periodStart, !periodStart.startsWith(`${new Date().getFullYear()}-`)) // 今年的不写年份
    : `${day(periodStart, true)} – ${day(periodEnd, true)}`;
  const time = task.startTime ? ` ${hm(task.startTime)}${task.endTime ? `-${hm(task.endTime)}` : ''}` : '';
  return [dates + time, task.estimatedDurationMin && t('about', { minutes: task.estimatedDurationMin }),
    t(statusKind(task, new Date())), task.status === 4 && task.outcomeNote].filter(Boolean).join(' · ');
}

// 日级任务归在哪个目标下。从目标拆出来的固定属于它，只写名字；别的可以选、可以清掉
function DailyGoal({ task, onSaved }: { task: TaskDetail; onSaved: () => unknown }) {
  const [picked, setPicked] = useState<string | null>(null); // 正在存的那个
  const [error, setError] = useState('');
  const { goal, goalOptions = [] } = task;
  if (goal?.from === 'split') {
    return <div className="card row between goalrow"><span className="weak">{t('taskGoal')}</span><span>{goal.title}</span></div>;
  }
  if (goal === undefined || task.parentId) return null; // 旧服务端没有这一项；拆出来的连不上目标时也不能选
  const pick = async (goalId: string) => {
    setPicked(goalId);
    setError('');
    try {
      await api(`/tasks/${task.id}/goal`, 'PATCH', { goalId: goalId || null });
    } catch (e) {
      setError((e as Error).message);
    }
    await onSaved();
    setPicked(null);
  };
  return (
    <div className="card goalrow">
      <label className="row between">
        <span className="weak">{t('taskGoal')}</span>
        <select aria-label={t('taskGoal')} disabled={picked !== null} value={picked ?? goal?.id ?? ''} onChange={(e) => void pick(e.target.value)}>
          <option value="">{t('taskGoalNone')}</option>
          {goalOptions.map((x) => <option key={x.id} value={x.id}>{`${x.title} · ${t(goalKinds[x.level])}`}</option>)}
        </select>
      </label>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}

// 从它拆出来的和归到它的事。服务端最多给 20 条，件数是全部的
function Linked({ linked }: { linked: NonNullable<TaskDetail['linked']> }) {
  return (
    <>
      <h3>{t('taskGoalLinked', { total: linked.total, done: linked.done })}</h3>
      <ul className="card group list">
        {linked.tasks.map((x) => (
          <li key={x.id}>
            <Link className="open" to={`/task/${x.id}`}>
              <span className={x.status === 2 ? 'grow struck' : 'grow'}>{x.title}</span>
              <span className="weak">{new Date(`${x.periodStart}T00:00:00`).toLocaleDateString(locale(), { month: 'short', day: 'numeric' })}</span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

function Detail({ id, user }: { id: string; user: User }) {
  const navigate = useNavigate();
  const { key } = useLocation();
  // 直接打开这个地址时没有上一页
  const back = () => (key === 'default' ? navigate('/', { replace: true }) : navigate(-1));
  const valid = /^\d{1,18}$/.test(id);
  const detail = useLoad<TaskDetail & { ancestors?: Record<string, unknown>[]; error?: string }>(valid ? `/tasks/${id}` : null);
  const { replies, loadHistory, refresh, messages } = useChat();
  useEffect(() => { if (!messages.length) void loadHistory(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useChanged(replies, detail.reload);
  useComeback(() => refresh());

  const task = detail.data && !detail.data.error ? detail.data : null;
  const { done, deleted, pending, error, toggle, remove } = useTaskActions(task, detail.reload, back);
  const ancestors = (task?.ancestors ?? []).map(normalize).filter((a) => a.id !== task?.id);
  return (
    <div className="app page">
      <header className="bar row">
        <button aria-label={t('back')} onClick={onTap(back)}>‹</button>
        <h2 className="grow">{t('detailTitle')}</h2>
        {task?.level === 4 && !deleted && <button disabled={pending} onClick={remove}>{t('remove')}</button>}
      </header>
      <div className="detail">
        {detail.error && <p className="error">{detail.error} <button onClick={() => detail.reload()}>{t('retry')}</button></p>}
        {(!valid || detail.data?.error) && <p>{t('notFound')}</p>}
        {task && !deleted && (
          <>
            {ancestors.length > 0 && (
              <p className="weak">
                {ancestors.map((a, i) => (
                  <span key={a.id}>{i > 0 && ' › '}<span>{levels[a.level] && `${t(levels[a.level])}：`}{a.title}</span></span>
                ))}
              </p>
            )}
            <div className="card">
              <div className="row">
                <TaskCheckbox task={task} done={done} disabled={pending} onToggle={toggle} />
                <h2 className={task.status === 3 || (task.level === 4 && done) ? 'grow struck' : 'grow'}>{task.title}</h2>
              </div>
              {goalKinds[task.level] && (
                <div className="weak">{t(goalKinds[task.level])}{task.split === false && ` · ${t('reviewGoalNoSplit')}`}</div>
              )}
              <div>{when(task.level === 4 && task.status !== 3 ? { ...task, status: done ? 2 : 1 } : task)}</div>
              {task.planStopped && <p className="notice warning">{t('taskPlanStopped')}</p>}
              {error && <div className="error">{error}</div>}
              {goalKinds[task.level] && task.outcome && task.status !== 3 && (
                <GoalMarks onSaved={detail.reload}
                  goal={{ id: task.id, title: task.title, outcome: task.outcome, note: task.outcomeNote ?? null, practices: task.practices ?? 0 }} />
              )}
            </div>
            {task.level === 4 && <DailyGoal task={task} onSaved={detail.reload} />}
            {task.description && (
              <div className="copyable">
                <div className="row between"><span className="weak">{t('notes')}</span><CopyButton what="note" text={task.description} /></div>
                <NotesText text={task.description} />
              </div>
            )}
            {!!task.linked?.total && <Linked linked={task.linked} />}
          </>
        )}
        {valid && !detail.data && !detail.error && <p className="weak">{t('loading')}</p>}
      </div>
      <Chat user={user} context={valid ? { type: 'task', taskId: id } : undefined} hint={t('hintTask')} />
    </div>
  );
}

export function TaskPage({ user }: { user: User }) {
  const { id = '' } = useParams();
  return <Detail key={id} id={id} user={user} />;
}
