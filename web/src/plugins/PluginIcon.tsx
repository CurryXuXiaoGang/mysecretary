import { t } from '../i18n';
import { PluginSummary } from './types';

// 颜色来自登记表，是唯一不走主题变量的地方；底色是它的 15%
export function PluginIcon({ icon, size = 36 }: { icon: PluginSummary['icon']; size?: number }) {
  return (
    <span className="picon" aria-hidden style={{
      width: size, height: size, fontSize: size / 2, color: icon.color,
      backgroundColor: `color-mix(in srgb, ${icon.color} 15%, transparent)`,
    }}>{icon.glyph}</span>
  );
}

export function PluginTags({ plugin }: { plugin: PluginSummary }) {
  return (
    <>
      {plugin.kind === 'plan' && <span className="tag">{t('pluginKindPlan')}</span>}
      {plugin.mine && <span className="tag">{t('pluginTagMine')}</span>}
      {plugin.needsFix && <span className="tag fix">{t('pluginTagNeedsFix')}</span>}
    </>
  );
}

// 第三方账号的连接状态，只给需要账号的插件用。named：写明连的是哪家
export function PluginStatus({ plugin, named }: { plugin: PluginSummary; named?: boolean }) {
  if (plugin.connection === 'connected') {
    return <span className="ok">{named ? t('pluginConnected', { service: plugin.serviceName ?? '' }) : t('pluginStatusConnected')}</span>;
  }
  if (plugin.connection === 'needs_reauth') return <span className="warn">{t('pluginStatusNeedsReauth')}</span>;
  return <span className="weak">{t('pluginStatusNotConnected')}</span>;
}
