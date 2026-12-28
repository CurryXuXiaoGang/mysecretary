# 网页的复盘页和日常小差别（add-web-review-and-parity）实现计划

> **给执行计划的智能体：** 必须使用 superpowers:subagent-driven-development 逐个任务执行，并遵守 superpowers:test-driven-development。步骤用复选框（`- [ ]`）记录进度。做完一个任务，把 `tasks.md` 里对应的复选框也勾上，一起提交。

**目标：** 网页上有和手机一样的按月复盘；日历、聊天、设置里十几处小差别补齐；人离开再回来，网页自己就是最新的。

**架构：** 只动 `web/`，后端只改三句给用户看的话。新增四个小模块：`pages/Review.tsx`（复盘页）、`comeback.ts`（认出「人回来了」）、`chat/Composer.tsx`（输入框，从 `Chat.tsx` 拆出来）、`chat/InlineChat.tsx`（窄屏日历下面的聊天框）。各页用现有的 `useLoad` 重取，旧内容留着。

**技术栈：** React 19、React Router、TypeScript、Vite、Vitest、Testing Library；NestJS。不加依赖。

**规格：** `openspec/changes/add-web-review-and-parity/` 下的 `proposal.md`、`design.md`、`tasks.md`、`mockups/` 和 `specs/`。执行者要一起读。

## 实现中改过的地方

下面各任务里的代码是动手前写的，审查和真机试用以后改过这些，以提交为准：

| 任务 | 改了什么 | 提交 |
|---|---|---|
| 3 | 「回来了」只装一次监听，换页面也记得刚才没取到；手指松开才重取；前一晚点了「明天」的，到了那天跟着走 | 54d72ac |
| 5 | 离开主页时才记翻到哪条，从最后一张每日卡片返回也停在原处 | e333ba2 |
| 6 | 点「发送」手机键盘不收起来；触屏上输入框的字用 16 像素，iPhone 点了不放大整页（tasks.md 1.9） | c2b36f2 |
| 8 | 关于页窄屏上邮箱和「复制」不挤成竖排 | 528d53c |
| 9 | 系统日历那句改成「打开手机 App、切到『日历』看一眼，就会写进去」：App 从后台切回来不写 | 4aef497 |
| 全部 | 各轮审查记下的小问题：说过话的回到最新处，晚到的请求不添乱，在别处清掉的记录跟着没有，横屏手机上输入框不被切掉，几处文档措辞 | 46bfd92 |

因此网页测试的条数比下面写的多，最后是 525 条。

## 全局约束

- **文字：** 复盘页、「≈ N 条 AI 回复」、「N 个插件」、「昨天」、展开和收起，中英文和手机 `frontend/lib/l10n/` 的两份文案逐字一样。界面引号照文案原样，中英文一起加。
- **数字由服务端给：** 复盘只显示 `GET /tasks/review` 返回的数，网页不另算。
- **颜色、字号、圆角**只用 `web/src/theme.css` 里已有的变量和取值，深浅色都要看。
- **不做：** 不改手机 App；不碰新建和修改插件、语音、充值；不加依赖；不改接口和数据库。
- **测试：** 先放测试，看着它因为缺功能而失败，再放实现。测试名里带 Scenario 的对应规格场景，不要改名。
- **命令：** 从仓库根目录开始。用 `./node_modules/.bin/vitest`，不用 `npx`。网页类型检查是 `./node_modules/.bin/tsc -b --noEmit`，lint 是 `./node_modules/.bin/oxlint`（一条提示都不要有）。后端测试要连本机 PostgreSQL，确认输出里没有「无法准备测试库」；它和 Flutter 测试不要同时跑。
- **diff 代码块：** 基于 `8c85bbb`，按任务顺序应用。每个任务的简报文件里用下面的命令取出第几个 diff，再在仓库根目录应用；对不上时照内容手改：

```bash
# pick.sh 简报文件 第几个
awk -v n="$2" '/^```diff$/{c++; on=(c==n); next} /^```$/{on=0} on' "$1" | git apply --index -
```

- **提交：** 每个任务提交一次，只加自己改的文件，提交信息结尾带 `Co-Authored-By` 一行。不推送、不开 PR，由主会话做。

## 要改的文件

| 文件 | 内容 | 任务 |
|---|---|---|
| `web/src/pages/Review.tsx`（新）、`App.tsx`、`pages/Settings.tsx`、`i18n.ts` | 复盘页、入口、约几条回复、装了几个插件、英文单复数 | 1 |
| `web/src/calendar/Calendar.tsx`、`TaskCheckbox.tsx`、`model.ts` | 今天、圆点、结束时间、勾选圈 | 2 |
| `web/src/comeback.ts`（新）、`App.tsx`、`chat/store.tsx`、各页面 | 人回来就重取，过零点、语言跟着变 | 3 |
| `web/src/chat/Composer.tsx`、`chat/time.ts`（都是新的）、`chat/Chat.tsx` | 输入框、触屏回车、消息时间 | 4 |
| `web/src/chat/Chat.tsx`、`chat/store.tsx`、`pages/Home.tsx` | 停在原处、加载提示、很高的窗口 | 5 |
| `web/src/chat/InlineChat.tsx`（新）、`chat/Chat.tsx`、`pages/Home.tsx` | 窄屏日历下面的聊天框 | 6 |
| `web/src/pages/TaskPage.tsx`、`chat/store.tsx` | 不加问候和卡片、日期带年份 | 7 |
| `web/index.html`、`assets/icon.png`（新）、`pages/About.tsx`、`Settings.tsx`、`PluginDetail.tsx`、`Confirm.tsx` | 标题和图标、复制邮箱、注销和卸载的说明 | 8 |
| `backend/src/chat/`、`backend/src/i18n/messages.ts` | 三句话 | 9 |
| `openspec/`、`README.md`、`docs/` | 文档 | 10 |

`web/src/theme.css` 和 `web/src/i18n.ts` 多个任务都会加几行，按顺序做就不会冲突。

## 和 tasks.md 的对应

| 计划 | tasks.md | 计划 | tasks.md |
|---|---|---|---|
| Task 1 | 1.1 | Task 7 | 1.7 |
| Task 2 | 1.2 | Task 8 | 1.8 |
| Task 3 | 1.3 | Task 9 | 2.1 |
| Task 4 | 1.4 | Task 10 | 3.1 |
| Task 5 | 1.5 | Task 11 | 3.2、3.3 |
| Task 6 | 1.6 | | |

3.4 是上线后由主人做的，3.5 是归档后的事，都不在这份计划里。

## 这份计划验证过什么

下面的代码在仓库外的副本里按任务顺序跑过，仓库里的代码没有动。文中的失败和通过数量都是实际输出。

| | 改完之后 |
|---|---|
| 网页全部测试 | 500 条通过（原来 433 条），类型检查、lint、构建通过 |
| 后端全部测试 | 2797 条通过、1 条跳过（要连真实 AWS 的语音测试），类型检查通过 |

**连本机真实的后端走过一遍**（手机那边是带手机令牌直接调同一套接口）：手机上加任务、打勾，电脑上的网页动一下鼠标就看得到，草稿还在；复盘的数字和手机接口返回的一样；窄屏日历里说话，任务建到选中的那天；手机浏览器里回车是换行；问系统日历时说清楚由手机 App 写。

**真 Chrome 里量过：** 输入框一行 49 像素、四行 116 像素、之后不再长；翻到第 27 条时去插件页再返回，还停在第 27 条的同一处；窗口 2000 像素高时更早的消息会自己补上；390 和 320 宽没有横向滚动。

**故意改错，测试都抓得到：**

| 改错的写法 | 失败的测试 |
|---|---|
| 翻月时不带「直接打开」的记号 | 「直接打开这个地址，翻过月再返回：去设置页」 |
| 刚取消打勾时仍按旧状态画 | 「取消打勾，还没重取到新数据…」 |
| 15 秒内碰一下也重取 | 「一直在用（不到 15 秒就碰一下）不重取…」 |
| 断网后要等满 15 秒才再试 | 「断网时回来…过 5 秒再动一下就再试」 |
| 不核对账号就让页面重取 | 「断网时回来…」 |
| 正在回复时照样重取；回复失败后不补取 | 「正在回复时不取，等回复结束；回复失败也算结束」 |
| 过了零点月历不跟着翻 | 「…跨月时月历翻过去」 |
| 触屏上按回车也发送 | 「Scenario 手机浏览器里分行写…」 |
| 回来时不停到原来那条 | 「Scenario 从卡片点进插件再返回…」 |
| 取不到更早的消息时不停地试 | 「撑不满又取不到更早的：说明原因，不会不停地试」 |
| 收着的聊天框也算看得到 | 「收着时取到的每日卡片不算看过…」 |
| 任务详情里也问候 | 「Scenario 早上直接打开一条任务…」 |
| 登录失效时注销直接去登录页 | 「Scenario 登录已失效时注销…」 |

---

### Task 1：复盘页和设置页的入口（tasks.md 1.1）

**文件：**
- 新建：`web/src/pages/Review.tsx`
- 新建：`web/src/review.test.tsx`
- 修改：`web/src/App.tsx`
- 修改：`web/src/account.test.tsx`
- 修改：`web/src/i18n.ts`
- 修改：`web/src/pages/Settings.tsx`
- 修改：`web/src/pluginpage.test.tsx`
- 修改：`web/src/plugins.test.tsx`
- 修改：`web/src/settings.test.tsx`
- 修改：`web/src/testaccount.test.tsx`
- 修改：`web/src/theme.css`

**接口：**
- 产出：路由 `/review`；`t()` 认得 `{count, plural, one{…} other{…}}` 这种英文单复数（和手机文案同一种写法），后面的任务可以直接用。

- [ ] **步骤 1：放测试**

```diff
diff --git a/web/src/account.test.tsx b/web/src/account.test.tsx
index 27a02f0..b080080 100644
--- a/web/src/account.test.tsx
+++ b/web/src/account.test.tsx
@@ -58,6 +58,7 @@ beforeEach(() => {
     if (special) return special;
     if (url === '/api/users/me') return json(user);
     if (url === '/api/billing/quota') return json({ balance: 128 });
+    if (url === '/api/plugins') return json([]);
     if (url === '/api/feedback') return json({ id: '1' }, 201);
     if (url.startsWith('/api/chat/messages')) return json(history);
     if (url === '/api/tasks/7') {
diff --git a/web/src/pluginpage.test.tsx b/web/src/pluginpage.test.tsx
index 13adfe7..fb151aa 100644
--- a/web/src/pluginpage.test.tsx
+++ b/web/src/pluginpage.test.tsx
@@ -186,7 +186,7 @@ describe('打开插件自己的页面', () => {
   it('从设置页一路进来，经过插件页和管理，最后仍回到设置页', async () => {
     await open('/');
     await click(link('阿明'));
-    await click(link('插件'));
+    await click(link(/^插件/));
     await click(link(/^飞书笔记/));
     await click(link('管理'));
     expect(path()).toBe('/plugins/feishu-notes');
@@ -207,7 +207,7 @@ describe('打开插件自己的页面', () => {
     pages['feishu-notes'] = page('我的笔记', connect, buttons);
     await open('/');
     await click(link('阿明'));
-    await click(link('插件'));
+    await click(link(/^插件/));
     await turn();
     expect(path()).toBe('/plugins/feishu-notes');
     await click(button('返回'));
diff --git a/web/src/plugins.test.tsx b/web/src/plugins.test.tsx
index e4b702e..3ccdc44 100644
--- a/web/src/plugins.test.tsx
+++ b/web/src/plugins.test.tsx
@@ -144,7 +144,7 @@ describe('插件入口', () => {
   it('从设置页进列表，返回回到设置页', async () => {
     await open('/');
     await click(link('阿明'));
-    await click(link('插件'));
+    await click(link(/^插件/));
     expect(path()).toBe('/plugins');
     await click(button('返回'));
     expect(path()).toBe('/settings');
@@ -361,7 +361,7 @@ describe('插件详情', () => {
   it('从列表进详情再返回列表，下一次返回回到进来的入口，不在两页之间打转', async () => {
     await open('/');
     await click(link('阿明'));
-    await click(link('插件'));
+    await click(link(/^插件/));
     await click(link('管理 每日AI新闻'));
     expect(path()).toBe('/plugins/ai-news');
     await click(button('返回'));
diff --git a/web/src/review.test.tsx b/web/src/review.test.tsx
new file mode 100644
index 0000000..28a7d58
--- /dev/null
+++ b/web/src/review.test.tsx
@@ -0,0 +1,191 @@
+import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
+import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
+import { MemoryRouter, useLocation } from 'react-router-dom';
+import { App } from './App';
+import { setLang } from './i18n';
+import { resetSession, signIn } from './testSession';
+
+const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
+const fetchMock = vi.fn();
+type Monthly = Record<string, unknown> & { done: number };
+let months: Record<string, Monthly>; // 空字符串是不带月份时给的当月
+let plugins: { installed: boolean }[];
+let replies: number;
+let broken: boolean;
+
+const december = (): Monthly => ({
+  month: '2026-12', previousMonth: '2026-11', nextMonth: null, planned: 42, done: 27, percent: 64,
+  periods: [
+    { period: 'morning', planned: 11, done: 9, percent: 81 }, { period: 'afternoon', planned: 18, done: 11, percent: 61 },
+    { period: 'dawn', planned: 1, done: 1, percent: 100 }, { period: 'untimed', planned: 3, done: 3, percent: 100 },
+  ],
+  postponed: [
+    { id: '7', title: '跑步', date: '2026-12-25', postponeCount: 2, done: false },
+    { id: '8', title: '整理报销单', date: '2026-12-26', postponeCount: 1, done: true },
+  ],
+});
+const november = (): Monthly => ({
+  ...december(), month: '2026-11', previousMonth: null, nextMonth: '2026-12', planned: 10, done: 5, percent: 50, postponed: [],
+});
+
+const me = {
+  id: 'u1', nickname: '阿明', assistantName: '小白', language: 'zh', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
+  morningGreetingTime: '23:59:00', nightSummaryTime: '23:59:00', sleepStartTime: '23:00', sleepEndTime: '07:00', workStartTime: '09:00', workEndTime: '18:00',
+};
+
+const Probe = () => { const { pathname, search } = useLocation(); return <output data-testid="path">{pathname + search}</output>; };
+const path = () => screen.getByTestId('path').textContent;
+const open = async (...at: string[]) => {
+  render(<MemoryRouter initialEntries={at} initialIndex={at.length - 1}><App /><Probe /></MemoryRouter>);
+  await act(async () => {});
+};
+const click = async (el: Element) => { await act(async () => { fireEvent.click(el); }); };
+const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
+const link = (name: RegExp) => screen.getByRole('link', { name });
+const text = () => document.querySelector('.page')!.textContent!;
+
+beforeEach(() => {
+  localStorage.clear();
+  setLang('zh', true);
+  months = { '': december(), '2026-12': december(), '2026-11': november() };
+  plugins = [{ installed: true }, { installed: false }, { installed: true }];
+  replies = 64;
+  broken = false;
+  resetSession();
+  signIn();
+  fetchMock.mockReset();
+  fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
+    const at = new URL(url, 'http://x');
+    if (at.pathname === '/api/users/me') return json(me);
+    if (at.pathname === '/api/tasks/review') {
+      if (broken) return json({ message: '服务器开小差了' }, 500);
+      return json(months[at.searchParams.get('month') ?? '']);
+    }
+    if (at.pathname === '/api/billing/quota') return json({ balance: 128, estimatedReplies: replies });
+    if (at.pathname === '/api/plugins') return json(plugins);
+    if (at.pathname === '/api/tasks/7/completion' && init.method === 'PATCH') {
+      for (const m of Object.values(months)) if (m.month === '2026-12') m.done = 28;
+      return json({ success: true });
+    }
+    if (at.pathname === '/api/tasks/7') {
+      return json({ id: '7', level: 4, title: '跑步', description: null, periodStart: '2026-12-27', periodEnd: '2026-12-27', startTime: null, endTime: null, estimatedDurationMin: null, status: 1, ancestors: [] });
+    }
+    return json([]);
+  });
+  vi.stubGlobal('fetch', fetchMock);
+  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
+});
+afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
+
+describe('复盘页', () => {
+  it('Scenario 打开复盘：从设置页进来，当月的总数、各时段、延期最多的都有；不认识的时段跳过', async () => {
+    await open('/', '/settings');
+    await click(link(/^复盘/));
+    expect(path()).toBe('/review');
+    for (const x of ['2026年12月', '到今天为止', '64%', '安排 42 件，打勾 27 件', '什么时候最容易做完', '延期最多的']) expect(text()).toContain(x);
+    const rows = [...document.querySelectorAll('.periods li')].map((x) => x.textContent);
+    expect(rows).toEqual(['早上 12 点前9 / 11 件81%', '下午 12 到 18 点11 / 18 件61%', '没定时间 3 / 3 件100%']);
+    expect([...document.querySelectorAll<HTMLElement>('.meter i')].map((x) => x.style.width)).toEqual(['64%', '81%', '61%', '100%']);
+    expect(link(/跑步/).textContent).toContain('原定 12月25日 · 延期 2 次');
+    expect(link(/整理报销单/).textContent).toContain('原定 12月26日 · 延期 1 次 · 已打勾');
+    expect(button('下个月').disabled).toBe(true);
+    await click(button('返回'));
+    expect(path()).toBe('/settings');
+  });
+
+  it('Scenario 翻到上个月再刷新：月份在地址里；返回一次就回设置页', async () => {
+    await open('/settings', '/review');
+    await click(button('上个月'));
+    expect(path()).toBe('/review?month=2026-11');
+    expect(text()).toContain('2026年11月');
+    expect(text()).not.toContain('到今天为止');
+    expect(text()).toContain('做了但忘了打勾的，去日历补上，这里会跟着变。');
+    expect(text()).not.toContain('今天还没打勾的先不算');
+    cleanup();
+    await open('/settings', '/review?month=2026-11');
+    expect(text()).toContain('2026年11月');
+    await click(button('下个月'));
+    await click(button('返回'));
+    expect(path()).toBe('/settings');
+  });
+
+  it('直接打开这个地址，翻过月再返回：去设置页', async () => {
+    await open('/review');
+    await click(button('上个月'));
+    await click(button('返回'));
+    expect(path()).toBe('/settings');
+  });
+
+  it('翻月还没取回来时，写着要去的月份，两个箭头都点不了', async () => {
+    await open('/review');
+    let release!: () => void;
+    fetchMock.mockImplementationOnce(() => new Promise<Response>((r) => { release = () => r(json(november())); }));
+    await click(button('上个月'));
+    expect(text()).toContain('2026年11月');
+    expect(text()).not.toContain('64%');
+    expect([button('上个月').disabled, button('下个月').disabled]).toEqual([true, true]);
+    await act(async () => release());
+    expect(text()).toContain('50%');
+  });
+
+  it('Scenario 补上打勾再返回：还是那个月，打勾数加 1', async () => {
+    await open('/settings', '/review?month=2026-12');
+    await click(link(/跑步/));
+    expect(path()).toBe('/task/7');
+    await click(screen.getByRole('checkbox'));
+    await click(button('返回'));
+    expect(path()).toBe('/review?month=2026-12');
+    expect(text()).toContain('安排 42 件，打勾 28 件');
+  });
+
+  it('Scenario 没有可以复盘的任务：说明原因，照样能翻月', async () => {
+    months[''] = { ...december(), planned: 0, done: 0, percent: null, periods: [], postponed: [] };
+    await open('/review');
+    expect(text()).toContain('这个月没有可以复盘的任务');
+    expect(text()).toContain('过了原定日子的任务，或者打了勾的任务，才会算进来');
+    expect(document.querySelector('.meter')).toBeNull();
+    await click(button('上个月'));
+    expect(text()).toContain('50%');
+  });
+
+  it('Scenario 没有延期过的任务：没有这一块', async () => {
+    await open('/review?month=2026-11');
+    expect(text()).not.toContain('延期最多的');
+  });
+
+  it('Scenario 取不到：显示原因和重试，不说没有任务', async () => {
+    broken = true;
+    await open('/review');
+    expect(text()).toContain('服务器开小差了');
+    expect(text()).not.toContain('没有可以复盘的任务');
+    broken = false;
+    await click(button('重试'));
+    expect(text()).toContain('64%');
+    expect(text()).not.toContain('服务器开小差了');
+  });
+
+  it('英文：月份、单复数都对', async () => {
+    setLang('en', true);
+    await open('/review');
+    for (const x of ['December 2026', 'So far this month', '42 planned, 27 checked off', 'When you get things done']) expect(text()).toContain(x);
+    expect(link(/跑步/).textContent).toContain('Set for Dec 25 · postponed 2 times');
+    expect(link(/整理报销单/).textContent).toContain('Set for Dec 26 · postponed 1 time · checked off');
+  });
+});
+
+describe('设置页上的数', () => {
+  it('Scenario 还能聊多少：点数下面写大约几条；插件写装了几个', async () => {
+    await open('/settings');
+    expect(screen.getByText('128 点')).toBeTruthy();
+    expect(screen.getByText('≈ 64 条 AI 回复')).toBeTruthy();
+    expect(within(link(/^插件/)).getByText(/2 个插件/)).toBeTruthy();
+  });
+  it('英文只有一条、一个时用单数', async () => {
+    setLang('en', true);
+    replies = 1;
+    plugins = [{ installed: true }];
+    await open('/settings');
+    expect(screen.getByText('≈ 1 AI reply')).toBeTruthy();
+    expect(within(link(/^Plugins/)).getByText(/1 plugin\b/)).toBeTruthy();
+  });
+});
diff --git a/web/src/settings.test.tsx b/web/src/settings.test.tsx
index abde4e4..ba1f042 100644
--- a/web/src/settings.test.tsx
+++ b/web/src/settings.test.tsx
@@ -36,6 +36,7 @@ function server() {
     if (url === '/api/users/me/habit' && method === 'DELETE') { habit = ''; return json({ success: true }); }
     if (url === '/api/users/me/habit') return json({ habit });
     if (url === '/api/billing/quota') return json({ balance: 128, estimatedReplies: 64 });
+    if (url === '/api/plugins') return json([]);
     if (url.startsWith('/api/chat/messages')) {
       return json([{ id: 's1', role: 2, content: '回复', createdAt: '2026-01-01T00:00:00Z' },
         { id: 's2', role: 1, content: '我说', createdAt: '2026-01-01T00:00:01Z' }]);
diff --git a/web/src/testaccount.test.tsx b/web/src/testaccount.test.tsx
index 7d37f4f..87bc7f9 100644
--- a/web/src/testaccount.test.tsx
+++ b/web/src/testaccount.test.tsx
@@ -38,6 +38,7 @@ function server() {
     if (url === '/api/test-account/switch') return json({ user: accounts.t1 });
     if (url === '/api/test-account/reset') { chats.t1 = ''; tasks.t1 = ''; return json({ success: true }); }
     if (url === '/api/billing/quota') return json({ balance: sub() === 't1' ? 500 : 128 });
+    if (url === '/api/plugins') return json([]);
     if (url.startsWith('/api/chat/messages')) return json(chats[sub()] ? [record(`${sub()}-${chats[sub()]}`, chats[sub()])] : []);
     if (url.startsWith('/api/tasks/calendar-marks')) return json({ marks: {} });
     if (url.startsWith('/api/tasks?')) {
```

- [ ] **步骤 2：看着它失败**

运行：`cd web && ./node_modules/.bin/vitest run src/review.test.tsx`

预期：11 条失败，都因为还没有这个功能：

- Scenario 打开复盘：从设置页进来，当月的总数、各时段、延期最多的都有；不认识的时段跳过
- Scenario 翻到上个月再刷新：月份在地址里；返回一次就回设置页
- 直接打开这个地址，翻过月再返回：去设置页
- 翻月还没取回来时，写着要去的月份，两个箭头都点不了
- Scenario 补上打勾再返回：还是那个月，打勾数加 1
- Scenario 没有可以复盘的任务：说明原因，照样能翻月
- Scenario 没有延期过的任务：没有这一块
- Scenario 取不到：显示原因和重试，不说没有任务
- 英文：月份、单复数都对
- Scenario 还能聊多少：点数下面写大约几条；插件写装了几个
- 英文只有一条、一个时用单数

- [ ] **步骤 3：放实现**

