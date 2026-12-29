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
- **命令：** 从仓库根目录开始，`cd web`，`./node_modules/.bin/vitest run`、`./node_modules/.bin/tsc -b --noEmit --force`、`./node_modules/.bin/oxlint`（一条提示都不要有）。不用 `npx`。
- **diff 代码块：** 任务 4、5 基于任务 3 做完以后的提交，按任务顺序应用。每个任务的简报文件里用下面的命令取出第几个 diff，再在仓库根目录应用；对不上时照内容手改：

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
| `web/src/pages/Ask.tsx`（新）、`chat/Chat.tsx`、`Composer.tsx`、`store.tsx`、`App.tsx`、`pageTemplate.ts` | 提问页；聊天里多画一句在问的话，回的第一句带上是哪个插件 | 2 |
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
- **开始以后才加、才改的任务不响**，和手机一样：比如 15:01 说「我三点就开始开会了」。看服务端给的修改时间，手机上说的也认得出。插件没有修改时间：在网页上刚设成几分钟前的不问，在手机上设的可能多问一次。
- **提问页答完就是答完了**：去插件里看一眼再返回、刷新网页，都不再问；下一次提醒照样问。第一版只记在页面自己身上，检查时发现离开就忘。
- **记响过哪几条，不记响到哪一刻。** 第一版记的是「响到哪一刻」，检查时发现：没取到、取得慢、睡了几十秒时，会把该补的丢掉。
- **设置页「使用数据统计」的开关换成滑动开关**，和旁边「在这台电脑上提醒我」一样；原来那个打勾圈是主分支加它的时候还没有滑动样式。
- **打开开关以前错过的不补**；网页关着、3 分钟后才打开的，那条补一次。
- **过了零点的、账户时区和电脑不一样的**，少见情况下电脑可能不响，手机照响，写在 design.md。
- **新建插件填到一半，点了通知、点了「去设置」，先问要不要离开。** 以前这一页没有别的出口，对「去别处」一律不拦。
- **退出登录、注销、切到测试账户时，弹过的通知也收掉**，和手机一样；同一个浏览器里别的秘书标签页也马上停下、去登录页，不然会一直替退出的人弹。
- **开过、后来在浏览器里关掉了通知的**，开关换成警告色，不自己关掉：改回允许就好了，不用再点一次。

## 这份计划验证过什么

下面的代码在仓库外的副本里按任务顺序跑过，仓库里的代码没有动。文中的失败和通过数量都是实际输出。最后网页全部测试 1145 条通过，类型检查、lint、构建通过；网页文件压缩后从 158.1 KB 到 161.5 KB（合进主分支以后量的）。

**真 Chrome 里：** 两个标签页，到点只有一个响，晚 0.01 秒；最后 3 秒在手机上打了勾的没响；点插件的通知到提问页，后退回到原来那页；到点前 4 秒关掉响的那个，另一个准点接着响。标签页藏在后面 7 分钟以后到点，晚 0.07 秒，这 7 分钟里一共取了 3 次数据。1280、390 宽，浅色深色，中英文，没有横向滚动。

**连本机真实的后端走过一遍，全过：** 设置里打开（真的问浏览器要了权限）；网页上说「1 分钟后开会」，到点响；手机接口上建的体重插件，到点问；点通知回 62.4，记进了插件，聊天记录里依次是问的那句、62.4、秘书的回复；过了点才说的任务不弹；装回一个时间刚过的插件，不问；没回就走，记录和点数都没变；插件在手机上删了，提问页说没找到，照样能聊。

**故意改坏 134 处，都抓得到**，比如：不核对就弹、晚了 5 分多钟也补、每个标签页都响、旧的结果盖掉新的、刷新以后又响一遍、过了点才说的也响、测试账户也弹、后台登录过期跳走、填到一半点通知就丢了。

**随机打乱先后跑过 7200 轮**（加、改、打勾、删、睡着、断网、网慢、刷新、开关标签页、开关提醒、拨钟），响了 7.7 万次，其中 5.6 万处一定要响的都响了；没有重复的、提前的、晚了 5 分钟以上还响的。提问页也这样跑过 4800 轮（断网、出错、离开、返回、秘书还在回时取记录、手机上插话、换插件），看了 2.9 万次该不该再问，没有不对的；38 次是晚到的回复排在了别句下面，记录里本来就分不出来。

---

### Task 1：什么时候响（tasks.md 1.1）

