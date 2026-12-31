import { useEffect } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { hm, normalize, statusKind } from '../calendar/model';
import { NotesText } from '../calendar/NotesText';
import { TaskCheckbox } from '../calendar/TaskCheckbox';
import { useLoad } from '../calendar/useLoad';
import { useTaskActions } from '../calendar/useTaskActions';
import { Chat } from '../chat/Chat';
import { useChat } from '../chat/store';
import { useChanged, useComeback } from '../comeback';
import { CopyButton } from '../copy';
import { getLang, t } from '../i18n';
import { onTap } from '../onTap';
import { Task, User } from '../types';

const levels = ['levelYear', 'levelMonth', 'levelWeek'] as const;

function when(task: Task) {
  const locale = getLang() === 'zh' ? 'zh-CN' : 'en-US';
  const day = (date: string, year: boolean) =>
    new Date(`${date}T00:00:00`).toLocaleDateString(locale, { year: year ? 'numeric' : undefined, month: 'short', day: 'numeric' });
  const { periodStart, periodEnd } = task;
  const dates = periodStart === periodEnd
    ? day(periodStart, !periodStart.startsWith(`${new Date().getFullYear()}-`)) // 今年的不写年份
    : `${day(periodStart, true)} – ${day(periodEnd, true)}`;
  const time = task.startTime ? ` ${hm(task.startTime)}${task.endTime ? `-${hm(task.endTime)}` : ''}` : '';
  return [dates + time, task.estimatedDurationMin && t('about', { minutes: task.estimatedDurationMin }),
    t(statusKind(task, new Date())), task.status === 4 && task.outcomeNote].filter(Boolean).join(' · ');
}

function Detail({ id, user }: { id: string; user: User }) {
  const navigate = useNavigate();
  const { key } = useLocation();
  // 直接打开这个地址时没有上一页
  const back = () => (key === 'default' ? navigate('/', { replace: true }) : navigate(-1));
  const valid = /^\d{1,18}$/.test(id);
  const detail = useLoad<Task & { ancestors?: Record<string, unknown>[]; error?: string }>(valid ? `/tasks/${id}` : null);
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
                  <span key={a.id}>{i > 0 && ' › '}<span>{levels[a.level - 1] && `${t(levels[a.level - 1])}：`}{a.title}</span></span>
                ))}
              </p>
            )}
            <div className="card">
              <div className="row">
                <TaskCheckbox task={task} done={done} disabled={pending} onToggle={toggle} />
                <h2 className={task.status === 3 || (task.level === 4 && done) ? 'grow struck' : 'grow'}>{task.title}</h2>
              </div>
              <div>{when(task.level === 4 && task.status !== 3 ? { ...task, status: done ? 2 : 1 } : task)}</div>
              {task.planStopped && <p className="notice warning">{t('taskPlanStopped')}</p>}
              {error && <div className="error">{error}</div>}
            </div>
            {task.description && (
              <div className="copyable">
                <div className="row between"><span className="weak">{t('notes')}</span><CopyButton what="note" text={task.description} /></div>
                <NotesText text={task.description} />
              </div>
            )}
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
