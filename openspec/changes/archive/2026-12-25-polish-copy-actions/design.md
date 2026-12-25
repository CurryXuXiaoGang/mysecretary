## Context

动机和范围见 `proposal.md`，行为要求见 `specs/user/copy-text/spec.md`。本变更建立在 `add-copy-actions` 之上（它的公共复制组件、`copy_text` 字段、「已复制」提示都直接复用）。以下是已对照代码核实的现状：

- 关于页（`frontend/lib/pages/about/about_page.dart`）：「联系我们」是一个 `_InfoCard`（`Card` 加行间 1px 分隔线），里面两个 `_InfoRow`，每行就是左边标签、右边灰色值两个 `Text`，邮箱地址直接写死在页面里（第 78、79 行）；整行没有任何点击或选中。
- 聊天状态（`providers/chat_provider.dart`）：`completedReplies` 在三种情况下都会加一——收到 `done`（正常结束）、收到 `error` 块（服务端报错）、请求抛异常；出错的两种同时会把 `state.error` 设成非空，正常结束会清掉它。
- 没有界面的宿主组件有先例：`pages/chat/widgets/chat_speaker.dart` 用 `ref.listen` 监听聊天状态，用 `TickerMode.valuesOf(context).enabled` 判断自己是不是当前可见的页面，只有可见的才动手。
- 底部三个标签用的是 `ShellRoute`（`main.dart`），不是保留状态的 `StatefulShellRoute`：从聊天页切到日历页，聊天页会被销毁。所以聊天页挂着的宿主，用户在日历页时它不存在。
- 「只提示一次」有先例：聊天页的问候、`services/plugin_daily_cards.dart` 都用 `shared_preferences` 存一个本机的布尔标记。
- 「记一条」确认卡片（`backend/src/plugins/feishu-notes/feishu-notes.provider.ts` 的 `add_note`）：卡片里一张卡，`body` 取笔记前 100 字，没有 `copy_text`；笔记内容本来就被限制在 2000 字以内（`content: z.string().min(1).max(2000)`），和 `copy_text` 的上限一致。
- 主题里 `snackBarTheme` 已配好（浮动、`ink` 底、`onInk` 文字、圆角 `md`），`add-copy-actions` 的「已复制」就用它。

## Goals / Non-Goals

**Goals:**

- 三处都复用 `add-copy-actions` 已有的东西，不新增颜色、字号、圆角令牌，不新增依赖。
- 提示只打扰一次，打扰得很轻。

**Non-Goals:**

- 不做选中一小段文字复制、不做邮箱的 `mailto:`、不做常驻复制图标、不改充值记录、不修飞书笔记页积木超限的既有问题、不动网页版（理由见 `proposal.md`）。

## 前端界面（小改）

这是前端小改：没有新页面，不改布局和颜色，只在一行里加一个图标、弹一条提示，都用现有令牌。所以画 ASCII 线框，不放 HTML 原型。框线只画左边和上下，中文在等宽字体里宽度不齐，不画右边线。

**线框 A：「关于」页的联系邮箱**

<table>
<tr><th>改前</th><th>改后</th></tr>
<tr>
<td>
<pre>
+--------------------------------
| 联系我们
| +------------------------------
| | 产品反馈     feedback@mysecretary.app
| | ------------------------------
| | 商务合作     business@mysecretary.app
| +------------------------------
+--------------------------------
</pre>
</td>
<td>
<pre>
+--------------------------------
| 联系我们
| +------------------------------
| | 产品反馈     feedback@mysecretary.app [1 复制图标]
| | ------------------------------
| | 商务合作     business@mysecretary.app [1 复制图标]
| +------------------------------
|   +------------------
|   | [2 已复制]
|   +------------------
+--------------------------------
</pre>
</td>
</tr>
</table>

- [1 复制图标]：新增。每行邮箱右边一个 `Icons.content_copy_outlined`（18px，`textSecondary`，和备注旁的按钮同一个图标），整行是一个可点的区域（有点按的水波纹），点哪里都复制这一行的邮箱；图标本身带提示文字「复制」。行的内边距不变（还是上下各 14px）；窄屏（比如 360dp 宽）或大字号下放不下时，邮箱在自己那一格里换行，不把图标挤出屏幕（这一行原来没有处理过宽的情况，加图标后更容易挤）。「版本」「更新时间」两行不带图标、不可点。另外 `_InfoCard` 的 `Card` 加了裁剪，整行点按的水波纹不会溢出圆角。
- [2 已复制]：新增。点了之后屏幕下方浮出的短暂提示，就是 `add-copy-actions` 里的那一条（`snackBarTheme`，约 1.5 秒）。

