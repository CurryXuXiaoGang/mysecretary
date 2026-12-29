import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLang } from '../i18n';
import { PluginSummary } from '../plugins/types';
import { resetSession, signIn } from '../testSession';
import { Task } from '../types';
import { ringBells } from './bell';
import { desk, fakeDesk, noDesk, titles } from './testNotify';

const fetchMock = vi.fn();
let tasks: Task[], plugins: PluginSummary[], stop: () => void, reload: () => void, offline: boolean;
const open = vi.fn();
const task = (id: string, startTime: string, extra: Partial<Task> = {}): Task => ({
  id, level: 4, title: `任务${id}`, description: null, periodStart: '2026-12-16', periodEnd: '2026-12-16', startTime: `${startTime}:00`, endTime: '23:59:00',
  estimatedDurationMin: null, status: 1, ...extra,
});
const weight = (extra: Partial<PluginSummary> = {}): PluginSummary => ({
  id: 'u-1', name: '体重记录', icon: { glyph: '重', color: '#4F6AF0' }, intro: '', needsAccount: false, hasDailyCard: false, installed: true,
  serviceName: null, connection: null, kind: 'recipe', mine: true, needsFix: false,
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
    return new Response(JSON.stringify(url === '/api/plugins' ? plugins : { tasks }));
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
  it('刚打开开关：已经过了点的不补', async () => {
    await start('15:03:00');
    await until('15:30:00');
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
  it('刚在这个网页上说「我三点就开始开会了」：已经过了点的，和手机一样不弹；睡醒以后回到这一页，错过的照样补', async () => {
    tasks = [];
    await start('14:59:55');
    await until('15:00:10');
    tasks = [task('1', '15:00')];
    reload();
    await until('15:04:00');
    expect(titles()).toEqual([]);
    tasks = [task('2', '16:00')];
    reload();
    await until('15:50:00');
    await until('15:59:50');
    vi.setSystemTime(clock('16:02:00')); // 睡着了两分钟
    reload(); // 人回来的那一下，比看钟的先到
    await vi.advanceTimersByTimeAsync(30_000);
    expect(titles()).toEqual(['任务2']);
  });
  it('睡着的时候在手机上加的：醒来晚了 3 分钟，也补一次', async () => {
    tasks = [];
    await start();
    await until('14:10:00');
    tasks = [task('9', '15:00')];
    await sleep('15:03:00');
    expect(titles()).toEqual(['任务9']);
  });
});

describe('Scenario 开着三个标签页：只由一个来响', () => {
  it('不是它的，不弹，也不去取', async () => {
    noDesk();
    fakeDesk({ leading: false });
    vi.stubGlobal('fetch', fetchMock);
    await start();
    await until('15:01:00');
    expect([titles(), loads()]).toEqual([[], 0]);
  });
  it('原来那个关掉了，接着由它响；接手时刚过点的不再响一遍', async () => {
    noDesk();
    fakeDesk({ leading: false });
    vi.stubGlobal('fetch', fetchMock);
    tasks = [task('1', '15:00'), task('2', '15:30')];
    await start();
    await until('15:01:00');
    desk.release();
    await until('15:31:00');
    expect(titles()).toEqual(['任务2']);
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
it('电脑的时钟错到了明年，后来改对了：照样响', async () => {
  vi.setSystemTime(new Date('2027-12-16T09:00:00'));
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
