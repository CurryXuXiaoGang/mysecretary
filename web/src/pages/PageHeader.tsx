import { ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Key, t } from '../i18n';
import { onTap } from '../onTap';

// 子页的返回：回上一页；直接打开这个地址时没有上一页，去 fallback
// oxlint-disable-next-line react/only-export-components
export function useBack(fallback = '/settings') {
  const navigate = useNavigate();
  const { key } = useLocation();
  return () => (key === 'default' ? navigate(fallback, { replace: true }) : navigate(-1));
}

// 上一页不可靠时（可能是第三方的授权页）用 onBack 指定去哪里。children 放在右侧
// parent 是面包屑里写的栏目名；点它还是原来的返回，不是去那个栏目。不给的只画「‹」
type Props = { title: string; parent?: Key; fallback?: string; onBack?: () => void; children?: ReactNode };
export function PageHeader({ title, parent, fallback, onBack, children }: Props) {
  const back = useBack(fallback);
  return (
    <header className="bar row">
      <button className="crumb" aria-label={t('back')} onClick={onTap(onBack ?? back)}>{parent ? <>{t(parent)}<span aria-hidden> ›</span></> : '‹'}</button>
      <h2 className="grow">{title}</h2>
      {children}
    </header>
  );
}
