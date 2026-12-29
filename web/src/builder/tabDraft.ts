import { State } from './state';

// 没保存的内容留在这个标签页里：刷新、登录过期去登录再回来，接着填；关掉标签页就没了。按账号和插件分开
const FORMAT = 1; // State 的样子变了就加一：旧的读不对，不如从头填
const PREFIX = 'pluginDraft:';
const key = (userId: string, pluginId: string | null) => `${PREFIX}${userId}:${pluginId ?? 'new'}`;

// base：编辑时，打开那会儿插件的内容。后来在别处改过，就不接着旧的填
export function keepDraft(userId: string, state: State, base = '') {
  try {
    sessionStorage.setItem(key(userId, state.pluginId), JSON.stringify({ format: FORMAT, base, state }));
  } catch { /* 存不下：不影响接着填，只是刷新以后回到上次存下的样子 */ }
}
export function keptDraft(userId: string, pluginId: string | null, base = ''): State | null {
  try {
    const kept = JSON.parse(sessionStorage.getItem(key(userId, pluginId)) ?? 'null') as { format: number; base: string; state: State } | null;
    return kept?.format === FORMAT && kept.base === base ? kept.state : null;
  } catch {
    return null;
  }
}
export const dropDraft = (userId: string, pluginId: string | null) => sessionStorage.removeItem(key(userId, pluginId));
// 退出登录全删；清空测试数据只删测试账户的
export const dropDrafts = (userId = '') => {
  for (const k of Object.keys(sessionStorage)) if (k.startsWith(PREFIX + (userId && `${userId}:`))) sessionStorage.removeItem(k);
};
