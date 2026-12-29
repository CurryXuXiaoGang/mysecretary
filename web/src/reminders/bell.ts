import { peek } from '../api';
import { PluginSummary } from '../plugins/types';
import { Task } from '../types';
import { Clock, startClock } from './clock';
import { notify, SEEN } from './notify';
import { Ring, rings } from './rules';

const REFRESH = 5 * 60_000; // 手机上新加的，5 分钟内跟上
const RETRY = 60_000; // 没取到的，过一分钟再取
const LATE = 5 * 60_000; // 电脑睡着了、断了网错过的，晚这么久以内补一声
const WAIT = 5_000; // 先核对再弹，最多等这么久
const STEP = 20_000; // 看一次钟最多隔这么久：睡着时定时不走，隔得长醒来以后会晚很多
const SOON = 100; // 一下子说好几次可能变了，合成一次取
const NEWS = 'remindNews'; // 告诉别的标签页：任务、插件可能变了

// 网页开着时按点弹通知。open 是点了以后去哪一页。返回停下来的办法，和「任务、插件可能变了，马上重取」。
// 同一个浏览器里只由一个标签页来响、来取：它关掉、停下，下一个接着来
export function ringBells(open: (path: string) => void) {
  const over = new AbortController();
  const done = new Set<string>(); // 响过的：时钟被往回拨了也不再响
  const shown: Notification[] = [];
  let tasks: Task[] = [], plugins: PluginSummary[] = [];
  let seen = 0;
  let loaded = false; // 取到过
  let due = 0; // 到这时候该重取了
  let asked = 0; // 第几次取
  let clock: Clock | undefined; // 轮到这个标签页响了才有
  let soon: ReturnType<typeof setTimeout> | undefined;

  // 取不到就还用上次的；后发的那次说了算
  const load = async () => {
    const turn = ++asked;
    due = Date.now() + RETRY;
    try {
      const [t, p] = await Promise.all([peek<{ tasks: Task[] }>('/tasks/upcoming'), peek<PluginSummary[]>('/plugins')]);
      if (turn !== asked) return;
      [tasks, plugins, loaded] = [t.tasks, p, true];
      due = Date.now() + REFRESH;
    } catch { /* 断网，过一分钟再取 */ }
    if (turn === asked) clock?.wake(); // 多了、少了几条：看钟的重算
  };
  const ring = (r: Ring) => {
    const key = `${r.path} ${r.at}`;
    if (done.has(key)) return;
    done.add(key);
    try {
      const n = notify(r, open);
      if (n) shown.push(n);
    } catch { /* 这一条弹不出来，别的照样 */ }
  };

  const run = async () => {
    clock = startClock();
    seen = Number(localStorage.getItem(SEEN)) || Date.now();
    while (!over.signal.aborted) {
      const now = Date.now();
      seen = Math.min(seen, now); // 时钟被往回拨过
      const from = Math.max(seen, now - LATE);
      if (now >= due || rings(tasks, plugins, from, now).length) {
        void load(); // 到点了也先核对一遍：可能刚在手机上做完、改了时间
        await clock.after(WAIT);
        if (over.signal.aborted) return;
        rings(tasks, plugins, from, now).forEach(ring);
      }
      if (loaded) localStorage.setItem(SEEN, String(seen = Math.max(seen, now)));
      const next = rings(tasks, plugins, now, now + STEP)[0]?.at ?? now + STEP;
      await clock.after(Math.max(0, next - Date.now()));
    }
  };

  // 刚在网页上说的、改的：开始时间已经过了的不响，和手机一样。睡醒以后回来的不算，错过的还要补
  const changed = () => {
    const now = Date.now();
    if (now - seen < 2 * STEP) seen = now;
    void load();
  };
  const reload = () => {
    clearTimeout(soon);
    soon = setTimeout(() => {
      if (clock) changed();
      else localStorage.setItem(NEWS, String(Date.now())); // 不是替大家响的那个：告诉它
    }, SOON);
  };
  const onNews = (e: StorageEvent) => { if (e.key === NEWS && clock) changed(); };
  window.addEventListener('storage', onNews);
  const { locks } = navigator;
  if (locks) locks.request('reminders', { signal: over.signal }, run).catch(() => { if (!over.signal.aborted) void run(); });
  else void run();
  return {
    reload,
    stop: () => {
      over.abort();
      clearTimeout(soon);
      window.removeEventListener('storage', onNews);
      shown.forEach((n) => n.close());
      clock?.close();
    },
  };
}
