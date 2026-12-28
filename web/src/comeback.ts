import { createContext, useContext, useEffect, useRef } from 'react';

// 人回来了：切回这个标签页、换回这个程序；或者页面一直开着，一阵没碰过又动了一下（比如刚拿手机加了任务）
const AWAY = 15_000;
const RETRY = 5_000;

// run 返回 false 表示没取到（电脑刚唤醒，网还没连上）：过几秒再动就再来一次，不用等满 AWAY
export function watchComeback(run: () => Promise<boolean>): () => void {
  let due = Date.now() + AWAY; // 到了这个时候再动，就算回来
  let failed = false;
  let away = document.visibilityState !== 'visible'; // 切走了标签页，或者换到了别的程序
  const back = async () => {
    due = Date.now() + AWAY;
    failed = away = false;
    if (await run()) return;
    failed = true;
    due = Date.now() + RETRY;
  };
  // 还按着就等松开再取：结果可能赶在点击之前回来，列表一挪就点到别的
  const touch = (e: Event) => {
    if (Date.now() < due) {
      if (!failed) due = Date.now() + AWAY;
    } else if (!(e as PointerEvent).buttons) void back();
  };
  const leave = () => { away = true; };
  // 切回标签页时两种通知都会来，先后不定，只算一次
  const arrive = () => { if (away && document.visibilityState === 'visible') void back(); };
  const visibility = () => (document.visibilityState === 'visible' ? arrive() : leave());
  // 手指滑动页面时，浏览器一接手就发 pointercancel，之后不会再有点击
  const touches = ['pointermove', 'pointerup', 'pointercancel', 'keydown', 'wheel'];
  touches.forEach((x) => window.addEventListener(x, touch, { capture: true, passive: true }));
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('blur', leave);
  window.addEventListener('focus', arrive);
  return () => {
    touches.forEach((x) => window.removeEventListener(x, touch, { capture: true }));
    document.removeEventListener('visibilitychange', visibility);
    window.removeEventListener('blur', leave);
    window.removeEventListener('focus', arrive);
  };
}

// value 变了才做；刚画出来的那次不做，页面自己会取
export function useChanged(value: unknown, run: () => unknown) {
  const seen = useRef(value);
  const latest = useRef(run);
  useEffect(() => { latest.current = run; });
  useEffect(() => {
    if (seen.current === value) return;
    seen.current = value;
    void latest.current();
  }, [value]);
}

// App 每确认一次「人回来了，还是同一个账号」就加一，页面上的各块据此重取
export const Comebacks = createContext(0);
export const useComeback = (run: () => unknown) => useChanged(useContext(Comebacks), run);
