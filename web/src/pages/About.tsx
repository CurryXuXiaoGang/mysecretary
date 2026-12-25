import { Avatar } from '../avatar';
import { t } from '../i18n';
import { User } from '../types';
import { PageHeader } from './PageHeader';

// 与 AgreementLinks 指向的用户协议里的联系邮箱一致
const EMAIL = 'support@curryxu.com';

export function About({ user }: { user: User }) {
  return (
    <div className="page settings">
      <PageHeader title={t('aboutUs')} />
      <div className="hero">
        <Avatar kind="assistant" id={user.assistantAvatar} size={80} />
        <div className="product">{t('productName')}</div>
        <div className="weak">{t('productTagline')}</div>
      </div>
      <div className="card notes">{t('productBody')}</div>
      <div className="card group">
        <div className="kv"><span>{t('featureNatural')}</span><span className="weak">{t('featureNaturalHint')}</span></div>
        <div className="kv"><span>{t('featureBreakdown')}</span><span className="weak">{t('featureBreakdownHint')}</span></div>
      </div>
      <div className="card group">
        <div className="kv"><span>{t('contactEmail')}</span><a href={`mailto:${EMAIL}`}>{EMAIL}</a></div>
      </div>
      <p className="weak copyright">{t('copyright')}</p>
    </div>
  );
}
