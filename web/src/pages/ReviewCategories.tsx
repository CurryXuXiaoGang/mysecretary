import { FormEvent, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { record } from '../analytics/usage';
import { api, ApiError, authFetch } from '../api';
import { useLoad } from '../calendar/useLoad';
import { useChat } from '../chat/store';
import { useChanged } from '../comeback';
import { Dialog } from '../Dialog';
import { Key, t } from '../i18n';
import { onTap } from '../onTap';
import { useMounted } from '../useMounted';
import { goalKinds } from './reviewText';

// 自带的大类，「其他」在最后；接口里别的值是用户自己的大类名，原样显示
const majors: Record<string, Key> = {
  work: 'reviewMajorWork', growth: 'reviewMajorGrowth', health: 'reviewMajorHealth', mind: 'reviewMajorMind', family: 'reviewMajorFamily',
  social: 'reviewMajorSocial', finance: 'reviewMajorFinance', chores: 'reviewMajorChores', leisure: 'reviewMajorLeisure', other: 'reviewMajorOther',
};
// hasOwn：自己起的名字可能和对象自带的属性同名
const majorName = (major: string | null) => (major === null ? t('reviewMajorNone') : Object.hasOwn(majors, major) ? t(majors[major]) : major);

type Item = {
  title: string; count: number; minutes: number; major: string | null; sub: string | null; taskIds: string[];
  sameName: number; // 同名的事一共几件（不只这一期），改分类时一起改
  goal: { goalId: string; title: string; guessed: boolean } | null;
  goalCount: number; // 算在几个目标里，goal 是第一个
};
type Totals = { count: number; minutes: number };
type MajorGroup = Totals & { major: string | null; items: Item[] };
type CategoryView = {
  period: string; total: Totals & { untimed: number }; pending: number; estimatedPoints: number;
  shared?: number; // 同时算在几个目标里的有几件
  goals: (Totals & { goalId: string; title: string; level: number; items: Item[] })[];
  others: MajorGroup[]; categories: MajorGroup[]; subs: Record<string, string[]>;
  majors: string[]; // 用户自己的大类
};
type Group = Totals & { id: string; name: string; kind?: Key; items: Item[] };

function time(minutes: number) {
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return !h ? t('reviewTimeMinutes', { m }) : m ? t('reviewTimeHoursMinutes', { h, m }) : t('reviewTimeHours', { h });
}
// 0 分钟（都没写时长）只写件数
const amount = (x: Totals) => (x.minutes ? t('reviewTimeLine', { count: x.count, time: time(x.minutes) }) : t('reviewTimeCount', { count: x.count }));

// 这一期打勾的事花在哪：按目标或按分类看，点了「AI 归类」才调模型。
// 外面用周期编号做 key：换了周期，正在归类的就停下。review 换了一份（打勾、记目标结果、聊天回完）就安静地重取
export function ReviewCategories({ period, review }: { period: string; review: unknown }) {
  const { data, error, status, reload, put } = useLoad<CategoryView>(`/review-categories?period=${period}`);
  const { refresh } = useChat();
  const [byGoal, setByGoal] = useState(true);
  const [open, setOpen] = useState<string[]>([]);
  const [sorting, setSorting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<{ reason: string; noCredits?: boolean; seen?: string }>(); // seen：出错时显示的那份内容
  const [editing, setEditing] = useState<Item>();
  const mounted = useMounted();
  const cost = useId();
  useChanged(review, () => void reload());
  // 之后读到的内容变了，上次的原因就过时了；读到一样的（点数不够时顺手重取的那次）照样留着
  const shown = data && JSON.stringify(data);
  if (failure && shown) {
    if (failure.seen === undefined) setFailure({ ...failure, seen: shown });
    else if (failure.seen !== shown) setFailure(undefined);
  }

  // 一次只归一批：少了还没归完就接着请求；离开这一页、换了周期就停
  const sort = async (pending: number) => {
    setSorting(true);
    setFailure(undefined);
    try {
      for (let left = pending; mounted.current;) {
        const res = await authFetch('/review-categories/classify', { method: 'POST', body: JSON.stringify({ period }), signal: AbortSignal.timeout(60_000) });
        const next: CategoryView = await res.json();
        refresh(); // 扣了点。已经走开了也要重取
        if (!mounted.current) return;
        put(next);
        if (next.pending <= 0 || next.pending >= left) break;
        left = next.pending;
      }
    } catch (e) {
      const why = e as ApiError, noCredits = why.code === 'INSUFFICIENT_CREDITS';
      refresh(); // 断网、超时的那一批可能其实归好扣过点了
      if (mounted.current) await reload(); // 先取到最新的，原因是对着它说的
      setFailure({ reason: why.status === 404 ? t('errorGeneric') : why.message, noCredits });
    }
    setSorting(false);
  };

  const answer = async (item: Item, accept: boolean) => {
    setSaving(true);
    setFailure(undefined);
    let reason = '';
    try {
      await api('/review-categories/goal', 'POST', { taskIds: item.taskIds, goalId: item.goal!.goalId, accept });
    } catch (e) {
      reason = (e as Error).message;
    }
    await reload(); // 没成功也重取：请求可能已经在服务端生效
    if (reason) setFailure({ reason });
    setSaving(false);
  };

  if (!data?.total?.count) {
    // 没取到过：旧服务端没有这个接口就不显示，别的写原因
    if (data || !error || status === 404) return null;
    return (
      <>
        <h3>{t('reviewTimeTitle')}</h3>
        <div className="cats card">
          <p className="error">{error}</p>
          <button type="button" className="outlined" onClick={() => void reload()}>{t('retry')}</button>
        </div>
      </>
    );
  }

  const byMajor = (x: MajorGroup): Group => ({ ...x, id: x.major === null ? 'unsorted' : `major:${x.major}`, name: majorName(x.major) });
  const groups: Group[] = byGoal
    ? [...data.goals.map((x) => ({ ...x, id: `goal:${x.goalId}`, name: x.title, kind: goalKinds[x.level] })), ...data.others.map(byMajor)]
    : data.categories.map(byMajor);
  // 全是 0 分钟（都没写时长）时按件数画
  const size = groups.some((x) => x.minutes > 0) ? 'minutes' : 'count';
  const most = Math.max(...groups.map((x) => x[size]));
  // 按分类看时没有目标那一层：猜的要写出猜的是哪个，才知道「对」认的是什么；算在几个目标里的写第一个加个数
  const goalName = ({ goal, goalCount }: Item) => goal && (goalCount > 1 ? t('reviewTimeGoalMore', { title: goal.title, count: goalCount }) : goal.guessed && goal.title);
  const line = (x: Item) => [amount(x), byGoal && x.major !== null && majorName(x.major), x.sub, !byGoal && goalName(x)]
    .filter(Boolean).join(' · ');

  return (
    <div className="cats">
      <h3>{t('reviewTimeTitle')}</h3>
      {/* 组多了按钮会被顶出屏幕，进度在这里也写一遍；读屏只念按钮那一处 */}
      {sorting && data.pending > 0 && <div className="weak" aria-hidden="true">{t('reviewSorting', { count: data.pending })}</div>}
      <div className="weak">{data.total.minutes ? t('reviewTimeTotal', { count: data.total.count, time: time(data.total.minutes) }) : t('reviewTimeTotalCount', { count: data.total.count })}</div>
      {data.total.untimed > 0 && <div className="weak">{t('reviewTimeUntimed', { count: data.total.untimed })}</div>}
      <div className="tabs row">
        <button type="button" aria-pressed={byGoal} onClick={() => setByGoal(true)}>{t('reviewTimeByGoal')}</button>
        <button type="button" aria-pressed={!byGoal} onClick={() => setByGoal(false)}>{t('reviewTimeByCategory')}</button>
      </div>
      {byGoal && !!data.shared && <div className="weak">{t('reviewTimeShared', { count: data.shared })}</div>}
      <ul className="card group list">
        {groups.map((group) => {
          const shown = open.includes(group.id);
          return (
            <li key={group.id}>
              <button type="button" className="open cathead" aria-expanded={shown}
                onClick={() => setOpen((all) => (shown ? all.filter((x) => x !== group.id) : [...all, group.id]))}>
                <span className="catline">
                  <span><b>{group.name}</b>{group.kind && <span className="weak">{t(group.kind)}</span>}</span>
                  <span className="weak">{amount(group)}</span>
                </span>
                <span className="meter" aria-hidden><i style={{ display: 'block', width: `${most ? Math.round((group[size] / most) * 100) : 0}%` }} /></span>
              </button>
              {shown && group.items.map((item) => (
                <div className="catitem" key={item.taskIds[0]}>
                  <div className="grow">
                    <span>{item.title}</span>
                    <span className="weak">{line(item)}</span>
                    {item.goal?.guessed && <span><span className="tag">{t('reviewGuess')}</span></span>}
                  </div>
                  <div className="acts">
                    {item.goal?.guessed && (
                      <>
                        <button type="button" className="guess" disabled={saving} onClick={onTap(() => void answer(item, true))}>{t('reviewGuessYes')}</button>
                        <button type="button" className="guess" disabled={saving} onClick={onTap(() => void answer(item, false))}>{t('reviewGuessNo')}</button>
                      </>
                    )}
                    {item.major && <button type="button" className="relabel" onClick={() => setEditing(item)}>{t('reviewRelabel')}</button>}
                  </div>
                </div>
              ))}
            </li>
          );
        })}
      </ul>
      {failure && (
        <p className="error" role="alert">
          {failure.reason}
          {failure.noCredits && <Link to="/billing" onClick={() => record('billing_viewed', { from: 'banner' })}>{t('billingPageTitle')}</Link>}
        </p>
      )}
      {data.pending > 0 && (
        <>
          <button type="button" className="outlined" disabled={sorting} aria-describedby={cost} onClick={onTap(() => void sort(data.pending))}>
            {t(sorting ? 'reviewSorting' : 'reviewSort', { count: data.pending })}
          </button>
          <div id={cost} className="weak">{t('reviewSortCost', { points: data.estimatedPoints })}</div>
        </>
      )}
      {editing && <Relabel item={editing} subs={data.subs} own={data.majors} onClose={() => setEditing(undefined)} onSent={() => void reload()} />}
    </div>
  );
}

// onSent：请求回来了就重取，对话框已经取消掉也要
function Relabel({ item, subs, own, onClose, onSent }: { item: Item; subs: CategoryView['subs']; own: string[]; onClose: () => void; onSent: () => void }) {
  const [major, setMajor] = useState(item.major); // null：新大类，名字在 name 里
  const [name, setName] = useState('');
  const [sub, setSub] = useState(item.sub ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const mounted = useMounted();
  const list = useId();
  const chosen = major ?? name.trim();
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/review-categories/label', 'PUT', { taskId: item.taskIds[0], major: chosen, sub: sub.trim() || null });
      if (mounted.current) onClose();
    } catch (why) {
      setError((why as Error).message);
      setBusy(false);
    }
    onSent(); // 没成功也重取：请求可能已经在服务端生效
  };
  // 换了大类，原来的小类不跟过去；换回来再填上
  const pick = (value: string | null) => {
    setMajor(value);
    setSub(value === item.major ? (item.sub ?? '') : '');
  };
  const chip = (value: string | null, label: string) => (
    <label className="chip" key={JSON.stringify(value)}><input type="radio" name="major" checked={major === value} onChange={() => pick(value)} />{label}</label>
  );
  return (
    <Dialog title={t('reviewRelabel')} onClose={onClose}>
      <p className="weak">{item.title} · {item.sameName > 1 ? t('reviewRelabelMany', { count: item.sameName }) : t('reviewRelabelOne')}</p>
      <form onSubmit={(e) => void save(e)}>
        <div className="chips" role="radiogroup" aria-label={t('reviewRelabelMajor')}>
          {[...Object.keys(majors), ...own].map((x) => chip(x, majorName(x)))}
          {chip(null, t('reviewMajorNew'))}
        </div>
        {major === null && (
          <label className="field"><input aria-label={t('reviewMajorName')} placeholder={t('reviewMajorName')} autoFocus maxLength={20} value={name} onChange={(e) => setName(e.target.value)} /></label>
        )}
        <label className="field"><span className="lab">{t('reviewRelabelSub')}</span><input list={list} maxLength={20} value={sub} onChange={(e) => setSub(e.target.value)} /></label>
        <datalist id={list}>{(major !== null && Object.hasOwn(subs, major) ? subs[major] : []).map((x) => <option key={x} value={x} />)}</datalist>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions">
          <button type="button" onClick={onClose}>{t('cancel')}</button>
          <button disabled={busy || !chosen}>{t('save')}</button>
        </div>
      </form>
    </Dialog>
  );
}
