// 移出名单以后还存着东西的插件：只够认出来、断开、卸载。没有能力，页面只说明情况，不访问对方
import type { Localized, PluginProvider } from './plugin.types';

const INTRO: Localized = { zh: '暂时不能用', en: 'Unavailable for now' };
const DESCRIPTION: Localized = {
  zh: '这个插件现在不能用，秘书不会用它，也不会访问对方。卸载或删除时，存着的密钥或授权一起删掉。',
  en: "You can't use this plugin right now: your secretary won't use it or contact the service. Uninstalling or deleting it also deletes the stored key or authorisation.",
};
const DETAIL: Localized = { zh: '去插件详情', en: 'Plugin details' };
const DESCRIPTION_NO_ACCOUNT: Localized = {
  zh: '这个插件现在不能用，秘书不会用它，也不会访问对方。可以卸载；自己接入的可以删除。',
  en: "You can't use this plugin right now: your secretary won't use it or contact the service. You can uninstall it, or delete it if you added it yourself.",
};
const NONE: Localized = { zh: '', en: '' };

export function unavailableProvider(
  source: Pick<PluginProvider, 'manifest' | 'account' | 'onUninstall'>,
): PluginProvider {
  const { id, name, icon, needsAccount, kind, singleLanguage } = source.manifest;
  // 不用密钥、不连账号的，话里不提密钥
  const description = needsAccount ? DESCRIPTION : DESCRIPTION_NO_ACCOUNT;
  return {
    manifest: {
      id, name, icon, needsAccount, kind, singleLanguage, unavailable: true,
      intro: INTRO, description, dataLocation: NONE, willDo: [], cannotDo: [], hasDailyCard: false,
    },
    capabilities: [],
    account: source.account,
    // 聊天里以前留下的卡片会点到这里
    getPage: async (ctx) => ({
      title: name[ctx.language],
      blocks: [
        { type: 'notice', tone: 'warning', text: description[ctx.language], copyable: false },
        { type: 'buttons', buttons: [{ label: DETAIL[ctx.language], style: 'primary', action: { id: 'app:open_detail' } }] },
      ],
    }),
    handleAction: async () => ({}),
    onUninstall: (userId, manager) => source.onUninstall(userId, manager),
  };
}
