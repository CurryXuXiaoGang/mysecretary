## Context

见 proposal.md。头像现在只存手机本机（`shared_preferences`）。第 1 批已上线：`web/src/api.ts` 管令牌和续期，`App.tsx` 监听别的标签页换账号，`ChatProvider` 按用户编号重建。除头像外接口全部现成。

## Goals / Non-Goals

**Goals：** 行为照手机端；账户之间不串数据。
**Non-Goals：** 上传图片、实时推送同步、语音、充值、插件管理。

## Decisions

### D1 测试账户：自己的令牌另存在 localStorage
与手机端一致（`ownerAccess`、`ownerRefresh`）。切换和切回只是换当前令牌，之后走现有的「换账号」路径，整棵界面按新用户重建。测试模式以 `GET /users/me` 的 `isTestAccount` 为准。
放弃按标签页各用一个账户（sessionStorage）：关掉标签页就回不去，且两套续期逻辑更容易串号。
续期被拒且存有自己的令牌时换回自己的账户，不走登出。登出和注销同时清掉另存的令牌。
测试账户不弹协议确认：它是切换进来的，协议已由本人确认过。

### D2 头像图片复制进 `web/src/assets/avatars/`
构建镜像只带 `web/` 下的文件；复制一份比让构建跨目录读 `frontend/` 简单。连同 `NOTICE.md`。

### D6 头像选择存账号上
`users` 加 `assistant_avatar`、`user_avatar` 两个可空 `varchar(32)`，后端按 32 个预置编号校验。不复用旧的 `avatar_url`（它是网址，规格要求不动）。手机本机缓存按用户编号分开，避免切测试账户时串；升级前的旧键只给非测试账户上传一次，然后删掉。手机上传失败记“待上传”，下次同步先传再取。最后一次写入的生效。注销和测试账户清空时一并置空。
放弃实时推送：项目立场是不做服务端推送，打开时取一次就够。

### D3 引导页少两步
日历权限和系统通知网页没有。时区不问：浏览器时区在登录时已自动同步，手机端引导里只有上海和香港两个选项，照搬反而会把别处用户改错。

### D4 时间用浏览器原生时间输入框
不加依赖。改完即存。

### D5 关于页的邮箱用协议里的 `support@curryxu.com`
手机端关于页写的是 `feedback@mysecretary.app`、`business@mysecretary.app`，与协议不一致，网页不照搬。

## 影响范围

```mermaid
flowchart LR
  Pages["web 新页面：设置、引导、反馈、关于"]:::add --> Client["web/api.ts 令牌"]:::chg
  Home["web 主页和聊天：昵称入口、头像、复制、横条"]:::chg --> Client
  Client --> Api["feedback / test-account / billing"]:::same
  Client --> Users["users：两个头像字段"]:::chg
  App["Flutter App：头像同步、关于页"]:::chg --> Users
  Users --> DB["users 表加两列"]:::add
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  classDef add fill:#BBF7D0,stroke:#16A34A,color:#1f2937
  classDef same fill:#F3F4F6,stroke:#9CA3AF,color:#1f2937
```

```mermaid
sequenceDiagram
  participant B as 浏览器
  participant S as 后端
  rect rgba(250, 204, 21, 0.3)
  B->>S: POST /api/test-account/switch（我的令牌）
  S-->>B: 测试账户令牌
  Note over B: 另存我的令牌，换上测试令牌，界面重建
  Note over B: 切回时本地换回，不联网
  end
```

| 位置 | 改什么 | 任务 |
|---|---|---|
| `backend/src/users`、迁移、测试账户清空 | 两个头像字段 | 0.x |
| `frontend/` 头像与关于页 | 同步、邮箱 | 6.x |
| `web/src/api.ts` | 另存、换回令牌；续期被拒时的处理 | 1.x |
| 新页面 | 设置、引导、反馈、关于 | 2.x、3.x |
| 主页和聊天 | 昵称入口、头像、复制、横条 | 2.x、4.x |

## 页面

设置、引导、反馈、关于是新页面，原型见 `mockups/`。主页是小改：

<table><tr><th>改前</th><th>改后</th></tr><tr><td><pre>
| 小白          Curry · 退出
|------------------------
| [ 气泡 ]
|        [ 气泡 ]
| [输入框]      [发送]
</pre></td><td><pre>
| [1 测试账户横条]
| [2 头像] 小白    [3 Curry]
|------------------------
| [4 头像][ 气泡 ] [5 复制]
|       [ 气泡 ][4 头像]
| [输入框]      [发送]
</pre></td></tr></table>

1 新增（仅测试模式）；2 新增秘书头像；3 修改：昵称点击进设置，退出移到设置页；4 新增头像；5 新增复制按钮。

## Risks / Trade-offs

- 浏览器里同时有两套令牌 → CSP 限制脚本来源不变；退出和注销一起清掉。
- 换账号时旧请求晚到 → 现有按账号丢弃的逻辑覆盖；为切换补测试。
- 头像图片两份、编号清单三处（手机、网页、后端）→ 很少改动，测试核对数量。
- 账号多记了两个头像编号，隐私政策未列 → 并入协议待改清单，本批不改协议。

## Migration Plan

迁移只加两个可空列，流水线在部署前执行；回滚镜像即可，多出的列无害。

手机关于页是小改：

<table><tr><th>改前</th><th>改后</th></tr><tr><td><pre>
| 联系我们
| 产品反馈  feedback@mysecretary.app
| 商务合作  business@mysecretary.app
</pre></td><td><pre>
| 联系我们
| [1 联系邮箱  support@curryxu.com]
</pre></td></tr></table>

1 修改：两行合成一行。
