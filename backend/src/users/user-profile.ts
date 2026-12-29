import { currentLanguage } from '../i18n/language-context';
import { resolveAssistantName } from './assistant-name';
import { User } from './entities/user.entity';

// 返回给客户端的用户字段白名单
// syncsLanguage：本次请求的令牌带 language_rev（见 Session.languageAccount）
export function toUserProfile(user: User, canUseTestAccount: boolean, syncsLanguage: boolean) {
  // 0 表示账号没选过；旧版登录服务下一律 0，客户端只用本地语言
  const languageRev = syncsLanguage ? user.languageRev : 0;
  return {
    id: user.id,
    nickname: user.nickname,
    avatarUrl: user.avatarUrl,
    assistantAvatar: user.assistantAvatar,
    userAvatar: user.userAvatar,
    timezone: user.timezone,
    language: user.language,
    languageRev,
    // 账号语言有效时界面跟账号走，默认名也要跟；请求头可能还是改之前的语言
    assistantName: resolveAssistantName(user.assistantName, languageRev > 0 ? user.language : currentLanguage()),
    voiceReplyEnabled: user.voiceReplyEnabled,
    usageStats: user.usageStats,
    nightSummaryTime: user.nightSummaryTime,
    morningGreetingTime: user.morningGreetingTime,
    sleepStartTime: user.sleepStartTime,
    sleepEndTime: user.sleepEndTime,
    workStartTime: user.workStartTime,
    workEndTime: user.workEndTime,
    isTestAccount: user.isTest === true,
    canUseTestAccount: user.isTest !== true && canUseTestAccount,
    needsOnboarding: !user.onboardedAt,
    createdAt: user.createdAt,
  };
}
