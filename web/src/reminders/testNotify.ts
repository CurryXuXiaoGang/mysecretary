import { vi } from 'vitest';

// 测试里的假通知、假的「几个标签页只由一个来响」：jsdom 两样都没有。只有测试用
export const desk = {
  shown: [] as FakeNotification[],
  illegal: false, // 安卓的浏览器：有这个接口，一用就报错
  asked: 0, // 问过几次能不能发通知
  answer: 'granted' as NotificationPermission, // 用户在浏览器的询问里点了什么
  allow: (_to: NotificationPermission) => {}, // 用户后来在网站设置里改了
  release: () => {}, // 替大家响的那个标签页关掉了
};
export const titles = () => desk.shown.map((n) => n.title);

export class FakeNotification {
  static permission: NotificationPermission = 'default';
  static requestPermission = async () => { desk.asked++; return (FakeNotification.permission = desk.answer); };
  onclick?: () => void;
  close = vi.fn();
  // 没给权限的什么也不弹，也不报错
  constructor(public title: string, public options: NotificationOptions = {}) {
    if (desk.illegal) throw new TypeError('Illegal constructor');
    if (FakeNotification.permission === 'granted') desk.shown.push(this);
  }
}

// touch：只有触屏的设备。illegal：见上。leading：这个标签页是不是替大家响的那个
export function fakeDesk({ permission = 'granted' as NotificationPermission, touch = false, illegal = false, leading = true } = {}) {
  Object.assign(desk, { shown: [], illegal, asked: 0, answer: 'granted', release: () => {} });
  FakeNotification.permission = permission;
  vi.stubGlobal('Notification', FakeNotification);
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('hover: none') ? touch : false, addEventListener() {}, removeEventListener() {} }));
  const watched = new EventTarget();
  Object.defineProperty(navigator, 'permissions', { configurable: true, value: { query: async () => watched } });
  desk.allow = (to) => { FakeNotification.permission = to; watched.dispatchEvent(new Event('change')); };
  let held = !leading;
  const waiting: (() => void)[] = [];
  desk.release = () => { held = false; waiting.shift()?.(); };
  Object.defineProperty(navigator, 'locks', { configurable: true, value: {
    request: (_name: string, { signal }: { signal: AbortSignal }, run: () => Promise<void>) => new Promise<void>((done, fail) => {
      const go = () => { held = true; void run().finally(() => desk.release()).then(done, fail); };
      if (!held) return go();
      waiting.push(go);
      signal.addEventListener('abort', () => { const i = waiting.indexOf(go); if (i >= 0) { waiting.splice(i, 1); fail(signal.reason as Error); } });
    }),
  } });
}
export const noDesk = () => {
  vi.unstubAllGlobals();
  for (const x of ['permissions', 'locks']) Reflect.deleteProperty(navigator, x);
};
