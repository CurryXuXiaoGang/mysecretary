## Why

负载均衡器（ALB）的空闲超时是 120 秒，而后端没有设置 HTTP keep-alive，用的是 Node 默认的 5 秒。后端先关掉一条连接、ALB 又正好在这条连接上转发请求时，客户端会收到偶发的 502。AWS 的排查文档把「目标的 keep-alive 时长比负载均衡器空闲超时短」列为 502 的原因之一。

## What Changes

- 后端 HTTP 服务的 keep-alive 超时设为 125 秒（长于 ALB 的 120 秒），接收请求头的超时设为 126 秒。
- 代码和 `deploy/cfn/base.yaml` 各加一句注释：两处超时要一起改；测试核对两者的大小关系。

不做什么：不改 ALB 的空闲超时，不改语音 WebSocket 和 SSE 聊天的处理逻辑，不部署。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `deploy/aws-hosting`：新增要求——后端保持空闲连接的时间长于负载均衡器的空闲超时。

## Impact

- 代码：`backend/src/app.setup.ts` 及其测试；`deploy/cfn/base.yaml` 只加注释，资源不变。
- 接口、数据表、依赖：不变。
- 不改变 `openspec/prd.md`、`openspec/design.md`、`openspec/arch.md`。
