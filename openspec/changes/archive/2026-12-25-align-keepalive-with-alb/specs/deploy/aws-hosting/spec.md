## ADDED Requirements

### Requirement: 后端不早于负载均衡器关闭空闲连接

后端 HTTP 服务保持空闲 keep-alive 连接的时间 SHALL 长于负载均衡器的空闲超时，使空闲连接先由负载均衡器关闭。语音 WebSocket 连接和流式聊天回复 SHALL NOT 因这项超时被关闭。

#### Scenario: 空闲连接被复用

- **WHEN** 一条到后端的连接完成一次请求后空闲超过 5 秒、但不到负载均衡器的空闲超时，随后又发来请求
- **THEN** 后端 SHALL 在同一条连接上正常应答

#### Scenario: 长连接不受影响

- **WHEN** 一条语音 WebSocket 连接或一个进行中的流式回复持续时间超过 keep-alive 超时
- **THEN** 连接 SHALL 保持打开
