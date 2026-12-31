import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLang } from '../i18n';
import { PluginSummary } from '../plugins/types';
import { resetSession, signIn } from '../testSession';
import { Task } from '../types';
import { ringBells } from './bell';
import { turnOff, turnOn } from './notify';
import { desk, fakeDesk, noDesk, titles } from './testNotify';

const fetchMock = vi.fn();
let tasks: Task[], plugins: PluginSummary[], stop: () => void, reload: (edited?: boolean) => void, offline: boolean;
const open = vi.fn();
const task = (id: string, startTime: string, extra: Partial<Task> = {}): Task => ({
  id, level: 4, title: `任务${id}`, description: null, periodStart: '2026-12-16', periodEnd: '2026-12-16', startTime: `${startTime}:00`, endTime: '23:59:00',
  estimatedDurationMin: null, status: 1, ...extra,
});
const weight = (extra: Partial<PluginSummary> = {}): PluginSummary => ({
  id: 'u-1', name: '体重记录', icon: { glyph: '重', color: '#4F6AF0' }, intro: '', needsAccount: false, hasDailyCard: false, installed: true,
  serviceName: null, connection: null, kind: 'recipe', mine: true, needsFix: false, hasPlan: false,
  reminder: { times: ['21:00'], days: [1, 2, 3, 4, 5, 6, 7], text: '今天体重多少？', schedule: '每天 21:00' }, ...extra,
});
const clock = (time: string, day = 16) => new Date(`2026-12-${day}T${time}`);
const until = (time: string, day?: number) => vi.advanceTimersByTimeAsync(clock(time, day).getTime() - Date.now());
// 电脑睡着了：钟走了，定时没走；醒来以后浏览器的定时接着跑
const sleep = async (time: string) => { vi.setSystemTime(clock(time)); await vi.advanceTimersByTimeAsync(30_000); };
const start = async (at = '14:00:00') => {
  vi.setSystemTime(clock(at));
  ({ stop, reload } = ringBells(open));
  await vi.advanceTimersByTimeAsync(0);
};
const loads = () => fetchMock.mock.calls.filter((c) => c[0] === '/api/tasks/upcoming').length;
const reply = (url: string) => new Response(JSON.stringify(url === '/api/plugins' ? plugins : { tasks }));
// 网慢：给的是服务端收到请求那一刻的，路上走了 ms 毫秒
const slow = (ms: number) => fetchMock.mockImplementation((url: string) => {
  const got = reply(url);
  return new Promise((r) => { setTimeout(() => r(got), ms); });
});
const saidAt = (time: string) => ({ updatedAt: clock(time).toISOString() }); // 什么时候加的、改的

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  setLang('zh', false);
  resetSession();
  signIn();
  fakeDesk();
  [tasks, plugins, offline] = [[task('1', '15:00')], [], false];
  open.mockReset();
  fetchMock.mockReset().mockImplementation(async (url: string) => {
    if (offline) throw new TypeError('offline');
    return reply(url);
  });
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => { stop?.(); vi.useRealTimers(); noDesk(); });

