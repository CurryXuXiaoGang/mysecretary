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

// 数字都是服务端算好的（GET /tasks/review），网页不另算
type Count = { planned: number; done: number; percent: number | null };
type Period = 'morning' | 'afternoon' | 'evening' | 'untimed';
type MonthlyReview = Count & {
  month: string; previousMonth: string | null; nextMonth: string | null; periods: (Count & { period: Period })[];
  postponed: { id: string; title: string; date: string; postponeCount: number; done: boolean }[];
  goals?: ReviewGoal[]; goalCounts?: GoalCounts; // 发布途中碰到旧服务端时没有这两项，当作没有目标
};
const noGoals: GoalCounts = { total: 0, achieved: 0, unconfirmed: 0 };
const periods: Record<Period, [Key, Key?]> = {
  morning: ['reviewMorning', 'reviewMorningHours'], afternoon: ['reviewAfternoon', 'reviewAfternoonHours'],
  evening: ['reviewEvening', 'reviewEveningHours'], untimed: ['reviewUntimed'],
};
const text = (date: Date, options: Intl.DateTimeFormatOptions) => date.toLocaleDateString(getLang() === 'zh' ? 'zh-CN' : 'en-US', options);
const Meter = ({ percent }: { percent: number | null }) => <div className="meter" aria-hidden><i style={{ width: `${percent ?? 0}%` }} /></div>;

export function Review({ user }: { user: User }) {
  const navigate = useNavigate();
  const here = useLocation(), { key, state } = here;
  // 直接打开的没有上一页，返回去设置页。翻月、记下月份都会换掉这条历史，所以要带着走
  const direct = key === 'default' || state?.direct === true;
  // 正在看的月份写在地址里：从任务详情返回、刷新，都还是这个月。没写、写错了就由服务端按用户时区给当月
  const written = useSearchParams()[0].get('month');
  const named = /^\d{4}-(0[1-9]|1[0-2])$/.test(written ?? '') ? written : null;
  const [kept] = useState<string | null>(state?.month ?? null); // 地址里没写的，上次取到的是哪个月
  const month = named ?? kept;
  const { data, error, reload } = useLoad<MonthlyReview>(`/tasks/review${month ? `?month=${encodeURIComponent(month)}` : ''}`);
  // 重取时写明正在看的月份：没写月份打开的，跨过零点也还停在原来那个月
  const again = () => reload(data && `/tasks/review?month=${data.month}`);
  // 从任务详情返回、刷新也一样：取到的月份记在这条历史里，地址不变，也不多一条
  useEffect(() => {
    if (!named && data && state?.month !== data.month) void navigate(here, { replace: true, state: { direct, month: data.month } });
  }, [named, data, state, here, direct, navigate]);
  const { messages, replies, loadHistory, refresh } = useChat();
  const draft = useState(NOTHING); // 这一页自己的，和主页不是同一份
  useEffect(() => { if (!messages.length) void loadHistory(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useComeback(() => refresh()); // 对话和点数也重取，这个月的数字跟着 replies 走
  useChanged(replies, again); // 回完了一句，可能记下了目标的结果、打了勾
  const first = new Date(`${data?.month ?? month}-01T00:00:00`); // 还没取到时先写要去的月份
  // 翻月换掉当前地址，按一次返回就离开这一页
  const arrow = (label: Key, sign: string, to?: string | null) => (
    <button aria-label={t(label)} disabled={!to} onClick={() => navigate(`/review?month=${to}`, { replace: true, state: { direct } })}>{sign}</button>
  );
  const now = data?.nextMonth === null; // 后面没有可翻的月份，看的就是当月
  const counts = data?.goalCounts ?? noGoals;
  const viewing = data?.month ?? month; // 没取到时用地址里的；地址里也没写，说的话就不带月份
  return (
    <div className="app page">
      <PageHeader title={t('reviewTitle')} onBack={direct ? () => navigate('/settings', { replace: true }) : undefined} />
      <div className="plugins review">
        <div className="row between">
          {arrow('prevMonth', '‹', data?.previousMonth)}
          <h2>{!isNaN(first.getTime()) && text(first, { year: 'numeric', month: 'long' })}</h2>
          {arrow('nextMonth', '›', data?.nextMonth)}
        </div>
        {error && <p className="error">{error} <button onClick={() => void again()}>{t('retry')}</button></p>}
        {!data && !error && <p className="weak">{t('loading')}</p>}
        {data?.planned === 0 && !counts.total && <div className="empty"><b>{t('reviewEmpty')}</b><span className="weak">{t('reviewEmptyHint')}</span></div>}
        {data !== undefined && data.planned > 0 && (
          <div className="card">
            {now && <div className="weak">{t('reviewSoFar')}</div>}
            <div className="percent">{data.percent}%</div>
            <div>{t('reviewTotal', { planned: data.planned, done: data.done })}</div>
            <Meter percent={data.percent} />
            <div className="weak">{t(now ? 'reviewHintNow' : 'reviewHintPast')}</div>
          </div>
        )}
        {data && <ReviewGoals goals={data.goals ?? []} counts={counts} now={now} />}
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
        {data && (data.planned > 0 || counts.total > 0) && <ReviewAdvice key={data.month} month={data.month} review={data} />}
      </div>
      <InlineChat user={user} context={viewing ? { type: 'review', month: viewing } : undefined} entry="review_inline" hint={t('inlineChatHintReview')} draft={draft} />
    </div>
  );
}
