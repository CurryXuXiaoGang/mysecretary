# 电脑上开着网页时的到点提醒（add-web-reminders）实现计划

> **给执行计划的智能体：** 必须使用 superpowers:subagent-driven-development 逐个任务执行，并遵守 superpowers:test-driven-development。步骤用复选框（`- [ ]`）记录进度。做完一个任务，把 `tasks.md` 里对应的复选框也勾上，一起提交。

**目标：** 在设置里打开「在这台电脑上提醒我」以后，只要网页开着，任务开始、插件到点时电脑就弹通知；点一下打开那条任务，或者插件的提问页，回一句就记好。

**架构：** `web/src/reminders/` 是新的一块，和界面分开：`rules.ts` 算哪些该响，`clock.ts` 在单独的线程里看钟，`notify.ts` 管开关、权限和弹通知，`bell.ts` 把它们连起来（几个标签页里只由一个来响、到点先核对再弹）；`Reminders.tsx` 在登录以后启动它，`RemindHere.tsx` 是设置页的开关和几处说明。提问页 `/ask/<插件编号>` 用主页的聊天组件，多画一句「在问的话」。

**技术栈：** React 19、TypeScript、Vite、Vitest、Testing Library；浏览器自带的 `Notification`、Web Locks、`Worker`、`Permissions`。不加依赖。

**规格：** `openspec/changes/add-web-reminders/` 下的 `proposal.md`、`design.md`、`tasks.md`、`mockups/ask.html` 和 `specs/`；手机的规格是 `openspec/specs/notification/task-reminder/spec.md`、`openspec/changes/add-plugin-reminders/specs/notification/plugin-reminder/spec.md`。执行者要一起读。

## 全局约束

- **只改网页和文档：** 手机 App、后端、数据库、部署配置一个字不动；不加依赖。
- **红线：** 不做服务端推送，不装 Service Worker。网页关了就不响，说明里照实写。
- **通知权限：** 只有用户点设置页的开关才申请，别的地方都不申请。
- **不打断人：** 后台自己去取数据时，登录过期、被移出测试名单，都不能跳走、不能换账户。
- **文字：** 和手机同名的键逐字一样（`sharedtexts.test.ts` 会比）；网页自己的几句写在「只有网页才有的说明」下面。中英文都要有。
- **颜色、字号、圆角**只用 `web/src/theme.css` 里已有的变量和取值，深浅色都要看。
- **安全头：** 网页的 CSP 不许内联和 `data:` 脚本，所以看钟的线程是单独一个文件（`?url&no-inline`）。
- **正则不用「往回看」**（`(?<`）：iPhone 系统 16.3 以前的 Safari 不认识，整个网页都打不开。
- **测试：** 先放测试，看着它因为缺功能而失败，再放实现。测试名里带 Scenario 的对应规格场景，不要改名。
- **命令：** 从仓库根目录开始，`cd web`，`./node_modules/.bin/vitest run`、`./node_modules/.bin/tsc -b --noEmit`、`./node_modules/.bin/oxlint`（一条提示都不要有）。不用 `npx`。
- **diff 代码块：** 基于本分支开工时的提交，按任务顺序应用。每个任务的简报文件里用下面的命令取出第几个 diff，再在仓库根目录应用；对不上时照内容手改：

```bash
# pick.sh 简报文件 第几个
awk -v n="$2" '/^```diff$/{c++; on=(c==n); next} /^```$/{on=0} on' "$1" | git apply --index -
```

- **提交：** 每个任务提交一次，只加自己改的文件，提交信息结尾带 `Co-Authored-By` 一行。不推送、不开 PR，由主会话做。

## 要改的文件

| 文件 | 内容 | 任务 |
|---|---|---|
| `web/src/reminders/rules.ts`、`clock.ts`、`clock.worker.js`、`notify.ts`、`bell.ts`（新）、`touchOnly.ts`（新，从输入框里挪出来） | 哪些该响、看钟、弹通知、几个标签页只由一个来响 | 1 |
| `web/src/api.ts` | 后台取数据不打断人（任务 1）；改了任务、插件说一声（任务 3） | 1、3 |
| `web/src/pages/Ask.tsx`（新）、`chat/Chat.tsx`、`Composer.tsx`、`store.tsx`、`App.tsx` | 提问页；聊天里多画一句在问的话，回的第一句带上是哪个插件 | 2 |
| `web/src/reminders/Reminders.tsx`、`useRemind.ts`、`RemindHere.tsx`（新）、`App.tsx`、`pages/Settings.tsx`、`pages/PluginBuilder.tsx` | 登录以后启动；设置页的开关；点了通知离开新建插件页先问 | 3 |
| `web/src/builder/remind.tsx`、`pages/PluginDetail.tsx`、`reminders/RemindHere.tsx` | 几处说明按这台电脑开没开来写 | 4 |
| `openspec/`、`README.md`、`docs/architecture.md` | 文档 | 5 |

## 和 tasks.md 的对应

| 计划 | 做完勾 tasks.md | 计划 | 做完勾 tasks.md |
|---|---|---|---|
| Task 1 | 1.1 | Task 4 | 2.2 |
| Task 2 | 3.1 | Task 5 | 4.1 |
| Task 3 | 1.2、2.1 | Task 6 | 4.2 |

4.3 是上线后由主人做的，不在这份计划里。

## 写代码时定下的（和提案不一样，或者提案没写的地方）

- **几个标签页里只由一个来响**，用浏览器自带的「锁」。提案写的是各弹各的、靠同一个 `tag` 互相替换；查到 Safari 里 `tag` 不起作用，开几个标签页就会响几次。
- **每 20 秒看一次钟，放在单独的线程里。** 提案写的是定一个很久的闹钟；电脑睡着时定时不走，醒来会晚很多。量过：藏在后面的标签页里自己定时，每次晚 40 秒；在单独的线程里一秒不晚。
- **手机上新加的 5 分钟内跟上**，提案写 15 分钟。「10 分钟后提醒我」也来得及。
- **后台取数据时登录过期了，不跳去登录页。** 人可能正写到一半。早就取到的照样响，等人回来再去登录。
- **刚在网页上说的、改的，开始时间已经过了的不响。** 比如 15:01 说「我三点开始开会了」，和手机一样不弹。
- **新建插件填到一半，点了通知、点了「去设置」，先问要不要离开。** 以前这一页没有别的出口，对「去别处」一律不拦。
- **退出登录、切到测试账户时，弹过的通知也收掉**，和手机一样。

## 这份计划验证过什么

下面的代码在仓库外的副本里按任务顺序跑过，仓库里的代码没有动。文中的失败和通过数量都是实际输出。最后网页全部测试 1007 条通过，类型检查、lint、构建通过；网页文件压缩后从 154.9 KB 到 157.4 KB。

**真 Chrome 里：** 两个标签页，到点只有一个响，晚 0.01 秒；最后 3 秒在手机上打了勾的没响；点插件的通知到提问页，后退回到原来那页；关掉响的那个，另一个接着响。标签页藏在后面 7 分钟以后到点，晚 0.1 秒，这 7 分钟里一共取了 3 次数据。1280、390 宽，浅色深色，中英文，没有横向滚动。

**连本机真实的后端走过一遍，全过：** 设置里打开（真的问浏览器要了权限）；网页上说「1 分钟后开会」，到点响；手机接口上建的体重插件，到点问；点通知回 62.4，记进了插件，聊天记录里依次是问的那句、62.4、秘书的回复；没回就走，记录和点数都没变；插件在手机上删了，提问页说没找到，照样能聊。

**故意改坏 59 处，都抓得到**，比如：不核对就弹、晚一个小时也补、每个标签页都响、旧的结果盖掉新的、睡醒以后把错过的抹掉、测试账户也弹、后台登录过期跳走、填到一半点通知就丢了。

---

### Task 1：什么时候响（tasks.md 1.1）

**文件：**
- 新建：`web/src/reminders/bell.test.ts`
- 新建：`web/src/reminders/bell.ts`
- 新建：`web/src/reminders/clock.test.ts`
- 新建：`web/src/reminders/clock.ts`
- 新建：`web/src/reminders/clock.worker.js`
- 新建：`web/src/reminders/notify.ts`
- 新建：`web/src/reminders/rules.test.ts`
- 新建：`web/src/reminders/rules.ts`
- 新建：`web/src/reminders/testNotify.ts`
- 新建：`web/src/touchOnly.ts`
- 修改：`web/src/api.test.ts`
- 修改：`web/src/api.ts`
- 修改：`web/src/chat/Composer.tsx`
- 修改：`web/src/plugins.test.tsx`
- 修改：`web/src/plugins/types.ts`

**接口：**
- 产出：`rings(tasks, plugins, from, to): Ring[]`（`Ring` 是 `{ at, title, body?, path }`）；`startClock(): { after(ms), wake(), close() }`；`notify.ts` 的 `isOn`、`canRemind`、`allowed`、`turnOn`、`turnOff`、`onPermission(changed)`、`notify(ring, open)`、`SEEN`；`ringBells(open): { reload(), stop() }`；`touchOnly()`；`api.ts` 的 `peek(path)`（后台取数据，不打断人）。
- `testNotify.ts` 只有测试用。

- [ ] **步骤 1：放测试**

