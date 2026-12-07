## MODIFIED Requirements

### Requirement: 客户端 401 单次刷新机制

API 拦截器 SHALL 在收到 HTTP 401（且请求路径不以 `/auth/` 开头）时，使用本地 refresh token 向 `POST /auth/refresh` 发起**一次**刷新；若刷新成功，SHALL 把返回的新 access token 和新 refresh token 一起保存到本地，并以新 access token 重试原始请求并返回结果；若刷新返回 HTTP 401，SHALL 清除本地所有 token 并把登录状态置为未登录、路由跳回登录页。网络超时等非 401 错误 SHALL NOT 清除 token 或触发登出。

#### Scenario: 刷新成功后重试请求

- **WHEN** 访问受保护接口收到 401，刷新 token 请求返回新 access token
- **THEN** 客户端 SHALL 使用新 token 重试原始请求，用户无感知

#### Scenario: 刷新成功后同时保存新的刷新令牌

- **WHEN** 刷新请求返回了新的 access token 和新的 refresh token
- **THEN** 客户端 SHALL 把两者都保存到本地，下一次刷新 SHALL 使用新的 refresh token

#### Scenario: 活跃用户不会因为 30 天而被强制退出

- **WHEN** 用户每隔不到 30 天就使用一次 App，且每次访问令牌过期后都成功刷新
- **THEN** 本地的 refresh token SHALL 每次刷新后都被换成有效期重新计算的新令牌，用户 SHALL NOT 因为首次登录已满 30 天而被强制登出

#### Scenario: 刷新 token 也已失效

- **WHEN** 访问受保护接口收到 401，刷新 token 请求也返回 401
- **THEN** 客户端 SHALL 清除本地所有 token，把登录状态置为未登录，应用跳转至登录页

#### Scenario: 刷新期间网络断开

- **WHEN** 刷新 token 请求因网络断开抛出非 401 异常
- **THEN** 客户端 SHALL NOT 清除 token，用户保持登录状态，当前请求失败
