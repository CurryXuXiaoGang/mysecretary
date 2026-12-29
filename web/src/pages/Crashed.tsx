import { browser } from '../api';
import { dropDrafts } from '../builder/tabDraft';
import { t } from '../i18n';

// 画页面时出了错：代替路由自带的英文报错页。没保存的插件内容可能就是原因，不留着，不然一打开又出错
export function Crashed() {
  const again = () => {
    dropDrafts();
    browser.go(location.pathname + location.search);
  };
  return <div className="page"><div className="plugins"><p className="error" role="alert">{t('errorGeneric')} <button onClick={again}>{t('retry')}</button></p></div></div>;
}