```diff
diff --git a/web/src/api.test.ts b/web/src/api.test.ts
index 3ca4f98..486e61a 100644
--- a/web/src/api.test.ts
+++ b/web/src/api.test.ts
@@ -1,5 +1,5 @@
 import { describe, it, expect, beforeEach, vi } from 'vitest';
-import { api, authFetch, browser, deleteAccount, logout, onSignedOut, onTestSessionLost, testMode, toLogin } from './api';
+import { api, authFetch, browser, deleteAccount, logout, onSignedOut, onTestSessionLost, peek, testMode, toLogin } from './api';
 import { setLang } from './i18n';
 
 const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
@@ -43,6 +43,24 @@ describe('api', () => {
     expect(signedOut).toHaveBeenCalled();
     expect(testMode.on()).toBe(false);
   });
+  it('后台自己去取的：照样续期；续不了也不打断人，不去登录页，测试记号也不动', async () => {
+    fetchMock.mockResolvedValueOnce(json(401, {})).mockResolvedValueOnce(json(200, {})).mockResolvedValueOnce(json(200, { ok: 1 }));
+    await expect(peek('/plugins')).resolves.toEqual({ ok: 1 });
+    testMode.enter();
+    fetchMock.mockImplementation(async () => json(401, {}));
+    await expect(peek('/plugins')).rejects.toMatchObject({ status: 401 });
+    expect([signedOut.mock.calls.length, testMode.on()]).toEqual([0, true]);
+    const lost = vi.fn();
+    onTestSessionLost(lost);
+    fetchMock.mockImplementation(async () => json(403, { code: 'test_account_forbidden' }));
+    await expect(peek('/plugins')).rejects.toMatchObject({ status: 403 });
+    expect([lost.mock.calls.length, testMode.on()]).toEqual([0, true]);
+  });
+  it('后台取的和人点的撞在一起，共用的那次续期被拒：人点的照样去登录页', async () => {
+    fetchMock.mockImplementation(async () => json(401, {}));
+    await Promise.allSettled([peek('/plugins'), api('/users/me')]);
+    expect(signedOut).toHaveBeenCalledTimes(1);
+  });
   it('续期成功后仍是 401：当错误抛出，不退出、不循环', async () => {
     fetchMock.mockImplementation(async (url: string) => (url.startsWith(LOGIN) ? json(200, {}) : json(401, { message: 'x' })));
     await expect(api('/users/me')).rejects.toMatchObject({ status: 401 });
diff --git a/web/src/plugins.test.tsx b/web/src/plugins.test.tsx
index c72101f..5222b14 100644
--- a/web/src/plugins.test.tsx
+++ b/web/src/plugins.test.tsx
@@ -35,7 +35,7 @@ const news = (extra = {}) => plugin('ai-news', '每日AI新闻', '每天挑几
 const notes = (extra = {}) => plugin('feishu-notes', '飞书笔记', '说一句就记下', { needsAccount: true, serviceName: '飞书', connection: 'none', ...extra });
 const plan = (extra = {}) => plugin('speaking-12w', '表达力 12 周', '说得清楚、有条理', { kind: 'plan', ...extra });
 const water = (extra = {}) => plugin('u-7', '喝水', '说一句，就记下杯数', { kind: 'recipe', mine: true, ...extra });
-const weight = (extra = {}) => water({ reminder: { schedule: '每天 21:00' }, ...extra });
+const weight = (extra = {}) => water({ reminder: { times: ['21:00'], days: [1, 2, 3, 4, 5, 6, 7], text: '喝了几杯？', schedule: '每天 21:00' }, ...extra });
 const broken = (extra = {}) => plugin('u-8', '背单词', '', { kind: 'recipe', mine: true, needsFix: true, installed: true, ...extra });
 
 let shelf: Record<string, PluginDetail[]>; // 每个账户能用的插件
diff --git a/web/src/reminders/bell.test.ts b/web/src/reminders/bell.test.ts
new file mode 100644
index 0000000..1beffb1
--- /dev/null
+++ b/web/src/reminders/bell.test.ts
@@ -0,0 +1,364 @@
+import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
+import { setLang } from '../i18n';
+import { PluginSummary } from '../plugins/types';
+import { resetSession, signIn } from '../testSession';
+import { Task } from '../types';
+import { ringBells } from './bell';
+import { desk, fakeDesk, noDesk, titles } from './testNotify';
+
+const fetchMock = vi.fn();
+let tasks: Task[], plugins: PluginSummary[], stop: () => void, reload: () => void, offline: boolean;
+const open = vi.fn();
+const task = (id: string, startTime: string, extra: Partial<Task> = {}): Task => ({
+  id, level: 4, title: `任务${id}`, description: null, periodStart: '2026-12-16', periodEnd: '2026-12-16', startTime: `${startTime}:00`, endTime: '23:59:00',
+  estimatedDurationMin: null, status: 1, ...extra,
+});
+const weight = (extra: Partial<PluginSummary> = {}): PluginSummary => ({
+  id: 'u-1', name: '体重记录', icon: { glyph: '重', color: '#4F6AF0' }, intro: '', needsAccount: false, hasDailyCard: false, installed: true,
+  serviceName: null, connection: null, kind: 'recipe', mine: true, needsFix: false,
+  reminder: { times: ['21:00'], days: [1, 2, 3, 4, 5, 6, 7], text: '今天体重多少？', schedule: '每天 21:00' }, ...extra,
+});
+const clock = (time: string, day = 16) => new Date(`2026-12-${day}T${time}`);
+const until = (time: string, day?: number) => vi.advanceTimersByTimeAsync(clock(time, day).getTime() - Date.now());
+// 电脑睡着了：钟走了，定时没走；醒来以后浏览器的定时接着跑
+const sleep = async (time: string) => { vi.setSystemTime(clock(time)); await vi.advanceTimersByTimeAsync(30_000); };
+const start = async (at = '14:00:00') => {
+  vi.setSystemTime(clock(at));
+  ({ stop, reload } = ringBells(open));
+  await vi.advanceTimersByTimeAsync(0);
+};
+const loads = () => fetchMock.mock.calls.filter((c) => c[0] === '/api/tasks/upcoming').length;
+
+beforeEach(() => {
+  vi.useFakeTimers();
+  localStorage.clear();
+  setLang('zh', false);
+  resetSession();
+  signIn();
+  fakeDesk();
+  [tasks, plugins, offline] = [[task('1', '15:00')], [], false];
+  open.mockReset();
+  fetchMock.mockReset().mockImplementation(async (url: string) => {
+    if (offline) throw new TypeError('offline');
+    return new Response(JSON.stringify(url === '/api/plugins' ? plugins : { tasks }));
+  });
+  vi.stubGlobal('fetch', fetchMock);
+});
+afterEach(() => { stop?.(); vi.useRealTimers(); noDesk(); });
+
+describe('网页开着时到点弹通知', () => {
+  it('Scenario 网页放在后台：15:00 的任务到点才弹，不提前；只弹一次，只有标题', async () => {
+    await start();
+    await until('14:59:59');
+    expect(titles()).toEqual([]);
+    await until('15:01:00');
+    expect(titles()).toEqual(['任务1']);
+    expect(desk.shown[0].options.body).toBeUndefined();
+    await until('18:00:00');
+    expect(titles()).toEqual(['任务1']);
+  });
+  it('Scenario 插件到点：标题是插件名，正文是那句话；第二天还响', async () => {
+    [tasks, plugins] = [[], [weight()]];
+    await start();
+    await until('21:01:00');
+    expect(desk.shown.map((n) => [n.title, n.options.body])).toEqual([['体重记录', '今天体重多少？']]);
+    await until('21:01:00', 17);
+    expect(titles()).toEqual(['体重记录', '体重记录']);
+  });
+  it('同一刻的几条都弹，前后几分钟的也不漏', async () => {
+    tasks = [task('1', '15:00'), task('2', '15:00'), task('3', '15:01'), task('4', '15:20')];
+    await start();
+    await until('15:21:00');
+    expect(titles()).toEqual(['任务1', '任务2', '任务3', '任务4']);
+  });
+  it('Scenario 合上盖子错过了：晚了 3 分钟补一次，晚了一个小时不补', async () => {
+    await start();
+    await until('14:50:00');
+    await sleep('15:03:00');
+    expect(titles()).toEqual(['任务1']);
+    tasks = [task('2', '16:00'), task('3', '17:10')];
+    reload();
+    await until('15:50:00');
+    await sleep('17:00:00');
+    expect(titles()).toEqual(['任务1']);
+    await until('17:11:00');
+    expect(titles()).toEqual(['任务1', '任务3']);
+  });
+  it('刚打开开关：已经过了点的不补', async () => {
+    await start('15:03:00');
+    await until('15:30:00');
+    expect(titles()).toEqual([]);
+  });
+  it('正好在到点那一刻刷新了网页：不漏，也不响两遍', async () => {
+    tasks = [task('1', '15:00'), task('2', '15:02')];
+    await start();
+    await until('14:59:59');
+    fetchMock.mockImplementationOnce(() => new Promise(() => {}));
+    await until('15:00:01');
+    stop(); // 还在核对
+    expect(titles()).toEqual([]);
+    await start('15:00:03');
+    await until('15:01:00');
+    expect(titles()).toEqual(['任务1']);
+    stop();
+    await start('15:01:30');
+    await until('15:03:00');
+    expect(titles()).toEqual(['任务1', '任务2']);
+  });
+  it('刚在这个网页上说「我三点就开始开会了」：已经过了点的，和手机一样不弹；睡醒以后回到这一页，错过的照样补', async () => {
+    tasks = [];
+    await start('14:59:55');
+    await until('15:00:10');
+    tasks = [task('1', '15:00')];
+    reload();
+    await until('15:04:00');
+    expect(titles()).toEqual([]);
+    tasks = [task('2', '16:00')];
+    reload();
+    await until('15:50:00');
+    await until('15:59:50');
+    vi.setSystemTime(clock('16:02:00')); // 睡着了两分钟
+    reload(); // 人回来的那一下，比看钟的先到
+    await vi.advanceTimersByTimeAsync(30_000);
+    expect(titles()).toEqual(['任务2']);
+  });
+  it('睡着的时候在手机上加的：醒来晚了 3 分钟，也补一次', async () => {
+    tasks = [];
+    await start();
+    await until('14:10:00');
+    tasks = [task('9', '15:00')];
+    await sleep('15:03:00');
+    expect(titles()).toEqual(['任务9']);
+  });
+});
+
+describe('Scenario 开着三个标签页：只由一个来响', () => {
+  it('不是它的，不弹，也不去取', async () => {
+    noDesk();
+    fakeDesk({ leading: false });
+    vi.stubGlobal('fetch', fetchMock);
+    await start();
+    await until('15:01:00');
+    expect([titles(), loads()]).toEqual([[], 0]);
+  });
+  it('原来那个关掉了，接着由它响；接手时刚过点的不再响一遍', async () => {
+    noDesk();
+    fakeDesk({ leading: false });
+    vi.stubGlobal('fetch', fetchMock);
+    tasks = [task('1', '15:00'), task('2', '15:30')];
+    await start();
+    await until('15:01:00');
+    desk.release();
+    await until('15:31:00');
+    expect(titles()).toEqual(['任务2']);
+  });
+  it('停下来以后让给别的标签页', async () => {
+    await start();
+    const taken = vi.fn(async () => {});
+    void navigator.locks.request('reminders', { signal: new AbortController().signal }, taken);
+    await vi.advanceTimersByTimeAsync(0);
+    expect(taken).not.toHaveBeenCalled();
+    stop();
+    await vi.advanceTimersByTimeAsync(0);
+    expect(taken).toHaveBeenCalled();
+  });
+});
+
+describe('响之前按最新的来', () => {
+  it('Scenario 手机上刚做完：14:59 打了勾，15:00 不弹', async () => {
+    await start();
+    await until('14:59:10');
+    tasks = [task('1', '15:00', { status: 2 })];
+    await until('15:10:00');
+    expect(titles()).toEqual([]);
+  });
+  it.each<[string, () => void]>([
+    ['改到了 16:00', () => { tasks = [task('1', '16:00')]; }], ['删掉了', () => { tasks = []; }],
+  ])('手机上刚把任务%s：15:00 不弹', async (_, change) => {
+    await start();
+    await until('14:59:10');
+    change();
+    await until('15:10:00');
+    expect(titles()).toEqual([]);
+  });
+  it('手机上刚卸载、刚改了话的插件：按新的来', async () => {
+    [tasks, plugins] = [[], [weight(), weight({ id: 'u-2', name: '喝水' })]];
+    await start();
+    await until('20:59:10');
+    plugins = [weight({ installed: false }), weight({ id: 'u-2', name: '喝水', reminder: { ...weight().reminder!, text: '喝了吗？' } })];
+    await until('21:01:00');
+    expect(desk.shown.map((n) => [n.title, n.options.body])).toEqual([['喝水', '喝了吗？']]);
+  });
+  it('Scenario 手机上刚加的：网页一直在后台，5 分钟内跟上', async () => {
+    tasks = [];
+    await start();
+    await until('14:54:00');
+    tasks = [task('9', '15:00')];
+    await until('15:01:00');
+    expect(titles()).toEqual(['任务9']);
+  });
+  it('平时 5 分钟取一次，不多取', async () => {
+    tasks = [];
+    await start();
+    await until('14:20:30');
+    expect(loads()).toBe(5); // 打开时一次，之后四次
+  });
+  it('Scenario 断网：早就取到了的照样弹', async () => {
+    await start();
+    await until('14:55:00');
+    offline = true;
+    await until('15:01:00');
+    expect(titles()).toEqual(['任务1']);
+  });
+  it('网卡住了、一直不回：最多等 5 秒，按上次取到的弹', async () => {
+    await start();
+    await until('14:59:10');
+    fetchMock.mockImplementation(() => new Promise(() => {}));
+    await until('15:00:06');
+    expect(titles()).toEqual(['任务1']);
+  });
+  it('刚打开时没取到：过一会儿再取；这期间到点的，取到以后补上', async () => {
+    offline = true;
+    await start('14:58:30');
+    await until('15:00:20');
+    offline = false;
+    await until('15:01:00');
+    expect(titles()).toEqual(['任务1']);
+  });
+  it('在这个网页上刚说完一句「10 秒以后提醒我」：马上跟上，准点弹', async () => {
+    tasks = [];
+    await start('14:59:50');
+    tasks = [task('9', '15:00')];
+    reload();
+    await until('14:59:59');
+    expect(titles()).toEqual([]);
+    await until('15:00:01');
+    expect(titles()).toEqual(['任务9']);
+  });
+  it('一下子变了好几样（回到这一页，好几处都说可能变了）：只取一次', async () => {
+    await start();
+    const before = loads();
+    reload();
+    reload();
+    await vi.advanceTimersByTimeAsync(50);
+    reload();
+    await vi.advanceTimersByTimeAsync(1000);
+    expect(loads()).toBe(before + 1);
+  });
+  it('在另一个标签页里说的、改的：替大家响的这个马上跟上', async () => {
+    tasks = [];
+    await start('14:58:00');
+    tasks = [task('9', '14:59')];
+    window.dispatchEvent(new StorageEvent('storage', { key: 'remindNews' }));
+    await until('14:59:01');
+    expect(titles()).toEqual(['任务9']);
+  });
+  it('不是替大家响的那个标签页：自己不取，告诉别的标签页', async () => {
+    noDesk();
+    fakeDesk({ leading: false });
+    vi.stubGlobal('fetch', fetchMock);
+    await start();
+    expect(localStorage.getItem('remindNews')).toBeNull();
+    reload();
+    await vi.advanceTimersByTimeAsync(200);
+    expect([loads(), localStorage.getItem('remindNews') !== null]).toEqual([0, true]);
+  });
+  it('先问的后回来：旧的不盖掉新的', async () => {
+    await start('14:58:00');
+    let old!: (r: Response) => void;
+    fetchMock.mockImplementation((url: string) => (url === '/api/plugins' ? Promise.resolve(new Response('[]')) : new Promise((r) => { old = r; })));
+    reload();
+    await vi.advanceTimersByTimeAsync(200);
+    const before = [task('1', '14:59')];
+    tasks = [];
+    fetchMock.mockImplementation(async (url: string) => new Response(JSON.stringify(url === '/api/plugins' ? [] : { tasks })));
+    reload();
+    await vi.advanceTimersByTimeAsync(200);
+    old(new Response(JSON.stringify({ tasks: before })));
+    await vi.advanceTimersByTimeAsync(0);
+    offline = true;
+    fetchMock.mockImplementation(async () => { throw new TypeError('offline'); });
+    await until('14:59:30');
+    expect(titles()).toEqual([]);
+  });
+});
+
+it('响过以后，电脑的时钟被往回拨了一分钟：再走到那一刻也不再响', async () => {
+  await start();
+  await until('15:00:30');
+  vi.setSystemTime(clock('14:59:30'));
+  await vi.advanceTimersByTimeAsync(120_000);
+  expect(titles()).toEqual(['任务1']);
+});
+it('电脑的时钟错到了明年，后来改对了：照样响', async () => {
+  vi.setSystemTime(new Date('2027-12-16T09:00:00'));
+  ({ stop, reload } = ringBells(open));
+  await vi.advanceTimersByTimeAsync(60_000);
+  vi.setSystemTime(clock('14:59:00'));
+  await vi.advanceTimersByTimeAsync(90_000);
+  expect(titles()).toEqual(['任务1']);
+});
+it('有一条弹的时候浏览器报错：别的照样弹，以后也照样', async () => {
+  tasks = [task('1', '15:00'), task('2', '15:00'), task('3', '15:10')];
+  await start();
+  const Real = Notification;
+  let broken = true;
+  vi.stubGlobal('Notification', class extends Real {
+    constructor(title: string, options?: NotificationOptions) { if (broken) { broken = false; throw new TypeError('Illegal constructor'); } super(title, options); }
+  });
+  await until('15:11:00');
+  expect(titles()).toEqual(['任务2', '任务3']);
+});
+it('浏览器不给「锁」：不等了，自己响', async () => {
+  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: async () => { throw new DOMException('', 'SecurityError'); } } });
+  await start();
+  await until('15:01:00');
+  expect(titles()).toEqual(['任务1']);
+});
+
+describe('停下来', () => {
+  it('退出登录、关掉开关：已经弹出来的也收掉', async () => {
+    await start();
+    await until('15:01:00');
+    expect(desk.shown[0].close).not.toHaveBeenCalled();
+    stop();
+    expect(desk.shown[0].close).toHaveBeenCalled();
+  });
+  it('停了以后不弹，也不再取；正在核对时停的也不弹', async () => {
+    await start();
+    await until('14:59:50');
+    let answer!: (r: Response) => void;
+    fetchMock.mockImplementation(() => new Promise((r) => { answer = r; }));
+    await until('15:00:01');
+    const before = loads();
+    stop();
+    answer(new Response(JSON.stringify({ tasks })));
+    await until('16:00:00');
+    expect([titles(), loads()]).toEqual([[], before]);
+  });
+  it('浏览器里把通知关掉了：不弹，不报错', async () => {
+    await start();
+    desk.allow('denied');
+    await until('15:01:00');
+    expect(titles()).toEqual([]);
+  });
+});
+
+it('点了通知：关掉它，把窗口带到前面，去那一页', async () => {
+  const focus = vi.spyOn(window, 'focus').mockImplementation(() => {});
+  [tasks, plugins] = [[task('1', '15:00')], [weight()]];
+  await start();
+  await until('21:01:00');
+  desk.shown[1].onclick!();
+  desk.shown[0].onclick!();
+  expect(open.mock.calls).toEqual([['/ask/u-1'], ['/task/1']]);
+  expect(focus).toHaveBeenCalledTimes(2);
+  expect(desk.shown[0].close).toHaveBeenCalled();
+});
+it('浏览器没有「锁」：每个标签页各弹各的，同一条用同一个 tag，后弹的替换先弹的', async () => {
+  Reflect.deleteProperty(navigator, 'locks');
+  await start();
+  await until('15:01:00');
+  expect(titles()).toEqual(['任务1']);
+  expect(desk.shown[0].options.tag).toBe(`/task/1 ${clock('15:00:00').getTime()}`);
+});
diff --git a/web/src/reminders/clock.test.ts b/web/src/reminders/clock.test.ts
new file mode 100644
index 0000000..cb53586
--- /dev/null
+++ b/web/src/reminders/clock.test.ts
@@ -0,0 +1,61 @@
+import { afterEach, beforeEach, expect, it, vi } from 'vitest';
+import { startClock } from './clock';
+import script from './clock.worker.js?raw';
+
+type Thread = { onmessage?: (e: { data: number }) => void; onerror?: () => void };
+let posted: [number, number][], threads: Thread[], closed: boolean;
+beforeEach(() => {
+  vi.useFakeTimers();
+  [posted, threads, closed] = [[], [], false];
+  vi.stubGlobal('Worker', class implements Thread {
+    onmessage?: Thread['onmessage'];
+    onerror?: () => void;
+    constructor() { threads.push(this); }
+    postMessage(x: [number, number]) { posted.push(x); }
+    terminate() { closed = true; }
+  });
+});
+afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
+const done = async (p: Promise<void>) => { let yes = false; void p.then(() => { yes = true; }); await vi.advanceTimersByTimeAsync(0); return yes; };
+
+it('在单独的线程里等，谁到点谁醒；页面自己不定时', async () => {
+  const clock = startClock(), a = clock.after(100), b = clock.after(200);
+  expect([posted.map((x) => x[1]), vi.getTimerCount()]).toEqual([[100, 200], 0]);
+  threads[0].onmessage!({ data: posted[1][0] });
+  expect([await done(a), await done(b)]).toEqual([false, true]);
+});
+it('线程里的那段：过了那么久，把编号发回来', () => {
+  const back = vi.fn(), scope = {} as { onmessage: (e: { data: [number, number] }) => void };
+  // oxlint-disable-next-line no-new-func
+  new Function('self', 'postMessage', `with (self) { ${script} }`)(new Proxy(scope, { has: (_, k) => k === 'onmessage' }), back);
+  scope.onmessage({ data: [7, 500] });
+  vi.advanceTimersByTime(499);
+  expect(back).not.toHaveBeenCalled();
+  vi.advanceTimersByTime(1);
+  expect(back).toHaveBeenCalledWith(7);
+});
+it('wake：正在等的都马上醒；close：停掉线程，正在等的也醒', async () => {
+  const clock = startClock(), a = clock.after(100);
+  clock.wake();
+  expect(await done(a)).toBe(true);
+  const b = clock.after(100);
+  clock.close();
+  expect([await done(b), closed]).toEqual([true, true]);
+});
+it('线程没起来：正在等的先醒，以后用页面自己的定时', async () => {
+  const clock = startClock(), a = clock.after(100);
+  threads[0].onerror!();
+  expect(await done(a)).toBe(true);
+  const b = clock.after(100);
+  expect(await done(b)).toBe(false);
+  await vi.advanceTimersByTimeAsync(100);
+  expect(await done(b)).toBe(true);
+});
+it('浏览器不给开线程：用页面自己的定时', async () => {
+  vi.stubGlobal('Worker', class { constructor() { throw new Error('no'); } });
+  const a = startClock().after(100);
+  await vi.advanceTimersByTimeAsync(99);
+  expect(await done(a)).toBe(false);
+  await vi.advanceTimersByTimeAsync(1);
+  expect(await done(a)).toBe(true);
+});
diff --git a/web/src/reminders/rules.test.ts b/web/src/reminders/rules.test.ts
new file mode 100644
index 0000000..51f77f0
--- /dev/null
+++ b/web/src/reminders/rules.test.ts
@@ -0,0 +1,52 @@
+import { describe, expect, it } from 'vitest';
+import { PluginSummary } from '../plugins/types';
+import { Task } from '../types';
+import { rings } from './rules';
+
+// 2026-12-16 是周三。时间都按电脑所在地
+const at = (day: number, time: string) => new Date(`2026-12-${day}T${time}`).getTime();
+const task = (extra: Partial<Task> = {}): Task => ({
+  id: '1', level: 4, title: '开会', description: null, periodStart: '2026-12-16', periodEnd: '2026-12-16',
+  startTime: '15:00:00', endTime: '16:00:00', estimatedDurationMin: null, status: 1, ...extra,
+});
+const plugin = (times: string[], days: number[], extra: Partial<PluginSummary> = {}): PluginSummary => ({
+  id: 'u-1', name: '体重记录', icon: { glyph: '重', color: '#4F6AF0' }, intro: '', needsAccount: false, hasDailyCard: false,
+  installed: true, serviceName: null, connection: null, kind: 'recipe', mine: true, needsFix: false,
+  reminder: { times, days, text: '今天体重多少？', schedule: '' }, ...extra,
+});
+const DAILY = [1, 2, 3, 4, 5, 6, 7];
+const day = (tasks: Task[], plugins: PluginSummary[] = [], from = 16) => rings(tasks, plugins, at(from, '00:00:00'), at(from, '23:59:59'));
+
+describe('任务，规则和手机一样', () => {
+  it('日级、有开始和结束时间、没打勾没取消的，开始那一刻响；只有标题', () => {
+    expect(day([task()])).toEqual([{ at: at(16, '15:00:00'), title: '开会', path: '/task/1' }]);
+  });
+  it.each<[string, Partial<Task>]>([
+    ['没有开始时间', { startTime: null }], ['没有结束时间', { endTime: null }], ['打了勾', { status: 2 }], ['取消了', { status: 3 }], ['不是日级的', { level: 3 }],
+  ])('%s：不响', (_, extra) => {
+    expect(day([task(extra), task({ id: '2', startTime: '17:00:00' })]).map((r) => r.path)).toEqual(['/task/2']);
+  });
+});
+
+describe('插件', () => {
+  it('Scenario 只在选的那几天：工作日 17:30，周五响，周六、周日不响，周一又响', () => {
+    const list = [plugin(['17:30'], [1, 2, 3, 4, 5])];
+    expect([18, 19, 20, 21].map((d) => day([], list, d).length)).toEqual([1, 0, 0, 1]);
+  });
+  it('标题是插件名，正文是要说的那句话；一天几次的都算，周日是第 7 天', () => {
+    expect(day([], [plugin(['21:00', '09:00'], [7])], 20)).toEqual([
+      { at: at(20, '09:00:00'), title: '体重记录', body: '今天体重多少？', path: '/ask/u-1' },
+      { at: at(20, '21:00:00'), title: '体重记录', body: '今天体重多少？', path: '/ask/u-1' },
+    ]);
+  });
+  it('没装的、没设提醒的不响', () => {
+    expect(day([], [plugin(['21:00'], DAILY, { installed: false }), plugin([], [], { reminder: null })])).toEqual([]);
+  });
+});
+
+it('几样混在一起按先后排；from 那一刻的不算，to 那一刻的算；跨零点、跨月也接得上', () => {
+  const list = [plugin(['00:00'], DAILY)], tasks = [task({ id: '2', startTime: '23:59:00' }), task()];
+  expect(rings(tasks, list, at(16, '15:00:00'), at(17, '00:00:00')).map((r) => r.path)).toEqual(['/task/2', '/ask/u-1']);
+  expect(rings(tasks, list, at(16, '14:59:59'), at(16, '15:00:00')).map((r) => r.path)).toEqual(['/task/1']);
+  expect(rings([], list, at(31, '23:55:00'), at(31, '23:55:00') + 900_000).map((r) => new Date(r.at).toDateString())).toEqual(['Fri Jan 01 2027']);
+});
diff --git a/web/src/reminders/testNotify.ts b/web/src/reminders/testNotify.ts
new file mode 100644
index 0000000..ea080ab
--- /dev/null
+++ b/web/src/reminders/testNotify.ts
@@ -0,0 +1,45 @@
+import { vi } from 'vitest';
+
+// 测试里的假通知、假的「几个标签页只由一个来响」：jsdom 两样都没有。只有测试用
+export const desk = {
+  shown: [] as FakeNotification[],
+  asked: 0, // 问过几次能不能发通知
+  answer: 'granted' as NotificationPermission, // 用户在浏览器的询问里点了什么
+  allow: (_to: NotificationPermission) => {}, // 用户后来在网站设置里改了
+  release: () => {}, // 替大家响的那个标签页关掉了
+};
+export const titles = () => desk.shown.map((n) => n.title);
+
+export class FakeNotification {
+  static permission: NotificationPermission = 'default';
+  static requestPermission = async () => { desk.asked++; return (FakeNotification.permission = desk.answer); };
+  onclick?: () => void;
+  close = vi.fn();
+  constructor(public title: string, public options: NotificationOptions = {}) { desk.shown.push(this); }
+}
+
+// touch：只有触屏的设备。leading：这个标签页是不是替大家响的那个
+export function fakeDesk({ permission = 'granted' as NotificationPermission, touch = false, leading = true } = {}) {
+  Object.assign(desk, { shown: [], asked: 0, answer: 'granted', release: () => {} });
+  FakeNotification.permission = permission;
+  vi.stubGlobal('Notification', FakeNotification);
+  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('hover: none') ? touch : false, addEventListener() {}, removeEventListener() {} }));
+  const watched = new EventTarget();
+  Object.defineProperty(navigator, 'permissions', { configurable: true, value: { query: async () => watched } });
+  desk.allow = (to) => { FakeNotification.permission = to; watched.dispatchEvent(new Event('change')); };
+  let held = !leading;
+  const waiting: (() => void)[] = [];
+  desk.release = () => { held = false; waiting.shift()?.(); };
+  Object.defineProperty(navigator, 'locks', { configurable: true, value: {
+    request: (_name: string, { signal }: { signal: AbortSignal }, run: () => Promise<void>) => new Promise<void>((done, fail) => {
+      const go = () => { held = true; void run().then(() => { desk.release(); done(); }); };
+      if (!held) return go();
+      waiting.push(go);
+      signal.addEventListener('abort', () => { const i = waiting.indexOf(go); if (i >= 0) { waiting.splice(i, 1); fail(signal.reason as Error); } });
+    }),
+  } });
+}
+export const noDesk = () => {
+  vi.unstubAllGlobals();
+  for (const x of ['permissions', 'locks']) Reflect.deleteProperty(navigator, x);
+};
```

- [ ] **步骤 2：看着它失败**

运行：`cd web && ./node_modules/.bin/vitest run src/reminders src/api.test.ts`

预期：这几个文件整个跑不起来，因为要测的模块还不存在：`src/reminders/bell.test.ts`、`src/reminders/clock.test.ts`、`src/reminders/rules.test.ts`；2 条失败，都因为还没有这个功能：

- 后台取的和人点的撞在一起，共用的那次续期被拒：人点的照样去登录页
- 后台自己去取的：照样续期；续不了也不打断人，不去登录页，测试记号也不动

- [ ] **步骤 3：放实现**

