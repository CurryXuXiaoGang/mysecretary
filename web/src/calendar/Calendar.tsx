import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { record } from '../analytics/usage';
import { useChat } from '../chat/store';
import { useChanged } from '../comeback';
import { getLang, t } from '../i18n';
import { onTap } from '../onTap';
import { Task } from '../types';
import { dateKey, hm, monthCells, openKind, todayKey } from './model';
import { TaskCheckbox } from './TaskCheckbox';
import { useLoad } from './useLoad';
import { useTaskActions } from './useTaskActions';

export function TaskRow({ task, onChange }: { task: Task; onChange: () => unknown }) {
  const { done, deleted, pending, error, toggle, remove } = useTaskActions(task, onChange);
  if (deleted) return null;
  const late = !done && task.status !== 3 && openKind(task) === 'unconfirmed'; // 过了点还没打勾
  const time = task.startTime && hm(task.startTime) + (task.endTime ? `-${hm(task.endTime)}` : '');
  const meta = [time, task.estimatedDurationMin && t('about', { minutes: task.estimatedDurationMin }),
    task.status === 3 && t('cancelled')].filter(Boolean).join(' · ');
  return (
    <div className="card row">
      <TaskCheckbox task={task} done={done} disabled={pending} onToggle={toggle} />
      <div className="grow">
        <Link className="title" to={`/task/${task.id}`}>
          <div className={done || task.status === 3 ? 'struck' : ''}>{task.title}</div>
          <div className="weak">{late && <span className="warn">{t('unconfirmed')}{meta && ' · '}</span>}{meta}</div>
        </Link>
        {error && <div className="error">{error}</div>}
      </div>
      <button disabled={pending} onClick={onTap(remove)}>{t('remove')}</button>
    </div>
  );
}

// 用户自己点的是几号：翻月时被缩到月底的不改它。按 setDate 的来处记不住（主页切标签会卸掉月历），放在外面，只认还选着的那一天
let picked: { date: string; day: number } | undefined;
const dayFor = (date: string) => (picked?.date === date ? picked.day : Number(date.slice(8)));

export function Calendar({ date, setDate }: { date: string; setDate: (d: string) => void }) {
  const [month, setMonth] = useState(() => new Date(`${date}T00:00:00`));
  // 过了零点，选中的「今天」换成新的一天：月历停在原来那个月的，跟着翻过去
  const [shown, setShown] = useState(date);
  if (shown !== date) {
    setShown(date);
    if (dateKey(month).slice(0, 7) === shown.slice(0, 7)) setMonth(new Date(`${date}T00:00:00`));
  }
  const key = dateKey(month).slice(0, 7);
  const marks = useLoad<{ marks: Record<string, number> }>(`/tasks/calendar-marks?month=${key}`);
  const day = useLoad<{ tasks: Task[] }>(`/tasks?date=${date}`);
  const { replies } = useChat();
  const refresh = () => Promise.all([day.reload(), marks.reload()]);
  useChanged(replies, refresh);

  const locale = getLang() === 'zh' ? 'zh-CN' : 'en-US';
  // 只记对日历的动作：翻月记 month，点某一天记 day（窄屏切到日历那一下在主页记）
  // 翻月停下来才换下面那一天，连着翻时中间的月份不取不闪
  const flip = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(flip.current), []);
  const move = (n: number) => {
    record('calendar_viewed', { view: 'month' });
    const next = new Date(month.getFullYear(), month.getMonth() + n, 1);
    setMonth(next);
    clearTimeout(flip.current);
    flip.current = setTimeout(() => {
      const day = dayFor(date);
      const end = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
      const chosen = dateKey(new Date(next.getFullYear(), next.getMonth(), Math.min(day, end)));
      picked = { date: chosen, day };
      setDate(chosen);
    }, 300);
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
          const today = d === todayKey();
          const cls = [d === date && 'on', today && 'today'].filter(Boolean).join(' ');
          const count = Math.min(marks.data?.marks?.[d] ?? 0, 3);
          return (
            <button key={d} className={cls} aria-pressed={d === date} aria-current={today ? 'date' : undefined} onClick={() => { clearTimeout(flip.current); picked = { date: d, day: n }; record('calendar_viewed', { view: 'day' }); setDate(d); }}>
              {n}<i aria-hidden>{'•'.repeat(count)}</i>
            </button>
          );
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
