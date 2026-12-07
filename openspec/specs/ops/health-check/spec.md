## Purpose

为负载均衡器和部署工具提供一种低开销的方式，用于判断后端进程是否存活且能够处理请求，无需涉及认证、数据库或任何外部服务。

## Requirements

### Requirement: 无需认证的存活检测接口

后端 SHALL 在无需认证的情况下暴露 `GET /health`。进程能够处理请求时，其 SHALL 返回 HTTP 200 及包含 `status` 等于 `"ok"` 的 JSON 响应体。

#### Scenario: 进程健康

WHEN 客户端向运行中的后端发送不带 Authorization 头的 `GET /health`
THEN 后端 SHALL 返回 HTTP 200 及 `status` 为 `"ok"` 的 JSON 响应体。

#### Scenario: 不受账户检查影响

WHEN 请求不携带凭证、携带已过期令牌或已停用账户的令牌
THEN 响应 SHALL 仍为 HTTP 200。

### Requirement: 独立于下游服务

健康检测接口 SHALL NOT 查询数据库、缓存、邮件服务、模型提供商或任何其他外部依赖，以确保下游故障不会导致平台终止并重启本身健康的后端进程。

#### Scenario: 数据库不可达

WHEN 数据库不可达，且客户端发送 `GET /health`
THEN 后端 SHALL 仍返回 HTTP 200 及 `status` 等于 `"ok"`。

#### Scenario: 无副作用

WHEN `GET /health` 被反复调用
THEN 系统 SHALL NOT 写入任何数据库行，SHALL NOT 消耗任何点数，也 SHALL NOT 发出任何出站请求。
