## Context

两端都已有 `forgetAll()`（清全部账号的队列；App 另清权限结果，网页版另清 `usageAccount`），只有退出和注销在调。续期被拒时，App 走 `AuthNotifier.sessionExpired()`，网页版走 `App.tsx` 的 `signedOut`。续期接口对过期、退出、改密、封禁、注销返回同样的 401。

## Decisions

**续期被拒就清，不区分原因。** 在上述两处各调一次 `forgetAll()`。

放弃：只在账号已注销时清。要在登录服务注销时另存会话令牌摘要（新表、改接口约定、政策说明保留摘要），且注销前会话已过期的设备仍判不出来。

代价：普通过期时丢掉最多几条没发出的统计；权限结果下次登录后重记一次。30 天没用导致的过期没有损失（超过 7 天的记录本来就删）。

网页版的 `signedOut` 也被退出和注销调用，它们原有的 `forgetAll()` 保留不动（重复清除无害），以缩小与在途 PR 在 `App.tsx` 上的冲突。

与旧文档不一致处：`add-usage-analytics` design.md D5 只写了退出和注销时清空，本变更一并改掉。

## 图

不改界面。处理流程：

```mermaid
sequenceDiagram
  participant C as App / 网页版
  participant L as 登录服务
  C->>L: 续期
  L-->>C: 401
  rect rgba(250, 204, 21, 0.3)
  C->>C: 清登录态 + 清本机使用统计数据
  end
  C->>C: 去登录页
```

| 位置 | 改什么 | 任务 |
|---|---|---|
| App 登录状态（`auth_provider.dart`） | 续期被拒时调 `forgetAll()` | 1 |
| 网页版根组件（`App.tsx`） | `signedOut` 里调 `forgetAll()` | 2 |
