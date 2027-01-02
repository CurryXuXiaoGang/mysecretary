import { useEffect, useRef } from 'react';

const RETRY = 5_000;

// 页面开着就每隔 after 毫秒查一次；看不见就停，回到前台马上查；查询没成功的过 5 秒再试。after 为 null 不查
export function usePoll(after: number | null, check: () => Promise<boolean>, restart?: string) {
  const latest = useRef(check);
  useEffect(() => { latest.current = check; });
  useEffect(() => {
    if (after === null) return;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const visible = () => document.visibilityState !== 'hidden';
    const schedule = (ms: number) => {
      clearTimeout(timer);
      if (!stopped && visible()) timer = setTimeout(() => void tick(), ms);
    };
    const tick = async () => {
      clearTimeout(timer);
      schedule((await latest.current()) ? after : RETRY);
    };
    const back = () => {
      if (visible()) void tick();
      else clearTimeout(timer);
    };
    document.addEventListener('visibilitychange', back);
    window.addEventListener('focus', back);
    schedule(after);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', back);
      window.removeEventListener('focus', back);
    };
  }, [after, restart]); // restart 变了：重新从头数
}