**线框 B：第一次看到回复后的提示（聊天页）**

<table>
<tr><th>改前</th><th>改后</th></tr>
<tr>
<td>
<pre>
+--------------------------------
| (AI) +-------------------------
|      | 记好了
|      | 09:12
|      +-------------------------
|  [输入条]
+--------------------------------
</pre>
</td>
<td>
<pre>
+--------------------------------
| (AI) +-------------------------
|      | 记好了
|      | 09:12
|      +-------------------------
|  +------------------------
|  | [3 长按消息或卡片可以复制]
|  +------------------------
|  [输入条]
+--------------------------------
</pre>
</td>
</tr>
</table>

- [3 长按消息或卡片可以复制]：新增。第一次看到秘书正常答完一条回复时，屏幕下方浮出一条提示，约 3 秒后自己消失；样式就是主题里现成的 `snackBarTheme`（`ink` 底、`onInk` 文字、圆角 `md`），和「已复制」是同一种。每台设备只出现一次。

## 后端影响范围

模块名用 `openspec/arch.md` 里的。

```mermaid
flowchart LR
  App["Flutter App<br/>关于页、聊天页提示、复制组件"]:::chg
  subgraph plugins["plugins 模块"]
    Feishu["feishu-notes/<br/>add_note 确认卡片"]:::chg
    Output["plugin-output.ts<br/>copy_text 已在卡片格式里"]:::same
    Runtime["plugin-runtime.ts"]:::same
  end
  Chat["chat 模块<br/>随消息保存 plugin_cards"]:::same
  DB[("PostgreSQL<br/>chat_messages.plugin_cards")]:::same
  Feishu -- "确认卡片多带 copy_text" --> Runtime
  Runtime --> Output
  Output -- "聊天卡片" --> Chat
  Chat --> DB
  Chat -- "聊天历史、SSE" --> App
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  classDef add fill:#BBF7D0,stroke:#16A34A,color:#1f2937
  classDef del fill:#FECACA,stroke:#DC2626,color:#1f2937
  classDef same fill:#F3F4F6,stroke:#9CA3AF,color:#1f2937
```

**改动点清单**

| 位置 | 改什么 | 对应任务 |
|---|---|---|
| `plugins/feishu-notes/feishu-notes.provider.ts` 的 `add_note` | 确认卡片在笔记比 100 字长时多带 `copy_text`（笔记正文全部） | 1.1 |
| Flutter `l10n/` | 加一条提示文案（中英文） | 2.1 |
| Flutter `services/copy_hint.dart`（新增） | 读写「已提示过」的本机标记 | 2.2 |
| Flutter `widgets/copy_actions.dart` | 弹出复制菜单时写这个标记 | 2.3 |
| Flutter `pages/chat/chat_page.dart` 加新宿主 | 第一次正常答完时弹一次提示 | 2.4 |
| Flutter `pages/about/about_page.dart` | 联系邮箱行可点、带复制图标 | 3.1 |

`plugin-output.ts`、`plugin-runtime.ts`、`chat` 模块、数据库表结构都不用改：`copy_text` 已经是卡片格式的一部分，`chat` 只是把卡片原样存进已有的 `plugin_cards` 列。处理流程没有变（只是多带一个字段），所以不另画流程图。

## Decisions

### D1：关于页用「整行可点加可见图标」，不用长按菜单、不用 `mailto:`

邮箱是短文字、只有「复制」这一个用途，而且在页面里没人会想到去长按它，所以学备注旁的按钮（`add-copy-actions` D5）：放一个看得见的图标，整行可点。放弃的方案：沿用长按弹菜单——没有任何可见线索，用户根本不会发现；点一下打开邮件应用（`mailto:`）——手机上可能没装邮件应用，打不开时用户更困惑，而且 `services/link_opener.dart` 现在只认 http 和 https，要多一套失败处理。

### D2：确认卡片的全文规则和聊天里搜笔记的卡片一样

笔记比卡片显示的 100 字长时，`copy_text` 就是笔记正文的全部，不含标题和标签（标题没填时取正文前 20 字，带上会让开头重复，同 `add-copy-actions` D8）。`add_note` 收的笔记本来就最长 2000 字，所以不用再截断，也不用像插件页那样做预算（一次只返回一张卡片）。不抽公共函数：现在 `toCardItems` 和 `add_note` 各一处，写法都是一行，抽出来比重复还啰嗦。

