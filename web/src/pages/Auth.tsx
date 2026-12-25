import { FormEvent, ReactNode, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, ApiError, tokens } from '../api';
import { Key, Lang, getLang, setLang, t } from '../i18n';
import { agreeTerms, passwordError } from '../session';
import { User } from '../types';
import { AgreementLinks } from './AgreementLinks';

type AuthResult = { accessToken: string; refreshToken: string; user: User };
type Done = (user: User) => Promise<void>;

const emailError = (v: string): Key | null => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()) ? null : 'badEmail');
const codeError = (v: string): Key | null => (/^\d{6}$/.test(v) ? null : 'needCode');

function Shell({ title, onSubmit, children }: { title: string; onSubmit: (e: FormEvent) => void; children: ReactNode }) {
  return (
    <form className="auth" onSubmit={onSubmit} noValidate>
      <div style={{ textAlign: 'right' }}>
        {/* 每种语言用它自己的写法，不随当前语言变化 */}
        <select aria-label="Language / 语言" value={getLang()} onChange={(e) => setLang(e.target.value as Lang, true)}>
          <option value="zh">简体中文</option>
          <option value="en">English</option>
        </select>
      </div>
      <h1>{title}</h1>
      {children}
    </form>
  );
}

const Field = (p: { label: string; value: string; set: (v: string) => void; type?: string; auto?: string }) => (
  <input aria-label={p.label} placeholder={p.label} type={p.type ?? 'text'} autoComplete={p.auto}
    value={p.value} onChange={(e) => p.set(e.target.value)} />
);

function useSubmit() {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (problem: Key | null, action: () => Promise<void>) => {
    if (busy) return;
    if (problem) return setMessage(t(problem));
    setBusy(true);
    setMessage('');
    try {
      await action();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return { message, setMessage, busy, run };
}

export function Login({ onDone, notice }: { onDone: Done; notice?: boolean }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const s = useSubmit();
  return (
    <Shell title={t('appName')} onSubmit={(e) => {
      e.preventDefault();
      void s.run(emailError(email) ?? (password ? null : 'needPassword'), async () => {
        const r = await api<AuthResult>('/auth/login', 'POST', { email: email.trim(), password });
        tokens.save(r.accessToken, r.refreshToken);
        await onDone(r.user);
      });
    }}>
      <p className="weak" style={{ textAlign: 'center' }}>{t('tagline')}</p>
      {notice && <p>{t('forgotDone')}</p>}
      <Field label={t('email')} value={email} set={setEmail} type="email" auto="username" />
      <Field label={t('password')} value={password} set={setPassword} type="password" auto="current-password" />
      <button className="primary" disabled={s.busy}>{t('login')}</button>
      <p className="error" role="alert">{s.message}</p>
      <div className="row between"><Link to="/register">{t('goRegister')}</Link><Link to="/forgot-password">{t('forgot')}</Link></div>
      <div className="row weak" style={{ justifyContent: 'center' }}>
        <Link to="/legal/terms">{t('terms')}</Link><Link to="/legal/privacy">{t('privacy')}</Link>
      </div>
    </Shell>
  );
}

function CodeField(p: { email: string; purpose: string; value: string; set: (v: string) => void;
  blocked: () => Key | null; say: (m: string) => void }) {
  const [wait, setWait] = useState(0);
  const [sending, setSending] = useState(false);
  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);
  const send = async () => {
    const problem = p.blocked();
    if (problem) return p.say(t(problem));
    setSending(true);
    try {
      const r = await api<{ resendAfterSeconds: number }>('/auth/email/send-code', 'POST', { email: p.email.trim(), purpose: p.purpose });
      setWait(r.resendAfterSeconds);
      p.say(t('codeSent'));
    } catch (e) {
      if (e instanceof ApiError && e.retryAfter) setWait(e.retryAfter);
      p.say((e as Error).message);
    } finally {
      setSending(false);
    }
  };
  return (
    <div className="row">
      <Field label={t('code')} value={p.value} set={p.set} auto="one-time-code" />
      <button type="button" disabled={sending || wait > 0} onClick={() => void send()} style={{ whiteSpace: 'nowrap' }}>
        {wait > 0 ? t('resendIn', { seconds: wait }) : t('getCode')}
      </button>
    </div>
  );
}

export function Register({ onDone }: { onDone: Done }) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [nickname, setNickname] = useState('');
  const [password, setPassword] = useState('');
  const [agreed, setAgreed] = useState(false);
  const s = useSubmit();
  const nicknameError = (): Key | null => {
    const n = nickname.trim();
    return !n ? 'needNickname' : [...n].length > 20 ? 'longNickname' : null;
  };
  return (
    <Shell title={t('registerTitle')} onSubmit={(e) => {
      e.preventDefault();
      const problem = (agreed ? null : 'agreeFirst') ?? emailError(email) ?? codeError(code)
        ?? nicknameError() ?? passwordError(password);
      void s.run(problem, async () => {
        const r = await api<AuthResult>('/auth/register', 'POST', { email: email.trim(), code, password, nickname: nickname.trim() });
        tokens.save(r.accessToken, r.refreshToken);
        // 注册时已经勾选过协议：记下版本，不再弹确认页
        try {
          const { termsVersion } = await api<{ termsVersion: string }>('/legal/version');
          await agreeTerms(r.user.id, termsVersion);
        } catch { /* 记不上就在确认页补 */ }
        await onDone(r.user);
      });
    }}>
      <Field label={t('email')} value={email} set={setEmail} type="email" auto="username" />
      <CodeField email={email} purpose="register" value={code} set={setCode} say={s.setMessage}
        blocked={() => (agreed ? emailError(email) : 'agreeFirst')} />
      <Field label={t('nickname')} value={nickname} set={setNickname} />
      <Field label={t('password')} value={password} set={setPassword} type="password" auto="new-password" />
      <label className="weak">
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
        {t('agreePrefix')}<AgreementLinks />
      </label>
      <button className="primary" disabled={s.busy}>{t('registerSubmit')}</button>
      <p role="alert">{s.message}</p>
      <Link to="/login">{t('back')}</Link>
    </Shell>
  );
}

export function Forgot() {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const s = useSubmit();
  const navigate = useNavigate();
  return (
    <Shell title={t('forgotTitle')} onSubmit={(e) => {
      e.preventDefault();
      void s.run(emailError(email) ?? codeError(code) ?? passwordError(password), async () => {
        await api('/auth/password/reset', 'POST', { email: email.trim(), code, newPassword: password });
        navigate('/login', { state: { reset: true } });
      });
    }}>
      <Field label={t('email')} value={email} set={setEmail} type="email" auto="username" />
      <CodeField email={email} purpose="reset_password" value={code} set={setCode} say={s.setMessage} blocked={() => emailError(email)} />
      <Field label={t('newPassword')} value={password} set={setPassword} type="password" auto="new-password" />
      <button className="primary" disabled={s.busy}>{t('forgotTitle')}</button>
      <p role="alert">{s.message}</p>
      <Link to="/login">{t('back')}</Link>
    </Shell>
  );
}
