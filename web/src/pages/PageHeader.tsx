import { useLocation, useNavigate } from 'react-router-dom';
import { t } from '../i18n';

// 设置页下面的子页：返回上一页；直接打开这个地址时回设置页
// oxlint-disable-next-line react/only-export-components
export function useBackToSettings() {
  const navigate = useNavigate();
  const { key } = useLocation();
  return () => (key === 'default' ? navigate('/settings', { replace: true }) : navigate(-1));
}

export function PageHeader({ title }: { title: string }) {
  const back = useBackToSettings();
  return (
    <header className="bar row">
      <button aria-label={t('back')} onClick={back}>‹</button>
      <h2>{title}</h2>
    </header>
  );
}
