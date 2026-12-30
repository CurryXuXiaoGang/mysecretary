# 网页版第 3A 批（用插件）实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:subagent-driven-development。用 `- [ ]` 跟踪。

**Goal:** 网页上能安装、连接、打开和卸载插件，聊天里能用插件卡片；手机 App 修三处插件页的毛病。

**Architecture:** 网页在 `web/` 里加三个页面和一套积木组件，接口用现成的。后端只改授权的发起和回调（网页发起的回到网页），以及飞书笔记保存后的返回。手机端改插件页和插件详情页。

**Tech Stack:** NestJS、React + Vitest、Flutter + Riverpod。

**注意:** 实现和评审中有几条规则改过（例如每日卡片什么时候算显示过、插件不在了怎么办、手机的修复有几处），以 `specs/` 和 `design.md` 为准，下文没有逐处改。

**Spec:** 同目录 `proposal.md`、`design.md`、`specs/`、`mockups/`。规格是验收依据；本计划给接口、关键代码和必测场景，实现者按 TDD 写其余代码。

## Global Constraints

- 网页运行依赖仍只有 `react`、`react-dom`、`react-router-dom`；不用 `dangerouslySetInnerHTML`；接口一律走 `web/src/api.ts` 的 `api()`，路径不含 `/api`。
- 插件给的任何文字都当纯文本；链接只有 `http:`、`https:` 才能点，一律 `target="_blank" rel="noopener noreferrer"`，没有自带文字时显示「查看原文」。
- 颜色只用 `web/src/theme.css` 的变量，新增三个：`--success`（浅 `#10B981`、深 `#34D399`）、`--warning`（浅 `#F59E0B`、深 `#FBBF24`）、`--primary-soft`（浅 `#4F6AF01A`、深 `#8296F729`）。唯一例外是插件图标，颜色来自登记表的 `icon.color`，底色为它的 15%。
- 中英文文案一起写，手机端已有的同义文案逐字一致（`frontend/lib/l10n/app_{zh,en}.arb` 的 `plugin*`、`plugins*`、`linkOpenFailed`），网页新增的文案见各任务。
- 插件编号拼进地址时用 `encodeURIComponent`。
- 用户可见的错误用服务端返回的 `message`（`api()` 已处理）。
- TDD：先写测试，看它因为缺功能而失败，再实现。测试断言行为，不断言内部实现。
- Node 24；后端用 `./node_modules/.bin/vitest`，类型检查另跑 `./node_modules/.bin/tsc --noEmit -p tsconfig.build.json`；手机端用 `dart analyze`，不用 `flutter analyze`（中文路径会崩），不改 `pubspec.lock`。
- 数据库测试用 `localhost:5432`，要真的跑到，不能被跳过。
- 每个任务只提交自己目录下的文件，用 `git add <路径>`，不用 `git add -A`、不用 `git stash`、不 push。提交信息结尾 `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`。

## 文件结构

```
backend/src/plugins/
  plugin-connection.service.ts     发起授权加前缀；回调结果带 client
  plugin-oauth.controller.ts       网页发起的跳回网页
  plugins.controller.ts            接受 { client?: 'web' }
  feishu-notes/                    存上了但列表没取回时返回页面
web/src/
  plugins/types.ts                 插件接口类型
  plugins/PluginIcon.tsx           图标
  plugins/Blocks.tsx               八种积木（页面和聊天共用）
  plugins/PluginCard.tsx           聊天里的插件卡片
  plugins/daily.ts                 每日卡片的「今天显示过没有」
  pages/Plugins.tsx                /plugins
  pages/PluginDetail.tsx           /plugins/:id
  pages/PluginPage.tsx             /plugin/:id
  Confirm.tsx                      从 Settings.tsx 移出来的确认框
  useMounted.ts                    从 Settings.tsx 移出来
frontend/lib/pages/plugins/        插件页、详情页
```

---

### Task 1: 后端：授权回到网页，飞书笔记存上了就给新页面（tasks 1.1、1.2）

**Files:** Modify `backend/src/plugins/plugin-connection.service.ts`、`plugin-oauth.controller.ts`、`plugins.controller.ts`、`feishu-notes/feishu-notes.provider.ts`、`feishu-notes/feishu-notes.page.ts`；Test `plugin-connection.start.http.spec.ts`、`plugin-connection.callback.http.spec.ts`、`feishu-notes/feishu-notes.page.spec.ts`