```diff
diff --git a/web/src/App.tsx b/web/src/App.tsx
index 6007557..efd1fa2 100644
--- a/web/src/App.tsx
+++ b/web/src/App.tsx
@@ -14,6 +14,7 @@ import { About } from './pages/About';
 import { PluginDetail } from './pages/PluginDetail';
 import { PluginPage } from './pages/PluginPage';
 import { Plugins } from './pages/Plugins';
+import { Review } from './pages/Review';
 import { TestBanner } from './TestBanner';
 
 export function App() {
@@ -198,6 +199,7 @@ export function App() {
         <Route path="/onboarding" element={<Onboarding save={saveSettings}
           onDone={() => { setUser((u) => u && { ...u, needsOnboarding: false }); navigate('/', { replace: true }); }} />} />
         <Route path="/task/:id" element={<TaskPage user={user} />} />
+        <Route path="/review" element={<Review />} />
         <Route path="/plugins" element={<Plugins />} />
         <Route path="/plugins/:id" element={<PluginDetail />} />
         <Route path="/plugin/:id" element={<PluginPage />} />
diff --git a/web/src/i18n.ts b/web/src/i18n.ts
index 5be6f6b..8baf5b6 100644
--- a/web/src/i18n.ts
+++ b/web/src/i18n.ts
@@ -63,6 +63,16 @@ const zh = {
   viewOriginal: '查看原文', search: '搜索', pluginDailyCardLabel: '每日卡片', pluginOpenPlugin: '打开插件',
   connectDenied: '你在{service}里取消了授权', connectUnavailable: '{service}暂时连不上，请稍后再试',
   connectSetupFailed: '在{service}里准备笔记表失败，请稍后重试', connectExpired: '链接已失效，请重新连接',
+  // 下面的键和手机 frontend/lib/l10n/ 里的同名，文字也一样
+  settingsReviewHint: '按月看完成情况和延期', settingsEstimatedReplies: '≈ {count} 条 AI 回复', pluginsInstalledCount: '{count} 个插件',
+  reviewTitle: '复盘', reviewSoFar: '到今天为止', reviewTotal: '安排 {planned} 件，打勾 {done} 件',
+  reviewHintNow: '今天还没打勾的先不算。做了但忘了打勾的，去日历补上，这里会跟着变。',
+  reviewHintPast: '做了但忘了打勾的，去日历补上，这里会跟着变。', reviewPeriodsTitle: '什么时候最容易做完',
+  reviewMorning: '早上', reviewMorningHours: '12 点前', reviewAfternoon: '下午', reviewAfternoonHours: '12 到 18 点',
+  reviewEvening: '晚上', reviewEveningHours: '18 点后', reviewUntimed: '没定时间', reviewCount: '{done} / {planned} 件',
+  reviewPostponedTitle: '延期最多的', reviewPostponedLine: '原定 {date} · 延期 {count} 次',
+  reviewPostponedLineDone: '原定 {date} · 延期 {count} 次 · 已打勾', reviewEmpty: '这个月没有可以复盘的任务',
+  reviewEmptyHint: '过了原定日子的任务，或者打了勾的任务，才会算进来',
 };
 export type Key = keyof typeof zh;
 export type Lang = 'zh' | 'en';
@@ -143,6 +153,18 @@ const en: Record<Key, string> = {
   connectUnavailable: '{service} is temporarily unavailable. Please try again later',
   connectSetupFailed: "Couldn't set things up in {service}. Please try again later",
   connectExpired: 'The link has expired. Please connect again',
+  settingsReviewHint: 'What you finished and postponed each month',
+  settingsEstimatedReplies: '≈ {count, plural, one{{count} AI reply} other{{count} AI replies}}',
+  pluginsInstalledCount: '{count, plural, one{{count} plugin} other{{count} plugins}}',
+  reviewTitle: 'Review', reviewSoFar: 'So far this month', reviewTotal: '{planned} planned, {done} checked off',
+  reviewHintNow: "Tasks you haven't checked off today don't count yet. If you did something but forgot to check it off, do it in the calendar and these numbers will update.",
+  reviewHintPast: 'If you did something but forgot to check it off, do it in the calendar and these numbers will update.',
+  reviewPeriodsTitle: 'When you get things done', reviewMorning: 'Morning', reviewMorningHours: 'before 12:00',
+  reviewAfternoon: 'Afternoon', reviewAfternoonHours: '12:00 to 18:00', reviewEvening: 'Evening', reviewEveningHours: 'after 18:00',
+  reviewUntimed: 'No set time', reviewCount: '{done} / {planned}', reviewPostponedTitle: 'Postponed the most',
+  reviewPostponedLine: 'Set for {date} · postponed {count, plural, one{{count} time} other{{count} times}}',
+  reviewPostponedLineDone: 'Set for {date} · postponed {count, plural, one{{count} time} other{{count} times}} · checked off',
+  reviewEmpty: 'Nothing to review this month', reviewEmptyHint: 'Tasks count once their day has passed or once you check them off',
 };
 
 const dict = { zh, en };
@@ -161,6 +183,9 @@ export function setLang(lang: Lang, explicit: boolean) {
 }
 export const useLang = () =>
   useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, getLang);
+// 英文单复数，和手机文案的写法一样：{count, plural, one{{count} time} other{{count} times}}
+const PLURAL = /\{(\w+), plural, (?:one|=1)\{((?:[^{}]|\{\w+\})*)\} other\{((?:[^{}]|\{\w+\})*)\}\}/g;
 export function t(key: Key, vars: Record<string, string | number> = {}): string {
-  return dict[current][key].replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? ''));
+  return dict[current][key].replace(PLURAL, (_, name, one, other) => (vars[name] === 1 ? one : other))
+    .replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? ''));
 }
diff --git a/web/src/pages/Review.tsx b/web/src/pages/Review.tsx
new file mode 100644
index 0000000..fc7f957
--- /dev/null
+++ b/web/src/pages/Review.tsx
@@ -0,0 +1,93 @@
+import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
+import { useLoad } from '../calendar/useLoad';
+import { getLang, Key, t } from '../i18n';
+import { PageHeader } from './PageHeader';
+
+// 数字都是服务端算好的（GET /tasks/review），网页不另算
+type Count = { planned: number; done: number; percent: number | null };
+type Period = 'morning' | 'afternoon' | 'evening' | 'untimed';
+type MonthlyReview = Count & {
+  month: string; previousMonth: string | null; nextMonth: string | null; periods: (Count & { period: Period })[];
+  postponed: { id: string; title: string; date: string; postponeCount: number; done: boolean }[];
+};
+const periods: Record<Period, [Key, Key?]> = {
+  morning: ['reviewMorning', 'reviewMorningHours'], afternoon: ['reviewAfternoon', 'reviewAfternoonHours'],
+  evening: ['reviewEvening', 'reviewEveningHours'], untimed: ['reviewUntimed'],
+};
+const text = (date: Date, options: Intl.DateTimeFormatOptions) => date.toLocaleDateString(getLang() === 'zh' ? 'zh-CN' : 'en-US', options);
+const Meter = ({ percent }: { percent: number | null }) => <div className="meter" aria-hidden><i style={{ width: `${percent ?? 0}%` }} /></div>;
+
+export function Review() {
+  const navigate = useNavigate();
+  const { key, state } = useLocation();
+  // 直接打开的没有上一页，返回去设置页。翻月会换掉地址，所以要带着走
+  const direct = key === 'default' || state?.direct === true;
+  // 正在看的月份写在地址里：从任务详情返回、刷新，都还是这个月。没写就由服务端按用户时区给当月
+  const month = useSearchParams()[0].get('month');
+  const { data, error, reload } = useLoad<MonthlyReview>(`/tasks/review${month ? `?month=${encodeURIComponent(month)}` : ''}`);
+  const first = new Date(`${data?.month ?? month}-01T00:00:00`); // 还没取到时先写要去的月份；地址里写错了就不写
+  // 翻月换掉当前地址，按一次返回就离开这一页
+  const arrow = (label: Key, sign: string, to?: string | null) => (
+    <button aria-label={t(label)} disabled={!to} onClick={() => navigate(`/review?month=${to}`, { replace: true, state: { direct } })}>{sign}</button>
+  );
+  const now = data?.nextMonth === null; // 后面没有可翻的月份，看的就是当月
+  return (
+    <div className="page">
+      <PageHeader title={t('reviewTitle')} onBack={direct ? () => navigate('/settings', { replace: true }) : undefined} />
+      <div className="plugins review">
+        <div className="row between">
+          {arrow('prevMonth', '‹', data?.previousMonth)}
+          <h2>{!isNaN(first.getTime()) && text(first, { year: 'numeric', month: 'long' })}</h2>
+          {arrow('nextMonth', '›', data?.nextMonth)}
+        </div>
+        {error && <p className="error">{error} <button onClick={() => void reload()}>{t('retry')}</button></p>}
+        {!data && !error && <p className="weak">{t('loading')}</p>}
+        {data?.planned === 0 && <div className="empty"><b>{t('reviewEmpty')}</b><span className="weak">{t('reviewEmptyHint')}</span></div>}
+        {data !== undefined && data.planned > 0 && (
+          <>
+            <div className="card">
+              {now && <div className="weak">{t('reviewSoFar')}</div>}
+              <div className="percent">{data.percent}%</div>
+              <div>{t('reviewTotal', { planned: data.planned, done: data.done })}</div>
+              <Meter percent={data.percent} />
+              <div className="weak">{t(now ? 'reviewHintNow' : 'reviewHintPast')}</div>
+            </div>
+            <h3>{t('reviewPeriodsTitle')}</h3>
+            <ul className="card list periods">
+              {data.periods.filter((x) => x.period in periods).map((x) => {
+                const [name, hours] = periods[x.period];
+                return (
+                  <li key={x.period}>
+                    <div className="row between">
+                      <span>{t(name)} {hours && <span className="weak">{t(hours)}</span>}</span>
+                      <span className="weak">{t('reviewCount', { planned: x.planned, done: x.done })}<b>{x.percent}%</b></span>
+                    </div>
+                    <Meter percent={x.percent} />
+                  </li>
+                );
+              })}
+            </ul>
+            {data.postponed.length > 0 && (
+              <>
+                <h3>{t('reviewPostponedTitle')}</h3>
+                <ul className="card group list">
+                  {data.postponed.map((x) => (
+                    <li key={x.id}>
+                      <Link className="open" to={`/task/${x.id}`}>
+                        <span className="grow">{x.title}
+                          <span className="weak">{t(x.done ? 'reviewPostponedLineDone' : 'reviewPostponedLine',
+                            { date: text(new Date(`${x.date}T00:00:00`), { month: 'short', day: 'numeric' }), count: x.postponeCount })}</span>
+                        </span>
+                        <span className="weak" aria-hidden>›</span>
+                      </Link>
+                    </li>
+                  ))}
+                </ul>
+              </>
+            )}
+          </>
+        )}
+      </div>
+    </div>
+  );
+}
diff --git a/web/src/pages/Settings.tsx b/web/src/pages/Settings.tsx
index f6312b6..847ae50 100644
--- a/web/src/pages/Settings.tsx
+++ b/web/src/pages/Settings.tsx
@@ -6,6 +6,7 @@ import { useLoad } from '../calendar/useLoad';
 import { Confirm } from '../Confirm';
 import { Dialog } from '../Dialog';
 import { getLang, Key, Lang, setLang, t } from '../i18n';
+import { PluginSummary } from '../plugins/types';
 import { TimeRow } from '../TimeRow';
 import { Settings as Patch, User } from '../types';
 import { useMounted } from '../useMounted';
@@ -34,7 +35,8 @@ export function Settings({ user, save, onLogout, onDeleted, onSwitchToTest, onSw
   const [notice, setNotice] = useState(initialNotice);
   const busy = useRef(new Set<string>()); // 正在进行的账户操作，挡住重复点击
   useEffect(() => { onNoticeShown?.(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
-  const quota = useLoad<{ balance: number }>('/billing/quota');
+  const quota = useLoad<{ balance: number; estimatedReplies: number }>('/billing/quota');
+  const plugins = useLoad<PluginSummary[]>('/plugins');
   const close = () => setOpen(null);
   const show = (what: Open) => { setError(''); setNotice(''); setOpen(what); };
   const apply = (patch: Patch) => {
@@ -87,10 +89,16 @@ export function Settings({ user, save, onLogout, onDeleted, onSwitchToTest, onSw
       {notice && <p className="weak" role="status">{notice}</p>}
       <div className="card group">
         <div className="kv">
-          <span>{quota.data ? t('balance', { balance: quota.data.balance }) : quota.error ?? t('loading')}</span>
+          <span>
+            {quota.data ? t('balance', { balance: quota.data.balance }) : quota.error ?? t('loading')}
+            {quota.data && <span className="weak hint">{t('settingsEstimatedReplies', { count: quota.data.estimatedReplies })}</span>}
+          </span>
           <span className="weak">{t('topUpInApp')}</span>
         </div>
       </div>
+      <div className="card group">
+        <Link className="kv" to="/review"><span>{t('reviewTitle')}<span className="weak hint">{t('settingsReviewHint')}</span></span>{chevron}</Link>
+      </div>
       <div className="card group">
         {row(t('assistantAvatar'), 'assistant', <Avatar kind="assistant" id={user.assistantAvatar} size={32} />)}
         {row(t('assistantName'), 'assistantName', user.assistantName)}
@@ -114,7 +122,10 @@ export function Settings({ user, save, onLogout, onDeleted, onSwitchToTest, onSw
         </label>
       </div>
       <div className="card group">
-        <Link className="kv" to="/plugins" state={{ from: '/settings' }}><span>{t('pluginsTitle')}</span>{chevron}</Link>
+        <Link className="kv" to="/plugins" state={{ from: '/settings' }}><span>
+          {t('pluginsTitle')}
+          {plugins.data && <span className="weak hint">{t('pluginsInstalledCount', { count: plugins.data.filter((p) => p.installed).length })}</span>}
+        </span>{chevron}</Link>
       </div>
       <div className="card group">
         <Link className="kv" to="/feedback"><span>{t('feedback')}</span>{chevron}</Link>
diff --git a/web/src/theme.css b/web/src/theme.css
index 463bfa3..78c66a7 100644
--- a/web/src/theme.css
+++ b/web/src/theme.css
@@ -56,7 +56,7 @@ a.title{display:block;color:inherit;overflow-wrap:anywhere}
 .card.group{padding:0;overflow:hidden}
 .kv{display:flex;width:100%;min-height:52px;justify-content:space-between;align-items:center;gap:12px;padding:10px 16px;color:var(--text);text-align:left}
 .kv.error{color:var(--danger)}.kv+.kv{border-top:1px solid var(--border)}.kv>span:last-child{overflow-wrap:anywhere;min-width:0}
-.kv input[type=time]{width:auto;padding:4px 8px}
+.kv input[type=time]{width:auto;padding:4px 8px}.hint{display:block}
 dialog{width:min(420px,calc(100% - 32px));max-height:85dvh;overflow:auto;padding:20px;color:var(--text);background:var(--card);border:1px solid var(--border);border-radius:20px}
 dialog::backdrop{background:#0008}
 dialog .notes{max-height:40dvh;overflow:auto;overflow-wrap:anywhere}
@@ -117,6 +117,13 @@ dialog .notes{max-height:40dvh;overflow:auto;overflow-wrap:anywhere}
 .ops>button,.ops>a{display:flex;align-items:center;justify-content:center;min-height:44px;border:1px solid var(--border);border-radius:12px;background:var(--card);color:var(--text2);font-weight:600}
 .ops>.primary{min-height:48px;border:0;background:var(--primary);color:var(--on-primary)}.ops>.error{color:var(--danger)}
 a[aria-disabled=true]{opacity:.5;cursor:default}
+/* 复盘 */
+.review>.row{margin:12px 0}.review .percent{font-size:32px;font-weight:600;line-height:1.2}.review .open .weak{display:block}
+.meter{height:8px;margin:8px 0;border-radius:999px;background:var(--primary-soft);overflow:hidden}
+.meter i{display:block;height:100%;border-radius:999px;background:var(--primary)}
+.periods{padding:4px 16px}.periods.list li{display:block;padding:10px 0}.periods.list li+li{border:0}
+.periods .row{flex-wrap:wrap;gap:0 8px} /* 窄屏加大字号放不下时，数字折到下一行 */
+.periods b{display:inline-block;min-width:44px;margin:0 0 0 8px;color:var(--text);font-size:15px;text-align:right}
 /* 插件积木：插件页和聊天卡片共用，积木之间的间距由外层定 */
 .outlined{flex:none;min-height:44px;padding:4px 16px;border:1px solid var(--border);border-radius:12px;background:var(--card);font-weight:600}
 .entry{display:flex;flex-direction:column;gap:8px}.entry textarea{min-height:72px;max-height:50dvh;resize:vertical;field-sizing:content}
```

- [ ] **步骤 4：全部通过**

运行（三条可以同时跑）：`cd web && ./node_modules/.bin/vitest run`、`./node_modules/.bin/tsc -b --noEmit`、`./node_modules/.bin/oxlint`

预期：444 条通过；类型检查和 lint 没有任何输出。真 Chrome 里 1280 和 390 宽、浅色和深色对照 `mockups/review.html` 编号 1-4 和 design.md 线框 9-11，中英文各看一遍。

- [ ] **步骤 5：勾上 `tasks.md` 的对应项，提交**

```bash
git commit -m "网页：按月复盘，设置页写约几条回复和几个插件"
```

### Task 2：日历：今天、圆点、结束时间、勾选圈（tasks.md 1.2）

**文件：**
- 修改：`web/src/calendar/Calendar.test.tsx`
- 修改：`web/src/calendar/Calendar.tsx`
- 修改：`web/src/calendar/TaskCheckbox.tsx`
- 修改：`web/src/calendar/model.ts`
- 修改：`web/src/theme.css`

**接口：**
- 产出：`model.ts` 的 `openKind(task)`：没打勾时该是哪一种（`unconfirmed`、`inProgress`、`notStarted`）。

- [ ] **步骤 1：放测试**

```diff
diff --git a/web/src/calendar/Calendar.test.tsx b/web/src/calendar/Calendar.test.tsx
index d5f849f..3ddc0ff 100644
--- a/web/src/calendar/Calendar.test.tsx
+++ b/web/src/calendar/Calendar.test.tsx
@@ -86,6 +86,8 @@ const show = async (path: string | string[] = '/') => {
 };
 const click = async (el: Element) => { await act(async () => { fireEvent.click(el); }); };
 const box = () => screen.getByRole('checkbox') as HTMLInputElement;
+const cell = (n: string) => screen.getByRole('button', { name: n });
+const dots = (n: string) => cell(n).querySelector('i')!.textContent;
 const remove = () => screen.getByRole('button', { name: '删除' });
 const say = async (text: string) => {
   fireEvent.change(screen.getByRole('textbox'), { target: { value: text } });
@@ -96,7 +98,7 @@ const sentContext = () => JSON.parse(calls('POST', '/chat/messages')[0][1].body)
 describe('当天任务', () => {
   it('时间只显示到分钟，并显示进度', async () => {
     await show();
-    expect(screen.getByText('10:00 · 约60分钟')).toBeTruthy();
+    expect(screen.getByText('10:00-11:00 · 约60分钟')).toBeTruthy();
     expect(screen.getByText('0 / 1 项已完成')).toBeTruthy();
   });
 
@@ -208,6 +210,52 @@ describe('当天任务', () => {
     expect(screen.queryByRole('checkbox')).toBeNull();
   });
 
+  // 现在是 12 月 24 日 08:00
+  describe('没打勾的看得出是哪一种', () => {
+    const late = { startTime: '07:00:00', endTime: '07:30:00' };
+    it.each([
+      ['Scenario 过了点没打勾', late, 'unconfirmed', true],
+      ['正在进行', { startTime: '07:00:00', endTime: '09:00:00' }, 'inProgress', false],
+      ['还没开始', {}, 'notStarted', false],
+      ['没定时间的，今天还不算过', { startTime: null, endTime: null }, 'inProgress', false],
+    ] as const)('%s', async (_, extra, kind, written) => {
+      tasks = [task(extra)];
+      await show();
+      expect(box().classList.contains(kind)).toBe(true);
+      expect(screen.queryByText(/未确认/) !== null).toBe(written);
+    });
+    it('打了勾的、已取消的不写「未确认」；刚勾上就不写了', async () => {
+      tasks = [task({ ...late, status: 2 }), task({ ...late, id: '2', title: '取消了的', status: 3 })];
+      await show();
+      expect(screen.queryByText(/未确认/)).toBeNull();
+      expect(box().className.trim()).toBe('check');
+      cleanup();
+      tasks = [task(late)];
+      override = (_, init) => { if (init.method === 'PATCH') tasks = [task({ ...late, status: 2 })]; return undefined; };
+      await show();
+      await click(box());
+      expect(screen.queryByText(/未确认/)).toBeNull();
+      expect(box().className.trim()).toBe('check');
+    });
+  });
+
+  it('取消打勾，还没重取到新数据：马上按没打勾显示，过了点的写「未确认」', async () => {
+    tasks = [task({ startTime: '07:00:00', endTime: '07:30:00', status: 2 })];
+    const patch = deferred();
+    override = (_, init) => (init.method === 'PATCH' ? patch.promise : undefined);
+    await show();
+    await click(box());
+    expect(box().classList.contains('unconfirmed')).toBe(true);
+    expect(screen.getByText(/未确认/)).toBeTruthy();
+    await patch.resolve(json({ success: true }));
+  });
+
+  it('只有开始时间的，只写开始', async () => {
+    tasks = [task({ endTime: null })];
+    await show();
+    expect(screen.getByText('10:00 · 约60分钟')).toBeTruthy();
+  });
+
   it('取回失败显示原因和重试，不显示成没有任务', async () => {
     override = (url) => (url.includes('/tasks') ? fail() : undefined);
     await show();
@@ -216,7 +264,7 @@ describe('当天任务', () => {
     override = () => undefined;
     await click(screen.getByRole('button', { name: '重试' }));
     expect(screen.getByText('部门周会')).toBeTruthy();
-    expect(screen.getByRole('button', { name: '24' }).className).toContain('marked');
+    expect(dots('24')).toBe('•');
   });
 
   it('换日期后旧日期迟到的结果不显示', async () => {
@@ -239,6 +287,23 @@ describe('当天任务', () => {
     expect(screen.getByText('部门周会')).toBeTruthy();
   });
 
+  it('圆点：一条 1 个、两条 2 个、三条及以上 3 个', async () => {
+    marks = { '2026-12-03': 1, '2026-12-10': 2, '2026-12-18': 3, '2026-12-19': 8 };
+    await show();
+    expect(['3', '10', '18', '19', '20'].map(dots)).toEqual(['•', '••', '•••', '•••', '']);
+  });
+
+  it('标出今天：选中别的日期还看得出，读屏也念得出；翻到别的月份就没有', async () => {
+    await show();
+    await click(cell('30'));
+    expect(cell('24').className).toBe('today');
+    expect(cell('24').getAttribute('aria-current')).toBe('date');
+    expect(cell('30').className).toBe('on');
+    expect(cell('30').getAttribute('aria-current')).toBeNull();
+    await click(screen.getByRole('button', { name: '下个月' }));
+    expect(document.querySelector('.today')).toBeNull();
+  });
+
   it('快速翻月时迟到的打点不串月', async () => {
     const january = deferred();
     override = (url) => (url.endsWith('month=2027-01') ? january.promise : undefined);
@@ -248,7 +313,7 @@ describe('当天任务', () => {
     await click(screen.getByRole('button', { name: '下个月' }));
     await january.resolve(json({ marks: { '2027-01-05': 1 } }));
     expect(screen.getByText('2027年2月')).toBeTruthy();
-    expect(document.querySelectorAll('.marked')).toHaveLength(0);
+    expect(document.querySelector('.grid')!.textContent).not.toContain('•');
   });
 });
 
@@ -413,7 +478,7 @@ describe('重取和操作失败', () => {
     override = () => undefined;
     await click(screen.getByRole('button', { name: '重试' }));
     expect(alerts()).toBeNull();
-    expect(screen.getByRole('button', { name: '24' }).className).toContain('marked');
+    expect(dots('24')).toBe('•');
   });
 
   it('详情重取失败：保留内容并给出原因和重试', async () => {
```

- [ ] **步骤 2：看着它失败**

运行：`cd web && ./node_modules/.bin/vitest run src/calendar`

预期：10 条失败，都因为还没有这个功能：

- 时间只显示到分钟，并显示进度
- Scenario 过了点没打勾
- 正在进行
- 还没开始
- 没定时间的，今天还不算过
- 取消打勾，还没重取到新数据：马上按没打勾显示，过了点的写「未确认」
- 取回失败显示原因和重试，不显示成没有任务
- 圆点：一条 1 个、两条 2 个、三条及以上 3 个
- 标出今天：选中别的日期还看得出，读屏也念得出；翻到别的月份就没有
- 打点取不到也给出原因和重试

- [ ] **步骤 3：放实现**

```diff
diff --git a/web/src/calendar/Calendar.tsx b/web/src/calendar/Calendar.tsx
index 6a0e435..52b8e2e 100644
--- a/web/src/calendar/Calendar.tsx
+++ b/web/src/calendar/Calendar.tsx
@@ -4,7 +4,7 @@ import { useChat } from '../chat/store';
 import { getLang, t } from '../i18n';
 import { onTap } from '../onTap';
 import { Task } from '../types';
-import { dateKey, hm, monthCells, todayKey } from './model';
+import { dateKey, hm, monthCells, openKind, todayKey } from './model';
 import { TaskCheckbox } from './TaskCheckbox';
 import { useLoad } from './useLoad';
 import { useTaskActions } from './useTaskActions';
@@ -12,7 +12,9 @@ import { useTaskActions } from './useTaskActions';
 export function TaskRow({ task, onChange }: { task: Task; onChange: () => unknown }) {
   const { done, deleted, pending, error, toggle, remove } = useTaskActions(task, onChange);
   if (deleted) return null;
-  const meta = [task.startTime && hm(task.startTime), task.estimatedDurationMin && t('about', { minutes: task.estimatedDurationMin }),
+  const late = !done && task.status !== 3 && openKind(task) === 'unconfirmed'; // 过了点还没打勾
+  const time = task.startTime && hm(task.startTime) + (task.endTime ? `-${hm(task.endTime)}` : '');
+  const meta = [time, task.estimatedDurationMin && t('about', { minutes: task.estimatedDurationMin }),
     task.status === 3 && t('cancelled')].filter(Boolean).join(' · ');
   return (
     <div className="card row">
@@ -20,7 +22,7 @@ export function TaskRow({ task, onChange }: { task: Task; onChange: () => unknow
       <div className="grow">
         <Link className="title" to={`/task/${task.id}`}>
           <div className={done || task.status === 3 ? 'struck' : ''}>{task.title}</div>
-          <div className="weak">{meta}</div>
+          <div className="weak">{late && <span className="warn">{t('unconfirmed')}{meta && ' · '}</span>}{meta}</div>
         </Link>
         {error && <div className="error">{error}</div>}
       </div>
@@ -56,8 +58,14 @@ export function Calendar({ date, setDate }: { date: string; setDate: (d: string)
         {monthCells(month.getFullYear(), month.getMonth()).map((n, i) => {
           if (!n) return <span key={`e${i}`} />;
           const d = `${key}-${String(n).padStart(2, '0')}`;
-          const cls = [d === date && 'on', marks.data?.marks?.[d] && 'marked'].filter(Boolean).join(' ');
-          return <button key={d} className={cls} aria-pressed={d === date} onClick={() => setDate(d)}>{n}</button>;
+          const today = d === todayKey();
+          const cls = [d === date && 'on', today && 'today'].filter(Boolean).join(' ');
+          const count = Math.min(marks.data?.marks?.[d] ?? 0, 3);
+          return (
+            <button key={d} className={cls} aria-pressed={d === date} aria-current={today ? 'date' : undefined} onClick={() => setDate(d)}>
+              {n}<i aria-hidden>{'•'.repeat(count)}</i>
+            </button>
+          );
         })}
       </div>
       <div className="row between">
diff --git a/web/src/calendar/TaskCheckbox.tsx b/web/src/calendar/TaskCheckbox.tsx
index 152756d..9006f5c 100644
--- a/web/src/calendar/TaskCheckbox.tsx
+++ b/web/src/calendar/TaskCheckbox.tsx
@@ -1,11 +1,14 @@
 import { t } from '../i18n';
 import { Task } from '../types';
+import { openKind } from './model';
 
 // 只有未取消的日级任务能勾选
 export function TaskCheckbox({ task, done, disabled, onToggle }: { task: Task; done: boolean; disabled: boolean; onToggle: () => void }) {
   if (task.level !== 4 || task.status === 3) return null;
   return (
-    <input type="checkbox" className="check" checked={done} disabled={disabled} onChange={onToggle}
+    // 没打勾的，颜色看得出是过了点、正在做还是没开始，和手机一样
+    <input type="checkbox" className={done ? 'check' : `check ${openKind(task)}`}
+      checked={done} disabled={disabled} onChange={onToggle}
       aria-label={t(done ? 'checkDone' : 'checkUndo', { title: task.title })} />
   );
 }
diff --git a/web/src/calendar/model.ts b/web/src/calendar/model.ts
index f9951bf..a55c8d3 100644
--- a/web/src/calendar/model.ts
+++ b/web/src/calendar/model.ts
@@ -18,6 +18,9 @@ export function normalize(raw: Record<string, unknown>): Task {
   return camel as Task;
 }
 
+// 没打勾时该是哪一种：过了点、正在做、还没开始。刚取消勾选、还没重取到新数据时，记录里仍写着已完成
+export const openKind = (task: Task) => statusKind({ ...task, status: 1 }, new Date());
+
 export function statusKind(task: Pick<Task, 'status' | 'periodStart' | 'periodEnd' | 'startTime' | 'endTime'>, now: Date) {
   if (task.status === 2) return 'done' as const;
   if (task.status === 3) return 'cancelled' as const;
diff --git a/web/src/theme.css b/web/src/theme.css
index 78c66a7..385af23 100644
--- a/web/src/theme.css
+++ b/web/src/theme.css
@@ -36,10 +36,16 @@ select{font:inherit;color:var(--text2);background:var(--background);border:0;cur
 .switchback{flex:none;color:var(--primary);font-weight:600}
 .grid{display:grid;grid-template-columns:repeat(7,1fr);text-align:center;margin:8px 0 16px}
 .grid button{border-radius:999px;color:var(--text)}.grid button.on{background:var(--primary);color:var(--on-primary)}
-.grid button.marked::after{content:"•";display:block;line-height:6px}.grid button:not(.marked)::after{content:"";display:block;height:6px}
+.grid i{display:block;height:6px;line-height:6px;font-style:normal;letter-spacing:1px}
+.grid button.today:not(.on){background:var(--primary-soft);color:var(--primary);font-weight:600}
 /* 主页两栏和任务详情 */
 .side .grid{gap:2px 0}.side .grid button{padding:4px 0}
-input[type=checkbox].check{width:22px;height:22px;flex:none}
+/* 勾选圈：过了点没打勾是橙色，正在做是主色，还没开始是灰色，打了勾是绿色。写两遍 .check 是为了压过上面这一条 */
+input[type=checkbox].check{appearance:none;display:grid;place-items:center;width:24px;height:24px;padding:0;flex:none;border:2px solid var(--primary);border-radius:50%;background:none;cursor:pointer}
+input.check.check.unconfirmed{border-color:var(--warning)}input.check.check.notStarted{border-color:var(--weak)}
+input.check.check:checked{border-color:var(--success);background:var(--success)}
+.check:checked::after{content:"✓";color:var(--on-primary);font-size:14px;line-height:1}
+input.check:focus-visible{outline:2px solid var(--primary);outline-offset:2px}input.check:disabled{opacity:.5;cursor:default}
 a.title{display:block;color:inherit;overflow-wrap:anywhere}
 .tabs button{flex:1}.tabs button[aria-pressed=true]{color:var(--primary);font-weight:600}
 @media (max-width:899px){.side{flex:1;width:auto;border-right:0}}
```

- [ ] **步骤 4：全部通过**

运行（三条可以同时跑）：`cd web && ./node_modules/.bin/vitest run`、`./node_modules/.bin/tsc -b --noEmit`、`./node_modules/.bin/oxlint`

预期：453 条通过；类型检查和 lint 没有任何输出。对照 `mockups/calendar.html` 编号 5-8，浅色和深色各看一遍；用键盘的空格能勾选，焦点框看得见。

- [ ] **步骤 5：勾上 `tasks.md` 的对应项，提交**

```bash
git commit -m "网页日历：标出今天、圆点个数、结束时间，过了点没打勾的看得出"
```

### Task 3：人回来就重取（tasks.md 1.3）

**文件：**
- 新建：`web/src/comeback.test.tsx`
- 新建：`web/src/comeback.ts`
- 修改：`web/src/App.test.tsx`
- 修改：`web/src/App.tsx`
- 修改：`web/src/calendar/Calendar.tsx`
- 修改：`web/src/chat/Chat.test.tsx`
- 修改：`web/src/chat/chat.test.ts`
- 修改：`web/src/chat/store.tsx`
- 修改：`web/src/pages/Home.tsx`
- 修改：`web/src/pages/PluginDetail.tsx`
- 修改：`web/src/pages/Plugins.tsx`
- 修改：`web/src/pages/Review.tsx`
- 修改：`web/src/pages/Settings.tsx`
- 修改：`web/src/pages/TaskPage.tsx`
- 修改：`web/src/plugins.test.tsx`
- 修改：`web/src/settings.test.tsx`
- 修改：`web/src/testSession.ts`
- 修改：`web/src/testaccount.test.tsx`

**接口：**
- 产出：`comeback.ts` 的 `watchComeback(run)`（App 用一次）、`useComeback(run)`（页面用）、`useChanged(value, run)`（值变了才做，刚画出来的那次不做）；`useChat()` 多一个 `refresh(user?)`，主页给 `user`，才会再看一遍该不该问候。
- 产出：`testSession.ts` 的 `switchTabs()`，测试里模拟切走标签页再切回来。以前的测试只发「又看得见了」，和真浏览器不一样，一起换掉。

- [ ] **步骤 1：放测试**

