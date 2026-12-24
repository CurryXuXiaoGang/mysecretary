import { useEffect, useState } from 'react';
import { Calendar } from '../calendar/Calendar';
import { todayKey } from '../calendar/model';
import { Chat } from '../chat/Chat';
import { useChat } from '../chat/store';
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

export function Home({ user, onLogout }: { user: User; onLogout: () => void }) {
  const wide = useWide();
  const [view, setView] = useState<View>(() => (saved.userId === user.id ? saved : { tab: 'chat' }));
  useEffect(() => { saved = { ...view, userId: user.id }; }, [view, user.id]);
  const { tab, date = todayKey() } = view;
  const { open } = useChat();
  useEffect(() => { void open(user); }, [open, user]);

  const calendar = <div className="side"><Calendar date={date} setDate={(d) => setView((v) => ({ ...v, date: d }))} /></div>;
  const chat = <Chat context={wide ? { type: 'calendar', date } : undefined} hint={t(wide ? 'hintDay' : 'inputHint')} />;
  return (
    <div className="app">
      <header className="bar row between">
        <h2>{user.assistantName}</h2>
        <span className="weak">{user.nickname && `${user.nickname} · `}<button onClick={onLogout}>{t('logout')}</button></span>
      </header>
      {!wide && (
        <nav className="row bar tabs">
          {(['chat', 'calendar'] as const).map((x) => (
            <button key={x} aria-pressed={tab === x} onClick={() => setView((v) => ({ ...v, tab: x }))}>
              {t(x === 'chat' ? 'tabChat' : 'tabCalendar')}
            </button>
          ))}
        </nav>
      )}
      <div className="cols">{wide ? <>{calendar}{chat}</> : tab === 'chat' ? chat : calendar}</div>
    </div>
  );
}
