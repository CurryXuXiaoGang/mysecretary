## Context

认证照账号注销通知接收（`users/account-events.controller.ts`）：`@Public()` 跳过全局守卫，用 `TokenVerifier` 按受众校验，同一份公钥。数据照审核页（`MarketService.reviewQueue()`）。跨项目约定由 curryxu 仓库维护，见 proposal.md。

```mermaid
flowchart LR
  login[curryxu.com 登录服务] -->|60 秒令牌| owner[plugins/market 后台取数接口]
  login -.公钥.-> session[session TokenVerifier]
  owner --> session
  owner --> market[plugins/market 审核查询]
  page[plugins/market 审核页] --> market
  market --> db[(market_plugins / market_reports)]
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  classDef add fill:#BBF7D0,stroke:#16A34A,color:#1f2937
  classDef same fill:#F3F4F6,stroke:#9CA3AF,color:#1f2937
  class owner add
  class session,market chg
  class page,login,db same
```

| 位置 | 改什么 | 任务 |
|---|---|---|
| `plugins/market/owner-todo.controller.ts`（绿） | 新接口 | 1.2 |
| `session/token-verifier.ts`（黄） | 受众常量、声明类型带 `exp` | 1.2 |
| `plugins/market/market.service.ts`（黄） | 审核查询多返回最近反映时间，可不计某个账号的反映 | 1.2 |

## Goals / Non-Goals

**Goals:** 一个只读接口，认证和字段照约定第 0 节、1.2。
**Non-Goals:** 统计接口；限流（令牌只有登录服务签得出）。

## Decisions

- **复用 `reviewQueue()`**，不另写 SQL：两处口径不会分叉。代价是和审核页一样读整行（含插件包）；量很小。
- **`exp` 在控制器里查**：`TokenVerifier` 的库函数放过没有 `exp` 的令牌。放在控制器里，不改访问令牌和注销通知现有的行为。
- **测试账户的反映不计**：约定 0.5 要求测试账户不进任何列表，而审核页现在会算进去。本接口按 0.5，审核页不动。放弃的方案：照审核页算进去。
- **`isUpdate` = 状态是 `listed` 且有上一版**：和审核页「这是新版本」的提示同一个条件。下架、停用后重交的算新的。
- 主体判断用现有的 `canReview`。

## Risks / Trade-offs

- [后台和审核页在「只有测试账户反映过」时不一致] → 只有站长自己的测试账户会这样；写进交付报告。
- [登录服务那边还没上线] → 本接口单独上线没有调用方，不影响现有功能；回滚就是撤掉代码。
