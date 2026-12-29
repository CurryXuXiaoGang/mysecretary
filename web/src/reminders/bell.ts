import { ApiError, peek } from '../api';
import { PluginSummary } from '../plugins/types';
import { Task } from '../types';
import { Clock, startClock } from './clock';
import { notify, onSince } from './notify';
import { nameOf, Ring, rings } from './rules';

const REFRESH = 5 * 60_000; // 手机上新加的，5 分钟内跟上
const RETRY = 60_000; // 没取到的，过一分钟再取
const LATE = 5 * 60_000; // 电脑睡着了、断了网错过的，晚这么久以内补一声
const WAIT = 5_000; // 先核对再弹，最多等这么久
const STEP = 20_000; // 看一次钟最多隔这么久：睡着时定时不走，隔得长醒来以后会晚很多
const SOON = 100; // 一下子说好几次可能变了，合成一次取
const NEWS = 'remindNews'; // 告诉别的标签页：任务、插件可能变了
const DONE = 'remindDone'; // 响过哪几条：刷新了、换一个标签页来响，都不再响
const EDITED = 'remindEdited'; // 刚才什么时候在网页上改的插件，新的还没取到

// 浏览器里存不下了也不报错
const keep = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* 这个标签页里还记得 */ } };

// 网页开着时按点弹通知。open 是点了以后去哪一页。返回停下来的办法，和「任务、插件可能变了，马上重取」（刚在网页上改了插件的，传 true）。
// 同一个浏览器里只由一个标签页来响、来取：它关掉、停下，下一个接着来
export function ringBells(open: (path: string) => void) {
  const over = new AbortController();
  const shown: Notification[] = [];
  let done = new Set<string>();
  let tasks: Task[] = [], plugins: PluginSummary[] = [];
  let due = 0; // 到这时候该重取了
  let asked = 0; // 第几次取
  let clock: Clock | undefined; // 轮到这个标签页响了才有
  let soon: ReturnType<typeof setTimeout> | undefined;

  // 这几条不用再响了
  const settle = (names: string[]) => {
    names.forEach((x) => done.add(x));
    keep(DONE, [...done].slice(-100).join('\n'));
  };
  // 任务、插件各收各的，取不到就还用上次的；后发的那次说了算
  const load = async () => {
    const turn = ++asked, began = Date.now();
    due = began + RETRY;
    const get = async <T,>(path: string, put: (got: T) => void) => {
      const got = await peek<T>(path);
      if (turn === asked) put(got);
    };
    const all = await Promise.allSettled([
      get<{ tasks: Task[] }>('/tasks/upcoming', (got) => { tasks = got.tasks; }),
      get<PluginSummary[]>('/plugins', (got) => {
        // 刚在网页上设成了已经过去的时刻：不问，和手机一样。插件没有修改时间，只能比前后两次
        const at = Number(localStorage.getItem(EDITED));
        if (at) {
          const past = (list: PluginSummary[]) => rings([], list, at - LATE, at).map(nameOf);
          settle(past(got).filter((x) => !past(plugins).includes(x)));
          if (at <= began) localStorage.removeItem(EDITED); // 改之前就去取的，里面不一定有：记号留给下一次
        }
        plugins = got;
      }),
    ]);
    if (turn !== asked) return;
    // 从问的那一刻算：取到一半睡着了，醒来不当成刚取过。登录过期的也不急，人回来以前都取不到
    if (all.every((x) => x.status === 'fulfilled' || (x.reason as ApiError).status === 401)) due = began + REFRESH;
    if (all.some((x) => x.status === 'fulfilled')) clock?.wake(); // 多了、少了几条：看钟的重算。都没取到的，正在核对的等满：网可能马上就连上
  };
  // 到 to 为止该响、还没响的。晚了太久的、打开开关以前的不算
  const missed = (to: number) => {
    const now = Date.now(); // 核对的时候可能又睡了一觉，时钟也可能往回拨过
    return rings(tasks, plugins, Math.max(onSince(), now - LATE), Math.min(to, now)).filter((r) => !done.has(nameOf(r)));
  };
  const ring = (r: Ring) => {
    settle([nameOf(r)]);
    try {
      shown.push(notify(r, open));
    } catch { /* 这一条弹不出来，别的照样 */ }
  };

  const run = async () => {
    clock = startClock();
    done = new Set(localStorage.getItem(DONE)?.split('\n'));
    while (!over.signal.aborted) {
      const now = Date.now();
      due = Math.min(due, now + REFRESH); // 时钟被往回拨过
      if (now >= due || missed(now).length) {
        void load(); // 到点了也先核对一遍：可能刚在手机上做完、改了时间
        await clock.after(WAIT);
        if (over.signal.aborted) return;
        missed(now).forEach(ring);
      }
      const next = Math.min(due, rings(tasks, plugins, now, now + STEP)[0]?.at ?? now + STEP);
      await clock.after(Math.min(STEP, Math.max(0, next - Date.now())));
    }
  };

  const reload = (plugin = false) => {
    if (plugin) keep(EDITED, String(Date.now()));
    clearTimeout(soon);
    soon = setTimeout(() => {
      if (clock) void load();
      else keep(NEWS, String(Date.now())); // 不是替大家响的那个：告诉它
    }, SOON);
  };
  const onNews = (e: StorageEvent) => { if (e.key === NEWS && clock) void load(); };
  const onLine = () => { if (clock) void load(); }; // 刚连上网
  window.addEventListener('storage', onNews);
  window.addEventListener('online', onLine);
  const { locks } = navigator;
  if (!locks) void run();
  else locks.request('reminders', { signal: over.signal }, run).catch((e) => {
    if (over.signal.aborted) return;
    if (clock) throw e; // 响着响着程序出了错：照样传出去，错误上报才收得到
    void run(); // 不给「锁」：自己响
  });
  return {
    reload,
    stop: () => {
      over.abort();
      asked++; // 正在取的，回来也不算
      clearTimeout(soon);
      window.removeEventListener('storage', onNews);
      window.removeEventListener('online', onLine);
      shown.forEach((n) => n.close());
      clock?.close();
    },
  };
}
