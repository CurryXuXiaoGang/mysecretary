import { Link } from 'react-router-dom';
import { record } from '../analytics/usage';
import { t } from '../i18n';

// 点数用完时的横幅：点一下去充值
export const NoCredits = () => (
  <Link className="banner" to="/billing" onClick={() => record('billing_viewed', { from: 'banner' })}>{t('chatNoCreditsBanner')}</Link>
);
