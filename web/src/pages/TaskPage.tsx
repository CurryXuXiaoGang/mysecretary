import { useEffect, useId, useRef, useState } from 'react';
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
import { GoalBrief, Task, TaskDetail, User } from '../types';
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

// 一条任务最多算在几个目标里
const MAX_GOALS = 10;

// 日级任务算在哪些目标里：逐行列出；点「改」就地展开勾选单。选不了的写明为什么
function DailyGoals({ task, onSaved }: { task: TaskDetail; onSaved: () => unknown }) {
  const [editing, setEditing] = useState(false);
  // 只记用户点过的：单子开着时别处（聊天）加的、去掉的照样跟着变，保存不会盖掉
  const [changes, setChanges] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const card = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const opened = useRef(false);
  const id = useId();
  // 展开后整张单子滚进视线、焦点进单子；收起后焦点回到「改」
  useEffect(() => {
    if (editing) {
      opened.current = true;
      card.current?.scrollIntoView?.({ block: 'nearest' });
      card.current?.querySelector<HTMLInputElement>('input:not(:disabled)')?.focus();
    } else if (opened.current) opener.current?.focus();
  }, [editing]);
  const { goals, goalOptions = [] } = task;
  if (!goals) return null; // 旧服务端没有这一项
  const current = new Map(goals.map((x) => [x.id, x]));
  const checked = (goalId: string) => changes.get(goalId) ?? current.has(goalId);
  const add = goalOptions.filter((x) => checked(x.id) && !current.has(x.id)).map((x) => x.id);
  const remove = goalOptions.filter((x) => !checked(x.id) && current.has(x.id)).map((x) => x.id);
  const count = goalOptions.filter((x) => checked(x.id)).length;
  const over = count > MAX_GOALS && add.length > 0; // 只减不加的总能存
  const meta = (x: GoalBrief) => [t(goalKinds[x.level]), x.outcome && t(outcomeTexts[x.outcome]),
    current.get(x.id)?.from === 'split' && t('taskGoalFromIt')].filter(Boolean).join(' · ');
  const close = () => {
    setEditing(false);
    setError('');
  };
  const save = async () => {
    if (!add.length && !remove.length) return close();
    setSaving(true);
    setError('');
    let reason = '';
    try {
      await api(`/tasks/${task.id}/goals`, 'PATCH', { add, remove });
    } catch (e) {
      reason = (e as Error).message;
    }
    await onSaved(); // 没成功也重取：请求可能已经在服务端生效
    setSaving(false);
    if (reason) setError(reason);
    else close();
  };
  if (!editing) {
    return (
      <div className="card goalrow">
        <div className="row between">
          <span id={`${id}h`} className="weak">{t('taskGoal')}</span>
          {goalOptions.length > 0 && (
            <button ref={opener} type="button" className="goaledit" aria-describedby={`${id}h`}
              onClick={onTap(() => { setChanges(new Map()); setEditing(true); })}>{t('taskGoalEdit')}</button>
          )}
        </div>
        {goals.length > 0
          ? <ul className="goallist" aria-labelledby={`${id}h`}>{goals.map((x) => <li key={x.id}>{x.title}<span className="weak"> · {meta(x)}</span></li>)}</ul>
          : <div className="weak">{t(goalOptions.length ? 'taskGoalEmpty' : 'taskGoalNoneCovering')}</div>}
      </div>
    );
  }
  return (
    <div ref={card} className="card goalrow goalpick" role="group" aria-labelledby={`${id}p`}
      onKeyDown={(e) => { if (e.key === 'Escape' && !saving) close(); }}>
      <b id={`${id}p`}>{t('taskGoalPick')}</b>
      <div className="weak">{t('taskGoalOnlyCovering')}</div>
      <ul>
        {goalOptions.map((x) => {
          const locked = !!current.get(x.id)?.locked;
          return (
            <li key={x.id}>
              <label>
                <input type="checkbox" checked={locked || checked(x.id)} disabled={locked || saving} aria-describedby={locked ? `${id}l` : undefined}
                  onChange={(e) => setChanges((all) => new Map(all).set(x.id, e.target.checked))} />
                <span>
                  <span>{x.title}</span>
                  <span className="weak">{meta(x)}</span>
                </span>
              </label>
              {locked && <div id={`${id}l`} className="weak goallocked">{t('taskGoalLockedWhy')}</div>}
            </li>
          );
        })}
      </ul>
      {over && <p className="error" role="alert">{t('taskGoalTooMany', { count })}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions">
        <button type="button" disabled={saving} onClick={close}>{t('cancel')}</button>
        <button type="button" className="primary" disabled={saving || over} onClick={onTap(() => void save())}>{t('save')}</button>
      </div>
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
            {task.level === 4 && <DailyGoals task={task} onSaved={detail.reload} />}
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
