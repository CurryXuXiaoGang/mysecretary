import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { browserBack, button, click, json, open, path, plugin, sent, server, setUp, tearDown, text, title } from './builder/testPage';
import { setLang } from './i18n';
import { desk, fakeDesk, noDesk, titles } from './reminders/testNotify';
import { testMode } from './api';
import { cookie, gone, inTest, switchTabs } from './testSession';

// 设置页的开关、点了通知去哪里、换账户时怎样。什么时候响在 reminders/bell.test.ts
let tasks: object[];
const START = new Date('2026-12-16T14:00:00');
const task = (id: string, startTime: string, extra = {}) => ({
  id, level: 4, title: '开会', description: null, periodStart: '2026-12-16', periodEnd: '2026-12-16', startTime: `${startTime}:00`, endTime: '23:00:00', estimatedDurationMin: null, status: 1, ...extra,
});
const reminder = { times: ['21:00'], days: [1, 2, 3, 4, 5, 6, 7], text: '今天体重多少？', schedule: '每天 21:00' };
const REMIND = '在这台电脑上提醒我', WHY = '任务开始、插件到点时弹通知。网页开着才响，手机照常响', BLOCKED = '浏览器没让弹通知，现在不会响。点地址栏左边的图标，把通知改成允许；Safari 在「设置 › 网站 › 通知」里改';

beforeEach(() => {
  setUp();
  fakeDesk({ permission: 'default' });
  vi.spyOn(window, 'focus').mockImplementation(() => {});
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  vi.setSystemTime(START);
  tasks = [task('5', '15:00')];
  server.shelf = [plugin('u-1', { reminder })];
  server.answer = (_, url) => {
    if (url === '/api/tasks/upcoming') return json({ tasks });
    if (url === '/api/tasks/5') return json(task('5', '15:00'));
  };
});
afterEach(() => { vi.useRealTimers(); tearDown(); noDesk(); vi.restoreAllMocks(); });

// 计时是假的：open、click 里等的那一下要由这里走
const during = async (doing: Promise<unknown>) => {
  let over = false;
  void doing.then(() => { over = true; }, () => { over = true; });
  while (!over) await vi.advanceTimersByTimeAsync(1);
  await doing;
};
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(5); });
const show = (...at: string[]) => during(open(...at));
const press = (el: Element) => during(click(el));
const until = (time: string) => act(async () => { await vi.advanceTimersByTimeAsync(new Date(`2026-12-16T${time}`).getTime() - Date.now()); });
const toggle = () => screen.queryByRole('switch', { name: new RegExp(REMIND) }) as HTMLInputElement | null;
const turnOn = async () => { await show('/', '/settings'); await press(toggle()!); };
const has = (s: string) => document.body.textContent!.includes(s);
const loads = () => sent('GET', '/api/tasks/upcoming').length;

