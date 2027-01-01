// 复盘页每条历史停在哪：滚到哪里、哪几行展开了。后退回来放回原处；切换、翻页是新的历史，从头开始
import { useEffect, useRef } from 'react';

type Place = { top?: number; open: Record<string, number[]> }; // open：目标编号 → 展开的级别
export const places = new Map<string, Place>(); // 键是 location.key；只在内存里，刷新就没了
export function placeOf(key: string) {
  let place = places.get(key);
  if (!place) places.set(key, place = { open: {} });
  return place;
}

// 给自己滚的那一块用。ready：数据画出来了没有
export function useScrollPlace(key: string, ready: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const restoring = useRef(false);
  useEffect(() => {
    const el = ref.current, top = places.get(key)?.top;
    if (!ready || !el || top === undefined) return;
    // 下面几块各取各的数，页面可能还不够长：内容变了再滚，直到到位或者人自己动手
    const inputs = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
    const observer = new MutationObserver(() => apply());
    const stop = () => {
      restoring.current = false;
      observer.disconnect();
      inputs.forEach((x) => window.removeEventListener(x, stop, true));
    };
    const apply = () => {
      el.scrollTop = top;
      if (Math.abs(el.scrollTop - top) < 1) stop();
    };
    restoring.current = true;
    observer.observe(el, { childList: true, subtree: true, characterData: true });
    inputs.forEach((x) => window.addEventListener(x, stop, { capture: true, passive: true }));
    apply();
    return stop;
  }, [key, ready]);
  // 还在取数时内容很短、滚动条被截到顶上，那个不能记
  const onScroll = () => { if (ready && !restoring.current) placeOf(key).top = ref.current!.scrollTop; };
  return { ref, onScroll };
}