```diff
diff --git a/web/src/App.test.tsx b/web/src/App.test.tsx
index 61ea511..d19cc00 100644
--- a/web/src/App.test.tsx
+++ b/web/src/App.test.tsx
@@ -3,7 +3,7 @@ import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
 import { MemoryRouter, useLocation } from 'react-router-dom';
 import { App } from './App';
 import { getLang, setLang } from './i18n';
-import { cookie, gone, LOGIN, resetSession, signIn, subOf } from './testSession';
+import { cookie, gone, LOGIN, resetSession, signIn, subOf, switchTabs } from './testSession';
 
 const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
 const fetchMock = vi.fn();
@@ -94,7 +94,7 @@ describe('App', () => {
     await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/users/me', expect.anything()));
     await act(async () => {});
     signIn('u2');
-    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
+    await act(async () => { switchTabs(); });
     await waitFor(() => expect(fetchMock.mock.calls.filter((c) => c[0] === '/api/users/me').length).toBeGreaterThanOrEqual(3));
   });
   describe('按后退回来，浏览器原样恢复了页面', () => {
diff --git a/web/src/chat/Chat.test.tsx b/web/src/chat/Chat.test.tsx
index a29e3de..af08ebd 100644
--- a/web/src/chat/Chat.test.tsx
+++ b/web/src/chat/Chat.test.tsx
@@ -67,9 +67,11 @@ describe('聊天界面', () => {
   });
   afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
 
+  let comeBack: () => void; // 人离开一会儿又回来
   function Page() {
-    const { open } = useChat();
+    const { open, refresh } = useChat();
     useEffect(() => { void open(user); }, [open]);
+    useEffect(() => { comeBack = () => refresh(user); }, [refresh]);
     return <Chat hint="说点什么" />;
   }
   const page = (here = true) => <MemoryRouter><ChatProvider>{here && <Page />}</ChatProvider></MemoryRouter>;
@@ -225,6 +227,22 @@ describe('聊天界面', () => {
     expect(box.scrollTop).toBe(1030);
   });
 
+  it('Scenario 正在往上翻旧消息：离开再回来，多了新消息也停在原处；停在最新处的跟到最新', async () => {
+    history = Array.from({ length: 10 }, (_, i) => msg(i + 1));
+    const { container } = await show();
+    const box = container.querySelector('.msgs') as HTMLElement;
+    await scrollTo(box, 300);
+    history = [...history, msg(11)];
+    await act(async () => comeBack());
+    expect(screen.getByText('m11')).toBeTruthy();
+    expect(box.scrollTop).toBe(300);
+    await scrollTo(box, 600);
+    history = [...history, msg(12)];
+    await act(async () => comeBack());
+    expect(screen.getByText('m12')).toBeTruthy();
+    expect(box.scrollTop).toBe(1200);
+  });
+
   it('加载更早失败后，再滚到顶还能重试', async () => {
     history = Array.from({ length: 30 }, (_, i) => msg(i + 1));
     const { container } = await show();
diff --git a/web/src/chat/chat.test.ts b/web/src/chat/chat.test.ts
index 64813e7..4d19a63 100644
--- a/web/src/chat/chat.test.ts
+++ b/web/src/chat/chat.test.ts
@@ -269,6 +269,30 @@ describe('聊天状态', () => {
     expect(chat.current.error).toBe('');
   });
 
+  it('主页还没打开完人又回来了，这次没取到：打开照常完成，不报错', async () => {
+    seed(1);
+    const chat = setup();
+    let release!: () => void;
+    const slow = new Promise<void>((r) => { release = r; });
+    const normal = fetchMock.getMockImplementation()!;
+    let n = 0;
+    fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
+      if (!url.startsWith('/api/chat/messages')) return normal(url, init);
+      if (++n > 1) return json({}, 500);
+      await slow;
+      return normal(url, init);
+    });
+    await act(async () => {
+      const opened = chat.current.open(user);
+      chat.current.refresh(user);
+      await new Promise((r) => setTimeout(r));
+      release();
+      await opened;
+    });
+    expect(contents(chat)[0]).toBe('m1');
+    expect(chat.current.error).toBe('');
+  });
+
   it('原来没有任何服务端消息时，刷新后按这一页决定是否还有更早的', async () => {
     const chat = setup();
     await act(() => chat.current.open(user));
diff --git a/web/src/comeback.test.tsx b/web/src/comeback.test.tsx
new file mode 100644
index 0000000..41bd3ba
--- /dev/null
+++ b/web/src/comeback.test.tsx
@@ -0,0 +1,306 @@
+import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
+import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
+import { MemoryRouter } from 'react-router-dom';
+import { App } from './App';
+import { setLang, t } from './i18n';
+import { resetSession, signIn, switchTabs } from './testSession';
+
+// 电脑上一直开着网页，这期间手机上改了东西（直接改下面这些变量），人再回来
+const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
+const fetchMock = vi.fn();
+const calls = (part: string) => fetchMock.mock.calls.filter((c) => (c[1]?.method ?? 'GET') === 'GET' && c[0].includes(part)).length;
+type Row = { id: string; title: string; day: string };
+let me: Record<string, unknown>;
+let account = 0; // 主页按账号记住位置，每个用例换一个账号
+let tasks: Row[];
+let messages: { id: string; role: 1 | 2; content: string; createdAt: string }[];
+let balance: number;
+let offline: boolean;
+let gate: Promise<void> | null; // 除了资料，别的请求都等它
+let reply: ReadableStreamDefaultController<Uint8Array>;
+let plugin: Record<string, unknown>;
+let done: number;
+
+const said = (content: string, role: 1 | 2 = 1) => messages.push({ id: `s${messages.length + 1}`, role, content, createdAt: new Date().toISOString() });
+const at = (...x: [number, number, number, number, number?, number?]) => vi.setSystemTime(new Date(x[0], x[1] - 1, x[2], x[3], x[4] ?? 0, x[5] ?? 0));
+const pass = (seconds: number) => vi.setSystemTime(Date.now() + seconds * 1000);
+const settle = () => act(async () => { await new Promise((r) => setTimeout(r)); });
+const fire = async (target: Window | Document, type: string) => { await act(async () => { target.dispatchEvent(new Event(type)); }); await settle(); };
+const touch = () => fire(window, 'pointermove');
+// 去拿手机，过一会儿回来动一下鼠标
+const comeBack = async () => { pass(15); await touch(); };
+const show = async (path = '/') => { render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>); await settle(); };
+const click = async (el: Element) => { await act(async () => { fireEvent.click(el); }); await settle(); };
+const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
+const input = () => screen.getByRole('textbox') as HTMLTextAreaElement;
+const type = (value: string) => fireEvent.change(input(), { target: { value } });
+const text = () => document.body.textContent!;
+const picked = () => document.querySelector('.grid [aria-pressed=true]')?.firstChild?.textContent;
+
+beforeEach(() => {
+  vi.useFakeTimers({ toFake: ['Date'] });
+  at(2026, 12, 24, 8);
+  localStorage.clear();
+  setLang('zh', false);
+  me = {
+    id: `u${++account}`, nickname: '阿明', assistantName: '小白', language: 'zh', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
+    morningGreetingTime: '23:59:00', nightSummaryTime: '23:59:00', sleepStartTime: '23:00', sleepEndTime: '07:00', workStartTime: '09:00', workEndTime: '18:00',
+  };
+  tasks = [{ id: '1', title: '部门周会', day: '2026-12-24' }];
+  messages = [];
+  said('早就说过的话');
+  balance = 10;
+  offline = false;
+  gate = null;
+  done = 27;
+  plugin = {
+    id: 'u-1', name: '体重记录', icon: { glyph: '重', color: '#2563EB' }, intro: '说一句就记下', installed: true, kind: 'recipe', mine: true,
+    needsAccount: false, connection: null, serviceName: null, description: '', dataLocation: '', willDo: ['每天 21:00 手机提醒你'], cannotDo: [],
+  };
+  resetSession();
+  signIn();
+  fetchMock.mockReset();
+  fetchMock.mockImplementation(async (url: string, init: RequestInit = {}) => {
+    if (offline) throw new TypeError('offline');
+    if (gate && url !== '/api/users/me') await gate;
+    const to = new URL(url, 'http://x');
+    const full = (x: Row) => ({ ...x, level: 4, description: null, periodStart: x.day, periodEnd: x.day, startTime: null, endTime: null, estimatedDurationMin: null, status: 1, ancestors: [] });
+    if (to.pathname === '/api/users/me') return json(me);
+    if (to.pathname === '/api/billing/quota') return json({ balance, estimatedReplies: Math.floor(balance / 2) });
+    if (to.pathname === '/api/plugins') return json([plugin]);
+    if (to.pathname === '/api/plugins/u-1') return json(plugin);
+    if (to.pathname === '/api/plugins/daily-cards') return json([{ pluginId: 'news', pluginName: '每日AI新闻', card: { blocks: [{ type: 'text', text: '今天的新闻' }] } }]);
+    if (to.pathname === '/api/tasks/review') return json({ month: '2026-12', previousMonth: null, nextMonth: null, planned: 42, done, percent: 64, periods: [], postponed: [] });
+    if (to.pathname === '/api/tasks/calendar-marks') return json({ marks: {} });
+    if (to.pathname === '/api/tasks/today') return json({ tasks: [] });
+    if (to.pathname === '/api/tasks') return json({ tasks: tasks.filter((x) => x.day === to.searchParams.get('date')).map(full) });
+    if (to.pathname.startsWith('/api/tasks/')) return json(full(tasks.find((x) => to.pathname.endsWith(`/${x.id}`))!));
+    if (to.pathname === '/api/chat/messages' && init.method === 'POST') return new Response(new ReadableStream({ start(c) { reply = c; } }));
+    if (to.pathname === '/api/chat/messages') return json(messages.slice(-20));
+    return json({});
+  });
+  vi.stubGlobal('fetch', fetchMock);
+  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
+});
+afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });
+
+describe('换回来就是最新的', () => {
+  it('Scenario 手机上刚加了任务：回来动一下鼠标，任务和对话都有了；草稿还在，不闪成加载中', async () => {
+    await show();
+    type('写到一半');
+    tasks.push({ id: '2', title: '去接孩子', day: '2026-12-24' });
+    said('今天 16:00 去接孩子');
+    let open!: () => void;
+    gate = new Promise((r) => { open = r; });
+    await comeBack();
+    expect(text()).toContain('部门周会');
+    expect(text()).toContain('早就说过的话');
+    expect(text()).not.toContain('加载中');
+    await act(async () => open());
+    await settle();
+    expect(text()).toContain('去接孩子');
+    expect(text()).toContain('今天 16:00 去接孩子');
+    expect(input().value).toBe('写到一半');
+  });
+
+  it('一直在用（不到 15 秒就碰一下）不重取；键盘、滚轮、手指松开也算碰过', async () => {
+    await show();
+    const before = calls('/api/');
+    for (const x of ['pointermove', 'keydown', 'wheel', 'pointerup', 'pointermove']) { pass(14); await fire(window, x); }
+    expect(calls('/api/')).toBe(before);
+    for (const x of ['pointermove', 'keydown', 'wheel', 'pointerup']) {
+      const n = calls('/tasks?date=');
+      pass(15);
+      await fire(window, x);
+      expect(calls('/tasks?date='), x).toBe(n + 1);
+    }
+  });
+
+  it('切回标签页、换回这个程序马上重取，各算一次；紧接着动鼠标不再取', async () => {
+    await show();
+    const n = calls('/tasks?date=');
+    await act(async () => switchTabs());
+    await settle();
+    await touch();
+    expect(calls('/tasks?date=')).toBe(n + 1);
+    await fire(window, 'blur');
+    await fire(window, 'focus');
+    expect(calls('/tasks?date=')).toBe(n + 2);
+    // 切走再切回标签页：先收到哪个通知都只取一次
+    for (const order of [['blur', 'hidden', 'visible', 'focus'], ['hidden', 'blur', 'focus', 'visible']]) {
+      const before = calls('/tasks?date=');
+      for (const x of order) {
+        if (x === 'hidden' || x === 'visible') Object.defineProperty(document, 'visibilityState', { value: x, configurable: true });
+        await fire(x === 'hidden' || x === 'visible' ? document : window, x === 'hidden' || x === 'visible' ? 'visibilitychange' : x);
+      }
+      expect(calls('/tasks?date='), order.join()).toBe(before + 1);
+    }
+    const last = calls('/tasks?date=');
+    // 在页面里从一个框点到另一个框不算
+    await act(async () => { input().focus(); input().blur(); input().focus(); });
+    expect(calls('/tasks?date=')).toBe(last);
+  });
+
+  it('Scenario 开着过夜：选中今天，照常问候、出每日卡片；当天只出一次', async () => {
+    me = { ...me, morningGreetingTime: '07:00:00', nightSummaryTime: '21:00:00' };
+    at(2026, 12, 24, 22);
+    await show();
+    expect(picked()).toBe('24');
+    tasks.push({ id: '2', title: '圣诞采购', day: '2026-12-25' });
+    at(2026, 12, 25, 8);
+    await touch();
+    expect(picked()).toBe('25');
+    expect(text()).toContain('圣诞采购');
+    expect(screen.getAllByText('今天的新闻')).toHaveLength(2); // 昨天一张，今天一张
+    expect(text().split('早上好')).toHaveLength(2);
+    await comeBack();
+    expect(screen.getAllByText('今天的新闻')).toHaveLength(2);
+    expect(text().split('早上好')).toHaveLength(2);
+  });
+
+  it('点过「今天」那一格的也跟到新的今天；选了别的日期的不动；跨月时月历翻过去', async () => {
+    at(2026, 12, 31, 20);
+    await show();
+    await click(button('30'));
+    await click(button('31'));
+    at(2027, 1, 1, 9);
+    await touch();
+    expect([picked(), screen.queryByText('2027年1月') !== null]).toEqual(['1', true]);
+    await click(button('5'));
+    at(2027, 1, 2, 9);
+    await touch();
+    expect(picked()).toBe('5');
+  });
+
+  it('正翻着别的月份：过了零点也不把月历翻走', async () => {
+    await show();
+    await click(button('下个月'));
+    at(2026, 12, 25, 9);
+    await touch();
+    expect(screen.queryByText('2027年1月')).not.toBeNull();
+  });
+
+  it('正在回复时不取，等回复结束；回复失败也算结束', async () => {
+    for (const ending of ['data: {"type":"done"}\n\n', 'data: {"type":"error","message":"回复失败了"}\n\n']) {
+      await show();
+      type('加一个');
+      await click(button('发送'));
+      const n = calls('/tasks') + calls('/chat') + calls('/billing');
+      tasks.push({ id: `t${tasks.length}`, title: `健身${tasks.length}`, day: '2026-12-24' });
+      said(`手机上说的${tasks.length}`);
+      await comeBack();
+      expect(calls('/tasks') + calls('/chat') + calls('/billing')).toBe(n);
+      await act(async () => { reply.enqueue(new TextEncoder().encode(ending)); reply.close(); });
+      await settle();
+      expect(text()).toContain(`健身${tasks.length - 1}`);
+      expect(text()).toContain(`手机上说的${tasks.length}`);
+      cleanup();
+    }
+  });
+
+  it('断网时回来：旧内容都在，不冒出原因；过 5 秒再动一下就再试，不用等满 15 秒', async () => {
+    await show();
+    offline = true;
+    await comeBack();
+    expect(text()).toContain('部门周会');
+    expect(text()).toContain('早就说过的话');
+    expect(text()).not.toContain(t('errorNetwork'));
+    offline = false;
+    said('网好了');
+    for (let i = 0; i < 4; i++) { pass(1); await touch(); }
+    expect(text()).not.toContain('网好了');
+    pass(1);
+    await touch();
+    expect(text()).toContain('网好了');
+  });
+
+  it('上一句没发出去：原因还留着；它的回答后来有了，原因就没了', async () => {
+    await show();
+    offline = true;
+    type('没网时说的');
+    await click(button('发送'));
+    offline = false;
+    await comeBack();
+    expect(text()).toContain('没网时说的');
+    expect(text()).toContain(t('errorNetwork'));
+    said('没网时说的');
+    said('好的', 2);
+    await comeBack();
+    expect(text().split('没网时说的')).toHaveLength(2);
+    expect(text()).toContain('好的');
+    expect(text()).not.toContain(t('errorNetwork'));
+  });
+
+  it('一开始没取到聊天记录：回来时取到了，原因就没了', async () => {
+    const normal = fetchMock.getMockImplementation()!;
+    fetchMock.mockImplementation(async (url: string, init: RequestInit) => (url.startsWith('/api/chat') ? json({ message: '服务器开小差了' }, 500) : normal(url, init)));
+    await show();
+    expect(text()).toContain('服务器开小差了');
+    fetchMock.mockImplementation(normal);
+    await comeBack();
+    expect(text()).toContain('早就说过的话');
+    expect(text()).not.toContain('服务器开小差了');
+  });
+
+  it('Scenario 在手机上充好了：横幅没了，能直接输入', async () => {
+    balance = 0;
+    await show();
+    expect(input().disabled).toBe(true);
+    balance = 500;
+    await comeBack();
+    expect(screen.queryByText(t('noCreditsBanner'))).toBeNull();
+    expect(input().disabled).toBe(false);
+  });
+
+  it('设置页的点数、复盘的数字、任务详情和它下面的聊天、插件详情也都重取', async () => {
+    await show('/settings');
+    balance = 300;
+    await comeBack();
+    expect(text()).toContain('300 点');
+    cleanup();
+    await show('/review');
+    done = 28;
+    await comeBack();
+    expect(text()).toContain('打勾 28 件');
+    cleanup();
+    await show('/task/1');
+    tasks[0].title = '部门周会改到下午';
+    said('把周会改到下午');
+    await comeBack();
+    expect(text()).toContain('部门周会改到下午');
+    expect(text()).toContain('把周会改到下午');
+    cleanup();
+    await show('/plugins/u-1');
+    plugin.willDo = ['每天 22:00 手机提醒你'];
+    await comeBack();
+    expect(text()).toContain('每天 22:00 手机提醒你');
+  });
+
+  it('账号的语言在手机上改了：没在这个浏览器里选过的跟着变，选过的不变', async () => {
+    await show('/plugins/u-1');
+    me = { ...me, language: 'en' };
+    await comeBack();
+    expect(button('Uninstall')).toBeTruthy();
+    // 插件的文字由服务端按语言给：换好语言再取
+    const last = fetchMock.mock.calls.filter((c) => c[0] === '/api/plugins/u-1').at(-1)!;
+    expect(last[1].headers['Accept-Language']).toBe('en');
+    cleanup();
+    setLang('zh', true);
+    await show('/settings');
+    await comeBack();
+    expect(text()).toContain('设置');
+  });
+
+  it('聊过以后再进任务详情、再回主页，各只取一次', async () => {
+    await show();
+    type('加一个');
+    await click(button('发送'));
+    await act(async () => { reply.enqueue(new TextEncoder().encode('data: {"type":"done"}\n\n')); reply.close(); });
+    await settle();
+    await click(screen.getByRole('link', { name: /部门周会/ }));
+    expect(calls('/api/tasks/1')).toBe(1);
+    const n = calls('/tasks?date=');
+    await click(button('返回'));
+    expect(calls('/tasks?date=')).toBe(n + 1);
+  });
+});
diff --git a/web/src/plugins.test.tsx b/web/src/plugins.test.tsx
index 3ccdc44..a812e02 100644
--- a/web/src/plugins.test.tsx
+++ b/web/src/plugins.test.tsx
@@ -4,7 +4,7 @@ import { useEffect } from 'react';
 import { MemoryRouter, NavigateFunction, useLocation, useNavigate } from 'react-router-dom';
 import { App } from './App';
 import { testMode } from './api';
-import { cookie, gone as redirected, resetSession, signIn as login, subOf } from './testSession';
+import { cookie, gone as redirected, resetSession, signIn as login, subOf, switchTabs } from './testSession';
 import { setLang } from './i18n';
 import { leave } from './plugins/leave';
 import { PluginDetail } from './plugins/types';
@@ -104,7 +104,7 @@ const alert = () => screen.getByRole('alert').textContent;
 const defer = () => { let resolve!: (r: Response) => void; const promise = new Promise<Response>((r) => { resolve = r; }); return { promise, resolve }; };
 const settle = async (slow: ReturnType<typeof defer>, res: Response) => { await act(async () => slow.resolve(res)); await flush(); };
 const offline = () => Promise.reject(new TypeError('offline'));
-const visible = async () => { await act(async () => { document.dispatchEvent(new Event('visibilitychange')); }); await flush(); };
+const visible = async () => { await act(async () => { switchTabs(); }); await flush(); };
 const signIn = (id = 'u1') => { if (id === 't1') testMode.enter(); else login(id); };
 // 别的标签页切到了测试账户、本页还没收到通知
 const swapped = () => testMode.enter();
diff --git a/web/src/settings.test.tsx b/web/src/settings.test.tsx
index ba1f042..2562bcc 100644
--- a/web/src/settings.test.tsx
+++ b/web/src/settings.test.tsx
@@ -4,7 +4,7 @@ import { MemoryRouter, useLocation } from 'react-router-dom';
 import { App } from './App';
 import { AI_AVATARS, USER_AVATARS } from './avatar';
 import { setLang } from './i18n';
-import { cookie, gone, LOGIN, resetSession, signIn, subOf } from './testSession';
+import { cookie, gone, LOGIN, resetSession, signIn, subOf, switchTabs } from './testSession';
 
 const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
 const fetchMock = vi.fn();
@@ -60,7 +60,7 @@ const type = async (el: Element, value: string) => { await act(async () => { fir
 const time = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
 const avatarOf = (el: Element | null) => el?.querySelector('img')?.getAttribute('data-avatar');
 const defer = () => { let resolve!: (r: Response) => void; const promise = new Promise<Response>((r) => { resolve = r; }); return { promise, resolve }; };
-const visible = () => act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
+const visible = () => act(async () => { switchTabs(); });
 const fail = () => Promise.reject(new TypeError('offline'));
 
 beforeEach(() => {
@@ -321,7 +321,7 @@ describe('头像', () => {
     await type(time('工作结束'), '19:00');
     await act(async () => {
       cookie.user = 'u2';
-      document.dispatchEvent(new Event('visibilitychange'));
+      switchTabs();
     });
     await act(async () => {
       get.resolve(json(accounts.u1));
diff --git a/web/src/testSession.ts b/web/src/testSession.ts
index aebeed0..28ce745 100644
--- a/web/src/testSession.ts
+++ b/web/src/testSession.ts
@@ -15,3 +15,10 @@ export const subOf = (init: RequestInit = {}): string =>
   (init.headers as Record<string, string>)?.['X-Test-Account'] ? 't1' : cookie.user!;
 export const inTest = () => { signIn(); testMode.enter(); };
 export const LOGIN = 'https://curryxu.com/api';
+// 切到别的标签页，再切回来。和浏览器一样先后发两次
+export const switchTabs = () => {
+  for (const state of ['hidden', 'visible']) {
+    Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
+    document.dispatchEvent(new Event('visibilitychange'));
+  }
+};
diff --git a/web/src/testaccount.test.tsx b/web/src/testaccount.test.tsx
index 87bc7f9..dcf0c52 100644
--- a/web/src/testaccount.test.tsx
+++ b/web/src/testaccount.test.tsx
@@ -4,7 +4,7 @@ import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
 import { App } from './App';
 import { setLang } from './i18n';
 import { testMode } from './api';
-import { cookie, gone, inTest, LOGIN, resetSession, signIn, subOf } from './testSession';
+import { cookie, gone, inTest, LOGIN, resetSession, signIn, subOf, switchTabs } from './testSession';
 
 const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
 const fetchMock = vi.fn();
@@ -404,7 +404,7 @@ describe('设置页的几处修正', () => {
     await open('/settings');
     await type(screen.getByLabelText('工作结束'), '19:00');
     cookie.user = 'u2';
-    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
+    await act(async () => { switchTabs(); });
     await flush();
     await click(link('别人'));
     await type(screen.getByLabelText('工作结束'), '20:00');
```

- [ ] **步骤 2：看着它失败**

运行：`cd web && ./node_modules/.bin/vitest run src/comeback.test.tsx src/chat src/App.test.tsx src/settings.test.tsx src/plugins.test.tsx src/testaccount.test.tsx`

预期：15 条失败，都因为还没有这个功能：

- Scenario 正在往上翻旧消息：离开再回来，多了新消息也停在原处；停在最新处的跟到最新
- Scenario 手机上刚加了任务：回来动一下鼠标，任务和对话都有了；草稿还在，不闪成加载中
- 一直在用（不到 15 秒就碰一下）不重取；键盘、滚轮、手指松开也算碰过
- 切回标签页、换回这个程序马上重取，各算一次；紧接着动鼠标不再取
- Scenario 开着过夜：选中今天，照常问候、出每日卡片；当天只出一次
- 点过「今天」那一格的也跟到新的今天；选了别的日期的不动；跨月时月历翻过去
- 正在回复时不取，等回复结束；回复失败也算结束
- 断网时回来：旧内容都在，不冒出原因；过 5 秒再动一下就再试，不用等满 15 秒
- 上一句没发出去：原因还留着；它的回答后来有了，原因就没了
- 一开始没取到聊天记录：回来时取到了，原因就没了
- Scenario 在手机上充好了：横幅没了，能直接输入
- 设置页的点数、复盘的数字、任务详情和它下面的聊天、插件详情也都重取
- 账号的语言在手机上改了：没在这个浏览器里选过的跟着变，选过的不变
- 聊过以后再进任务详情、再回主页，各只取一次
- 主页还没打开完人又回来了，这次没取到：打开照常完成，不报错

- [ ] **步骤 3：放实现**