已经做完，代码以仓库为准，这里不再重复：`684d82c6`（第一版）、`fa98f798`、`56187d2a`、`7b54c49b`（检查以后改的），在 `web/src/reminders/`、`web/src/api.ts`、`web/src/touchOnly.ts`。改了什么、为什么，见上面「写代码时定下的」和 `design.md` 的 D3、D4。

- 产出：`rings(tasks, plugins, from, to): Ring[]`（`Ring` 是 `{ at, title, body?, path }`）、`nameOf(ring)`；`startClock(): { after(ms), wake(), close() }`；`notify.ts` 的 `isOn`、`onSince`、`canRemind`、`allowed`、`turnOn`、`turnOff`、`onPermission(changed)`、`notify(ring, open)`；`ringBells(open): { reload(plugin?), stop() }`（刚在网页上改了插件的，`plugin` 传 `true`）；`touchOnly()`；`api.ts` 的 `peek(path)`（后台取数据，不打断人）。
- `testNotify.ts` 只有测试用。

### Task 2：在网页上回答插件的提问（tasks.md 3.1）

已经做完，代码以仓库为准：`c872bcd7`（第一版）、`e5cf31bd`、`e3474ad4`、`63986c53`（检查以后改的），在 `web/src/pages/Ask.tsx`、`web/src/chat/`（回过没有在 `answers.ts`）、`web/src/pageTemplate.ts`。改了什么、为什么，见 `design.md` 的 D6。

- 产出：`<Ask user />`，地址 `/ask/<插件编号>`；`Question` 是 `{ visit, pluginId, text, at }`（`visit` 是哪一次点开的，回过没有按它记）；`Chat`、`Messages`、`Composer` 多一个 `question`；`send(content, context?, spoken?, question?, entry?)`（`entry`：在哪个框里说的，只用于使用统计，提问页是 `plugin_ask`，和手机一样）；`useChat().answered`；`pageTemplate` 认得 `/ask/:id`。

### Task 3：接起来：设置页的开关、点了通知去哪里（tasks.md 1.2、2.1）

已经做完，代码以仓库为准：`eb00819e`（第一版）、`10852688`（检查以后改的），在 `web/src/reminders/Reminders.tsx`、`RemindHere.tsx`、`useRemind.ts`、`web/src/App.tsx`、`web/src/pages/PluginBuilder.tsx`、`web/src/api.ts`。改了什么、为什么，见 `design.md` 的 D2、D5。

- 产出：`<Reminders />`（登录以后一直在）；`useRemind()`、`setRemind(on)`；`<RemindSwitch test />`；`api.ts` 的 `onChanged(fn)`（`fn` 收到的是不是插件）；退出登录、注销时写 `localStorage` 的 `signedOut`，别的标签页跟着停。

### Task 4：几处说明按这台电脑开没开来写（tasks.md 2.2）

**文件：**
- 修改：`web/src/App.tsx`
- 修改：`web/src/builder/remind.tsx`
- 修改：`web/src/buildersteps.test.tsx`
- 修改：`web/src/i18n.ts`
- 修改：`web/src/pages/PluginDetail.tsx`
- 修改：`web/src/pages/Settings.tsx`
- 修改：`web/src/reminders.test.tsx`
- 修改：`web/src/reminders/RemindHere.tsx`

**接口：**
- 用到：Task 3 的 `useRemind`。
- 产出：`<RingsHere />`。
- 顺带：任务 3 复查剩下的几处小问题——睡着的标签页醒来才收到「在别处退出了」的，先问一声还有没有登录；登录失效时去登录、浏览器里存不下东西，都走得对（`App.tsx`、`pages/Settings.tsx`）。

- [ ] **步骤 1：放测试**