describe('网页开着时到点弹通知', () => {
  it('Scenario 网页放在后台：15:00 的任务到点才弹，不提前；只弹一次，只有标题', async () => {
    await start();
    await until('14:59:59');
    expect(titles()).toEqual([]);
    await until('15:01:00');
    expect(titles()).toEqual(['任务1']);
    expect(desk.shown[0].options.body).toBeUndefined();
    await until('18:00:00');
    expect(titles()).toEqual(['任务1']);
  });
  it('Scenario 插件到点：标题是插件名，正文是那句话；第二天还响', async () => {
    [tasks, plugins] = [[], [weight()]];
    await start();
    await until('21:01:00');
    expect(desk.shown.map((n) => [n.title, n.options.body])).toEqual([['体重记录', '今天体重多少？']]);
    await until('21:01:00', 17);
    expect(titles()).toEqual(['体重记录', '体重记录']);
  });
  it('同一刻的几条都弹，前后几分钟的也不漏', async () => {
    tasks = [task('1', '15:00'), task('2', '15:00'), task('3', '15:01'), task('4', '15:20')];
    await start();
    await until('15:21:00');
    expect(titles()).toEqual(['任务1', '任务2', '任务3', '任务4']);
  });
  it('Scenario 合上盖子错过了：晚了 3 分钟补一次，晚了一个小时不补', async () => {
    await start();
    await until('14:50:00');
    await sleep('15:03:00');
    expect(titles()).toEqual(['任务1']);
    tasks = [task('2', '16:00'), task('3', '17:10')];
    reload();
    await until('15:50:00');
    await sleep('17:00:00');
    expect(titles()).toEqual(['任务1']);
    await until('17:11:00');
    expect(titles()).toEqual(['任务1', '任务3']);
  });
  it('到点正在核对时电脑睡着了：醒来晚了 7 分钟，不弹；只睡了 2 分钟的照样弹', async () => {
    tasks = [task('1', '15:00'), task('2', '16:00')];
    await start();
    for (const [at, back] of [['15:00:01', '15:07:00'], ['16:00:01', '16:02:00']]) {
      await until(at.slice(0, 2) === '15' ? '14:59:58' : '15:59:58');
      fetchMock.mockImplementationOnce(() => new Promise(() => {})); // 核对的那次还没回来
      await until(at);
      vi.setSystemTime(clock(back));
      await vi.advanceTimersByTimeAsync(10_000);
    }
    expect(titles()).toEqual(['任务2']);
  });
  it('晚了 4 分 50 秒还补，晚了 5 分 10 秒不补', async () => {
    tasks = [task('1', '15:00'), task('2', '16:00')];
    await start();
    for (const [before, back] of [['14:59:50', '15:04:50'], ['15:59:50', '16:05:10']]) {
      await until(before);
      vi.setSystemTime(clock(back));
      reload();
      await vi.advanceTimersByTimeAsync(1000);
    }
    expect(titles()).toEqual(['任务1']);
  });
  it('打开开关以前的不补；关掉再打开也一样', async () => {
    vi.setSystemTime(clock('15:03:00'));
    await turnOn();
    await start('15:03:00');
    await until('15:30:00');
    expect(titles()).toEqual([]);
    stop();
    turnOff();
    tasks = [task('2', '16:00')];
    vi.setSystemTime(clock('16:02:00'));
    await turnOn();
    await start('16:02:00');
    await until('16:30:00');
    expect(titles()).toEqual([]);
  });
  it('正好在到点那一刻刷新了网页：不漏，也不响两遍', async () => {
    tasks = [task('1', '15:00'), task('2', '15:02')];
    await start();
    await until('14:59:59');
    fetchMock.mockImplementationOnce(() => new Promise(() => {}));
    await until('15:00:01');
    stop(); // 还在核对
    expect(titles()).toEqual([]);
    await start('15:00:03');
    await until('15:01:00');
    expect(titles()).toEqual(['任务1']);
    stop();
    await start('15:01:30');
    await until('15:03:00');
    expect(titles()).toEqual(['任务1', '任务2']);
  });
  it('到点那会儿断了网，按早先取到的弹了；网好了马上刷新：不再弹一遍', async () => {
    await start();
    await until('14:59:50');
    offline = true;
    await until('15:00:30');
    stop();
    offline = false;
    await start('15:01:00');
    await until('15:10:00');
    expect(titles()).toEqual(['任务1']);
  });
  it('Scenario 过了点才说的：15:01 说「我三点就开始开会了」，不弹；正在核对别的那条时说的也一样', async () => {
    tasks = [];
    await start('14:59:55');
    await until('15:01:00');
    tasks = [task('1', '15:00', saidAt('15:01:00'))];
    reload();
    await until('15:59:59');
    tasks = [task('2', '16:00')];
    slow(2500);
    reload();
    await until('16:00:01');
    tasks.push(task('3', '16:00', saidAt('16:00:01')));
    reload();
    await until('16:06:00');
    expect(titles()).toEqual(['任务2']);
  });
  it('只睡了 20 秒、正好跨过那一刻，醒来时人先回到了这一页：照样补', async () => {
    await start();
    await until('14:59:50');
    vi.setSystemTime(clock('15:00:10'));
    reload(); // 比看钟的先到
    await vi.advanceTimersByTimeAsync(30_000);
    expect(titles()).toEqual(['任务1']);
  });
});

