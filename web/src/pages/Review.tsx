import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useLoad } from '../calendar/useLoad';
import { NOTHING } from '../chat/draft';
import { InlineChat } from '../chat/InlineChat';
import { useChat } from '../chat/store';
import { useChanged, useComeback } from '../comeback';
import { getLang, Key, t } from '../i18n';
import { User } from '../types';
import { PageHeader, useBack } from './PageHeader';
import { ReviewAdvice } from './ReviewAdvice';
import { ReviewCategories } from './ReviewCategories';
import { useScrollPlace } from './reviewPlace';
import { GoalCounts, GoalTree, ReviewGoal, ReviewGoals } from './ReviewGoals';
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
  current?: boolean; future?: boolean; goalTree?: GoalTree;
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

// 之前到期的标完就不在任何一组了（有了结果、到期又早于这一期），停在这一期时放回原来的位置，好接着写原因、点错了撤回。
// 服务端又给出来的（撤回了）以服务端的为准
function keep(listed: ReviewGoal[], kept: { goal: ReviewGoal; index: number }[]) {
  const all = [...listed];
  for (const { goal, index } of [...kept].sort((a, b) => a.index - b.index)) {
    if (!listed.some((x) => x.id === goal.id)) all.splice(index, 0, goal);
  }
  return all;
}

// 标题只看编号：还没取到时也能写出要去的那一期
function titleOf(key: string) {
  const year = Number(key.slice(0, 4)), view = viewOf(key), n = Number(key.slice(view === 'month' ? 5 : view === 'week' ? 5 : 6));
  if (view === 'year') return text(new Date(year, 0, 1), { year: 'numeric' });
  if (view === 'quarter') return t('reviewQuarterTitle', { year, quarter: n });
  if (view === 'month') return text(new Date(year, n - 1, 1), { year: 'numeric', month: 'long' });
  // 1 月 4 日总在第 1 周
  const monday = 4 - ((new Date(year, 0, 4).getDay() + 6) % 7) + (n - 1) * 7;
  // 不是今年的周带上年份
  const day = (date: number) => text(new Date(year, 0, date),
    { year: year === new Date().getFullYear() ? undefined : 'numeric', month: getLang() === 'zh' ? 'long' : 'short', day: 'numeric' });
  return t('reviewWeekTitle', { start: day(monday), end: day(monday + 6) });
}
const Meter = ({ percent }: { percent: number | null }) => <div className="meter" aria-hidden><i style={{ width: `${percent ?? 0}%` }} /></div>;