```diff
diff --git a/web/src/buildersteps.test.tsx b/web/src/buildersteps.test.tsx
index d62490f5..922e1b37 100644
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
index 74777697..c3ce2a7d 100644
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
@@ -156,6 +156,12 @@ describe('设置页的开关', () => {
 });
 
 describe('开着的时候', () => {
+  // 在别的标签页里退出、注销了；ago：多久以前
+  const elsewhere = async (ago = 0) => {
+    const newValue = String(Date.now() - ago);
+    await act(async () => { window.dispatchEvent(new StorageEvent('storage', { key: 'signedOut', newValue })); });
+    await settle();
+  };
   const ringing = async (...at: string[]) => {
     fakeDesk();
     localStorage.setItem('remindHere', '1');
@@ -270,15 +276,48 @@ describe('开着的时候', () => {
     await ringing('/', '/about');
     await until('15:00:06');
     tasks = [...tasks, task('6', '15:20', { title: '退出以后的' })];
+    sessionStorage.setItem('pluginDraft:u1:new', '{}');
     cookie.user = null; // 那一页已经退掉了
-    localStorage.setItem('signedOut', String(Date.now()));
-    await act(async () => { window.dispatchEvent(new StorageEvent('storage', { key: 'signedOut' })); });
-    await settle();
-    expect([desk.shown[0].close.mock.calls.length > 0, gone.length]).toEqual([true, 1]);
+    await elsewhere();
+    expect([desk.shown[0].close.mock.calls.length > 0, gone.length, Object.keys(sessionStorage)]).toEqual([true, 1, []]);
     const before = loads();
     await until('15:30:00');
     expect([titles(), loads()]).toEqual([['开会'], before]);
   });
+  it.each([['同一个人', 'u1', 0], ['换了人', 'u2', 1]])('这个标签页睡着了，期间在别处退出、%s又登录了，醒来才知道：先问一声，不赶去登录页', async (_, who, home) => {
+    await ringing('/', '/feedback');
+    fireEvent.change(screen.getByRole('textbox'), { target: { value: '写到一半' } });
+    cookie.user = who as string;
+    await elsewhere(60_000);
+    expect([gone.length, path() === '/' ? 1 : 0]).toEqual([0, home]);
+    if (!home) expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('写到一半');
+  });
+  it('睡醒才知道退出了、也没有人再登录：停下，去登录页', async () => {
+    await ringing('/', '/about');
+    await until('15:00:06');
+    cookie.user = null;
+    await elsewhere(60_000);
+    expect([desk.shown[0].close.mock.calls.length > 0, gone.length]).toEqual([true, 1]);
+  });
+  it('想注销，可是登录已经失效了、点「去登录」：不告诉别的标签页，没保存的插件还在', async () => {
+    await ringing('/', '/settings');
+    sessionStorage.setItem('pluginDraft:u1:new', '{}');
+    server.answer = (_m, url) => (url.endsWith('/auth/account/delete') ? json({}, 401) : undefined);
+    const inDialog = (name: string) => within(screen.getByRole('dialog')).getByRole('button', { name });
+    await press(button('注销账户'));
+    await press(inDialog('确认注销'));
+    await press(inDialog('去登录'));
+    expect([gone.length, localStorage.getItem('signedOut'), Object.keys(sessionStorage)]).toEqual([1, null, ['pluginDraft:u1:new']]);
+  });
+  it.each([['退出登录', '退出登录', '退出'], ['注销账号', '注销账户', '确认注销']])('浏览器里存不下东西了：%s照样走得成', async (_, row, yes) => {
+    await ringing('/', '/settings');
+    server.answer = (_m, url) => (url.endsWith('/auth/logout') || url.endsWith('/auth/account/delete') ? json({ success: true }) : undefined);
+    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('', 'QuotaExceededError'); });
+    await press(button(row));
+    await press(within(screen.getByRole('dialog')).getByRole('button', { name: yes }));
+    full.mockRestore();
+    expect([gone.length, has('注销失败')]).toEqual([1, false]);
+  });
   it.each<[string, () => Promise<void>]>([
     ['退出登录', async () => { await press(button('退出登录')); await press(within(screen.getByRole('dialog')).getByRole('button', { name: '退出' })); }],
     ['注销账号', async () => { await press(button('注销账户')); await press(within(screen.getByRole('dialog')).getByRole('button', { name: '确认注销' })); }],
@@ -336,3 +375,56 @@ describe('开着的时候', () => {
     expect(titles()).toEqual([]);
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

预期：13 条失败，都因为还没有这个功能：

- Scenario 在另一个标签页里退出登录（或者注销）了：这边也停下，弹过的收掉，去登录页
- Scenario 给体重开提醒：每天 21:00 和问话都填好，下面画出通知，写明手机响
- Scenario 这台电脑也会响：打开过的写明也响，不问能不能发通知
- 例子自带提醒的打开时就开着：下班三问 17:30，写明手机响
- 想注销，可是登录已经失效了、点「去登录」：不告诉别的标签页，没保存的插件还在
- 手机浏览器里只说手机响
- 没打开的写明不响，可以去设置；填过的先问要不要离开
- 浏览器里存不下东西了：注销账号照样走得成
- 浏览器里存不下东西了：退出登录照样走得成
- 详情页：设了提醒的才写
- 这个标签页睡着了，期间在别处退出、同一个人又登录了，醒来才知道：先问一声，不赶去登录页
- 这个标签页睡着了，期间在别处退出、换了人又登录了，醒来才知道：先问一声，不赶去登录页
- 选时间那一步写明手机响，照样能保存

- [ ] **步骤 3：放实现**

```diff
diff --git a/web/src/App.tsx b/web/src/App.tsx
index 3c6f4e5e..bb70e85f 100644
--- a/web/src/App.tsx
+++ b/web/src/App.tsx
@@ -161,7 +161,13 @@ export function App() {
     };
     const onStorage = (e: StorageEvent) => {
       // 在那边退出登录、注销了：这边正在响的也要停，去登录页。登录过期的不算，等人回来再说
-      if (e.key === 'signedOut') return void (userId.current !== null && signedOut());
+      if (e.key === 'signedOut') {
+        if (userId.current === null) return;
+        // 这个标签页睡着时错过的，醒来才收到：这期间可能又登录了，先问一声
+        if (Date.now() - Number(e.newValue) > 5000) return void comeBack();
+        dropDrafts();
+        return signedOut();
+      }
       if (e.key === 'testReset') return void (userId.current !== null && testing.current && reloadData());
       if (e.key === null || e.key === 'testMode') sync();
     };
