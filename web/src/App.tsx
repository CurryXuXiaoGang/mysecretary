import { t, useLang } from './i18n';

// 占位入口，后续任务替换
export default function App() {
  useLang();
  return <h1>{t('appName')}</h1>;
}
