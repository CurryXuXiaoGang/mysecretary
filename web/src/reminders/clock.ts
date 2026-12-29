import script from './clock.worker.js?url&no-inline';

// 等一会儿。after(毫秒) 可以同时等几个；wake 让正在等的都马上醒；close 以后不再计时，正在等的也都醒
export type Clock = { after: (ms: number) => Promise<void>; wake: () => void; close: () => void };

export function startClock(): Clock {
  const waiting = new Map<number, () => void>();
  let last = 0;
  const ring = (id: number) => {
    waiting.get(id)?.();
    waiting.delete(id);
  };
  const wake = () => [...waiting.keys()].forEach(ring);
  let worker: Worker | undefined;
  try {
    worker = new Worker(script);
    worker.onmessage = ({ data }: MessageEvent<number>) => ring(data);
    worker.onerror = () => { worker = undefined; wake(); }; // 线程没起来：正在等的先醒，以后用页面自己的定时
  } catch { /* 浏览器不给开线程：用页面自己的定时 */ }
  return {
    after: (ms) => new Promise((done) => {
      const id = ++last;
      waiting.set(id, done);
      if (worker) worker.postMessage([id, ms]);
      else setTimeout(() => ring(id), ms);
    }),
    wake,
    close: () => {
      worker?.terminate();
      wake();
    },
  };
}
