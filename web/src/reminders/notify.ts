import icon from '../assets/icon.png';
import { touchOnly } from '../touchOnly';
import { nameOf, Ring } from './rules';

// 「在这台电脑上提醒我」：只记在这个浏览器里，和手机上的提醒无关。存的是什么时候打开的
const KEY = 'remindHere';
export const isOn = () => localStorage.getItem(KEY) !== null;
// 打开以前错过的不补。那会儿电脑的时钟错到了以后的，当作一直开着
export const onSince = () => {
  const at = Number(localStorage.getItem(KEY));
  return at > Date.now() ? 0 : at;
};
// 手机上几乎所有浏览器都不让网页直接弹通知：只有触屏的不给开
export const canRemind = () => 'Notification' in window && !touchOnly();
export const allowed = () => Notification.permission === 'granted';

// 在点击里调用：Firefox、Safari 只在点击里才问。返回开了没有
export async function turnOn(): Promise<boolean> {
  if (Notification.permission === 'default') await Notification.requestPermission();
  if (!allowed()) return false;
  localStorage.setItem(KEY, String(Date.now()));
  return true;
}
export const turnOff = () => localStorage.removeItem(KEY);

// 用户在浏览器的网站设置里改了通知权限
export function onPermission(changed: () => void): () => void {
  let status: PermissionStatus | undefined, live = true;
  navigator.permissions?.query({ name: 'notifications' }).then((s) => {
    if (!live) return;
    status = s;
    s.addEventListener('change', changed);
  }, () => {});
  return () => {
    live = false;
    status?.removeEventListener('change', changed);
  };
}

// 没有权限时什么都不弹，也不报错。同一条同一刻用同一个 tag：几个标签页都弹了，后弹的替换先弹的
export function notify(r: Ring, open: (path: string) => void): Notification | undefined {
  if (!allowed()) return;
  const shown = new Notification(r.title, { body: r.body, tag: nameOf(r), icon });
  shown.onclick = () => {
    shown.close();
    window.focus();
    open(r.path);
  };
  return shown;
}