describe('在手机上加的，网页到点以后才知道：晚了 5 分钟以内也补一次', () => {
  beforeEach(() => { tasks = []; });
  const added = (time: string) => { tasks = [task('9', '15:00', saidAt(time))]; };
  it('电脑睡着的时候加的', async () => {
    await start();
    await until('14:10:00');
    added('14:30:00');
    await sleep('15:03:00');
    expect(titles()).toEqual(['任务9']);
  });
  it('Scenario 刚唤醒时还没连上网：连上以后再补', async () => {
    await start();
    await until('14:10:00');
    added('14:30:00');
    offline = true;
    await sleep('15:02:00');
    expect(titles()).toEqual([]);
    offline = false;
    await until('15:04:00');
    expect(titles()).toEqual(['任务9']);
  });
  it('刚唤醒时网很慢，6 秒才回来', async () => {
    await start();
    await until('14:10:00');
    added('14:30:00');
    slow(6000);
    await sleep('15:02:00');
    await until('15:03:00');
    expect(titles()).toEqual(['任务9']);
  });
  it('正在取的时候睡着了，醒来才收到，里面还没有它：不当成刚取过，马上再取', async () => {
    await start();
    await until('14:09:58');
    slow(4000);
    await until('14:10:01');
    added('14:30:00');
    await sleep('15:02:00');
    await until('15:03:00');
    expect(titles()).toEqual(['任务9']);
  });
  it('网页一直开着，断了 8 分钟的网', async () => {
    await start('14:50:00');
    await until('14:54:00');
    offline = true;
    added('14:56:00');
    await until('15:02:00');
    offline = false;
    await until('15:04:00');
    expect(titles()).toEqual(['任务9']);
  });
  it('晚了 4 分多钟才连上网：一连上就去取，不等下一分钟', async () => {
    await start('14:50:00');
    await until('14:54:00');
    offline = true;
    added('14:56:00');
    await until('15:04:20');
    offline = false;
    window.dispatchEvent(new Event('online'));
    await until('15:04:22');
    expect(titles()).toEqual(['任务9']);
  });
  it('说的是「两分钟后提醒我」，网页还没轮到取', async () => {
    await start('14:57:00');
    await until('14:58:00');
    added('14:58:00');
    await until('15:01:59');
    expect(titles()).toEqual([]);
    await until('15:02:01');
    expect(titles()).toEqual(['任务9']);
  });
});

