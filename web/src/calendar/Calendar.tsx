import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { record } from '../analytics/usage';
import { useChat } from '../chat/store';
import { getLang, t } from '../i18n';
import { onTap } from '../onTap';
import { Task } from '../types';
import { dateKey, hm, monthCells, todayKey } from './model';
import { TaskCheckbox } from './TaskCheckbox';
import { useLoad } from './useLoad';
import { useTaskActions } from './useTaskActions';

export function TaskRow({ task, onChange }: { task: Task; onChange: () => unknown }) {
  const { done, deleted, pending, error, toggle, remove } = useTaskActions(task, onChange);
  if (deleted) return null;
  const meta = [task.startTime && hm(task.startTime), task.estimatedDurationMin && t('about', { minutes: task.estimatedDurationMin }),
    task.status === 3 && t('cancelled')].filter(Boolean).join(' · ');
  return (
    <div className="card row">
      <TaskCheckbox task={task} done={done} disabled={pending} onToggle={toggle} />
      <div className="grow">
        <Link className="title" to={`/task/${task.id}`}>
          <div className={done || task.status === 3 ? 'struck' : ''}>{task.title}</div>
          <div className="weak">{meta}</div>
        </Link>
        {error && <div className="error">{error}</div>}
      </div>
      <button disabled={pending} onClick={onTap(remove)}>{t('remove')}</button>
    </div>
  );
}

export function Calendar({ date, setDate }: { date: string; setDate: (d: string) => void }) {
  const [month, setMonth] = useState(() => new Date(`${date}T00:00:00`));
  const key = dateKey(month).slice(0, 7);
  const marks = useLoad<{ marks: Record<string, number> }>(`/tasks/calendar-marks?month=${key}`);
  const day = useLoad<{ tasks: Task[] }>(`/tasks?date=${date}`);
  const { replies } = useChat();
  const refresh = () => Promise.all([day.reload(), marks.reload()]);
  useEffect(() => { if (replies) void refresh(); }, [replies]); // eslint-disable-line react-hooks/exhaustive-deps

  const locale = getLang() === 'zh' ? 'zh-CN' : 'en-US';
  // 只记对日历的动作：翻月记 month，点某一天记 day（窄屏切到日历那一下在主页记）
  const move = (n: number) => {
    record('calendar_viewed', { view: 'month' });
    setMonth((m) => new Date(m.getFullYear(), m.getMonth() + n, 1));
  };
  const tasks = day.data?.tasks ?? [];
  const error = day.error ?? marks.error;
  return (
    <>
      <div className="row between">
        <button aria-label={t('prevMonth')} onClick={() => move(-1)}>‹</button>
        <h2>{month.toLocaleDateString(locale, { year: 'numeric', month: 'long' })}</h2>
        <button aria-label={t('nextMonth')} onClick={() => move(1)}>›</button>
      </div>
      <div className="grid">
        {Array.from({ length: 7 }, (_, i) => (
          <span key={i} className="weak">{new Date(2023, 0, 1 + i).toLocaleDateString(locale, { weekday: 'narrow' })}</span>
        ))}
        {monthCells(month.getFullYear(), month.getMonth()).map((n, i) => {
          if (!n) return <span key={`e${i}`} />;
          const d = `${key}-${String(n).padStart(2, '0')}`;
          const cls = [d === date && 'on', marks.data?.marks?.[d] && 'marked'].filter(Boolean).join(' ');
          return <button key={d} className={cls} aria-pressed={d === date} onClick={() => { record('calendar_viewed', { view: 'day' }); setDate(d); }}>{n}</button>;
        })}
      </div>
      <div className="row between">
        <h2>{date === todayKey() ? t('today') : new Date(`${date}T00:00:00`).toLocaleDateString(locale, { month: 'short', day: 'numeric' })}</h2>
        {tasks.length > 0 && <span className="weak">{t('progress', { done: tasks.filter((x) => x.status === 2).length, total: tasks.length })}</span>}
      </div>
      {error && <p className="error">{error} <button onClick={refresh}>{t('retry')}</button></p>}
      {day.data && !day.error && !tasks.length && <p className="weak">{t('empty')} · {t('emptyHint')}</p>}
      {!day.data && !day.error && <p className="weak">{t('loading')}</p>}
      {tasks.map((task) => <TaskRow key={task.id} task={task} onChange={refresh} />)}
    </>
  );
}
