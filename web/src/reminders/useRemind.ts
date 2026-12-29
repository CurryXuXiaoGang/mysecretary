import { useEffect, useState, useSyncExternalStore } from 'react';
import { touchOnly } from '../touchOnly';
import { allowed, canNotify, isOn, onPermission, turnOff, turnOn } from './notify';

// 开关和通知权限现在是什么样。几处一起用：设置页、新建插件、插件详情页、响铃的那个
// 这里不能提醒；关着，浏览器还没让弹；关着，点一下就能开；开着；开着，可是浏览器不让弹
type State = 'no' | 'off' | 'ready' | 'on' | 'blocked';
const look = (): State => (isOn() ? (allowed() ? 'on' : 'blocked') : allowed() ? 'ready' : 'off');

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
  const [can] = useState(canNotify); // 打开页面时试一次就够，之后不会变
  useEffect(() => onPermission(tell), []);
  // 手机上几乎都弹不了，只有触屏的不给开。平板接上键盘就不算，所以每次都看
  return useSyncExternalStore(listen, () => (can && !touchOnly() ? look() : 'no'));
}
// 返回按想要的开了、关了没有
export async function setRemind(on: boolean): Promise<boolean> {
  const ok = on ? await turnOn() : (turnOff(), true);
  tell();
  return ok;
}
