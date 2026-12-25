## Context

见 proposal.md。语音 WebSocket 挂在同一个 HTTP 服务的 `upgrade` 事件上；聊天是一个长时间不结束的 SSE 响应。

## Goals / Non-Goals

**Goals:** 空闲连接总是由 ALB 先关闭。

**Non-Goals:** 不调整 ALB 超时、请求总时长上限（`requestTimeout`，默认 300 秒）和部署时的连接排空。

## Decisions

- 在 `setupApp` 里设置，`main.ts` 在 `listen` 之前调用它，测试跑的是同一套配置。放弃直接写在 `main.ts`：那样测不到。
- `keepAliveTimeout` 125 秒，`headersTimeout` 126 秒：前者比 ALB 的 120 秒多 5 秒余量；后者按惯例略大于前者，且小于 `requestTimeout`（超过它 Node 不接受）。
- 放弃把 ALB 超时调到 5 秒以下：长回复和语音需要现在的 120 秒。
- WebSocket 和 SSE 不需要额外代码：keep-alive 超时只在一个响应结束、下一个请求到来之前计时，连接升级后由 Node 和 `ws` 清掉套接字超时。用测试守住。

```mermaid
flowchart LR
  app[手机与网页客户端] --> alb[ALB<br/>空闲超时 120 秒]
  alb --> http[HTTP 服务<br/>keep-alive 125 秒]
  http --> chat[chat SSE]
  http --> voice[voice WebSocket]
  classDef chg fill:#FDE68A,stroke:#D97706,color:#1f2937
  classDef same fill:#F3F4F6,stroke:#9CA3AF,color:#1f2937
  class http chg
  class alb,chat,voice same
```

| 位置 | 改什么 | 任务 |
| --- | --- | --- |
| HTTP 服务 | 设置 keep-alive 和请求头超时 | 1.1 |

## Risks / Trade-offs

- 空闲连接保留得更久，多占一点内存；单个后端任务、只有 ALB 连它，量很小。
- 只改一边会让 502 复发：两处注释加一条读 `base.yaml` 的测试。
