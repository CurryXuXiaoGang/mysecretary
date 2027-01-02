// 换地址清空；同一地址重取失败时保留旧内容并记下原因和状态码（断网为 0）。path 为 null 时不取
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api, ApiError } from '../api';
import { getLang } from '../i18n';

// followLang：内容里给人看的字是服务端按请求语言给的，换了语言就重取（取回来之前留着旧的）
export function useLoad<T>(path: string | null, followLang = false) {
  const lang = followLang ? getLang() : null; // 语言一变 App 整棵树重画
  const [state, setState] = useState<{ path: string | null; data?: T; error?: string; status?: number }>({ path });
  const wanted = useRef(path);
  useLayoutEffect(() => { wanted.current = path; });
  const latest = useRef(0); // 只认最后发出的那次请求
  // from：同一份内容，重取时换个写法的地址，不算换了地址
  const reload = useCallback(async (from = path) => {
    // 旧地址的 reload（闭包里留下的）不能作废当前地址的请求
    if (from === null || wanted.current !== path) return;
    const request = ++latest.current;
    try {
      const data = await api<T>(from);
      if (request === latest.current) setState({ path, data });
    } catch (e) {
      if (request === latest.current) {
        const { message, status } = e as ApiError;
        setState((s) => ({ path, data: s.path === path ? s.data : undefined, error: message, status }));
      }
    }
  }, [path]);
  // 别的请求带回来的同一份内容（写接口直接返回了最新的）：换上，之前发出、还没回来的读取作废
  const put = useCallback((data: T) => {
    if (wanted.current !== path) return;
    latest.current++;
    setState({ path, data });
  }, [path]);
  // setState 都在请求返回之后
  // oxlint-disable-next-line react/set-state-in-effect
  useEffect(() => { void reload(); }, [reload, lang]);
  return state.path === path ? { ...state, reload, put } : { path, data: undefined, error: undefined, status: undefined, reload, put };
}