describe('设置页的开关', () => {
  it('Scenario 第一次打开：默认关；点了才问，允许了就打开；刷新以后还是打开的；再点就关', async () => {
    await show('/', '/settings');
    expect([toggle()!.checked, has(WHY), desk.asked]).toEqual([false, true, 0]);
    await press(toggle()!);
    expect([toggle()!.checked, desk.asked]).toEqual([true, 1]);
    await reopen();
    expect([toggle()!.checked, desk.asked]).toEqual([true, 0]);
    await press(toggle()!);
    expect([toggle()!.checked, localStorage.getItem('remindHere')]).toEqual([false, null]);
    await until('15:01:00');
    expect(titles()).toEqual([]);
  });
  // 刷新页面：本机记着的还在
  const reopen = async () => {
    const kept = localStorage.getItem('remindHere');
    vi.useRealTimers();
    tearDown();
    setUp();
    fakeDesk({ permission: 'granted' });
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(START);
    if (kept) localStorage.setItem('remindHere', kept);
    await show('/', '/settings');
  };
  it('Scenario 没有允许：还是关着，写明去哪里允许；以后在浏览器里允许了，说明收起来，再点就开', async () => {
    desk.answer = 'denied';
    await turnOn();
    expect([toggle()!.checked, has(BLOCKED), localStorage.getItem('remindHere')]).toEqual([false, true, null]);
    await act(async () => { desk.allow('granted'); });
    expect([toggle()!.checked, has(BLOCKED)]).toEqual([false, false]);
    await press(toggle()!);
    expect(toggle()!.checked).toBe(true);
  });
  it('关掉以后再打开：关着的时候错过的不补，之后的照样响', async () => {
    await turnOn();
    await until('14:50:00');
    await press(toggle()!);
    await until('15:02:00');
    tasks = [...tasks, task('6', '15:10', { title: '交报销单' })];
    await press(toggle()!);
    await until('15:11:00');
    expect(titles()).toEqual(['交报销单']);
  });
  it('点了没反应、把询问关掉了、浏览器悄悄拦下来的：也写明；离开再回来说明就收起来', async () => {
    desk.answer = 'default';
    await turnOn();
    expect([toggle()!.checked, has(BLOCKED), desk.asked]).toEqual([false, true, 1]);
    await press(screen.getByRole('link', { name: '返回' }));
    await press(screen.getByRole('link', { name: '阿明' }));
    expect([toggle()!.checked, has(BLOCKED), has(WHY)]).toEqual([false, false, true]);
  });
  it('Scenario 后来在浏览器里关掉了：写明现在不会响；改回来就好了', async () => {
    await turnOn();
    await act(async () => { desk.allow('denied'); });
    expect([toggle()!.checked, toggle()!.classList.contains('blocked'), has(BLOCKED), has(WHY)]).toEqual([true, true, true, false]);
    const before = loads();
    await until('15:01:00');
    expect([titles(), loads()]).toEqual([[], before]);
    await act(async () => { desk.allow('granted'); });
    expect([toggle()!.checked, toggle()!.classList.contains('blocked'), has(BLOCKED), has(WHY)]).toEqual([true, false, false, true]);
  });
  it('Scenario 手机浏览器：没有这个开关，也不响', async () => {
    fakeDesk({ touch: true });
    localStorage.setItem('remindHere', '1');
    await show('/', '/settings');
    await until('15:01:00');
    expect([title(), toggle(), has(REMIND), titles(), loads()]).toEqual(['设置', null, false, [], 0]);
  });
  it('平板先当触屏打开网页，后来接上键盘：设置里有了开关，打开就响', async () => {
    fakeDesk({ permission: 'default', touch: true });
    await show('/');
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
    await press(screen.getByRole('link', { name: '阿明' }));
    await press(toggle()!);
    await until('15:01:00');
    expect(titles()).toEqual(['开会']);
  });
  it('安卓的浏览器，被当成电脑的（有的三星手机、接了键盘的平板）：试过弹不了，没有这个开关，也不问能不能发通知', async () => {
    fakeDesk({ permission: 'default', illegal: true });
    await show('/', '/settings');
    expect([title(), toggle(), has(REMIND), desk.asked]).toEqual(['设置', null, false, 0]);
  });
  it('不能弹通知的浏览器：没有这个开关', async () => {
    Reflect.deleteProperty(window, 'Notification');
    localStorage.setItem('remindHere', '1');
    await show('/', '/settings');
    expect([title(), toggle()]).toEqual(['设置', null]);
  });
  it('Scenario 测试账户：换成一句说明；开着的也不响', async () => {
    fakeDesk({ permission: 'granted' });
    localStorage.setItem('remindHere', '1');
    inTest();
    await show('/', '/settings');
    expect([toggle(), has('测试账户不发通知')]).toEqual([null, true]);
    await until('15:01:00');
    expect([titles(), loads()]).toEqual([[], 0]);
  });
  it('在另一个标签页里开了、关了：这边跟着变', async () => {
    fakeDesk({ permission: 'granted' });
    await show('/', '/settings');
    const elsewhere = async (on: boolean) => {
      if (on) localStorage.setItem('remindHere', '1');
      else localStorage.removeItem('remindHere');
      await act(async () => { window.dispatchEvent(new StorageEvent('storage', { key: 'remindHere' })); });
    };
    await elsewhere(true);
    expect(toggle()!.checked).toBe(true);
    await elsewhere(false);
    await until('15:01:00');
    expect([toggle()!.checked, titles()]).toEqual([false, []]);
  });
  it('和「使用数据统计」是同一种开关，长得一样', async () => {
    await show('/', '/settings');
    expect(screen.getAllByRole('switch').map((x) => x.className)).toEqual(['switch', 'switch']);
  });
  it('英文界面', async () => {
    setLang('en', true);
    await show('/', '/settings');
    expect(screen.getByRole('switch', { name: /Remind me on this computer/ })).toBeTruthy();
  });
});