```diff
diff --git a/web/src/api.ts b/web/src/api.ts
index 64e708c..8992bfa 100644
--- a/web/src/api.ts
+++ b/web/src/api.ts
@@ -84,13 +84,16 @@ export async function deleteAccount(): Promise<boolean> {
   return true;
 }
 
-export async function authFetch(path: string, init: RequestInit = {}): Promise<Response> {
+// quiet：后台自己去取的，不是人点的。登录过期、不在名单里了，都不打断正在看的页面，等人回来再说
+export async function authFetch(path: string, init: RequestInit = {}, quiet = false): Promise<Response> {
   const asTest = testMode.on();
   let res = await send(path, init);
   if (res.status === 401) {
     if (!(await refresh())) {
-      testMode.leave();
-      signedOut();
+      if (!quiet) {
+        testMode.leave();
+        signedOut();
+      }
     } else {
       // 等续期的时候换了账户：不重发，免得记进另一个账户
       if (testMode.on() !== asTest) throw new ApiError(0, t('errorNetwork'));
@@ -101,7 +104,7 @@ export async function authFetch(path: string, init: RequestInit = {}): Promise<R
   if (res.ok) return res;
   const error = await toError(res);
   // 已经不在名单里：退回自己的账户，原请求不重发。别的 403（例如插件没安装）不动账户
-  if (error.code === 'test_account_forbidden' && testMode.on()) {
+  if (error.code === 'test_account_forbidden' && testMode.on() && !quiet) {
     testMode.leave();
     testSessionLost();
   }
@@ -110,6 +113,11 @@ export async function authFetch(path: string, init: RequestInit = {}): Promise<R
 
 export async function api<T = unknown>(path: string, method = 'GET', body?: unknown): Promise<T> {
   const res = await authFetch(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
+  return read<T>(res);
+}
+export const peek = async <T>(path: string): Promise<T> => read<T>(await authFetch(path, {}, true));
+
+async function read<T>(res: Response): Promise<T> {
   const text = await res.text();
   return (text ? JSON.parse(text) : undefined) as T;
 }
@@ -123,4 +131,3 @@ async function toError(res: Response): Promise<ApiError> {
   }
   return new ApiError(res.status, message, data.code, data.retryAfterSeconds, Array.isArray(data.issues) ? data.issues : undefined);
 }
-
diff --git a/web/src/chat/Composer.tsx b/web/src/chat/Composer.tsx
index 4c12257..1952b73 100644
--- a/web/src/chat/Composer.tsx
+++ b/web/src/chat/Composer.tsx
@@ -2,6 +2,7 @@ import { MouseEvent, useLayoutEffect, useRef, useState } from 'react';
 import { flushSync } from 'react-dom';
 import { Key, t } from '../i18n';
 import { shouldSend } from '../shouldSend';
+import { touchOnly } from '../touchOnly';
 import { Context } from '../types';
 import { warmUp } from '../voice/aloud';
 import { canRecord } from '../voice/recorder';
@@ -13,9 +14,6 @@ import { useChat } from './store';
 // oxlint-disable-next-line react/only-export-components
 export const keepFocus = (e: MouseEvent) => e.preventDefault();
 
-// 只有触屏的设备，键盘按不出 Shift 加回车：回车就是换行，点「发送」才发
-const touchOnly = () => matchMedia('(hover: none) and (pointer: coarse)').matches;
-
 export function Composer({ context, hint, draft: state }: { context?: Context; hint: string; draft: DraftState }) {
   const { send, streaming, noCredits } = useChat();
   const [draft, setDraft] = state;
@@ -70,7 +68,7 @@ export function Composer({ context, hint, draft: state }: { context?: Context; h
             onChange={(e) => { setDraft({ text: e.target.value, spoken: draft.spoken && e.target.value !== '' }); setWarning(undefined); }}
             onKeyDown={(e) => {
               const enter = { key: e.key, shiftKey: e.shiftKey, isComposing: e.nativeEvent.isComposing, keyCode: e.keyCode };
-              if (!shouldSend(enter) || touchOnly()) return;
+              if (!shouldSend(enter) || touchOnly()) return; // 只有触屏的：回车就是换行，点「发送」才发
               e.preventDefault();
               if (!e.repeat) submit(); // 用回车点了「说完了」手还没松：光标已经在这里，别把刚说的发出去
             }} />
diff --git a/web/src/plugins/types.ts b/web/src/plugins/types.ts
index 4bb51e6..a7821ec 100644
--- a/web/src/plugins/types.ts
+++ b/web/src/plugins/types.ts
@@ -4,7 +4,7 @@ export type PluginSummary = {
   id: string; name: string; icon: { glyph: string; color: string }; intro: string; needsAccount: boolean;
   hasDailyCard: boolean; installed: boolean; serviceName: string | null; connection: Connection | null;
   kind: 'plugin' | 'plan' | 'recipe'; mine: boolean; needsFix: boolean;
-  reminder?: { schedule: string } | null; // 到点提醒，只有手机会响
+  reminder?: { times: string[]; days: number[]; text: string; schedule: string } | null; // 到点提醒：几点（HH:MM）、周几（1 是周一）、说什么
 };
 export type PluginDetail = PluginSummary & { description: string; dataLocation: string; willDo: string[]; cannotDo: string[] };
 
diff --git a/web/src/reminders/bell.ts b/web/src/reminders/bell.ts
new file mode 100644
index 0000000..f921476
--- /dev/null
+++ b/web/src/reminders/bell.ts
@@ -0,0 +1,99 @@
+import { peek } from '../api';
+import { PluginSummary } from '../plugins/types';
+import { Task } from '../types';
+import { Clock, startClock } from './clock';
+import { notify, SEEN } from './notify';
+import { Ring, rings } from './rules';
+
+const REFRESH = 5 * 60_000; // 手机上新加的，5 分钟内跟上
+const RETRY = 60_000; // 没取到的，过一分钟再取
+const LATE = 5 * 60_000; // 电脑睡着了、断了网错过的，晚这么久以内补一声
+const WAIT = 5_000; // 先核对再弹，最多等这么久
+const STEP = 20_000; // 看一次钟最多隔这么久：睡着时定时不走，隔得长醒来以后会晚很多
+const SOON = 100; // 一下子说好几次可能变了，合成一次取
+const NEWS = 'remindNews'; // 告诉别的标签页：任务、插件可能变了
+
+// 网页开着时按点弹通知。open 是点了以后去哪一页。返回停下来的办法，和「任务、插件可能变了，马上重取」。
+// 同一个浏览器里只由一个标签页来响、来取：它关掉、停下，下一个接着来
+export function ringBells(open: (path: string) => void) {
+  const over = new AbortController();
+  const done = new Set<string>(); // 响过的：时钟被往回拨了也不再响
+  const shown: Notification[] = [];
+  let tasks: Task[] = [], plugins: PluginSummary[] = [];
+  let seen = 0;
+  let loaded = false; // 取到过
+  let due = 0; // 到这时候该重取了
+  let asked = 0; // 第几次取
+  let clock: Clock | undefined; // 轮到这个标签页响了才有
+  let soon: ReturnType<typeof setTimeout> | undefined;
+
+  // 取不到就还用上次的；后发的那次说了算
+  const load = async () => {
+    const turn = ++asked;
+    due = Date.now() + RETRY;
+    try {
+      const [t, p] = await Promise.all([peek<{ tasks: Task[] }>('/tasks/upcoming'), peek<PluginSummary[]>('/plugins')]);
+      if (turn !== asked) return;
+      [tasks, plugins, loaded] = [t.tasks, p, true];
+      due = Date.now() + REFRESH;
+    } catch { /* 断网，过一分钟再取 */ }
+    if (turn === asked) clock?.wake(); // 多了、少了几条：看钟的重算
+  };
+  const ring = (r: Ring) => {
+    const key = `${r.path} ${r.at}`;
+    if (done.has(key)) return;
+    done.add(key);
+    try {
+      const n = notify(r, open);
+      if (n) shown.push(n);
+    } catch { /* 这一条弹不出来，别的照样 */ }
+  };
+
+  const run = async () => {
+    clock = startClock();
+    seen = Number(localStorage.getItem(SEEN)) || Date.now();
+    while (!over.signal.aborted) {
+      const now = Date.now();
+      seen = Math.min(seen, now); // 时钟被往回拨过
+      const from = Math.max(seen, now - LATE);
+      if (now >= due || rings(tasks, plugins, from, now).length) {
+        void load(); // 到点了也先核对一遍：可能刚在手机上做完、改了时间
+        await clock.after(WAIT);
+        if (over.signal.aborted) return;
+        rings(tasks, plugins, from, now).forEach(ring);
+      }
+      if (loaded) localStorage.setItem(SEEN, String(seen = Math.max(seen, now)));
+      const next = rings(tasks, plugins, now, now + STEP)[0]?.at ?? now + STEP;
+      await clock.after(Math.max(0, next - Date.now()));
+    }
+  };
+
+  // 刚在网页上说的、改的：开始时间已经过了的不响，和手机一样。睡醒以后回来的不算，错过的还要补
+  const changed = () => {
+    const now = Date.now();
+    if (now - seen < 2 * STEP) seen = now;
+    void load();
+  };
+  const reload = () => {
+    clearTimeout(soon);
+    soon = setTimeout(() => {
+      if (clock) changed();
+      else localStorage.setItem(NEWS, String(Date.now())); // 不是替大家响的那个：告诉它
+    }, SOON);
+  };
+  const onNews = (e: StorageEvent) => { if (e.key === NEWS && clock) changed(); };
+  window.addEventListener('storage', onNews);
+  const { locks } = navigator;
+  if (locks) locks.request('reminders', { signal: over.signal }, run).catch(() => { if (!over.signal.aborted) void run(); });
+  else void run();
+  return {
+    reload,
+    stop: () => {
+      over.abort();
+      clearTimeout(soon);
+      window.removeEventListener('storage', onNews);
+      shown.forEach((n) => n.close());
+      clock?.close();
+    },
+  };
+}
diff --git a/web/src/reminders/clock.ts b/web/src/reminders/clock.ts
new file mode 100644
index 0000000..10bad50
--- /dev/null
+++ b/web/src/reminders/clock.ts
@@ -0,0 +1,33 @@
+import script from './clock.worker.js?url&no-inline';
+
+// 等一会儿。after(毫秒) 可以同时等几个；wake 让正在等的都马上醒；close 以后不再计时，正在等的也都醒
+export type Clock = { after: (ms: number) => Promise<void>; wake: () => void; close: () => void };
+
+export function startClock(): Clock {
+  const waiting = new Map<number, () => void>();
+  let last = 0;
+  const ring = (id: number) => {
+    waiting.get(id)?.();
+    waiting.delete(id);
+  };
+  const wake = () => [...waiting.keys()].forEach(ring);
+  let worker: Worker | undefined;
+  try {
+    worker = new Worker(script);
+    worker.onmessage = ({ data }: MessageEvent<number>) => ring(data);
+    worker.onerror = () => { worker = undefined; wake(); }; // 线程没起来：正在等的先醒，以后用页面自己的定时
+  } catch { /* 浏览器不给开线程：用页面自己的定时 */ }
+  return {
+    after: (ms) => new Promise((done) => {
+      const id = ++last;
+      waiting.set(id, done);
+      if (worker) worker.postMessage([id, ms]);
+      else setTimeout(() => ring(id), ms);
+    }),
+    wake,
+    close: () => {
+      worker?.terminate();
+      wake();
+    },
+  };
+}
diff --git a/web/src/reminders/clock.worker.js b/web/src/reminders/clock.worker.js
new file mode 100644
index 0000000..7993965
--- /dev/null
+++ b/web/src/reminders/clock.worker.js
@@ -0,0 +1,3 @@
+// 在单独的线程里定时：标签页藏在后面时，浏览器把页面自己的定时放慢，能晚将近一分钟；这里的不会。
+// 单独一个文件：网页的安全头不许内联脚本
+onmessage = ({ data: [id, ms] }) => setTimeout(() => postMessage(id), ms);
diff --git a/web/src/reminders/notify.ts b/web/src/reminders/notify.ts
new file mode 100644
index 0000000..b4e224c
--- /dev/null
+++ b/web/src/reminders/notify.ts
@@ -0,0 +1,49 @@
+import icon from '../assets/icon.png';
+import { touchOnly } from '../touchOnly';
+import { Ring } from './rules';
+
+// 「在这台电脑上提醒我」：只记在这个浏览器里，和手机上的提醒无关
+const KEY = 'remindHere';
+export const SEEN = 'remindSeen'; // 到哪一刻为止该响的都响过了，几个标签页共用
+export const isOn = () => localStorage.getItem(KEY) !== null;
+// 手机上几乎所有浏览器都不让网页直接弹通知：只有触屏的不给开
+export const canRemind = () => 'Notification' in window && !touchOnly();
+export const allowed = () => Notification.permission === 'granted';
+
+// 在点击里调用：Firefox、Safari 只在点击里才问。返回开了没有
+export async function turnOn(): Promise<boolean> {
+  if (Notification.permission === 'default') await Notification.requestPermission();
+  if (!allowed()) return false;
+  localStorage.setItem(KEY, '1');
+  return true;
+}
+export function turnOff() {
+  localStorage.removeItem(KEY);
+  localStorage.removeItem(SEEN); // 以后再打开，关着的时候错过的不补
+}
+
+// 用户在浏览器的网站设置里改了通知权限
+export function onPermission(changed: () => void): () => void {
+  let status: PermissionStatus | undefined, live = true;
+  navigator.permissions?.query({ name: 'notifications' }).then((s) => {
+    if (!live) return;
+    status = s;
+    s.addEventListener('change', changed);
+  }, () => {});
+  return () => {
+    live = false;
+    status?.removeEventListener('change', changed);
+  };
+}
+
+// 没有权限时什么都不弹，也不报错。同一条同一刻用同一个 tag：几个标签页都弹了，后弹的替换先弹的
+export function notify({ at, title, body, path }: Ring, open: (path: string) => void): Notification | undefined {
+  if (!allowed()) return;
+  const shown = new Notification(title, { body, tag: `${path} ${at}`, icon });
+  shown.onclick = () => {
+    shown.close();
+    window.focus();
+    open(path);
+  };
+  return shown;
+}
diff --git a/web/src/reminders/rules.ts b/web/src/reminders/rules.ts
new file mode 100644
index 0000000..3c068ab
--- /dev/null
+++ b/web/src/reminders/rules.ts
@@ -0,0 +1,28 @@
+import { hm } from '../calendar/model';
+import { PluginSummary } from '../plugins/types';
+import { Task } from '../types';
+
+// 到点要弹的一条：at 是该响的时刻，点了去 path
+export type Ring = { at: number; title: string; body?: string; path: string };
+
+// from 之后、到 to 为止该响的，按先后。哪些要响和手机 reminder_rules.dart 一样，几点按电脑所在地算
+export function rings(tasks: Task[], plugins: PluginSummary[], from: number, to: number): Ring[] {
+  const list: Ring[] = [];
+  for (const t of tasks) {
+    if (t.level === 4 && t.status === 1 && t.startTime && t.endTime) {
+      list.push({ at: new Date(`${t.periodStart}T${hm(t.startTime)}:00`).getTime(), title: t.title, path: `/task/${t.id}` });
+    }
+  }
+  const day = new Date(from);
+  day.setHours(0, 0, 0, 0);
+  for (; day.getTime() <= to; day.setDate(day.getDate() + 1)) {
+    for (const { id, name, installed, reminder } of plugins) {
+      if (!installed || !reminder?.days.includes(day.getDay() || 7)) continue; // 1 是周一，7 是周日
+      for (const time of reminder.times) {
+        const [hour, minute] = time.split(':').map(Number);
+        list.push({ at: new Date(day).setHours(hour, minute), title: name, body: reminder.text, path: `/ask/${id}` });
+      }
+    }
+  }
+  return list.filter((r) => r.at > from && r.at <= to).sort((a, b) => a.at - b.at);
+}
diff --git a/web/src/touchOnly.ts b/web/src/touchOnly.ts
new file mode 100644
index 0000000..f011655
--- /dev/null
+++ b/web/src/touchOnly.ts
@@ -0,0 +1,2 @@
+// 只有触屏的设备：键盘按不出 Shift 加回车，浏览器也不让网页直接弹通知
+export const touchOnly = () => matchMedia('(hover: none) and (pointer: coarse)').matches;
```

- [ ] **步骤 4：全部通过**

运行（三条可以同时跑）：`cd web && ./node_modules/.bin/vitest run`、`./node_modules/.bin/tsc -b --noEmit`、`./node_modules/.bin/oxlint`

预期：954 条通过；类型检查和 lint 没有任何输出。

- [ ] **步骤 5：勾上 `tasks.md` 的对应项，提交**

```bash
git commit -m "网页到点提醒的底层：哪些该响、在单独的线程里看钟、几个标签页只由一个来响"
```

### Task 2：在网页上回答插件的提问（tasks.md 3.1）

**文件：**
- 新建：`web/src/ask.test.tsx`
- 新建：`web/src/chat/question.test.tsx`
- 新建：`web/src/pages/Ask.tsx`
- 修改：`web/src/App.tsx`
- 修改：`web/src/chat/Chat.tsx`
- 修改：`web/src/chat/Composer.tsx`
- 修改：`web/src/chat/store.tsx`
- 修改：`web/src/i18n.ts`
- 修改：`web/src/theme.css`
- 修改：`web/src/types.ts`

**接口：**
- 用到：Task 1 的 `touchOnly`、`PluginSummary.reminder` 的 `times`、`days`、`text`。
- 产出：`Question` 类型；`Chat`、`Messages`、`Composer` 多一个 `question`；`send(content, context?, spoken?, question?)`；`<Ask user />`，地址 `/ask/<插件编号>`。

- [ ] **步骤 1：放测试**

