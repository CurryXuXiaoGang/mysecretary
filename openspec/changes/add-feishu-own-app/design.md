## Context

飞书笔记现在用一个企业自建应用，只有本企业成员能授权。改成：每个用户在自己的飞书里一键建一个应用（两步：建应用、授权），之后和现在一样读写笔记表。

## 接口约定（网页和 App 照这一节做）

### 1. 插件详情多一个字段

`GET /api/plugins/:id` 返回里新增 `appConnect`。别的插件、以及仍用老办法连接的账户是 `null`（老办法照旧调 `connection/start`）。

```ts
appConnect: null | {
  notes: string[];         // 没连上时，按钮上方逐行显示
  buttonLabel: string;     // 主按钮文字
  disconnectNote: string;  // 断开确认框的正文，代替通用那一句
  flow: Flow | null;       // 进行中或刚失败的连接；null 就只显示 notes 和按钮
}

type Flow = {
  state: 'waiting' | 'failed' | 'connected';
  step: 1 | 2;
  totalSteps: 1 | 2;          // 重新授权只有 1 步
  title: string;
  text: string;
  notice: string | null;      // 例如「上一个链接过期了，换了一个新的」
  link: string | null;        // https 且在 feishu.cn 下；给「打开飞书」和二维码用
  openLabel: string;          // 打开飞书
  checkLabel: string;         // 我做完了，查一下
  scanHint: string;           // 二维码下面的话
  expiresText: string | null; // 链接 10 分钟内有效
  retryLabel: string | null;  // 只有 failed 有
  reason: null | 'expired' | 'denied' | 'blocked' | 'approval' | 'lark' | 'scope' | 'unreachable' | 'setup';
  pollAfterMs: number | null; // 非 null：页面开着就过这么久调一次 check
}
```

所有给人看的字都由服务端按请求语言给出，两端不另写。

### 2. 两个接口

| 接口 | 做什么 | 返回 |
|---|---|---|
| `POST /api/plugins/:id/connection/app` | 用户点主按钮或 `retryLabel`。开始或接着上次的连接（链接没过期就原样返回） | `{ flow: Flow }` |
| `POST /api/plugins/:id/connection/app/check` | 轮询、回到前台、点「查一下」都调它。没有请求体 | `{ flow: Flow \| null }` |

- 没装插件返回 403（和现在一样，两端先安装再调第一个接口）；不可用或不是这种插件返回 404。
- 第一个接口按用户限频，超了返回 429。
- `check` 随便调：真正问飞书的频率由服务端按飞书给的间隔管。
- `DELETE /api/plugins/:id/connection` 照旧，进行中的连接也一起删。
- 旧接口 `POST …/connection/start` 对走新办法的账户返回 400，`message` 是「请把 App 更新到最新版本，再连接飞书」。

### 3. 两端各种情况显示什么

| 情况 | 显示 |
|---|---|
| `appConnect` 为 null | 和现在完全一样 |
| 没连上，`flow` 为 null | `notes` + 主按钮 `buttonLabel`（需要重新连接时原来的警示语照旧） |
| `waiting` | 卡片：进度条（`totalSteps` 段，亮 `step` 段）、`title`、`text`、`notice`；有 `link` 时「打开飞书」按钮和 `expiresText`；次按钮 `checkLabel`。电脑网页另在卡片里放 `link` 的二维码和 `scanHint`；手机网页和 App 不放。不显示 `notes` 和主按钮 |
| `failed` | 卡片：`title`、`text`、按钮 `retryLabel`（调第一个接口） |
| `connected` | 重新取详情和列表，显示已连接的样子 |

- 打开飞书：网页用新标签页（`<a target="_blank">`），App 用系统浏览器或飞书（`externalApplication`）。打开前两端都再核对一次是 https 且主机名是 feishu.cn 或它的子域名。
- 轮询：进详情页时 `flow.pollAfterMs` 非 null 就开始；页面不可见或 App 在后台时停；回到前台立即调一次；离开页面停。`check` 请求失败（没网、5xx）保留当前卡片，过 5 秒再试。
- 断开确认框正文用 `disconnectNote`（有它时）。

### 4. 文字

主按钮：「同意并连接飞书 / Agree and connect Feishu」；重新授权时「重新授权飞书 / Reauthorize Feishu」。

`notes`（首次连接）：

