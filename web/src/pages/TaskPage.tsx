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

// 标过结果的目标后面写达成了、没做到
const outcomeTexts: Record<string, Key> = { achieved: 'reviewGoalAchieved', missed: 'reviewGoalMissed' };
const withOutcome = (goal: { title: string; outcome?: string }, ...between: string[]) =>
  [goal.title, ...between, goal.outcome && t(outcomeTexts[goal.outcome])].filter(Boolean).join(' · ');

// 日级任务归在哪个目标下。从目标拆出来的固定属于它，只写名字；别的可以选、可以清掉。选不了的写明为什么
function DailyGoal({ task, onSaved }: { task: TaskDetail; onSaved: () => unknown }) {
  const [picked, setPicked] = useState<string | null>(null); // 选了还没存的
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const { goal, goalOptions = [] } = task;
  if (goal === undefined) return null; // 旧服务端没有这一项
  const fixed = goal?.from === 'split';
  if (fixed || task.parentId || goalOptions.length === 0) {
    return (
      <div className="card goalrow">
        <div className="row between"><span className="weak">{t('taskGoal')}</span><span>{goal ? withOutcome(goal) : t('taskGoalNone')}</span></div>
        <div className="weak">{fixed ? t('taskGoalFromSplit', { title: goal.title }) : t(task.parentId ? 'taskGoalUnderTask' : 'taskGoalNoneCovering')}</div>
      </div>
    );
  }
  // 不在选的时候就存：Windows 浏览器里键盘按一下方向键就触发一次 change，会停不到要选的那个
  const current = goal?.id ?? '';
  const save = async (goalId: string) => {
    setSaving(true);
    setError('');
    try {
      await api(`/tasks/${task.id}/goal`, 'PATCH', { goalId: goalId || null });
    } catch (e) {
      setError((e as Error).message);
    }
    await onSaved();
    setPicked(null);
    setSaving(false);
  };
  return (
    <div className="card goalrow">
      <div className="row">
        <label className="row between grow">
          <span className="weak">{t('taskGoal')}</span>
          <select aria-label={t('taskGoal')} disabled={saving} value={picked ?? current} onChange={(e) => setPicked(e.target.value)}>
            <option value="">{t('taskGoalNone')}</option>
            {goalOptions.map((x) => <option key={x.id} value={x.id}>{withOutcome(x, t(goalKinds[x.level]))}</option>)}
          </select>
        </label>
        {picked !== null && picked !== current && <button type="button" disabled={saving} onClick={onTap(() => void save(picked))}>{t('save')}</button>}
      </div>
      <div className="weak">{t('taskGoalOnlyCovering')}</div>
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
              {x.status === 2 && <span className="unseen">{t('done')}</span>}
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
                  goal={{ id: task.id, title: task.title, periodEnd: task.periodEnd, outcome: task.outcome, note: task.outcomeNote ?? null, practices: task.practices ?? 0 }} />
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
