## MODIFIED Requirements

### Requirement: 用 Cookie 的写请求校验来源
用 Cookie 认证的 `GET`、`HEAD`、`OPTIONS` 以外的请求，系统 SHALL 要求 `Origin` 头等于配置里秘书自己的地址，否则返回 403 且不执行；用 Cookie 认证的语音转写握手 SHALL 遵守同一条规则，虽然握手本身是 `GET`。用 `Authorization` 头认证的请求 SHALL NOT 受此限制。系统 SHALL NOT 返回任何允许跨域访问的响应头。

#### Scenario: 兄弟子域发起的写请求
- **WHEN** `blog.curryxu.com` 的页面带着用户的 Cookie 向秘书发 `POST /api/chat/send`
- **THEN** 系统 SHALL 返回 403，SHALL NOT 产生消息或扣点

#### Scenario: 没有 Origin
- **WHEN** 只带 Cookie 的写请求没有 `Origin` 头
- **THEN** 系统 SHALL 返回 403

#### Scenario: 别的网站读接口
- **WHEN** 别的来源的页面脚本请求秘书接口
- **THEN** 响应 SHALL NOT 带 `Access-Control-Allow-Origin`

#### Scenario: 兄弟子域发起语音握手
- **WHEN** `blog.curryxu.com` 的页面带着用户的 Cookie 向秘书发起语音转写握手
- **THEN** 系统 SHALL 返回 403，连接 SHALL NOT 建立

### Requirement: 接口默认要求登录服务的令牌
系统 SHALL 对所有路由默认要求登录服务签发的有效访问令牌，未携带有效令牌的请求 SHALL 收到 HTTP 401。401 SHALL 只用于重新登录能解决的情况；其他不允许访问的情况 SHALL 返回 403。令牌 SHALL 从 `Authorization: Bearer` 头或登录 Cookie 里取；带了 `Authorization` 头时 SHALL 只看这个头，头无效时 SHALL NOT 退回去用 Cookie。语音转写的 WebSocket 握手 SHALL 按同样的规则取令牌：App 用 `Authorization` 头，网页用登录 Cookie（来源要求见「用 Cookie 的写请求校验来源」）。任何端点如需公开访问 MUST 显式标记为公开。

#### Scenario: 没有任何令牌
- **WHEN** 请求既没有 `Authorization` 头也没有登录 Cookie
- **THEN** 系统 SHALL 返回 401

#### Scenario: App 用 Bearer
- **WHEN** App 带有效的 Bearer 访问令牌
- **THEN** 系统 SHALL 正常处理

#### Scenario: 网页用 Cookie
- **WHEN** 浏览器带有效的登录 Cookie 请求 `GET /api/users/me`
- **THEN** 系统 SHALL 正常处理

#### Scenario: 坏的 Bearer 配好的 Cookie
- **WHEN** 请求带无效的 `Authorization` 头和有效的 Cookie
- **THEN** 系统 SHALL 返回 401

#### Scenario: 语音只带 Cookie
- **WHEN** 秘书自己的网页发起语音转写握手，只带有效的登录 Cookie
- **THEN** 系统 SHALL 建立连接

#### Scenario: 公开接口
- **WHEN** 不带令牌访问公开接口
- **THEN** 系统 SHALL 正常处理