1. 接下来会在你自己的飞书里建一个只给你用的应用，在飞书里点两次确认。 / This creates an app in your own Feishu, just for you. You confirm twice in Feishu.
2. 飞书的授权页会写可以读写全部多维表格，我们只用自己建的那张笔记表。 / Feishu will say the app can read and write all your Bases. We only use the notes Base we create.
3. 豆包账号、开了应用审批的公司账号，可能连不上。 / Doubao accounts, and companies that review apps, may not be able to connect.

`notes`（重新授权）只有第 2 条。

`disconnectNote`：断开后秘书不能再读写你的飞书笔记，记下的笔记不会删。飞书里为你建的应用「我的秘书」，要你自己去删。 / After disconnecting, your assistant can no longer read or write your Feishu notes. Your notes stay. Delete the "我的秘书" app in Feishu yourself.

按钮和提示：打开飞书 / Open Feishu；我做完了，查一下 / I'm done, check now；用手机飞书扫一扫 / Scan with Feishu on your phone；链接 {n} 分钟内有效 / Link valid for {n} minutes；重新开始 / Start over；已经批准了，继续 / Approved, continue。

`waiting` 的标题和说明：

| 情况 | title | text |
|---|---|---|
| 第 1 步 | 第 1 步：在飞书里创建应用 / Step 1: Create the app in Feishu | 打开飞书点确认，什么都不用填。做完切回这里。 / Open Feishu and confirm. Nothing to fill in. Then come back here. |
| 第 2 步 | 第 2 步：允许读写笔记表 / Step 2: Allow access to your notes | 应用建好了。再打开飞书，点一次同意。 / The app is ready. Open Feishu once more and agree. |
| 重新授权 | 重新授权飞书 / Reauthorize Feishu | 打开飞书，点一次同意。做完切回这里。 / Open Feishu and agree once. Then come back here. |

`notice`：上一个链接过期了，换了一个新的 / The last link expired, so here is a new one；原来的应用在飞书里找不到了，要重新建一个 / The old app is gone from Feishu, so we need a new one。

`failed`：

| reason | title | text | retryLabel |
|---|---|---|---|
| expired | 链接过期了 / The link expired | 没有等到你在飞书里确认。重新开始就会给新链接。 / We didn't get your confirmation in time. Start over for a new link. | 重新开始 |
| denied | 你点了拒绝 / You declined | 没有连接。想连的话重新开始，在飞书里点同意。 / Nothing was connected. Start over and agree in Feishu. | 重新开始 |
| blocked | 飞书不让这个账号用 / Feishu blocks this account | 飞书的安全策略拦住了这个账号（豆包账号常见）。换一个飞书账号，或者在飞书里免费建一个团队、切到那个团队后再试。 / Feishu's security policy blocks this account (common with Doubao accounts). Use another Feishu account, or create a free team in Feishu, switch to it and try again. | 重新开始 |
| approval | 等公司管理员批准 / Waiting for your admin | 你们公司要审批新应用。请管理员批准「我的秘书」，批准后回来接着走。 / Your company reviews new apps. Ask an admin to approve "我的秘书", then come back and continue. | 已经批准了，继续 |
| lark | 暂不支持 Lark 国际版 / Lark isn't supported yet | 请用飞书账号连接。 / Please connect with a Feishu account. | 重新开始 |
| scope | 没有拿到需要的权限 / Missing permission | 需要「读写多维表格」和保持登录两项权限。重新开始，在飞书里全部同意。 / We need access to Bases and to stay signed in. Start over and agree to both. | 重新开始 |
| unreachable | 现在连不上飞书 / Can't reach Feishu | 是网络问题，过一会儿再试。 / This is a network problem. Try again shortly. | 重新开始 |
| setup | 没建成笔记表 / Couldn't create the notes Base | 授权成功了，但在飞书里建笔记表失败。过一会儿重新开始。 / Authorized, but creating the notes Base failed. Try again shortly. | 重新开始 |

插件说明同时改：「它会」加「在你的飞书里建一个只给你用的应用」；「它碰不到」里「你飞书里的其他文档和表格」改为「你飞书里多维表格以外的文档、消息和日历」。这些都来自详情接口，两端不用改。

### 5. 假飞书

`backend/src/plugins/testing/fake-feishu.ts`，走查用法在文件开头。链接仍是 feishu.cn 的样子，走查时用它的控制接口让某一步通过或失败。

## Decisions

（实现部分见下，随代码补全。）