```diff
diff --git a/web/src/App.tsx b/web/src/App.tsx
index efd1fa2..e90dcb5 100644
--- a/web/src/App.tsx
+++ b/web/src/App.tsx
@@ -1,7 +1,8 @@
 import { ReactNode, useCallback, useEffect, useRef, useState } from 'react';
 import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
 import { api, ApiError, logout, onSignedOut, onTestSessionLost, testMode, toLogin } from './api';
-import { t, useLang } from './i18n';
+import { Comebacks, watchComeback } from './comeback';
+import { getLang, hasExplicitLang, setLang, t, useLang } from './i18n';
 import { afterSignIn } from './session';
 import { Settings as SettingsPatch, User } from './types';
 import { ChatProvider } from './chat/store';
@@ -31,6 +32,7 @@ export function App() {
   // 清空测试数据后整页重建；flash 是该显示「已清空」的那个地址
   const [data, setData] = useState<{ v: number; flash?: string }>({ v: 0 });
   const [sent, setSent] = useState(false); // 反馈刚提交成功，回到设置页提示一次
+  const [comebacks, setComebacks] = useState(0);
   const navigate = useNavigate();
   const location = useLocation();
 
@@ -93,21 +95,32 @@ export function App() {
     navigate('/');
     reload();
   }, [navigate, reload]);
+  // 返回 true 表示取到了，而且还是同一个账号
   const refreshUser = useCallback(async () => {
     const id = userId.current;
-    if (id === null) return;
+    if (id === null) return false;
     const asked = ++version.current;
-    const next = await api<User>('/users/me').catch(() => null); // 取不到就继续用现在的
-    if (!next || !current(id)) return;
-    // 在登录页换了账号：整页按新账号重读（和这期间有没有保存无关）
-    if (next.id !== id) goHome();
-    else if (asked === version.current) setUser(next);
+    for (;;) {
+      const next = await api<User>('/users/me').catch(() => null); // 取不到就继续用现在的
+      if (!next || !current(id)) return false;
+      if (next.id !== id) { // 在登录页换了账号：整页按新账号重读（和这期间有没有保存无关）
+        goHome();
+        return false;
+      }
+      if (hasExplicitLang() || next.language === getLang()) {
+        if (asked === version.current) setUser(next);
+        return true;
+      }
+      setLang(next.language, false); // 在手机上换了语言。默认的秘书名字随语言变，再取一次
+    }
   }, [current, goHome]);
-  useEffect(() => {
-    const onVisible = () => { if (document.visibilityState === 'visible') void refreshUser(); };
-    document.addEventListener('visibilitychange', onVisible);
-    return () => document.removeEventListener('visibilitychange', onVisible);
+  // 先确认还是同一个账号，页面上的各块再重取
+  const comeBack = useCallback(async () => {
+    const same = await refreshUser();
+    if (same) setComebacks((n) => n + 1);
+    return same;
   }, [refreshUser]);
+  useEffect(() => watchComeback(comeBack), [comeBack]);
   // 测试数据清空了：账户没变，资料和界面重新加载
   const reloadData = useCallback(async (flash?: string) => {
     await refreshUser();
@@ -139,7 +152,7 @@ export function App() {
     const onShow = (e: PageTransitionEvent) => {
       if (!e.persisted || userId.current === null) return;
       if (testMode.on() !== testing.current) sync();
-      else void refreshUser();
+      else void comeBack();
     };
     window.addEventListener('storage', onStorage);
     window.addEventListener('pageshow', onShow);
@@ -147,7 +160,7 @@ export function App() {
       window.removeEventListener('storage', onStorage);
       window.removeEventListener('pageshow', onShow);
     };
-  }, [navigate, reload, reloadData, refreshUser]);
+  }, [navigate, reload, reloadData, comeBack]);
 
   const signOut = () => void logout().then(signedOut);
 
@@ -178,7 +191,7 @@ export function App() {
   const frame = (page: ReactNode) => (
     <div className={user?.isTestAccount ? 'testmode' : undefined}>
       {user?.isTestAccount && <TestBanner onBack={switchBack} />}
-      {page}
+      <Comebacks value={comebacks}>{page}</Comebacks>
     </div>
   );
 
diff --git a/web/src/calendar/Calendar.tsx b/web/src/calendar/Calendar.tsx
index 52b8e2e..f0ff952 100644
--- a/web/src/calendar/Calendar.tsx
+++ b/web/src/calendar/Calendar.tsx
@@ -1,6 +1,7 @@
-import { useEffect, useState } from 'react';
+import { useState } from 'react';
 import { Link } from 'react-router-dom';
 import { useChat } from '../chat/store';
+import { useChanged } from '../comeback';
 import { getLang, t } from '../i18n';
 import { onTap } from '../onTap';
 import { Task } from '../types';
@@ -33,12 +34,18 @@ export function TaskRow({ task, onChange }: { task: Task; onChange: () => unknow
 
 export function Calendar({ date, setDate }: { date: string; setDate: (d: string) => void }) {
   const [month, setMonth] = useState(() => new Date(`${date}T00:00:00`));
+  // 过了零点，选中的「今天」换成新的一天：月历停在原来那个月的，跟着翻过去
+  const [shown, setShown] = useState(date);
+  if (shown !== date) {
+    setShown(date);
+    if (dateKey(month).slice(0, 7) === shown.slice(0, 7)) setMonth(new Date(`${date}T00:00:00`));
+  }
   const key = dateKey(month).slice(0, 7);
   const marks = useLoad<{ marks: Record<string, number> }>(`/tasks/calendar-marks?month=${key}`);
   const day = useLoad<{ tasks: Task[] }>(`/tasks?date=${date}`);
   const { replies } = useChat();
   const refresh = () => Promise.all([day.reload(), marks.reload()]);
-  useEffect(() => { if (replies) void refresh(); }, [replies]); // eslint-disable-line react-hooks/exhaustive-deps
+  useChanged(replies, refresh);
 
   const locale = getLang() === 'zh' ? 'zh-CN' : 'en-US';
   const move = (n: number) => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + n, 1));
diff --git a/web/src/chat/store.tsx b/web/src/chat/store.tsx
index 8fdf324..c8bda1a 100644
--- a/web/src/chat/store.tsx
+++ b/web/src/chat/store.tsx
@@ -20,13 +20,15 @@ function useChatState(onReset: () => void) {
   const [streaming, setStreaming] = useState(false);
   const [partial, setPartial] = useState('');
   const [status, setStatus] = useState('');
-  const [error, setError] = useState('');
+  const [error, setError] = useState(''); // 上一句为什么没得到回答
+  const [loadError, setLoadError] = useState(''); // 记录为什么没取到，取到就清掉
   const [noCredits, setNoCredits] = useState(false);
-  const [replies, setReplies] = useState(0);
+  const [replies, setReplies] = useState(0); // 回复结束、人回来都加一：任务可能变了
   const draft = useState(''); // 主页输入框：去别的页面再回来还在
   const list = useRef<Message[]>([]); // 与 messages 同步更新，异步回调里读到的总是最新的
   const loaded = useRef(false);
   const busy = useRef(false);
+  const behind = useRef(false); // 回复途中人回来过：回复结束后记录也要重取
   const sent = useRef(0);
   const loading = useRef(false);
   const opening = useRef<Promise<void> | null>(null);
@@ -50,6 +52,7 @@ function useChatState(onReset: () => void) {
     const merged = mergeLatest(list.current, page, initial);
     loaded.current = true;
     update(merged.messages);
+    setLoadError('');
     if (merged.reset) setHasMore(page.length >= 20);
   }, [update]);
   const loadQuota = useCallback(
@@ -110,7 +113,7 @@ function useChatState(onReset: () => void) {
     try {
       await loadLatest();
     } catch (e) {
-      return setError((e as Error).message);
+      return setLoadError((e as Error).message);
     }
     await greet(user, before);
     void fetchDailyCards(user.id); // 不等它：AI 新闻当天第一次生成可能要几十秒
@@ -121,6 +124,30 @@ function useChatState(onReset: () => void) {
     return opening.current;
   }, [enter]);
 
+  // 人回来了：记录、点数，和跟着 replies 走的任务都重取一次；没取到就还用旧的，不提示。
+  // 主页给了 user，再看一遍该不该问候、出每日卡片。正在回复时不取，回复结束再说
+  const refresh = useCallback((user?: User) => {
+    if (busy.current) {
+      behind.current = true;
+      return;
+    }
+    setReplies((n) => n + 1);
+    void loadQuota();
+    const before = sent.current;
+    const latest = loadLatest().then(() => {
+      const last = list.current.findLast((m) => !m.isDailyCard && !m.isProactiveGreeting);
+      if (last?.role === 2) setError(''); // 后来有了回答，没得到回答的原因就过时了
+      return true;
+    }, () => false);
+    if (!user) return;
+    // 主页还没打开完的，它自己会问候
+    opening.current ??= latest.then(async (ok) => {
+      if (!ok) return;
+      await greet(user, before);
+      void fetchDailyCards(user.id);
+    }).finally(() => { opening.current = null; });
+  }, [loadLatest, loadQuota, greet, fetchDailyCards]);
+
   // 返回是否真的补进了更早的消息
   const loadOlder = useCallback(async () => {
     const first = list.current.find((m) => !isLocal(m));
@@ -132,9 +159,10 @@ function useChatState(onReset: () => void) {
       if (list.current.find((m) => !isLocal(m))?.id !== first.id) return false;
       update([...page, ...list.current]);
       setHasMore(page.length >= 20);
+      setLoadError('');
       return page.length > 0;
     } catch (e) {
-      setError((e as Error).message);
+      setLoadError((e as Error).message);
       return false;
     } finally {
       loading.current = false;
@@ -149,6 +177,7 @@ function useChatState(onReset: () => void) {
     setStreaming(true);
     setPartial('');
     setError('');
+    setLoadError('');
     let text = '';
     let finished = false;
     let failed = false;
@@ -189,13 +218,16 @@ function useChatState(onReset: () => void) {
     setStatus('');
     setReplies((n) => n + 1);
     void loadQuota();
-    if (finished || reset) await loadLatest().catch((e: Error) => setError(e.message));
+    if (finished || reset || behind.current) {
+      behind.current = false;
+      await loadLatest().catch((e: Error) => setLoadError(e.message));
+    }
     if (turn !== sent.current) return; // 重读时又问了一句，等那一句
     ended.current = turn; // 重读完才算：只带卡片、没有文字的回答，这时才进列表
     placeDaily.current();
   }, [loadLatest, loadQuota, append, update, onReset, draft[1]]); // eslint-disable-line react-hooks/exhaustive-deps
 
-  return { messages, hasMore, streaming, partial, status, error, noCredits, replies, draft, open, loadOlder, send, setVisible };
+  return { messages, hasMore, streaming, partial, status, error: error || loadError, noCredits, replies, draft, open, refresh, loadOlder, send, setVisible };
 }
 
 const ChatContext = createContext<ReturnType<typeof useChatState> | null>(null);
diff --git a/web/src/comeback.ts b/web/src/comeback.ts
new file mode 100644
index 0000000..d92b89a
--- /dev/null
+++ b/web/src/comeback.ts
@@ -0,0 +1,55 @@
+import { createContext, useContext, useEffect, useRef } from 'react';
+
+// 人回来了：切回这个标签页、换回这个程序；或者页面一直开着，一阵没碰过又动了一下（比如刚拿手机加了任务）
+const AWAY = 15_000;
+const RETRY = 5_000;
+
+// run 返回 false 表示没取到（电脑刚唤醒，网还没连上）：过几秒再动就再来一次，不用等满 AWAY
+export function watchComeback(run: () => Promise<boolean>): () => void {
+  let due = Date.now() + AWAY; // 到了这个时候再动，就算回来
+  let failed = false;
+  let away = false; // 切走了标签页，或者换到了别的程序
+  const back = async () => {
+    due = Date.now() + AWAY;
+    failed = away = false;
+    if (await run()) return;
+    failed = true;
+    due = Date.now() + RETRY;
+  };
+  const touch = () => {
+    if (Date.now() >= due) void back();
+    else if (!failed) due = Date.now() + AWAY;
+  };
+  const leave = () => { away = true; };
+  // 切回标签页时两种通知都会来，先后不定，只算一次
+  const arrive = () => { if (away && document.visibilityState === 'visible') void back(); };
+  const visibility = () => (document.visibilityState === 'visible' ? arrive() : leave());
+  // 触屏用松开，不用按下：按下就取的话，结果可能赶在点击之前回来，列表一挪就点到别的
+  const touches = ['pointermove', 'pointerup', 'keydown', 'wheel'];
+  touches.forEach((x) => window.addEventListener(x, touch, { capture: true, passive: true }));
+  document.addEventListener('visibilitychange', visibility);
+  window.addEventListener('blur', leave);
+  window.addEventListener('focus', arrive);
+  return () => {
+    touches.forEach((x) => window.removeEventListener(x, touch, { capture: true }));
+    document.removeEventListener('visibilitychange', visibility);
+    window.removeEventListener('blur', leave);
+    window.removeEventListener('focus', arrive);
+  };
+}
+
+// value 变了才做；刚画出来的那次不做，页面自己会取
+export function useChanged(value: number, run: () => unknown) {
+  const seen = useRef(value);
+  const latest = useRef(run);
+  useEffect(() => { latest.current = run; });
+  useEffect(() => {
+    if (seen.current === value) return;
+    seen.current = value;
+    void latest.current();
+  }, [value]);
+}
+
+// App 每确认一次「人回来了，还是同一个账号」就加一，页面上的各块据此重取
+export const Comebacks = createContext(0);
+export const useComeback = (run: () => unknown) => useChanged(useContext(Comebacks), run);
diff --git a/web/src/pages/Home.tsx b/web/src/pages/Home.tsx
index 4a26596..0f192b3 100644
--- a/web/src/pages/Home.tsx
+++ b/web/src/pages/Home.tsx
@@ -6,6 +6,7 @@ import { Calendar } from '../calendar/Calendar';
 import { todayKey } from '../calendar/model';
 import { Chat } from '../chat/Chat';
 import { useChat } from '../chat/store';
+import { useComeback } from '../comeback';
 import { t } from '../i18n';
 import { User } from '../types';
 
@@ -30,11 +31,12 @@ export function Home({ user }: { user: User }) {
   const [view, setView] = useState<View>(() => (saved.userId === user.id ? saved : { tab: 'chat' }));
   useEffect(() => { saved = { ...view, userId: user.id }; }, [view, user.id]);
   const { tab, date = todayKey() } = view;
-  const { open, draft } = useChat();
+  const { open, refresh, draft } = useChat();
   // 资料刷新不重新问候：只在进主页时读一次最新的
   const latest = useRef(user);
   useEffect(() => { latest.current = user; });
   useEffect(() => { void open(latest.current); }, [open, user.id]);
+  useComeback(() => refresh(user));
 
   return (
     <div className="app">
@@ -68,7 +70,7 @@ export function Home({ user }: { user: User }) {
       {/* 两栏各占固定位置，跨过 900 像素时不重建 */}
       <div className="cols">
         {(wide || tab === 'calendar') && (
-          <div className="side"><Calendar date={date} setDate={(d) => setView((v) => ({ ...v, date: d }))} /></div>
+          <div className="side"><Calendar date={date} setDate={(d) => setView((v) => ({ ...v, date: d === todayKey() ? undefined : d }))} /></div>
         )}
         {(wide || tab === 'chat') && (
           <Chat user={user} context={wide ? { type: 'calendar', date } : undefined} hint={t(wide ? 'hintDay' : 'inputHint')} draft={draft} />
diff --git a/web/src/pages/PluginDetail.tsx b/web/src/pages/PluginDetail.tsx
index 3711c30..cf7b618 100644
--- a/web/src/pages/PluginDetail.tsx
+++ b/web/src/pages/PluginDetail.tsx
@@ -2,6 +2,7 @@ import { useEffect, useRef, useState } from 'react';
 import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
 import { api } from '../api';
 import { useLoad } from '../calendar/useLoad';
+import { useComeback } from '../comeback';
 import { Confirm } from '../Confirm';
 import { Key, t } from '../i18n';
 import { leave } from '../plugins/leave';
@@ -21,6 +22,7 @@ function Detail({ id }: { id: string }) {
   const path = `/plugins/${encodeURIComponent(id)}`;
   const { data, error, status, reload } = useLoad<Info>(path);
   const { busy, error: failure, run, reset, mine } = useAction();
+  useComeback(() => { if (!busy) void reload(); }); // 正在装卸的，做完自己会重取
   const [connect, setConnect] = useConnectResult();
   const [asking, setAsking] = useState<'uninstall' | 'disconnect' | 'remove' | null>(null);
   const [outdated, setOutdated] = useState<Info>(); // 断开或卸载已经成功、还没重取到新的那份
diff --git a/web/src/pages/Plugins.tsx b/web/src/pages/Plugins.tsx
index 2b83f13..368d835 100644
--- a/web/src/pages/Plugins.tsx
+++ b/web/src/pages/Plugins.tsx
@@ -1,7 +1,8 @@
-import { useEffect, useState } from 'react';
+import { useState } from 'react';
 import { Link, useLocation, useNavigate } from 'react-router-dom';
 import { api } from '../api';
 import { useLoad } from '../calendar/useLoad';
+import { useComeback } from '../comeback';
 import { Dialog } from '../Dialog';
 import { t } from '../i18n';
 import { PluginIcon, PluginStatus, PluginTags } from '../plugins/PluginIcon';
@@ -18,13 +19,8 @@ export function Plugins() {
   const navigate = useNavigate();
   const [asking, setAsking] = useState<PluginSummary | null>(null); // 点开的那个读不出来的插件
   const [target, setTarget] = useState(''); // 最近一次删的是哪个，失败原因显示在它那一行
-  const { busy, error: failure, run, mine } = useAction();
-  // 可能刚在手机上装过
-  useEffect(() => {
-    const onVisible = () => { if (document.visibilityState === 'visible' && mine()) void reload(); };
-    document.addEventListener('visibilitychange', onVisible);
-    return () => document.removeEventListener('visibilitychange', onVisible);
-  }, [mine, reload]);
+  const { busy, error: failure, run } = useAction();
+  useComeback(() => { if (!busy) void reload(); }); // 可能刚在手机上装过
 
   // 失败也重取：可能已经在手机上删掉了
   const remove = (id: string) => run(async (live) => {
diff --git a/web/src/pages/Review.tsx b/web/src/pages/Review.tsx
index fc7f957..b84c946 100644
--- a/web/src/pages/Review.tsx
+++ b/web/src/pages/Review.tsx
@@ -1,5 +1,6 @@
 import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
 import { useLoad } from '../calendar/useLoad';
+import { useComeback } from '../comeback';
 import { getLang, Key, t } from '../i18n';
 import { PageHeader } from './PageHeader';
 
@@ -25,6 +26,7 @@ export function Review() {
   // 正在看的月份写在地址里：从任务详情返回、刷新，都还是这个月。没写就由服务端按用户时区给当月
   const month = useSearchParams()[0].get('month');
   const { data, error, reload } = useLoad<MonthlyReview>(`/tasks/review${month ? `?month=${encodeURIComponent(month)}` : ''}`);
+  useComeback(reload);
   const first = new Date(`${data?.month ?? month}-01T00:00:00`); // 还没取到时先写要去的月份；地址里写错了就不写
   // 翻月换掉当前地址，按一次返回就离开这一页
   const arrow = (label: Key, sign: string, to?: string | null) => (
diff --git a/web/src/pages/Settings.tsx b/web/src/pages/Settings.tsx
index 847ae50..114ae9a 100644
--- a/web/src/pages/Settings.tsx
+++ b/web/src/pages/Settings.tsx
@@ -3,6 +3,7 @@ import { Link } from 'react-router-dom';
 import { api, deleteAccount, LOGIN_URL } from '../api';
 import { AI_AVATARS, Avatar, AvatarKind, USER_AVATARS } from '../avatar';
 import { useLoad } from '../calendar/useLoad';
+import { useComeback } from '../comeback';
 import { Confirm } from '../Confirm';
 import { Dialog } from '../Dialog';
 import { getLang, Key, Lang, setLang, t } from '../i18n';
@@ -37,6 +38,7 @@ export function Settings({ user, save, onLogout, onDeleted, onSwitchToTest, onSw
   useEffect(() => { onNoticeShown?.(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
   const quota = useLoad<{ balance: number; estimatedReplies: number }>('/billing/quota');
   const plugins = useLoad<PluginSummary[]>('/plugins');
+  useComeback(() => Promise.all([quota.reload(), plugins.reload()]));
   const close = () => setOpen(null);
   const show = (what: Open) => { setError(''); setNotice(''); setOpen(what); };
   const apply = (patch: Patch) => {
diff --git a/web/src/pages/TaskPage.tsx b/web/src/pages/TaskPage.tsx
index 7d129ef..e8616de 100644
--- a/web/src/pages/TaskPage.tsx
+++ b/web/src/pages/TaskPage.tsx
@@ -6,6 +6,7 @@ import { useLoad } from '../calendar/useLoad';
 import { useTaskActions } from '../calendar/useTaskActions';
 import { Chat } from '../chat/Chat';
 import { useChat } from '../chat/store';
+import { useChanged, useComeback } from '../comeback';
 import { CopyButton } from '../copy';
 import { getLang, t } from '../i18n';
 import { Task, User } from '../types';
@@ -31,9 +32,10 @@ function Detail({ id, user }: { id: string; user: User }) {
   const back = () => (key === 'default' ? navigate('/', { replace: true }) : navigate(-1));
   const valid = /^\d{1,18}$/.test(id);
   const detail = useLoad<Task & { ancestors?: Record<string, unknown>[]; error?: string }>(valid ? `/tasks/${id}` : null);
-  const { replies, open, messages } = useChat();
+  const { replies, open, refresh, messages } = useChat();
   useEffect(() => { if (!messages.length) void open(user); }, []); // eslint-disable-line react-hooks/exhaustive-deps
-  useEffect(() => { if (replies) void detail.reload(); }, [replies]); // eslint-disable-line react-hooks/exhaustive-deps
+  useChanged(replies, detail.reload);
+  useComeback(() => refresh());
 
   const task = detail.data && !detail.data.error ? detail.data : null;
   const { done, deleted, pending, error, toggle, remove } = useTaskActions(task, detail.reload, back);
```

- [ ] **步骤 4：全部通过**

运行（三条可以同时跑）：`cd web && ./node_modules/.bin/vitest run`、`./node_modules/.bin/tsc -b --noEmit`、`./node_modules/.bin/oxlint`

预期：469 条通过；类型检查和 lint 没有任何输出。

- [ ] **步骤 5：勾上 `tasks.md` 的对应项，提交**

```bash
git commit -m "网页：人回来就重取，过了零点跟到新的一天"
```

### Task 4：输入框、回车和消息时间（tasks.md 1.4）

**文件：**
- 新建：`web/src/chat/Composer.tsx`
- 新建：`web/src/chat/time.ts`
- 修改：`web/src/chat/Chat.test.tsx`
- 修改：`web/src/chat/Chat.tsx`
- 修改：`web/src/i18n.ts`
- 修改：`web/src/theme.css`

**接口：**
- 产出：`Composer`（`{ context, hint, draft }`）和类型 `Draft`；`messageTime(createdAt, now?)`。`Chat` 的参数不变。

- [ ] **步骤 1：放测试**

```diff
diff --git a/web/src/chat/Chat.test.tsx b/web/src/chat/Chat.test.tsx
index af08ebd..1c1b23d 100644
--- a/web/src/chat/Chat.test.tsx
+++ b/web/src/chat/Chat.test.tsx
@@ -8,6 +8,7 @@ import { PluginBlock, PluginCardRecord } from '../plugins/types';
 import { shouldSend } from '../shouldSend';
 import { Message, User } from '../types';
 import { Chat, MessageText } from './Chat';
+import { messageTime } from './time';
 import { ChatProvider, useChat } from './store';
 
 describe('聊天呈现', () => {
@@ -26,6 +27,26 @@ describe('聊天呈现', () => {
   });
 });
 
+describe('消息时间，和手机一样写', () => {
+  const now = new Date(2026, 11, 28, 9, 30);
+  const at = (...x: [number, number, number, number, number]) => messageTime(new Date(x[0], x[1] - 1, x[2], x[3], x[4]).toISOString(), now);
+  it.each([
+    ['今天只写钟点', [2026, 12, 28, 0, 5], '00:05', '00:05'],
+    ['Scenario 昨天的消息', [2026, 12, 27, 14, 5], '昨天 14:05', 'Yesterday 14:05'],
+    ['前天起写月日', [2026, 12, 26, 23, 59], '12月26日 23:59', 'Dec 26 23:59'],
+    ['不是今年的带年份', [2025, 12, 31, 8, 0], '2025年12月31日 08:00', 'Dec 31, 2025 08:00'],
+  ] as const)('%s', (_, when, zh, en) => {
+    setLang('zh', false);
+    expect(at(...(when as unknown as [number, number, number, number, number]))).toBe(zh);
+    setLang('en', false);
+    expect(at(...(when as unknown as [number, number, number, number, number]))).toBe(en);
+  });
+  it('元旦那天看昨晚的消息：写昨天，不写年份', () => {
+    setLang('zh', false);
+    expect(messageTime(new Date(2026, 11, 31, 22, 0).toISOString(), new Date(2027, 0, 1, 9))).toBe('昨天 22:00');
+  });
+});
+
 describe('聊天界面', () => {
   const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
   const msg = (n: number, extra: Partial<Message> = {}): Message =>
@@ -34,6 +55,7 @@ describe('聊天界面', () => {
   let history: Message[];
   let dailyCards: PluginCardRecord[] | Promise<PluginCardRecord[]>;
   let balance: number;
+  let touchOnly: boolean;
   let push: (event: object) => void;
   let end: () => void;
   const fetchMock = vi.fn();
@@ -47,6 +69,8 @@ describe('聊天界面', () => {
     history = [msg(1)];
     dailyCards = [];
     balance = 10;
+    touchOnly = false;
+    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(hover: none) and (pointer: coarse)' && touchOnly }));
     fetchMock.mockReset();
     fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
       if (url === '/api/billing/quota') return json({ balance });
@@ -105,6 +129,35 @@ describe('聊天界面', () => {
     expect(button().disabled).toBe(false);
   });
 
+  it('Scenario 手机浏览器里分行写：只有触屏时回车换行，点「发送」才发出去', async () => {
+    touchOnly = true;
+    await show();
+    type('第一行');
+    expect(fireEvent.keyDown(input(), { key: 'Enter', keyCode: 13 })).toBe(true); // 没拦下来，浏览器会换行
+    expect(sends()).toHaveLength(0);
+    type('第一行\n第二行');
+    await act(async () => { fireEvent.click(button()); });
+    expect(JSON.parse(sends()[0][1].body).content).toBe('第一行\n第二行');
+  });
+
+  it('用键盘的：回车被拦下来，不会多出一个空行', async () => {
+    await show();
+    type('你好');
+    let kept!: boolean;
+    await act(async () => { kept = fireEvent.keyDown(input(), { key: 'Enter', keyCode: 13 }); });
+    expect(kept).toBe(false);
+    expect(sends()).toHaveLength(1);
+  });
+
+  it('输入框跟着内容长高：垫在下面撑高度的那一份和框里的字一样，发出去以后变回一行', async () => {
+    await show();
+    const sizer = () => input().parentElement!.dataset.text;
+    type('一\n二\n三');
+    expect(sizer()).toBe('一\n二\n三');
+    await act(async () => { fireEvent.click(button()); });
+    expect(sizer()).toBe('');
+  });
+
   it('超过 500 字：提示、不发请求、保留草稿', async () => {
     await show();
     const long = '字'.repeat(501);
```

- [ ] **步骤 2：看着它失败**

运行：`cd web && ./node_modules/.bin/vitest run src/chat/Chat.test.tsx`

预期：`Chat.test.tsx` 整个跑不起来，因为 `./time` 还不存在。先放一个只返回原文的空壳 `web/src/chat/time.ts` 再跑一次，这 7 条要失败：今天只写钟点、昨天的消息、前天起写月日、不是今年的带年份、元旦那天看昨晚的消息、手机浏览器里分行写、输入框跟着内容长高。

- [ ] **步骤 3：放实现**