describe('刚在网页上改了插件：新的时刻已经过了的不问，和手机一样', () => {
  const asks = (id: string, time: string) => weight({ id, name: id, reminder: { ...weight().reminder!, times: [time] } });
  it.each([['这个标签页', true], ['另一个标签页', false]])('在%s里改成两分钟前：不问，刷新了也不问；第二天照样问', async (_, here) => {
    [tasks, plugins] = [[], [asks('u-1', '23:00')]];
    await start();
    const other = ringBells(open);
    await until('15:02:00');
    plugins = [asks('u-1', '15:00')];
    (here ? { reload } : other).reload(true);
    (here ? { reload } : other).reload(); // 接着又说了一次可能变了，不能盖掉「刚改了插件」
    await vi.advanceTimersByTimeAsync(200);
    if (!here) window.dispatchEvent(new StorageEvent('storage', { key: 'remindNews' }));
    await until('15:03:00');
    expect(localStorage.getItem('remindEdited')).toBeNull(); // 记号用完就收掉
    other.stop();
    stop();
    await start('15:03:00');
    await until('15:30:00');
    expect(titles()).toEqual([]);
    await until('15:01:00', 17);
    expect(titles()).toEqual(['u-1']);
  });
  it('刚改完没取到新的，过一会儿才取到：也不问', async () => {
    [tasks, plugins] = [[], [asks('u-1', '23:00')]];
    await start();
    await until('15:02:00');
    offline = true;
    plugins = [asks('u-1', '15:00')];
    reload(true);
    await until('15:02:30');
    offline = false;
    await until('15:04:00');
    expect(titles()).toEqual([]);
  });
  it('改之前就在取的那次后回来，里面还是旧的：也不问', async () => {
    [tasks, plugins] = [[], [asks('u-1', '23:00')]];
    await start();
    await until('15:01:59');
    slow(1050);
    reload(); // 15:01:59.100 去取，15:02:00.150 才回来
    await until('15:02:00.120');
    fetchMock.mockImplementation(async (url: string) => reply(url));
    plugins = [asks('u-1', '15:00')];
    reload(true);
    await until('15:10:00');
    expect(titles()).toEqual([]);
  });
  it('点「保存」的那一下也算人回来了：早先那次取回来，里面已经是新的，也不问', async () => {
    [tasks, plugins] = [[], [asks('u-1', '23:00')]];
    await start();
    await until('15:02:00');
    slow(150);
    reload(); // 人回来了：15:02:00.100 去取
    await until('15:02:00.090');
    plugins = [asks('u-1', '15:00')]; // 服务端存好了
    await until('15:02:00.180');
    reload(true); // 「存好了」这时才传回来，比取回来的早
    await until('15:10:00');
    expect(titles()).toEqual([]);
  });
  it('还在取的时候停了、马上又打开：停掉的那次取回来不算，也不问', async () => {
    [tasks, plugins] = [[], [asks('u-1', '23:00')]];
    await start();
    await until('15:02:00');
    slow(3000);
    plugins = [asks('u-1', '15:00')];
    reload(true);
    await until('15:02:01');
    stop();
    await start('15:02:01');
    await until('15:10:00');
    expect(titles()).toEqual([]);
  });
  it('设成一分钟以后，网断了一会儿、过了点才取到：照样补着问', async () => {
    [tasks, plugins] = [[], []];
    await start();
    await until('14:59:00');
    offline = true;
    plugins = [asks('u-1', '15:00')];
    reload(true);
    await until('15:00:30');
    offline = false;
    await until('15:02:00');
    expect(titles()).toEqual(['u-1']);
  });
  it('这时另一个插件正好到点、还在核对：它照样问', async () => {
    [tasks, plugins] = [[], [asks('u-1', '15:00'), asks('u-2', '23:00')]];
    await start();
    await until('14:59:59');
    slow(2000);
    await until('15:00:01');
    plugins = [asks('u-1', '15:00'), asks('u-2', '14:59')];
    reload(true);
    await until('15:01:00');
    expect(titles()).toEqual(['u-1']);
  });
  it('电脑睡着的时候在手机上设的：没过 5 分钟就补着问', async () => {
    [tasks, plugins] = [[], []];
    await start();
    await until('14:30:00');
    plugins = [asks('u-1', '15:00')];
    await sleep('15:03:00');
    expect(titles()).toEqual(['u-1']);
  });
});

