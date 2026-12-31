import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useLoad } from '../calendar/useLoad';
import { NOTHING } from '../chat/draft';
import { InlineChat } from '../chat/InlineChat';
import { useChat } from '../chat/store';
import { useChanged, useComeback } from '../comeback';
import { getLang, Key, t } from '../i18n';
import { User } from '../types';
import { PageHeader } from './PageHeader';
import { ReviewAdvice } from './ReviewAdvice';
import { GoalCounts, ReviewGoal, ReviewGoals } from './ReviewGoals';
import { perView, ReviewView } from './reviewText';

// 数字都是服务端算好的（GET /tasks/review），网页不另算
type Count = { planned: number; done: number; percent: number | null };
type Period = 'morning' | 'afternoon' | 'evening' | 'untimed';
type PeriodReview = Count & {
  period: string; previous: string | null; next: string | null; periods: (Count & { period: Period })[];
  postponed: { id: string; title: string; date: string; postponeCount: number; done: boolean }[];
  // 发布途中碰到旧服务端时没有下面这些，当作没有目标
  goals?: ReviewGoal[]; goalCounts?: GoalCounts;
  overdueGoals?: ReviewGoal[]; overdueCount?: number; laterGoals?: ReviewGoal[]; laterCount?: number;
};
const noGoals: GoalCounts = { total: 0, achieved: 0, unconfirmed: 0 };
const periods: Record<Period, [Key, Key?]> = {
  morning: ['reviewMorning', 'reviewMorningHours'], afternoon: ['reviewAfternoon', 'reviewAfternoonHours'],
  evening: ['reviewEvening', 'reviewEveningHours'], untimed: ['reviewUntimed'],
};
const text = (date: Date, options: Intl.DateTimeFormatOptions) => date.toLocaleDateString(getLang() === 'zh' ? 'zh-CN' : 'en-US', options);
// 周 2026W53（ISO 周）、月 2026-12、季 2026-Q4、年 2026，和服务端同一套
const PERIOD = /^\d{4}(W(0[1-9]|[1-4]\d|5[0-3])|-(0[1-9]|1[0-2])|-Q[1-4])?$/;
const views: [ReviewView, Key, Key, Key][] = [
  ['week', 'reviewViewWeek', 'reviewPrevWeek', 'reviewNextWeek'], ['month', 'reviewViewMonth', 'prevMonth', 'nextMonth'],
  ['quarter', 'reviewViewQuarter', 'reviewPrevQuarter', 'reviewNextQuarter'], ['year', 'reviewViewYear', 'reviewPrevYear', 'reviewNextYear'],
];
const viewOf = (key: string): ReviewView => (key.includes('W') ? 'week' : key.includes('Q') ? 'quarter' : key.includes('-') ? 'month' : 'year');

// 标题只看编号：还没取到时也能写出要去的那一期
function titleOf(key: string) {
  const year = Number(key.slice(0, 4)), view = viewOf(key), n = Number(key.slice(view === 'month' ? 5 : view === 'week' ? 5 : 6));
  if (view === 'year') return text(new Date(year, 0, 1), { year: 'numeric' });
  if (view === 'quarter') return t('reviewQuarterTitle', { year, quarter: n });
  if (view === 'month') return text(new Date(year, n - 1, 1), { year: 'numeric', month: 'long' });
  // 1 月 4 日总在第 1 周
  const monday = 4 - ((new Date(year, 0, 4).getDay() + 6) % 7) + (n - 1) * 7;
  const day = (date: number) => text(new Date(year, 0, date), { month: getLang() === 'zh' ? 'long' : 'short', day: 'numeric' });
  return t('reviewWeekTitle', { start: day(monday), end: day(monday + 6) });
}
const Meter = ({ percent }: { percent: number | null }) => <div className="meter" aria-hidden><i style={{ width: `${percent ?? 0}%` }} /></div>;

