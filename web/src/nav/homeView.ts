import { useSyncExternalStore } from 'react';

// 主页停在聊天还是日历、选着哪天。放在主页外面：第二行导航能改它；进详情再回来停在原处；刷新回到默认
export type HomeView = { tab: 'chat' | 'calendar'; date?: string; userId?: string; taps: number }; // date 为空表示今天；taps：在聊天里又点了几次「聊天」

let view: HomeView = { tab: 'chat', taps: 0 };
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export function setHomeView(next: (v: HomeView) => HomeView) {
  view = next(view);
  listeners.forEach((x) => x());
}
export const useHomeView = () => useSyncExternalStore(subscribe, () => view);