export function Review({ user }: { user: User }) {
  const navigate = useNavigate();
  const here = useLocation(), { key, state } = here;
  // 从上级目标点进下级那一期的，给一个返回。切换、翻页、记下周期都会换掉这条历史，所以要带着走
  const drilled = state?.drilled === true;
  const back = useBack('/review');
  // 正在看哪一期写在地址里：从任务详情返回、刷新，都还在原处。没写、写错了就由服务端按用户时区给当前这一期
  const [params] = useSearchParams();
  const asked = views.find(([v]) => v === params.get('view'))?.[0];
  const written = params.get('period');
  const named = written && PERIOD.test(written) ? written : null;
  // 地址里没写的，上次取到的是哪一期。跳到下级、返回时页面不重建：换了地址就重新从那条历史里读
  const [remembered, setRemembered] = useState({ at: here.search, period: (state?.period ?? null) as string | null });
  if (remembered.at !== here.search) setRemembered({ at: here.search, period: state?.period ?? null });
  const kept = remembered.period;
  const known = named ?? (kept && viewOf(kept) === (asked ?? 'month') ? kept : null);
  // 从下级目标跳过来的：要标出的那一个。服务端保证它在列出来的里面
  const focus = params.get('focus');
  const focused = focus ? `&focus=${encodeURIComponent(focus)}` : '';
  const query = known ? `?period=${known}${focused}` : asked ? `?view=${asked}` : '';
  const { data, error, status, reload } = useLoad<PeriodReview>(`/tasks/review${query}`);
  // 重取时写明正在看的那一期：没写周期打开的，跨过零点也还停在原来那一期
  const again = () => reload(data && `/tasks/review?period=${data.period}${focused}`);
  // 记结果要等服务端回话，途中可能切换、翻页了：回来时重取的是那时正在看的那一期
  const latest = useRef(again);
  useLayoutEffect(() => { latest.current = again; });
  // 格式对、服务端不认的周期（那一年没有第 53 周、年份太远）：当没写，回到当月
  useEffect(() => {
    if (status === 400 && named) void navigate('/review', { replace: true, state: { drilled } });
  }, [status, named, drilled, navigate]);
  // 从任务详情返回、刷新也一样：取到的周期记在这条历史里，地址不变，也不多一条
  useEffect(() => {
    if (!named && data && state?.period !== data.period) void navigate(here, { replace: true, state: { drilled, period: data.period } });
  }, [named, data, state, here, drilled, navigate]);
  const scroll = useScrollPlace(key, data !== undefined);
  const { messages, replies, loadHistory, refresh } = useChat();
  const draft = useState(NOTHING); // 这一页自己的，和主页不是同一份
  useEffect(() => { if (!messages.length) void loadHistory(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useComeback(() => refresh()); // 对话和点数也重取，这个月的数字跟着 replies 走
  useChanged(replies, again); // 回完了一句，可能记下了目标的结果、打了勾
  const viewing = data?.period ?? known; // 没取到时用地址里的；地址里也没写，说的话就不带周期
  const view = viewing ? viewOf(viewing) : asked ?? 'month';
  const [, , previous, next] = views.find(([v]) => v === view)!;
  // 刚标过的之前到期的目标；切换、翻页以后不留
  const [marked, setMarked] = useState<{ period: string; goal: ReviewGoal; index: number }[]>([]);
  const overdue = keep(data?.overdueGoals ?? [], marked.filter((x) => x.period === data?.period));
  const onOverdueMarked = (goal: ReviewGoal, index: number) => setMarked((all) => {
    const old = all.find((x) => x.goal.id === goal.id && x.period === data!.period);
    return [...all.filter((x) => x !== old), { period: data!.period, goal, index: old?.index ?? index }];
  });
  // 切换、翻页都换掉当前地址，按一次返回就离开这一页
  const go = (query: string) => {
    setMarked([]);
    return navigate(`/review?${query}`, { replace: true, state: { drilled } });
  };
  const arrow = (label: Key, sign: string, to?: string | null) => (
    <button aria-label={t(label)} disabled={!to} onClick={() => go(`view=${view}&period=${to}`)}>{sign}</button>
  );
  // 发布途中碰到的旧服务端没有 current：后面没有可翻的就是当前这一期
  const now = data !== undefined && (data.current ?? data.next === null);
  const future = data?.future === true;
  const tree: GoalTree | undefined = data && (data.goalTree ?? {
    ...(data.goalCounts ?? noGoals), level: 0, standalone: [], standaloneTotal: 0,
    goals: (data.goals ?? []).map((x) => ({ ...x, upper: null, children: [], skipped: [] })),
  });
  const goalsListed = (tree?.total ?? 0) + (tree?.standaloneTotal ?? 0);
  const laterCount = data?.laterCount ?? 0;
  const overdueCount = (data?.overdueCount ?? 0) + overdue.length - (data?.overdueGoals?.length ?? 0); // 放回去的也算上
  return (
    <div className="app page wide reviewpage">
      {drilled ? <PageHeader title={t('reviewTitle')} onBack={back} /> : <h2 className="unseen">{t('reviewTitle')}</h2>}
      <div className="plugins review" {...scroll}>
        <div className="tabs row">
          {views.map(([v, label]) => (
            // 切换以后看那一种的当前这一期
            <button key={v} type="button" aria-pressed={v === view} onClick={() => {
              if (v === view && now) return; // 已经是这一种的当前这一期：换地址会把下面几块重画，正在归类的就停了
              setRemembered((x) => ({ ...x, period: null }));
              void go(`view=${v}`);
            }}>{t(label)}</button>
          ))}
        </div>
        <div className="row between">
          {arrow(previous, '‹', data?.previous)}
          <h2>{viewing && titleOf(viewing)}</h2>
          {arrow(next, '›', data?.next)}
        </div>
        {error && <p className="error">{error} <button onClick={() => void again()}>{t('retry')}</button></p>}
        {!data && !error && <p className="weak">{t('loading')}</p>}
        {data?.planned === 0 && !future && !goalsListed && !overdueCount && !laterCount && <div className="empty"><b>{t(perView('reviewEmpty', view))}</b><span className="weak">{t('reviewEmptyHint')}</span></div>}
        {/* 宽屏：进度和各时段在左，目标在右；窄屏按这个先后单栏 */}
        <div className="reviewcols">
        <div className="rvsum">
        {data !== undefined && data.planned > 0 && (
          <div className="card">
            {now && <div className="weak">{t(perView('reviewSoFar', view))}</div>}
            <div className="percent">{data.percent}%</div>
            <div>{t('reviewTotal', { planned: data.planned, done: data.done })}</div>
            <Meter percent={data.percent} />
            {!future && <div className="weak">{t(now ? 'reviewHintNow' : 'reviewHintPast')}</div>}
          </div>
        )}
        </div>
        <div className="rvgoals">
        {tree && data && (
          <ReviewGoals view={view} year={data.period?.slice(0, 4)} now={now} focus={focus} onSaved={() => latest.current()} tree={tree}
            overdue={overdue} overdueCount={overdueCount} onOverdueMarked={onOverdueMarked} later={data.laterGoals ?? []} laterCount={laterCount} />
        )}
        </div>
        <div className="rvmore">
        {data && <ReviewCategories key={`time-${data.period}`} period={data.period} review={data} />}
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
        {data && !future && (data.planned > 0 || goalsListed > 0) && <ReviewAdvice key={data.period} period={data.period} view={view} review={data} />}
        </div>
        </div>
      </div>
      <InlineChat user={user} context={viewing ? { type: 'review', period: viewing } : undefined} entry="review_inline" hint={t(perView('inlineChatHintReview', view))} draft={draft} />
    </div>
  );
}
