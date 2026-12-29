import { api } from './api';
import { getLang, hasExplicitLang, setLang } from './i18n';
import { User } from './types';

// 账号语言在本页的应用时序。规则同 App 的 language_provider
export function accountLanguage() {
  let owner: string | null = null; // 正在显示谁的语言；null 是还没取到过资料
  let maxRev = 0; // 见过的最大次数，比它小的资料是旧的
  const saving = new Map<string, number>(); // 各账户还没回来的语言保存个数
  return {
    // 每次取到资料时调用
    apply(u: User) {
      if (u.id !== owner) maxRev = 0;
      owner = u.id;
      const rev = u.languageRev || 0;
      if (rev > 0 && rev < maxRev) return;
      maxRev = Math.max(maxRev, rev);
      if (saving.get(u.id)) return; // 不能把刚选的改回去
      if (rev > 0) setLang(u.language, true); // 记到本机，退出后沿用
      else if (!hasExplicitLang()) setLang(u.language, false);
    },
    // 用户点选、开始保存时调用；返回的函数在保存结束时调用
    saving(id: string) {
      saving.set(id, (saving.get(id) ?? 0) + 1);
      return () => { saving.set(id, saving.get(id)! - 1); };
    },
    // 退出登录：记住正在显示的语言。本来就没登录时不记，免得把浏览器语言固定下来
    signedOut() {
      if (owner !== null) setLang(getLang(), true);
      owner = null;
      maxRev = 0;
    },
  };
}

// 登录或恢复会话后同步时区（失败不影响使用）。语言不写回：只有用户点选才写账号
export async function afterSignIn(user: User): Promise<void> {
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (timezone && timezone !== user.timezone) await api('/users/me/settings', 'PATCH', { timezone }).catch(() => {});
}