describe('Scenario 开着三个标签页：只由一个来响', () => {
  it('不是它的，不弹，也不去取', async () => {
    noDesk();
    fakeDesk({ leading: false });
    vi.stubGlobal('fetch', fetchMock);
    await start();
    window.dispatchEvent(new StorageEvent('storage', { key: 'remindNews' }));
    window.dispatchEvent(new Event('online'));
    await until('15:01:00');
    expect([titles(), loads()]).toEqual([[], 0]);
  });
  it.each([['还在核对', '15:00:02'], ['已经响过', '15:00:05']])('原来那个%s时关掉了，接着由另一个响：一共只响一次', async (_, at) => {
    tasks = [task('1', '15:00'), task('2', '15:30')];
    await start('14:50:00');
    const other = ringBells(open);
    await until('14:59:59');
    slow(3000);
    await until(at);
    stop();
    ({ stop, reload } = other);
    await until('15:20:00');
    expect(titles()).toEqual(['任务1']);
    await until('15:31:00');
    expect(titles()).toEqual(['任务1', '任务2']);
  });
  it('还排着队就停了：不开看钟的线程，也不去取', async () => {
    const thread = vi.fn();
    vi.stubGlobal('Worker', class { terminate() {} constructor() { thread(); } });
    fakeDesk({ leading: false });
    await start();
    stop();
    await vi.advanceTimersByTimeAsync(0);
    expect([thread.mock.calls.length, loads()]).toEqual([0, 0]);
  });
  it('停下来以后让给别的标签页', async () => {
    await start();
    const taken = vi.fn(async () => {});
    void navigator.locks.request('reminders', { signal: new AbortController().signal }, taken);
    await vi.advanceTimersByTimeAsync(0);
    expect(taken).not.toHaveBeenCalled();
    stop();
    await vi.advanceTimersByTimeAsync(0);
    expect(taken).toHaveBeenCalled();
  });
});

