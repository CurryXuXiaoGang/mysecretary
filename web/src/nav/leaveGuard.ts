import { MouseEvent } from 'react';
import { browser } from '../api';

// 站内的跳转路由拦得住，去别的网站的链接拦不住：有没保存内容的页面在这里登记。
// 返回 true 是拦下了，问完了自己调 go
type Guard = (go: () => void) => boolean;
let guard: Guard | null = null;

export function setLeaveGuard(next: Guard) {
  guard = next;
  return () => { if (guard === next) guard = null; };
}

// 给外链的 onClick 用。按着修饰键是开新标签页，这一页不走，不问
export function askBeforeLeaving(e: MouseEvent<HTMLAnchorElement>) {
  if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const url = e.currentTarget.href;
  if (guard?.(() => browser.go(url))) e.preventDefault();
}