```diff
diff --git a/web/src/ask.test.tsx b/web/src/ask.test.tsx
new file mode 100644
index 0000000..9790ae7
--- /dev/null
+++ b/web/src/ask.test.tsx
@@ -0,0 +1,162 @@
+import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
+import { act, fireEvent, screen } from '@testing-library/react';
+import { setLang } from './i18n';
+import { browserBack, button, click, flush, goTo, json, open, path, plugin, sent, server, setUp, tearDown, title } from './builder/testPage';
+import { cookie, gone, inTest, signIn, switchTabs } from './testSession';
+import { Message } from './types';
+import { fakeVoice, io, noVoice, settle, socket } from './voice/testVoice';
+
+// 点了插件提醒到的那一页，照着手机 plugin_ask_page_test.dart 的用例走
+const Q = '今天体重多少？', GONE = '没找到这个提醒，插件可能已经卸载或者改过了';
+const reminder = (text = Q) => ({ times: ['21:00'], days: [1, 2, 3, 4, 5, 6, 7], text, schedule: '每天 21:00' });
+const saved = (id: string, role: 1 | 2, content: string): Message => ({ id, role, content, createdAt: new Date(Date.now() - 10_000 + Number(id)).toISOString() });
+const MESSAGES = '/api/chat/messages';
+let history: Message[], replies: (() => Response)[], plugins: () => Promise<Response> | Response;
+const sse = (...events: object[]) => () => new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''));
+const offline = () => Promise.reject(new TypeError('offline'));
+
+beforeEach(() => {
+  setUp();
+  [history, replies] = [[saved('1', 2, '改好了')], []];
+  server.shelf = [plugin('u-1', { reminder: reminder() }), plugin('u-2', { name: '喝水', reminder: reminder('喝水了吗？') })];
+  plugins = () => json(server.shelf);
+  server.answer = (method, url) => {
+    if (url === '/api/plugins') return plugins();
+    if (url === MESSAGES && method === 'POST') return replies.shift()!();
+    if (url.startsWith(MESSAGES)) return json(history);
+  };
+});
+afterEach(() => { tearDown(); noVoice(); vi.restoreAllMocks(); });
+
+const input = () => screen.getByRole('textbox') as HTMLTextAreaElement;
+const lines = () => [...document.querySelectorAll('.msgs .bubble')].map((x) => (x.firstChild as HTMLElement).textContent);
+const say = async (text: string) => { fireEvent.change(input(), { target: { value: text } }); await click(button('发送')); };
+const text = () => document.body.textContent!;
+const back = async () => { await act(async () => { switchTabs(); }); await flush(); };
+
+it('Scenario 没回就走：顶上是插件名，上面是原来的对话，最下面是在问的那句；返回回到原来那一页，什么都没留下', async () => {
+  await open('/settings', '/ask/u-1');
+  expect([title(), lines(), input().placeholder]).toEqual(['体重记录', ['改好了', Q], '回一句就行']);
+  await click(button('返回'));
+  expect([path(), sent('POST', MESSAGES)]).toEqual(['/settings', []]);
+});
+it('直接打开这个地址，返回到主页', async () => {
+  await open('/ask/u-1');
+  await click(button('返回'));
+  expect(path()).toBe('/');
+});
+it('Scenario 回一个数就记下：带上是在回答哪个插件；答完和主页一样聊，不再带', async () => {
+  await open('/', '/ask/u-1');
+  replies = [() => { history = [...history, saved('2', 2, Q), saved('3', 1, '62.4'), saved('4', 2, '记好了')]; return sse({ type: 'text', content: '记好了' }, { type: 'done' })(); }, sse({ type: 'error', message: '出错了' })];
+  await say('62.4');
+  expect(sent('POST', MESSAGES)).toEqual([{ content: '62.4', inputType: 1, context: { type: 'plugin', pluginId: 'u-1' } }]);
+  expect([lines(), input().placeholder]).toEqual([['改好了', Q, '62.4', '记好了'], '有什么想安排的…']);
+  await say('明天三点开会');
+  expect(sent('POST', MESSAGES)[1]).toEqual({ content: '明天三点开会', inputType: 1 });
+  expect(lines().filter((x) => x === Q)).toHaveLength(1); // 后来说的话出错，不再问一遍
+});
+it('Scenario 说一句回答：和打字一样带上插件', async () => {
+  fakeVoice();
+  await open('/', '/ask/u-1');
+  await act(async () => { fireEvent.click(button('语音输入')); });
+  io.allow();
+  await settle();
+  await act(async () => { socket().open(); socket().say({ type: 'ready' }); socket().say({ type: 'done', text: '六十二点四', reason: 'stop' }); });
+  replies = [sse({ type: 'done' })];
+  await click(button('发送'));
+  expect(sent('POST', MESSAGES)).toEqual([{ content: '六十二点四', inputType: 2, context: { type: 'plugin', pluginId: 'u-1' } }]);
+});
+it('Scenario 没得到回复：问的那句再出现，再回还算回答', async () => {
+  await open('/', '/ask/u-1');
+  replies = [sse({ type: 'error', message: 'LLM 服务调用失败' }), sse({ type: 'done' })];
+  await say('62.4');
+  expect([lines().at(-1), input().placeholder]).toEqual([Q, '回一句就行']);
+  await say('62.5');
+  expect(sent('POST', MESSAGES)[1]).toMatchObject({ content: '62.5', context: { type: 'plugin', pluginId: 'u-1' } });
+});
+
+describe('Scenario 插件已经删了、不再提醒了：说一声，照样能聊', () => {
+  it.each<[string, () => object[]]>([
+    ['插件删了，或者是另一个账户的', () => []], ['卸载了', () => [plugin('u-1', { reminder: reminder(), installed: false })]], ['不再提醒了', () => [plugin('u-1')]],
+  ])('%s', async (_, list) => {
+    server.shelf = list() as Record<string, unknown>[];
+    await open('/', '/ask/u-1');
+    expect([title(), text().includes(GONE), lines()]).toEqual(['提醒', true, ['改好了']]);
+    replies = [sse({ type: 'done' })];
+    await say('明天三点开会');
+    expect(sent('POST', MESSAGES)).toEqual([{ content: '明天三点开会', inputType: 1 }]);
+  });
+  it('地址里的编号乱写的，也一样', async () => {
+    await open('/', '/ask/%E4%B8%8D%E5%AD%98%E5%9C%A8');
+    expect(text()).toContain(GONE);
+  });
+});
+
+describe('插件列表', () => {
+  it('没有网：说明原因，可以重试；取回来就问', async () => {
+    plugins = offline;
+    await open('/', '/ask/u-1');
+    expect(text()).toContain('网络连接失败，请检查网络后重试');
+    expect([lines(), text().includes(GONE), screen.queryByRole('textbox')]).toEqual([[], false, null]);
+    let arrive!: (r: Response) => void;
+    plugins = () => new Promise((r) => { arrive = r; });
+    await click(button('重试'));
+    expect([text().includes('加载中'), text().includes(GONE)]).toEqual([true, false]);
+    await act(async () => { arrive(json(server.shelf)); });
+    await flush();
+    expect(lines()).toEqual(['改好了', Q]);
+  });
+  it('人回来时重取：打了一半的字还在；里面没有了再改口；没取到就还用原来的', async () => {
+    await open('/', '/ask/u-1');
+    fireEvent.change(input(), { target: { value: '打了一半' } });
+    plugins = offline;
+    await back();
+    expect([lines().at(-1), input().value]).toEqual([Q, '打了一半']);
+    [server.shelf, plugins] = [[], () => json([])];
+    await back();
+    expect([text().includes(GONE), lines(), input().value]).toEqual([true, ['改好了'], '打了一半']);
+  });
+});
+
+it('换到另一条提醒：换成那一句，上一句打了一半的不带过去', async () => {
+  await open('/', '/ask/u-1');
+  fireEvent.change(input(), { target: { value: '62' } });
+  await goTo('/ask/u-2');
+  expect([title(), lines().at(-1), input().value]).toEqual(['喝水', '喝水了吗？', '']);
+  await browserBack();
+  expect(title()).toBe('体重记录');
+});
+it('同一条提醒第二天又点开：再问一次', async () => {
+  await open('/', '/ask/u-1');
+  replies = [sse({ type: 'done' })];
+  await say('62.4');
+  expect(input().placeholder).toBe('有什么想安排的…');
+  await goTo('/ask/u-1');
+  expect([lines().at(-1), input().placeholder]).toEqual([Q, '回一句就行']);
+});
+it('登录过期：去登录页，回来还在这一页', async () => {
+  cookie.user = null;
+  await open('/ask/u-1');
+  expect(gone).toHaveLength(1);
+  expect(decodeURIComponent(gone[0])).toContain('/login?next=');
+  tearDown();
+  setUp();
+  signIn();
+  server.shelf = [plugin('u-1', { reminder: reminder() })];
+  await open('/ask/u-1');
+  expect(title()).toBe('体重记录');
+});
+it('在测试账户里点开自己的提醒：说没找到，不切回自己的账户', async () => {
+  inTest();
+  plugins = () => json([]);
+  await open('/', '/ask/u-1');
+  expect([text().includes(GONE), text().includes('测试账户 · 每天 04:00 自动清空')]).toEqual([true, true]);
+});
+it('英文界面', async () => {
+  setLang('en', true);
+  await open('/', '/ask/u-1');
+  expect(input().placeholder).toBe('Just reply here');
+  server.shelf = [];
+  await back();
+  expect(text()).toContain('This reminder is gone. The plugin may have been removed or changed.');
+});
diff --git a/web/src/chat/question.test.tsx b/web/src/chat/question.test.tsx
new file mode 100644
index 0000000..93de33b
--- /dev/null
+++ b/web/src/chat/question.test.tsx
@@ -0,0 +1,130 @@
+import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
+import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
+import { useEffect } from 'react';
+import { setLang } from '../i18n';
+import { Message, User } from '../types';
+import { MemoryRouter } from '../testRouter';
+import { Chat } from './Chat';
+import { ChatProvider, useChat } from './store';
+
+// 聊天最下面插件在问的那句：没回之前不在记录里，回的第一句带上是在回答哪个插件
+const json = (body: unknown) => new Response(JSON.stringify(body));
+const saved = (id: string, role: 1 | 2, content: string): Message => ({ id, role, content, createdAt: new Date(Date.now() - 10_000 + Number(id)).toISOString() });
+const Q = '今天体重多少？';
+const fetchMock = vi.fn();
+let history: Message[], balance: number, push: (e: object) => void, end: () => void, refuse: boolean, answered: boolean[], store: ReturnType<typeof useChat>;
+const posts = () => fetchMock.mock.calls.filter((c) => c[1]?.method === 'POST').map((c) => JSON.parse(c[1].body));
+
+beforeEach(() => {
+  localStorage.clear();
+  setLang('zh', false);
+  [history, balance, refuse, answered] = [[saved('1', 2, '改好了')], 10, false, []];
+  vi.stubGlobal('matchMedia', () => ({ matches: false }));
+  fetchMock.mockReset().mockImplementation(async (url: string, init: RequestInit = {}) => {
+    if (init.method === 'POST') {
+      if (refuse) throw new TypeError('offline');
+      return new Response(new ReadableStream({ start(c) { push = (e) => c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(e)}\n\n`)); end = () => c.close(); } }));
+    }
+    return json(url.startsWith('/api/chat/messages') ? history : url === '/api/billing/quota' ? { balance } : []);
+  });
+  vi.stubGlobal('fetch', fetchMock);
+});
+afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
+
+const question = { pluginId: 'u-1', text: Q, at: new Date().toISOString(), onAnswered: (yes: boolean) => answered.push(yes) };
+function Page({ asking }: { asking: boolean }) {
+  const chat = useChat();
+  useEffect(() => { store = chat; });
+  useEffect(() => { void chat.loadHistory(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
+  return <Chat user={{ id: 'u' } as User} hint={asking ? '回一句就行' : '有什么想安排的…'} question={asking ? question : undefined} />;
+}
+const view = (asking: boolean) => <MemoryRouter><ChatProvider><Page asking={asking} /></ChatProvider></MemoryRouter>;
+const flush = () => act(async () => { await new Promise((r) => setTimeout(r)); });
+const show = async (asking = true) => { const v = render(view(asking)); await flush(); return v; };
+const box = () => screen.getByRole('textbox') as HTMLTextAreaElement;
+const say = async (text: string) => { fireEvent.change(box(), { target: { value: text } }); await act(async () => { fireEvent.click(screen.getByRole('button', { name: '发送' })); }); };
+// 消息区从上到下的字
+const lines = () => [...document.querySelectorAll('.msgs .bubble, .msgs .error')].map((x) => (x.firstChild as HTMLElement).textContent);
+const reply = async (...events: object[]) => { await act(async () => { events.forEach(push); end(); }); await flush(); };
+
+describe('插件在问的那句', () => {
+  it('没回之前画在最下面，和秘书说的话一样；没回就走，什么都不留', async () => {
+    const { rerender } = await show();
+    expect(lines()).toEqual(['改好了', Q]);
+    expect(box().placeholder).toBe('回一句就行');
+    rerender(view(false));
+    expect(lines()).toEqual(['改好了']);
+    expect(posts()).toEqual([]);
+  });
+  it('回一个数：问的那句留在上面，带上插件；存好以后只有一份，先后不变', async () => {
+    const { rerender } = await show();
+    await say('62.4');
+    expect(posts()).toEqual([{ content: '62.4', inputType: 1, context: { type: 'plugin', pluginId: 'u-1' } }]);
+    expect(answered).toEqual([true]);
+    rerender(view(false));
+    expect(lines()).toEqual(['改好了', Q, '62.4', '▌']);
+    history = [...history, saved('2', 2, Q), saved('3', 1, '62.4'), saved('4', 2, '记好了')];
+    await reply({ type: 'text', content: '记好了' }, { type: 'done' });
+    expect(lines()).toEqual(['改好了', Q, '62.4', '记好了']);
+    await say('明天三点开会');
+    expect(posts()[1]).toEqual({ content: '明天三点开会', inputType: 1 });
+    await reply({ type: 'error', message: '出错了' });
+    expect(answered).toEqual([true]); // 后来说的话出错，不再问一遍
+  });
+  it.each<[string, () => Promise<void>]>([
+    ['没发出去', async () => { refuse = true; await say('62.4'); await flush(); }],
+    ['秘书的回复出错了', async () => { await say('62.4'); await reply({ type: 'error', message: '出错了' }); }],
+    ['回到一半断了', async () => { await say('62.4'); await reply({ type: 'text', content: '记' }); }],
+  ])('%s：再问一次，再回还带着插件', async (_, fail) => {
+    const { rerender } = await show();
+    await fail();
+    expect(answered).toEqual([true, false]);
+    rerender(view(true));
+    expect(lines().filter((x) => x === Q)).toHaveLength(2); // 回过的那次留在上面，下面再问一次
+    expect(lines().at(-1)).toBe(Q);
+    refuse = false;
+    await say('62.5');
+    expect(posts().at(-1)).toMatchObject({ content: '62.5', context: { type: 'plugin', pluginId: 'u-1' } });
+  });
+  it('秘书正在回别的话：还不能发，问的那句还在；回完再发，带着插件', async () => {
+    await show();
+    await act(async () => { void store.send('先说一句'); });
+    fireEvent.change(box(), { target: { value: '62.4' } });
+    fireEvent.keyDown(box(), { key: 'Enter' });
+    expect([posts().length, lines().at(-1), answered]).toEqual([1, Q, []]);
+    history = [...history, saved('2', 1, '先说一句'), saved('3', 2, '好')];
+    await reply({ type: 'text', content: '好' }, { type: 'done' });
+    await act(async () => { fireEvent.keyDown(box(), { key: 'Enter' }); });
+    expect(posts()[1]).toMatchObject({ content: '62.4', context: { type: 'plugin', pluginId: 'u-1' } });
+  });
+  it('列表最后是每日卡片：停在最底下的那句问话，不停在卡片开头；没发出去的原因紧挨着问话', async () => {
+    // jsdom 不排版：卡片在 400，整个 900 高，窗口 300
+    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) { return this.querySelector('.plugincard') ? 400 : 0; });
+    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(900);
+    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(300);
+    const card = { pluginId: 'ai-news', pluginName: '每日AI新闻', card: { blocks: [] } };
+    const normal = fetchMock.getMockImplementation()!;
+    fetchMock.mockImplementation((url: string, init: RequestInit) => (url === '/api/plugins/daily-cards' ? Promise.resolve(json([card])) : normal(url, init)));
+    const { rerender } = await show();
+    await act(async () => { await store.open({ id: 'u', morningGreetingTime: '23:59:00', nightSummaryTime: '23:59:00' } as User); });
+    await flush();
+    const order = () => [...document.querySelectorAll('.msgs .msg')].map((x) => (x.querySelector('.plugincard') ? '卡片' : (x.querySelector('.bubble')!.firstChild as HTMLElement).textContent));
+    expect(order()).toEqual(['改好了', '卡片', Q]);
+    expect(document.querySelector('.msgs')!.scrollTop).toBe(900);
+    refuse = true;
+    await say('62.4');
+    await flush();
+    rerender(view(true));
+    const rows = [...document.querySelectorAll('.msgs > *')], error = document.querySelector('.msgs > .error')!;
+    expect(rows.indexOf(error)).toBe(rows.length - 2); // 为什么没发出去，紧挨着再问的那句
+  });
+  it('点数不够：说清楚，问的那句再出现', async () => {
+    const { rerender } = await show();
+    await say('62.4');
+    balance = 0;
+    await reply({ type: 'error', code: 'insufficient_credits', message: '点数不足' });
+    rerender(view(true));
+    expect([answered, lines().at(-1)]).toEqual([[true, false], Q]);
+    expect(document.body.textContent).toContain('点数不足，请在手机 App 里充值');
+  });
+});
```

- [ ] **步骤 2：看着它失败**

运行：`cd web && ./node_modules/.bin/vitest run src/chat/question.test.tsx src/ask.test.tsx`

预期：24 条失败，都因为还没有这个功能：

- Scenario 回一个数就记下：带上是在回答哪个插件；答完和主页一样聊，不再带
- Scenario 没回就走：顶上是插件名，上面是原来的对话，最下面是在问的那句；返回回到原来那一页，什么都没留下
- Scenario 没得到回复：问的那句再出现，再回还算回答
- Scenario 说一句回答：和打字一样带上插件
- 不再提醒了
- 人回来时重取：打了一半的字还在；里面没有了再改口；没取到就还用原来的
- 列表最后是每日卡片：停在最底下的那句问话，不停在卡片开头；没发出去的原因紧挨着问话
- 卸载了
- 同一条提醒第二天又点开：再问一次
- 回一个数：问的那句留在上面，带上插件；存好以后只有一份，先后不变
- 回到一半断了：再问一次，再回还带着插件
- 在测试账户里点开自己的提醒：说没找到，不切回自己的账户
- 地址里的编号乱写的，也一样
- 换到另一条提醒：换成那一句，上一句打了一半的不带过去
- 插件删了，或者是另一个账户的
- 没发出去：再问一次，再回还带着插件
- 没回之前画在最下面，和秘书说的话一样；没回就走，什么都不留
- 没有网：说明原因，可以重试；取回来就问
- 点数不够：说清楚，问的那句再出现
- 登录过期：去登录页，回来还在这一页
- 直接打开这个地址，返回到主页
- 秘书正在回别的话：还不能发，问的那句还在；回完再发，带着插件
- 秘书的回复出错了：再问一次，再回还带着插件
- 英文界面

- [ ] **步骤 3：放实现**

```diff
diff --git a/web/src/App.tsx b/web/src/App.tsx
index 4a4980d..e2cf652 100644
--- a/web/src/App.tsx
+++ b/web/src/App.tsx
@@ -13,6 +13,7 @@ import { Settings } from './pages/Settings';
 import { Onboarding } from './pages/Onboarding';
 import { Feedback } from './pages/Feedback';
 import { About } from './pages/About';
+import { Ask } from './pages/Ask';
 import { PluginBuilder } from './pages/PluginBuilder';
 import { PluginDetail } from './pages/PluginDetail';
 import { PluginPage } from './pages/PluginPage';
@@ -230,6 +231,7 @@ export function App() {
         <Route path="/onboarding" element={<Onboarding save={saveSettings}
           onDone={() => { setUser((u) => u && { ...u, needsOnboarding: false }); navigate('/', { replace: true }); }} />} />
         <Route path="/task/:id" element={<TaskPage user={user} />} />
+        <Route path="/ask/:id" element={<Ask user={user} />} />
         <Route path="/review" element={<Review />} />
         <Route path="/plugins" element={<Plugins />} />
         <Route path="/plugins/new" element={<PluginBuilder userId={user.id} />} />
diff --git a/web/src/chat/Chat.tsx b/web/src/chat/Chat.tsx
index b0d6d82..ab6fda7 100644
--- a/web/src/chat/Chat.tsx
+++ b/web/src/chat/Chat.tsx
@@ -4,7 +4,7 @@ import { dateKey } from '../calendar/model';
 import { CopyButton } from '../copy';
 import { t } from '../i18n';
 import { PluginCard } from '../plugins/PluginCard';
-import { Context, Message, User } from '../types';
+import { Context, Message, Question, User } from '../types';
 import { ReadAloud } from '../voice/ReadAloud';
 import { Composer } from './Composer';
 import { DraftState, NOTHING } from './draft';
@@ -47,19 +47,20 @@ const HEAD = 80; // 每日卡片至少露出这么高，看得到插件名和标
 const newest = (el: HTMLElement, card: HTMLElement | null, above: HTMLElement | null) =>
   card ? Math.max(above?.offsetTop ?? 0, card.offsetTop + HEAD - el.clientHeight) : el.scrollHeight;
 
-type Props = { context?: Context; hint: string; draft?: DraftState; user?: User; home?: boolean; taps?: number };
-export function Chat({ context, hint, draft, ...rest }: Props) {
+type Props = { context?: Context; hint: string; draft?: DraftState; question?: Question; user?: User; home?: boolean; taps?: number };
+export function Chat({ context, hint, draft, question, ...rest }: Props) {
   const own = useState(NOTHING);
   return (
     <div className="main">
-      <Messages {...rest} />
-      <Composer context={context} hint={hint} draft={draft ?? own} />
+      <Messages {...rest} question={question} />
+      <Composer context={context} hint={hint} draft={draft ?? own} question={question} />
     </div>
   );
 }
 
-// 状态、横幅和消息。home：主页的聊天，去别的页面再回来还停在原来那条。taps：点了几次「聊天」标签，再点就回到最新处
-export function Messages({ user, home, taps = 0 }: Pick<Props, 'user' | 'home' | 'taps'>) {
+// 状态、横幅和消息。home：主页的聊天，去别的页面再回来还停在原来那条。taps：点了几次「聊天」标签，再点就回到最新处。
+// question：插件在问的那句，没回之前画在最下面，不算聊天记录
+export function Messages({ user, home, taps = 0, question }: Pick<Props, 'user' | 'home' | 'taps' | 'question'>) {
   const chat = useChat();
   const box = useRef<HTMLDivElement>(null);
   const first = useRef<{ el: HTMLElement; top: number } | null>(null); // 现在的第一条消息和它的位置
@@ -131,8 +132,8 @@ export function Messages({ user, home, taps = 0 }: Pick<Props, 'user' | 'home' |
   const firstId = chat.messages[0]?.id;
   const last = chat.messages[chat.messages.length - 1];
   const day = (m: Message) => dateKey(new Date(m.createdAt));
-  // 最后那批每日卡片从第几条开始；最后不是每日卡片时就是总条数。前一天的不算同一批
-  const tail = chat.messages.findLastIndex((m) => !m.isDailyCard || day(m) !== day(last)) + 1;
+  // 最后那批每日卡片从第几条开始；最后不是每日卡片时就是总条数。前一天的不算同一批。下面还有一句在问的，也不算在最后
+  const tail = question ? chat.messages.length : chat.messages.findLastIndex((m) => !m.isDailyCard || day(m) !== day(last)) + 1;
   const aboveId = chat.messages[tail - 1]?.id;
 
   // 刚发出一句、又点了一次「聊天」：翻着旧消息的也回到最新处。回来时本来就在回复的不算
@@ -142,7 +143,7 @@ export function Messages({ user, home, taps = 0 }: Pick<Props, 'user' | 'home' |
     if (taps !== before.current.taps || (streaming && !before.current.streaming)) stick.current = true;
     before.current = { taps, streaming };
   }, [taps, streaming]);
-  useLayoutEffect(follow, [follow, last?.id, aboveId, chat.partial, chat.error, taps]);
+  useLayoutEffect(follow, [follow, last?.id, aboveId, chat.partial, chat.error, taps, question?.text]);
   useLayoutEffect(() => {
     // 补进更早的消息：原来的第一条下移了多少就滚多少，阅读位置不动；下面同时变长不影响
     const el = box.current!, was = first.current;
@@ -159,6 +160,7 @@ export function Messages({ user, home, taps = 0 }: Pick<Props, 'user' | 'home' |
   rows.splice(tail, 0,
     chat.streaming && <div key="streaming" className="msg"><Avatar kind="assistant" id={user?.assistantAvatar} size={32} /><div className="bubble"><MessageText text={`${chat.partial}▌`} /></div></div>,
     chat.error && <p key="error" className="error">{chat.error}</p>);
+  if (question) rows.push(<Bubble key="question" message={{ id: 'question', role: 2, content: question.text, createdAt: question.at }} user={user} />);
 
   return (
     <>
diff --git a/web/src/chat/Composer.tsx b/web/src/chat/Composer.tsx
index 1952b73..5c40e5a 100644
--- a/web/src/chat/Composer.tsx
+++ b/web/src/chat/Composer.tsx
@@ -3,7 +3,7 @@ import { flushSync } from 'react-dom';
 import { Key, t } from '../i18n';
 import { shouldSend } from '../shouldSend';
 import { touchOnly } from '../touchOnly';
-import { Context } from '../types';
+import { Context, Question } from '../types';
 import { warmUp } from '../voice/aloud';
 import { canRecord } from '../voice/recorder';
 import { useSpeech } from '../voice/useSpeech';
@@ -14,7 +14,8 @@ import { useChat } from './store';
 // oxlint-disable-next-line react/only-export-components
 export const keepFocus = (e: MouseEvent) => e.preventDefault();
 
-export function Composer({ context, hint, draft: state }: { context?: Context; hint: string; draft: DraftState }) {
+// question：插件在问的那句，下一句就是在回答它
+export function Composer({ context, hint, draft: state, question }: { context?: Context; hint: string; draft: DraftState; question?: Question }) {
   const { send, streaming, noCredits } = useChat();
   const [draft, setDraft] = state;
   const [warning, setWarning] = useState<Key>();
@@ -33,7 +34,7 @@ export function Composer({ context, hint, draft: state }: { context?: Context; h
     setDraft(NOTHING);
     setWarning(undefined);
     warmUp();
-    void send(text, context, draft.spoken);
+    void send(text, context, draft.spoken, question);
   };
   const mic = t(phase ? 'voiceFinish' : 'voiceStart');
   const doing = phase && t(phase === 'asking' ? 'voiceAsking' : phase === 'finishing' ? 'voiceStatusProcessing' : 'voiceRecordingNow');
diff --git a/web/src/chat/store.tsx b/web/src/chat/store.tsx
index ec5ef7a..cafb090 100644
--- a/web/src/chat/store.tsx
+++ b/web/src/chat/store.tsx
@@ -4,7 +4,7 @@ import { todayKey } from '../calendar/model';
 import { t } from '../i18n';
 import { markShown, shownToday } from '../plugins/daily';
 import { PluginCardRecord } from '../plugins/types';
-import { Context, Message, Task, User } from '../types';
+import { Context, Message, Question, Task, User } from '../types';
 import { useMounted } from '../useMounted';
 import { read } from '../voice/aloud';
 import { Draft, NOTHING } from './draft';
@@ -190,10 +190,16 @@ function useChatState(reset: () => void) {
     }
   }, [hasMore, update]);
 
-  const send = useCallback(async (content: string, context?: Context, spoken = false) => {
+  // question：这句是在回答插件问的那句，把它也放进列表，服务端也是先存它、再存这句
+  const send = useCallback(async (content: string, context?: Context, spoken = false, question?: Question) => {
     if (busy.current) return;
     busy.current = true;
     const turn = ++sent.current;
+    if (question) {
+      context = { type: 'plugin', pluginId: question.pluginId };
+      append(local(2, question.text));
+      question.onAnswered(true);
+    }
     append(local(1, content));
     placeRef.current = null; // 在日历、任务详情里又说了一句：回到聊天看刚说的，不停在以前翻到的那条
     setStreaming(true);
@@ -222,6 +228,7 @@ function useChatState(reset: () => void) {
       // 读流中断抛的是浏览器自带的英文错误
       if (!failed) setError(e instanceof ApiError ? e.message : t('errorNetwork'));
     }
+    if (!finished) question?.onAnswered(false);
     // 先把回复留在列表里，刷新历史失败也看得见
     if (finished && text) {
       append(local(2, text));
diff --git a/web/src/i18n.ts b/web/src/i18n.ts
index ac3fea2..27c33bc 100644
--- a/web/src/i18n.ts
+++ b/web/src/i18n.ts
@@ -77,6 +77,7 @@ const zh = {
   voiceStatusProcessing: '正在整理…', voiceErrorBusy: '语音服务繁忙，请稍后再试或改用键盘输入', voiceErrorNoSound: '没听到声音，请再说一次',
   voiceErrorUnavailable: '语音识别暂时不可用，请改用键盘输入', voiceErrorEmpty: '没听清，请再说一次', voiceErrorLimit: '已达到 60 秒上限',
   aboutFeatureVoice: '语音交互', aboutFeatureVoiceHint: '语音输入与播报',
+  pluginAskTitle: '提醒', pluginAskHint: '回一句就行', pluginAskGone: '没找到这个提醒，插件可能已经卸载或者改过了',
   ...builderZh,
   // 只有网页才有的说明
   voiceStart: '语音输入', voiceFinish: '说完了', voiceAsking: '正在打开麦克风…', voiceRecording: '正在录音 {seconds} 秒', voiceRecordingNow: '正在录音',
@@ -181,6 +182,7 @@ const en: Record<Key, string> = {
   voiceErrorNoSound: 'Nothing heard. Please try again.', voiceErrorUnavailable: 'Voice recognition is temporarily unavailable. Use the keyboard instead.',
   voiceErrorEmpty: "Couldn't catch that. Please try again.", voiceErrorLimit: '60-second limit reached',
   aboutFeatureVoice: 'Voice', aboutFeatureVoiceHint: 'Voice input and replies',
+  pluginAskTitle: 'Reminder', pluginAskHint: 'Just reply here', pluginAskGone: 'This reminder is gone. The plugin may have been removed or changed.',
   ...builderEn,
   voiceStart: 'Voice input', voiceFinish: 'Finish speaking', voiceAsking: 'Turning on the microphone…', voiceRecording: 'Recording {seconds}s', voiceRecordingNow: 'Recording',
   voiceNotAllowed: 'Microphone access is required for voice input. Please allow it in your browser.', voiceNoMic: 'No microphone found. Connect one and try again.',
diff --git a/web/src/pages/Ask.tsx b/web/src/pages/Ask.tsx
new file mode 100644
index 0000000..0e4babe
--- /dev/null
+++ b/web/src/pages/Ask.tsx
@@ -0,0 +1,43 @@
+import { useEffect, useState } from 'react';
+import { useLocation, useParams } from 'react-router-dom';
+import { useLoad } from '../calendar/useLoad';
+import { Chat } from '../chat/Chat';
+import { useChat } from '../chat/store';
+import { useComeback } from '../comeback';
+import { t } from '../i18n';
+import { PluginSummary } from '../plugins/types';
+import { User } from '../types';
+import { PageHeader } from './PageHeader';
+
+// 点了插件提醒到的那一页：和主页同一段对话，最下面是插件在问的那句，回一句就行。和手机 plugin_ask_page.dart 一样
+function Asking({ id, user }: { id: string; user: User }) {
+  const { data, error, reload } = useLoad<PluginSummary[]>('/plugins');
+  const { messages, loadHistory, refresh } = useChat();
+  const [answered, setAnswered] = useState(false);
+  const [at] = useState(() => new Date().toISOString());
+  const [retrying, setRetrying] = useState(false);
+  useEffect(() => { if (!messages.length) void loadHistory(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
+  useComeback(() => { void reload(); refresh(); });
+  const retry = async () => {
+    setRetrying(true);
+    await reload();
+    setRetrying(false);
+  };
+  const plugin = data?.find((p) => p.id === id && p.installed && p.reminder), text = plugin?.reminder?.text;
+  const asking = text !== undefined && !answered;
+  return (
+    <div className="app page">
+      <PageHeader title={plugin?.name ?? t('pluginAskTitle')} fallback="/" />
+      {!data && <p className="lead">{error && !retrying ? <span className="error">{error} <button onClick={() => void retry()}>{t('retry')}</button></span> : <span className="weak">{t('loading')}</span>}</p>}
+      {data && !plugin && <p className="gone">{t('pluginAskGone')}</p>}
+      {data && <Chat user={user} hint={t(asking ? 'pluginAskHint' : 'inputHint')} question={asking ? { pluginId: id, text, at, onAnswered: setAnswered } : undefined} />}
+    </div>
+  );
+}
+
+// 每点一次提醒都重新问：同一个插件，第二天又点开也是
+export function Ask({ user }: { user: User }) {
+  const { id = '' } = useParams();
+  const { key } = useLocation();
+  return <Asking key={`${id} ${key}`} id={id} user={user} />;
+}
diff --git a/web/src/theme.css b/web/src/theme.css
index adef02f..337085d 100644
--- a/web/src/theme.css
+++ b/web/src/theme.css
@@ -69,6 +69,8 @@ a.title{display:block;color:inherit;overflow-wrap:anywhere}
 .inlinechat{flex:none;display:flex;flex-direction:column;min-height:0;border-top:1px solid var(--border)}.inlinechat.open{flex:1;min-height:200px}
 .inlinechat:not(.open)>.composer{padding-top:0;border-top:0}.handle{width:100%;padding:0;line-height:20px;color:var(--weak)}
 .page{max-width:720px;margin:0 auto}.page .bar h2{margin:0}
+/* 提问页：插件没有了时的一条说明 */
+.gone{margin:0;padding:12px 16px;background:var(--subtle);color:var(--text2);font-size:13px}.lead{margin:12px 16px}
 .detail{flex:none;max-height:45dvh;overflow:auto;padding:4px 16px;overflow-wrap:anywhere}
 .notes{white-space:pre-wrap}.notes a{text-decoration:underline;overflow-wrap:anywhere}
 .card{background:var(--card);border:1px solid var(--border);border-radius:12px;padding:12px;margin:8px 0}
diff --git a/web/src/types.ts b/web/src/types.ts
index 488ada0..7a106e7 100644
--- a/web/src/types.ts
+++ b/web/src/types.ts
@@ -19,4 +19,6 @@ export type Message = {
   id: string; role: 1 | 2; content: string; createdAt: string; isProactiveGreeting?: boolean; pluginCards?: PluginCardRecord[] | null;
   isDailyCard?: boolean; // 每日卡片：只在本页的列表里，不进聊天记录
 };
-export type Context = { type: 'calendar'; date: string } | { type: 'task'; taskId: string };
+export type Context = { type: 'calendar'; date: string } | { type: 'task'; taskId: string } | { type: 'plugin'; pluginId: string };
+// 插件到点在问的那句，at 是什么时候问的（ISO 时间）。回了就 onAnswered(true)；没得到回复再 onAnswered(false)，要再问一遍
+export type Question = { pluginId: string; text: string; at: string; onAnswered: (yes: boolean) => void };
```

- [ ] **步骤 4：全部通过**

运行（三条可以同时跑）：`cd web && ./node_modules/.bin/vitest run`、`./node_modules/.bin/tsc -b --noEmit`、`./node_modules/.bin/oxlint`

预期：978 条通过；类型检查和 lint 没有任何输出。

- [ ] **步骤 5：勾上 `tasks.md` 的对应项，提交**

```bash
git commit -m "网页能回答插件的提问：/ask/<插件编号>，回一句就记好"
```

### Task 3：接起来：设置页的开关、点了通知去哪里（tasks.md 1.2、2.1）

**文件：**
- 新建：`web/src/reminders.test.tsx`
- 新建：`web/src/reminders/RemindHere.tsx`
- 新建：`web/src/reminders/Reminders.tsx`
- 新建：`web/src/reminders/useRemind.ts`
- 修改：`web/src/App.tsx`
- 修改：`web/src/api.test.ts`
- 修改：`web/src/api.ts`
- 修改：`web/src/i18n.ts`
- 修改：`web/src/pages/PluginBuilder.tsx`
- 修改：`web/src/pages/Settings.tsx`

**接口：**
- 用到：Task 1 的 `ringBells`、`notify.ts`；Task 2 的 `/ask/<插件编号>`。
- 产出：`<Reminders />`（登录以后一直在）；`useRemind()`、`setRemind(on)`；`<RemindSwitch test />`；`api.ts` 的 `onChanged(fn)`。

- [ ] **步骤 1：放测试**

```diff
diff --git a/web/src/api.test.ts b/web/src/api.test.ts
index 486e61a..2b9d450 100644
--- a/web/src/api.test.ts
+++ b/web/src/api.test.ts
@@ -1,5 +1,5 @@
 import { describe, it, expect, beforeEach, vi } from 'vitest';
-import { api, authFetch, browser, deleteAccount, logout, onSignedOut, onTestSessionLost, peek, testMode, toLogin } from './api';
+import { api, authFetch, browser, deleteAccount, logout, onChanged, onSignedOut, onTestSessionLost, peek, testMode, toLogin } from './api';
 import { setLang } from './i18n';
 
 const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
@@ -61,6 +61,18 @@ describe('api', () => {
     await Promise.allSettled([peek('/plugins'), api('/users/me')]);
     expect(signedOut).toHaveBeenCalledTimes(1);
   });
+  it('改了任务、改了插件，成功了就说一声；取数据、别的接口、没成功的都不说', async () => {
+    const changed = vi.fn();
+    onChanged(changed);
+    fetchMock.mockImplementation(async () => json(200, {}));
+    for (const [path, method] of [['/tasks/5/completion', 'PATCH'], ['/tasks/5', 'DELETE'], ['/plugins/mine/u-1', 'PUT'], ['/plugins/u-1/installation', 'POST'], ['/plugins/mine', 'POST']]) await api(path, method);
+    expect(changed).toHaveBeenCalledTimes(5);
+    for (const [path, method] of [['/tasks/5', 'GET'], ['/plugins', 'GET'], ['/users/me/settings', 'PATCH'], ['/plugins/mine/preview', 'POST'], ['/plugins/mine/try', 'POST'], ['/plugins/u-1/connection/start', 'POST']]) await api(path, method);
+    fetchMock.mockImplementation(async () => json(500, {}));
+    await api('/tasks/5', 'DELETE').catch(() => {});
+    expect(changed).toHaveBeenCalledTimes(5);
+    onChanged(() => {});
+  });
   it('续期成功后仍是 401：当错误抛出，不退出、不循环', async () => {
     fetchMock.mockImplementation(async (url: string) => (url.startsWith(LOGIN) ? json(200, {}) : json(401, { message: 'x' })));
     await expect(api('/users/me')).rejects.toMatchObject({ status: 401 });
diff --git a/web/src/reminders.test.tsx b/web/src/reminders.test.tsx
new file mode 100644
index 0000000..65854d8
--- /dev/null
+++ b/web/src/reminders.test.tsx
@@ -0,0 +1,269 @@
+import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
+import { act, fireEvent, screen, within } from '@testing-library/react';
+import { browserBack, button, click, json, open, path, plugin, sent, server, setUp, tearDown, title } from './builder/testPage';
+import { setLang } from './i18n';
+import { desk, fakeDesk, noDesk, titles } from './reminders/testNotify';
+import { testMode } from './api';
+import { cookie, gone, inTest, switchTabs } from './testSession';
+
+// 设置页的开关、点了通知去哪里、换账户时怎样。什么时候响在 reminders/bell.test.ts
+let tasks: object[];
+const START = new Date('2026-12-16T14:00:00');
+const task = (id: string, startTime: string, extra = {}) => ({
+  id, level: 4, title: '开会', description: null, periodStart: '2026-12-16', periodEnd: '2026-12-16', startTime: `${startTime}:00`, endTime: '23:00:00', estimatedDurationMin: null, status: 1, ...extra,
+});
+const reminder = { times: ['21:00'], days: [1, 2, 3, 4, 5, 6, 7], text: '今天体重多少？', schedule: '每天 21:00' };
+const REMIND = '在这台电脑上提醒我', WHY = '任务开始、插件到点时弹通知。网页开着才响，手机照常响', BLOCKED = '浏览器没让弹通知，现在不会响。点地址栏左边的图标，把通知改成允许';
+
+beforeEach(() => {
+  setUp();
+  fakeDesk({ permission: 'default' });
+  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
+  vi.setSystemTime(START);
+  tasks = [task('5', '15:00')];
+  server.shelf = [plugin('u-1', { reminder })];
+  server.answer = (_, url) => {
+    if (url === '/api/tasks/upcoming') return json({ tasks });
+    if (url === '/api/tasks/5') return json(task('5', '15:00'));
+  };
+});
+afterEach(() => { vi.useRealTimers(); tearDown(); noDesk(); vi.restoreAllMocks(); });
+
+// 计时是假的：open、click 里等的那一下要由这里走
+const during = async (doing: Promise<unknown>) => {
+  let over = false;
+  void doing.then(() => { over = true; }, () => { over = true; });
+  while (!over) await vi.advanceTimersByTimeAsync(1);
+  await doing;
+};
+const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(5); });
+const show = (...at: string[]) => during(open(...at));
+const press = (el: Element) => during(click(el));
+const until = (time: string) => act(async () => { await vi.advanceTimersByTimeAsync(new Date(`2026-12-16T${time}`).getTime() - Date.now()); });
+const toggle = () => screen.queryByRole('switch', { name: new RegExp(REMIND) }) as HTMLInputElement | null;
+const turnOn = async () => { await show('/', '/settings'); await press(toggle()!); };
+const has = (s: string) => document.body.textContent!.includes(s);
+const loads = () => sent('GET', '/api/tasks/upcoming').length;
+
+describe('设置页的开关', () => {
+  it('Scenario 第一次打开：默认关；点了才问，允许了就打开；刷新以后还是打开的；再点就关', async () => {
+    await show('/', '/settings');
+    expect([toggle()!.checked, has(WHY), desk.asked]).toEqual([false, true, 0]);
+    await press(toggle()!);
+    expect([toggle()!.checked, desk.asked]).toEqual([true, 1]);
+    await reopen();
+    expect([toggle()!.checked, desk.asked]).toEqual([true, 0]);
+    await press(toggle()!);
+    expect([toggle()!.checked, localStorage.getItem('remindHere')]).toEqual([false, null]);
+    await until('15:01:00');
+    expect(titles()).toEqual([]);
+  });
+  // 刷新页面：本机记着的还在
+  const reopen = async () => {
+    const kept = localStorage.getItem('remindHere');
+    vi.useRealTimers();
+    tearDown();
+    setUp();
+    fakeDesk({ permission: 'granted' });
+    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
+    vi.setSystemTime(START);
+    if (kept) localStorage.setItem('remindHere', kept);
+    await show('/', '/settings');
+  };
+  it('Scenario 没有允许：还是关着，写明去哪里允许；以后在浏览器里允许了，说明收起来，再点就开', async () => {
+    desk.answer = 'denied';
+    await turnOn();
+    expect([toggle()!.checked, has(BLOCKED), localStorage.getItem('remindHere')]).toEqual([false, true, null]);
+    await act(async () => { desk.allow('granted'); });
+    expect([toggle()!.checked, has(BLOCKED)]).toEqual([false, false]);
+    await press(toggle()!);
+    expect(toggle()!.checked).toBe(true);
+  });
+  it('关掉以后再打开：关着的时候错过的不补，之后的照样响', async () => {
+    await turnOn();
+    await until('14:50:00');
+    await press(toggle()!);
+    await until('15:02:00');
+    tasks = [...tasks, task('6', '15:10', { title: '交报销单' })];
+    await press(toggle()!);
+    await until('15:11:00');
+    expect(titles()).toEqual(['交报销单']);
+  });
+  it('点了没反应、把询问关掉了、浏览器悄悄拦下来的：也写明；离开再回来说明就收起来', async () => {
+    desk.answer = 'default';
+    await turnOn();
+    expect([toggle()!.checked, has(BLOCKED), desk.asked]).toEqual([false, true, 1]);
+    await press(screen.getByRole('link', { name: '返回' }));
+    await press(screen.getByRole('link', { name: '阿明' }));
+    expect([toggle()!.checked, has(BLOCKED), has(WHY)]).toEqual([false, false, true]);
+  });
+  it('Scenario 后来在浏览器里关掉了：写明现在不会响；改回来就好了', async () => {
+    await turnOn();
+    await act(async () => { desk.allow('denied'); });
+    expect([toggle()!.checked, has(BLOCKED), has(WHY)]).toEqual([true, true, false]);
+    await until('15:01:00');
+    expect(titles()).toEqual([]);
+    await act(async () => { desk.allow('granted'); });
+    expect([toggle()!.checked, has(BLOCKED), has(WHY)]).toEqual([true, false, true]);
+  });
+  it('Scenario 手机浏览器：没有这个开关，也不响', async () => {
+    noDesk();
+    fakeDesk({ touch: true });
+    localStorage.setItem('remindHere', '1');
+    vi.stubGlobal('fetch', fetchOf());
+    await show('/', '/settings');
+    expect([toggle(), has(REMIND), loads()]).toEqual([null, false, 0]);
+  });
+  it('不能弹通知的浏览器：没有这个开关', async () => {
+    Reflect.deleteProperty(window, 'Notification');
+    await show('/', '/settings');
+    expect(toggle()).toBeNull();
+  });
+  it('Scenario 测试账户：换成一句说明；开着的也不响', async () => {
+    fakeDesk({ permission: 'granted' });
+    vi.stubGlobal('fetch', fetchOf());
+    localStorage.setItem('remindHere', '1');
+    inTest();
+    await show('/', '/settings');
+    expect([toggle(), has('测试账户不发通知')]).toEqual([null, true]);
+    await until('15:01:00');
+    expect([titles(), loads()]).toEqual([[], 0]);
+  });
+  it('在另一个标签页里开了、关了：这边跟着变', async () => {
+    fakeDesk({ permission: 'granted' });
+    await show('/', '/settings');
+    const elsewhere = async (on: boolean) => {
+      if (on) localStorage.setItem('remindHere', '1');
+      else localStorage.removeItem('remindHere');
+      await act(async () => { window.dispatchEvent(new StorageEvent('storage', { key: 'remindHere' })); });
+    };
+    await elsewhere(true);
+    expect(toggle()!.checked).toBe(true);
+    await elsewhere(false);
+    await until('15:01:00');
+    expect([toggle()!.checked, titles()]).toEqual([false, []]);
+  });
+  it('英文界面', async () => {
+    setLang('en', true);
+    await show('/', '/settings');
+    expect(screen.getByRole('switch', { name: /Remind me on this computer/ })).toBeTruthy();
+  });
+});
+const fetchOf = () => globalThis.fetch;
+
+describe('开着的时候', () => {
+  const ringing = async (...at: string[]) => {
+    fakeDesk();
+    localStorage.setItem('remindHere', '1');
+    await show(...at);
+  };
+  it('Scenario 点任务的通知：打开这条任务；返回回到原来那一页', async () => {
+    await ringing('/', '/about');
+    await until('15:00:06');
+    expect(titles()).toEqual(['开会']);
+    await act(async () => { desk.shown[0].onclick!(); });
+    await settle();
+    expect([path(), title()]).toEqual(['/task/5', '任务详情']);
+    await during(browserBack());
+    expect(path()).toBe('/about');
+  });
+  it('点插件的通知：打开提问页，问的那句在最下面', async () => {
+    await ringing('/', '/about');
+    await until('21:00:06');
+    await act(async () => { desk.shown[1].onclick!(); });
+    await settle();
+    expect([path(), title()]).toEqual(['/ask/u-1', '体重记录']);
+    expect(document.querySelector('.msgs .msg:last-child .bubble')!.textContent).toContain('今天体重多少？');
+  });
+  it('Scenario 正在新建插件，填到一半点了提醒：先问；留下什么都不变，离开就去那一页', async () => {
+    await ringing('/plugins', '/plugins/new');
+    await press(button(/记东西，回头看/));
+    fireEvent.change(screen.getByRole('textbox', { name: '名字' }), { target: { value: '早上称重' } });
+    await until('15:00:06');
+    await act(async () => { desk.shown[0].onclick!(); });
+    await settle();
+    const ask = () => screen.queryByRole('dialog');
+    expect([path(), ask()!.textContent!.includes('还没保存，要离开吗？')]).toEqual(['/plugins/new', true]);
+    await press(within(ask()!).getByRole('button', { name: '留下' }));
+    expect([path(), (screen.getByRole('textbox', { name: '名字' }) as HTMLInputElement).value]).toEqual(['/plugins/new', '早上称重']);
+    await act(async () => { desk.shown[0].onclick!(); });
+    await settle();
+    await press(within(ask()!).getByRole('button', { name: '离开' }));
+    expect(path()).toBe('/task/5');
+  });
+  it('正在新建插件，什么都没填：直接去', async () => {
+    await ringing('/plugins', '/plugins/new');
+    await until('15:00:06');
+    await act(async () => { desk.shown[0].onclick!(); });
+    await settle();
+    expect(path()).toBe('/task/5');
+  });
+  it('在这个网页上说完一句、改了插件：马上重取', async () => {
+    await ringing('/');
+    await until('14:00:30');
+    const before = loads();
+    server.answer = (method, url) => {
+      if (url === '/api/tasks/upcoming') return json({ tasks: [task('9', '14:01', { title: '喝口水' })] });
+      if (method === 'POST') return new Response('data: {"type":"text","content":"好"}\n\ndata: {"type":"done"}\n\n');
+    };
+    fireEvent.change(screen.getByRole('textbox'), { target: { value: '一分钟后喝口水' } });
+    await press(button('发送'));
+    await until('14:01:06');
+    expect([loads() > before, titles()]).toEqual([true, ['喝口水']]);
+  });
+  it('正在朗读、正在说话的时候也照样弹，互不影响；弹过的留着，不会自己收走', async () => {
+    await ringing('/');
+    await until('15:30:00');
+    expect([titles(), desk.shown[0].close.mock.calls.length]).toEqual([['开会'], 0]);
+  });
+  it('切到测试账户：停下来，弹过的收掉；切回来接着响，不把错过的一股脑补上', async () => {
+    await ringing('/', '/settings');
+    await until('15:00:06');
+    testMode.enter();
+    await act(async () => { window.dispatchEvent(new StorageEvent('storage', { key: 'testMode' })); });
+    await settle();
+    expect(desk.shown[0].close).toHaveBeenCalled();
+    tasks = [task('5', '15:00'), task('6', '15:20', { title: '错过的' }), task('7', '15:40', { title: '之后的' })];
+    await until('15:30:00');
+    testMode.leave();
+    await act(async () => { window.dispatchEvent(new StorageEvent('storage', { key: 'testMode' })); });
+    await until('15:41:00');
+    expect(titles()).toEqual(['开会', '之后的']);
+  });
+  it('没有允许、关着：一次都不取', async () => {
+    fakeDesk({ permission: 'default' });
+    await show('/');
+    await until('15:01:00');
+    expect(loads()).toBe(0);
+  });
+  it('Scenario 写到一半登录过期：不跳走，写的还在，早就取到的照样弹；人回来才去登录页', async () => {
+    await ringing('/', '/feedback');
+    fireEvent.change(screen.getByRole('textbox'), { target: { value: '写到一半' } });
+    cookie.user = null;
+    await until('16:00:00');
+    expect([titles(), gone.length, (screen.getByRole('textbox') as HTMLTextAreaElement).value]).toEqual([['开会'], 0, '写到一半']);
+    await act(async () => { switchTabs(); });
+    await settle();
+    expect(gone.length).toBe(1);
+  });
+  it.each(['/', '/about'])('人回来时：顺便重取一次，在 %s 也一样', async (at) => {
+    await ringing('/', at);
+    await until('14:01:00');
+    const before = loads();
+    await act(async () => { switchTabs(); });
+    await until('14:01:01');
+    expect(loads()).toBe(before + 1);
+  });
+  it('在页面上打了勾：马上重取，到点不弹', async () => {
+    await ringing('/', '/task/5');
+    const before = loads();
+    server.answer = (method, url) => {
+      if (method === 'PATCH') { tasks = [task('5', '15:00', { status: 2 })]; return json({}); }
+      if (url === '/api/tasks/upcoming') return json({ tasks });
+      if (url === '/api/tasks/5') return json(tasks[0]);
+    };
+    await press(screen.getByRole('checkbox'));
+    await until('14:00:02');
+    expect(loads()).toBe(before + 1);
+  });
+});
```

- [ ] **步骤 2：看着它失败**

运行：`cd web && ./node_modules/.bin/vitest run src/reminders.test.tsx src/api.test.ts`

预期：20 条失败，都因为还没有这个功能：

- Scenario 写到一半登录过期：不跳走，写的还在，早就取到的照样弹；人回来才去登录页
- Scenario 后来在浏览器里关掉了：写明现在不会响；改回来就好了
- Scenario 正在新建插件，填到一半点了提醒：先问；留下什么都不变，离开就去那一页
- Scenario 没有允许：还是关着，写明去哪里允许；以后在浏览器里允许了，说明收起来，再点就开
- Scenario 测试账户：换成一句说明；开着的也不响
- Scenario 点任务的通知：打开这条任务；返回回到原来那一页
- Scenario 第一次打开：默认关；点了才问，允许了就打开；刷新以后还是打开的；再点就关
- 人回来时：顺便重取一次，在 / 也一样
- 人回来时：顺便重取一次，在 /about 也一样
- 关掉以后再打开：关着的时候错过的不补，之后的照样响
- 切到测试账户：停下来，弹过的收掉；切回来接着响，不把错过的一股脑补上
- 在另一个标签页里开了、关了：这边跟着变
- 在这个网页上说完一句、改了插件：马上重取
- 在页面上打了勾：马上重取，到点不弹
- 改了任务、改了插件，成功了就说一声；取数据、别的接口、没成功的都不说
- 正在新建插件，什么都没填：直接去
- 正在朗读、正在说话的时候也照样弹，互不影响；弹过的留着，不会自己收走
- 点了没反应、把询问关掉了、浏览器悄悄拦下来的：也写明；离开再回来说明就收起来
- 点插件的通知：打开提问页，问的那句在最下面
- 英文界面

- [ ] **步骤 3：放实现**

```diff
diff --git a/web/src/App.tsx b/web/src/App.tsx
index e2cf652..348d6cd 100644
--- a/web/src/App.tsx
+++ b/web/src/App.tsx
@@ -19,6 +19,7 @@ import { PluginDetail } from './pages/PluginDetail';
 import { PluginPage } from './pages/PluginPage';
 import { Plugins } from './pages/Plugins';
 import { Review } from './pages/Review';
+import { Reminders } from './reminders/Reminders';
 import { TestBanner } from './TestBanner';
 
 export function App() {
@@ -210,7 +211,7 @@ export function App() {
   const frame = (page: ReactNode) => (
     <div className={user?.isTestAccount ? 'testmode' : undefined}>
       {user?.isTestAccount && <TestBanner onBack={switchBack} />}
-      <Comebacks value={comebacks}>{page}</Comebacks>
+      <Comebacks value={comebacks}><Reminders />{page}</Comebacks>
     </div>
   );
 
diff --git a/web/src/api.ts b/web/src/api.ts
index 8992bfa..d0396d5 100644
--- a/web/src/api.ts
+++ b/web/src/api.ts
@@ -111,8 +111,14 @@ export async function authFetch(path: string, init: RequestInit = {}, quiet = fa
   throw error;
 }
 
+// 在这个网页上打了勾、删了任务，装卸、改了插件：到点提醒要按新的来
+let changed = () => {};
+export const onChanged = (fn: () => void) => { changed = fn; };
+const CHANGES = /^\/tasks\/|^\/plugins\/(mine(\/(?!preview$|try$)[^/]+)?|[^/]+\/installation)$/;
+
 export async function api<T = unknown>(path: string, method = 'GET', body?: unknown): Promise<T> {
   const res = await authFetch(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
+  if (method !== 'GET' && CHANGES.test(path)) changed();
   return read<T>(res);
 }
 export const peek = async <T>(path: string): Promise<T> => read<T>(await authFetch(path, {}, true));
diff --git a/web/src/i18n.ts b/web/src/i18n.ts
index 27c33bc..9347281 100644
--- a/web/src/i18n.ts
+++ b/web/src/i18n.ts
@@ -84,6 +84,8 @@ const zh = {
   voiceNotAllowed: '需要麦克风权限才能语音输入，请在浏览器里允许', voiceNoMic: '没有找到麦克风，接上后再试',
   readAloud: '朗读', readNoVoice: '这台设备没有能在本机朗读的声音',
   pluginBuilderRemindOnPhone: '到点是手机上的 App 响，网页不响。保存以后，手机下次打开 App 就排上',
+  remindHere: '在这台电脑上提醒我', remindHereHint: '任务开始、插件到点时弹通知。网页开着才响，手机照常响',
+  remindHereBlocked: '浏览器没让弹通知，现在不会响。点地址栏左边的图标，把通知改成允许',
   pluginBuilderOpenOnWeb: '点主页右上角的"插件"，再点"{name}"', leaveTitle: '还没保存，要离开吗？', leaveBody: '离开以后，填过的内容不会留着。', leaveStay: '留下', leaveGo: '离开',
   pluginStopsLater: '手机下次打开 App 以后才不再响', deleteExpired: '登录已失效，账户还没有注销。重新登录后再注销一次。', goToLogin: '去登录',
 };
@@ -188,6 +190,8 @@ const en: Record<Key, string> = {
   voiceNotAllowed: 'Microphone access is required for voice input. Please allow it in your browser.', voiceNoMic: 'No microphone found. Connect one and try again.',
   readAloud: 'Read aloud', readNoVoice: 'This device has no voice that can read aloud offline',
   pluginBuilderRemindOnPhone: "The app on your phone rings at that time; the web doesn't. After you save, it's set the next time you open the app",
+  remindHere: 'Remind me on this computer', remindHereHint: 'Shows a notification when a task starts or a plugin asks. Only while this site is open; your phone still rings',
+  remindHereBlocked: "Your browser isn't allowing notifications, so nothing will show. Click the icon to the left of the address and allow notifications",
   pluginBuilderOpenOnWeb: 'Tap "Plugins" at the top right of the home page, then "{name}"', leaveTitle: 'Leave without saving?', leaveBody: "What you've filled in won't be kept.", leaveStay: 'Stay', leaveGo: 'Leave',
   pluginStopsLater: 'Your phone stops reminding you the next time you open the app',
   deleteExpired: 'Your login has expired and your account has not been deleted. Log in again, then delete it.', goToLogin: 'Log in',
diff --git a/web/src/pages/PluginBuilder.tsx b/web/src/pages/PluginBuilder.tsx
index 53d379b..a41d767 100644
--- a/web/src/pages/PluginBuilder.tsx
+++ b/web/src/pages/PluginBuilder.tsx
@@ -85,10 +85,10 @@ function Form({ userId, info, begin, base, needsFix, full }: FormProps) {
   const entry = atEntry(state), progress = progressOf(state);
 
   // 浏览器的后退等于「上一步」，在开头那一步才离开；改过、没保存的，离开前先问。正在保存时哪也不去。
-  // 这一页上没有别的链接，PUSH 只会是换了账户、整页要换掉：不拦
+  // 去主页的 PUSH 是换了账户、整页要换掉：不拦。别的 PUSH 是点了提醒的通知、点了「去设置」：先问
   const [asking, setAsking] = useState(false); // 正在问要不要离开
   const blocker = useBlocker(({ nextLocation, historyAction }) => {
-    if (b.finished() || nextLocation.pathname === pathname || historyAction === 'PUSH') return false;
+    if (b.finished() || nextLocation.pathname === pathname || (historyAction === 'PUSH' && nextLocation.pathname === '/')) return false;
     if (saving) return true;
     if (historyAction === 'POP' && !entry) { dispatch({ type: 'back' }); return true; }
     setAsking(b.dirty);
diff --git a/web/src/pages/Settings.tsx b/web/src/pages/Settings.tsx
index 944a37c..cd8ba4c 100644
--- a/web/src/pages/Settings.tsx
+++ b/web/src/pages/Settings.tsx
@@ -9,6 +9,7 @@ import { Confirm } from '../Confirm';
 import { Dialog } from '../Dialog';
 import { getLang, Key, Lang, setLang, t } from '../i18n';
 import { PluginSummary } from '../plugins/types';
+import { RemindSwitch } from '../reminders/RemindHere';
 import { TimeRow } from '../TimeRow';
 import { Settings as Patch, User } from '../types';
 import { useMounted } from '../useMounted';
@@ -125,6 +126,7 @@ export function Settings({ user, save, onLogout, onDeleted, onSwitchToTest, onSw
           </select>
         </label>
       </div>
+      <RemindSwitch test={user.isTestAccount} />
       <div className="card group">
         <Link className="kv" to="/plugins" state={{ from: '/settings' }}><span>
           {t('pluginsTitle')}
diff --git a/web/src/reminders/RemindHere.tsx b/web/src/reminders/RemindHere.tsx
new file mode 100644
index 0000000..6d84e6f
--- /dev/null
+++ b/web/src/reminders/RemindHere.tsx
@@ -0,0 +1,21 @@
+import { useState } from 'react';
+import { t } from '../i18n';
+import { setRemind, useRemind } from './useRemind';
+
+// 设置页的一组：在这台电脑上提醒我。手机浏览器里、不能弹通知的浏览器里没有
+export function RemindSwitch({ test }: { test: boolean }) {
+  const state = useRemind();
+  const [refused, setRefused] = useState(false); // 刚才想开，浏览器没让
+  if (state === 'no') return null;
+  const blocked = state === 'blocked' || (state === 'off' && refused), on = state === 'on' || state === 'blocked';
+  return (
+    <div className="card group">
+      {test ? <div className="kv weak">{t('pluginReminderTestAccount')}</div> : (
+        <label className="kv">
+          <span>{t('remindHere')}<span className={blocked ? 'warn hint' : 'weak hint'} role="status">{t(blocked ? 'remindHereBlocked' : 'remindHereHint')}</span></span>
+          <input type="checkbox" role="switch" className="switch" checked={on} onChange={(e) => void setRemind(e.target.checked).then((ok) => setRefused(!ok))} />
+        </label>
+      )}
+    </div>
+  );
+}
diff --git a/web/src/reminders/Reminders.tsx b/web/src/reminders/Reminders.tsx
new file mode 100644
index 0000000..2153dfd
--- /dev/null
+++ b/web/src/reminders/Reminders.tsx
@@ -0,0 +1,33 @@
+import { useEffect, useRef } from 'react';
+import { useNavigate } from 'react-router-dom';
+import { onChanged, testMode } from '../api';
+import { useChat } from '../chat/store';
+import { useChanged, useComeback } from '../comeback';
+import { ringBells } from './bell';
+import { useRemind } from './useRemind';
+
+// 登录以后一直在，什么都不画。打开了「在这台电脑上提醒我」就按点弹通知，测试账户里不弹
+export function Reminders() {
+  const working = useRemind() === 'on' && !testMode.on();
+  const navigate = useNavigate();
+  const go = useRef(navigate);
+  useEffect(() => { go.current = navigate; });
+  const bells = useRef<ReturnType<typeof ringBells> | null>(null);
+  useEffect(() => {
+    if (!working) return;
+    const mine = bells.current = ringBells((path) => void go.current(path));
+    return () => {
+      bells.current = null;
+      mine.stop();
+    };
+  }, [working]);
+  // 任务、插件可能变了：说完一句、人回来，在页面上打勾、删除、改插件
+  const reload = () => bells.current?.reload();
+  useChanged(useChat().replies, reload);
+  useComeback(reload);
+  useEffect(() => {
+    onChanged(reload);
+    return () => onChanged(() => {});
+  }, []);
+  return null;
+}
diff --git a/web/src/reminders/useRemind.ts b/web/src/reminders/useRemind.ts
new file mode 100644
index 0000000..8daff51
--- /dev/null
+++ b/web/src/reminders/useRemind.ts
@@ -0,0 +1,29 @@
+import { useEffect, useSyncExternalStore } from 'react';
+import { allowed, canRemind, isOn, onPermission, turnOff, turnOn } from './notify';
+
+// 开关和通知权限现在是什么样。几处一起用：设置页、新建插件、插件详情页、响铃的那个
+// 这里不能提醒；关着，浏览器还没让弹；关着，点一下就能开；开着；开着，可是浏览器不让弹
+type State = 'no' | 'off' | 'ready' | 'on' | 'blocked';
+const look = (): State => (!canRemind() ? 'no' : isOn() ? (allowed() ? 'on' : 'blocked') : allowed() ? 'ready' : 'off');
+
+const listeners = new Set<() => void>();
+const tell = () => listeners.forEach((f) => f());
+const listen = (f: () => void) => {
+  listeners.add(f);
+  window.addEventListener('storage', f); // 别的标签页里开了、关了
+  return () => {
+    listeners.delete(f);
+    window.removeEventListener('storage', f);
+  };
+};
+
+export function useRemind(): State {
+  useEffect(() => onPermission(tell), []);
+  return useSyncExternalStore(listen, look);
+}
+// 返回按想要的开了、关了没有
+export async function setRemind(on: boolean): Promise<boolean> {
+  const ok = on ? await turnOn() : (turnOff(), true);
+  tell();
+  return ok;
+}
```

- [ ] **步骤 4：全部通过**

运行（三条可以同时跑）：`cd web && ./node_modules/.bin/vitest run`、`./node_modules/.bin/tsc -b --noEmit`、`./node_modules/.bin/oxlint`

预期：1001 条通过；类型检查和 lint 没有任何输出。

- [ ] **步骤 5：勾上 `tasks.md` 的对应项，提交**

```bash
git commit -m "设置里能打开「在这台电脑上提醒我」：网页开着时到点弹通知，点一下打开那条任务或者插件的提问页"
```

### Task 4：几处说明按这台电脑开没开来写（tasks.md 2.2）

**文件：**
- 修改：`web/src/builder/remind.tsx`
- 修改：`web/src/buildersteps.test.tsx`
- 修改：`web/src/i18n.ts`
- 修改：`web/src/pages/PluginDetail.tsx`
- 修改：`web/src/reminders.test.tsx`
- 修改：`web/src/reminders/RemindHere.tsx`

**接口：**
- 用到：Task 3 的 `useRemind`。
- 产出：`<RingsHere />`。

- [ ] **步骤 1：放测试**

```diff
diff --git a/web/src/buildersteps.test.tsx b/web/src/buildersteps.test.tsx
index d62490f..922e1b3 100644
--- a/web/src/buildersteps.test.tsx
+++ b/web/src/buildersteps.test.tsx
@@ -50,7 +50,7 @@ const answerAt = (at: string, reply: () => Response | Promise<Response>) => { se
 const full = () => Array.from({ length: 20 }, (_, i) => plugin(`u-${i}`));
 const FULL = '最多建 20 个插件，先删掉一个再来';
 const TRY = '/api/plugins/mine/try', SAVE = '/api/plugins/mine', PREVIEW = '/api/plugins/mine/preview';
-const PHONE = '到点是手机上的 App 响，网页不响。保存以后，手机下次打开 App 就排上';
+const PHONE = /到点手机上的 App 会响。保存以后，手机下次打开 App 就排上/;
 const CAUTION = '有些手机的省电设置会拦掉提醒，漏了会出事的别靠它，比如吃药';
 
 describe('第一步选用途', () => {
@@ -461,7 +461,7 @@ describe('记东西：第 5 步，要不要到点提醒', () => {
     await next();
     expect(preview().remind).toBeUndefined();
   });
-  it('Scenario 给体重开提醒：每天 21:00 和问话都填好，下面画出通知，写明网页不响', async () => {
+  it('Scenario 给体重开提醒：每天 21:00 和问话都填好，下面画出通知，写明手机响', async () => {
     await turnedOn();
     expect(times()).toEqual(['21:00']);
     expect(field('到时候说').value).toBe('今天体重多少？');
@@ -481,7 +481,7 @@ describe('记东西：第 5 步，要不要到点提醒', () => {
     expect(sent('POST', SAVE)).toHaveLength(1);
     expect(ask).not.toHaveBeenCalled();
   });
-  it('例子自带提醒的打开时就开着：下班三问 17:30，写明网页不响', async () => {
+  it('例子自带提醒的打开时就开着：下班三问 17:30，写明手机响', async () => {
     await at5('下班三问');
     expect(toggle().checked).toBe(true);
     expect(times()).toEqual(['17:30']);
@@ -603,7 +603,7 @@ describe('记东西：第 5 步，要不要到点提醒', () => {
     inTest();
     await turnedOn();
     expect(screen.getByText('测试账户不发通知')).toBeTruthy();
-    expect(text()).not.toContain(PHONE);
+    expect(text()).not.toMatch(PHONE);
   });
   it('编辑早就建好的体重插件：打开提醒，问话也填好', async () => {
     const weightExample = (builderJson.zh.purposes as { examples: { id: string; draft: Record<string, unknown> }[] }[])[0].examples.find((e) => e.id === 'weight')!;
@@ -881,7 +881,7 @@ describe('到点叫我', () => {
     await click(choice('起来走走'));
     expect(field('到时候说').value).toBe('该动一动了');
   });
-  it('选时间那一步写明网页不响，照样能保存', async () => {
+  it('选时间那一步写明手机响，照样能保存', async () => {
     await start(REMIND);
     await next();
     expect(screen.getByText(PHONE)).toBeTruthy();
@@ -893,7 +893,7 @@ describe('到点叫我', () => {
     await start(REMIND);
     await next();
     expect(screen.getByText('测试账户不发通知')).toBeTruthy();
-    expect(text()).not.toContain(PHONE);
+    expect(text()).not.toMatch(PHONE);
   });
 });
 
diff --git a/web/src/reminders.test.tsx b/web/src/reminders.test.tsx
index 65854d8..aa29049 100644
--- a/web/src/reminders.test.tsx
+++ b/web/src/reminders.test.tsx
@@ -1,6 +1,6 @@
 import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
-import { act, fireEvent, screen, within } from '@testing-library/react';
-import { browserBack, button, click, json, open, path, plugin, sent, server, setUp, tearDown, title } from './builder/testPage';
+import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
+import { browserBack, button, click, json, open, path, plugin, sent, server, setUp, tearDown, text, title } from './builder/testPage';
 import { setLang } from './i18n';
 import { desk, fakeDesk, noDesk, titles } from './reminders/testNotify';
 import { testMode } from './api';
@@ -267,3 +267,56 @@ describe('开着的时候', () => {
     expect(loads()).toBe(before + 1);
   });
 });
+
+describe('新建插件设提醒的那一步、插件详情页，按这台电脑开没开来写', () => {
+  const PHONE = '到点手机上的 App 会响。保存以后，手机下次打开 App 就排上', HERE = '网页开着时，这台电脑也响', OFF = '这台电脑没有打开提醒';
+  const toRemind = async () => {
+    await show('/plugins', '/plugins/new');
+    await press(button(/到点叫我/));
+    await press(button('下一步'));
+  };
+  it('Scenario 这台电脑也会响：打开过的写明也响，不问能不能发通知', async () => {
+    fakeDesk();
+    localStorage.setItem('remindHere', '1');
+    await toRemind();
+    expect([has(PHONE), has(HERE), has(OFF), desk.asked]).toEqual([true, true, false, 0]);
+  });
+  it('没打开的写明不响，可以去设置；填过的先问要不要离开', async () => {
+    await toRemind();
+    expect([has(PHONE), has(HERE), has(OFF), desk.asked]).toEqual([true, false, true, 0]);
+    fireEvent.change(document.querySelector('input[type=time]')!, { target: { value: '11:00' } });
+    await press(screen.getByRole('link', { name: '去设置' }));
+    expect(screen.getByRole('dialog').textContent).toContain('还没保存，要离开吗？');
+    await press(within(screen.getByRole('dialog')).getByRole('button', { name: '离开' }));
+    expect(path()).toBe('/settings');
+  });
+  it('手机浏览器里只说手机响', async () => {
+    fakeDesk({ touch: true });
+    await toRemind();
+    expect([has(PHONE), has(HERE), has(OFF)]).toEqual([true, false, false]);
+  });
+  it('详情页：设了提醒的才写', async () => {
+    await show('/plugins', '/plugins/u-1');
+    expect([has(OFF), text().includes('网页不响')]).toEqual([true, false]);
+    await press(screen.getByRole('link', { name: '去设置' }));
+    expect(path()).toBe('/settings');
+  });
+  it('详情页：没设提醒的、还没装的、测试账户里不写', async () => {
+    server.shelf = [plugin('u-1'), plugin('u-2', { reminder, installed: false })];
+    await show('/plugins', '/plugins/u-1');
+    expect(has(OFF)).toBe(false);
+    tearDown();
+    setUp();
+    server.shelf = [plugin('u-2', { reminder, installed: false })];
+    await show('/plugins', '/plugins/u-2');
+    expect(has(OFF)).toBe(false);
+  });
+  it('测试账户里只说不发通知，不写这台电脑响不响', async () => {
+    inTest();
+    await show('/plugins', '/plugins/u-1');
+    expect([title(), has(OFF)]).toEqual(['体重记录', false]);
+    cleanup();
+    await toRemind();
+    expect([has('测试账户不发通知'), has(PHONE), has(OFF)]).toEqual([true, false, false]);
+  });
+});
```

- [ ] **步骤 2：看着它失败**

运行：`cd web && ./node_modules/.bin/vitest run src/reminders.test.tsx src/buildersteps.test.tsx`

预期：7 条失败，都因为还没有这个功能：

- Scenario 给体重开提醒：每天 21:00 和问话都填好，下面画出通知，写明手机响
- Scenario 这台电脑也会响：打开过的写明也响，不问能不能发通知
- 例子自带提醒的打开时就开着：下班三问 17:30，写明手机响
- 手机浏览器里只说手机响
- 没打开的写明不响，可以去设置；填过的先问要不要离开
- 详情页：设了提醒的才写
- 选时间那一步写明手机响，照样能保存

- [ ] **步骤 3：放实现**

```diff
diff --git a/web/src/builder/remind.tsx b/web/src/builder/remind.tsx
index 129ee8e..eb0dd65 100644
--- a/web/src/builder/remind.tsx
+++ b/web/src/builder/remind.tsx
@@ -2,6 +2,7 @@ import { ReactNode, useState } from 'react';
 import { testMode } from '../api';
 import { t } from '../i18n';
 import { PluginIcon } from '../plugins/PluginIcon';
+import { RingsHere } from '../reminders/RemindHere';
 import { Basics, WithExamples } from './basics';
 import { Chips, Input, Label, Note, Remove, Toggle } from './controls';
 import { Draft } from './draft';
@@ -10,9 +11,9 @@ import { addTime, EVERY_DAY, inOrder, remindDays, toggleDay, turnRemind, WORKDAY
 import { current } from './state';
 import { Builder } from './useBuilder';
 
-// 到点提醒：几点、哪几天、说什么、通知的样子。只在手机上响，不申请浏览器的通知权限
+// 到点提醒：几点、哪几天、说什么、通知的样子。这里不申请浏览器的通知权限，要在设置页打开
 
-const PhoneOnly = () => <div className="notice">{t(testMode.on() ? 'pluginReminderTestAccount' : 'pluginBuilderRemindOnPhone')}</div>;
+const WhoRings = () => <div className="notice">{t(testMode.on() ? 'pluginReminderTestAccount' : 'pluginBuilderRemindOnPhone')} <RingsHere /></div>;
 const Switch = ({ b, text }: { b: Builder; text: string }) => {
   const on = current(b.state).draft.remindOn;
   return (
@@ -91,16 +92,16 @@ export const LogRemind = ({ b }: { b: Builder }) => (
   <>
     <h3>{t('pluginBuilderRemindTitle')}</h3>
     <Switch b={b} text={t('pluginBuilderRemindSave')} />
-    {current(b.state).draft.remindOn ? <><PhoneOnly /><Times b={b} /><Days b={b} /><What b={b} /><Preview b={b} /></> : <Note>{t('pluginBuilderRemindLater')}</Note>}
+    {current(b.state).draft.remindOn ? <><WhoRings /><Times b={b} /><Days b={b} /><What b={b} /><Preview b={b} /></> : <Note>{t('pluginBuilderRemindLater')}</Note>}
   </>
 );
 // 到点叫我第 2、3 步
 export const RemindSetup = ({ b }: { b: Builder }) => <WithExamples b={b}><Basics b={b} /><What b={b} /></WithExamples>;
-export const RemindTime = ({ b }: { b: Builder }) => <><h3>{t('pluginBuilderRemindTimeTitle')}</h3><PhoneOnly /><Times b={b} /><Days b={b} /><Preview b={b} /></>;
+export const RemindTime = ({ b }: { b: Builder }) => <><h3>{t('pluginBuilderRemindTimeTitle')}</h3><WhoRings /><Times b={b} /><Days b={b} /><Preview b={b} /></>;
 // 更多设置里的，样子到最后一步看
 export const MoreRemind = ({ b }: { b: Builder }): ReactNode => (
   <>
     <Switch b={b} text={t('pluginBuilderRemindMe')} />
-    {current(b.state).draft.remindOn && <><PhoneOnly /><Times b={b} /><Days b={b} /><What b={b} /><Note>{t('pluginBuilderRemindCaution')}</Note></>}
+    {current(b.state).draft.remindOn && <><WhoRings /><Times b={b} /><Days b={b} /><What b={b} /><Note>{t('pluginBuilderRemindCaution')}</Note></>}
   </>
 );
diff --git a/web/src/i18n.ts b/web/src/i18n.ts
index 9347281..bf918e0 100644
--- a/web/src/i18n.ts
+++ b/web/src/i18n.ts
@@ -83,9 +83,10 @@ const zh = {
   voiceStart: '语音输入', voiceFinish: '说完了', voiceAsking: '正在打开麦克风…', voiceRecording: '正在录音 {seconds} 秒', voiceRecordingNow: '正在录音',
   voiceNotAllowed: '需要麦克风权限才能语音输入，请在浏览器里允许', voiceNoMic: '没有找到麦克风，接上后再试',
   readAloud: '朗读', readNoVoice: '这台设备没有能在本机朗读的声音',
-  pluginBuilderRemindOnPhone: '到点是手机上的 App 响，网页不响。保存以后，手机下次打开 App 就排上',
+  pluginBuilderRemindOnPhone: '到点手机上的 App 会响。保存以后，手机下次打开 App 就排上',
   remindHere: '在这台电脑上提醒我', remindHereHint: '任务开始、插件到点时弹通知。网页开着才响，手机照常响',
   remindHereBlocked: '浏览器没让弹通知，现在不会响。点地址栏左边的图标，把通知改成允许',
+  remindHereOn: '网页开着时，这台电脑也响。', remindHereOff: '这台电脑没有打开提醒。', remindHereGo: '去设置',
   pluginBuilderOpenOnWeb: '点主页右上角的"插件"，再点"{name}"', leaveTitle: '还没保存，要离开吗？', leaveBody: '离开以后，填过的内容不会留着。', leaveStay: '留下', leaveGo: '离开',
   pluginStopsLater: '手机下次打开 App 以后才不再响', deleteExpired: '登录已失效，账户还没有注销。重新登录后再注销一次。', goToLogin: '去登录',
 };
@@ -189,9 +190,10 @@ const en: Record<Key, string> = {
   voiceStart: 'Voice input', voiceFinish: 'Finish speaking', voiceAsking: 'Turning on the microphone…', voiceRecording: 'Recording {seconds}s', voiceRecordingNow: 'Recording',
   voiceNotAllowed: 'Microphone access is required for voice input. Please allow it in your browser.', voiceNoMic: 'No microphone found. Connect one and try again.',
   readAloud: 'Read aloud', readNoVoice: 'This device has no voice that can read aloud offline',
-  pluginBuilderRemindOnPhone: "The app on your phone rings at that time; the web doesn't. After you save, it's set the next time you open the app",
+  pluginBuilderRemindOnPhone: "The app on your phone rings at that time. After you save, it's set the next time you open the app.",
   remindHere: 'Remind me on this computer', remindHereHint: 'Shows a notification when a task starts or a plugin asks. Only while this site is open; your phone still rings',
   remindHereBlocked: "Your browser isn't allowing notifications, so nothing will show. Click the icon to the left of the address and allow notifications",
+  remindHereOn: 'This computer rings too while the site is open.', remindHereOff: "Reminders aren't turned on for this computer.", remindHereGo: 'Settings',
   pluginBuilderOpenOnWeb: 'Tap "Plugins" at the top right of the home page, then "{name}"', leaveTitle: 'Leave without saving?', leaveBody: "What you've filled in won't be kept.", leaveStay: 'Stay', leaveGo: 'Leave',
   pluginStopsLater: 'Your phone stops reminding you the next time you open the app',
   deleteExpired: 'Your login has expired and your account has not been deleted. Log in again, then delete it.', goToLogin: 'Log in',
diff --git a/web/src/pages/PluginDetail.tsx b/web/src/pages/PluginDetail.tsx
index be2c288..91c4119 100644
--- a/web/src/pages/PluginDetail.tsx
+++ b/web/src/pages/PluginDetail.tsx
@@ -9,6 +9,7 @@ import { leave } from '../plugins/leave';
 import { PluginIcon, PluginStatus, PluginTags } from '../plugins/PluginIcon';
 import { PluginDetail as Info } from '../plugins/types';
 import { isUrl } from '../plugins/url';
+import { RingsHere } from '../reminders/RemindHere';
 import { useAction } from '../plugins/useAction';
 import { useConnectResult } from '../plugins/useConnectResult';
 import { PageHeader } from './PageHeader';
@@ -113,6 +114,7 @@ function Detail({ id }: { id: string }) {
             <p>{plugin.dataLocation}</p>
             <h3>{t('pluginWillDo')}</h3>
             <ul>{plugin.willDo.map((x, i) => <li key={i}>{x}</li>)}</ul>
+            {plugin.installed && plugin.reminder && <p className="weak"><RingsHere /></p>}
             <h3>{t('pluginCannotDo')}</h3>
             <ul>{plugin.cannotDo.map((x, i) => <li key={i}>{x}</li>)}</ul>
             <div className="ops">
diff --git a/web/src/reminders/RemindHere.tsx b/web/src/reminders/RemindHere.tsx
index 6d84e6f..da82b48 100644
--- a/web/src/reminders/RemindHere.tsx
+++ b/web/src/reminders/RemindHere.tsx
@@ -1,4 +1,6 @@
-import { useState } from 'react';
+import { ReactNode, useState } from 'react';
+import { Link } from 'react-router-dom';
+import { testMode } from '../api';
 import { t } from '../i18n';
 import { setRemind, useRemind } from './useRemind';
 
@@ -19,3 +21,11 @@ export function RemindSwitch({ test }: { test: boolean }) {
     </div>
   );
 }
+
+// 设了提醒的插件：这台电脑响不响。手机浏览器里、测试账户里不写
+export function RingsHere(): ReactNode {
+  const state = useRemind();
+  if (state === 'no' || testMode.on()) return null;
+  if (state === 'on') return t('remindHereOn');
+  return <>{t('remindHereOff')} <Link to="/settings">{t('remindHereGo')}</Link></>;
+}
```

- [ ] **步骤 4：全部通过**

运行（三条可以同时跑）：`cd web && ./node_modules/.bin/vitest run`、`./node_modules/.bin/tsc -b --noEmit`、`./node_modules/.bin/oxlint`

预期：1007 条通过；类型检查和 lint 没有任何输出。

- [ ] **步骤 5：勾上 `tasks.md` 的对应项，提交**

```bash
git commit -m "新建插件设提醒的那一步、插件详情页写明这台电脑响不响"
```

### Task 5：文档（tasks.md 4.1）

**文件：**
- 修改：`README.md`
- 修改：`docs/architecture.md`
- 修改：`openspec/arch.md`
- 修改：`openspec/design.md`
- 修改：`openspec/prd.md`

- [ ] **步骤 1：改文档**

```diff
diff --git a/README.md b/README.md
index eb42e64..23877a5 100644
--- a/README.md
+++ b/README.md
@@ -6,7 +6,7 @@
 
 ## 网页版
 
-电脑上可以用浏览器打开 <https://mysecretary.curryxu.com>，和 App 用同一套账号（账号、登录页和用户协议在 <https://curryxu.com>，代码在 curryxu 仓库）。目前支持聊天、日历和任务详情（勾选完成、删除日级任务）、按月复盘、设置和新手引导、意见反馈、关于、注销账号、复制、使用插件（安装卸载、连接账号、插件页、聊天里的插件卡片和每日卡片、新建和修改自己的插件）；头像选择和 App 同步。也能语音输入（点一下开始、再点一下结束）和朗读回复。充值和写入系统日历还没有；到点提醒能在网页上设，到点是手机响。
+电脑上可以用浏览器打开 <https://mysecretary.curryxu.com>，和 App 用同一套账号（账号、登录页和用户协议在 <https://curryxu.com>，代码在 curryxu 仓库）。目前支持聊天、日历和任务详情（勾选完成、删除日级任务）、按月复盘、设置和新手引导、意见反馈、关于、注销账号、复制、使用插件（安装卸载、连接账号、插件页、聊天里的插件卡片和每日卡片、新建和修改自己的插件）；头像选择和 App 同步。也能语音输入（点一下开始、再点一下结束）和朗读回复。电脑上开着网页时能到点弹通知（任务开始、插件到点），默认关，在设置里打开；关了网页就不响，手机照常响。充值还没有，写入系统日历只有手机能做。
 
 ## 下载安装（Android）
 
@@ -47,7 +47,7 @@
 - 官方插件目录：可查看插件详情（数据存在哪、它会做什么、它碰不到什么），安装或卸载；卸载时插件为你保存的数据会被删除。
 - 每日AI新闻：装了之后每天第一次打开聊天页会收到一张"今日 AI 新闻"卡片；在聊天里问"今天有什么 AI 新闻"同样触发；按输出 token 扣点，通常约 1 点。
 - 自己建插件（白名单用户）：先选想让它做什么——记东西回头看、每天给我一条、帮我写东西、先存着回头再安排、到点叫我，再改几处就能用；记过的数字和打卡自动画成图。
-- 插件到点提醒：给自己建的插件设几点、哪几天、说什么（比如每天 21:00 "今天体重多少？"），到点手机弹一条通知（需要通知权限），点开回一句"62.4"就记好（和平常聊天一样按回复扣点）。由手机自己发，几天没打开 App 也照样响（Android 还没在真机上试过）；有些手机的省电设置会拦掉，不能漏的事别靠它。网页版不响。
+- 插件到点提醒：给自己建的插件设几点、哪几天、说什么（比如每天 21:00 "今天体重多少？"），到点手机弹一条通知（需要通知权限），点开回一句"62.4"就记好（和平常聊天一样按回复扣点）。由手机自己发，几天没打开 App 也照样响（Android 还没在真机上试过）；有些手机的省电设置会拦掉，不能漏的事别靠它。电脑上开着网页时也能响，见上面「网页版」。
 - 聊天页左上角插件抽屉：列出已安装的插件，快速打开插件页；"我的"页也可以查看和卸载已安装的插件。
 
 **账号与计费**
diff --git a/docs/architecture.md b/docs/architecture.md
index 92378a8..8c92050 100644
--- a/docs/architecture.md
+++ b/docs/architecture.md
@@ -180,7 +180,7 @@ frontend/lib/
 
 ### 网页版（`web/`）
 
-React 单页应用，和 App 调同一套 `/api` 接口，目前有聊天、日历、任务详情、按月复盘（`/review`）、设置、新手引导、意见反馈、关于、注销账号、复制、测试账户、语音输入和朗读（`src/voice/`）和插件（列表 `/plugins`、详情 `/plugins/<编号>`、插件页 `/plugin/<编号>`、聊天里的插件卡片和每日卡片、新建 `/plugins/new` 和编辑 `/plugins/<编号>/edit`；页面在 `src/pages/`，积木和卡片在 `src/plugins/`，新建和编辑的步骤、检查、代填在 `src/builder/`，照手机搬，用例也照搬，样例和手机读同一份）。聊天用 `fetch` 读 SSE 流；登录用登录服务的 Cookie，脚本读不到令牌。人离开再回来时重取看得到的内容（`src/comeback.ts`）。后端的 `web-static.ts` 提供打包产物并给页面加 CSP（脚本只允许同源）；没有产物时不启用。
+React 单页应用，和 App 调同一套 `/api` 接口，目前有聊天、日历、任务详情、按月复盘（`/review`）、设置、新手引导、意见反馈、关于、注销账号、复制、测试账户、语音输入和朗读（`src/voice/`）、开着网页时的到点提醒（`src/reminders/`，提问页 `/ask/<插件编号>`）和插件（列表 `/plugins`、详情 `/plugins/<编号>`、插件页 `/plugin/<编号>`、聊天里的插件卡片和每日卡片、新建 `/plugins/new` 和编辑 `/plugins/<编号>/edit`；页面在 `src/pages/`，积木和卡片在 `src/plugins/`，新建和编辑的步骤、检查、代填在 `src/builder/`，照手机搬，用例也照搬，样例和手机读同一份）。聊天用 `fetch` 读 SSE 流；登录用登录服务的 Cookie，脚本读不到令牌。人离开再回来时重取看得到的内容（`src/comeback.ts`）。到点提醒只由一个标签页负责（浏览器的 Web Locks）：它每 5 分钟取一次 `/tasks/upcoming` 和 `/plugins`，在单独的线程里看钟（标签页藏在后面时，页面自己的定时会晚将近一分钟），到点再核对一遍才弹。后端的 `web-static.ts` 提供打包产物并给页面加 CSP（脚本只允许同源）；没有产物时不启用。
 
 ## 7. 部署架构（AWS）
 
diff --git a/openspec/arch.md b/openspec/arch.md
index dad54e7..058514f 100644
--- a/openspec/arch.md
+++ b/openspec/arch.md
@@ -69,7 +69,7 @@ README 里的架构图没有画语音转写、错误分诊、GitHub 和新闻桶
 
 ### 网页（`web/src/`）
 
-单页应用：`pages/`（主页、任务详情、设置、引导、反馈、关于、复盘、插件列表、插件详情、插件页、新建和编辑插件）、`chat/`（流式读取、消息合并、问候）、`voice/`（录音、语音连接、朗读）、`calendar/`、`plugins/`（页面积木、聊天里的插件卡片、每日卡片、账号授权的跳转和返回）、`builder/`（新建和编辑插件的步骤、检查、代填）、`api.ts`（请求和令牌刷新）、`i18n.ts`（中英文字典）。接口用相对路径 `/api`，和手机端用同一套接口。
+单页应用：`pages/`（主页、任务详情、设置、引导、反馈、关于、复盘、插件列表、插件详情、插件页、新建和编辑插件、插件的提问页）、`chat/`（流式读取、消息合并、问候）、`voice/`（录音、语音连接、朗读）、`calendar/`、`plugins/`（页面积木、聊天里的插件卡片、每日卡片、账号授权的跳转和返回）、`builder/`（新建和编辑插件的步骤、检查、代填）、`reminders/`（电脑上的到点提醒：什么时候响、定时、弹通知、开关）、`api.ts`（请求和令牌刷新）、`i18n.ts`（中英文字典）。接口用相对路径 `/api`，和手机端用同一套接口。
 
 后端的 `web-static.ts`（由 `app.setup.ts` 调用）提供网页文件：`/assets/*` 按文件返回并长期缓存，其余不在 `/api`、不是 `/health` 的 GET 和 HEAD 返回 `index.html`（带 CSP）；没有网页产物时整段跳过。
 
@@ -94,7 +94,7 @@ README 里的架构图没有画语音转写、错误分诊、GitHub 和新闻桶
 
 | 决策 | 事实 | 理由（原文，出处） |
 |---|---|---|
-| 提醒和日历同步都在客户端，不做服务端推送 | 前端只依赖本地通知；`notification/task-reminder` | 「服务端推送（FCM、厂商通道）：能解决「过期通知」，但与「不做任何推送」的产品立场冲突，国内手机也没有统一通道，还要后端存设备令牌。」（`changes/archive/2026-12-16-add-task-notifications/design.md`） |
+| 提醒和日历同步都在客户端，不做服务端推送；网页只在开着时响 | 前端只依赖本地通知，网页用浏览器自己的通知（`web/src/reminders/`）；`notification/task-reminder`、`web/reminders` | 「服务端推送（FCM、厂商通道）：能解决「过期通知」，但与「不做任何推送」的产品立场冲突，国内手机也没有统一通道，还要后端存设备令牌。」（`changes/archive/2026-12-16-add-task-notifications/design.md`） |
 | 插件提醒交给手机系统每天、每周重复；每次取回插件列表就对齐一遍，打开 App 后的第一次全部重设，同一次打开里设过又没变的不再设 | `frontend/lib/services/task_reminder/task_reminder_scheduler.dart` 的 `syncPlugins`；和任务通知靠通知带的内容（`plugin:<编号>`）分清，各清各的 | 放弃和任务一样排未来 7 天：「7 天没打开 App 就不响了，而提醒正是给想不起来打开的人用的。」「Android 上 App 被强行停止时（一些手机的省电会这么做），系统会清掉它的全部闹钟，而通知库的记录还写着"排好了"。」（变更 `add-plugin-reminders` 的 design 第 2 条） |
 | 网页由现有后端容器提供，不单独走 S3 和 CloudFront | `backend/src/web-static.ts`、`backend/Dockerfile`；变更 `add-web-app-core` 的 design D2：「放弃 S3 + CloudFront：要改 DNS 和证书，登录限流依赖的「只有 ALB 一跳」也得改。」 |
 | 付款只信验签通知或服务端查单，订单只入账一次 | `billing/alipay/alipay-orders.service.ts`；`billing/alipay-app-pay` | 「条件更新让两个并发调用（通知 + 查单，或发版时的两个任务）只有一个拿到行，所以只入账一次，不需要进程内锁。」（`changes/archive/2026-12-02-add-alipay-app-pay/design.md` D4） |
diff --git a/openspec/design.md b/openspec/design.md
index 919953f..c3afe14 100644
--- a/openspec/design.md
+++ b/openspec/design.md
@@ -130,10 +130,11 @@
 - **测试模式**：登录后的页面顶部有常驻横条，带「切回我的账户」（`web/src/TestBanner.tsx`）。
 - **复制**：消息、插件卡片、插件页的文字和提示条、任务备注旁有复制按钮（`web/src/copy.tsx`）；标明能复制的文字下方一直显示「复制」。
 - **插件**：入口是主页顶栏和设置页的「插件」。`/plugins` 是列表，分「已安装」和「还没安装」，已安装的点开进插件页、「管理」进详情；`/plugins/<编号>` 是详情，装卸、连接和断开账号、删除自建插件，操作按钮在「数据存在哪」「它会」「它碰不到」之后；`/plugin/<编号>` 是插件页，没安装时转到详情页（`web/src/pages/`）。授权在当前标签页打开第三方页面。
-- **新建、编辑自己的插件**：`canCreate` 为真时，列表右上角有「新建插件」（`/plugins/new`），自己建的详情里有「编辑」（`/plugins/<编号>/edit`），点「需要修改」的也进编辑，右上角能删。步骤、每一步的检查、代填和文字照手机搬（`web/src/builder/`，见第 5 节）；网页自己的：浏览器的后退等于「上一步」，改过没保存的离开前先问，没保存的留在这个标签页里（`sessionStorage` 的 `pluginDraft:<用户编号>:<插件编号或 new>`），刷新、去登录再回来接着填；提醒写明是手机响、网页不响。
+- **新建、编辑自己的插件**：`canCreate` 为真时，列表右上角有「新建插件」（`/plugins/new`），自己建的详情里有「编辑」（`/plugins/<编号>/edit`），点「需要修改」的也进编辑，右上角能删。步骤、每一步的检查、代填和文字照手机搬（`web/src/builder/`，见第 5 节）；网页自己的：浏览器的后退等于「上一步」，改过没保存的离开前先问，没保存的留在这个标签页里（`sessionStorage` 的 `pluginDraft:<用户编号>:<插件编号或 new>`），刷新、去登录再回来接着填；设提醒的那一步写明手机会响，再写这台电脑响不响，没打开的带「去设置」。
 - **插件卡片**：聊天气泡里显示插件名、内容和「打开插件」，和插件页用同一套积木组件（`web/src/plugins/PluginCard.tsx`、`Blocks.tsx`）。
 - **每日卡片**：打开主页时在问候之后显示，每个浏览器每个账户每天一次，记在 `localStorage` 的 `dailyCards:<用户编号>`（`web/src/plugins/daily.ts`）。
 - **语音**：输入框左边是麦克风，点一下开始、再点一下结束，不用按住；录音时上方一行是秒数和「取消」，麦克风变成实心的「说完了」，输入框只读、文字实时出现，「发送」不可用；说完留在框里改好再发。用不了时在原来「内容太长」的位置说明原因（`web/src/voice/`、`chat/Composer.tsx`）。聊天上方右侧是「朗读」开关，默认关，记在 `localStorage` 的 `readAloud`，和手机的「语音播报」无关；只用设备自带的声音。
+- **到点提醒**：设置页「语言」下面一组是「在这台电脑上提醒我」，默认关，记在 `localStorage` 的 `remindHere`；手机浏览器里、不能弹通知的浏览器里没有这一组，测试账户里换成「测试账户不发通知」；浏览器没让弹时，说明换成 `warning` 字，写去哪里允许。弹的是系统通知：任务只有标题，插件是插件名和那句话。点了在当前标签页打开任务详情，或者提问页 `/ask/:id`：和主页同一段对话，插件在问的那句画在最下面，插件没有了时顶上一条 `subtle` 底的说明（`web/src/reminders/`、`pages/Ask.tsx`）。
 - **任务备注**：`https://` 开头的地址能点，在新标签页打开，到空白或中文标点为止，和手机一样（`web/src/calendar/NotesText.tsx`）。
 
 ## 4. 聊天界面约定
diff --git a/openspec/prd.md b/openspec/prd.md
index 4af17c8..f90fa46 100644
--- a/openspec/prd.md
+++ b/openspec/prd.md
@@ -21,7 +21,7 @@
 1. **任务内容的编辑只走聊天（含页面内嵌的聊天框）。** 任务的创建、修改、删除（除下文说明的例外）、拆解都只走聊天；聊天可以在聊天页进行，也可以在日历页和任务详情页底部的内嵌聊天框里进行，还可以在插件到点提醒的提问页里回答，四处共用同一段对话（`chat/inline-chat`）。页面上可以直接做的只有两件事：勾选日级任务的完成状态、删除日级任务（删除记入撤销历史，可以用「撤销上一次修改」恢复）（`task/hierarchy`）。代码里 `/tasks` 有查询接口、`PATCH :id/completion` 和 `DELETE :id`（`backend/src/tasks/tasks.controller.ts`）。
 2. **秘书说「办好了」，必须真的改了数据。** 回复里声称办好、这一轮却没有成功调用修改任务的工具时，这条回复不会发给用户，系统让模型纠正一次，仍然不行就如实告诉用户任务没有变化，不会只在嘴上答应（`backend/src/chat/claim-guard.ts`；`chat/llm-tools`、`chat/assistant-behavior`）。
 3. **夜间排期只补还没排的日子，不碰用户已经有的安排；唯一的例外是把过期没完成的任务挪到后面。** 已经有夜间排期任务的日子整天不动，补排时避开用户手动任务占用的时间段，同一目标同一天已有子任务就不再补排，这三条是代码里的硬保护，不靠模型自觉（`backend/src/batch-compute/planned-days.ts`、`manual-task-conflict.ts`；`planning/nightly-batch`）。过期没完成的日级任务由代码原地挪到后面的日子，标题加上原日期，只改日期、钟点和标题，并记一次延期，不调用模型（`backend/src/batch-compute/overdue-reschedule.ts`；`planning/nightly-batch`）。
-4. **所有提醒都在手机本地，不做服务端推送。** 日历同步、任务到点通知和插件的到点提醒都由客户端自己完成；前端依赖里只有本地通知，没有任何推送服务（`notification/task-reminder`、`notification/plugin-reminder`、`calendar/sync`）。
+4. **所有提醒都由手机或者开着的网页自己发，不做服务端推送。** 日历同步、任务到点通知和插件的到点提醒都由客户端自己完成；前端依赖里只有本地通知，没有任何推送服务（`notification/task-reminder`、`notification/plugin-reminder`、`calendar/sync`）。网页关掉以后不响，手机照常响（`web/reminders`，变更 `add-web-reminders`）。
 5. **用量按点数计费，钱和点数只在服务端确认后变动。** 价格由服务端定，付款以验签通知或服务端查单为准，每个订单只入账一次（`billing/*`）。
 6. **录音不落盘。** 语音输入的音频只经后端转发给识别服务，不保存（`voice/input`）。
 
@@ -46,7 +46,7 @@
 | `task` | 年、月、周、日四级任务，聊天里编辑，日级任务可勾选完成和直接删除；在复盘页按月看安排和打勾了多少、什么时段最容易做完、延期最多的任务 | `hierarchy`；`monthly-review` 在变更 `add-review-page` 里，归档后移进 `openspec/specs/task/` |
 | `user` | 跟随系统的深浅色外观、中英文语言、个人资料和作息设置、账号注销；长按气泡、插件卡片、文字块，点备注旁的按钮和关于页的联系邮箱，一键复制；测试账户的清空和客户端测试模式 | `appearance`、`language`、`profile-settings`、`copy-text`、`test-account-mode`、`test-account-reset` |
 | `voice` | 手机上按住说话、网页上点一下说话（中英文混说也能识别），回复可语音朗读 | `input`；网页的是 `web/voice`（在变更 `add-web-app-voice` 里，归档后移进来） |
-| `web` | 网页版：用 curryxu.com 的登录、聊天、月历和任务详情、按月复盘、设置和新手引导、反馈、关于、注销账号、复制、测试账户、使用插件；和 App 同一套账号 | `access`、`chat`、`calendar`、`account`、`test-account`；`plugins` 在变更 `add-web-app-plugins` 里，`review` 在 `add-web-review-and-parity` 里，归档后移进 `openspec/specs/web/` |
+| `web` | 网页版：用 curryxu.com 的登录、聊天、月历和任务详情、按月复盘、设置和新手引导、反馈、关于、注销账号、复制、测试账户、使用插件；和 App 同一套账号 | `access`、`chat`、`calendar`、`account`、`test-account`；`plugins` 在变更 `add-web-app-plugins` 里，`review` 在 `add-web-review-and-parity` 里，`reminders` 在 `add-web-reminders` 里，归档后移进 `openspec/specs/web/` |
 
 规格路径都是 `openspec/specs/<领域>/<名称>/spec.md`。
 
@@ -68,13 +68,13 @@
 | 官方安装包 | 有（GitHub Releases） | 无，作者用 Xcode 直接装机 | 不需要安装，浏览器打开 |
 | 登录注册、找回密码、协议确认、聊天、日历、任务详情 | 有 | 代码相同 | 有（账号页面和协议在 curryxu.com） |
 | 按月复盘 | 有 | 代码相同 | 有 |
-| 设置、新手引导、反馈、关于、注销账号、测试账户 | 有 | 代码相同 | 有（引导只有问候时间、睡眠和工作时段两步，设置里没有日历权限和任务提醒） |
+| 设置、新手引导、反馈、关于、注销账号、测试账户 | 有 | 代码相同 | 有（引导只有问候时间、睡眠和工作时段两步，设置里没有日历权限，任务提醒换成「在这台电脑上提醒我」） |
 | 复制消息、插件卡片和任务备注 | 有 | 代码相同 | 有 |
 | 语音输入与朗读 | 有 | 代码相同 | 有：点一下开始说、再点一下结束；朗读默认关，只记在这个浏览器里 |
-| 插件 | 有 | 代码相同 | 能用：列表、详情和装卸、账号连接、插件页、聊天卡片和每日卡片、新建和修改自建插件（设好的提醒在手机上响，网页不响） |
+| 插件 | 有 | 代码相同 | 能用：列表、详情和装卸、账号连接、插件页、聊天卡片和每日卡片、新建和修改自建插件 |
 | 同步系统日历 | 有 | 有（iOS 用 EventKit，需要用户授予完整访问，`calendar/sync`） | 无 |
-| 任务到点通知 | 有 | 有（`notification/task-reminder`） | 无 |
-| 插件到点提醒 | 有 | 有（`notification/plugin-reminder`，变更 `add-plugin-reminders`） | 不响；插件页和详情上写着几点「手机提醒你」，回答过的，问和答在聊天记录里看得到 |
+| 任务到点通知 | 有 | 有（`notification/task-reminder`） | 有：电脑上开着网页时弹，默认关，在设置里打开；手机浏览器里没有（`web/reminders`，变更 `add-web-reminders`） |
+| 插件到点提醒 | 有 | 有（`notification/plugin-reminder`，变更 `add-plugin-reminders`） | 同上；点通知打开提问页，回一句就记好，打字、说话都行 |
 | 支付宝充值 | 有 | 入口提示「暂未开放」（`frontend/lib/providers/billing_provider.dart` 只在 Android 上视为支持支付） | 无 |
 | 苹果内购 | 无 | 后端 `POST /billing/iap/verify` 和前端调用封装还在，前端没有引入内购组件，实际用不了 | 无 |
 
```

- [ ] **步骤 2：检查**

运行：`grep -rn "网页不响\|网页版不响\|到点是手机响" openspec/prd.md openspec/design.md openspec/arch.md README.md docs`（预期没有输出）

- [ ] **步骤 3：勾上 `tasks.md` 的 4.1，提交**

```bash
git commit -m "文档：电脑上开着网页时能到点提醒"
```

### Task 6：收尾检查（tasks.md 4.2，主会话做）

- [ ] **步骤 1：** 网页的测试、类型、lint、构建全跑一遍，把通过数写进 `tasks.md`。
- [ ] **步骤 2：** 连本机真实的后端、真 Chrome 走一遍「这份计划验证过什么」里的几件事，逐项写进 `tasks.md`。
- [ ] **步骤 3：** 真 Chrome 里对照 design.md 线框编号 1 到 3、`mockups/ask.html` 编号 4 到 8，浅色和深色、中文和英文、1280 和 390 宽。
