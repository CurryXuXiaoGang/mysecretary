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
- **后台取数据时登录过期了，不跳去登录页。** 人可能正写到一半。早就取到的照样响，等人回来再去登录；这期间 5 分钟才再问一次。
- **能不能弹通知，先试一下再说。** 安卓的浏览器有这个接口，一用就报错。看浏览器名字认不全：平板默认按电脑版网站打开，名字里没有 Android。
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

代码先在仓库外的副本里按任务顺序跑过，再放进仓库。数量都是实际输出。最后网页全部测试 1153 条通过，类型检查、lint、构建通过；网页文件压缩后从 158.1 KB 到 161.5 KB（合进主分支以后量的）。

**真 Chrome 里：** 两个标签页，到点只有一个响，晚 0.01 秒；最后 3 秒在手机上打了勾的没响；点插件的通知到提问页，后退回到原来那页；到点前 4 秒关掉响的那个，另一个准点接着响。标签页藏在后面 7 分钟以后到点，晚 0.07 秒，这 7 分钟里一共取了 3 次数据。1280、390 宽，浅色深色，中英文，没有横向滚动。

**连本机真实的后端走过一遍，全过：** 设置里打开（真的问浏览器要了权限）；网页上说「1 分钟后开会」，到点响；手机接口上建的体重插件，到点问；点通知回 62.4，记进了插件，聊天记录里依次是问的那句、62.4、秘书的回复；过了点才说的任务不弹；装回一个时间刚过的插件，不问；没回就走，记录和点数都没变；插件在手机上删了，提问页说没找到，照样能聊。

**故意改坏 144 处，143 处都抓得到**，另一处改了等于没改。抓到的比如：不核对就弹、晚了 5 分多钟也补、每个标签页都响、旧的结果盖掉新的、刷新以后又响一遍、过了点才说的也响、测试账户也弹、后台登录过期跳走、填到一半点通知就丢了。

**随机打乱先后跑过 9600 轮**（加、改、打勾、删、睡着、断网、网慢、刷新、开关标签页、开关提醒、拨钟），响了 10.2 万次，其中 7.5 万处一定要响的都响了；没有重复的、提前的、晚了 5 分钟以上还响的。提问页也这样跑过 6300 轮（断网、出错、离开、返回、秘书还在回时取记录、手机上插话、换插件），看了 3.8 万次该不该再问，没有不对的；有几十次是晚到的回复排在了别句下面，记录里本来就分不出来。

---

### Task 1：什么时候响（tasks.md 1.1）

已经做完，代码以仓库为准，这里不再重复：`684d82c6`（第一版）、`fa98f798`、`56187d2a`、`7b54c49b`（检查以后改的），在 `web/src/reminders/`、`web/src/api.ts`、`web/src/touchOnly.ts`。改了什么、为什么，见上面「写代码时定下的」和 `design.md` 的 D3、D4。

- 产出：`rings(tasks, plugins, from, to): Ring[]`（`Ring` 是 `{ at, title, body?, path }`）、`nameOf(ring)`；`startClock(): { after(ms), wake(), close() }`；`notify.ts` 的 `isOn`、`onSince`、`canNotify`、`allowed`、`turnOn`、`turnOff`、`onPermission(changed)`、`notify(ring, open)`；`ringBells(open): { reload(plugin?), stop() }`（刚在网页上改了插件的，`plugin` 传 `true`）；`touchOnly()`；`api.ts` 的 `peek(path)`（后台取数据，不打断人）。
- `testNotify.ts` 只有测试用。

### Task 2：在网页上回答插件的提问（tasks.md 3.1）

已经做完，代码以仓库为准：`c872bcd7`（第一版）、`e5cf31bd`、`e3474ad4`、`63986c53`（检查以后改的），在 `web/src/pages/Ask.tsx`、`web/src/chat/`（回过没有在 `answers.ts`）、`web/src/pageTemplate.ts`。改了什么、为什么，见 `design.md` 的 D6。

- 产出：`<Ask user />`，地址 `/ask/<插件编号>`；`Question` 是 `{ visit, pluginId, text, at }`（`visit` 是哪一次点开的，回过没有按它记）；`Chat`、`Messages`、`Composer` 多一个 `question`；`send(content, context?, spoken?, question?, entry?)`（`entry`：在哪个框里说的，只用于使用统计，提问页是 `plugin_ask`，和手机一样）；`useChat().answered`；`pageTemplate` 认得 `/ask/:id`。

### Task 3：接起来：设置页的开关、点了通知去哪里（tasks.md 1.2、2.1）

已经做完，代码以仓库为准：`eb00819e`（第一版）、`10852688`（检查以后改的），在 `web/src/reminders/Reminders.tsx`、`RemindHere.tsx`、`useRemind.ts`、`web/src/App.tsx`、`web/src/pages/PluginBuilder.tsx`、`web/src/api.ts`。改了什么、为什么，见 `design.md` 的 D2、D5。

- 产出：`<Reminders />`（登录以后一直在）；`useRemind()`、`setRemind(on)`；`<RemindSwitch test />`；`api.ts` 的 `onChanged(fn)`（`fn` 收到的是不是插件）；退出登录、注销时写 `localStorage` 的 `signedOut`，别的标签页跟着停。

### Task 4：几处说明按这台电脑开没开来写（tasks.md 2.2）

已经做完，代码以仓库为准：`3850b731`（第一版）、`81be76ee`（检查以后改的），在 `web/src/builder/remind.tsx`、`web/src/pages/PluginDetail.tsx`、`web/src/reminders/RemindHere.tsx`；退出登录的几处边角在 `web/src/App.tsx`、`web/src/pages/Settings.tsx`。

- 产出：`<RingsHere />`。

### Task 5：文档（tasks.md 4.1）

已经做完：`4e83a28a`，改了 `README.md`、`docs/architecture.md`、`openspec/arch.md`、`openspec/design.md`、`openspec/prd.md`。

### 最后审查以后改的

整个分支审完，没有严重的，两处重要的和几处小的合成一批改了：`745ba843`（代码）、`188a6a83`（文档和规格）。

- **弹不了通知的安卓浏览器里不显示开关。** 有的三星手机、接了键盘的平板会被当成电脑，打开了却永远不响。改成打开页面时先试一下能不能弹，见 `design.md` 的 D7。
- **响铃的程序自己出了错，不再悄悄停掉**，照样进错误上报。
- **后台发现登录失效时**，先清掉本机的使用统计；人回来以前 5 分钟才再问一次，原来是每分钟。
- **每日卡片不再插到「问的那句」和回答的中间。**
- **去哪里允许通知**，多写一句 Safari 的位置。
- **规格**：`web/access`、`auth/session-guard` 写明「后台去取的，登录过期不跳走」「在一页退出，别的页也去登录页」。

### Task 6：收尾检查（tasks.md 4.2，主会话做）

已经做完，逐项记录在 `tasks.md` 的 4.2。对照线框编号 1 到 3、`mockups/ask.html` 编号 4 到 8 看过，浅色和深色、中文和英文、1280 和 390 宽都没有问题。