**Interfaces (Produces):**
- `POST /api/plugins/:id/connection/start`，请求体可选 `{ client?: 'web' }`；没有请求体、空对象、其他值都当作手机发起。返回 `{ authorizeUrl }` 不变。
- 回调对网页发起的授权返回 302，`Location` 是站内相对路径：`/plugins/<编号>?connect=<ok|denied|unavailable|setupFailed>`；链接失效（过期、用过、查不到）是 `/plugins?connect=linkExpired`。响应带 `Cache-Control: no-store`，不带凭证。
- 手机发起的（没有前缀）和现在逐字节一样。

关键代码：
```ts
// plugin-connection.service.ts
/** 网页版发起的授权，标识带这个前缀：结束后跳回网页，不是停在「回到 App」的页面。
 *  写在标识里而不是表里：链接失效时表里已经没有这一行，仍要知道该回哪里 */
export const WEB_STATE_PREFIX = 'w.';
// start(user, pluginId, client?: 'web')
const state = `${client === 'web' ? WEB_STATE_PREFIX : ''}${randomBytes(32).toString('base64url')}`;
```
```ts
// plugin-oauth.controller.ts：在拼 HTML 之前
if (state?.startsWith(WEB_STATE_PREFIX)) {
  const reason = result.ok ? 'ok' : (result.reasonKey ?? 'plugin.connect.linkExpired').replace('plugin.connect.', '');
  const path = result.pluginId ? `/plugins/${encodeURIComponent(result.pluginId)}` : '/plugins';
  return void res.header('Cache-Control', 'no-store').redirect(302, `${path}?connect=${reason}`);
}
```
`catch` 里（数据库断开等）同样按前缀处理：网页发起的跳 `/plugins?connect=unavailable`。`state` 可能被传成数组（`?state=a&state=b`），先确认是字符串再用。

必测：成功、拒绝、换取失败、`onConnected` 抛错、过期、第二次打开、服务抛异常，各一条断言状态码、`Location`、`Cache-Control`；`Location` 永远以 `/plugins` 开头（把插件编号之外的参数伪造成外部网址也一样）；手机发起的成功和失败断言仍是 200 HTML 且带 `mysecretary://`；`{ client: 'web' }` 时授权地址里的 `state` 以 `w.` 开头且能在表里查到；没有请求体时不带前缀、返回 200。

飞书笔记：`handleAction` 里 `recentNotes` 抛错的分支，现在返回 `{ toast }`。改为 `{ page: <输入框 + 警告提示条「飞书暂时不可用…」>, toast }`，标题和输入框与 `buildHomePage` 相同（输入框的定义只写一处）。写入失败的分支不变，仍只有提示。必测：写入成功而取列表失败时有 `page`（第一块是 `add_note` 的输入框，含警告提示条）、`toast` 仍是「已记到飞书」、过 `validateActionResult`、`addNote` 只调用一次；写入失败时没有 `page`。

提交：`插件授权：网页发起的回到网页；飞书笔记存上了就清空输入框`

---

### Task 2: 手机 App 三处修复（tasks 5.1）

**Files:** Modify `frontend/lib/providers/plugin_page_provider.dart`、`pages/plugins/plugin_page.dart`、`pages/plugins/widgets/plugin_block_view.dart`、`pages/plugins/plugin_detail_page.dart`；Test `frontend/test/plugin_page_test.dart`、`plugin_block_view_test.dart`、`plugin_connect_flow_test.dart`

**Interfaces:** 无。规格：`specs/plugin/page/spec.md`、`specs/plugin/account-link/spec.md`。

行为：
1. `PluginPageState` 增加 `int version`：每收到一份新页面（`load` 成功，或动作返回了 `page`）加一；动作只有提示或失败时不变。`PluginPageScreen` 用 `ValueKey(state.version)` 作滚动区的 key，输入框、搜索框和滚动位置随新页面重来。注意 `load()` 会先把状态换成加载中，序号不能因此归零。
2. `_InputBlockView` 内容去掉首尾空白后为空时，提交按钮 `onPressed: null`，回车也不提交；提交的文字保持用户原文（不去空白）。搜索框不变，空着提交仍然可以（用来清除搜索）。
3. 详情页按钮的判断顺序：需要账号且**没装但已连接** → 「安装」；需要账号且没连接或需要重新连接 → 「同意并连接」；其余照旧。没装但已连接时标题下仍显示「已连接飞书」。

