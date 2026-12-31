import { Link } from 'react-router-dom';
import { getLang, Key, t } from '../i18n';

export type ReviewGoal = { id: string; title: string; level: number; periodEnd: string; outcome: string; note: string | null };
export type GoalCounts = { total: number; achieved: number; unconfirmed: number };

const levels = ['reviewGoalYear', 'reviewGoalMonth', 'reviewGoalWeek'] as const;
const outcomes: Record<string, Key> = {
  achieved: 'reviewGoalAchieved', missed: 'reviewGoalMissed', unconfirmed: 'reviewGoalUnconfirmed', ongoing: 'reviewGoalOngoing',
};

function line({ level, periodEnd, note }: ReviewGoal) {
  const date = new Date(`${periodEnd}T00:00:00`).toLocaleDateString(getLang() === 'zh' ? 'zh-CN' : 'en-US', { month: 'short', day: 'numeric' });
  const what = { level: t(levels[level - 1]), date };
  return note ? t('reviewGoalLineNote', { ...what, note }) : t('reviewGoalLine', what);
}

// 这个月到期的年、月、周目标。只能看，结果要跟秘书说。个数用服务端数的：最多只列 20 个，自己数会漏。now：看的是当月
export function ReviewGoals({ goals, counts, now }: { goals: ReviewGoal[]; counts: GoalCounts; now: boolean }) {
  if (!counts.total) return now && <><h3>{t('reviewGoalsTitleNone')}</h3><div className="card weak">{t('reviewGoalsHint')}</div></>;
  const listed = goals.filter((x) => x.outcome in outcomes); // 不认识的结果跳过，算在没列出来的里面
  const more = counts.total - listed.length;
  return (
    <>
      <h3>{t('reviewGoalsTitle', { achieved: counts.achieved, total: counts.total })}</h3>
      <ul className="card group list goals">
        {listed.map((x) => (
          <li key={x.id}>
            {/* 标签也放在链接里：读屏时一个目标念成一项 */}
            <Link className="open" to={`/task/${x.id}`}>
              <span className="grow">{x.title}<span className="weak">{line(x)}</span></span>
              <span className={`tag ${x.outcome}`}>{t(outcomes[x.outcome])}</span>
            </Link>
          </li>
        ))}
        {more > 0 && <li className="weak">{t('reviewGoalsMore', { count: more })}</li>}
        {counts.unconfirmed > 0 && <li className="weak">{t('reviewGoalsUnconfirmed', { count: counts.unconfirmed })}</li>}
      </ul>
    </>
  );
}