describe('响之前按最新的来', () => {
  it('Scenario 手机上刚做完：14:59 打了勾，15:00 不弹', async () => {
    await start();
    await until('14:59:10');
    tasks = [task('1', '15:00', { status: 2 })];
    await until('15:10:00');
    expect(titles()).toEqual([]);
  });
  it.each<[string, () => void]>([
    ['改到了 16:00', () => { tasks = [task('1', '16:00')]; }], ['删掉了', () => { tasks = []; }],
  ])('手机上刚把任务%s：15:00 不弹', async (_, change) => {
    await start();
    await until('14:59:10');
    change();
    await until('15:10:00');
    expect(titles()).toEqual([]);
  });
  it('手机上刚卸载、刚改了话的插件：按新的来', async () => {
    [tasks, plugins] = [[], [weight(), weight({ id: 'u-2', name: '喝水' })]];
    await start();
    await until('20:59:10');
    plugins = [weight({ installed: false }), weight({ id: 'u-2', name: '喝水', reminder: { ...weight().reminder!, text: '喝了吗？' } })];
    await until('21:01:00');
    expect(desk.shown.map((n) => [n.title, n.options.body])).toEqual([['喝水', '喝了吗？']]);
  });
  it('Scenario 手机上刚加的：网页一直在后台，5 分钟内跟上', async () => {
    tasks = [];
    await start();
    await until('14:54:00');
    tasks = [task('9', '15:00')];
    await until('15:01:00');
    expect(titles()).toEqual(['任务9']);
  });
  it('平时 5 分钟取一次，不多取', async () => {
    tasks = [];
    await start();
    await until('14:20:30');
    expect(loads()).toBe(5); // 打开时一次，之后四次
  });
  it('网慢一点也还是 5 分钟一次，不越拖越晚：刚取完手机上就加的，也准点弹', async () => {
    tasks = [];
    slow(150);
    await start('14:54:58');
    await until('14:54:59');
    tasks = [task('9', '15:00')];
    await until('15:00:01');
    expect(titles()).toEqual(['任务9']);
  });
  it.each([['取不到', () => Promise.resolve(new Response('{}', { status: 500 }))], ['一直不回', () => new Promise<Response>(() => {})]])('只有插件列表%s：任务照样按最新的响', async (_, plug) => {
    tasks = [];
    fetchMock.mockImplementation((url: string) => (url === '/api/plugins' ? plug() : Promise.resolve(reply(url))));
    await start('14:50:00');
    tasks = [task('1', '15:00'), task('2', '15:00', { status: 2 })];
    await until('15:01:00');
    expect(titles()).toEqual(['任务1']);
  });
  it('刚唤醒、过了 3 秒才连上网：等一等再弹，睡着时在手机上打了勾的就不弹了', async () => {
    await start();
    await until('14:50:00');
    offline = true;
    tasks = [task('1', '15:00', { status: 2 })];
    vi.setSystemTime(clock('15:03:00'));
    await vi.advanceTimersByTimeAsync(23_000); // 20 秒后看的钟，没取到，正在等
    offline = false;
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(titles()).toEqual([]);
  });
  it('Scenario 断网：早就取到了的照样弹', async () => {
    await start();
    await until('14:55:00');
    offline = true;
    await until('15:01:00');
    expect(titles()).toEqual(['任务1']);
  });
  it('网卡住了、一直不回：最多等 5 秒，按上次取到的弹', async () => {
    await start();
    await until('14:59:10');
    fetchMock.mockImplementation(() => new Promise(() => {}));
    await until('15:00:06');
    expect(titles()).toEqual(['任务1']);
  });
  it('刚打开时没取到：过一会儿再取；这期间到点的，取到以后补上', async () => {
    offline = true;
    await start('14:58:30');
    await until('15:00:20');
    offline = false;
    await until('15:01:00');
    expect(titles()).toEqual(['任务1']);
  });
  it('登录过期了、人还没回来：5 分钟才再去问一次；又登录了，5 分钟内跟上', async () => {
    await start();
    await until('14:10:30');
    fetchMock.mockImplementation(async () => new Response('{}', { status: 401 })); // 续期也被拒
    const before = loads();
    await until('14:30:30');
    expect(loads() - before).toBe(4);
    fetchMock.mockImplementation(async (url: string) => reply(url));
    tasks = [task('9', '14:40')];
    await until('14:41:00');
    expect(titles()).toEqual(['任务9']);
  });
  it('在这个网页上刚说完一句「10 秒以后提醒我」：马上跟上，准点弹', async () => {
    tasks = [];
    await start('14:59:50');
    tasks = [task('9', '15:00')];
    reload();
    await until('14:59:59');
    expect(titles()).toEqual([]);
    await until('15:00:01');
    expect(titles()).toEqual(['任务9']);
  });
  it('一下子变了好几样（回到这一页，好几处都说可能变了）：只取一次', async () => {
    await start();
    const before = loads();
    reload();
    reload();
    await vi.advanceTimersByTimeAsync(50);
    reload();
    await vi.advanceTimersByTimeAsync(1000);
    expect(loads()).toBe(before + 1);
  });
  it('在另一个标签页里说的、改的：替大家响的这个马上跟上', async () => {
    tasks = [];
    await start('14:58:00');
    tasks = [task('9', '14:59')];
    window.dispatchEvent(new StorageEvent('storage', { key: 'remindNews' }));
    await until('14:59:01');
    expect(titles()).toEqual(['任务9']);
  });
  it('不是替大家响的那个标签页：自己不取，告诉别的标签页', async () => {
    noDesk();
    fakeDesk({ leading: false });
    vi.stubGlobal('fetch', fetchMock);
    await start();
    expect(localStorage.getItem('remindNews')).toBeNull();
    reload();
    await vi.advanceTimersByTimeAsync(200);
    expect([loads(), localStorage.getItem('remindNews') !== null]).toEqual([0, true]);
  });
  it('电脑睡了几秒，看钟的节拍错开了：也还是 5 分钟一次', async () => {
    tasks = [];
    await start('14:50:00');
    await until('14:50:05');
    vi.setSystemTime(clock('14:50:12'));
    await until('14:55:08');
    tasks = [task('9', '15:00')];
    await until('15:00:01');
    expect(titles()).toEqual(['任务9']);
  });
  it('只有插件列表没取到：过一分钟就再取，不等 5 分钟', async () => {
    [tasks, plugins] = [[], [weight({ reminder: { ...weight().reminder!, times: ['14:52'] } })]];
    let broken = true;
    fetchMock.mockImplementation(async (url: string) => (broken && url === '/api/plugins' ? new Response('{}', { status: 500 }) : reply(url)));
    await start('14:50:00');
    broken = false;
    await until('14:52:06');
    expect(titles()).toEqual(['体重记录']);
  });
  it('先问的取成了、后问的没取到：过一分钟就再取，不等 5 分钟', async () => {
    tasks = [];
    await start('14:50:00');
    slow(3000);
    reload();
    await vi.advanceTimersByTimeAsync(1000);
    offline = true;
    fetchMock.mockImplementation(async () => { throw new TypeError('offline'); });
    reload();
    await vi.advanceTimersByTimeAsync(5000);
    offline = false;
    fetchMock.mockImplementation(async (url: string) => reply(url));
    const before = loads();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(loads()).toBe(before + 1);
  });
  it('先问的后回来：旧的不盖掉新的', async () => {
    await start('14:58:00');
    let old!: (r: Response) => void;
    fetchMock.mockImplementation((url: string) => (url === '/api/plugins' ? Promise.resolve(new Response('[]')) : new Promise((r) => { old = r; })));
    reload();
    await vi.advanceTimersByTimeAsync(200);
    const before = [task('1', '14:59')];
    tasks = [];
    fetchMock.mockImplementation(async (url: string) => new Response(JSON.stringify(url === '/api/plugins' ? [] : { tasks })));
    reload();
    await vi.advanceTimersByTimeAsync(200);
    old(new Response(JSON.stringify({ tasks: before })));
    await vi.advanceTimersByTimeAsync(0);
    offline = true;
    fetchMock.mockImplementation(async () => { throw new TypeError('offline'); });
    await until('14:59:30');
    expect(titles()).toEqual([]);
  });
});

