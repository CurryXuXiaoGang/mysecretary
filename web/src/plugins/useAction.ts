import { useCallback, useRef, useState } from 'react';
import { testMode } from '../api';
import { useMounted } from '../useMounted';

type Job = (live: () => boolean) => Promise<boolean | void>;

// 一次只做一件：上一件的请求没回来时再点不算。
// job 每等完一个请求用 live() 看还要不要往下做：离开了页面、换了账户、被 reset 作废，都是 false。
// job 返回 true 表示正在离开这个页面，busy 留着不放；onFailure 在说明原因之后做，做完才能再点
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const running = useRef<Job | null>(null);
  const mounted = useMounted();
  // 别的标签页刚切换了测试账户、本页还没收到通知时，请求会落到另一个账户上：这时什么请求都不发。
  // 在登录页换账号本机看不出来（令牌在 Cookie 里），靠页面重新可见时重读资料
  const asTest = useRef(testMode.on());
  const mine = useCallback(() => testMode.on() === asTest.current, []);
  const reset = useCallback(() => {
    running.current = null;
    setBusy(false);
  }, []);
  const run = async (job: Job, onFailure?: () => Promise<void>) => {
    const live = () => mounted.current && running.current === job && mine();
    if (running.current || !mine()) return;
    running.current = job;
    setBusy(true);
    setError('');
    try {
      if (await job(live)) return;
    } catch (e) {
      if (!live()) return;
      setError((e as Error).message);
      await onFailure?.();
    }
    if (live()) reset();
  };
  return { busy, error, run, reset, mine };
}
