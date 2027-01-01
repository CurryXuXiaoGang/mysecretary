import { useEffect, useId, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { LOGIN_URL } from '../api';
import { getLang, Key, Lang, t } from '../i18n';
import { askBeforeLeaving } from './leaveGuard';
import { useDisclosure } from './useDisclosure';
import { useMedia } from './useMedia';

// 和 curryxu.com 的页眉一样（curryxu 仓库 apps/home/src/app/Header.tsx），那边改了这里跟着改。
// 这里的人一定登录了，所以直接写「账号」
type Item = { label: Key; href?: string; items?: { label: Key; description: Key; href: string }[] }; // 没有 href 也没有 items 的是秘书自己
const NAV: Item[] = [
  { label: 'siteBlog', href: 'https://blog.curryxu.com' },
  { label: 'appName' },
  { label: 'siteNews', href: `${LOGIN_URL}/news` },
  { label: 'siteDownload', items: [{ label: 'appName', description: 'siteTagline', href: `${LOGIN_URL}/download` }] },
  { label: 'siteAccount', href: `${LOGIN_URL}/account` },
];

function Entry({ item, className }: { item: Item; className: string }) {
  const { pathname } = useLocation();
  if (item.href === undefined) {
    return <Link to="/" className={className} aria-current={pathname === '/' ? 'page' : 'true'}>{t(item.label)}</Link>;
  }
  return <a href={item.href} className={className} onClick={askBeforeLeaving}>{t(item.label)}</a>;
}

function Dropdown({ item }: { item: Item }) {
  const { open, toggle, buttonRef, panelRef } = useDisclosure();
  const id = useId();
  return (
    <li className="sitegroup">
      <button ref={buttonRef} type="button" className="sitelink" aria-expanded={open} aria-controls={id} onClick={toggle}>
        {t(item.label)}
        <span className="chevron" aria-hidden />
      </button>
      <ul id={id} ref={(node) => { panelRef.current = node; }} className="sitedrop" hidden={!open}>
        {item.items!.map((x) => (
          <li key={x.href}>
            <a href={x.href} onClick={askBeforeLeaving}><b>{t(x.label)}</b><span>{t(x.description)}</span></a>
          </li>
        ))}
      </ul>
    </li>
  );
}

// 菜单里先列链接，再按分组列出
function Menu() {
  const { open, toggle, close, buttonRef, panelRef } = useDisclosure();
  const id = useId();
  const { key } = useLocation();
  useEffect(close, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <button ref={buttonRef} type="button" className="sitemenu" aria-label={t('siteMenu')} aria-expanded={open} aria-controls={id} onClick={toggle}>
        <span aria-hidden />
      </button>
      <nav id={id} ref={(node) => { panelRef.current = node; }} aria-label={t('siteMain')} className="sitesheet" hidden={!open}>
        <ul>
          {NAV.filter((x) => !x.items).map((x) => <li key={x.label}><Entry item={x} className="sitesheetlink" /></li>)}
        </ul>
        {NAV.filter((x) => x.items).map((group) => (
          <div key={group.label}>
            <p id={`${id}-${group.label}`} className="weak">{t(group.label)}</p>
            <ul aria-labelledby={`${id}-${group.label}`}>
              {group.items!.map((x) => <li key={x.href}><a href={x.href} className="sitesheetlink" onClick={askBeforeLeaving}>{t(x.label)}</a></li>)}
            </ul>
          </div>
        ))}
      </nav>
    </>
  );
}

// onLanguage 和设置里的「语言」做同一件事，写账号失败时抛出
export function SiteHeader({ onLanguage }: { onLanguage: (lang: Lang) => Promise<void> }) {
  const narrow = useMedia('(max-width: 767.98px)');
  const other: Lang = getLang() === 'zh' ? 'en' : 'zh';
  const [failed, setFailed] = useState(0);
  useEffect(() => {
    if (!failed) return;
    const timer = setTimeout(() => setFailed(0), 4000);
    return () => clearTimeout(timer);
  }, [failed]);
  return (
    <header className="site">
      <div className="wrap siterow">
        <a href={LOGIN_URL} className="sitename" onClick={askBeforeLeaving}>curryxu</a>
        {!narrow && (
          <nav aria-label={t('siteMain')}>
            <ul className="sitelist">
              {NAV.map((x) => (x.items ? <Dropdown key={x.label} item={x} /> : <li key={x.label}><Entry item={x} className="sitelink" /></li>))}
            </ul>
          </nav>
        )}
        <button type="button" className="sitelang" lang={other === 'zh' ? 'zh-CN' : 'en'} onClick={() => {
          setFailed(0);
          onLanguage(other).catch(() => setFailed((n) => n + 1));
        }}>{t('siteOtherLanguage')}</button>
        {narrow && <Menu />}
      </div>
      {failed > 0 && <div className="toasts" role="alert"><span className="toast">{t('saveFailed')}</span></div>}
    </header>
  );
}
