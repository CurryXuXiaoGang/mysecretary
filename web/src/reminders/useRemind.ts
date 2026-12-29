import { useEffect, useSyncExternalStore } from 'react';
import { allowed, canRemind, isOn, onPermission, turnOff, turnOn } from './notify';

// 开关和通知权限现在是什么样。几处一起用：设置页、新建插件、插件详情页、响铃的那个
// 这里不能提醒；关着，浏览器还没让弹；关着，点一下就能开；开着；开着，可是浏览器不让弹
type State = 'no' | 'off' | 'ready' | 'on' | 'blocked';
const look = (): State => (!canRemind() ? 'no' : isOn() ? (allowed() ? 'on' : 'blocked') : allowed() ? 'ready' : 'off');

const listeners = new Set<() => void>();
const tell = () => listeners.forEach((f) => f());
const listen = (f: () => void) => {
  listeners.add(f);
  window.addEventListener('storage', f); // 别的标签页里开了、关了
  return () => {
    listeners.delete(f);
    window.removeEventListener('storage', f);
  };
};

export function useRemind(): State {
  useEffect(() => onPermission(tell), []);
  return useSyncExternalStore(listen, look);
}
// 返回按想要的开了、关了没有
export async function setRemind(on: boolean): Promise<boolean> {
  const ok = on ? await turnOn() : (turnOff(), true);
  tell();
  return ok;
}
