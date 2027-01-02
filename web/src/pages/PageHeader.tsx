import { ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { t } from '../i18n';
import { cameFrom } from '../nav/cameFrom';
import { onTap } from '../onTap';

// 子页的返回：回上一页；直接打开这个地址时没有上一页，去 fallback
// oxlint-disable-next-line react/only-export-components
export function useBack(fallback = '/settings') {
  const navigate = useNavigate();
  const { key } = useLocation();
  return () => (key === 'default' ? navigate(fallback, { replace: true }) : navigate(-1));
}

// 上一页不可靠时（可能是第三方的授权页）用 onBack 指定去哪里。children 放在右侧
const places = { navHome: '/', reviewTitle: '/review', pluginsTitle: '/plugins', settingsTitle: '/settings', detailTitle: '/task' } as const;
export type Parent = keyof typeof places;

// 面包屑写着什么就去什么：上一页正是那里的，后退回去（位置、搜索都在）；从别处进来的，打开那一页
// oxlint-disable-next-line react/only-export-components
export function useUp(parent: Parent = 'navHome') {
  const navigate = useNavigate();
  const { key } = useLocation();
  return () => {
    const from = cameFrom(key), to = places[parent];
    // 从一条任务点进另一条的：上一页就是写着的「任务详情」
    if (parent === 'detailTitle' ? from?.startsWith('/task/') : from === to) return navigate(-1);
    return navigate(to, { replace: key === 'default' });
  };
}

// parent 是面包屑里写的那一页。不给的只画「‹」，回上一页
type Props = { title: string; parent?: Parent; fallback?: string; onBack?: () => void; children?: ReactNode };
export function PageHeader({ title, parent, fallback, onBack, children }: Props) {
  const back = useBack(fallback), up = useUp(parent);
  return (
    <header className="bar row">
      <button className="crumb" aria-label={t('back')} onClick={onTap(onBack ?? (parent ? up : back))}>{parent ? <>{t(parent)}<span aria-hidden> ›</span></> : '‹'}</button>
      <h2 className="grow">{title}</h2>
      {children}
    </header>
  );
}
