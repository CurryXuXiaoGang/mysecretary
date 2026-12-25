import { Link } from 'react-router-dom';
import { t } from '../i18n';
import { Blocks } from './Blocks';
import { PluginCardRecord } from './types';

// 聊天气泡里的插件卡片。标题只写插件名，不写卡片自己的标题，和手机端一样；
// 不用管装没装：没装时插件页会自己转到详情页
export function PluginCard({ record, daily }: { record: PluginCardRecord; daily?: boolean }) {
  return (
    <div className="card plugincard">
      <div className="row">{record.pluginName}{daily && <span className="tag daily">{t('pluginDailyCardLabel')}</span>}</div>
      <Blocks blocks={record.card.blocks} />
      <Link to={`/plugin/${encodeURIComponent(record.pluginId)}`}>{t('pluginOpenPlugin')}</Link>
    </div>
  );
}
