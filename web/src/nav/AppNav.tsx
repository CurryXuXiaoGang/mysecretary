import { useLayoutEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { record } from '../analytics/usage';
import { Avatar } from '../avatar';
import { getLang, Key, t } from '../i18n';
import { User } from '../types';
import { setHomeView, useHomeView } from './homeView';
import { useMedia } from './useMedia';

type Section = 'chat' | 'calendar' | 'review' | 'plugins' | 'settings';

function sectionOf(pathname: string, tab: 'chat' | 'calendar'): Section {
  const first = pathname.split('/')[1];
  if (first === 'review') return 'review';
  if (first === 'plugins' || first === 'plugin') return 'plugins';
  if (['settings', 'billing', 'feedback', 'about'].includes(first)) return 'settings';
  return first === 'ask' ? 'chat' : tab; // 任务详情算在主页停着的那一项下
}

// 第二行：秘书自己的几页。900 像素以下聊天、日历分开，代替主页原来的两个标签
export function AppNav({ user }: { user: User }) {
  const wide = useMedia('(min-width: 900px)');
  const { pathname } = useLocation();
  const view = useHomeView();
  const here = sectionOf(pathname, view.tab);
  const list = useRef<HTMLUListElement>(null);
  const lang = getLang();
  // 放不下要横着滑的时候，当前那个得看得见
  useLayoutEffect(() => {
    const box = list.current!, item = box.querySelector<HTMLElement>('[aria-current]');
    if (item) box.scrollLeft = item.offsetLeft - (box.clientWidth - item.offsetWidth) / 2;
  }, [here, wide, lang]);

  const item = (label: Key, to: string, active: boolean, onClick?: () => void) => (
    <li key={label}>
      <Link to={to} aria-current={active ? (pathname === to ? 'page' : 'true') : undefined} onClick={onClick}>{t(label)}</Link>
    </li>
  );
  const home = (tab: 'chat' | 'calendar') => item(tab === 'chat' ? 'tabChat' : 'tabCalendar', '/', here === tab, () => {
    const shown = pathname === '/' && view.tab === tab;
    if (tab === 'calendar' && !shown) record('calendar_viewed', { view: 'month' });
    setHomeView((v) => ({
      ...(v.userId === user.id ? v : { taps: v.taps }), userId: user.id, tab,
      taps: tab === 'chat' && shown ? v.taps + 1 : v.taps, // 已经在聊天了再点：回到最新消息
    }));
  });

  return (
    <nav className="appnav" aria-label={t('appName')}>
      <div className="wrap appnavrow">
        {wide && (
          <span className="who">
            <Avatar kind="assistant" id={user.assistantAvatar} size={28} />
            <b>{user.assistantName}</b>
          </span>
        )}
        <ul ref={list}>
          {wide ? item('navHome', '/', here === 'chat' || here === 'calendar') : [home('chat'), home('calendar')]}
          {item('reviewTitle', '/review', here === 'review')}
          {item('pluginsTitle', '/plugins', here === 'plugins')}
          {item('settingsTitle', '/settings', here === 'settings')}
        </ul>
      </div>
    </nav>
  );
}