describe('开着的时候', () => {
  // 在别的标签页里退出、注销了；ago：多久以前
  const elsewhere = async (ago = 0) => {
    const newValue = String(Date.now() - ago);
    await act(async () => { window.dispatchEvent(new StorageEvent('storage', { key: 'signedOut', newValue })); });
    await settle();
  };
  const ringing = async (...at: string[]) => {
    fakeDesk();
    localStorage.setItem('remindHere', '1');
    await show(...at);
  };
  it('Scenario 点任务的通知：打开这条任务；返回回到原来那一页', async () => {
    await ringing('/', '/about');
    await until('15:00:06');
    expect(titles()).toEqual(['开会']);
    await act(async () => { desk.shown[0].onclick!(); });
    await settle();
    expect([path(), title()]).toEqual(['/task/5', '任务详情']);
    await during(browserBack());
    expect(path()).toBe('/about');
  });
  it('点插件的通知：打开提问页，问的那句在最下面', async () => {
    await ringing('/', '/about');
    await until('21:00:06');
    await act(async () => { desk.shown[1].onclick!(); });
    await settle();
    expect([path(), title()]).toEqual(['/ask/u-1', '体重记录']);
    expect(document.querySelector('.msgs .msg:last-child .bubble')!.textContent).toContain('今天体重多少？');
  });
  it('Scenario 正在新建插件，填到一半点了提醒：先问；留下什么都不变，离开就去那一页', async () => {
    await ringing('/plugins', '/plugins/new');
    await press(button(/记东西，回头看/));
    fireEvent.change(screen.getByRole('textbox', { name: '名字' }), { target: { value: '早上称重' } });
    await until('15:00:06');
    await act(async () => { desk.shown[0].onclick!(); });
    await settle();
    const ask = () => screen.queryByRole('dialog');
    expect([path(), ask()!.textContent!.includes('还没保存，要离开吗？')]).toEqual(['/plugins/new', true]);
    await press(within(ask()!).getByRole('button', { name: '留下' }));
    expect([path(), (screen.getByRole('textbox', { name: '名字' }) as HTMLInputElement).value]).toEqual(['/plugins/new', '早上称重']);
    await act(async () => { desk.shown[0].onclick!(); });
    await settle();
    await press(within(ask()!).getByRole('button', { name: '离开' }));
    expect(path()).toBe('/task/5');
  });
  it('正在问要不要离开的时候按了浏览器的后退：当作留下，表单不动', async () => {
    await ringing('/plugins', '/plugins/new');
    await press(button(/到点叫我/));
    await press(button('下一步'));
    fireEvent.change(document.querySelector('input[type=time]')!, { target: { value: '11:00' } });
    const step = title();
    await until('15:00:06');
    await act(async () => { desk.shown[0].onclick!(); });
    await settle();
    expect(screen.queryByRole('dialog')).not.toBeNull();
    await during(browserBack());
    expect([screen.queryByRole('dialog'), path(), title(), (document.querySelector('input[type=time]') as HTMLInputElement).value]).toEqual([null, '/plugins/new', step, '11:00']);
  });
  it('正在新建插件，什么都没填：直接去', async () => {
    await ringing('/plugins', '/plugins/new');
    await until('15:00:06');
    await act(async () => { desk.shown[0].onclick!(); });
    await settle();
    expect(path()).toBe('/task/5');
  });
  it('在这个网页上说完一句、改了插件：马上重取', async () => {
    await ringing('/');
    await until('14:00:30');
    const before = loads();
    server.answer = (method, url) => {
      if (url === '/api/tasks/upcoming') return json({ tasks: [task('9', '14:01', { title: '喝口水' })] });
      if (method === 'POST') return new Response('data: {"type":"text","content":"好"}\n\ndata: {"type":"done"}\n\n');
    };
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '一分钟后喝口水' } });
    await press(button('发送'));
    await until('14:01:06');
    expect([loads() > before, titles()]).toEqual([true, ['喝口水']]);
  });
  it('刚在这个网页上装了一个提醒时间刚过的插件：不问，和手机一样', async () => {
    const late = { ...reminder, times: ['14:01'] };
    server.shelf = [plugin('u-1', { reminder: late, installed: false })];
    await ringing('/plugins', '/plugins/u-1');
    await until('14:02:00');
    const usual = server.answer;
    server.answer = (method, url, body) => {
      if (method !== 'POST' || url !== '/api/plugins/u-1/installation') return usual(method, url, body);
      server.shelf = [plugin('u-1', { reminder: late })];
      return json({});
    };
    const before = loads();
    await press(button('安装'));
    await until('14:05:00');
    expect([loads() > before, titles()]).toEqual([true, []]);
  });
  it('秘书正在回话的时候也照样弹；弹过的留着，不会自己收走', async () => {
    await ringing('/');
    server.answer = (method, url) => (method === 'POST' ? new Response(new ReadableStream({})) : url === '/api/tasks/upcoming' ? json({ tasks }) : undefined);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '讲个长故事' } });
    await press(button('发送'));
    await until('15:30:00');
    expect([titles(), desk.shown[0].close.mock.calls.length]).toEqual([['开会'], 0]);
  });
  it('切到测试账户：停下来，弹过的收掉；切回来接着响，不把错过的一股脑补上', async () => {
    await ringing('/', '/settings');
    await until('15:00:06');
    testMode.enter();
    await act(async () => { window.dispatchEvent(new StorageEvent('storage', { key: 'testMode' })); });
    await settle();
    expect(desk.shown[0].close).toHaveBeenCalled();
    tasks = [task('5', '15:00'), task('6', '15:20', { title: '错过的' }), task('7', '15:40', { title: '之后的' })];
    await until('15:30:00');
    testMode.leave();
    await act(async () => { window.dispatchEvent(new StorageEvent('storage', { key: 'testMode' })); });
    await until('15:41:00');
    expect(titles()).toEqual(['开会', '之后的']);
  });
  it('Scenario 在另一个标签页里退出登录（或者注销）了：这边也停下，弹过的收掉，去登录页', async () => {
    await ringing('/', '/about');
    await until('15:00:06');
    tasks = [...tasks, task('6', '15:20', { title: '退出以后的' })];
    sessionStorage.setItem('pluginDraft:u1:new', '{}');
    cookie.user = null; // 那一页已经退掉了
    await elsewhere();
    expect([desk.shown[0].close.mock.calls.length > 0, gone.length, Object.keys(sessionStorage)]).toEqual([true, 1, []]);
    const before = loads();
    await until('15:30:00');
    expect([titles(), loads()]).toEqual([['开会'], before]);
  });
  it.each([['同一个人', 'u1', 0], ['换了人', 'u2', 1]])('这个标签页睡着了，期间在别处退出、%s又登录了，醒来才知道：先问一声，不赶去登录页', async (_, who, home) => {
    await ringing('/', '/feedback');
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '写到一半' } });
    cookie.user = who as string;
    await elsewhere(60_000);
    expect([gone.length, path() === '/' ? 1 : 0]).toEqual([0, home]);
    if (!home) expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('写到一半');
  });
  it('睡醒才知道退出了、也没有人再登录：停下，去登录页', async () => {
    await ringing('/', '/about');
    await until('15:00:06');
    sessionStorage.setItem('pluginDraft:u1:new', '{}');
    cookie.user = null;
    await elsewhere(60_000);
    expect([desk.shown[0].close.mock.calls.length > 0, gone.length, Object.keys(sessionStorage)]).toEqual([true, 1, []]);
  });
  it('想注销，可是登录已经失效了、点「去登录」：不告诉别的标签页，没保存的插件还在', async () => {
    await ringing('/', '/settings');
    sessionStorage.setItem('pluginDraft:u1:new', '{}');
    server.answer = (_m, url) => (url.endsWith('/auth/account/delete') ? json({}, 401) : undefined);
    const inDialog = (name: string) => within(screen.getByRole('dialog')).getByRole('button', { name });
    await press(button('注销账户'));
    await press(inDialog('确认注销'));
    await press(inDialog('去登录'));
    expect([gone.length, localStorage.getItem('signedOut'), Object.keys(sessionStorage)]).toEqual([1, null, ['pluginDraft:u1:new']]);
  });
  it.each([['退出登录', '退出登录', '退出'], ['注销账号', '注销账户', '确认注销']])('浏览器里存不下东西了：%s照样走得成', async (_, row, yes) => {
    await ringing('/', '/settings');
    server.answer = (_m, url) => (url.endsWith('/auth/logout') || url.endsWith('/auth/account/delete') ? json({ success: true }) : undefined);
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('', 'QuotaExceededError'); });
    await press(button(row));
    await press(within(screen.getByRole('dialog')).getByRole('button', { name: yes }));
    full.mockRestore();
    expect([gone.length, has('注销失败')]).toEqual([1, false]);
  });
  it.each<[string, () => Promise<void>]>([
    ['退出登录', async () => { await press(button('退出登录')); await press(within(screen.getByRole('dialog')).getByRole('button', { name: '退出' })); }],
    ['注销账号', async () => { await press(button('注销账户')); await press(within(screen.getByRole('dialog')).getByRole('button', { name: '确认注销' })); }],
  ])('在这个标签页里%s：弹过的收掉，也告诉别的标签页', async (_, act) => {
    await ringing('/', '/settings');
    await until('15:00:06');
    server.answer = (_m, url) => (url.endsWith('/auth/logout') || url.endsWith('/auth/account/delete') ? json({ success: true }) : undefined);
    expect(localStorage.getItem('signedOut')).toBeNull();
    await act();
    expect([desk.shown[0].close.mock.calls.length > 0, localStorage.getItem('signedOut') !== null]).toEqual([true, true]);
  });
  it('只是登录过期：不告诉别的标签页，各自等人回来', async () => {
    await ringing('/', '/about');
    cookie.user = null;
    await act(async () => { switchTabs(); });
    await settle();
    expect([gone.length, localStorage.getItem('signedOut')]).toEqual([1, null]);
  });
  it('没有允许、关着：一次都不取', async () => {
    fakeDesk({ permission: 'default' });
    await show('/');
    await until('15:01:00');
    expect(loads()).toBe(0);
  });
  it('Scenario 写到一半登录过期：不跳走，写的还在，早就取到的照样弹；人回来才去登录页', async () => {
    await ringing('/', '/feedback');
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '写到一半' } });
    cookie.user = null;
    await until('16:00:00');
    expect([titles(), gone.length, (screen.getByRole('textbox') as HTMLTextAreaElement).value]).toEqual([['开会'], 0, '写到一半']);
    await act(async () => { switchTabs(); });
    await settle();
    expect(gone.length).toBe(1);
  });
  it.each(['/', '/about'])('人回来时：顺便重取一次，在 %s 也一样', async (at) => {
    await ringing('/', at);
    await until('14:01:00');
    const before = loads();
    await act(async () => { switchTabs(); });
    await until('14:01:01');
    expect(loads()).toBe(before + 1);
  });
  it('在页面上打了勾：马上重取，到点不弹', async () => {
    await ringing('/', '/task/5');
    const before = loads();
    server.answer = (method, url) => {
      if (method === 'PATCH') { tasks = [task('5', '15:00', { status: 2 })]; return json({}); }
      if (url === '/api/tasks/upcoming') return json({ tasks });
      if (url === '/api/tasks/5') return json(tasks[0]);
    };
    await press(screen.getByRole('checkbox'));
    await until('14:00:02');
    expect(loads()).toBe(before + 1);
    await until('15:01:00');
    expect(titles()).toEqual([]);
  });
});