export function Review({ user }: { user: User }) {
  const navigate = useNavigate();
  const here = useLocation(), { key, state } = here;
  // 直接打开的没有上一页，返回去设置页。切换、翻页、记下周期都会换掉这条历史，所以要带着走
  const direct = key === 'default' || state?.direct === true;
  // 正在看哪一期写在地址里：从任务详情返回、刷新，都还在原处。没写、写错了就由服务端按用户时区给当前这一期
  const [params] = useSearchParams();
  const asked = views.find(([v]) => v === params.get('view'))?.[0];
  const written = params.get('period');
  const named = written && PERIOD.test(written) ? written : null;
  const [kept, setKept] = useState<string | null>(state?.period ?? null); // 地址里没写的，上次取到的是哪一期
  const known = named ?? (kept && viewOf(kept) === (asked ?? 'month') ? kept : null);
  const query = known ? `?period=${known}` : asked ? `?view=${asked}` : '';
  const { data, error, reload } = useLoad<PeriodReview>(`/tasks/review${query}`);
  // 重取时写明正在看的那一期：没写周期打开的，跨过零点也还停在原来那一期
  const again = () => reload(data && `/tasks/review?period=${data.period}`);
  // 从任务详情返回、刷新也一样：取到的周期记在这条历史里，地址不变，也不多一条
  useEffect(() => {
    if (!named && data && state?.period !== data.period) void navigate(here, { replace: true, state: { direct, period: data.period } });
  }, [named, data, state, here, direct, navigate]);
  const { messages, replies, loadHistory, refresh } = useChat();
  const draft = useState(NOTHING); // 这一页自己的，和主页不是同一份
  useEffect(() => { if (!messages.length) void loadHistory(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useComeback(() => refresh()); // 对话和点数也重取，这个月的数字跟着 replies 走
  useChanged(replies, again); // 回完了一句，可能记下了目标的结果、打了勾
  const viewing = data?.period ?? known; // 没取到时用地址里的；地址里也没写，说的话就不带周期
  const view = viewing ? viewOf(viewing) : asked ?? 'month';
  const [, , previous, next] = views.find(([v]) => v === view)!;
  // 切换、翻页都换掉当前地址，按一次返回就离开这一页
  const go = (query: string) => navigate(`/review?${query}`, { replace: true, state: { direct } });
  const arrow = (label: Key, sign: string, to?: string | null) => (
    <button aria-label={t(label)} disabled={!to} onClick={() => go(`view=${view}&period=${to}`)}>{sign}</button>
  );
  const now = data?.next === null; // 后面没有可翻的，看的就是当前这一期
  const counts = data?.goalCounts ?? noGoals;
  const { overdueCount = 0, laterCount = 0 } = data ?? {};
  return (
    <div className="app page">
      <PageHeader title={t('reviewTitle')} onBack={direct ? () => navigate('/settings', { replace: true }) : undefined} />
      <div className="plugins review">
        <div className="tabs row">
          {views.map(([v, label]) => (
            // 切换以后看那一种的当前这一期
            <button key={v} type="button" aria-pressed={v === view} onClick={() => { setKept(null); void go(`view=${v}`); }}>{t(label)}</button>
          ))}
        </div>
        <div className="row between">
          {arrow(previous, '‹', data?.previous)}
          <h2>{viewing && titleOf(viewing)}</h2>
          {arrow(next, '›', data?.next)}
        </div>
        {error && <p className="error">{error} <button onClick={() => void again()}>{t('retry')}</button></p>}
        {!data && !error && <p className="weak">{t('loading')}</p>}
        {data?.planned === 0 && !counts.total && !overdueCount && !laterCount && <div className="empty"><b>{t(perView('reviewEmpty', view))}</b><span className="weak">{t('reviewEmptyHint')}</span></div>}
        {data !== undefined && data.planned > 0 && (
          <div className="card">
            {now && <div className="weak">{t(perView('reviewSoFar', view))}</div>}
            <div className="percent">{data.percent}%</div>
            <div>{t('reviewTotal', { planned: data.planned, done: data.done })}</div>
            <Meter percent={data.percent} />
            <div className="weak">{t(now ? 'reviewHintNow' : 'reviewHintPast')}</div>
          </div>
        )}
        {data && (
          <ReviewGoals view={view} year={data.period?.slice(0, 4)} now={now} onSaved={again} goals={data.goals ?? []} counts={counts}
            overdue={data.overdueGoals ?? []} overdueCount={overdueCount} later={data.laterGoals ?? []} laterCount={laterCount} />
        )}
        {data !== undefined && data.planned > 0 && (
          <>
            <h3>{t('reviewPeriodsTitle')}</h3>
            <ul className="card list periods">
              {data.periods.filter((x) => x.period in periods).map((x) => {
                const [name, hours] = periods[x.period];
                return (
                  <li key={x.period}>
                    <div className="row between">
                      <span>{t(name)} {hours && <span className="weak">{t(hours)}</span>}</span>
                      <span className="weak">{t('reviewCount', { planned: x.planned, done: x.done })}<b>{x.percent}%</b></span>
                    </div>
                    <Meter percent={x.percent} />
                  </li>
                );
              })}
            </ul>
            {data.postponed.length > 0 && (
              <>
                <h3>{t('reviewPostponedTitle')}</h3>
                <ul className="card group list">
                  {data.postponed.map((x) => (
                    <li key={x.id}>
                      <Link className="open" to={`/task/${x.id}`}>
                        <span className="grow">{x.title}
                          <span className="weak">{t(x.done ? 'reviewPostponedLineDone' : 'reviewPostponedLine',
                            { date: text(new Date(`${x.date}T00:00:00`), { month: 'short', day: 'numeric' }), count: x.postponeCount })}</span>
                        </span>
                        <span className="weak" aria-hidden>›</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
        {data && (data.planned > 0 || counts.total > 0) && <ReviewAdvice key={data.period} period={data.period} view={view} review={data} />}
      </div>
      <InlineChat user={user} context={viewing ? { type: 'review', period: viewing } : undefined} entry="review_inline" hint={t(perView('inlineChatHintReview', view))} draft={draft} />
    </div>
  );
}
