import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api, onSignedOut, onTestSessionLost, tokens, tokenSubject } from './api';
import { t, useLang } from './i18n';
import { afterSignIn, needsTerms } from './session';
import { Settings as SettingsPatch, User } from './types';
import { ChatProvider } from './chat/store';
import { Forgot, Login, Register } from './pages/Auth';
import { Legal, Reconfirm } from './pages/Legal';
import { Home } from './pages/Home';
import { TaskPage } from './pages/TaskPage';
import { Settings } from './pages/Settings';
import { Onboarding } from './pages/Onboarding';

export function App() {
  useLang(); // 语言变化时整棵树重新渲染，输入框内容保留
  const [user, setUser] = useState<User | null | undefined>(tokens.has() ? undefined : null);
  const [terms, setTerms] = useState<string | null>(null);
  const [error, setError] = useState('');
  const userId = useRef<string | null>(null);
  const version = useRef(0); // 资料每变一次加一：之前发出的读取作废
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const [registered, setRegistered] = useState(false); // 刚在本页注册、还没做完引导
  const navigate = useNavigate();
  const location = useLocation();

  const signedOut = useCallback(() => {
    userId.current = null;
    setUser(null);
    setRegistered(false);
  }, []);
  // 请求返回时还是同一个账号才算数
  const current = useCallback((id: string) => userId.current === id && (tokenSubject() ?? id) === id, []);
  const refreshUser = useCallback(async () => {
    const id = userId.current;
    if (id === null) return;
    const asked = ++version.current;
    const next = await api<User>('/users/me').catch(() => null); // 取不到就继续用现在的
    if (next?.id === id && asked === version.current && current(id)) setUser(next);
  }, [current]);
  // 逐个发送，后改的后到；只把这次改的字段并进现有资料
  const saveSettings = useCallback((patch: SettingsPatch): Promise<void> => {
    const id = userId.current!;
    const job = saving.current.catch(() => {}).then(async () => {
      if (!current(id)) throw new Error('account changed');
      version.current++;
      const { user: saved } = await api<{ user: User }>('/users/me/settings', 'PATCH', patch);
      if (!current(id)) return;
      version.current++;
      const keys = Object.keys(patch) as (keyof User)[];
      if (patch.language) keys.push('assistantName'); // 默认的秘书名字随语言变
      setUser((u) => u && { ...u, ...Object.fromEntries(keys.map((k) => [k, saved[k]])) });
    });
    saving.current = job;
    return job;
  }, [current]);

  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') void refreshUser(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [refreshUser]);
  const signedIn = useCallback(async (u: User) => {
    await afterSignIn(u);
    const version = await needsTerms(u.id);
    // 等待期间退出了或换了账号（含别的标签页）：这份结果作废
    if (!tokens.has()) return signedOut();
    const owner = tokenSubject();
    if (owner && owner !== u.id) return;
    userId.current = u.id;
    setTerms(version);
    setUser(u);
  }, [signedOut]);
  const restore = useCallback(() => {
    const asked = tokenSubject();
    api<User>('/users/me').then(signedIn, (e: Error) => {
      if (!tokens.has()) return signedOut();
      // 期间换了账户：这个失败是上一个账户的
      if (tokenSubject() === asked) setError(e.message);
    });
  }, [signedIn, signedOut]);
  const reload = useCallback(() => {
    userId.current = null; // 重读期间又换回原账号时，storage 事件不能当作没变
    setUser(undefined); // 先卸掉原账号的页面
    setRegistered(false);
    setError('');
    restore();
  }, [restore]);

  useEffect(() => {
    onSignedOut(signedOut);
    if (tokens.has()) restore();
  }, [restore, signedOut]);
  useEffect(() => {
    onTestSessionLost(() => {
      navigate('/');
      reload();
    });
  }, [navigate, reload]);

  // 别的标签页退出、登录或换了账号；同一账号续期令牌不处理
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== null && e.key !== 'access') return;
      if (!tokens.has()) return signedOut();
      if (userId.current !== null && tokenSubject() === userId.current) return;
      if (userId.current !== null) navigate('/'); // 原账号的任务详情等地址对新账号没有意义
      reload();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [navigate, reload, signedOut]);

  const logout = () => {
    void api('/auth/logout', 'POST').catch(() => {});
    tokens.clear();
    signedOut();
  };
  const done = async (u: User) => {
    setRegistered(false);
    await signedIn(u);
    navigate('/');
  };
  const registeredDone = async (u: User) => {
    setRegistered(true);
    await signedIn(u);
    navigate('/onboarding');
  };

  if (location.pathname === '/legal/terms') return <Legal key="terms" type="terms" />;
  if (location.pathname === '/legal/privacy') return <Legal key="privacy" type="privacy" />;
  if (user === undefined) {
    return <div className="auth">{error ? <>{error}<button onClick={() => { setError(''); restore(); }}>{t('retry')}</button></> : t('loading')}</div>;
  }
  if (!user) {
    return (
      <Routes>
        <Route path="/login" element={<Login onDone={done} notice={location.state?.reset} />} />
        <Route path="/register" element={<Register onDone={registeredDone} />} />
        <Route path="/forgot-password" element={<Forgot />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }
  // 资料先到、地址还没跳时停在注册页或确认页：由这里决定去向
  const landing = <Navigate to={registered ? '/onboarding' : '/'} replace />;
  if (terms) {
    return (
      <Routes>
        <Route path="/legal/reconfirm" element={<Reconfirm userId={user.id} version={terms} onDone={() => setTerms(null)} />} />
        <Route path="*" element={<Navigate to="/legal/reconfirm" replace />} />
      </Routes>
    );
  }
  return (
    <ChatProvider key={user.id}>
      <Routes>
        <Route path="/" element={<Home user={user} />} />
        <Route path="/settings" element={<Settings user={user} save={saveSettings} onLogout={logout}
          onDeleted={() => { tokens.clear(); signedOut(); }} />} />
        <Route path="/onboarding" element={<Onboarding save={saveSettings}
          onDone={() => { setRegistered(false); navigate('/', { replace: true }); }} />} />
        <Route path="/register" element={landing} />
        <Route path="/legal/reconfirm" element={landing} />
        <Route path="/task/:id" element={<TaskPage user={user} />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </ChatProvider>
  );
}
