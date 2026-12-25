import { t } from './i18n';

// 测试模式下每个登录后的页面顶部的常驻横条
export function TestBanner({ onBack }: { onBack: () => void }) {
  return (
    <div className="banner row between">
      <span>{t('testBannerText')}</span>
      <button className="switchback" onClick={onBack}>{t('testBannerSwitchBack')}</button>
    </div>
  );
}
