import { api } from './api';
import { Key, getLang, hasExplicitLang, setLang } from './i18n';
import { User } from './types';

export function passwordError(v: string): Key | null {
  if (v.length < 8) return 'shortPassword';
  if (v.length > 64) return 'longPassword';
  if (!/[A-Za-z]/.test(v) || !/\d/.test(v)) return 'weakPassword';
  return null;
}

// 登录或恢复会话后：语言和时区与账号同步（失败不影响使用）
export async function afterSignIn(user: User): Promise<void> {
  if (!hasExplicitLang()) setLang(user.language, false);
  const settings: Record<string, string> = {};
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (timezone && timezone !== user.timezone) settings.timezone = timezone;
  if (hasExplicitLang() && getLang() !== user.language) settings.language = getLang();
  if (Object.keys(settings).length) await api('/users/me/settings', 'PATCH', settings).catch(() => {});
}

// 返回需要用户确认的协议版本；不需要确认（或版本取不到）返回 null
export async function needsTerms(userId: string): Promise<string | null> {
  try {
    const { termsVersion } = await api<{ termsVersion: string }>('/legal/version');
    return localStorage.getItem(`terms:${userId}`) === termsVersion ? null : termsVersion;
  } catch {
    return null;
  }
}

export async function agreeTerms(userId: string, version: string): Promise<void> {
  await api('/legal/agree', 'POST', { version });
  localStorage.setItem(`terms:${userId}`, version);
}
