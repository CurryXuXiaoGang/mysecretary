import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api, onSignedOut, onTestSessionLost, tokens, tokenSubject } from './api';
import { t, useLang } from './i18n';
import { afterSignIn, needsTerms } from './session';
import { User } from './types';
import { ChatProvider } from './chat/store';
import { Forgot, Login, Register } from './pages/Auth';
import { Legal, Reconfirm } from './pages/Legal';
import { Home } from './pages/Home';
import { TaskPage } from './pages/TaskPage';

export function App() {
  useLang(); // 语言变化时整棵树重新渲染，输入框内容保留
  const [user, setUser] = useState<User | null | undefined>(tokens.has() ? undefined : null);
  const [terms, setTerms] = useState<string | null>(null);
  const [error, setError] = useState('');
  const userId = useRef<string | null>(null);
  const navigate = useNavigate();
  const location = useLocation();

  const signedOut = useCallback(() => {
    userId.current = null;
    setUser(null);
  }, []);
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
    await signedIn(u);
    navigate('/');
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
        <Route path="/register" element={<Register onDone={done} />} />
        <Route path="/forgot-password" element={<Forgot />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }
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
        <Route path="/" element={<Home user={user} onLogout={logout} />} />
        <Route path="/task/:id" element={<TaskPage user={user} />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </ChatProvider>
  );
}
