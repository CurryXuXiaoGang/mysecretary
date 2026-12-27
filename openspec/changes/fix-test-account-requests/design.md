## Context

见 proposal.md。App 的普通请求都走 `ApiService` 里的 `_dio`，记号、续期、403 处理写在它的拦截器里。发聊天消息要边收边显示，`sendMessage` 另建了一个 `Dio`，自己只带了令牌。三个问题都用临时测试在现有代码上重现过：测试模式下请求没有测试账户头；令牌过期直接抛 401；「好」字分在两段里时报 `FormatException`。

## Goals / Non-Goals

**Goals：** App 发给秘书的 HTTP 请求只有一套规则；一次改完，不留第二处。

**Non-Goals：** 改服务端的会话解析；给手机补「发送失败」的提示。

## Decisions

### D1 发聊天消息改用 `_dio`，不在旧请求上补头
`sendMessage` 改成 `_dio.post`，只对这一次指定流式接收。记号、续期、403 都由拦截器管。
- 放弃在单独的请求上补一行请求头：续期和 403 还得各补一遍，下次改规则又会漏。
- `_dio` 的接收超时是 30 秒，指两段数据的间隔。服务端每 2 秒发一次心跳（`chat.controller.ts`），正常回复碰不到；断网时 30 秒后能结束，比现在一直等着好。
- 401 在服务端处理消息之前返回，续期后重发不会发两次。

### D2 按字符解码，不按段解码
收到的字节先过流式的 UTF-8 解码，再按空行切事件。

### D3 403 用代码区分，不改状态码
测试账户被拒的 403 响应体加 `code: "test_account_forbidden"`，两端只认这个代码。
- 放弃把「没安装」改成 404 或 409：网页靠 403 转到详情页，已发布的 App 靠它显示提示。
- 放弃按提示文字判断：文字分中英文，还会改。
- 发布那几分钟新网页可能遇到旧后端：测试账户被移出名单时不会自动退回，要自己点「切回」。可以接受。

## 影响范围

```mermaid
flowchart LR
  AppChat["App：发聊天消息"]:::chg --> AppHttp["App：普通请求的一套规则"]:::chg
  AppHttp --> Guard["common 守卫"]:::same
  Web["web：请求层"]:::chg --> Guard
  Guard --> Session["session：会话解析"]:::chg
  Session --> Chat["chat"]:::same
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  classDef add fill:#BBF7D0,stroke:#16A34A,color:#1f2937
  classDef same fill:#F3F4F6,stroke:#9CA3AF,color:#1f2937
```

| 位置 | 改什么 | 任务 |
|---|---|---|
| App：发聊天消息 | 改走普通请求；按字符解码 | 1.2 |
| App：普通请求的一套规则 | 403 只认专门的代码 | 1.3 |
| session：会话解析 | 拒绝进测试账户时带代码 | 1.1 |
| web：请求层 | 403 只认专门的代码 | 1.4 |

界面没有变化，不画线框。

## Risks / Trade-offs

- 修好之前，在手机测试账户里聊过的内容已经进了本人账户，这次不清理 → 请主人看一眼自己的聊天和日历，要删哪些由主人定。
- 旧版 App 不认这个代码，看到 403 照旧退回自己的账户 → 和现在一样，重装后才好。

## Migration Plan

不改数据库。合并后自动部署后端和网页，构建新安装包；主人重装 App。回滚镜像即可。
