## 1. 实现

- [x] 1.1 `setupApp` 设置两个超时，代码和 `deploy/cfn/base.yaml` 加注释；测试先失败后通过（超时大于 ALB、空闲超过 5 秒的连接可复用、WebSocket 和 SSE 不受影响）
- [x] 1.2 全量后端测试、类型检查、lint、构建镜像通过

## 2. 合并并部署后

- [ ] 2.1 看 ALB 的 `HTTPCode_ELB_502_Count` 指标，确认没有这类 502