```diff
diff --git a/web/src/chat/Chat.tsx b/web/src/chat/Chat.tsx
index b90b26d..7d28de9 100644
--- a/web/src/chat/Chat.tsx
+++ b/web/src/chat/Chat.tsx
@@ -2,11 +2,12 @@ import { ReactNode, Ref, useCallback, useEffect, useLayoutEffect, useRef, useSta
 import { Avatar } from '../avatar';
 import { dateKey } from '../calendar/model';
 import { CopyButton } from '../copy';
-import { getLang, t } from '../i18n';
+import { t } from '../i18n';
 import { PluginCard } from '../plugins/PluginCard';
-import { shouldSend } from '../shouldSend';
 import { Context, Message, User } from '../types';
+import { Composer, Draft } from './Composer';
 import { useChat } from './store';
+import { messageTime } from './time';
 
 export function MessageText({ text }: { text: string }) {
   return (
@@ -22,8 +23,6 @@ export function MessageText({ text }: { text: string }) {
 }
 
 function Bubble({ message, user, ref }: { message: Message; user?: User; ref?: Ref<HTMLDivElement> }) {
-  const when = new Date(message.createdAt).toLocaleString(getLang() === 'zh' ? 'zh-CN' : 'en-US',
-    { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
   return (
     <div className={message.role === 1 ? 'msg me' : 'msg'} ref={ref}>
       {message.role !== 1 && <Avatar kind="assistant" id={user?.assistantAvatar} size={32} />}
@@ -31,7 +30,7 @@ function Bubble({ message, user, ref }: { message: Message; user?: User; ref?: R
         {message.isProactiveGreeting && <div className="weak">{t('smartGreeting')}</div>}
         {message.content && (message.role === 1 ? message.content : <MessageText text={message.content} />)}
         {message.pluginCards?.map((record, i) => <PluginCard key={i} record={record} daily={message.isDailyCard} />)}
-        <span style={{ fontSize: 11, opacity: 0.6, display: 'block' }}>{when}</span>
+        <span style={{ fontSize: 11, opacity: 0.6, display: 'block' }}>{messageTime(message.createdAt)}</span>
         {message.content && <CopyButton text={message.content} />}
       </div>
       {message.role === 1 && <Avatar kind="user" id={user?.userAvatar} size={32} />}
@@ -45,12 +44,9 @@ const HEAD = 80; // 每日卡片至少露出这么高，看得到插件名和标
 const newest = (el: HTMLElement, card: HTMLElement | null, above: HTMLElement | null) =>
   card ? Math.max(above?.offsetTop ?? 0, card.offsetTop + HEAD - el.clientHeight) : el.scrollHeight;
 
-type Draft = [string, (value: string) => void];
-export function Chat({ context, hint, draft: kept, user }: { context?: Context; hint: string; draft?: Draft; user?: User }) {
+export function Chat({ context, hint, draft, user }: { context?: Context; hint: string; draft?: Draft; user?: User }) {
   const chat = useChat();
   const own = useState('');
-  const [draft, setDraft] = kept ?? own;
-  const [warning, setWarning] = useState('');
   const box = useRef<HTMLDivElement>(null);
   const anchor = useRef<{ el: HTMLElement; top: number } | null>(null); // 加载更早前的第一条消息及其位置
   const stick = useRef(true); // 停在最新处时才跟着新内容滚
@@ -92,6 +88,8 @@ export function Chat({ context, hint, draft: kept, user }: { context?: Context;
   const tail = chat.messages.findLastIndex((m) => !m.isDailyCard || day(m) !== day(last)) + 1;
   const aboveId = chat.messages[tail - 1]?.id;
 
+  // 刚发出一句：翻着旧消息的也回到最新处
+  useLayoutEffect(() => { if (chat.streaming) stick.current = true; }, [chat.streaming]);
   useLayoutEffect(follow, [follow, last?.id, aboveId, chat.partial, chat.error]);
   useLayoutEffect(() => {
     // 原来的第一条下移了多少就滚多少，阅读位置不动；下面同时变长不影响
@@ -100,16 +98,6 @@ export function Chat({ context, hint, draft: kept, user }: { context?: Context;
     anchor.current = null;
   }, [firstId]);
 
-  const submit = () => {
-    const text = draft.trim();
-    if (!text || chat.streaming || chat.noCredits) return;
-    if (text.length > 500) return setWarning(t('tooLong'));
-    setDraft('');
-    setWarning('');
-    stick.current = true;
-    void chat.send(text, context);
-  };
-
   const rows: ReactNode[] = chat.messages.map((m, i) =>
     <Bubble key={m.id} message={m} user={user} ref={i === tail ? card : i === tail - 1 ? above : undefined} />);
   // 正在输出的回答、出错的原因接着上面的问题，不能跟在每日卡片后面：那里在画面外
@@ -138,18 +126,7 @@ export function Chat({ context, hint, draft: kept, user }: { context?: Context;
       }}>
         {rows}
       </div>
-      {warning && <div className="banner">{warning}</div>}
-      <div className="composer">
-        <textarea rows={1} aria-label={hint} value={draft} disabled={chat.noCredits}
-          placeholder={chat.noCredits ? t('noCreditsHint') : hint}
-          onChange={(e) => { setDraft(e.target.value); setWarning(''); }}
-          onKeyDown={(e) => {
-            if (!shouldSend({ key: e.key, shiftKey: e.shiftKey, isComposing: e.nativeEvent.isComposing, keyCode: e.keyCode })) return;
-            e.preventDefault();
-            submit();
-          }} />
-        <button className="primary" disabled={chat.streaming || chat.noCredits} onClick={submit}>{t('send')}</button>
-      </div>
+      <Composer context={context} hint={hint} draft={draft ?? own} />
     </div>
   );
 }
diff --git a/web/src/chat/Composer.tsx b/web/src/chat/Composer.tsx
new file mode 100644
index 0000000..2de7bfc
--- /dev/null
+++ b/web/src/chat/Composer.tsx
@@ -0,0 +1,42 @@
+import { useState } from 'react';
+import { t } from '../i18n';
+import { shouldSend } from '../shouldSend';
+import { Context } from '../types';
+import { useChat } from './store';
+
+export type Draft = [string, (value: string) => void];
+
+// 只有触屏的设备，键盘按不出 Shift 加回车：回车就是换行，点「发送」才发
+const touchOnly = () => matchMedia('(hover: none) and (pointer: coarse)').matches;
+
+export function Composer({ context, hint, draft: [draft, setDraft] }: { context?: Context; hint: string; draft: Draft }) {
+  const { send, streaming, noCredits } = useChat();
+  const [warning, setWarning] = useState('');
+  const submit = () => {
+    const text = draft.trim();
+    if (!text || streaming || noCredits) return;
+    if (text.length > 500) return setWarning(t('tooLong'));
+    setDraft('');
+    setWarning('');
+    void send(text, context);
+  };
+  return (
+    <>
+      {warning && <div className="banner">{warning}</div>}
+      <div className="composer">
+        {/* data-text 垫在输入框下面，把它撑到和内容一样高 */}
+        <div className="grower" data-text={draft}>
+          <textarea rows={1} aria-label={hint} value={draft} disabled={noCredits} placeholder={noCredits ? t('noCreditsHint') : hint}
+            onChange={(e) => { setDraft(e.target.value); setWarning(''); }}
+            onKeyDown={(e) => {
+              const enter = { key: e.key, shiftKey: e.shiftKey, isComposing: e.nativeEvent.isComposing, keyCode: e.keyCode };
+              if (!shouldSend(enter) || touchOnly()) return;
+              e.preventDefault();
+              submit();
+            }} />
+        </div>
+        <button className="primary" disabled={streaming || noCredits} onClick={submit}>{t('send')}</button>
+      </div>
+    </>
+  );
+}
diff --git a/web/src/chat/time.ts b/web/src/chat/time.ts
new file mode 100644
index 0000000..4683d39
--- /dev/null
+++ b/web/src/chat/time.ts
@@ -0,0 +1,12 @@
+import { dateKey } from '../calendar/model';
+import { getLang, t } from '../i18n';
+
+// 和手机 message_bubble.dart 的 formatMessageTime 一样：今天只写钟点，昨天写「昨天」，不是今年的带年份
+export function messageTime(createdAt: string, now = new Date()): string {
+  const at = new Date(createdAt);
+  const time = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
+  if (dateKey(at) === dateKey(now)) return time;
+  if (dateKey(at) === dateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) return t('chatTimeYesterday', { time });
+  const year = at.getFullYear() === now.getFullYear() ? undefined : 'numeric';
+  return `${at.toLocaleDateString(getLang() === 'zh' ? 'zh-CN' : 'en-US', { year, month: 'short', day: 'numeric' })} ${time}`;
+}
diff --git a/web/src/i18n.ts b/web/src/i18n.ts
index 8baf5b6..94d43ae 100644
--- a/web/src/i18n.ts
+++ b/web/src/i18n.ts
@@ -64,7 +64,7 @@ const zh = {
   connectDenied: '你在{service}里取消了授权', connectUnavailable: '{service}暂时连不上，请稍后再试',
   connectSetupFailed: '在{service}里准备笔记表失败，请稍后重试', connectExpired: '链接已失效，请重新连接',
   // 下面的键和手机 frontend/lib/l10n/ 里的同名，文字也一样
-  settingsReviewHint: '按月看完成情况和延期', settingsEstimatedReplies: '≈ {count} 条 AI 回复', pluginsInstalledCount: '{count} 个插件',
+  chatTimeYesterday: '昨天 {time}', settingsReviewHint: '按月看完成情况和延期', settingsEstimatedReplies: '≈ {count} 条 AI 回复', pluginsInstalledCount: '{count} 个插件',
   reviewTitle: '复盘', reviewSoFar: '到今天为止', reviewTotal: '安排 {planned} 件，打勾 {done} 件',
   reviewHintNow: '今天还没打勾的先不算。做了但忘了打勾的，去日历补上，这里会跟着变。',
   reviewHintPast: '做了但忘了打勾的，去日历补上，这里会跟着变。', reviewPeriodsTitle: '什么时候最容易做完',
@@ -153,7 +153,7 @@ const en: Record<Key, string> = {
   connectUnavailable: '{service} is temporarily unavailable. Please try again later',
   connectSetupFailed: "Couldn't set things up in {service}. Please try again later",
   connectExpired: 'The link has expired. Please connect again',
-  settingsReviewHint: 'What you finished and postponed each month',
+  chatTimeYesterday: 'Yesterday {time}', settingsReviewHint: 'What you finished and postponed each month',
   settingsEstimatedReplies: '≈ {count, plural, one{{count} AI reply} other{{count} AI replies}}',
   pluginsInstalledCount: '{count, plural, one{{count} plugin} other{{count} plugins}}',
   reviewTitle: 'Review', reviewSoFar: 'So far this month', reviewTotal: '{planned} planned, {done} checked off',
diff --git a/web/src/theme.css b/web/src/theme.css
index 385af23..4c060ed 100644
--- a/web/src/theme.css
+++ b/web/src/theme.css
@@ -27,7 +27,11 @@ select{font:inherit;color:var(--text2);background:var(--background);border:0;cur
 .bubble{max-width:76%;padding:10px 14px;border-radius:20px;background:var(--card);border:1px solid var(--border);white-space:pre-wrap;overflow-wrap:anywhere}
 .me .bubble{background:var(--primary);color:var(--on-primary);border-color:var(--primary)}
 .taskline{display:flex;gap:8px;background:var(--subtle);border-left:3px solid var(--primary);border-radius:8px;padding:6px 10px;margin:2px 0}
-.composer{display:flex;gap:8px;padding:12px;border-top:1px solid var(--border)}.composer button{flex:none}.composer textarea{resize:none;border-radius:20px}
+.composer{display:flex;align-items:flex-end;gap:8px;padding:12px;border-top:1px solid var(--border)}.composer button{flex:none}
+/* 输入框和垫着的那一份放在同一格里，一样的字、一样的折行：内容多高就多高，最多 4 行，再多在框里滚 */
+.grower{flex:1;min-width:0;display:grid;max-height:116px}.grower>*,.grower::after{grid-area:1/1;min-width:0}
+.grower textarea{resize:none;border-radius:20px;max-height:116px}
+.grower::after{content:attr(data-text) " ";visibility:hidden;overflow:hidden;white-space:pre-wrap;overflow-wrap:anywhere;padding:12px;border:1px solid}
 .banner{background:var(--warning-soft);padding:8px 16px;font-size:13px}
 /* 测试模式：横条占掉顶部，页面用剩下的高度 */
 .testmode{height:100dvh;display:flex;flex-direction:column}
```

- [ ] **步骤 4：全部通过**

运行（三条可以同时跑）：`cd web && ./node_modules/.bin/vitest run`、`./node_modules/.bin/tsc -b --noEmit`、`./node_modules/.bin/oxlint`

预期：477 条通过；类型检查和 lint 没有任何输出。真 Chrome 的手机模式里分行写一条再发，对照 design.md 线框 15、16。

- [ ] **步骤 5：勾上 `tasks.md` 的对应项，提交**

```bash
git commit -m "网页聊天：输入框长到 4 行，触屏回车换行，消息时间和手机一样写"
```

### Task 5：翻看聊天记录（tasks.md 1.5）

**文件：**
- 修改：`web/src/calendar/Calendar.test.tsx`
- 修改：`web/src/chat/Chat.test.tsx`
- 修改：`web/src/chat/Chat.tsx`
- 修改：`web/src/chat/chat.test.ts`
- 修改：`web/src/chat/store.tsx`
- 修改：`web/src/pages/Home.tsx`
- 修改：`web/src/theme.css`

**接口：**
- 产出：`Chat` 多两个参数：`home`（主页的聊天，记住翻到哪）、`taps`（点了几次「聊天」标签）；`useChat()` 多 `loading` 和 `placeRef`。

- [ ] **步骤 1：放测试**

```diff
diff --git a/web/src/calendar/Calendar.test.tsx b/web/src/calendar/Calendar.test.tsx
index 3ddc0ff..4d202e9 100644
--- a/web/src/calendar/Calendar.test.tsx
+++ b/web/src/calendar/Calendar.test.tsx
@@ -64,7 +64,7 @@ beforeEach(() => {
   });
   vi.stubGlobal('fetch', fetchMock);
 });
-afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });
+afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
 
 let account = 0;
 const show = async (path: string | string[] = '/') => {
@@ -340,6 +340,19 @@ describe('主页和聊天', () => {
     expect(screen.queryByRole('textbox')).toBeNull();
   });
 
+  it('窄屏已经在聊天了，再点一次「聊天」：回到最新消息', async () => {
+    wide = false;
+    override = (url) => (url.startsWith('/api/chat') ? json([{ id: 's1', role: 2, content: '早就说过的', createdAt: '2026-12-23T00:00:00Z' }]) : undefined);
+    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(900);
+    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
+    await show();
+    const msgs = document.querySelector('.msgs') as HTMLElement;
+    msgs.scrollTop = 100;
+    await act(async () => { fireEvent.scroll(msgs); });
+    await click(screen.getByRole('button', { name: '聊天' }));
+    expect(msgs.scrollTop).toBe(900);
+  });
+
   it('从详情返回时停在原来的标签和日期', async () => {
     wide = false;
     await show();
diff --git a/web/src/chat/Chat.test.tsx b/web/src/chat/Chat.test.tsx
index 1c1b23d..98b3de4 100644
--- a/web/src/chat/Chat.test.tsx
+++ b/web/src/chat/Chat.test.tsx
@@ -1,6 +1,6 @@
 import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
 import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
-import { ReactNode, useEffect } from 'react';
+import { ReactNode, useEffect, useState } from 'react';
 import { MemoryRouter } from 'react-router-dom';
 import { setLang, t } from '../i18n';
 import { weight } from '../plugins/chart.fixtures';
@@ -92,11 +92,14 @@ describe('聊天界面', () => {
   afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
 
   let comeBack: () => void; // 人离开一会儿又回来
+  let again: () => void; // 又点了一次「聊天」标签
   function Page() {
+    const [taps, setTaps] = useState(0);
+    useEffect(() => { again = () => setTaps((n) => n + 1); }, []);
     const { open, refresh } = useChat();
     useEffect(() => { void open(user); }, [open]);
     useEffect(() => { comeBack = () => refresh(user); }, [refresh]);
-    return <Chat hint="说点什么" />;
+    return <Chat home hint="说点什么" taps={taps} />;
   }
   const page = (here = true) => <MemoryRouter><ChatProvider>{here && <Page />}</ChatProvider></MemoryRouter>;
   const show = async () => {
@@ -296,6 +299,141 @@ describe('聊天界面', () => {
     expect(box.scrollTop).toBe(1200);
   });
 
+  describe('翻看聊天记录', () => {
+    const box = () => document.querySelector('.msgs') as HTMLElement; // 离开再回来就是新的一个
+    const status = () => screen.queryByText(t('loading'));
+    // 去插件页、任务详情，再返回主页
+    const leave = async (rerender: (ui: ReactNode) => void) => { await act(async () => rerender(page(false))); };
+    const back = async (rerender: (ui: ReactNode) => void) => { await act(async () => rerender(page())); };
+
+    it('Scenario 从卡片点进插件再返回：停在原来那条，露出来多少也一样；这期间来了新消息也不动', async () => {
+      history = Array.from({ length: 20 }, (_, i) => msg(i + 1));
+      const { rerender } = await show();
+      await scrollTo(box(), 730);
+      await leave(rerender);
+      history = [...history, msg(21)];
+      await back(rerender);
+      expect(screen.getByText('m21')).toBeTruthy();
+      expect(box().scrollTop).toBe(730);
+      // 再离开、再回来还是这里；翻回最新处以后就跟着最新
+      await leave(rerender);
+      await back(rerender);
+      expect(box().scrollTop).toBe(730);
+      await scrollTo(box(), 1600);
+      await leave(rerender);
+      history = [...history, msg(22)];
+      await back(rerender);
+      expect(box().scrollTop).toBe(2200);
+    });
+
+    it('回复途中翻着旧消息，去了别的页面再回来：还停在原来那条', async () => {
+      history = Array.from({ length: 20 }, (_, i) => msg(i + 1));
+      const { rerender } = await show();
+      type('你好');
+      await act(async () => { fireEvent.click(button()); });
+      await act(async () => push({ type: 'text', content: '好' }));
+      await scrollTo(box(), 330);
+      await leave(rerender);
+      await back(rerender);
+      await act(async () => push({ type: 'text', content: '的，这就安排' }));
+      expect(box().scrollTop).toBe(330);
+    });
+
+    it('上面又加载过更早的，回来还是那条，不是那个高度', async () => {
+      history = Array.from({ length: 30 }, (_, i) => msg(i + 1));
+      const { rerender } = await show();
+      await scrollTo(box(), 30); // 加载了更早的 10 条，那条往下挪了 1000
+      expect(box().scrollTop).toBe(1030);
+      await leave(rerender);
+      await back(rerender);
+      expect(box().scrollTop).toBe(1030);
+    });
+
+    it('离开太久，那条已经不在列表里：到最新处', async () => {
+      history = Array.from({ length: 20 }, (_, i) => msg(i + 1));
+      const { rerender } = await show();
+      await scrollTo(box(), 300);
+      await leave(rerender);
+      await act(async () => comeBack()); // 在别的页面上回来过，记录已经整段换掉
+      history = Array.from({ length: 60 }, (_, i) => msg(i + 1));
+      await act(async () => comeBack());
+      await back(rerender);
+      expect(screen.queryByText('m4')).toBeNull();
+      expect(box().scrollTop).toBe(2000);
+    });
+
+    it('再点一次「聊天」标签：回到最新处', async () => {
+      history = Array.from({ length: 20 }, (_, i) => msg(i + 1));
+      await show();
+      await scrollTo(box(), 300);
+      await act(async () => again());
+      expect(box().scrollTop).toBe(2000);
+    });
+
+    it('第一次加载、加载更早的消息时有提示，好了就没有；换回来重取时不提示', async () => {
+      history = Array.from({ length: 30 }, (_, i) => msg(i + 1));
+      const normal = fetchMock.getMockImplementation()!;
+      const waits: (() => void)[] = [];
+      fetchMock.mockImplementation(async (...a: unknown[]) => { await new Promise<void>((r) => waits.push(r)); return normal(...a); });
+      const go = () => act(async () => { waits.splice(0).forEach((f) => f()); await new Promise((r) => setTimeout(r)); });
+      render(page());
+      await act(async () => {});
+      expect(status()).toBeTruthy();
+      await go();
+      await go();
+      expect(screen.getByText('m30')).toBeTruthy();
+      expect(status()).toBeNull();
+      await scrollTo(box(), 0);
+      expect(status()).toBeTruthy();
+      await go();
+      expect(screen.getByText('m1')).toBeTruthy();
+      expect(status()).toBeNull();
+      await act(async () => comeBack());
+      expect(status()).toBeNull();
+      await go();
+    });
+
+    it('消息撑不满窗口：接着取更早的，直到能滚动或者取完；一直停在最新处', async () => {
+      view = 3500;
+      history = Array.from({ length: 50 }, (_, i) => msg(i + 1));
+      await show();
+      await waitFor(() => expect(screen.getByText('m11')).toBeTruthy());
+      expect(screen.queryByText('m10')).toBeNull();
+      expect(box().scrollTop).toBe(4000);
+      cleanup();
+      view = 9000;
+      await show();
+      await waitFor(() => expect(screen.getByText('m1')).toBeTruthy());
+    });
+
+    it('窗口后来才变高的也一样', async () => {
+      history = Array.from({ length: 50 }, (_, i) => msg(i + 1));
+      const resized: (() => void)[] = [];
+      vi.stubGlobal('ResizeObserver', class { constructor(run: () => void) { resized.push(run); } observe() {} disconnect() {} });
+      await show();
+      view = 3500;
+      await act(async () => resized.forEach((run) => run()));
+      await waitFor(() => expect(screen.getByText('m11')).toBeTruthy());
+      expect(box().scrollTop).toBe(4000);
+    });
+
+    it('撑不满又取不到更早的：说明原因，不会不停地试', async () => {
+      view = 3500;
+      history = Array.from({ length: 50 }, (_, i) => msg(i + 1));
+      const normal = fetchMock.getMockImplementation()!;
+      let tries = 0;
+      fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
+        if (!url.includes('before_id')) return normal(url, init);
+        tries++;
+        return new Response('{}', { status: 500 });
+      });
+      await show();
+      await screen.findByText(t('errorGeneric'));
+      await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
+      expect(tries).toBe(1);
+    });
+  });
+
   it('加载更早失败后，再滚到顶还能重试', async () => {
     history = Array.from({ length: 30 }, (_, i) => msg(i + 1));
     const { container } = await show();
diff --git a/web/src/chat/chat.test.ts b/web/src/chat/chat.test.ts
index 4d19a63..ef6f921 100644
--- a/web/src/chat/chat.test.ts
+++ b/web/src/chat/chat.test.ts
@@ -322,7 +322,7 @@ describe('聊天状态', () => {
   describe('每日卡片', () => {
     // 聊天界面也画出来：用户看不到聊天时，卡片不会放进列表
     const setup = () => renderHook(useChat, {
-      wrapper: ({ children }) => createElement(MemoryRouter, null, createElement(ChatProvider, null, createElement(Chat, { hint: '' }), children)),
+      wrapper: ({ children }) => createElement(MemoryRouter, null, createElement(ChatProvider, null, createElement(Chat, { home: true, hint: '' }), children)),
     }).result;
     const card = (id: string) => ({ pluginId: id, pluginName: id, card: { blocks: [{ type: 'text', text: id }] } });
     const asked = () => fetchMock.mock.calls.filter((c) => c[0] === '/api/plugins/daily-cards').length;
```

- [ ] **步骤 2：看着它失败**

运行：`cd web && ./node_modules/.bin/vitest run src/chat src/calendar`

预期：9 条失败，都因为还没有这个功能：

- 窄屏已经在聊天了，再点一次「聊天」：回到最新消息
- Scenario 从卡片点进插件再返回：停在原来那条，露出来多少也一样；这期间来了新消息也不动
- 回复途中翻着旧消息，去了别的页面再回来：还停在原来那条
- 上面又加载过更早的，回来还是那条，不是那个高度
- 再点一次「聊天」标签：回到最新处
- 第一次加载、加载更早的消息时有提示，好了就没有；换回来重取时不提示
- 消息撑不满窗口：接着取更早的，直到能滚动或者取完；一直停在最新处
- 窗口后来才变高的也一样
- 撑不满又取不到更早的：说明原因，不会不停地试

- [ ] **步骤 3：放实现**

```diff
diff --git a/web/src/chat/Chat.tsx b/web/src/chat/Chat.tsx
index 7d28de9..61b530b 100644
--- a/web/src/chat/Chat.tsx
+++ b/web/src/chat/Chat.tsx
@@ -24,7 +24,7 @@ export function MessageText({ text }: { text: string }) {
 
 function Bubble({ message, user, ref }: { message: Message; user?: User; ref?: Ref<HTMLDivElement> }) {
   return (
-    <div className={message.role === 1 ? 'msg me' : 'msg'} ref={ref}>
+    <div className={message.role === 1 ? 'msg me' : 'msg'} data-id={message.id} ref={ref}>
       {message.role !== 1 && <Avatar kind="assistant" id={user?.assistantAvatar} size={32} />}
       <div className="bubble copyable">
         {message.isProactiveGreeting && <div className="weak">{t('smartGreeting')}</div>}
@@ -38,19 +38,23 @@ function Bubble({ message, user, ref }: { message: Message; user?: User; ref?: R
   );
 }
 
+const bubbles = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('[data-id]')];
 const HEAD = 80; // 每日卡片至少露出这么高，看得到插件名和标签
 // 消息区滚到哪里算「最新处」。平时是最底下。最后是每日卡片时只到它的开头：卡片常常比消息区还高，
 // 滚到底会把上面的问候或回答顶出画面。上面那条太长、放不下它的全部时，露出它的结尾和卡片的开头
 const newest = (el: HTMLElement, card: HTMLElement | null, above: HTMLElement | null) =>
   card ? Math.max(above?.offsetTop ?? 0, card.offsetTop + HEAD - el.clientHeight) : el.scrollHeight;
 
-export function Chat({ context, hint, draft, user }: { context?: Context; hint: string; draft?: Draft; user?: User }) {
+// home：主页的聊天，去别的页面再回来还停在原来那条。taps：点了几次「聊天」标签，再点就回到最新处
+type Props = { context?: Context; hint: string; draft?: Draft; user?: User; home?: boolean; taps?: number };
+export function Chat({ context, hint, draft, user, home, taps = 0 }: Props) {
   const chat = useChat();
   const own = useState('');
   const box = useRef<HTMLDivElement>(null);
   const anchor = useRef<{ el: HTMLElement; top: number } | null>(null); // 加载更早前的第一条消息及其位置
   const stick = useRef(true); // 停在最新处时才跟着新内容滚
   const passed = useRef(false); // 用户翻过了每日卡片的开头，已经翻到最底下
+  const returning = useRef(home); // 刚回到主页，还没停到原来那条
   const height = useRef(0); // 消息区当前高度
   const card = useRef<HTMLDivElement>(null); // 最后那批每日卡片的第一张
   const above = useRef<HTMLDivElement>(null); // 它上面那条消息
@@ -58,6 +62,26 @@ export function Chat({ context, hint, draft, user }: { context?: Context; hint:
     const el = box.current;
     if (el && stick.current) el.scrollTop = newest(el, card.current, above.current);
   }, []);
+  // 记录画出来以后，停到离开时的那一条；它已经不在了就照旧停在最新处
+  const { placeRef } = chat;
+  useLayoutEffect(() => {
+    const el = box.current;
+    if (!el || !returning.current || !chat.messages.length) return;
+    returning.current = false;
+    const at = placeRef.current;
+    const row = at && bubbles(el).find((m) => m.dataset.id === at.id);
+    if (!row) return;
+    stick.current = false;
+    el.scrollTop = row.offsetTop + at.offset;
+  }, [chat.messages, placeRef]);
+  // 消息撑不满窗口就没有滚动条，更早的翻不出来：接着取，直到能滚动或者取完。取不到就停下，原因已经写出来
+  const { hasMore, loading, loadOlder, error } = chat;
+  const fill = useCallback(() => {
+    const el = box.current;
+    if (el && hasMore && !loading && !error && el.clientHeight > 0 && el.scrollHeight <= el.clientHeight) void loadOlder();
+  }, [hasMore, loading, loadOlder, error]);
+  const latestFill = useRef(fill);
+  useEffect(() => { latestFill.current = fill; });
   // 消息区自己变高变矮时（任务详情加载完、手机键盘弹出、转屏）也要停在原来的地方：最底下，或者每日卡片的开头
   useLayoutEffect(() => {
     const el = box.current;
@@ -66,6 +90,7 @@ export function Chat({ context, hint, draft, user }: { context?: Context; hint:
       if (passed.current) el.scrollTop = el.scrollHeight;
       else follow();
       height.current = el.clientHeight;
+      latestFill.current();
     });
     observer.observe(el);
     return () => observer.disconnect();
@@ -88,15 +113,22 @@ export function Chat({ context, hint, draft, user }: { context?: Context; hint:
   const tail = chat.messages.findLastIndex((m) => !m.isDailyCard || day(m) !== day(last)) + 1;
   const aboveId = chat.messages[tail - 1]?.id;
 
-  // 刚发出一句：翻着旧消息的也回到最新处
-  useLayoutEffect(() => { if (chat.streaming) stick.current = true; }, [chat.streaming]);
-  useLayoutEffect(follow, [follow, last?.id, aboveId, chat.partial, chat.error]);
+  // 刚发出一句、又点了一次「聊天」：翻着旧消息的也回到最新处。回来时本来就在回复的不算
+  const { streaming } = chat;
+  const before = useRef({ taps, streaming });
+  useLayoutEffect(() => {
+    if (taps !== before.current.taps || (streaming && !before.current.streaming)) stick.current = true;
+    before.current = { taps, streaming };
+  }, [taps, streaming]);
+  useLayoutEffect(follow, [follow, last?.id, aboveId, chat.partial, chat.error, taps]);
   useLayoutEffect(() => {
     // 原来的第一条下移了多少就滚多少，阅读位置不动；下面同时变长不影响
     const a = anchor.current;
     if (box.current && a?.el.isConnected) box.current.scrollTop += a.el.offsetTop - a.top;
+    else follow();
     anchor.current = null;
-  }, [firstId]);
+  }, [follow, firstId]);
+  useEffect(fill, [fill, firstId]);
 
   const rows: ReactNode[] = chat.messages.map((m, i) =>
     <Bubble key={m.id} message={m} user={user} ref={i === tail ? card : i === tail - 1 ? above : undefined} />);
@@ -119,11 +151,16 @@ export function Chat({ context, hint, draft, user }: { context?: Context; hint:
           passed.current = end && beyond >= 2;
         }
         const first = el.querySelector<HTMLElement>('.msg');
+        if (home) { // 记下最上面露出来的是哪条
+          const top = stick.current || passed.current ? undefined : bubbles(el).find((m) => m.offsetTop + m.offsetHeight > el.scrollTop);
+          placeRef.current = top ? { id: top.dataset.id!, offset: el.scrollTop - top.offsetTop } : null;
+        }
         if (el.scrollTop > 40 || !chat.hasMore || anchor.current || !first) return;
         anchor.current = { el: first, top: first.offsetTop };
         // 什么都没补进来时清掉记录，免得下次错用
         void chat.loadOlder().then((added) => { if (!added) anchor.current = null; });
       }}>
+        {chat.loading && <p className="weak loading"><span>{t('loading')}</span></p>}
         {rows}
       </div>
       <Composer context={context} hint={hint} draft={draft ?? own} />
diff --git a/web/src/chat/store.tsx b/web/src/chat/store.tsx
index c8bda1a..96e4ae8 100644
--- a/web/src/chat/store.tsx
+++ b/web/src/chat/store.tsx
@@ -17,6 +17,7 @@ const local = (role: 1 | 2, content: string, extra: Partial<Message> = {}): Mess
 function useChatState(onReset: () => void) {
   const [messages, setMessages] = useState<Message[]>([]);
   const [hasMore, setHasMore] = useState(false);
+  const [loading, setLoading] = useState(false); // 正在第一次取记录，或者取更早的
   const [streaming, setStreaming] = useState(false);
   const [partial, setPartial] = useState('');
   const [status, setStatus] = useState('');
@@ -30,7 +31,8 @@ function useChatState(onReset: () => void) {
   const busy = useRef(false);
   const behind = useRef(false); // 回复途中人回来过：回复结束后记录也要重取
   const sent = useRef(0);
-  const loading = useRef(false);
+  const older = useRef(false); // 正在取更早的
+  const placeRef = useRef<{ id: string; offset: number } | null>(null); // 主页正翻到哪条、露出来多少；停在最新处是空的
   const opening = useRef<Promise<void> | null>(null);
   const greetedSlot = useRef('');
   const asTest = useRef(testMode.on()); // 这份聊天是哪个账户的（换账户会整个重建）
@@ -111,9 +113,12 @@ function useChatState(onReset: () => void) {
     void loadQuota();
     if (!busy.current) setError('');
     try {
+      if (!loaded.current) setLoading(true);
       await loadLatest();
     } catch (e) {
       return setLoadError((e as Error).message);
+    } finally {
+      setLoading(false);
     }
     await greet(user, before);
     void fetchDailyCards(user.id); // 不等它：AI 新闻当天第一次生成可能要几十秒
@@ -151,8 +156,9 @@ function useChatState(onReset: () => void) {
   // 返回是否真的补进了更早的消息
   const loadOlder = useCallback(async () => {
     const first = list.current.find((m) => !isLocal(m));
-    if (!hasMore || !first || loading.current) return false;
-    loading.current = true;
+    if (!hasMore || !first || older.current) return false;
+    older.current = true;
+    setLoading(true);
     try {
       const page = await api<Message[]>(`/chat/messages?limit=20&before_id=${first.id}`);
       // 等待期间列表因缺口整段换过：这一页接不上了
@@ -165,7 +171,8 @@ function useChatState(onReset: () => void) {
       setLoadError((e as Error).message);
       return false;
     } finally {
-      loading.current = false;
+      older.current = false;
+      setLoading(false);
     }
   }, [hasMore, update]);
 
@@ -227,7 +234,7 @@ function useChatState(onReset: () => void) {
     placeDaily.current();
   }, [loadLatest, loadQuota, append, update, onReset, draft[1]]); // eslint-disable-line react-hooks/exhaustive-deps
 
-  return { messages, hasMore, streaming, partial, status, error: error || loadError, noCredits, replies, draft, open, refresh, loadOlder, send, setVisible };
+  return { messages, hasMore, loading, placeRef, streaming, partial, status, error: error || loadError, noCredits, replies, draft, open, refresh, loadOlder, send, setVisible };
 }
 
 const ChatContext = createContext<ReturnType<typeof useChatState> | null>(null);
diff --git a/web/src/pages/Home.tsx b/web/src/pages/Home.tsx
index 0f192b3..f2e4857 100644
--- a/web/src/pages/Home.tsx
+++ b/web/src/pages/Home.tsx
@@ -31,6 +31,7 @@ export function Home({ user }: { user: User }) {
   const [view, setView] = useState<View>(() => (saved.userId === user.id ? saved : { tab: 'chat' }));
   useEffect(() => { saved = { ...view, userId: user.id }; }, [view, user.id]);
   const { tab, date = todayKey() } = view;
+  const [taps, setTaps] = useState(0); // 已经在聊天了，又点了几次「聊天」
   const { open, refresh, draft } = useChat();
   // 资料刷新不重新问候：只在进主页时读一次最新的
   const latest = useRef(user);
@@ -61,7 +62,7 @@ export function Home({ user }: { user: User }) {
       {!wide && (
         <nav className="row bar tabs">
           {(['chat', 'calendar'] as const).map((x) => (
-            <button key={x} aria-pressed={tab === x} onClick={() => setView((v) => ({ ...v, tab: x }))}>
+            <button key={x} aria-pressed={tab === x} onClick={() => (x === 'chat' && tab === 'chat' ? setTaps((n) => n + 1) : setView((v) => ({ ...v, tab: x })))}>
               {t(x === 'chat' ? 'tabChat' : 'tabCalendar')}
             </button>
           ))}
@@ -73,7 +74,7 @@ export function Home({ user }: { user: User }) {
           <div className="side"><Calendar date={date} setDate={(d) => setView((v) => ({ ...v, date: d === todayKey() ? undefined : d }))} /></div>
         )}
         {(wide || tab === 'chat') && (
-          <Chat user={user} context={wide ? { type: 'calendar', date } : undefined} hint={t(wide ? 'hintDay' : 'inputHint')} draft={draft} />
+          <Chat home taps={taps} user={user} context={wide ? { type: 'calendar', date } : undefined} hint={t(wide ? 'hintDay' : 'inputHint')} draft={draft} />
         )}
       </div>
     </div>
diff --git a/web/src/theme.css b/web/src/theme.css
index 4c060ed..4712f4c 100644
--- a/web/src/theme.css
+++ b/web/src/theme.css
@@ -24,6 +24,8 @@ select{font:inherit;color:var(--text2);background:var(--background);border:0;cur
 .main{flex:1;display:flex;flex-direction:column;min-height:0;min-width:0}
 .msgs{position:relative;flex:1;overflow:auto;padding:12px;overflow-anchor:none}
 .msg{display:flex;margin:6px 0}.msg.me{justify-content:flex-end}
+/* 浮在消息上面，不占位：加载更早的消息时，正在看的不会被挤下去 */
+.loading{position:sticky;z-index:1;top:0;height:0;margin:0;text-align:center}.loading span{padding:2px 10px;border-radius:999px;background:var(--subtle)}
 .bubble{max-width:76%;padding:10px 14px;border-radius:20px;background:var(--card);border:1px solid var(--border);white-space:pre-wrap;overflow-wrap:anywhere}
 .me .bubble{background:var(--primary);color:var(--on-primary);border-color:var(--primary)}
 .taskline{display:flex;gap:8px;background:var(--subtle);border-left:3px solid var(--primary);border-radius:8px;padding:6px 10px;margin:2px 0}
```