必测（都要先在现有代码上失败）：
- 提交后服务端返回新页面 → 输入框空；只返回 `toast` → 文字还在；请求失败（500）→ 文字还在。
- 50 条记录滚到第 40 条点它，返回带警告提示条的新页面 → 提示条的 `dy` 在 0 到屏幕高度之间；只返回 `toast` 时滚动位置不变。
- 空和全空白时按钮不可用、不发请求；输入后可用。
- 没装但已连接：有「安装」，没有「打开」「断开连接」「同意并连接」；点安装后出现「打开」「断开连接」，不调用 `/connection/start`。

验证：`flutter test` 全过；`dart analyze` 与改之前的问题数一致。

提交：`手机插件页：提交后清空输入框并回到顶部，空内容不能提交；清空后的测试账户能重新安装飞书笔记`

---

### Task 3: 网页：入口、列表、详情（tasks 2.1、2.2）

**Files:** Create `web/src/plugins/types.ts`、`plugins/PluginIcon.tsx`、`pages/Plugins.tsx`、`pages/PluginDetail.tsx`、`Confirm.tsx`、`useMounted.ts`、`plugins.test.tsx`；Modify `App.tsx`、`pages/Home.tsx`、`pages/Settings.tsx`、`pages/PageHeader.tsx`、`calendar/useLoad.ts`、`i18n.ts`、`theme.css`

**Interfaces (Produces):**
```ts
// plugins/types.ts：字段名与 backend/src/plugins/plugins.dto.ts、plugin-output.ts 一致
export type Connection = 'none' | 'connected' | 'needs_reauth';
export type PluginSummary = {
  id: string; name: string; icon: { glyph: string; color: string }; intro: string; needsAccount: boolean;
  hasDailyCard: boolean; installed: boolean; serviceName: string | null; connection: Connection | null;
  kind: 'plugin' | 'plan' | 'recipe'; mine: boolean; needsFix: boolean;
};
export type PluginDetail = PluginSummary & { description: string; dataLocation: string; willDo: string[]; cannotDo: string[] };
export type PluginAction = { id: string; payload?: Record<string, unknown> };
export type PluginCardItem = {
  title?: string; body?: string; meta?: string; tags?: string[]; link?: { url: string; label?: string };
  action?: PluginAction; copy_text?: string;
};
export type PluginBlock =
  | { type: 'section'; title: string }
  | { type: 'text'; text: string; copyable?: boolean }
  | { type: 'card_list'; items: PluginCardItem[] }
  | { type: 'buttons'; buttons: { label: string; style: 'primary' | 'secondary'; action: PluginAction }[] }
  | { type: 'search'; placeholder: string; value?: string; action: PluginAction }
  | { type: 'input'; placeholder: string; multiline: boolean; submitLabel: string; action: PluginAction }
  | { type: 'empty'; title: string; body?: string }
  | { type: 'notice'; tone: 'info' | 'warning'; text: string };
export type PluginPageSpec = { title: string; blocks: PluginBlock[] };
export type PluginCardRecord = { pluginId: string; pluginName: string; card: { title?: string; blocks: PluginBlock[] } };

// calendar/useLoad.ts：返回值增加 status?: number，是最近一次失败的 HTTP 状态（断网为 0），成功后清掉
// pages/PageHeader.tsx：PageHeader({ title, fallback = '/settings', children })；fallback 是直接打开地址时「返回」去哪里，children 放右侧
// Confirm.tsx：原样移出 Settings.tsx 的 Confirm；useMounted.ts 同理
// PluginIcon({ icon, size = 36 })；PluginTags({ plugin }) 画「方案」「我建的」「需要修改」
```