@@ -191,7 +197,9 @@ export function App() {
 
   // 退出和注销后本机不留任何账号的记录，别的标签页也一起走
   const goodbye = () => {
-    localStorage.setItem('signedOut', String(Date.now()));
+    try {
+      localStorage.setItem('signedOut', String(Date.now()));
+    } catch { /* 浏览器里存不下了：别的标签页要等人回来才知道，这里照样退 */ }
     signedOut();
   };
   const signOut = () => {
@@ -248,7 +256,7 @@ export function App() {
       {frame(<Routes>
         <Route path="/" element={user.needsOnboarding ? <Navigate to="/onboarding" replace /> : <Home user={user} />} />
         <Route path="/settings" element={<Settings user={user} save={saveSettings} onLogout={signOut}
-          onDeleted={deleted}
+          onDeleted={deleted} onExpired={signedOut}
           onSwitchToTest={switchToTest} onSwitchBack={switchBack} onResetTest={resetTest}
           initialNotice={sent ? t('feedbackSent') : data.flash === location.key ? t('resetTestDone') : ''}
           onNoticeShown={() => setSent(false)} />} />
diff --git a/web/src/builder/remind.tsx b/web/src/builder/remind.tsx
index 129ee8e4..eb0dd653 100644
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
index be4140bb..82bd363a 100644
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
index be2c2884..91c41193 100644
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
diff --git a/web/src/pages/Settings.tsx b/web/src/pages/Settings.tsx
index 304b5ae4..1c4c9eb9 100644
--- a/web/src/pages/Settings.tsx
+++ b/web/src/pages/Settings.tsx
@@ -25,6 +25,7 @@ type Props = {
   save: (patch: Patch) => Promise<void>;
   onLogout: () => void;
   onDeleted: () => void;
+  onExpired: () => void; // 登录已经失效，账号还在
   onSwitchToTest: () => Promise<void>;
   onSwitchBack: () => void;
   onResetTest: () => Promise<void>;
@@ -32,7 +33,7 @@ type Props = {
   onNoticeShown?: () => void;
 };
 
-export function Settings({ user, save, onLogout, onDeleted, onSwitchToTest, onSwitchBack, onResetTest, initialNotice = '', onNoticeShown }: Props) {
+export function Settings({ user, save, onLogout, onDeleted, onExpired, onSwitchToTest, onSwitchBack, onResetTest, initialNotice = '', onNoticeShown }: Props) {
   const [open, setOpen] = useState<Open>(null);
   const [error, setError] = useState('');
   const [notice, setNotice] = useState(initialNotice);
@@ -178,7 +179,7 @@ export function Settings({ user, save, onLogout, onDeleted, onSwitchToTest, onSw
           onConfirm={remove} />
       )}
       {open === 'expired' && (
-        <Confirm title={t('deleteAccount')} body={t('deleteExpired')} action={t('goToLogin')} onClose={close} onConfirm={onDeleted} />
+        <Confirm title={t('deleteAccount')} body={t('deleteExpired')} action={t('goToLogin')} onClose={close} onConfirm={onExpired} />
       )}
       {open === 'reset' && (
         <Confirm title={t('resetTestData')} body={t('resetTestConfirm')} action={t('resetTestAction')} danger onClose={close}
diff --git a/web/src/reminders/RemindHere.tsx b/web/src/reminders/RemindHere.tsx
index f1384560..73d3c552 100644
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

运行（三条可以同时跑）：`cd web && ./node_modules/.bin/vitest run`、`./node_modules/.bin/tsc -b --noEmit --force`、`./node_modules/.bin/oxlint`

预期：1145 条通过；类型检查和 lint 没有任何输出。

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
index eb42e641..23877a5b 100644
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
index d2b6d24a..b023f527 100644
--- a/docs/architecture.md
+++ b/docs/architecture.md
@@ -185,7 +185,7 @@ frontend/lib/
 
 ### 网页版（`web/`）
 
-React 单页应用，和 App 调同一套 `/api` 接口，目前有聊天、日历、任务详情、按月复盘（`/review`）、设置、新手引导、意见反馈、关于、注销账号、复制、测试账户、语音输入和朗读（`src/voice/`）和插件（列表 `/plugins`、详情 `/plugins/<编号>`、插件页 `/plugin/<编号>`、聊天里的插件卡片和每日卡片、新建 `/plugins/new` 和编辑 `/plugins/<编号>/edit`；页面在 `src/pages/`，积木和卡片在 `src/plugins/`，新建和编辑的步骤、检查、代填在 `src/builder/`，照手机搬，用例也照搬，样例和手机读同一份）。聊天用 `fetch` 读 SSE 流；登录用登录服务的 Cookie，脚本读不到令牌。人离开再回来时重取看得到的内容（`src/comeback.ts`）。后端的 `web-static.ts` 提供打包产物并给页面加 CSP（脚本只允许同源）；没有产物时不启用。构建带 source map，`/assets/*.map` 对外返回 404。
+React 单页应用，和 App 调同一套 `/api` 接口，目前有聊天、日历、任务详情、按月复盘（`/review`）、设置、新手引导、意见反馈、关于、注销账号、复制、测试账户、语音输入和朗读（`src/voice/`）、开着网页时的到点提醒（`src/reminders/`，提问页 `/ask/<插件编号>`）和插件（列表 `/plugins`、详情 `/plugins/<编号>`、插件页 `/plugin/<编号>`、聊天里的插件卡片和每日卡片、新建 `/plugins/new` 和编辑 `/plugins/<编号>/edit`；页面在 `src/pages/`，积木和卡片在 `src/plugins/`，新建和编辑的步骤、检查、代填在 `src/builder/`，照手机搬，用例也照搬，样例和手机读同一份）。聊天用 `fetch` 读 SSE 流；登录用登录服务的 Cookie，脚本读不到令牌。人离开再回来时重取看得到的内容（`src/comeback.ts`）。到点提醒只由一个标签页负责（浏览器的 Web Locks）：它每 5 分钟取一次 `/tasks/upcoming` 和 `/plugins`，在单独的线程里看钟（标签页藏在后面时，页面自己的定时会晚将近一分钟），到点再核对一遍才弹。后端的 `web-static.ts` 提供打包产物并给页面加 CSP（脚本只允许同源）；没有产物时不启用。构建带 source map，`/assets/*.map` 对外返回 404。
 
 崩溃上报：生产构建的网页和发布版 App（Android、iOS 的 Dart 层）出错时发 `POST /api/client-errors`，只含错误类型、代码位置、平台、版本号、页面模板和时间，不含错误消息原文，不带令牌和 Cookie；发不出去的存在本机（最多 10 条、7 天），下次启动补发。原生层崩溃还没做。
 
diff --git a/openspec/arch.md b/openspec/arch.md
index 4c49aa11..ca7f0b14 100644
--- a/openspec/arch.md
+++ b/openspec/arch.md
@@ -71,7 +71,7 @@ README 里的架构图没有画语音转写、错误分诊、GitHub 和新闻桶
 
 ### 网页（`web/src/`）
 
-单页应用：`pages/`（主页、任务详情、设置、引导、反馈、关于、复盘、插件列表、插件详情、插件页、新建和编辑插件）、`chat/`（流式读取、消息合并、问候）、`voice/`（录音、语音连接、朗读）、`calendar/`、`plugins/`（页面积木、聊天里的插件卡片、每日卡片、账号授权的跳转和返回）、`builder/`（新建和编辑插件的步骤、检查、代填）、`api.ts`（请求和令牌刷新）、`crash.ts`（崩溃上报，不带凭证）、`analytics/`（使用统计的队列、会话和发送）、`i18n.ts`（中英文字典）。接口用相对路径 `/api`，和手机端用同一套接口。
+单页应用：`pages/`（主页、任务详情、设置、引导、反馈、关于、复盘、插件列表、插件详情、插件页、新建和编辑插件、插件的提问页）、`chat/`（流式读取、消息合并、问候）、`voice/`（录音、语音连接、朗读）、`calendar/`、`plugins/`（页面积木、聊天里的插件卡片、每日卡片、账号授权的跳转和返回）、`builder/`（新建和编辑插件的步骤、检查、代填）、`reminders/`（电脑上的到点提醒：什么时候响、定时、弹通知、开关）、`api.ts`（请求和令牌刷新）、`crash.ts`（崩溃上报，不带凭证）、`analytics/`（使用统计的队列、会话和发送）、`i18n.ts`（中英文字典）。接口用相对路径 `/api`，和手机端用同一套接口。
 
 后端的 `web-static.ts`（由 `app.setup.ts` 调用）提供网页文件：`/assets/*` 按文件返回并长期缓存，其余不在 `/api`、不是 `/health` 的 GET 和 HEAD 返回 `index.html`（带 CSP）；`/assets/*.map` 返回 404（source map 只给后端换算堆栈用）；没有网页产物时整段跳过。
 
@@ -97,7 +97,7 @@ README 里的架构图没有画语音转写、错误分诊、GitHub 和新闻桶
 
 | 决策 | 事实 | 理由（原文，出处） |
 |---|---|---|
-| 提醒和日历同步都在客户端，不做服务端推送 | 前端只依赖本地通知；`notification/task-reminder` | 「服务端推送（FCM、厂商通道）：能解决「过期通知」，但与「不做任何推送」的产品立场冲突，国内手机也没有统一通道，还要后端存设备令牌。」（`changes/archive/2026-12-16-add-task-notifications/design.md`） |
+| 提醒和日历同步都在客户端，不做服务端推送；网页只在开着时响 | 前端只依赖本地通知，网页用浏览器自己的通知（`web/src/reminders/`）；`notification/task-reminder`、`web/reminders` | 「服务端推送（FCM、厂商通道）：能解决「过期通知」，但与「不做任何推送」的产品立场冲突，国内手机也没有统一通道，还要后端存设备令牌。」（`changes/archive/2026-12-16-add-task-notifications/design.md`） |
 | 插件提醒交给手机系统每天、每周重复；每次取回插件列表就对齐一遍，打开 App 后的第一次全部重设，同一次打开里设过又没变的不再设 | `frontend/lib/services/task_reminder/task_reminder_scheduler.dart` 的 `syncPlugins`；和任务通知靠通知带的内容（`plugin:<编号>`）分清，各清各的 | 放弃和任务一样排未来 7 天：「7 天没打开 App 就不响了，而提醒正是给想不起来打开的人用的。」「Android 上 App 被强行停止时（一些手机的省电会这么做），系统会清掉它的全部闹钟，而通知库的记录还写着"排好了"。」（变更 `add-plugin-reminders` 的 design 第 2 条） |
 | 网页由现有后端容器提供，不单独走 S3 和 CloudFront | `backend/src/web-static.ts`、`backend/Dockerfile`；变更 `add-web-app-core` 的 design D2：「放弃 S3 + CloudFront：要改 DNS 和证书，登录限流依赖的「只有 ALB 一跳」也得改。」 |
 | 付款只信验签通知或服务端查单，订单只入账一次 | `billing/alipay/alipay-orders.service.ts`；`billing/alipay-app-pay` | 「条件更新让两个并发调用（通知 + 查单，或发版时的两个任务）只有一个拿到行，所以只入账一次，不需要进程内锁。」（`changes/archive/2026-12-02-add-alipay-app-pay/design.md` D4） |
diff --git a/openspec/design.md b/openspec/design.md
index 001a7750..7a2d76b5 100644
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
index f234e1c4..5ff2763a 100644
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
 
@@ -68,14 +68,14 @@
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
 | 使用统计和它的开关 | 有，发布版才记 | 代码相同 | 有，生产构建才记 |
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