### D3：提示用现成的底部提示条，不用气泡下的一行字、不用弹窗

提示条是 `add-copy-actions` 里「已复制」同一种样式，几行代码，不改气泡布局，3 秒自己消失。放弃的方案：在第一条回复的气泡下面插一行小字——要改气泡布局，而且会随聊天记录一起滚走、第二次打开聊天页又在历史里；一次性引导弹窗——要用户点掉，打断一次正常的聊天，对一条「小窍门」来说太重；每条助手气泡下放常驻复制图标——见 `proposal.md`「不做」。

### D4：提示只挂在聊天页，仿 `ChatSpeaker` 做一个没有界面的宿主

聊天页是用户最常用的聊天入口。日历页和详情页的内嵌聊天框三处共用一份聊天状态，如果每处都挂一个宿主，会重复提示、互相抢那一次机会。宿主的做法照 `ChatSpeaker`：`ref.listen` 监听 `completedReplies`，只有当前页面可见（`TickerMode` 开着）才动手；增加后再看 `state.error` 是不是空，不空就是出错结束，不提示、也不写标记。聊天页和日历页之间切换会销毁聊天页（`ShellRoute`），所以用户在日历页内嵌聊天框里收到的回复，宿主根本不在，自然不触发，也不会用掉机会。代价：只用内嵌聊天框、从不打开聊天页的用户看不到这条提示，接受。

### D5：「已提示过」只存本机，用户自己发现长按复制也算

用 `shared_preferences` 存一个布尔标记（`copy_hint_done`），不进服务端：服务端存要加接口和表，为一条小窍门不值得；换手机会再提示一次，接受。弹出复制菜单时（`CopyOnLongPress` 里）也写这个标记——用户既然已经会用，就别再教了。放弃的方案：只存内存——退出 App 就重来，一直打扰。读标记失败时不提示（宁可不弹）。老用户升级后会在第一次正常答完时看到一次，接受。

### D6：测试用 `SharedPreferences.setMockInitialValues`

和聊天页问候的测试一样，用 `SharedPreferences.setMockInitialValues` 预置标记，覆盖「第一次」「提示过」「用过长按」三种初始状态；时长用 `tester.pump` 推进。

## Risks / Trade-offs

- [提示条浮在输入条上方，可能短暂挡住一点] → 3 秒就消失，聊天页里已有同类的提示（输入过长的提示）先例；真机验证 5.1 时留意。
- [老用户升级后会看到一次，可能觉得多余] → 只出现一次、文案是中性的「长按可以复制」，接受。
- [换手机或清除数据后会再提示一次] → 本机存储的代价，接受。
- [`completedReplies` 在报错时也会增加，宿主要靠 `state.error` 区分] → 任务 2.4 的测试覆盖「出错结束不提示、下次正常结束仍提示」。
- [确认卡片在 `chat_messages.plugin_cards` 里多存全文] → 每条消息最多 3 张卡片、每张最多 2000 字，只有长笔记才有，不改表。

## Migration Plan

没有数据迁移，没有新接口。后端和前端可以任意先后发布：

- 先发后端：老 App 忽略确认卡片里的新字段，照常显示。
- 先发前端：新 App 遇到没有 `copy_text` 的确认卡片，按显示的内容复制；关于页和提示不依赖后端。
- 回滚：直接 revert，本机存下的「已提示过」标记留着无害。

**归档**：本变更的规格是往主规格 `user/copy-text` 里加要求（`add-copy-actions` 已于 2026-12-25 归档），没有先后顺序要求。

## 已知遗留

- 只用内嵌聊天框、从不打开聊天页的用户看不到首次提示（D4）。
- 选中一小段文字复制、读屏软件的「复制」动作、Android 13 及以上提示重复，仍然是 `add-copy-actions` 里记下的遗留，本变更不碰。
- 飞书笔记插件页积木超过 60 个上限的既有问题，要单独开修复变更。

## 与旧文档的关系

没有与 `openspec/design.md`、`prd.md`、`arch.md` 现有内容冲突的地方。基线要补的内容见 `tasks.md` 第 4 组。

> 2026-12-25 补记：`add-web-app-account` 把两个 `mysecretary.app` 邮箱（没有这个域名）换成了一行 `support@curryxu.com`，可点击复制的行为不变。上文提到两个旧邮箱和两行的地方按此理解，规格以本变更的 `specs/user/copy-text/spec.md` 为准。
