import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { record } from '../analytics/usage';
import { LOGIN_URL } from '../api';
import { Avatar } from '../avatar';
import { Calendar } from '../calendar/Calendar';
import { todayKey } from '../calendar/model';
import { Chat } from '../chat/Chat';
import { InlineChat } from '../chat/InlineChat';
import { useChat } from '../chat/store';
import { useComeback } from '../comeback';
import { t } from '../i18n';
import { User } from '../types';

function useWide() {
  const query = '(min-width: 900px)';
  const [wide, setWide] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const media = matchMedia(query);
    const update = () => setWide(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return wide;
}

type View = { tab: 'chat' | 'calendar'; date?: string }; // date 为空表示今天
// 进详情页再返回时停在原来的标签和日期；刷新页面后回到默认
let saved: View & { userId?: string } = { tab: 'chat' };

export function Home({ user }: { user: User }) {
  const wide = useWide();
  const { open, refresh, draft } = useChat();
  // 从别的页面写进来一句的（插件详情页的「开始练」）：停在聊天，日历也回到今天，不然秘书会当成从选着的那天开始
  const [view, setView] = useState<View>(() => (saved.userId === user.id && !draft[0].fresh ? saved : { tab: 'chat' }));
  useEffect(() => { saved = { ...view, userId: user.id }; }, [view, user.id]);
  const { tab, date = todayKey() } = view;
  const [taps, setTaps] = useState(0); // 已经在聊天了，又点了几次「聊天」
  // 资料刷新不重新问候：只在进主页时读一次最新的
  const latest = useRef(user);
  useEffect(() => { latest.current = user; });
  useEffect(() => { void open(latest.current); }, [open, user.id]);
  useComeback(() => {
    refresh(user);
    setView((v) => (v.date === todayKey() ? { ...v, date: undefined } : v)); // 前一晚点的「明天」，今天起就是「今天」
  });

  return (
    <div className="app">
      <header className="bar row between">
        <div className="row">
          <Avatar kind="assistant" id={user.assistantAvatar} size={36} />
          <h2>{user.assistantName}</h2>
        </div>
        <div className="entries">
          {/* 窄屏放不下网址，换成图标 */}
          {wide ? <a href={LOGIN_URL}>curryxu.com</a> : (
            <a className="homeicon" href={LOGIN_URL} aria-label={t('siteHome')} title={t('siteHome')}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M3 11l9-8 9 8M5 10v10h14V10" />
              </svg>
            </a>
          )}
          <Link to="/plugins">{t('pluginsTitle')}</Link>
          <Link to="/settings">{user.nickname || t('defaultNickname')}</Link>
        </div>
      </header>
      {!wide && (
        <nav className="row bar tabs">
          {(['chat', 'calendar'] as const).map((x) => (
            <button key={x} aria-pressed={tab === x} onClick={() => {
              if (x === 'chat' && tab === 'chat') return setTaps((n) => n + 1);
              if (x === 'calendar' && tab !== x) record('calendar_viewed', { view: 'month' });
              setView((v) => ({ ...v, tab: x }));
            }}>
              {t(x === 'chat' ? 'tabChat' : 'tabCalendar')}
            </button>
          ))}
        </nav>
      )}
      {/* 两栏各占固定位置，跨过 900 像素时不重建 */}
      <div className={wide ? 'cols' : 'cols narrow'}>
        {(wide || tab === 'calendar') && (
          <div className="side"><Calendar date={date} setDate={(d) => setView((v) => ({ ...v, date: d === todayKey() ? undefined : d }))} /></div>
        )}
        {!wide && tab === 'calendar' && (
          <InlineChat context={{ type: 'calendar', date }} hint={t('hintDay')} draft={draft} user={user} />
        )}
        {(wide || tab === 'chat') && (
          <Chat home taps={taps} user={user} context={wide ? { type: 'calendar', date } : undefined} hint={t(wide ? 'hintDay' : 'inputHint')} draft={draft} />
        )}
      </div>
    </div>
  );
}