it('响过以后，电脑的时钟被往回拨了一分钟：再走到那一刻也不再响', async () => {
  await start();
  await until('15:00:30');
  vi.setSystemTime(clock('14:59:30'));
  await vi.advanceTimersByTimeAsync(120_000);
  expect(titles()).toEqual(['任务1']);
});
it('电脑的时钟被往回拨了一个小时：手机上新加的照样跟上', async () => {
  tasks = [];
  await start('15:50:00');
  await until('15:51:00');
  vi.setSystemTime(clock('14:51:00'));
  tasks = [task('9', '15:00')];
  await until('15:01:00');
  expect(titles()).toEqual(['任务9']);
});
it('到点正在核对时，时钟被往回拨了一个小时：不提前响，再走到那一刻才响；也不一觉睡一个小时', async () => {
  tasks = [task('1', '15:50'), task('2', '15:00')];
  await start('15:40:00');
  await until('15:49:59');
  slow(3000);
  await until('15:50:02');
  vi.setSystemTime(clock('14:50:02'));
  await until('14:59:59');
  expect(titles()).toEqual([]);
  await until('15:00:10');
  expect(titles()).toEqual(['任务2']);
  await until('15:50:10');
  expect(titles()).toEqual(['任务2', '任务1']);
});
it('电脑的时钟错到了明年，那会儿打开的开关；后来改对了：照样响', async () => {
  vi.setSystemTime(new Date('2027-12-16T09:00:00'));
  await turnOn();
  ({ stop, reload } = ringBells(open));
  await vi.advanceTimersByTimeAsync(60_000);
  vi.setSystemTime(clock('14:59:00'));
  await vi.advanceTimersByTimeAsync(90_000);
  expect(titles()).toEqual(['任务1']);
});
it('有一条弹的时候浏览器报错：别的照样弹，以后也照样', async () => {
  tasks = [task('1', '15:00'), task('2', '15:00'), task('3', '15:10')];
  await start();
  const Real = Notification;
  let broken = true;
  vi.stubGlobal('Notification', class extends Real {
    constructor(title: string, options?: NotificationOptions) { if (broken) { broken = false; throw new TypeError('Illegal constructor'); } super(title, options); }
  });
  await until('15:11:00');
  expect(titles()).toEqual(['任务2', '任务3']);
});
it('浏览器里存不下东西了：照样响，不反复响', async () => {
  tasks = [task('1', '15:00'), task('2', '15:10')];
  await start();
  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('', 'QuotaExceededError'); });
  expect(() => reload(true)).not.toThrow(); // 不然刚保存的插件会显示成没保存
  await until('15:11:00');
  full.mockRestore();
  expect(titles()).toEqual(['任务1', '任务2']);
});
it('响铃的程序自己出了错：传出去，错误上报才收得到，不悄悄停掉', async () => {
  const { locks } = navigator, unhandled = vi.fn();
  const request = (name: string, options: LockOptions, run: () => Promise<void>) => ({ catch: (next: (e: unknown) => void) => locks.request(name, options, run).catch(next).catch(unhandled) });
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
  tasks = [null as unknown as Task]; // 程序没料到的
  await start();
  expect(unhandled).toHaveBeenCalledWith(expect.any(TypeError));
});
it('浏览器不给「锁」：不等了，自己响', async () => {
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: async () => { throw new DOMException('', 'SecurityError'); } } });
  await start();
  await until('15:01:00');
  expect(titles()).toEqual(['任务1']);
});