- [ ] **步骤 4：全部通过**

运行（三条可以同时跑）：`cd web && ./node_modules/.bin/vitest run`、`./node_modules/.bin/tsc -b --noEmit`、`./node_modules/.bin/oxlint`

预期：487 条通过；类型检查和 lint 没有任何输出。真 Chrome 里 2000 像素高的窗口看得到更早的消息；对照 design.md 线框 14。

- [ ] **步骤 5：勾上 `tasks.md` 的对应项，提交**

```bash
git commit -m "网页聊天：返回停在原来那条，加载有提示，很高的窗口也看得到更早的消息"
```

### Task 6：窄屏「日历」标签底部的聊天框（tasks.md 1.6）

**文件：**
- 新建：`web/src/chat/InlineChat.tsx`
- 修改：`web/src/calendar/Calendar.test.tsx`
- 修改：`web/src/chat/Chat.tsx`
- 修改：`web/src/i18n.ts`
- 修改：`web/src/pages/Home.tsx`
- 修改：`web/src/theme.css`

**接口：**
- 用到：Task 4 的 `Composer`、`Draft`。
- 产出：`Chat.tsx` 拆出 `Messages`（状态、横幅和消息，不带输入框）；`InlineChat`（`{ context, hint, draft, user }`）。

- [ ] **步骤 1：放测试**

```diff
diff --git a/web/src/calendar/Calendar.test.tsx b/web/src/calendar/Calendar.test.tsx
index 4d202e9..21a02ef 100644
--- a/web/src/calendar/Calendar.test.tsx
+++ b/web/src/calendar/Calendar.test.tsx
@@ -337,7 +337,76 @@ describe('主页和聊天', () => {
     expect(sentContext()).toBeUndefined();
     await click(screen.getByRole('button', { name: '日历' }));
     expect(screen.getByText('部门周会')).toBeTruthy();
-    expect(screen.queryByRole('textbox')).toBeNull();
+  });
+
+  describe('窄屏「日历」标签底部的聊天框', () => {
+    const msgs = () => document.querySelector('.msgs');
+    const toggle = (name: string) => screen.queryByRole('button', { name });
+    const history = [{ id: 's1', role: 2, content: '早就说过的', createdAt: '2026-12-23T00:00:00Z' }];
+    beforeEach(() => {
+      wide = false;
+      override = (url, init) => (url.startsWith('/api/chat') && init.method !== 'POST' ? json(history) : undefined);
+    });
+    const openDay = async (n: string) => { await show(); await click(screen.getByRole('button', { name: '日历' })); await click(cell(n)); };
+
+    it('Scenario 在日历标签里说话：平时只有输入框，发送后在上方展开，带着选中的那天；可以收起', async () => {
+      await openDay('30');
+      expect(msgs()).toBeNull();
+      expect(screen.getByRole('textbox').getAttribute('placeholder')).toBe('跟秘书说说这一天…');
+      await say('加一个 19 点的健身');
+      expect(sentContext()).toEqual({ type: 'calendar', date: '2026-12-30' });
+      expect(msgs()!.textContent).toContain('加一个 19 点的健身');
+      expect(cell('30')).toBeTruthy(); // 月历还在
+      await click(toggle('收起对话')!);
+      expect(msgs()).toBeNull();
+      expect(screen.getByRole('textbox')).toBeTruthy();
+    });
+
+    it('发出一句展开以后，光标还在输入框里，可以接着打；收起也一样', async () => {
+      await openDay('24');
+      const box = screen.getByRole('textbox');
+      box.focus();
+      await say('你好');
+      expect(msgs()).toBeTruthy();
+      expect(document.activeElement).toBe(box);
+      await click(toggle('收起对话')!);
+      expect(document.activeElement).toBe(box);
+    });
+
+    it('不用发消息也能展开来看；切到别的标签再回来是收起的', async () => {
+      await openDay('24');
+      await click(toggle('展开对话')!);
+      expect(msgs()!.textContent).toContain('早就说过的');
+      await click(screen.getByRole('button', { name: '聊天' }));
+      await click(screen.getByRole('button', { name: '日历' }));
+      expect(msgs()).toBeNull();
+    });
+
+    it('「聊天」标签和宽屏没有这个把手', async () => {
+      await show();
+      expect(toggle('展开对话')).toBeNull();
+      await resizeTo(true);
+      expect(toggle('展开对话')).toBeNull();
+      expect(msgs()).toBeTruthy();
+    });
+
+    it('点数为零：收着的时候也看得到横幅', async () => {
+      override = (url) => (url.startsWith('/api/billing') ? json({ balance: 0 }) : url.startsWith('/api/chat') ? json(history) : undefined);
+      await openDay('24');
+      expect(screen.getByText('点数不足，请在手机 App 里充值')).toBeTruthy();
+      expect((screen.getByRole('textbox') as HTMLTextAreaElement).disabled).toBe(true);
+    });
+
+    it('收着时取到的每日卡片不算看过：切到「聊天」才出来', async () => {
+      let release!: () => void;
+      const cards = new Promise<Response>((r) => { release = () => r(json([{ pluginId: 'news', pluginName: '每日AI新闻', card: { blocks: [{ type: 'text', text: '今天的新闻' }] } }])); });
+      override = (url) => (url.endsWith('/daily-cards') ? cards : url.startsWith('/api/chat') ? json(history) : undefined);
+      await openDay('24');
+      await act(async () => { release(); await new Promise((r) => setTimeout(r)); });
+      expect(Object.keys(localStorage).filter((k) => k.startsWith('dailyCards:'))).toEqual([]);
+      await click(screen.getByRole('button', { name: '聊天' }));
+      expect(msgs()!.textContent).toContain('今天的新闻');
+    });
   });
 
   it('窄屏已经在聊天了，再点一次「聊天」：回到最新消息', async () => {
@@ -557,6 +626,7 @@ describe('聊天草稿', () => {
     await show();
     type('写到一半');
     await click(screen.getByRole('button', { name: '日历' }));
+    expect(input().value).toBe('写到一半'); // 同一份草稿
     await click(screen.getByRole('button', { name: '聊天' }));
     expect(input().value).toBe('写到一半');
   });
```

- [ ] **步骤 2：看着它失败**

运行：`cd web && ./node_modules/.bin/vitest run src/calendar`

预期：5 条失败，都因为还没有这个功能：

- Scenario 在日历标签里说话：平时只有输入框，发送后在上方展开，带着选中的那天；可以收起
- 发出一句展开以后，光标还在输入框里，可以接着打；收起也一样
- 不用发消息也能展开来看；切到别的标签再回来是收起的
- 点数为零：收着的时候也看得到横幅
- 窄屏切标签后保留

- [ ] **步骤 3：放实现**

```diff
diff --git a/web/src/chat/Chat.tsx b/web/src/chat/Chat.tsx
index 61b530b..ee484fc 100644
--- a/web/src/chat/Chat.tsx
+++ b/web/src/chat/Chat.tsx
@@ -45,11 +45,20 @@ const HEAD = 80; // 每日卡片至少露出这么高，看得到插件名和标
 const newest = (el: HTMLElement, card: HTMLElement | null, above: HTMLElement | null) =>
   card ? Math.max(above?.offsetTop ?? 0, card.offsetTop + HEAD - el.clientHeight) : el.scrollHeight;
 
-// home：主页的聊天，去别的页面再回来还停在原来那条。taps：点了几次「聊天」标签，再点就回到最新处
 type Props = { context?: Context; hint: string; draft?: Draft; user?: User; home?: boolean; taps?: number };
-export function Chat({ context, hint, draft, user, home, taps = 0 }: Props) {
-  const chat = useChat();
+export function Chat({ context, hint, draft, ...rest }: Props) {
   const own = useState('');
+  return (
+    <div className="main">
+      <Messages {...rest} />
+      <Composer context={context} hint={hint} draft={draft ?? own} />
+    </div>
+  );
+}
+
+// 状态、横幅和消息。home：主页的聊天，去别的页面再回来还停在原来那条。taps：点了几次「聊天」标签，再点就回到最新处
+export function Messages({ user, home, taps = 0 }: Pick<Props, 'user' | 'home' | 'taps'>) {
+  const chat = useChat();
   const box = useRef<HTMLDivElement>(null);
   const anchor = useRef<{ el: HTMLElement; top: number } | null>(null); // 加载更早前的第一条消息及其位置
   const stick = useRef(true); // 停在最新处时才跟着新内容滚
@@ -138,7 +147,7 @@ export function Chat({ context, hint, draft, user, home, taps = 0 }: Props) {
     chat.error && <p key="error" className="error">{chat.error}</p>);
 
   return (
-    <div className="main">
+    <>
       <div className="weak" style={{ padding: '4px 12px' }}>{chat.streaming ? chat.status || t('thinking') : t('idle')}</div>
       {chat.noCredits && <div className="banner">{t('noCreditsBanner')}</div>}
       <div className="msgs" ref={box} onScroll={(e) => {
@@ -163,7 +172,6 @@ export function Chat({ context, hint, draft, user, home, taps = 0 }: Props) {
         {chat.loading && <p className="weak loading"><span>{t('loading')}</span></p>}
         {rows}
       </div>
-      <Composer context={context} hint={hint} draft={draft ?? own} />
-    </div>
+    </>
   );
 }
diff --git a/web/src/chat/InlineChat.tsx b/web/src/chat/InlineChat.tsx
new file mode 100644
index 0000000..c830eb2
--- /dev/null
+++ b/web/src/chat/InlineChat.tsx
@@ -0,0 +1,27 @@
+import { useEffect, useRef, useState } from 'react';
+import { t } from '../i18n';
+import { Context, User } from '../types';
+import { Messages } from './Chat';
+import { Composer, Draft } from './Composer';
+import { useChat } from './store';
+
+// 手机宽度「日历」标签底部的聊天框：平时只有输入框，发出一句就在上面展开，占内容区的一半，可以收起。
+// 展开后是和「聊天」标签同一段对话、同一份草稿。收着时算看不到聊天，每日卡片等展开或者切过去再放出来
+export function InlineChat({ context, hint, draft, user }: { context: Context; hint: string; draft: Draft; user: User }) {
+  const { streaming, noCredits } = useChat();
+  const [open, setOpen] = useState(false);
+  const was = useRef(streaming);
+  useEffect(() => {
+    if (streaming && !was.current) setOpen(true);
+    was.current = streaming;
+  }, [streaming]);
+  const label = t(open ? 'inlineChatCollapse' : 'inlineChatExpand');
+  return (
+    <div className={open ? 'inlinechat open' : 'inlinechat'}>
+      <button className="handle" aria-label={label} title={label} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? '▾' : '▴'}</button>
+      {open ? <Messages user={user} /> : noCredits && <div className="banner">{t('noCreditsBanner')}</div>}
+      {/* 展开和收起都是同一个输入框：光标不跳走，手机键盘不收起来 */}
+      <Composer context={context} hint={hint} draft={draft} />
+    </div>
+  );
+}
diff --git a/web/src/i18n.ts b/web/src/i18n.ts
index 94d43ae..75b77c4 100644
--- a/web/src/i18n.ts
+++ b/web/src/i18n.ts
@@ -64,7 +64,7 @@ const zh = {
   connectDenied: '你在{service}里取消了授权', connectUnavailable: '{service}暂时连不上，请稍后再试',
   connectSetupFailed: '在{service}里准备笔记表失败，请稍后重试', connectExpired: '链接已失效，请重新连接',
   // 下面的键和手机 frontend/lib/l10n/ 里的同名，文字也一样
-  chatTimeYesterday: '昨天 {time}', settingsReviewHint: '按月看完成情况和延期', settingsEstimatedReplies: '≈ {count} 条 AI 回复', pluginsInstalledCount: '{count} 个插件',
+  chatTimeYesterday: '昨天 {time}', inlineChatExpand: '展开对话', inlineChatCollapse: '收起对话', settingsReviewHint: '按月看完成情况和延期', settingsEstimatedReplies: '≈ {count} 条 AI 回复', pluginsInstalledCount: '{count} 个插件',
   reviewTitle: '复盘', reviewSoFar: '到今天为止', reviewTotal: '安排 {planned} 件，打勾 {done} 件',
   reviewHintNow: '今天还没打勾的先不算。做了但忘了打勾的，去日历补上，这里会跟着变。',
   reviewHintPast: '做了但忘了打勾的，去日历补上，这里会跟着变。', reviewPeriodsTitle: '什么时候最容易做完',
@@ -153,7 +153,7 @@ const en: Record<Key, string> = {
   connectUnavailable: '{service} is temporarily unavailable. Please try again later',
   connectSetupFailed: "Couldn't set things up in {service}. Please try again later",
   connectExpired: 'The link has expired. Please connect again',
-  chatTimeYesterday: 'Yesterday {time}', settingsReviewHint: 'What you finished and postponed each month',
+  chatTimeYesterday: 'Yesterday {time}', inlineChatExpand: 'Expand chat', inlineChatCollapse: 'Collapse chat', settingsReviewHint: 'What you finished and postponed each month',
   settingsEstimatedReplies: '≈ {count, plural, one{{count} AI reply} other{{count} AI replies}}',
   pluginsInstalledCount: '{count, plural, one{{count} plugin} other{{count} plugins}}',
   reviewTitle: 'Review', reviewSoFar: 'So far this month', reviewTotal: '{planned} planned, {done} checked off',
diff --git a/web/src/pages/Home.tsx b/web/src/pages/Home.tsx
index f2e4857..4b3718e 100644
--- a/web/src/pages/Home.tsx
+++ b/web/src/pages/Home.tsx
@@ -5,6 +5,7 @@ import { Avatar } from '../avatar';
 import { Calendar } from '../calendar/Calendar';
 import { todayKey } from '../calendar/model';
 import { Chat } from '../chat/Chat';
+import { InlineChat } from '../chat/InlineChat';
 import { useChat } from '../chat/store';
 import { useComeback } from '../comeback';
 import { t } from '../i18n';
@@ -69,10 +70,13 @@ export function Home({ user }: { user: User }) {
         </nav>
       )}
       {/* 两栏各占固定位置，跨过 900 像素时不重建 */}
-      <div className="cols">
+      <div className={wide ? 'cols' : 'cols narrow'}>
         {(wide || tab === 'calendar') && (
           <div className="side"><Calendar date={date} setDate={(d) => setView((v) => ({ ...v, date: d === todayKey() ? undefined : d }))} /></div>
         )}
+        {!wide && tab === 'calendar' && (
+          <InlineChat context={{ type: 'calendar', date }} hint={t('hintDay')} draft={draft} user={user} />
+        )}
         {(wide || tab === 'chat') && (
           <Chat home taps={taps} user={user} context={wide ? { type: 'calendar', date } : undefined} hint={t(wide ? 'hintDay' : 'inputHint')} draft={draft} />
         )}
diff --git a/web/src/theme.css b/web/src/theme.css
index 4712f4c..3111f77 100644
--- a/web/src/theme.css
+++ b/web/src/theme.css
@@ -55,6 +55,10 @@ input.check:focus-visible{outline:2px solid var(--primary);outline-offset:2px}in
 a.title{display:block;color:inherit;overflow-wrap:anywhere}
 .tabs button{flex:1}.tabs button[aria-pressed=true]{color:var(--primary);font-weight:600}
 @media (max-width:899px){.side{flex:1;width:auto;border-right:0}}
+.cols.narrow{flex-direction:column}.narrow>.side{min-height:0}
+/* 日历下面的聊天框：展开时占内容区的一半，键盘弹出来时跟着变矮 */
+.inlinechat{flex:none;display:flex;flex-direction:column;min-height:0;border-top:1px solid var(--border)}.inlinechat.open{flex:1}
+.inlinechat:not(.open)>.composer{padding-top:0;border-top:0}.handle{width:100%;padding:0;line-height:20px;color:var(--weak)}
 .page{max-width:720px;margin:0 auto}.page .bar h2{margin:0}
 .detail{flex:none;max-height:45dvh;overflow:auto;padding:4px 16px;overflow-wrap:anywhere}
 .notes{white-space:pre-wrap}
```

- [ ] **步骤 4：全部通过**

运行（三条可以同时跑）：`cd web && ./node_modules/.bin/vitest run`、`./node_modules/.bin/tsc -b --noEmit`、`./node_modules/.bin/oxlint`

预期：493 条通过；类型检查和 lint 没有任何输出。对照 design.md 线框 12、13；390 和 320 宽没有横向滚动。

- [ ] **步骤 5：勾上 `tasks.md` 的对应项，提交**

```bash
git commit -m "网页：窄屏的「日历」标签底部能说话"
```

### Task 7：任务详情（tasks.md 1.7）

**文件：**
- 修改：`web/src/App.test.tsx`
- 修改：`web/src/calendar/Calendar.test.tsx`
- 修改：`web/src/chat/store.tsx`
- 修改：`web/src/pages/TaskPage.tsx`
- 修改：`web/src/testaccount.test.tsx`

**接口：**
- 产出：`useChat()` 的 `loadHistory()`：只取记录和点数，不问候、不出每日卡片。

- [ ] **步骤 1：放测试**

```diff
diff --git a/web/src/App.test.tsx b/web/src/App.test.tsx
index d19cc00..3b17914 100644
--- a/web/src/App.test.tsx
+++ b/web/src/App.test.tsx
@@ -16,6 +16,7 @@ function server() {
     if (url === '/api/users/me') {
       return json({ id: subOf(init), language: getLang(), needsOnboarding, isTestAccount: subOf(init) === 't1', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
     }
+    if (url === '/api/tasks/123') return json({ id: '123', level: 4, title: '写周报', status: 1, periodStart: '2026-01-01', periodEnd: '2026-01-01' });
     return json({});
   });
 }
diff --git a/web/src/calendar/Calendar.test.tsx b/web/src/calendar/Calendar.test.tsx
index 21a02ef..f73435f 100644
--- a/web/src/calendar/Calendar.test.tsx
+++ b/web/src/calendar/Calendar.test.tsx
@@ -67,8 +67,8 @@ beforeEach(() => {
 afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
 
 let account = 0;
-const show = async (path: string | string[] = '/') => {
-  const me = { ...user, id: `u${++account}` }; // 主页按账号记住位置，每个用例换一个账号
+const show = async (path: string | string[] = '/', extra: Partial<User> = {}) => {
+  const me = { ...user, ...extra, id: `u${++account}` }; // 主页按账号记住位置，每个用例换一个账号
   const entries = [path].flat();
   const view = render(
     <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
@@ -450,6 +450,32 @@ describe('任务详情', () => {
     expect(calls('GET', '/api/tasks/1')).toHaveLength(2);
   });
 
+  it.each([['2027-01-03', '2027-01-03', '2027年1月3日'], ['2025-12-31', '2025-12-31', '2025年12月31日'], ['2026-12-21', '2026-12-27', '2026年12月21日 – 2026年12月27日']])(
+    '不是今年的日期带年份：%s 到 %s', async (periodStart, periodEnd, text) => {
+      override = (url) => (url === '/api/tasks/1' ? json({ ...task({ periodStart, periodEnd }), ancestors: [] }) : undefined);
+      await show('/task/1');
+      expect(document.querySelector('.detail')!.textContent).toContain(`${text} 10:00-11:00`);
+    });
+
+  it('Scenario 早上直接打开一条任务：聊天记录在，不冒出问候和每日卡片；之后打开主页照常出现', async () => {
+    const asked = () => calls('GET', '/daily-cards').length;
+    override = (url, init) => {
+      if (url.endsWith('/daily-cards')) return json([{ pluginId: 'news', pluginName: '每日AI新闻', card: { blocks: [{ type: 'text', text: '今天的新闻' }] } }]);
+      if (url.endsWith('/tasks/today')) return json({ tasks: [] });
+      if (url.startsWith('/api/chat') && init.method !== 'POST') return json([{ id: 's1', role: 2, content: '早就说过的', createdAt: '2026-12-23T00:00:00Z' }]);
+      return undefined;
+    };
+    await show('/task/1', { morningGreetingTime: '07:00:00' });
+    await act(async () => { await new Promise((r) => setTimeout(r)); });
+    expect(screen.getByText('早就说过的')).toBeTruthy();
+    expect(screen.queryByText(/早上好/)).toBeNull();
+    expect(asked()).toBe(0);
+    await click(screen.getByRole('button', { name: '返回' }));
+    await act(async () => { await new Promise((r) => setTimeout(r)); });
+    expect(screen.getByText(/早上好/)).toBeTruthy();
+    expect(screen.getByText('今天的新闻')).toBeTruthy();
+  });
+
   it('周目标没有勾选框和删除', async () => {
     tasks = [task({ level: 3 })];
     await show('/task/1');
diff --git a/web/src/testaccount.test.tsx b/web/src/testaccount.test.tsx
index dcf0c52..bf7c991 100644
--- a/web/src/testaccount.test.tsx
+++ b/web/src/testaccount.test.tsx
@@ -41,6 +41,7 @@ function server() {
     if (url === '/api/plugins') return json([]);
     if (url.startsWith('/api/chat/messages')) return json(chats[sub()] ? [record(`${sub()}-${chats[sub()]}`, chats[sub()])] : []);
     if (url.startsWith('/api/tasks/calendar-marks')) return json({ marks: {} });
+    if (url === '/api/tasks/7') return json({ id: '7', level: 4, title: '写周报', status: 1, periodStart: '2026-01-01', periodEnd: '2026-01-01' });
     if (url.startsWith('/api/tasks?')) {
       return json({ tasks: tasks[sub()] ? [{ id: '7', level: 4, title: tasks[sub()], status: 1, periodStart: '2026-01-01', periodEnd: '2026-01-01' }] : [] });
     }
```

- [ ] **步骤 2：看着它失败**

运行：`cd web && ./node_modules/.bin/vitest run src/calendar src/App.test.tsx src/testaccount.test.tsx`

预期：3 条失败，都因为还没有这个功能：

- 不是今年的日期带年份：2027-01-03 到 2027-01-03
- 不是今年的日期带年份：2025-12-31 到 2025-12-31
- Scenario 早上直接打开一条任务：聊天记录在，不冒出问候和每日卡片；之后打开主页照常出现

- [ ] **步骤 3：放实现**

```diff
diff --git a/web/src/chat/store.tsx b/web/src/chat/store.tsx
index 96e4ae8..345642d 100644
--- a/web/src/chat/store.tsx
+++ b/web/src/chat/store.tsx
@@ -108,7 +108,8 @@ function useChatState(onReset: () => void) {
     placeDaily.current();
   }, []);
 
-  const enter = useCallback(async (user: User) => {
+  // user 只有主页给：别的页面不问候，也不出每日卡片
+  const enter = useCallback(async (user?: User) => {
     const before = sent.current;
     void loadQuota();
     if (!busy.current) setError('');
@@ -120,6 +121,7 @@ function useChatState(onReset: () => void) {
     } finally {
       setLoading(false);
     }
+    if (!user) return;
     await greet(user, before);
     void fetchDailyCards(user.id); // 不等它：AI 新闻当天第一次生成可能要几十秒
   }, [loadLatest, loadQuota, greet, fetchDailyCards]);
@@ -128,6 +130,7 @@ function useChatState(onReset: () => void) {
     opening.current ??= enter(user).finally(() => { opening.current = null; });
     return opening.current;
   }, [enter]);
+  const loadHistory = useCallback(() => enter(), [enter]);
 
   // 人回来了：记录、点数，和跟着 replies 走的任务都重取一次；没取到就还用旧的，不提示。
   // 主页给了 user，再看一遍该不该问候、出每日卡片。正在回复时不取，回复结束再说
@@ -234,7 +237,7 @@ function useChatState(onReset: () => void) {
     placeDaily.current();
   }, [loadLatest, loadQuota, append, update, onReset, draft[1]]); // eslint-disable-line react-hooks/exhaustive-deps
 
-  return { messages, hasMore, loading, placeRef, streaming, partial, status, error: error || loadError, noCredits, replies, draft, open, refresh, loadOlder, send, setVisible };
+  return { messages, hasMore, loading, placeRef, streaming, partial, status, error: error || loadError, noCredits, replies, draft, open, loadHistory, refresh, loadOlder, send, setVisible };
 }
 
 const ChatContext = createContext<ReturnType<typeof useChatState> | null>(null);
diff --git a/web/src/pages/TaskPage.tsx b/web/src/pages/TaskPage.tsx
index e8616de..d1ddb4a 100644
--- a/web/src/pages/TaskPage.tsx
+++ b/web/src/pages/TaskPage.tsx
@@ -15,11 +15,12 @@ const levels = ['levelYear', 'levelMonth', 'levelWeek'] as const;
 
 function when(task: Task) {
   const locale = getLang() === 'zh' ? 'zh-CN' : 'en-US';
-  const day = (date: string, year?: 'numeric') =>
-    new Date(`${date}T00:00:00`).toLocaleDateString(locale, { year, month: 'short', day: 'numeric' });
-  const dates = task.periodStart === task.periodEnd
-    ? day(task.periodStart)
-    : `${day(task.periodStart, 'numeric')} – ${day(task.periodEnd, 'numeric')}`;
+  const day = (date: string, year: boolean) =>
+    new Date(`${date}T00:00:00`).toLocaleDateString(locale, { year: year ? 'numeric' : undefined, month: 'short', day: 'numeric' });
+  const { periodStart, periodEnd } = task;
+  const dates = periodStart === periodEnd
+    ? day(periodStart, !periodStart.startsWith(`${new Date().getFullYear()}-`)) // 今年的不写年份
+    : `${day(periodStart, true)} – ${day(periodEnd, true)}`;
   const time = task.startTime ? ` ${hm(task.startTime)}${task.endTime ? `-${hm(task.endTime)}` : ''}` : '';
   return [dates + time, task.estimatedDurationMin && t('about', { minutes: task.estimatedDurationMin }),
     t(statusKind(task, new Date()))].filter(Boolean).join(' · ');
@@ -32,8 +33,8 @@ function Detail({ id, user }: { id: string; user: User }) {
   const back = () => (key === 'default' ? navigate('/', { replace: true }) : navigate(-1));
   const valid = /^\d{1,18}$/.test(id);
   const detail = useLoad<Task & { ancestors?: Record<string, unknown>[]; error?: string }>(valid ? `/tasks/${id}` : null);
-  const { replies, open, refresh, messages } = useChat();
-  useEffect(() => { if (!messages.length) void open(user); }, []); // eslint-disable-line react-hooks/exhaustive-deps
+  const { replies, loadHistory, refresh, messages } = useChat();
+  useEffect(() => { if (!messages.length) void loadHistory(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
   useChanged(replies, detail.reload);
   useComeback(() => refresh());
 
```

