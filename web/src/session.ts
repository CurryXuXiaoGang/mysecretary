import { api } from './api';
import { getLang, hasExplicitLang, setLang } from './i18n';
import { User } from './types';

// 登录或恢复会话后：语言和时区与账号同步（失败不影响使用）
export async function afterSignIn(user: User): Promise<void> {
  if (!hasExplicitLang()) setLang(user.language, false);
  const settings: Record<string, string> = {};
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (timezone && timezone !== user.timezone) settings.timezone = timezone;
  if (hasExplicitLang() && getLang() !== user.language) settings.language = getLang();
  if (Object.keys(settings).length) await api('/users/me/settings', 'PATCH', settings).catch(() => {});
}
