// 移出名单以后还存着东西的插件：只够认出来、断开、卸载。没有能力和页面，不访问对方
import type { Localized, PluginProvider } from './plugin.types';

const INTRO: Localized = { zh: '暂时不能用', en: 'Unavailable for now' };
const DESCRIPTION: Localized = {
  zh: '这个插件现在不能用，秘书不会用它，也不会访问对方。卸载或删除时，存着的密钥或授权一起删掉。',
  en: "You can't use this plugin right now: your secretary won't use it or contact the service. Uninstalling or deleting it also deletes the stored key or authorisation.",
};
const NONE: Localized = { zh: '', en: '' };

export function unavailableProvider(
  source: Pick<PluginProvider, 'manifest' | 'account' | 'onUninstall'>,
): PluginProvider {
  const { id, name, icon, needsAccount, kind, singleLanguage } = source.manifest;
  return {
    manifest: {
      id, name, icon, needsAccount, kind, singleLanguage, unavailable: true,
      intro: INTRO, description: DESCRIPTION, dataLocation: NONE, willDo: [], cannotDo: [], hasDailyCard: false,
    },
    capabilities: [],
    account: source.account,
    getPage: async () => ({}),
    handleAction: async () => ({}),
    onUninstall: (userId, manager) => source.onUninstall(userId, manager),
  };
}