- [ ] **步骤 4：全部通过**

运行（三条可以同时跑）：`cd web && ./node_modules/.bin/vitest run`、`./node_modules/.bin/tsc -b --noEmit`、`./node_modules/.bin/oxlint`

预期：497 条通过；类型检查和 lint 没有任何输出。

- [ ] **步骤 5：勾上 `tasks.md` 的对应项，提交**

```bash
git commit -m "网页任务详情：不冒出问候和每日卡片，不是今年的日期带年份"
```

### Task 8：关于页、注销、标题和图标、卸载和删除的说明（tasks.md 1.8）

**文件：**
- 新建：`web/src/assets/icon.png`
- 修改：`web/index.html`
- 修改：`web/src/Confirm.tsx`
- 修改：`web/src/account.test.tsx`
- 修改：`web/src/i18n.ts`
- 修改：`web/src/pages/About.tsx`
- 修改：`web/src/pages/PluginDetail.tsx`
- 修改：`web/src/pages/Settings.tsx`
- 修改：`web/src/plugins.test.tsx`
- 修改：`web/src/plugins/types.ts`
- 修改：`web/src/settings.test.tsx`

**接口：**
- 产出：`Confirm` 多一个可选的 `note`，写在正文下面；`PluginSummary` 多一个可选的 `reminder`。

- [ ] **步骤 1：放测试**

```diff
diff --git a/web/src/account.test.tsx b/web/src/account.test.tsx
index b080080..d35b698 100644
--- a/web/src/account.test.tsx
+++ b/web/src/account.test.tsx
@@ -129,6 +129,9 @@ describe('关于页', () => {
     expect(path()).toBe('/about');
     for (const text of ['私人秘书', '自然语言', 'AI 拆解']) expect(screen.getByText(text)).toBeTruthy();
     expect(link('support@curryxu.com').getAttribute('href')).toBe('mailto:support@curryxu.com');
+    await click(button('复制'));
+    expect(writeText).toHaveBeenLastCalledWith('support@curryxu.com');
+    expect(screen.getByText('已复制')).toBeTruthy();
     expect(document.body.textContent).not.toMatch(/日历同步|语音|系统日历/);
     await click(button('返回'));
     expect(path()).toBe('/settings');
diff --git a/web/src/plugins.test.tsx b/web/src/plugins.test.tsx
index a812e02..e00b921 100644
--- a/web/src/plugins.test.tsx
+++ b/web/src/plugins.test.tsx
@@ -34,6 +34,7 @@ const news = (extra = {}) => plugin('ai-news', '每日AI新闻', '每天挑几
 const notes = (extra = {}) => plugin('feishu-notes', '飞书笔记', '说一句就记下', { needsAccount: true, serviceName: '飞书', connection: 'none', ...extra });
 const plan = (extra = {}) => plugin('speaking-12w', '表达力 12 周', '说得清楚、有条理', { kind: 'plan', ...extra });
 const water = (extra = {}) => plugin('u-7', '喝水', '说一句，就记下杯数', { kind: 'recipe', mine: true, ...extra });
+const weight = (extra = {}) => water({ reminder: { schedule: '每天 21:00' }, ...extra });
 const broken = (extra = {}) => plugin('u-8', '背单词', '', { kind: 'recipe', mine: true, needsFix: true, installed: true, ...extra });
 
 let shelf: Record<string, PluginDetail[]>; // 每个账户能用的插件
@@ -638,6 +639,20 @@ describe('连接第三方账号', () => {
 describe('自建插件的详情', () => {
   const removeUrl = '/api/plugins/mine/u-7';
   beforeEach(() => { shelf.u1 = [news({ installed: true }), water({ installed: true })]; });
+  it.each([['卸载', '卸载后，这个插件为你保存的数据会被删除'], ['删除', '删除后，这个插件和它记下的内容都会删除']])(
+    'Scenario 在网页上%s带提醒的插件：说清楚手机什么时候才不再响；没有提醒的不提', async (name, text) => {
+      shelf.u1 = [weight({ installed: true })];
+      await open('/plugins/u-7');
+      await click(button(name));
+      expect(dialog().textContent).toContain(text);
+      expect(dialog().textContent).toContain('手机下次打开 App 以后才不再响');
+      cleanup();
+      shelf.u1 = [water({ installed: true })];
+      await open('/plugins/u-7');
+      await click(button(name));
+      expect(dialog().textContent).toContain(text);
+      expect(dialog().textContent).not.toContain('响');
+    });
 
   it('带「我建的」，能打开、卸载、删除，说明要修改用手机；官方插件没有删除', async () => {
     await open('/plugins/u-7');
diff --git a/web/src/settings.test.tsx b/web/src/settings.test.tsx
index 2562bcc..cf2da86 100644
--- a/web/src/settings.test.tsx
+++ b/web/src/settings.test.tsx
@@ -91,6 +91,13 @@ describe('设置页', () => {
     await click(screen.getByRole('link', { name: '返回' }));
     expect(path()).toBe('/');
   });
+  it('Scenario 换成英文：标签页的标题跟着变', async () => {
+    signIn();
+    await open('/settings');
+    expect(document.title).toBe('我的秘书');
+    await type(screen.getByLabelText('语言'), 'en');
+    expect(document.title).toBe('mysecretary');
+  });
   it('昵称为空时顶栏显示「用户」', async () => {
     accounts.u1.nickname = null;
     signIn();
@@ -214,13 +221,20 @@ describe('设置页', () => {
     expect(calls(`${LOGIN}/auth/account/delete`, 'POST')).toHaveLength(1);
     expect(gone[0]).toContain('https://curryxu.com/login?next=');
   });
-  it('注销时登录已经失效：去登录页重新登录', async () => {
+  it('Scenario 登录已失效时注销：先说清楚账号还没有注销，点「去登录」才去登录页；取消就留在这里', async () => {
     intercept = (url) => (url === `${LOGIN}/auth/account/delete` ? Promise.resolve(json({}, 401)) : undefined);
     signIn();
     await open('/settings');
-    await click(button('注销账户'));
-    await click(inDialog('确认注销'));
+    for (const answer of ['取消', '去登录']) {
+      await click(button('注销账户'));
+      await click(inDialog('确认注销'));
+      expect(gone).toHaveLength(0);
+      expect(dialog().textContent).toContain('登录已失效');
+      expect(dialog().textContent).toContain('账户还没有注销');
+      await click(inDialog(answer));
+    }
     expect(gone).toHaveLength(1);
+    expect(calls(`${LOGIN}/auth/account/delete`, 'POST')).toHaveLength(2);
   });
   it('注销失败：提示并保持登录', async () => {
     intercept = (url) => (url === `${LOGIN}/auth/account/delete` ? fail() : undefined);
```

- [ ] **步骤 2：看着它失败**

运行：`cd web && ./node_modules/.bin/vitest run src/account.test.tsx src/settings.test.tsx src/plugins.test.tsx`

预期：5 条失败，都因为还没有这个功能：

- Scenario 在网页上卸载带提醒的插件：说清楚手机什么时候才不再响；没有提醒的不提
- Scenario 在网页上删除带提醒的插件：说清楚手机什么时候才不再响；没有提醒的不提
- 介绍、网页可用的功能和联系邮箱
- Scenario 换成英文：标签页的标题跟着变
- Scenario 登录已失效时注销：先说清楚账号还没有注销，点「去登录」才去登录页；取消就留在这里

- [ ] **步骤 3：放图标**

运行：`cp "frontend/ios/Runner/Assets.xcassets/AppIcon.appiconset/Icon-App-60x60@3x.png" web/src/assets/icon.png`

- [ ] **步骤 4：放实现**

```diff
diff --git a/web/index.html b/web/index.html
index bf9db5a..6576cfb 100644
--- a/web/index.html
+++ b/web/index.html
@@ -3,6 +3,9 @@
   <head>
     <meta charset="UTF-8" />
     <meta name="viewport" content="width=device-width, initial-scale=1.0" />
+    <!-- 和手机 App 同一个图标。放在 src/assets 下，打包后在 /assets/ 里：别的地址服务端一律返回网页 -->
+    <link rel="icon" type="image/png" href="/src/assets/icon.png" />
+    <link rel="apple-touch-icon" href="/src/assets/icon.png" />
     <title>我的秘书</title>
   </head>
   <body>
diff --git a/web/src/Confirm.tsx b/web/src/Confirm.tsx
index e8de66e..9e70750 100644
--- a/web/src/Confirm.tsx
+++ b/web/src/Confirm.tsx
@@ -1,10 +1,12 @@
 import { Dialog } from './Dialog';
 import { t } from './i18n';
 
-export function Confirm(p: { title: string; body: string; action: string; danger?: boolean; onClose: () => void; onConfirm: () => void }) {
+type Props = { title: string; body: string; note?: string; action: string; danger?: boolean; onClose: () => void; onConfirm: () => void };
+export function Confirm(p: Props) {
   return (
     <Dialog title={p.title} onClose={p.onClose}>
       <p>{p.body}</p>
+      {p.note && <p className="weak">{p.note}</p>}
       <div className="actions">
         <button onClick={p.onClose} autoFocus>{t('cancel')}</button>
         <button className={p.danger ? 'error' : undefined} onClick={p.onConfirm}>{p.action}</button>
diff --git a/web/src/i18n.ts b/web/src/i18n.ts
index 75b77c4..2b1f3fa 100644
--- a/web/src/i18n.ts
+++ b/web/src/i18n.ts
@@ -73,6 +73,8 @@ const zh = {
   reviewPostponedTitle: '延期最多的', reviewPostponedLine: '原定 {date} · 延期 {count} 次',
   reviewPostponedLineDone: '原定 {date} · 延期 {count} 次 · 已打勾', reviewEmpty: '这个月没有可以复盘的任务',
   reviewEmptyHint: '过了原定日子的任务，或者打了勾的任务，才会算进来',
+  // 只有网页才有的说明
+  pluginStopsLater: '手机下次打开 App 以后才不再响', deleteExpired: '登录已失效，账户还没有注销。重新登录后再注销一次。', goToLogin: '去登录',
 };
 export type Key = keyof typeof zh;
 export type Lang = 'zh' | 'en';
@@ -165,20 +167,26 @@ const en: Record<Key, string> = {
   reviewPostponedLine: 'Set for {date} · postponed {count, plural, one{{count} time} other{{count} times}}',
   reviewPostponedLineDone: 'Set for {date} · postponed {count, plural, one{{count} time} other{{count} times}} · checked off',
   reviewEmpty: 'Nothing to review this month', reviewEmptyHint: 'Tasks count once their day has passed or once you check them off',
+  pluginStopsLater: 'Your phone stops reminding you the next time you open the app',
+  deleteExpired: 'Your login has expired and your account has not been deleted. Log in again, then delete it.', goToLogin: 'Log in',
 };
 
 const dict = { zh, en };
 const listeners = new Set<() => void>();
 const stored = () => localStorage.getItem('lang') as Lang | null;
 let current: Lang = stored() ?? (navigator.language.startsWith('zh') ? 'zh' : 'en');
-document.documentElement.lang = current;
+const show = () => {
+  document.documentElement.lang = current;
+  document.title = dict[current].appName; // 标签页的标题
+};
+show();
 
 export const getLang = () => current;
 export const hasExplicitLang = () => stored() !== null;
 export function setLang(lang: Lang, explicit: boolean) {
   current = lang;
   if (explicit) localStorage.setItem('lang', lang);
-  document.documentElement.lang = lang;
+  show();
   listeners.forEach((f) => f());
 }
 export const useLang = () =>
diff --git a/web/src/pages/About.tsx b/web/src/pages/About.tsx
index e782238..819eeb3 100644
--- a/web/src/pages/About.tsx
+++ b/web/src/pages/About.tsx
@@ -1,4 +1,5 @@
 import { Avatar } from '../avatar';
+import { CopyButton } from '../copy';
 import { t } from '../i18n';
 import { User } from '../types';
 import { PageHeader } from './PageHeader';
@@ -21,7 +22,7 @@ export function About({ user }: { user: User }) {
         <div className="kv"><span>{t('featureBreakdown')}</span><span className="weak">{t('featureBreakdownHint')}</span></div>
       </div>
       <div className="card group">
-        <div className="kv"><span>{t('contactEmail')}</span><a href={`mailto:${EMAIL}`}>{EMAIL}</a></div>
+        <div className="kv"><span>{t('contactEmail')}</span><span className="row"><a href={`mailto:${EMAIL}`}>{EMAIL}</a><CopyButton text={EMAIL} always /></span></div>
       </div>
       <p className="weak copyright">{t('copyright')}</p>
     </div>
diff --git a/web/src/pages/PluginDetail.tsx b/web/src/pages/PluginDetail.tsx
index cf7b618..81ca32c 100644
--- a/web/src/pages/PluginDetail.tsx
+++ b/web/src/pages/PluginDetail.tsx
@@ -32,6 +32,7 @@ function Detail({ id }: { id: string }) {
   // 接口下的 builder、daily-cards 这些固定地址返回的不是插件
   const missing = status === 404 || (data !== undefined && data.id !== id);
   const plugin = missing ? undefined : data;
+  const note = plugin?.reminder ? t('pluginStopsLater') : undefined; // 手机要等下次打开 App 才知道插件没了
   const service = plugin?.serviceName ?? '';
   const refusal = plugin?.needsAccount ? refusals.get(connect) : undefined;
   const toConnect = plugin?.needsAccount && plugin.connection !== 'connected';
@@ -130,7 +131,7 @@ function Detail({ id }: { id: string }) {
       </div>
       {plugin && asking === 'uninstall' && (
         <Confirm title={t('pluginUninstallTitle', { name: plugin.name })} danger action={t('pluginUninstall')}
-          body={t(plugin.kind === 'plan' ? 'pluginUninstallConfirmPlan' : 'pluginUninstallConfirm')}
+          body={t(plugin.kind === 'plan' ? 'pluginUninstallConfirmPlan' : 'pluginUninstallConfirm')} note={note}
           onClose={() => setAsking(null)} onConfirm={() => { setAsking(null); void change('DELETE', 'installation'); }} />
       )}
       {plugin && asking === 'disconnect' && (
@@ -138,7 +139,7 @@ function Detail({ id }: { id: string }) {
           onClose={() => setAsking(null)} onConfirm={() => { setAsking(null); void change('DELETE', 'connection'); }} />
       )}
       {plugin && asking === 'remove' && (
-        <Confirm title={plugin.name} danger action={t('remove')} body={t('pluginDeleteConfirm')}
+        <Confirm title={plugin.name} danger action={t('remove')} body={t('pluginDeleteConfirm')} note={note}
           onClose={() => setAsking(null)} onConfirm={() => { setAsking(null); void remove(); }} />
       )}
     </div>
diff --git a/web/src/pages/Settings.tsx b/web/src/pages/Settings.tsx
index 114ae9a..5eb04e9 100644
--- a/web/src/pages/Settings.tsx
+++ b/web/src/pages/Settings.tsx
@@ -17,7 +17,7 @@ const times = [
   ['sleepEndTime', 'sleepEnd'], ['workStartTime', 'workStart'], ['workEndTime', 'workEnd'],
 ] as const;
 
-type Open = 'nickname' | 'assistantName' | AvatarKind | 'habit' | 'logout' | 'delete' | 'reset' | null;
+type Open = 'nickname' | 'assistantName' | AvatarKind | 'habit' | 'logout' | 'delete' | 'expired' | 'reset' | null;
 type Props = {
   user: User;
   save: (patch: Patch) => Promise<void>;
@@ -62,9 +62,9 @@ export function Settings({ user, save, onLogout, onDeleted, onSwitchToTest, onSw
   const remove = () => {
     close();
     void once('delete', 'deleteFailed', async () => {
-      // 账号在登录服务里删；返回 false 是登录已失效，账号还在，去登录页重新登录
-      await deleteAccount();
-      onDeleted();
+      // 账号在登录服务里删；返回 false 是登录已失效，账号还在。先说清楚再去登录页，不然看着像已经注销了
+      if (await deleteAccount()) onDeleted();
+      else setOpen('expired');
     });
   };
   const row = (label: string, what: Open, value?: ReactNode, danger?: boolean) => (
@@ -166,6 +166,9 @@ export function Settings({ user, save, onLogout, onDeleted, onSwitchToTest, onSw
         <Confirm title={t('deleteAccount')} body={t('deleteWarning')} action={t('deleteConfirm')} danger onClose={close}
           onConfirm={remove} />
       )}
+      {open === 'expired' && (
+        <Confirm title={t('deleteAccount')} body={t('deleteExpired')} action={t('goToLogin')} onClose={close} onConfirm={onDeleted} />
+      )}
       {open === 'reset' && (
         <Confirm title={t('resetTestData')} body={t('resetTestConfirm')} action={t('resetTestAction')} danger onClose={close}
           onConfirm={() => { close(); void once('reset', 'resetTestFailed', onResetTest); }} />
diff --git a/web/src/plugins/types.ts b/web/src/plugins/types.ts
index fa9a7bb..4bb51e6 100644
--- a/web/src/plugins/types.ts
+++ b/web/src/plugins/types.ts
@@ -4,6 +4,7 @@ export type PluginSummary = {
   id: string; name: string; icon: { glyph: string; color: string }; intro: string; needsAccount: boolean;
   hasDailyCard: boolean; installed: boolean; serviceName: string | null; connection: Connection | null;
   kind: 'plugin' | 'plan' | 'recipe'; mine: boolean; needsFix: boolean;
+  reminder?: { schedule: string } | null; // 到点提醒，只有手机会响
 };
 export type PluginDetail = PluginSummary & { description: string; dataLocation: string; willDo: string[]; cannotDo: string[] };
 
```

- [ ] **步骤 5：全部通过**

运行（三条可以同时跑）：`cd web && ./node_modules/.bin/vitest run`、`./node_modules/.bin/tsc -b --noEmit`、`./node_modules/.bin/oxlint`

预期：500 条通过；类型检查和 lint 没有任何输出。构建以后 `dist/index.html` 里的图标在 `/assets/` 下；真 Chrome 里标签页有图标，切成 English 标题变成 mysecretary。

- [ ] **步骤 6：勾上 `tasks.md` 的对应项，提交**

```bash
git commit -m "网页：标签页标题和图标，注销、卸载和关于页的几处说明"
```

### Task 9：后端的三句话（tasks.md 2.1）

**文件：**
- 修改：`backend/src/chat/llm.service.reset-account.spec.ts`
- 修改：`backend/src/chat/llm.service.ts`
- 修改：`backend/src/chat/prompts/__golden__/system-prompt.zh.search.txt`
- 修改：`backend/src/chat/prompts/__golden__/system-prompt.zh.txt`
- 修改：`backend/src/chat/prompts/system-prompt.en.ts`
- 修改：`backend/src/chat/prompts/system-prompt.spec.ts`
- 修改：`backend/src/chat/prompts/system-prompt.zh.ts`
- 修改：`backend/src/i18n/messages.ts`
- 修改：`backend/src/plugins/recipes/recipe-manifest.spec.ts`
- 修改：`backend/src/plugins/recipes/recipe-remind.spec.ts`
- 修改：`backend/src/plugins/recipes/recipe.provider.spec.ts`

**接口：**
- 产出：`sync_calendar` 普通账户的返回、中英文提示词第 6 条、`recipe.remind.line`。对照 design.md 线框 17。

- [ ] **步骤 1：放测试**

```diff
diff --git a/backend/src/chat/llm.service.reset-account.spec.ts b/backend/src/chat/llm.service.reset-account.spec.ts
index 1eee78a..03f7582 100644
--- a/backend/src/chat/llm.service.reset-account.spec.ts
+++ b/backend/src/chat/llm.service.reset-account.spec.ts
@@ -89,14 +89,16 @@ describe('LlmService：测试账户的 reset_test_account 工具', () => {
     expect(result.done).toBe(true);
   });
 
-  it('sync_calendar：测试账户如实说不写系统日历，普通账户保持原话', async () => {
+  it('sync_calendar：测试账户如实说不写系统日历；普通账户说清楚是手机 App 写，网页上说的要等 App 下次打开', async () => {
     const service = await build();
     const sync = (u: never) => service.buildTools(u).find((t) => t.name === 'sync_calendar')!;
     const forTest = JSON.parse(await (sync(testUser) as any).invoke({}));
     const forNormal = JSON.parse(await (sync(normalUser) as any).invoke({}));
     expect(forTest.message).toContain('不会写入系统日历');
-    expect(forTest.message).not.toContain('自动同步');
-    expect(forNormal.message).toContain('自动同步');
+    expect(forTest.message).not.toContain('手机 App');
+    expect(forNormal.message).toContain('手机 App');
+    expect(forNormal.message).toContain('这次对话结束后');
+    expect(forNormal.message).toContain('在网页上说的，手机 App 下次打开时写');
   });
 
   it('调用了工具并成功，然后说已清理：不触发纠正，只调用两次模型', async () => {
diff --git a/backend/src/chat/prompts/__golden__/system-prompt.zh.search.txt b/backend/src/chat/prompts/__golden__/system-prompt.zh.search.txt
index 8950760..463f6af 100644
--- a/backend/src/chat/prompts/__golden__/system-prompt.zh.search.txt
+++ b/backend/src/chat/prompts/__golden__/system-prompt.zh.search.txt
@@ -13,7 +13,7 @@
 3. 年/月/周目标立刻拆成日级别任务，最近30天的全部创建好再汇报；如果用户装了和这个目标对得上的拆解方案，按方案能力的说明先问、先预览，用户同意后再建。
 4. 拆解逻辑要合理：健身50次/年≈每周1次；跑步100km/月≈每周3-4次
 5. 用户说的是一段时间内的固定日程（如"每天9-10点上课"），直接用 create_task 逐日创建，不要额外添加任何配套任务（复习、预习、总结等）——用户没要求就不加
-6. 系统日历会自动同步，不需要你操作。用户问到日历同步时调用 sync_calendar 告知
+6. 系统日历由手机 App 写，不需要你操作：在手机上说的，这次对话结束后就写；在网页上说的，等手机 App 下次打开时写。用户问到日历同步时调用 sync_calendar，照它返回的说
 7. 凡是新增、修改、删除、完成任务，这一轮必须真的调用对应的工具（create_task / decompose_task / update_task / delete_task），工具返回成功之后才能说「排好了」「删了」「改好了」。聊天记录里你以前说过「排好了」，不代表这一次也排好了：每次都要重新调用工具；只写一份清单、没有调用工具，就等于什么都没做，绝不能当作完成
 
 ═══ 任务查找与语义匹配 ═══
diff --git a/backend/src/chat/prompts/__golden__/system-prompt.zh.txt b/backend/src/chat/prompts/__golden__/system-prompt.zh.txt
index 766c176..3722c7e 100644
--- a/backend/src/chat/prompts/__golden__/system-prompt.zh.txt
+++ b/backend/src/chat/prompts/__golden__/system-prompt.zh.txt
@@ -13,7 +13,7 @@
 3. 年/月/周目标立刻拆成日级别任务，最近30天的全部创建好再汇报；如果用户装了和这个目标对得上的拆解方案，按方案能力的说明先问、先预览，用户同意后再建。
 4. 拆解逻辑要合理：健身50次/年≈每周1次；跑步100km/月≈每周3-4次
 5. 用户说的是一段时间内的固定日程（如"每天9-10点上课"），直接用 create_task 逐日创建，不要额外添加任何配套任务（复习、预习、总结等）——用户没要求就不加
-6. 系统日历会自动同步，不需要你操作。用户问到日历同步时调用 sync_calendar 告知
+6. 系统日历由手机 App 写，不需要你操作：在手机上说的，这次对话结束后就写；在网页上说的，等手机 App 下次打开时写。用户问到日历同步时调用 sync_calendar，照它返回的说
 7. 凡是新增、修改、删除、完成任务，这一轮必须真的调用对应的工具（create_task / decompose_task / update_task / delete_task），工具返回成功之后才能说「排好了」「删了」「改好了」。聊天记录里你以前说过「排好了」，不代表这一次也排好了：每次都要重新调用工具；只写一份清单、没有调用工具，就等于什么都没做，绝不能当作完成
 
 ═══ 任务查找与语义匹配 ═══
diff --git a/backend/src/chat/prompts/system-prompt.spec.ts b/backend/src/chat/prompts/system-prompt.spec.ts
index 4840a98..4e78637 100644
--- a/backend/src/chat/prompts/system-prompt.spec.ts
+++ b/backend/src/chat/prompts/system-prompt.spec.ts
@@ -65,6 +65,11 @@ describe('系统提示词', () => {
     expect(text).toBe(readFileSync(GOLDEN, 'utf8'));
   });
 
+  it('Scenario 在网页上问系统日历：两份提示词都说明由手机 App 写，网页上说的等 App 下次打开', () => {
+    expect(service.buildSystemPrompt(USER, 'zh')).toContain('在网页上说的，等手机 App 下次打开时写');
+    expect(service.buildSystemPrompt(USER, 'en')).toContain('said on the web, it writes the next time the app is opened');
+  });
+
   it('两份提示词的规则编号都是 1 到 N，条数相同', () => {
     const zh = ruleNumbers(service.buildSystemPrompt(USER, 'zh'), '═══ 汇报格式');
     const en = ruleNumbers(service.buildSystemPrompt(USER, 'en'), '═══ Report format');
diff --git a/backend/src/plugins/recipes/recipe-manifest.spec.ts b/backend/src/plugins/recipes/recipe-manifest.spec.ts
index 9fe2e5d..54548e4 100644
--- a/backend/src/plugins/recipes/recipe-manifest.spec.ts
+++ b/backend/src/plugins/recipes/recipe-manifest.spec.ts
@@ -148,13 +148,13 @@ describe('buildRecipeManifest: 到点提醒', () => {
   it('Scenario 写明几点提醒："它会"最后一行；登记内容带上提醒，App 按它安排通知', () => {
     const manifest = buildRecipeManifest('u-weight01', { ...poolDailyPkg, remind: everyDay });
     expect(manifest.willDo).toHaveLength(3);
-    expect(manifest.willDo[2]).toEqual({ zh: '每天 21:00 提醒你："今天体重多少？"', en: 'Reminds you every day at 21:00: "今天体重多少？"' });
+    expect(manifest.willDo[2]).toEqual({ zh: '每天 21:00 手机提醒你："今天体重多少？"', en: 'Your phone reminds you every day at 21:00: "今天体重多少？"' });
     expect(manifest.reminder).toEqual(everyDay);
   });
 
   it('Scenario 工作日提醒两次', () => {
     expect(buildRecipeManifest('u-walk0001', remindOnly).willDo).toEqual([
-      { zh: '工作日 10:00、15:00 提醒你："起来走走"', en: 'Reminds you on weekdays at 10:00 and 15:00: "起来走走"' },
+      { zh: '工作日 10:00、15:00 手机提醒你："起来走走"', en: 'Your phone reminds you on weekdays at 10:00 and 15:00: "起来走走"' },
     ]);
   });
 
diff --git a/backend/src/plugins/recipes/recipe-remind.spec.ts b/backend/src/plugins/recipes/recipe-remind.spec.ts
index 0c65c07..24a6983 100644
--- a/backend/src/plugins/recipes/recipe-remind.spec.ts
+++ b/backend/src/plugins/recipes/recipe-remind.spec.ts
@@ -21,13 +21,13 @@ describe('scheduleText：哪几天几点', () => {
 
 describe('remindLine：详情页和插件页上的一行', () => {
   it('中英文', () => {
-    expect(remindLine(remind(['21:00'], EVERY_DAY), 'zh')).toBe('每天 21:00 提醒你："今天体重多少？"');
-    expect(remindLine(remind(['21:00'], EVERY_DAY, 'How much do you weigh today?'), 'en')).toBe('Reminds you every day at 21:00: "How much do you weigh today?"');
+    expect(remindLine(remind(['21:00'], EVERY_DAY), 'zh')).toBe('每天 21:00 手机提醒你："今天体重多少？"');
+    expect(remindLine(remind(['21:00'], EVERY_DAY, 'How much do you weigh today?'), 'en')).toBe('Your phone reminds you every day at 21:00: "How much do you weigh today?"');
   });
 
   it('几行的话连成一行，空行不算', () => {
     const text = '今天最满意的一件事？\n\n卡在哪了？\n明天先做什么？';
-    expect(remindLine(remind(['17:30'], WORKDAYS, text), 'zh')).toBe('工作日 17:30 提醒你："今天最满意的一件事？ 卡在哪了？ 明天先做什么？"');
+    expect(remindLine(remind(['17:30'], WORKDAYS, text), 'zh')).toBe('工作日 17:30 手机提醒你："今天最满意的一件事？ 卡在哪了？ 明天先做什么？"');
   });
 });
 
diff --git a/backend/src/plugins/recipes/recipe.provider.spec.ts b/backend/src/plugins/recipes/recipe.provider.spec.ts
index d1df5de..0129613 100644
--- a/backend/src/plugins/recipes/recipe.provider.spec.ts
+++ b/backend/src/plugins/recipes/recipe.provider.spec.ts
@@ -1382,9 +1382,9 @@ describe('插件页写明怎么说', () => {
     expect((await blocksOf(pkg)).slice(0, 3)).toEqual([
       { type: 'text', text: '记录每天喝水量' },
       { type: 'text', text: '你可以说"刚喝了两杯水""这周喝了多少水"' },
-      { type: 'text', text: '每天 21:00 提醒你："今天喝了几杯水？"' },
+      { type: 'text', text: '每天 21:00 手机提醒你："今天喝了几杯水？"' },
     ]);
-    expect((await blocksOf(pkg, [], 'en'))[2]).toEqual({ type: 'text', text: 'Reminds you every day at 21:00: "今天喝了几杯水？"' });
+    expect((await blocksOf(pkg, [], 'en'))[2]).toEqual({ type: 'text', text: 'Your phone reminds you every day at 21:00: "今天喝了几杯水？"' });
   });
 
   it('Scenario 只提醒的插件：只有简介和几点提醒，不说还没有记录', async () => {
@@ -1394,7 +1394,7 @@ describe('插件页写明怎么说', () => {
     };
     expect(await blocksOf(walk)).toEqual([
       { type: 'text', text: '到点叫你一声' },
-      { type: 'text', text: '工作日 10:00、15:00 提醒你："起来走走"' },
+      { type: 'text', text: '工作日 10:00、15:00 手机提醒你："起来走走"' },
     ]);
   });
 
```

