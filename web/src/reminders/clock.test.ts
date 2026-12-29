import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { startClock } from './clock';
import script from './clock.worker.js?raw';

type Thread = { onmessage?: (e: { data: number }) => void; onerror?: () => void };
let posted: [number, number][], threads: Thread[], closed: boolean;
beforeEach(() => {
  vi.useFakeTimers();
  [posted, threads, closed] = [[], [], false];
  vi.stubGlobal('Worker', class implements Thread {
    onmessage?: Thread['onmessage'];
    onerror?: () => void;
    constructor() { threads.push(this); }
    postMessage(x: [number, number]) { posted.push(x); }
    terminate() { closed = true; }
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const done = async (p: Promise<void>) => { let yes = false; void p.then(() => { yes = true; }); await vi.advanceTimersByTimeAsync(0); return yes; };

it('在单独的线程里等，谁到点谁醒；页面自己不定时', async () => {
  const clock = startClock(), a = clock.after(100), b = clock.after(200);
  expect([posted.map((x) => x[1]), vi.getTimerCount()]).toEqual([[100, 200], 0]);
  threads[0].onmessage!({ data: posted[1][0] });
  expect([await done(a), await done(b)]).toEqual([false, true]);
});
it('线程里的那段：过了那么久，把编号发回来', () => {
  const back = vi.fn(), scope = {} as { onmessage: (e: { data: [number, number] }) => void };
  // oxlint-disable-next-line no-new-func
  new Function('self', 'postMessage', `with (self) { ${script} }`)(new Proxy(scope, { has: (_, k) => k === 'onmessage' }), back);
  scope.onmessage({ data: [7, 500] });
  vi.advanceTimersByTime(499);
  expect(back).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(back).toHaveBeenCalledWith(7);
});
it('wake：正在等的都马上醒；close：停掉线程，正在等的也醒', async () => {
  const clock = startClock(), a = clock.after(100);
  clock.wake();
  expect(await done(a)).toBe(true);
  const b = clock.after(100);
  clock.close();
  expect([await done(b), closed]).toEqual([true, true]);
});
it('线程没起来：正在等的先醒，以后用页面自己的定时', async () => {
  const clock = startClock(), a = clock.after(100);
  threads[0].onerror!();
  expect(await done(a)).toBe(true);
  const b = clock.after(100);
  expect(await done(b)).toBe(false);
  await vi.advanceTimersByTimeAsync(100);
  expect(await done(b)).toBe(true);
});
it('浏览器不给开线程：用页面自己的定时', async () => {
  vi.stubGlobal('Worker', class { constructor() { throw new Error('no'); } });
  const a = startClock().after(100);
  await vi.advanceTimersByTimeAsync(99);
  expect(await done(a)).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect(await done(a)).toBe(true);
});
