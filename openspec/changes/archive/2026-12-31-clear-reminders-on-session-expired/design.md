## Context

清提醒只挂在 `AuthNotifier.logout()` 上（`_onSignedOut` → 调度器的 `clearAll`）。登录失效走另一条路：`ApiService` 续期收到 401 → 清本机令牌 → `sessionExpired()`，这条路没调。`clearAll` 调系统的全部取消，任务通知和插件的重复提醒都在内，并丢掉调度器里记着的任务和插件列表。

```mermaid
sequenceDiagram
  participant A as ApiService
  participant L as 登录服务
  participant P as AuthNotifier
  participant S as services/task_reminder
  A->>L: 续期
  L-->>A: 401
  A->>A: 清本机令牌
  A->>P: sessionExpired()
  P->>P: 登录态置空、清使用统计
  rect rgba(250, 204, 21, 0.3)
    P->>S: clearAll()
  end
```

| 位置 | 改什么 | 任务 |
| --- | --- | --- |
| `AuthNotifier.sessionExpired()` | 加调 `_onSignedOut()` | 1.2 |

无界面改动。

## Goals / Non-Goals

**Goals:** 登录失效和主动退出清掉同样的提醒。

**Non-Goals:** 启动时「续期成功但秘书仍返回 401」落到登录页的那条路（账号在登录服务没有失效，不属于退出或注销）。

## Decisions

- **在 `sessionExpired()` 里调现成的 `_onSignedOut`，不等它返回**：回调保持同步签名，界面先回登录页；调度器内部排队执行、自己吞掉并记录错误。放弃在 `ApiService` 的回调处另接一次清除：清除应跟登录态走，和 `logout()` 一处管。
- **过期这类被动失效也清**：之前特意保留（同一账号重新登录前提醒还在）。接口分不出过期和注销，留着会让注销的账号一直响；回到登录页以后，通知点进去也看不到内容。

## Risks / Trade-offs

- [只是登录过期的人，重新登录前收不到提醒] → 这时 App 已经停在登录页，登录后按原有时机重新排。
- [一直不打开 App 就发现不了登录失效] → 没有服务端推送，做不到；写在提案的「不做」里。
