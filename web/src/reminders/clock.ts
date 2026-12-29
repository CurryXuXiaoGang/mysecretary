import script from './clock.worker.js?url&no-inline';

// 等一会儿。after(毫秒) 可以同时等几个；wake 让正在等的都马上醒；close 以后不再计时，正在等的也都醒
export type Clock = { after: (ms: number) => Promise<void>; wake: () => void; close: () => void };

// 线程里定一个，页面自己也定一个，谁先到算谁的：标签页藏在后面时页面自己的会晚；线程起不来、卡住了，还有页面自己的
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
  } catch { /* 浏览器不给开线程 */ }
  return {
    after: (ms) => new Promise((done) => {
      const id = ++last;
      waiting.set(id, done);
      worker?.postMessage([id, ms]);
      setTimeout(() => ring(id), ms);
    }),
    wake,
    close: () => {
      worker?.terminate();
      wake();
    },
  };
}
