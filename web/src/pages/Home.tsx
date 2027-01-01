import { useEffect, useLayoutEffect, useRef } from 'react';
import { Calendar } from '../calendar/Calendar';
import { todayKey } from '../calendar/model';
import { Chat } from '../chat/Chat';
import { InlineChat } from '../chat/InlineChat';
import { useChat } from '../chat/store';
import { useComeback } from '../comeback';
import { t } from '../i18n';
import { setHomeView, useHomeView } from '../nav/homeView';
import { useMedia } from '../nav/useMedia';
import { User } from '../types';

export function Home({ user }: { user: User }) {
  const wide = useMedia('(min-width: 900px)');
  const { open, refresh, draft } = useChat();
  const view = useHomeView();
  // 换了账户的，和从别的页面写进来一句的（插件详情页的「开始练」）：停在聊天，日历也回到今天，不然秘书会当成从选着的那天开始
  useLayoutEffect(() => {
    setHomeView((v) => (v.userId === user.id && !draft[0].fresh ? v : { tab: 'chat', userId: user.id, taps: v.taps }));
  }, [user.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const { tab, date = todayKey(), taps } = view;
  // 资料刷新不重新问候：只在进主页时读一次最新的
  const latest = useRef(user);
  useEffect(() => { latest.current = user; });
  useEffect(() => { void open(latest.current); }, [open, user.id]);
  useComeback(() => {
    refresh(user);
    setHomeView((v) => (v.date === todayKey() ? { ...v, date: undefined } : v)); // 前一晚点的「明天」，今天起就是「今天」
  });

  return (
    <div className="app">
      {/* 两栏各占固定位置，跨过 900 像素时不重建 */}
      <div className={wide ? 'cols' : 'cols narrow'}>
        {(wide || tab === 'calendar') && (
          <div className="side"><Calendar date={date} setDate={(d) => setHomeView((v) => ({ ...v, date: d === todayKey() ? undefined : d }))} /></div>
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
