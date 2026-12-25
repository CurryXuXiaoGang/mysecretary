import { ReactNode, useCallback, useEffect, useRef, useState } from 'react';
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
import { Feedback } from './pages/Feedback';
import { About } from './pages/About';
import { PluginDetail } from './pages/PluginDetail';
import { PluginPage } from './pages/PluginPage';
import { Plugins } from './pages/Plugins';
import { TestBanner } from './TestBanner';

export function App() {
  useLang(); // 语言变化时整棵树重新渲染，输入框内容保留
  const [user, setUser] = useState<User | null | undefined>(tokens.has() ? undefined : null);
  const [terms, setTerms] = useState<string | null>(null);
  const [error, setError] = useState('');
  const userId = useRef<string | null>(null);
  const version = useRef(0); // 资料每变一次加一：之前发出的读取作废
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const switching = useRef(false);
  const restoring = useRef<{ subject?: string } | null>(null); // 正在读取谁的资料
  const session = useRef(0); // 换账户加一：上一个账户排队中的保存作废
  // 清空测试数据后整页重建；flash 是该显示「已清空」的那个地址
  const [data, setData] = useState<{ v: number; flash?: string }>({ v: 0 });
  const [registered, setRegistered] = useState(false); // 刚在本页注册、还没做完引导
  const [sent, setSent] = useState(false); // 反馈刚提交成功，回到设置页提示一次
  const navigate = useNavigate();
  const location = useLocation();

  const resetQueue = useCallback(() => {
    session.current++;
    saving.current = Promise.resolve(); // 上一个账户没回来的保存不能堵住下一个
    setData((d) => ({ v: d.v })); // 上一个账户的提示不带过来
    setSent(false);
  }, []);
  const signedOut = useCallback(() => {
    resetQueue();
    userId.current = null;
    restoring.current = null;
    setUser(null);
    setRegistered(false);
  }, [resetQueue]);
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
    const asked = session.current;
    const job = saving.current.catch(() => {}).then(async () => {
      if (session.current !== asked || !current(id)) throw new Error('account changed');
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
    const version = u.isTestAccount ? null : await needsTerms(u.id); // 测试账户不弹协议确认
    // 等待期间退出了或换了账号（含别的标签页）：这份结果作废
    if (!tokens.has()) return signedOut();
    const owner = tokenSubject();
    if (owner && owner !== u.id) return;
    userId.current = u.id;
    setTerms(version);
    setUser(u);
  }, [signedOut]);
  const restore = useCallback(() => {
    const asked = { subject: tokenSubject() };
    restoring.current = asked;
    void api<User>('/users/me').then(signedIn, (e: Error) => {
      if (!tokens.has()) return signedOut();
      // 期间换了账户：这个失败是上一个账户的
      if (tokenSubject() === asked.subject) setError(e.message);
    }).finally(() => { if (restoring.current === asked) restoring.current = null; });
  }, [signedIn, signedOut]);
  const reload = useCallback(() => {
    resetQueue();
    userId.current = null; // 重读期间又换回原账号时，storage 事件不能当作没变
    setUser(undefined); // 先卸掉原账号的页面
    setRegistered(false);
    setError('');
    restore();
  }, [resetQueue, restore]);

  // 账户换了（切换、切回、别的标签页）：旧界面整个卸掉，回主页
  const goHome = useCallback(() => {
    navigate('/');
    reload();
  }, [navigate, reload]);
  // 测试数据清空了：账户没变，资料和界面重新加载
  const reloadData = useCallback(async (flash?: string) => {
    await refreshUser();
    setData((d) => ({ v: d.v + 1, flash }));
  }, [refreshUser]);
  // 聊天里清空的：聊天自己重读，这里只管资料和别的标签页（日历、点数随这次回复刷新）
  const resetInChat = useCallback(() => {
    localStorage.setItem('testReset', String(Date.now()));
    void refreshUser();
  }, [refreshUser]);

  useEffect(() => {
    onSignedOut(signedOut);
    if (tokens.has()) restore();
  }, [restore, signedOut]);
  useEffect(() => { onTestSessionLost(goHome); }, [goHome]);

  // 别的标签页退出、登录或换了账号；同一账号续期令牌不处理
  useEffect(() => {
    const sync = () => {
      if (!tokens.has()) return signedOut();
      const loaded = userId.current !== null ? { subject: userId.current } : restoring.current;
      if (loaded && loaded.subject === tokenSubject()) return; // 还是这个账户，或者正在读的就是它
      if (userId.current !== null) navigate('/'); // 原账号的任务详情等地址对新账号没有意义
      reload();
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'testReset') return void (userId.current !== null && reloadData());
      if (e.key === null || e.key === 'access') sync();
    };
    // 浏览器原样恢复的页面（从第三方的授权页按后退回来），离开期间的通知不一定还会来：自己核对一次
    const onShow = (e: PageTransitionEvent) => { if (e.persisted) sync(); };
    window.addEventListener('storage', onStorage);
    window.addEventListener('pageshow', onShow);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('pageshow', onShow);
    };
  }, [navigate, reload, reloadData, signedOut]);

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

  const switchToTest = async () => {
    if (switching.current) return;
    switching.current = true;
    try {
      const asked = tokenSubject(); // 必须在发请求之前记下
      const next = await api<{ accessToken: string; refreshToken: string }>('/test-account/switch', 'POST');
      if (tokens.enterTest(next.accessToken, next.refreshToken, asked)) goHome();
    } finally {
      switching.current = false;
    }
  };
  const switchBack = () => {
    // 别处已经换过账户、本页还没收到通知：跟过去就行，不能当成没得切回而退出
    if (user && (tokenSubject() ?? user.id) !== user.id) return goHome();
    if (tokens.leaveTest()) goHome();
    else logout();
  };
  const resetTest = async () => {
    const id = user!.id;
    if (!current(id)) return;
    await api('/test-account/reset', 'POST');
    if (!current(id)) return;
    localStorage.setItem('testReset', String(Date.now()));
    await reloadData(location.key);
  };
  // 登录后的页面都套这一层；是否带横条随账户固定，不会中途改变结构
  const frame = (page: ReactNode) => (
    <div className={user?.isTestAccount ? 'testmode' : undefined}>
      {user?.isTestAccount && <TestBanner onBack={switchBack} />}
      {page}
    </div>
  );

  const legal = location.pathname === '/legal/terms' ? 'terms' : location.pathname === '/legal/privacy' ? 'privacy' : null;
  if (legal) return frame(<Legal key={legal} type={legal} />);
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
    return frame(
      <Routes>
        <Route path="/legal/reconfirm" element={<Reconfirm userId={user.id} version={terms} onDone={() => setTerms(null)} />} />
        <Route path="*" element={<Navigate to="/legal/reconfirm" replace />} />
      </Routes>
    );
  }
  return (
    <ChatProvider key={`${user.id}:${data.v}`} onReset={resetInChat}>
      {frame(<Routes>
        <Route path="/" element={<Home user={user} />} />
        <Route path="/settings" element={<Settings user={user} save={saveSettings} onLogout={logout}
          onDeleted={() => { tokens.clear(); signedOut(); }}
          onSwitchToTest={switchToTest} onSwitchBack={switchBack} onResetTest={resetTest}
          initialNotice={sent ? t('feedbackSent') : data.flash === location.key ? t('resetTestDone') : ''}
          onNoticeShown={() => setSent(false)} />} />
        <Route path="/feedback" element={<Feedback onSent={() => setSent(true)} />} />
        <Route path="/about" element={<About user={user} />} />
        <Route path="/onboarding" element={<Onboarding save={saveSettings}
          onDone={() => { setRegistered(false); navigate('/', { replace: true }); }} />} />
        <Route path="/register" element={landing} />
        <Route path="/legal/reconfirm" element={landing} />
        <Route path="/task/:id" element={<TaskPage user={user} />} />
        <Route path="/plugins" element={<Plugins user={user} />} />
        <Route path="/plugins/:id" element={<PluginDetail user={user} />} />
        <Route path="/plugin/:id" element={<PluginPage user={user} />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>)}
    </ChatProvider>
  );
}
