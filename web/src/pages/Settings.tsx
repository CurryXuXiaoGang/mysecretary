import { ReactNode, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, tokenSubject } from '../api';
import { AI_AVATARS, Avatar, AvatarKind, USER_AVATARS } from '../avatar';
import { useLoad } from '../calendar/useLoad';
import { Dialog } from '../Dialog';
import { getLang, Key, Lang, setLang, t } from '../i18n';
import { TimeRow } from '../TimeRow';
import { Settings as Patch, User } from '../types';

const times = [
  ['morningGreetingTime', 'morningTime'], ['nightSummaryTime', 'nightTime'], ['sleepStartTime', 'sleepStart'],
  ['sleepEndTime', 'sleepEnd'], ['workStartTime', 'workStart'], ['workEndTime', 'workEnd'],
] as const;

type Open = 'nickname' | 'assistantName' | AvatarKind | 'habit' | 'logout' | 'delete' | null;
type Props = {
  user: User;
  save: (patch: Patch) => Promise<void>;
  onLogout: () => void;
  onDeleted: () => void;
  accountRows?: ReactNode; // 账户分组里排在退出之前的行
};

export function Settings({ user, save, onLogout, onDeleted, accountRows }: Props) {
  const [open, setOpen] = useState<Open>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const quota = useLoad<{ balance: number }>('/billing/quota');
  const close = () => setOpen(null);
  const show = (what: Open) => { setError(''); setNotice(''); setOpen(what); };
  const apply = (patch: Patch) => {
    setError('');
    setNotice('');
    return save(patch).catch((e: Error) => { setError(t('saveFailed')); throw e; });
  };
  const remove = async () => {
    close();
    // 别处刚换了账号：不能删到另一个账号上
    if ((tokenSubject() ?? user.id) !== user.id) return;
    try {
      await api('/users/me', 'DELETE');
      onDeleted();
    } catch {
      setError(t('deleteFailed'));
    }
  };
  const row = (label: string, what: Open, value?: ReactNode, danger?: boolean) => (
    <button className={danger ? 'kv error' : 'kv'} onClick={() => show(what)}>
      <span>{label}</span><span className="weak" aria-hidden={!value}>{value ?? '›'}</span>
    </button>
  );
  const nickname = user.nickname || t('defaultNickname');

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
        <div className="kv">
          <span>{quota.data ? t('balance', { balance: quota.data.balance }) : quota.error ?? t('loading')}</span>
          <span className="weak">{t('topUpInApp')}</span>
        </div>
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
            setLang(lang, true); // 立即生效，写回失败时下次登录再同步
            void apply({ language: lang }).catch(() => {});
          }}>
            <option value="zh">简体中文</option>
            <option value="en">English</option>
          </select>
        </label>
      </div>
      <div className="card group">
        <Link className="kv" to="/legal/terms"><span>{t('termsTitle')}</span><span className="weak" aria-hidden>›</span></Link>
        <Link className="kv" to="/legal/privacy"><span>{t('privacyTitle')}</span><span className="weak" aria-hidden>›</span></Link>
      </div>
      <div className="card group">
        {accountRows}
        {row(t('logoutRow'), 'logout')}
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
      {open === 'habit' && <HabitDialog userId={user.id} onClose={close} onCleared={() => { close(); setNotice(t('habitCleared')); }} />}
      {open === 'logout' && (
        <Confirm title={t('logoutRow')} body={t('logoutConfirm')} action={t('logout')} onClose={close} onConfirm={onLogout} />
      )}
      {open === 'delete' && (
        <Confirm title={t('deleteAccount')} body={t('deleteWarning')} action={t('deleteConfirm')} danger onClose={close}
          onConfirm={() => void remove()} />
      )}
    </div>
  );
}

function Confirm(p: { title: string; body: string; action: string; danger?: boolean; onClose: () => void; onConfirm: () => void }) {
  return (
    <Dialog title={p.title} onClose={p.onClose}>
      <p>{p.body}</p>
      <div className="actions">
        <button onClick={p.onClose} autoFocus>{t('cancel')}</button>
        <button className={p.danger ? 'error' : undefined} onClick={p.onConfirm}>{p.action}</button>
      </div>
    </Dialog>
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
  return (
    <Dialog title={p.title} onClose={p.onClose}>
      <form onSubmit={(e) => {
        e.preventDefault();
        const name = value.trim();
        const problem = nameProblem(name);
        if (problem) return setError(t(problem));
        setBusy(true);
        setError('');
        p.save(name).then(p.onClose, () => { setBusy(false); setError(t('saveFailed')); });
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

function HabitDialog({ userId, onClose, onCleared }: { userId: string; onClose: () => void; onCleared: () => void }) {
  const { data, error, reload } = useLoad<{ habit: string | null }>('/users/me/habit');
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);
  const clear = async () => {
    if (busy.current || (tokenSubject() ?? userId) !== userId) return;
    busy.current = true;
    setFailed(false);
    try {
      await api('/users/me/habit', 'DELETE');
      onCleared();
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