行为要点：
- `Home` 顶栏昵称左边加 `<Link to="/plugins">插件</Link>`；`Settings` 在「意见反馈」那组上面加一组，只有「插件 ›」。
- `/plugins`：`useLoad<PluginSummary[]>('/plugins')`。标签页重新可见时重取（手机上可能刚装过）。一行里图标、名字、简介是一个链接，「管理」是另一个链接，不能互相嵌套。`needsFix` 的不是链接而是按钮，点开对话框：`t('pluginNeedsFixHint')`，按钮「删除」「取消」，删除调 `DELETE /plugins/mine/:id`（返回 204，没有响应体）后重取。
- `/plugins?connect=linkExpired`（以及其他值）：顶部显示一句提示，随后用 `history.replaceState` 语义（react-router 的 `navigate(..., { replace: true })`）去掉参数，提示保留到离开页面。
- `/plugins/:id`：`useLoad<PluginDetail>(`/plugins/${encodeURIComponent(id)}`)`。`status === 404` 显示「插件不存在」不给重试；其他错误显示原因和重试。`key={id}` 保证换插件时状态重来。返回去 `/plugins`。
- 按钮（在三块说明之后）：没装且已连接，或不需要账号且没装 → 「安装」；需要账号且没连接或需要重新连接 → 「同意并连接<服务名>」，需要重新连接时上面有一句 `pluginNeedsReauthWarning`，已安装的另有「卸载」；已安装可用 → 「打开」（链接到 `/plugin/:id`）、需要账号的有「断开连接」、「卸载」。自建的另有「删除」和一句 `t('pluginEditOnPhone')`。
- 所有操作共用一个忙标记，请求没回来时全部按钮不可用；失败显示原因，状态不变。安装、卸载、断开成功后重取详情，以服务端为准。
- 连接：没装先 `POST /plugins/:id/installation`，再 `POST /plugins/:id/connection/start` `{ client: 'web' }`，拿到地址后确认协议是 `https:` 再 `location.assign`（写成可替换的小函数，测试里替换）。安装成功但发起失败时，重取详情并显示原因。
- 授权返回：读 `?connect=`，去掉参数。`ok` 且详情的 `connection === 'connected'` 才显示「已连接<服务名>」；`ok` 但其实没连上，不显示成功。`denied`、`unavailable`、`setupFailed`、`linkExpired` 显示对应文案（服务名从详情取），其他值忽略。
- 请求返回时已经离开页面或换了账户，不再跳转、不再改状态。

网页新增文案（中 / 英）：`pluginsInstalled` 已安装 / Installed；`pluginsNotInstalled` 还没安装 / Not installed；`pluginManage` 管理 / Manage；`pluginNotFound` 插件不存在 / Plugin not found；`pluginEditOnPhone` 要修改请用手机 App / Use the mobile app to edit it；`pluginNeedsFixHint` 这个插件的内容读不出来，请在手机 App 里修改，或者删除它 / This plugin can't be read. Fix it in the mobile app, or delete it；`connectDenied` 你在{service}里取消了授权 / You cancelled authorization in {service}；`connectUnavailable` {service}暂时连不上，请稍后再试 / {service} is temporarily unavailable. Please try again later；`connectSetupFailed` 在{service}里准备笔记表失败，请稍后重试 / Couldn't set things up in {service}. Please try again later；`connectExpired` 链接已失效，请重新连接 / The link has expired. Please connect again。

必测：`web/plugins` 的「插件入口和地址」「插件列表」「插件详情和装卸」「在网页上连接第三方账号」「网页上的自建插件」每个场景；另外：连点两次安装只发一个请求；从主页进插件再返回，聊天草稿还在；`location.assign` 收到的不是 https 时不跳转并提示 `linkOpenFailed`；测试账户没装但已连接时显示「安装」；换账户（`storage` 事件）后旧请求晚到不显示。原有测试全过。

提交：`网页：插件列表、详情和账号连接`

---

### Task 4: 网页：插件自己的页面（tasks 3.1）

**Files:** Create `web/src/plugins/Blocks.tsx`、`pages/PluginPage.tsx`、`pluginpage.test.tsx`；Modify `App.tsx`、`copy.tsx`、`i18n.ts`、`theme.css`

**Interfaces:**
- Consumes: Task 3 的类型、`PageHeader`、`useLoad().status`。
- Produces: `<Blocks blocks={PluginBlock[]} onAction?={(action: PluginAction, text?: string) => void} busy?={boolean} />`。不传 `onAction` 时，带动作的卡片只是普通卡片，按钮、搜索、输入三种积木不画。`CopyButton` 增加可选 `always?: boolean`：不随悬停隐藏。`cardCopy(item)` 从 `Chat.tsx` 移到 `Blocks.tsx` 并导出。

