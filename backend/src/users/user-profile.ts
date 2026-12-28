import { currentLanguage } from '../i18n/language-context';
import { resolveAssistantName } from './assistant-name';
import { User } from './entities/user.entity';

// 返回给客户端的用户字段白名单
export function toUserProfile(user: User, canUseTestAccount: boolean) {
  return {
    id: user.id,
    nickname: user.nickname,
    avatarUrl: user.avatarUrl,
    assistantAvatar: user.assistantAvatar,
    userAvatar: user.userAvatar,
    timezone: user.timezone,
    language: user.language,
    assistantName: resolveAssistantName(user.assistantName, currentLanguage()),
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
