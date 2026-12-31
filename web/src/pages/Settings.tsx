import { ReactNode, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { record } from '../analytics/usage';
import { api, deleteAccount, LOGIN_URL } from '../api';
import { AI_AVATARS, Avatar, AvatarKind, USER_AVATARS } from '../avatar';
import { useLoad } from '../calendar/useLoad';
import { useChat } from '../chat/store';
import { useChanged, useComeback } from '../comeback';
import { Confirm } from '../Confirm';
import { Dialog } from '../Dialog';
import { getLang, Key, Lang, setLang, t } from '../i18n';
import { PluginSummary } from '../plugins/types';
import { RemindSwitch } from '../reminders/RemindHere';
import { TimeRow } from '../TimeRow';
import { Settings as Patch, User } from '../types';
import { useMounted } from '../useMounted';

const times = [
  ['morningGreetingTime', 'morningTime'], ['nightSummaryTime', 'nightTime'], ['sleepStartTime', 'sleepStart'],
  ['sleepEndTime', 'sleepEnd'], ['workStartTime', 'workStart'], ['workEndTime', 'workEnd'],
] as const;

type Open = 'nickname' | 'assistantName' | AvatarKind | 'habit' | 'logout' | 'delete' | 'expired' | 'reset' | null;
type Props = {
  user: User;
  save: (patch: Patch) => Promise<void>;
  onLogout: () => void;
  onDeleted: () => void;
  onExpired: () => void; // 登录已经失效，账号还在
  onSwitchToTest: () => Promise<void>;
  onSwitchBack: () => void;
  onResetTest: () => Promise<void>;
  initialNotice?: string; // 清空后整页重建或从反馈页回来，提示由外面带进来
  onNoticeShown?: () => void;
};

export function Settings({ user, save, onLogout, onDeleted, onExpired, onSwitchToTest, onSwitchBack, onResetTest, initialNotice = '', onNoticeShown }: Props) {
  const [open, setOpen] = useState<Open>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(initialNotice);
  const busy = useRef(new Set<string>()); // 正在进行的账户操作，挡住重复点击
  useEffect(() => { onNoticeShown?.(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const quota = useLoad<{ balance: number; estimatedReplies: number }>('/billing/quota');
  const plugins = useLoad<PluginSummary[]>('/plugins');
  useComeback(() => Promise.all([quota.reload(), plugins.reload()]));
  useChanged(useChat().replies, quota.reload); // 主页那句回完了，点数才扣
  const close = () => setOpen(null);
  const show = (what: Open) => { setError(''); setNotice(''); setOpen(what); };
  const apply = (patch: Patch) => {
    setError('');
    setNotice('');
    return save(patch).catch((e: Error) => { setError(t('saveFailed')); throw e; });
  };
  const once = async (name: string, failure: Key, run: () => Promise<void>) => {
    if (busy.current.has(name)) return;
    busy.current.add(name);
    setError('');
    setNotice('');
    try {
      await run();
    } catch {
      setError(t(failure));
    } finally {
      busy.current.delete(name);
    }
  };
  const remove = () => {
    close();
    void once('delete', 'deleteFailed', async () => {
      // 账号在登录服务里删；返回 false 是登录已失效，账号还在。先说清楚再去登录页，不然看着像已经注销了
      if (await deleteAccount()) onDeleted();
      else setOpen('expired');
    });
  };
  const row = (label: string, what: Open, value?: ReactNode, danger?: boolean) => (
    <button className={danger ? 'kv error' : 'kv'} onClick={() => show(what)}>
      <span>{label}</span><span className="weak" aria-hidden={!value}>{value ?? '›'}</span>
    </button>
  );
  const nickname = user.nickname || t('defaultNickname');
  const chevron = <span className="weak" aria-hidden>›</span>;

  return (
    <div className="page settings">
      <header className="bar row">
        <Link to="/" aria-label={t('back')}>‹</Link>
        <h2>{t('settingsTitle')}</h2>
      </header>
      <div className="row profile">
        <button aria-label={t('changeMyAvatar')} onClick={() => show('user')}>
          <Avatar kind="user" id={user.userAvatar} size={56} />
        </button>
        <button className="name" onClick={() => show('nickname')}>{nickname} ✎</button>
      </div>
      <p className="error" role="alert">{error}</p>
      {notice && <p className="weak" role="status">{notice}</p>}
      <div className="card group">
        <Link className="kv" to="/billing" onClick={() => record('billing_viewed', { from: 'settings' })}>
          <span>
            {quota.data ? t('balance', { balance: quota.data.balance }) : quota.error ?? t('loading')}
            {quota.data && <span className="weak hint">{t('settingsEstimatedReplies', { count: quota.data.estimatedReplies })}</span>}
          </span>
          <span className="pill">{t('settingsTopUp')}</span>
        </Link>
      </div>
      <div className="card group">
        <Link className="kv" to="/review"><span>{t('reviewTitle')}<span className="weak hint">{t('settingsReviewHint')}</span></span>{chevron}</Link>
      </div>
      <div className="card group">
        {row(t('assistantAvatar'), 'assistant', <Avatar kind="assistant" id={user.assistantAvatar} size={32} />)}
        {row(t('assistantName'), 'assistantName', user.assistantName)}
        {row(t('habit'), 'habit')}
      </div>
      <div className="card group">
        {times.map(([field, label]) => (
          <TimeRow key={field} label={t(label)} value={user[field]} save={(v) => apply({ [field]: v })} />
        ))}
        <label className="kv">
          <span>{t('language')}</span>
          {/* 每种语言用它自己的写法 */}
          <select value={getLang()} onChange={(e) => {
            const lang = e.target.value as Lang;
            setLang(lang, true); // 立即生效；写失败不补写，下次取到资料时以账号为准
            void apply({ accountLanguage: lang }).catch(() => {});
          }}>
            <option value="zh">简体中文</option>
            <option value="en">English</option>
          </select>
        </label>
        {!user.isTestAccount && (
          <label className="kv">
            <span>{t('usageStats')}<small className="weak">{t('usageStatsHint')}</small></span>
            <input type="checkbox" role="switch" className="switch" checked={user.usageStats !== false}
              onChange={(e) => void apply({ usageStats: e.target.checked }).catch(() => {})} />
          </label>
        )}
      </div>
      <RemindSwitch test={user.isTestAccount} />
      <div className="card group">
        <Link className="kv" to="/plugins" state={{ from: '/settings' }}><span>
          {t('pluginsTitle')}
          {plugins.data && <span className="weak hint">{t('pluginsInstalledCount', { count: plugins.data.filter((p) => p.installed).length })}</span>}
        </span>{chevron}</Link>
      </div>
      <div className="card group">
        <Link className="kv" to="/feedback"><span>{t('feedback')}</span>{chevron}</Link>
        <Link className="kv" to="/about"><span>{t('aboutUs')}</span>{chevron}</Link>
        <a className="kv" href={`${LOGIN_URL}/legal/terms`} target="_blank" rel="noreferrer"><span>{t('termsTitle')}</span><span className="weak" aria-hidden>›</span></a>
        <a className="kv" href={`${LOGIN_URL}/legal/privacy`} target="_blank" rel="noreferrer"><span>{t('privacyTitle')}</span><span className="weak" aria-hidden>›</span></a>
      </div>
      <div className="card group">
        {!user.isTestAccount && user.canUseTestAccount &&
          <button className="kv" onClick={() => void once('switch', 'switchFailed', onSwitchToTest)}>
            <span>{t('switchToTest')}</span>{chevron}
          </button>}
        {user.isTestAccount
          ? <button className="kv" onClick={onSwitchBack}><span>{t('testBannerSwitchBack')}</span>{chevron}</button>
          : row(t('logoutRow'), 'logout')}
        {user.isTestAccount && row(t('resetTestData'), 'reset', undefined, true)}
        {!user.isTestAccount && row(t('deleteAccount'), 'delete', undefined, true)}
      </div>

      {(open === 'nickname' || open === 'assistantName') && (
        <NameDialog title={t(open === 'nickname' ? 'changeNickname' : 'assistantName')} initial={user[open] ?? ''}
          save={(name) => save({ [open]: name })} onClose={close} />
      )}
      {(open === 'user' || open === 'assistant') && (
        <AvatarDialog kind={open} current={open === 'user' ? user.userAvatar : user.assistantAvatar} onClose={close}
          onPick={(id) => {
            close();
            void apply(open === 'user' ? { userAvatar: id } : { assistantAvatar: id }).catch(() => {});
          }} />
      )}
      {open === 'habit' && <HabitDialog onClose={close} onCleared={() => setNotice(t('habitCleared'))} />}
      {open === 'logout' && (
        <Confirm title={t('logoutRow')} body={t('logoutConfirm')} action={t('logout')} onClose={close} onConfirm={onLogout} />
      )}
      {open === 'delete' && (
        <Confirm title={t('deleteAccount')} body={t('deleteWarning')} action={t('deleteConfirm')} danger onClose={close}
          onConfirm={remove} />
      )}
      {open === 'expired' && (
        <Confirm title={t('deleteAccount')} body={t('deleteExpired')} action={t('goToLogin')} onClose={close} onConfirm={onExpired} />
      )}
      {open === 'reset' && (
        <Confirm title={t('resetTestData')} body={t('resetTestConfirm')} action={t('resetTestAction')} danger onClose={close}
          onConfirm={() => { close(); void once('reset', 'resetTestFailed', onResetTest); }} />
      )}
    </div>
  );
}

// 与 backend/src/users/profile-name.ts 同一套规则
function nameProblem(name: string): Key | null {
  if (!name) return 'nameEnter';
  if (/[\p{Cc}\p{Zl}\p{Zp}]/u.test(name)) return 'nameBadChars';
  return [...name].length > 20 ? 'nameTooLong' : null;
}

function NameDialog(p: { title: string; initial: string; save: (name: string) => Promise<void>; onClose: () => void }) {
  const [value, setValue] = useState(p.initial);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const mounted = useMounted();
  return (
    <Dialog title={p.title} onClose={p.onClose}>
      <form onSubmit={(e) => {
        e.preventDefault();
        const name = value.trim();
        const problem = nameProblem(name);
        if (problem) return setError(t(problem));
        setBusy(true);
        setError('');
        p.save(name).then(() => { if (mounted.current) p.onClose(); }, () => { setBusy(false); setError(t('saveFailed')); });
      }}>
        <input aria-label={p.title} autoFocus value={value} onChange={(e) => setValue(e.target.value)} />
        <p className="error" role="alert">{error}</p>
        <div className="actions">
          <button type="button" onClick={p.onClose}>{t('cancel')}</button>
          <button disabled={busy}>{t('save')}</button>
        </div>
      </form>
    </Dialog>
  );
}

function AvatarDialog(p: { kind: AvatarKind; current: string | null; onClose: () => void; onPick: (id: string) => void }) {
  const list = p.kind === 'user' ? USER_AVATARS : AI_AVATARS;
  const [picked, setPicked] = useState(list.some((a) => a.id === p.current) ? p.current! : list[0].id);
  return (
    <Dialog title={t(p.kind === 'user' ? 'pickMyAvatar' : 'pickAssistantAvatar')} onClose={p.onClose}>
      <div className="avatars">
        {list.map((a) => (
          <label key={a.id}>
            <input type="radio" name="avatar" checked={picked === a.id} onChange={() => setPicked(a.id)} />
            <Avatar kind={p.kind} id={a.id} size={56} />
            <span>{a[getLang()]}</span>
          </label>
        ))}
      </div>
      <div className="actions">
        <button onClick={p.onClose}>{t('cancel')}</button>
        <button onClick={() => p.onPick(picked)}>{t('confirm')}</button>
      </div>
    </Dialog>
  );
}

function HabitDialog({ onClose, onCleared }: { onClose: () => void; onCleared: () => void }) {
  const { data, error, reload } = useLoad<{ habit: string | null }>('/users/me/habit');
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);
  const mounted = useMounted();
  const clear = async () => {
    if (busy.current) return;
    busy.current = true;
    setFailed(false);
    try {
      await api('/users/me/habit', 'DELETE');
      onCleared();
      if (mounted.current) onClose();
    } catch {
      busy.current = false;
      setFailed(true);
      setAsking(false);
    }
  };
  return (
    <Dialog title={t('habit')} onClose={onClose}>
      {error && <p className="error">{error} <button onClick={() => void reload()}>{t('retry')}</button></p>}
      {!data && !error && <p className="weak">{t('loading')}</p>}
      {data && !data.habit && <p>{t('habitEmpty')}</p>}
      {data?.habit && (
        <>
          <p className="notes">{data.habit}</p>
          <p className="weak">{t(asking ? 'habitConfirm' : 'habitClearHint')}</p>
        </>
      )}
      {failed && <p className="error" role="alert">{t('habitClearFailed')}</p>}
      <div className="actions">
        <button onClick={asking ? () => setAsking(false) : onClose}>{t(asking ? 'cancel' : 'close')}</button>
        {data?.habit && <button className="error" onClick={asking ? () => void clear() : () => setAsking(true)}>{t('clear')}</button>}
      </div>
    </Dialog>
  );
}