describe('新建插件设提醒的那一步、插件详情页，按这台电脑开没开来写', () => {
  const PHONE = '到点手机上的 App 会响。保存以后，手机下次打开 App 就排上', HERE = '网页开着时，这台电脑也响', OFF = '这台电脑没有打开提醒';
  const toRemind = async () => {
    await show('/plugins', '/plugins/new');
    await press(button(/到点叫我/));
    await press(button('下一步'));
  };
  it('Scenario 这台电脑也会响：打开过的写明也响，不问能不能发通知', async () => {
    fakeDesk();
    localStorage.setItem('remindHere', '1');
    await toRemind();
    expect([has(PHONE), has(HERE), has(OFF), desk.asked]).toEqual([true, true, false, 0]);
    expect(screen.getByText(/网页开着时，这台电脑也响/).textContent).toBe('网页开着时，这台电脑也响。'); // 单独一行，不和前一句连着读
  });
  it('没打开的写明不响，可以去设置；填过的先问要不要离开', async () => {
    await toRemind();
    expect([has(PHONE), has(HERE), has(OFF), desk.asked]).toEqual([true, false, true, 0]);
    fireEvent.change(document.querySelector('input[type=time]')!, { target: { value: '11:00' } });
    await press(screen.getByRole('link', { name: '去设置' }));
    expect(screen.getByRole('dialog').textContent).toContain('还没保存，要离开吗？');
    await press(within(screen.getByRole('dialog')).getByRole('button', { name: '离开' }));
    expect(path()).toBe('/settings');
  });
  it('打开过、后来被浏览器关掉了通知：写真正的原因，不说没有打开', async () => {
    fakeDesk({ permission: 'denied' });
    localStorage.setItem('remindHere', '1');
    await toRemind();
    expect([has(PHONE), has(HERE), has(OFF), has(BLOCKED)]).toEqual([true, false, false, true]);
  });
  it('手机浏览器里只说手机响', async () => {
    fakeDesk({ touch: true });
    await toRemind();
    expect([has(PHONE), has(HERE), has(OFF)]).toEqual([true, false, false]);
    expect(document.querySelector('.notice')!.children).toHaveLength(0); // 没话说就不多出一行
  });
  it('详情页：设了提醒的才写', async () => {
    await show('/plugins', '/plugins/u-1');
    expect([has(OFF), text().includes('网页不响')]).toEqual([true, false]);
    await press(screen.getByRole('link', { name: '去设置' }));
    expect(path()).toBe('/settings');
  });
  it('详情页：没设提醒的、还没装的、测试账户里不写', async () => {
    server.shelf = [plugin('u-1'), plugin('u-2', { reminder, installed: false })];
    await show('/plugins', '/plugins/u-1');
    expect(has(OFF)).toBe(false);
    tearDown();
    setUp();
    server.shelf = [plugin('u-2', { reminder, installed: false })];
    await show('/plugins', '/plugins/u-2');
    expect(has(OFF)).toBe(false);
  });
  it('测试账户里只说不发通知，不写这台电脑响不响', async () => {
    inTest();
    await show('/plugins', '/plugins/u-1');
    expect([title(), has(OFF)]).toEqual(['体重记录', false]);
    cleanup();
    await toRemind();
    expect([has('测试账户不发通知'), has(PHONE), has(OFF)]).toEqual([true, false, false]);
  });
});
