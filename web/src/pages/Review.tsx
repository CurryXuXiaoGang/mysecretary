import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useLoad } from '../calendar/useLoad';
import { useChat } from '../chat/store';
import { useChanged, useComeback } from '../comeback';
import { getLang, Key, t } from '../i18n';
import { PageHeader } from './PageHeader';

// 数字都是服务端算好的（GET /tasks/review），网页不另算
type Count = { planned: number; done: number; percent: number | null };
type Period = 'morning' | 'afternoon' | 'evening' | 'untimed';
type MonthlyReview = Count & {
  month: string; previousMonth: string | null; nextMonth: string | null; periods: (Count & { period: Period })[];
  postponed: { id: string; title: string; date: string; postponeCount: number; done: boolean }[];
};
const periods: Record<Period, [Key, Key?]> = {
  morning: ['reviewMorning', 'reviewMorningHours'], afternoon: ['reviewAfternoon', 'reviewAfternoonHours'],
  evening: ['reviewEvening', 'reviewEveningHours'], untimed: ['reviewUntimed'],
};
const text = (date: Date, options: Intl.DateTimeFormatOptions) => date.toLocaleDateString(getLang() === 'zh' ? 'zh-CN' : 'en-US', options);
const Meter = ({ percent }: { percent: number | null }) => <div className="meter" aria-hidden><i style={{ width: `${percent ?? 0}%` }} /></div>;

export function Review() {
  const navigate = useNavigate();
  const { key, state } = useLocation();
  // 直接打开的没有上一页，返回去设置页。翻月会换掉地址，所以要带着走
  const direct = key === 'default' || state?.direct === true;
  // 正在看的月份写在地址里：从任务详情返回、刷新，都还是这个月。没写、写错了就由服务端按用户时区给当月
  const written = useSearchParams()[0].get('month');
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(written ?? '') ? written : null;
  const { data, error, reload } = useLoad<MonthlyReview>(`/tasks/review${month ? `?month=${encodeURIComponent(month)}` : ''}`);
  useComeback(reload);
  useChanged(useChat().replies, reload); // 主页那句回完了，可能打了勾
  const first = new Date(`${data?.month ?? month}-01T00:00:00`); // 还没取到时先写要去的月份
  // 翻月换掉当前地址，按一次返回就离开这一页
  const arrow = (label: Key, sign: string, to?: string | null) => (
    <button aria-label={t(label)} disabled={!to} onClick={() => navigate(`/review?month=${to}`, { replace: true, state: { direct } })}>{sign}</button>
  );
  const now = data?.nextMonth === null; // 后面没有可翻的月份，看的就是当月
  return (
    <div className="page">
      <PageHeader title={t('reviewTitle')} onBack={direct ? () => navigate('/settings', { replace: true }) : undefined} />
      <div className="plugins review">
        <div className="row between">
          {arrow('prevMonth', '‹', data?.previousMonth)}
          <h2>{!isNaN(first.getTime()) && text(first, { year: 'numeric', month: 'long' })}</h2>
          {arrow('nextMonth', '›', data?.nextMonth)}
        </div>
        {error && <p className="error">{error} <button onClick={() => void reload()}>{t('retry')}</button></p>}
        {!data && !error && <p className="weak">{t('loading')}</p>}
        {data?.planned === 0 && <div className="empty"><b>{t('reviewEmpty')}</b><span className="weak">{t('reviewEmptyHint')}</span></div>}
        {data !== undefined && data.planned > 0 && (
          <>
            <div className="card">
              {now && <div className="weak">{t('reviewSoFar')}</div>}
              <div className="percent">{data.percent}%</div>
              <div>{t('reviewTotal', { planned: data.planned, done: data.done })}</div>
              <Meter percent={data.percent} />
              <div className="weak">{t(now ? 'reviewHintNow' : 'reviewHintPast')}</div>
            </div>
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
      </div>
    </div>
  );
}
