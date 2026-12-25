import { User } from '../users/entities/user.entity';
import { currentLanguage } from '../i18n/language-context';
import { resolveAssistantName } from '../users/assistant-name';

// 登录类接口统一返回的用户资料；不包含密码哈希等凭证字段
export function toUserProfile(user: User, opts: { canUseTestAccount?: boolean } = {}) {
  return {
    id: user.id,
    nickname: user.nickname,
    avatarUrl: user.avatarUrl,
    assistantAvatar: user.assistantAvatar,
    userAvatar: user.userAvatar,
    voiceReplyEnabled: user.voiceReplyEnabled,
    nightSummaryTime: user.nightSummaryTime,
    morningGreetingTime: user.morningGreetingTime,
    sleepStartTime: user.sleepStartTime,
    sleepEndTime: user.sleepEndTime,
    workStartTime: user.workStartTime,
    workEndTime: user.workEndTime,
    timezone: user.timezone,
    language: user.language,
    assistantName: resolveAssistantName(user.assistantName, currentLanguage()),
    isTestAccount: user.isTest === true,
    canUseTestAccount: opts.canUseTestAccount === true,
  };
}

export function toAuthResponse(
  result: { accessToken: string; refreshToken: string; user: User; isNew: boolean },
  opts: { canUseTestAccount?: boolean } = {},
) {
  return {
    accessToken: result.accessToken,
    refreshToken: result.refreshToken,
    isNew: result.isNew,
    user: toUserProfile(result.user, opts),
  };
}
