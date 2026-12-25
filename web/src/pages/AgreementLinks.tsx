import { Link } from 'react-router-dom';
import { t } from '../i18n';

// 两份协议的链接，新标签页打开，不丢已填的内容
export const AgreementLinks = () => (
  <>
    <Link to="/legal/terms" target="_blank">{t('terms')}</Link>
    {t('and')}
    <Link to="/legal/privacy" target="_blank">{t('privacy')}</Link>
  </>
);