describe('停下来', () => {
  it('退出登录、关掉开关：已经弹出来的也收掉', async () => {
    await start();
    await until('15:01:00');
    expect(desk.shown[0].close).not.toHaveBeenCalled();
    stop();
    expect(desk.shown[0].close).toHaveBeenCalled();
  });
  it('停了以后不弹，也不再取；正在核对时停的也不弹', async () => {
    await start();
    await until('14:59:50');
    let answer!: (r: Response) => void;
    fetchMock.mockImplementation(() => new Promise((r) => { answer = r; }));
    await until('15:00:01');
    const before = loads();
    stop();
    answer(new Response(JSON.stringify({ tasks })));
    await until('16:00:00');
    expect([titles(), loads()]).toEqual([[], before]);
  });
  it('刚说完一句就停：不再去取，也不听别的标签页说的、网连没连上', async () => {
    await start();
    const before = loads();
    reload();
    stop();
    window.dispatchEvent(new StorageEvent('storage', { key: 'remindNews' }));
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(1000);
    expect(loads()).toBe(before);
  });
  it('浏览器里把通知关掉了：不弹，不报错', async () => {
    await start();
    desk.allow('denied');
    await until('15:01:00');
    expect(titles()).toEqual([]);
  });
});

it('点了通知：关掉它，把窗口带到前面，去那一页', async () => {
  const focus = vi.spyOn(window, 'focus').mockImplementation(() => {});
  [tasks, plugins] = [[task('1', '15:00')], [weight()]];
  await start();
  await until('21:01:00');
  desk.shown[1].onclick!();
  desk.shown[0].onclick!();
  expect(open.mock.calls).toEqual([['/ask/u-1'], ['/task/1']]);
  expect(focus).toHaveBeenCalledTimes(2);
  expect(desk.shown[0].close).toHaveBeenCalled();
});
it('浏览器没有「锁」：每个标签页各弹各的，同一条用同一个 tag，后弹的替换先弹的', async () => {
  Reflect.deleteProperty(navigator, 'locks');
  await start();
  await until('15:01:00');
  expect(titles()).toEqual(['任务1']);
  expect(desk.shown[0].options.tag).toBe(`/task/1 ${clock('15:00:00').getTime()}`);
});