行为要点：
- `/plugin/:id`：`useLoad<PluginPageSpec>(`/plugins/${id}/page`)`。403 → `<Navigate to="/plugins/:id" replace>`；404 → 「插件不存在」；其他 → 原因和重试。
- 动作：`app:open_detail` 直接 `navigate('/plugins/:id')`；其他 `app:` 开头的忽略；其余 `POST /plugins/:id/actions` `{ action, payload?, text? }`。用 `ref` 挡住第二次点击，不能只靠 `disabled`。
- 返回 `page`：整页替换，给积木区换 `key`，`window.scrollTo(0, 0)`（测试模式下滚动容器是 `.testmode` 里的页面，也要回到顶部）。只有 `toast` 或失败：什么都不动。动作返回 403（别处刚卸载）→ 转详情页。
- 底部提示：`role="status"`，约 3 秒后消失，新的替换旧的。
- 输入框：去空白后为空不能提交；单行时回车提交，中文组字中的回车不算（复用 `Chat.tsx` 的 `shouldSend` 判断）；提交原文。搜索框：可以空着提交，此时不带 `text`；初值为 `value`。
- 卡片：有动作且能执行时，标题和正文放在一个 `<button>` 里；链接、复制在按钮外。
- 不认识的 `type` 返回 `null`。

必测：「插件自己的页面」每个场景；八种积木各至少一条；`javascript:`、`data:`、格式不对的地址都不成为链接；动作进行中所有按钮和输入框不可用；动作进行中离开页面不报错；返回的页面里有不认识的积木照常显示其余部分。

提交：`网页：插件自己的页面`

---

### Task 5: 网页：聊天里的插件卡片和每日卡片（tasks 4.1、4.2）

**Files:** Create `web/src/plugins/PluginCard.tsx`、`plugins/daily.ts`、`plugins/daily.test.ts`；Modify `chat/Chat.tsx`、`chat/store.tsx`、`chat/merge.ts`、`types.ts`、`pages/Home.tsx`、`chat/Chat.test.tsx`、`chat/chat.test.ts`、`i18n.ts`、`theme.css`

**Interfaces:**
- Consumes: Task 3 的 `PluginCardRecord`；Task 4 的 `Blocks`、`cardCopy`。
- Produces: `<PluginCard record={PluginCardRecord} daily?={boolean} />`；`Message` 增加 `isDailyCard?: boolean`；`useChat().open(user)` 不变，每日卡片在它内部、问候之后另行进行。

行为要点：
- 卡片顶部是插件名（加「每日卡片」标签），中间 `<Blocks>`，底部「打开插件」链接到 `/plugin/<编号>`；没装时那个页面自己会转详情（Task 4），这里不用查安装状态。
- `Message.pluginCards` 的类型换成 `PluginCardRecord[]`，删掉旧的 `CardBlock`、`CardItem`。
- 每日卡片（`daily.ts`）：`shownToday(userId, now)`、`markShown(userId, now)`，键 `dailyCards:<userId>`，值是本地日期 `YYYY-MM-DD`（复用 `calendar/model.ts` 的 `dateKey`）。
- 时机：`greet()` 完成之后（无论有没有问候），没显示过就 `GET /plugins/daily-cards`，不等它，不影响 `opening`。取历史失败时不取卡片。空数组不记为已显示。失败不提示。
- 放进列表之前依次确认：还是同一个账户；`ChatProvider` 还在；今天还没显示过（另一个标签页可能刚显示）；没有正在进行的回复，有就等它结束再重新确认一遍。放进去之后才 `markShown`。
- 同一个 `ChatProvider` 里同时只有一个请求。
- `merge.ts`：带 `isDailyCard` 的本地消息和问候一样，不参与同内容顶替。
- 每日卡片消息没有文字，气泡里不留空行，也没有整条消息的「复制」。

必测：「聊天里的插件卡片」「每日卡片」每个场景；回复进行中取到卡片，结束后顺序是 问题、回答、卡片；取到时别的标签页已经记过今天，不显示；请求在途时换账户不显示、不记；连续两次 `open` 只有一个请求；发一条消息触发合并后，卡片还在原来的位置且只有一张；聊天里带动作的卡片不是按钮。现有复制测试保持通过（`插件卡片只读显示` 这条按新行为改：多了「打开插件」链接）。

提交：`网页：聊天里的插件卡片和每日卡片`

---

### Task 6: 文档（tasks 6.1）

更新 `openspec/prd.md`（平台范围「插件」一行、能力地图 `web` 行加 `plugins`、第 77 行附近「插件页还没有」之类的旧说法）、`openspec/design.md` 3b（网页布局加插件三页、入口、卡片；第 5 节插件约定注明动作返回新页面后清空）、`openspec/arch.md`（网页模块、授权返回的决策）、`README.md`、`docs/architecture.md`（接口表里 `connection/start` 的可选字段和回调的两种返回）。提交：`文档：网页版插件`

之后由控制者做：真实后端加假飞书的端到端、整支评审、开 PR。
