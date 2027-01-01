import { ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { usage } from './analytics/usage';
import { dropDrafts } from './builder/tabDraft';
import { api, ApiError, logout, onSignedOut, onTestSessionLost, testMode, toLogin } from './api';
import { Comebacks, watchComeback } from './comeback';
import { getLang, Lang, setLang, t, useLang } from './i18n';
import { AppNav } from './nav/AppNav';
import { useTrackFrom } from './nav/cameFrom';
import { SiteHeader } from './nav/SiteHeader';
import { pageTemplate } from './pageTemplate';
import { accountLanguage, afterSignIn } from './session';
import { Settings as SettingsPatch, User } from './types';
import { dropOrders } from './billing/lastOrder';
import { ChatProvider } from './chat/store';
import { Home } from './pages/Home';
import { TaskPage } from './pages/TaskPage';
import { Settings } from './pages/Settings';
import { Onboarding } from './pages/Onboarding';
import { Feedback } from './pages/Feedback';
import { About } from './pages/About';
import { Ask } from './pages/Ask';
import { Billing } from './pages/Billing';
import { PluginBuilder } from './pages/PluginBuilder';
import { PluginDetail } from './pages/PluginDetail';
import { PluginPage } from './pages/PluginPage';
import { Plugins } from './pages/Plugins';
import { Review } from './pages/Review';
import { Reminders } from './reminders/Reminders';
import { TestBanner } from './TestBanner';

export function App() {
  useLang(); // 语言变化时整棵树重新渲染，输入框内容保留
  // 有没有登录要问服务端（Cookie 脚本读不到）。null 表示正在去登录页
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [error, setError] = useState('');
  const userId = useRef<string | null>(null);
  const version = useRef(0); // 资料每变一次加一：之前发出的读取作废
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const switching = useRef(false);
  const testing = useRef(false); // 当前页面显示的是不是测试账户
  const [language] = useState(accountLanguage);
  const session = useRef(0); // 换账户加一：上一个账户排队中的保存作废
  // 清空测试数据后整页重建；flash 是该显示「已清空」的那个地址
  const [data, setData] = useState<{ v: number; flash?: string }>({ v: 0 });
  const [sent, setSent] = useState(false); // 反馈刚提交成功，回到设置页提示一次
  const [comebacks, setComebacks] = useState(0);
  const navigate = useNavigate();
  const location = useLocation();
  useTrackFrom();

  const resetQueue = useCallback(() => {
    session.current++;
    saving.current = Promise.resolve(); // 上一个账户没回来的保存不能堵住下一个
    setData((d) => ({ v: d.v })); // 上一个账户的提示不带过来
    setSent(false);
  }, []);
  // 续期被拒也走这里：账号可能已在别处注销（分不出来），本机的使用统计数据一并清掉
  const signedOut = useCallback(() => {
    usage.tracker?.forgetAll();
    resetQueue();
    userId.current = null;
    language.signedOut();
    setUser(null);
    toLogin();
  }, [resetQueue, language]);
  // 请求返回时还是同一个账号才算数
  const current = useCallback((id: string) => userId.current === id, []);
  // 逐个发送，后改的后到；只把这次改的字段并进现有资料
  const saveSettings = useCallback((patch: SettingsPatch): Promise<void> => {
    const id = userId.current!;
    const asked = session.current;
    const languageSaved = patch.accountLanguage ? language.saving(id) : undefined; // 点选的当下就算保存中
    const job = saving.current.catch(() => {}).then(async () => {
      if (session.current !== asked || !current(id)) throw new Error('account changed');
      version.current++;
      const { user: saved } = await api<{ user: User }>('/users/me/settings', 'PATCH', patch).catch((e: Error) => {
        // 语言保存失败：保存期间发出的读取也作废，之后新取的资料才以账号为准
        if (patch.accountLanguage && session.current === asked && current(id)) version.current++;
        throw e;
      });
      if (!current(id)) return;
      version.current++;
      const keys = Object.keys(patch) as (keyof User)[];
      if (patch.accountLanguage) {
        language.apply(saved); // 还在保存中，只记下次数
        keys.push('language', 'languageRev', 'assistantName'); // 默认的秘书名字随语言变
      }
      setUser((u) => u && { ...u, ...Object.fromEntries(keys.map((k) => [k, saved[k]])) });
    });
    if (languageSaved) void job.finally(languageSaved).catch(() => {});
    saving.current = job;
    return job;
  }, [current, language]);

  const signedIn = useCallback(async (u: User) => {
    language.apply(u);
    await afterSignIn(u);
    userId.current = u.id;
    testing.current = u.isTestAccount;
    setUser(u);
  }, [language]);
  const restore = useCallback(() => {
    const asked = ++version.current;
    api<User>('/users/me').then(
      (u) => { if (asked === version.current) void signedIn(u); },
      // 续期被拒时请求层已经去了登录页；续期成功后仍是 401 也要显示出来
      (e: ApiError) => { if (asked === version.current) setError(e.message); },
    );
  }, [signedIn]);
  const reload = useCallback(() => {
    resetQueue();
    userId.current = null; // 重读期间又换回原账号时，storage 事件不能当作没变
    setUser(undefined); // 先卸掉原账号的页面
    setError('');
    restore();
  }, [resetQueue, restore]);

  // 账户换了（切换、切回、别的标签页）：旧界面整个卸掉，回主页。switched：新建插件页不拦这一种跳转
  const goHome = useCallback(() => {
    navigate('/', { state: { switched: true } });
    reload();
  }, [navigate, reload]);
  // 返回 true 表示取到了，而且还是同一个账号
  const refreshUser = useCallback(async () => {
    const id = userId.current;
    if (id === null) return false;
    const asked = ++version.current;
    let again = false;
    for (;;) {
      const next = await api<User>('/users/me').catch(() => null); // 取不到就继续用现在的
      if (!next || !current(id)) return false;
      if (next.id !== id) { // 在登录页换了账号：整页按新账号重读（和这期间有没有保存无关）
        goHome();
        return false;
      }
      if (asked !== version.current) return true; // 这期间保存过，取到的已经过时
      const before = getLang();
      language.apply(next);
      setUser(next);
      if (again || getLang() === before) return true;
      again = true; // 语言换了，默认的秘书名字等随请求语言变，再取一次（只一次）
    }
  }, [current, goHome, language]);
  // 先确认还是同一个账号，页面上的各块再重取
  const comeBack = useCallback(async () => {
    const same = await refreshUser();
    if (same) setComebacks((n) => n + 1);
    return same;
  }, [refreshUser]);
  // 只装一次：换了页面，也记得刚才没取到、标签页切走了
  const onBack = useRef(comeBack);
  useEffect(() => { onBack.current = comeBack; });
  useEffect(() => watchComeback(() => onBack.current()), []);
  // 测试数据清空了：账户没变，资料和界面重新加载
  const reloadData = useCallback(async (flash?: string) => {
    const id = userId.current!;
    await refreshUser();
    dropDrafts(id); // 没保存的插件也是测试数据
    setData((d) => ({ v: d.v + 1, flash }));
  }, [refreshUser]);
  // 聊天里清空的：聊天自己重读，这里只管资料和别的标签页（日历、点数随这次回复刷新）。
  // id 是说「清理数据」的那个账户：等回复时可能已经切回自己的账户了
  const resetInChat = useCallback((id: string) => {
    dropDrafts(id);
    localStorage.setItem('testReset', String(Date.now()));
    void refreshUser();
  }, [refreshUser]);

  useEffect(() => {
    onSignedOut(signedOut);
    restore();
  }, [restore, signedOut]);
  useEffect(() => { onTestSessionLost(goHome); }, [goHome]);

  // 别的标签页切换了测试账户、清空了测试数据
  useEffect(() => {
    const sync = () => {
      if (userId.current !== null) navigate('/', { state: { switched: true } }); // 原账号的任务详情等地址对新账号没有意义
      reload();
    };
    const onStorage = (e: StorageEvent) => {
      // 在那边退出登录、注销了：这边正在响的也要停，去登录页。登录过期的不算，等人回来再说
      if (e.key === 'signedOut') {
        if (userId.current === null) return;
        dropDrafts();
        dropOrders();
        // 这个标签页睡着时错过的，醒来才收到：这期间可能又登录了，先问一声
        return void (Date.now() - Number(e.newValue) > 5000 ? comeBack() : signedOut());
      }
      if (e.key === 'testReset') return void (userId.current !== null && testing.current && reloadData());
      if (e.key === null || e.key === 'testMode') sync();
    };
    // 浏览器原样恢复的页面（从第三方的授权页按后退回来），离开期间的通知不一定还会来：自己核对一次
    const onShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      if (userId.current === null) reload(); // 那时登录过期、去了登录页，现在登录好了
      else if (testMode.on() !== testing.current) sync();
      else void comeBack();
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener('pageshow', onShow);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('pageshow', onShow);
    };
  }, [navigate, reload, reloadData, comeBack, signedOut]);

  // 使用统计跟着登录的账号和当前页面走。资料重读中（换了账号）算没有账号：旧账号没发的留着，不发
  useEffect(() => {
    usage.tracker?.setAccount(user?.id ?? null, !!user && user.usageStats !== false && !user.isTestAccount);
  }, [user]);
  useEffect(() => {
    // 没走完引导的，主页马上会转到引导页
    if (user && !(user.needsOnboarding && location.pathname === '/')) usage.tracker?.pageChanged(pageTemplate(location.pathname));
  }, [location.pathname, user]);

  // 退出和注销后本机不留任何账号的记录，别的标签页也一起走
  const goodbye = () => {
    try {
      localStorage.setItem('signedOut', String(Date.now()));
    } catch { /* 浏览器里存不下了：别的标签页要等人回来才知道，这里照样退 */ }
    signedOut();
  };
  const signOut = () => {
    dropDrafts(); // 没保存的插件、去付过的那一单，都不留给下一个人
    dropOrders();
    usage.tracker?.signingOut(); // 在退掉登录之前
    void logout().then(() => {
      usage.tracker?.forgetAll();
      goodbye();
    });
  };
  const deleted = () => {
    dropDrafts();
    dropOrders();
    usage.tracker?.forgetAll();
    testMode.leave();
    goodbye();
  };

  const switchToTest = async () => {
    if (switching.current) return;
    switching.current = true;
    try {
      await api('/test-account/switch', 'POST');
      testMode.enter();
      goHome();
    } finally {
      switching.current = false;
    }
  };
  const switchBack = () => {
    testMode.leave();
    goHome();
  };
  const resetTest = async () => {
    const id = user!.id;
    if (!current(id)) return;
    await api('/test-account/reset', 'POST');
    if (!current(id)) return;
    localStorage.setItem('testReset', String(Date.now()));
    await reloadData(location.key);
  };
  // 和设置页的「语言」同一件事：立即生效；写失败不补写，下次取到资料时以账号为准
  const changeLanguage = (lang: Lang) => {
    setLang(lang, true);
    return saveSettings({ accountLanguage: lang });
  };
  // 登录后的页面都套这一层；是否带横条随账户固定，不会中途改变结构
  const frame = (page: ReactNode) => (
    <div className={user?.isTestAccount ? 'testmode' : undefined}>
      {user?.isTestAccount && <TestBanner onBack={switchBack} />}
      <div className="shell">
        <SiteHeader onLanguage={changeLanguage} />
        {location.pathname !== '/onboarding' && <AppNav user={user!} />}
        <div className="view"><Comebacks value={comebacks}><Reminders />{page}</Comebacks></div>
      </div>
    </div>
  );

  if (!user) {
    return <div className="auth">{error ? <>{error}<button onClick={() => { setError(''); restore(); }}>{t('retry')}</button></> : t('loading')}</div>;
  }
  return (
    <ChatProvider key={`${user.id}:${data.v}`} onReset={() => resetInChat(user.id)}>
      {frame(<Routes>
        <Route path="/" element={user.needsOnboarding ? <Navigate to="/onboarding" replace /> : <Home user={user} />} />
        <Route path="/settings" element={<Settings user={user} save={saveSettings} onLogout={signOut}
          onDeleted={deleted} onExpired={signedOut}
          onSwitchToTest={switchToTest} onSwitchBack={switchBack} onResetTest={resetTest}
          initialNotice={sent ? t('feedbackSent') : data.flash === location.key ? t('resetTestDone') : ''}
          onNoticeShown={() => setSent(false)} />} />
        <Route path="/feedback" element={<Feedback onSent={() => setSent(true)} />} />
        <Route path="/about" element={<About user={user} />} />
        <Route path="/onboarding" element={<Onboarding save={saveSettings}
          onDone={() => { setUser((u) => u && { ...u, needsOnboarding: false }); navigate('/', { replace: true }); }} />} />
        <Route path="/task/:id" element={<TaskPage user={user} />} />
        <Route path="/ask/:id" element={<Ask user={user} />} />
        <Route path="/review" element={<Review user={user} />} />
        <Route path="/billing" element={<Billing userId={user.id} />} />
        <Route path="/plugins" element={<Plugins />} />
        <Route path="/plugins/new" element={<PluginBuilder userId={user.id} />} />
        <Route path="/plugins/:id/edit" element={<PluginBuilder userId={user.id} />} />
        <Route path="/plugins/:id" element={<PluginDetail userId={user.id} />} />
        <Route path="/plugin/:id" element={<PluginPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>)}
    </ChatProvider>
  );
}