- [ ] **步骤 2：看着它失败**

运行：`cd backend && ./node_modules/.bin/vitest run src/chat/llm.service.reset-account.spec.ts src/chat/prompts/system-prompt.spec.ts src/plugins/recipes/recipe-manifest.spec.ts src/plugins/recipes/recipe-remind.spec.ts src/plugins/recipes/recipe.provider.spec.ts`

预期：10 条失败、204 条通过，失败的都是要改的那几句话。

- [ ] **步骤 3：放实现**

```diff
diff --git a/backend/src/chat/llm.service.ts b/backend/src/chat/llm.service.ts
index 92a5d8a..5cd6974 100644
--- a/backend/src/chat/llm.service.ts
+++ b/backend/src/chat/llm.service.ts
@@ -390,11 +390,12 @@ export class LlmService {
       async () => {
         // 测试账户不写系统日历，不能让模型说「会自动同步」
         if (user.isTest) return JSON.stringify({ done: true, message: t('testAccount.syncCalendarNote', undefined, language) });
-        return JSON.stringify({ done: true, message: '客户端会在本次对话结束后自动同步到系统日历，无需手动操作' });
+        // 分不清这句话是在手机上还是网页上说的，两种都写上
+        return JSON.stringify({ done: true, message: '系统日历由手机 App 写，不用手动操作：在手机上说的，这次对话结束后就写；在网页上说的，手机 App 下次打开时写。网页自己不会写系统日历' });
       },
       {
         name: 'sync_calendar',
-        description: '同步任务到手机系统日历。每次对话结束后客户端会自动执行，用户要求立即同步时调用此工具告知已安排',
+        description: '用户问能不能同步到系统日历、或者要求立即同步时调用。系统日历由手机 App 自动写，这个工具只返回该怎么告诉用户',
         schema: z.object({}),
       },
     );
diff --git a/backend/src/chat/prompts/system-prompt.en.ts b/backend/src/chat/prompts/system-prompt.en.ts
index 7746c46..c82dff8 100644
--- a/backend/src/chat/prompts/system-prompt.en.ts
+++ b/backend/src/chat/prompts/system-prompt.en.ts
@@ -48,7 +48,7 @@ Work hours: ${ctx.workStart}–${ctx.workEnd}${habitSection}${pageContextSection
 3. Break year/month/week goals into day-level tasks right away, and create all of the next 30 days before you report back. If the user has installed a goal plan that fits this goal, follow that plan's capability description: ask first, preview first, and create only after the user agrees.
 4. Keep the breakdown sensible: 50 workouts a year ≈ about once a week; 100 km of running a month ≈ 3-4 runs a week
 5. If the user describes a fixed schedule over a period (e.g. "class every day 9-10"), create each day with create_task. Don't add any extra tasks (review, prep, summary, etc.) — if the user didn't ask, don't add it
-6. The system calendar syncs automatically; you don't need to do anything. If the user asks about calendar sync, call sync_calendar and tell them
+6. The system calendar is written by the phone app; you don't need to do anything. For things said on the phone, it writes right after this conversation; for things said on the web, it writes the next time the app is opened. If the user asks about calendar sync, call sync_calendar and tell them what it returns
 7. For anything that adds, changes, deletes or completes a task, you must actually call the matching tool this turn (create_task / decompose_task / update_task / delete_task), and only after the tool returns success may you say "done", "deleted" or "updated". Having said "done" earlier in the chat doesn't mean this one is done: call the tool again every time. Writing out a list without calling a tool means nothing happened — never treat it as done. Even a one-word reply such as "Done", "Deleted ✓" or "Undone" counts as saying it's done: the tool call must come first, and if you haven't called it yet, call it now instead of replying
 
 ═══ Finding tasks and matching meaning ═══
diff --git a/backend/src/chat/prompts/system-prompt.zh.ts b/backend/src/chat/prompts/system-prompt.zh.ts
index cc60d00..63a9ba1 100644
--- a/backend/src/chat/prompts/system-prompt.zh.ts
+++ b/backend/src/chat/prompts/system-prompt.zh.ts
@@ -47,7 +47,7 @@ ${nameSectionZh(ctx)}当前时间：${ctx.date} ${ctx.time}
 3. 年/月/周目标立刻拆成日级别任务，最近30天的全部创建好再汇报；如果用户装了和这个目标对得上的拆解方案，按方案能力的说明先问、先预览，用户同意后再建。
 4. 拆解逻辑要合理：健身50次/年≈每周1次；跑步100km/月≈每周3-4次
 5. 用户说的是一段时间内的固定日程（如"每天9-10点上课"），直接用 create_task 逐日创建，不要额外添加任何配套任务（复习、预习、总结等）——用户没要求就不加
-6. 系统日历会自动同步，不需要你操作。用户问到日历同步时调用 sync_calendar 告知
+6. 系统日历由手机 App 写，不需要你操作：在手机上说的，这次对话结束后就写；在网页上说的，等手机 App 下次打开时写。用户问到日历同步时调用 sync_calendar，照它返回的说
 7. 凡是新增、修改、删除、完成任务，这一轮必须真的调用对应的工具（create_task / decompose_task / update_task / delete_task），工具返回成功之后才能说「排好了」「删了」「改好了」。聊天记录里你以前说过「排好了」，不代表这一次也排好了：每次都要重新调用工具；只写一份清单、没有调用工具，就等于什么都没做，绝不能当作完成
 
 ═══ 任务查找与语义匹配 ═══
diff --git a/backend/src/i18n/messages.ts b/backend/src/i18n/messages.ts
index 06538fa..f65047b 100644
--- a/backend/src/i18n/messages.ts
+++ b/backend/src/i18n/messages.ts
@@ -368,7 +368,8 @@ export const MESSAGES = {
   // 周一到周日，用逗号隔开
   'recipe.remind.weekdayNames': { zh: '周一,周二,周三,周四,周五,周六,周日', en: 'Mon,Tue,Wed,Thu,Fri,Sat,Sun' },
   'recipe.remind.schedule': { zh: '{days} {times}', en: '{days} at {times}' },
-  'recipe.remind.line': { zh: '{schedule} 提醒你："{text}"', en: 'Reminds you {schedule}: "{text}"' },
+  // 写明是手机：同一句在网页上也显示，网页不会响
+  'recipe.remind.line': { zh: '{schedule} 手机提醒你："{text}"', en: 'Your phone reminds you {schedule}: "{text}"' },
   'recipe.page.say': { zh: '你可以说{examples}', en: 'You can say {examples}' },
   'recipe.page.empty': { zh: '还没有记录', en: 'Nothing saved yet' },
   'recipe.page.emptyHint': {
```

- [ ] **步骤 4：全部通过**

运行（可以同时跑）：`cd backend && ./node_modules/.bin/vitest run`、`./node_modules/.bin/tsc --noEmit -p tsconfig.build.json`、`npm run lint`

预期：2797 条通过、1 条跳过，没有「无法准备测试库」；类型检查没有输出。

- [ ] **步骤 5：勾上 `tasks.md` 的对应项，提交**

```bash
git commit -m "说清楚系统日历和插件提醒都是手机 App 做的"
```

### Task 10：文档（tasks.md 3.1）

**文件：**
- 修改：`README.md`
- 修改：`docs/agent-architecture.md`
- 修改：`docs/architecture.md`
- 修改：`openspec/config.yaml`
- 修改：`openspec/design.md`
- 修改：`openspec/prd.md`

**接口：**
- 产出：`openspec/config.yaml` 写明有网页版，并多一条规则：改用户看得到的功能，要写明手机和网页各怎么做。

- [ ] **步骤 1：改文档**

```diff
diff --git a/README.md b/README.md
index 8361e7e..972b452 100644
--- a/README.md
+++ b/README.md
@@ -6,7 +6,7 @@
 
 ## 网页版
 
-电脑上可以用浏览器打开 <https://mysecretary.curryxu.com>，和 App 用同一套账号（账号、登录页和用户协议在 <https://curryxu.com>，代码在 curryxu 仓库）。目前支持聊天、日历和任务详情（勾选完成、删除日级任务）、设置和新手引导、意见反馈、关于、注销账号、复制、使用插件（安装卸载、连接账号、插件页、聊天里的插件卡片和每日卡片）；头像选择和 App 同步。新建和修改自建插件、语音、充值、到点提醒和写入系统日历还没有。
+电脑上可以用浏览器打开 <https://mysecretary.curryxu.com>，和 App 用同一套账号（账号、登录页和用户协议在 <https://curryxu.com>，代码在 curryxu 仓库）。目前支持聊天、日历和任务详情（勾选完成、删除日级任务）、按月复盘、设置和新手引导、意见反馈、关于、注销账号、复制、使用插件（安装卸载、连接账号、插件页、聊天里的插件卡片和每日卡片）；头像选择和 App 同步。新建和修改自建插件、语音、充值、到点提醒和写入系统日历还没有。
 
 ## 下载安装（Android）
 
@@ -37,7 +37,7 @@
 
 **日历与系统集成**
 - 月视图打点、日程详情、任务到上级目标的完整链路。
-- 按月复盘（App）：在「我的」页点「复盘」，看这个月安排和打勾了多少、早上下午晚上哪个时段最容易做完、哪些任务延期最多；没做完、被挪到后面的任务仍算在最初定的那个月。
+- 按月复盘：在「我的」页（网页是设置页）点「复盘」，看这个月安排和打勾了多少、早上下午晚上哪个时段最容易做完、哪些任务延期最多；没做完、被挪到后面的任务仍算在最初定的那个月。
 - 打开 App 或每次对话结束后，把今天起 30 天内有具体时间的日程写进手机系统日历（先删旧再写新，不会重复）。
 - 任务到点通知：任务开始的那一刻，App 自己给系统发一条通知，只显示任务标题，点开直接看这条任务；聊天里改了任务，通知跟着变。需要通知权限；Android 还要精确闹钟（Android 13 起安装即授予；拿不到时通知可能晚几分钟，「我的」页会提示）。新用户在引导页开启，老用户升级后默认关闭，到「我的」页打开「任务提醒」。夜间补上的新任务和挪到后面的过期任务，要等下次打开 App 才会有通知。部分国产手机可能需要允许 App 自启动、关闭电池优化，否则定时通知可能被系统拦住（目前只在荣耀 MagicOS 10 上试过，详见 [frontend/SETUP.md](frontend/SETUP.md)）。
 - 语音：iOS 和 Android 都支持按住说话，边说边出字，松开后文字留在输入框里，可以改完再发；识别由后端转给 Amazon Transcribe，不看界面语言，中文和英文都能识别，一句话里中英混着说也行，不保存录音。秘书的回复可以语音朗读，随时可关。
diff --git a/docs/agent-architecture.md b/docs/agent-architecture.md
index f313825..5fc9e3d 100644
--- a/docs/agent-architecture.md
+++ b/docs/agent-architecture.md
@@ -79,7 +79,7 @@ sequenceDiagram
 | `delete_task` | 删除；未完成的下级级联删除，已完成的下级保留并解除挂载作为历史 | `task_id` |
 | `decompose_task` | 把年/月/周目标批量拆成日级子任务（硬上限 30 条，超出整次失败，不写任何子任务） | `parent_task_id`、`sub_tasks[]`（每项可含可选 `plan_practice`：练习代号）；父目标有方案且方案仍对该用户可用时，每条子任务必须带 `plan_practice`，系统按代号从方案文件填 `title`、`estimated_duration_min`、`description`（做法 + 链接 + 来源行），模型给的标题和时长被忽略；代号缺失或不存在时整次失败；方案已卸载时按普通目标拆，不要求 `plan_practice` |
 | `undo_last_change` | 撤销上一次对话里对任务做的整批改动（新建、修改、删除、拆解） | 无 |
-| `sync_calendar` | 告知用户日历会自动同步（真正的写入由 App 完成，后端不碰手机日历） | 无 |
+| `sync_calendar` | 告知用户系统日历由手机 App 写：手机上说的，对话结束后就写；网页上说的，App 下次打开时写（后端不碰手机日历） | 无 |
 | `update_user_habit` | 把用户透露的作息、饮食、家庭安排等追加到用户档案，限定使用时机，普通排期不触发 | `content` |
 | `web_search` | 联网搜索实时信息（仅配置了 `tavily.api_key` 才提供）。快档只要摘要，深档由搜索服务提炼页面正文；每次成功搜索额外扣点，每条消息最多 2 次、深档最多 1 次 | `query`、`depth`（`quick` 缺省 / `deep`） |
 
diff --git a/docs/architecture.md b/docs/architecture.md
index 5cbdc8e..d918b33 100644
--- a/docs/architecture.md
+++ b/docs/architecture.md
@@ -178,7 +178,7 @@ frontend/lib/
 
 ### 网页版（`web/`）
 
-React 单页应用，和 App 调同一套 `/api` 接口，目前有聊天、日历、任务详情、设置、新手引导、意见反馈、关于、注销账号、复制、测试账户和插件（列表 `/plugins`、详情 `/plugins/<编号>`、插件页 `/plugin/<编号>`、聊天里的插件卡片和每日卡片；页面在 `src/pages/`，积木和卡片在 `src/plugins/`）。聊天用 `fetch` 读 SSE 流；登录用登录服务的 Cookie，脚本读不到令牌。后端的 `web-static.ts` 提供打包产物并给页面加 CSP（脚本只允许同源）；没有产物时不启用。
+React 单页应用，和 App 调同一套 `/api` 接口，目前有聊天、日历、任务详情、按月复盘（`/review`）、设置、新手引导、意见反馈、关于、注销账号、复制、测试账户和插件（列表 `/plugins`、详情 `/plugins/<编号>`、插件页 `/plugin/<编号>`、聊天里的插件卡片和每日卡片；页面在 `src/pages/`，积木和卡片在 `src/plugins/`）。聊天用 `fetch` 读 SSE 流；登录用登录服务的 Cookie，脚本读不到令牌。人离开再回来时重取看得到的内容（`src/comeback.ts`）。后端的 `web-static.ts` 提供打包产物并给页面加 CSP（脚本只允许同源）；没有产物时不启用。
 
 ## 7. 部署架构（AWS）
 
diff --git a/openspec/config.yaml b/openspec/config.yaml
index 8516372..687c941 100644
--- a/openspec/config.yaml
+++ b/openspec/config.yaml
@@ -2,7 +2,7 @@ schema: spec-driven
 
 # 项目背景：创建任何 OpenSpec 文档前，AI 都会读到这里。只写已核实的事实，过期或不确定的不要写。
 context: |
-  产品：「我的秘书」（英文名 mysecretary，智能日程助手），面向个人用户的 AI 私人秘书 App。
+  产品：「我的秘书」（英文名 mysecretary，智能日程助手），面向个人用户的 AI 私人秘书，有手机 App 和网页版，两边用同一套账号、同一段对话，方向是功能一致；现在各有什么见 openspec/prd.md 的平台表。
     - 用户用自然语言描述想做的事，LLM 把年/月/周/日四级任务逐级拆解成具体日程。
     - 聊天是任务内容的唯一编辑入口（聊天页，以及日历页、任务详情页底部的内嵌聊天框，三处共用同一段对话）；日历页和任务详情页上手动只能做两件事：勾选日级任务的完成状态、删除日级任务（删除记入撤销历史，对话里说「撤销上一次修改」可恢复），其余只读。
     - 服务端每晚（02:00 上海时区）批量排期；客户端在打开聊天页、每条 AI 回复结束、日历页初始化时，把今天起 30 天内有具体时间的日程同步到系统日历，并在 Android 和 iOS 上为这些任务安排到点的本地通知（不经过服务端）；用户勾选日级任务完成状态之后也会重新安排通知，但不重写系统日历；用户在页面上删除日级任务之后会做一次完整同步（重写系统日历、重排通知）；不做服务端推送。
@@ -12,6 +12,7 @@ context: |
     - 后端 backend/：NestJS + TypeScript、TypeORM + PostgreSQL、LangChain.js（工具调用）+ LangGraph.js（夜间批量）、
       DeepSeek（默认）或 Claude（配置 llm.provider 切换）、账号和登录在 curryxu.com 的独立服务、alipay-sdk、SSE 流式回复、vitest 测试。
     - 前端 frontend/：Flutter（iOS 和 Android 同一套代码）、Riverpod 状态管理、go_router、dio、flutter_secure_storage 存令牌。
+    - 网页 web/：React、React Router、TypeScript、Vite、Vitest，由后端在同一个域名下提供；文案在 web/src/i18n.ts，样式在 web/src/theme.css，登录靠 curryxu.com 登录服务的 Cookie。
     - 云端 deploy/：AWS 新加坡区域，ECS Fargate + ALB + RDS，CloudFormation，域名 mysecretary.curryxu.com。
     - 界面：支持中文和英文，语言入口在「我的」页和登录页（见 user/language）；界面文案在 frontend/lib/l10n/ 的两份 ARB，后端面向用户的文案在 backend/src/i18n/messages.ts，新增文案中英文要一起写。底部三个标签（聊天、日历、我的）；样式集中在 frontend/lib/theme/app_theme.dart（颜色 AppColors、字号 AppText、圆角 AppRadius），
       页面一律通过 context.colors 等取值，不写裸色值；颜色、字号、圆角的具体取值和设计原则见 openspec/design.md。
@@ -39,6 +40,7 @@ rules:
   proposal:
     - 全部用中文书写，二级标题按模板保留（Why、What Changes、Capabilities、Impact）。
     - 提案要写清楚「为什么现在做」和「不做什么」。
+    - 改到用户看得到的功能时，What Changes 或 Impact 里要写明手机 App 和网页版各怎么做；这次只做一边的，写原因，以及另一边什么时候补。
     - Impact 必须写明这次是否改变 openspec/prd.md、design.md、arch.md（产品范围、界面设计规范、架构决策或红线）；改变的话，同一个变更的任务里要包含更新它们。
   specs:
     - 全部用中文书写；### Requirement:、#### Scenario:、SHALL/MUST、WHEN/THEN 保持英文。
diff --git a/openspec/design.md b/openspec/design.md
index 9c04877..fd4c892 100644
--- a/openspec/design.md
+++ b/openspec/design.md
@@ -121,9 +121,12 @@
 网页版（`web/`）沿用第 2 节令牌，用原生 CSS 变量实现（`web/src/theme.css`，只定义用到的角色），深浅色跟随系统。
 
 - **主页 `/`**：顶栏是秘书头像和秘书名、右侧「插件」和昵称（点击进设置页），「插件」左边还有回主站的入口：宽屏是文字「curryxu.com」，窄屏放不下网址、是小房子图标（都在当前标签页打开）；聊天里两边气泡带头像。视口宽度不小于 900 像素时左日历（月历加当天任务）右聊天；更窄时分「聊天」「日历」两个标签（`web/src/pages/Home.tsx`）。
-- **内嵌聊天**：宽屏主页的聊天带选中日期的页面上下文；任务详情页 `/task/:id` 下方是带任务编号的聊天框。窄屏的日历标签下没有聊天框。
+- **内嵌聊天**：宽屏主页的聊天带选中日期的页面上下文；任务详情页 `/task/:id` 下方是带任务编号的聊天框。窄屏的「日历」标签底部是带选中日期的聊天框：平时只有输入框和一个展开的小箭头，发送后在上方展开，占内容区的一半（`web/src/chat/InlineChat.tsx`）。直接打开任务详情不加主动问候和每日卡片。
+- **日历**：今天是 `primarySoft` 底、`primary` 字；圆点 1 到 3 个，和手机一样。勾选圈 24 像素：过了点没打勾是 `warning`，正在做是 `primary`，还没开始是 `textWeak`，打了勾是 `success`；过了点的再写「未确认」，不只靠颜色（`web/src/calendar/`）。
+- **输入框**：随内容长到 4 行，再多在框里滚动。有键盘的设备 Enter 发送、Shift+Enter 换行；只有触屏的设备 Enter 换行，点「发送」才发（`web/src/chat/Composer.tsx`）。
+- **人回来就重取**：切回标签页、换回浏览器，或者 15 秒没碰过又动了一下，看得到的内容都重取一次，旧内容留着、不闪；插件自己的页面除外。主页上再看一遍该不该问候、出每日卡片（`web/src/comeback.ts`）。
 - **删除日级任务**：当天任务行和详情页顶栏各有「删除」按钮，没有左滑手势。
-- **账号页面**：`/settings`（设置，退出在这里）、`/onboarding`（注册后的两步引导：问候时间、睡眠和工作时段）、`/feedback`、`/about`（`web/src/pages/`）。预置头像和手机端是同一套（`web/src/avatar.tsx`）。
+- **账号页面**：`/settings`（设置，退出在这里）、`/onboarding`（注册后的两步引导：问候时间、睡眠和工作时段）、`/feedback`、`/about`、`/review`（按月复盘，入口在设置页点数下面，见第 4d 节）（`web/src/pages/`）。预置头像和手机端是同一套（`web/src/avatar.tsx`）。
 - **测试模式**：登录后的页面顶部有常驻横条，带「切回我的账户」（`web/src/TestBanner.tsx`）。
 - **复制**：消息、插件卡片、插件页的文字和提示条、任务备注旁有复制按钮（`web/src/copy.tsx`）；标明能复制的文字下方一直显示「复制」。
 - **插件**：入口是主页顶栏和设置页的「插件」。`/plugins` 是列表，分「已安装」和「还没安装」，已安装的点开进插件页、「管理」进详情；`/plugins/<编号>` 是详情，装卸、连接和断开账号、删除自建插件，操作按钮在「数据存在哪」「它会」「它碰不到」之后；`/plugin/<编号>` 是插件页，没安装时转到详情页（`web/src/pages/`）。授权在当前标签页打开第三方页面。没有新建和修改自建插件。
@@ -168,7 +171,7 @@
 
 规格在变更 `add-review-page` 的 `task/monthly-review` 里，归档后移进 `openspec/specs/task/`。
 
-- **数字由服务端给**：App 只显示 `GET /tasks/review` 返回的数，不在手机上另算（`frontend/lib/pages/review/review_page.dart`）。
+- **数字由服务端给**：App 和网页都只显示 `GET /tasks/review` 返回的数，不另算（`frontend/lib/pages/review/review_page.dart`、`web/src/pages/Review.tsx`）。两边内容和文字一样；网页把月份写在地址里，刷新、返回还是那个月。
 - **横条**：一根表示打勾数占安排数的百分比，底 `primarySoft`、填充 `primary`，高 8、全圆角，不引图表库；只用一种颜色，做得少不换警告色。数字直接写在旁边：件数 `caption`、`textSecondary`，百分比 `bodyStrong`、`textPrimary`。窄屏加大字号放不下时，数字折到下一行。
 - **措辞**：写「打勾」，不写「完成」，因为做了但没打勾的任务算不出来；没有延期记录时不写「没有拖延」（2026-12-25 之前的延期没有记）。
 
diff --git a/openspec/prd.md b/openspec/prd.md
index 18c41eb..650ab71 100644
--- a/openspec/prd.md
+++ b/openspec/prd.md
@@ -46,7 +46,7 @@
 | `task` | 年、月、周、日四级任务，聊天里编辑，日级任务可勾选完成和直接删除；在复盘页按月看安排和打勾了多少、什么时段最容易做完、延期最多的任务 | `hierarchy`；`monthly-review` 在变更 `add-review-page` 里，归档后移进 `openspec/specs/task/` |
 | `user` | 跟随系统的深浅色外观、中英文语言、个人资料和作息设置、账号注销；长按气泡、插件卡片、文字块，点备注旁的按钮和关于页的联系邮箱，一键复制；测试账户的清空和客户端测试模式 | `appearance`、`language`、`profile-settings`、`copy-text`、`test-account-mode`、`test-account-reset` |
 | `voice` | 按住说话（中英文混说也能识别），回复可语音朗读 | `input` |
-| `web` | 网页版：用 curryxu.com 的登录、聊天、月历和任务详情、设置和新手引导、反馈、关于、注销账号、复制、测试账户、使用插件；和 App 同一套账号 | `access`、`chat`、`calendar`、`account`、`test-account`；`plugins` 在变更 `add-web-app-plugins` 里，归档后移进 `openspec/specs/web/` |
+| `web` | 网页版：用 curryxu.com 的登录、聊天、月历和任务详情、按月复盘、设置和新手引导、反馈、关于、注销账号、复制、测试账户、使用插件；和 App 同一套账号 | `access`、`chat`、`calendar`、`account`、`test-account`；`plugins` 在变更 `add-web-app-plugins` 里，`review` 在 `add-web-review-and-parity` 里，归档后移进 `openspec/specs/web/` |
 
 规格路径都是 `openspec/specs/<领域>/<名称>/spec.md`。
 
@@ -67,18 +67,18 @@
 |---|---|---|---|
 | 官方安装包 | 有（GitHub Releases） | 无，作者用 Xcode 直接装机 | 不需要安装，浏览器打开 |
 | 登录注册、找回密码、协议确认、聊天、日历、任务详情 | 有 | 代码相同 | 有（账号页面和协议在 curryxu.com） |
-| 按月复盘 | 有 | 代码相同 | 无 |
+| 按月复盘 | 有 | 代码相同 | 有 |
 | 设置、新手引导、反馈、关于、注销账号、测试账户 | 有 | 代码相同 | 有（引导只有问候时间、睡眠和工作时段两步，设置里没有日历权限和任务提醒） |
 | 复制消息、插件卡片和任务备注 | 有 | 代码相同 | 有 |
 | 语音输入与朗读 | 有 | 代码相同 | 无 |
 | 插件 | 有 | 代码相同 | 能用：列表、详情和装卸、账号连接、插件页、聊天卡片和每日卡片；新建和修改自建插件只能在手机上 |
 | 同步系统日历 | 有 | 有（iOS 用 EventKit，需要用户授予完整访问，`calendar/sync`） | 无 |
 | 任务到点通知 | 有 | 有（`notification/task-reminder`） | 无 |
-| 插件到点提醒 | 有 | 有（`notification/plugin-reminder`，变更 `add-plugin-reminders`） | 不响；插件页和详情上写着几点提醒，回答过的，问和答在聊天记录里看得到 |
+| 插件到点提醒 | 有 | 有（`notification/plugin-reminder`，变更 `add-plugin-reminders`） | 不响；插件页和详情上写着几点「手机提醒你」，回答过的，问和答在聊天记录里看得到 |
 | 支付宝充值 | 有 | 入口提示「暂未开放」（`frontend/lib/providers/billing_provider.dart` 只在 Android 上视为支持支付） | 无 |
 | 苹果内购 | 无 | 后端 `POST /billing/iap/verify` 和前端调用封装还在，前端没有引入内购组件，实际用不了 | 无 |
 
-网页版只做上表「有」的部分。选中的秘书头像和用户头像记在账号上，手机和网页一致（`user/profile-settings`）。
+网页版只做上表「有」的部分，方向是和 App 功能一致；做不到的只有写系统日历和网页关掉以后的提醒。选中的秘书头像和用户头像记在账号上，手机和网页一致（`user/profile-settings`）。
 
 `billing/topup` 规格写的是同时支持 Apple IAP 和支付宝，与上面的现状不一致，已记录，未改规格。
 
```

- [ ] **步骤 2：检查**

运行：`openspec instructions proposal --change add-web-review-and-parity | grep -c "网页版各怎么做"`（预期 1）；`grep -rn "窄屏的日历标签下没有聊天框\|按月复盘 | 有 | 代码相同 | 无" openspec/*.md README.md docs`（预期没有输出）

- [ ] **步骤 3：勾上 `tasks.md` 的对应项，提交**

```bash
git commit -m "文档：网页有按月复盘，方案要写明手机和网页各怎么做"
```

### Task 11：收尾检查（tasks.md 3.2、3.3，主会话做）

- [ ] **步骤 1：** 后端测试、类型、lint；网页测试、类型、构建、lint 全跑一遍，把通过数写进 `tasks.md`。
- [ ] **步骤 2：** 真 Chrome 里对照两份原型和 design.md 的线框 9-17，浅色和深色、中文和英文、1280、390、320 宽。
- [ ] **步骤 3：** 连本机真实的后端走一遍「这份计划验证过什么」里的几件事，逐项写进 `tasks.md`。
