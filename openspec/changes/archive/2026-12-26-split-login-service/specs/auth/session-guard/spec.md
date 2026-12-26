## ADDED Requirements

### Requirement: 秘书的公开路由
以下端点 SHALL 无需用户令牌：`POST /billing/alipay/notify`、`GET /plugins/oauth/callback`、`POST /internal/account-events`（另认登录服务签名的事件令牌，见 `auth/account-events`）、`GET /health`。`/api/auth/*` 和 `/api/legal/*` SHALL 不再存在。

#### Scenario: 支付宝通知
- **WHEN** 支付宝发来不带用户令牌的通知
- **THEN** 系统 SHALL 正常处理

#### Scenario: 旧的登录和协议接口
- **WHEN** 客户端调用 `POST /api/auth/login` 或 `GET /api/legal/terms`
- **THEN** 系统 SHALL 返回 404

### Requirement: 用 Cookie 的写请求校验来源
用 Cookie 认证的 `GET`、`HEAD`、`OPTIONS` 以外的请求，系统 SHALL 要求 `Origin` 头等于配置里秘书自己的地址，否则返回 403 且不执行。用 `Authorization` 头认证的请求 SHALL NOT 受此限制。系统 SHALL NOT 返回任何允许跨域访问的响应头。

#### Scenario: 兄弟子域发起的写请求
- **WHEN** `blog.curryxu.com` 的页面带着用户的 Cookie 向秘书发 `POST /api/chat/send`
- **THEN** 系统 SHALL 返回 403，SHALL NOT 产生消息或扣点

#### Scenario: 没有 Origin
- **WHEN** 只带 Cookie 的写请求没有 `Origin` 头
- **THEN** 系统 SHALL 返回 403

#### Scenario: 别的网站读接口
- **WHEN** 别的来源的页面脚本请求秘书接口
- **THEN** 响应 SHALL NOT 带 `Access-Control-Allow-Origin`

### Requirement: 接口默认要求登录服务的令牌
系统 SHALL 对所有路由默认要求登录服务签发的有效访问令牌，未携带有效令牌的请求 SHALL 收到 HTTP 401。401 SHALL 只用于重新登录能解决的情况；其他不允许访问的情况 SHALL 返回 403。令牌 SHALL 从 `Authorization: Bearer` 头或登录 Cookie 里取；带了 `Authorization` 头时 SHALL 只看这个头，头无效时 SHALL NOT 退回去用 Cookie。语音转写的 WebSocket 握手 SHALL 只认 `Authorization` 头。任何端点如需公开访问 MUST 显式标记为公开。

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
- **WHEN** 语音转写握手只带 Cookie
- **THEN** 系统 SHALL 返回 401

#### Scenario: 公开接口
- **WHEN** 不带令牌访问公开接口
- **THEN** 系统 SHALL 正常处理

### Requirement: 只用公钥校验访问令牌
系统 SHALL 只接受用登录服务私钥做 RS256 签名、签发方和受众符合约定、且未过期的访问令牌（判断时间时最多容忍 30 秒误差）；用户编号取自 `sub`。系统 SHALL 只持有公钥，SHALL NOT 能签发令牌。访问令牌的受众 SHALL 是 `curryxu`，事件令牌（受众 `mysecretary-events`）SHALL NOT 能访问普通接口。签发方 SHALL 等于配置里登录服务的地址；公钥从该地址下的公钥地址取并缓存；遇到没见过的密钥编号时 SHALL 重新取（限频）；公钥地址暂时取不到时，已缓存的公钥 SHALL 继续可用；需要的公钥没有缓存又取不到时 SHALL 返回 503（含语音握手），SHALL NOT 返回 401。

#### Scenario: 旧的 HS256 令牌
- **WHEN** 请求带本变更之前秘书签发的令牌
- **THEN** 系统 SHALL 返回 401

#### Scenario: 用公钥伪造 HS256
- **WHEN** 请求带一个以公钥内容作密钥、算法标为 HS256 的令牌
- **THEN** 系统 SHALL 返回 401

#### Scenario: 受众不对
- **WHEN** 令牌签名正确但受众不是约定值
- **THEN** 系统 SHALL 返回 401

#### Scenario: 登录服务换钥
- **WHEN** 登录服务换了新密钥并发布了新公钥
- **THEN** 用新密钥签的令牌 SHALL 被接受，不需要重启秘书

#### Scenario: 公钥地址暂时不可用
- **WHEN** 公钥已缓存而公钥地址暂时取不到
- **THEN** 有效令牌 SHALL 仍被接受

#### Scenario: 时钟略有偏差
- **WHEN** 令牌过期不到 30 秒
- **THEN** 系统 SHALL 接受

#### Scenario: 取不到公钥
- **WHEN** 服务刚启动、公钥地址不可用，带令牌的请求到达
- **THEN** 系统 SHALL 返回 503，客户端 SHALL NOT 因此退出登录

#### Scenario: 事件令牌访问普通接口
- **WHEN** 用受众为 `mysecretary-events` 的令牌请求 `GET /users/me`
- **THEN** 系统 SHALL 返回 401

#### Scenario: 访问令牌过期
- **WHEN** 令牌过了 `exp` 超过 30 秒
- **THEN** 系统 SHALL 返回 401

### Requirement: 两个地址由配置给出
秘书 SHALL 从配置读自己的地址和登录服务的地址，后者默认 `https://curryxu.com`。令牌签发方、公钥地址、网页的登录页和续期地址、网页允许连接的来源 SHALL 都从登录服务地址得出。系统 SHALL NOT 另设开发模式开关。没配自己的地址时服务 SHALL 拒绝启动。

#### Scenario: 本机联调
- **WHEN** 秘书地址配成 `http://localhost:5173`、登录服务地址配成 `http://localhost:5174`
- **THEN** 本机登录服务签发的令牌 SHALL 被接受，本机秘书网页的写请求 SHALL 通过来源校验

#### Scenario: 线上默认
- **WHEN** 没有配置登录服务地址
- **THEN** SHALL 使用 `https://curryxu.com`

#### Scenario: 缺自己的地址
- **WHEN** 配置里没有秘书自己的地址
- **THEN** 服务 SHALL 启动失败并指出缺的配置项

### Requirement: 秘书侧的撤销条件
秘书里该用户的资料状态为已注销时，系统 SHALL 拒绝请求并返回 401，即使令牌未过期。秘书 SHALL NOT 自己记录封禁状态。改密和在登录服务里封禁造成的失效 SHALL 由访问令牌到期和续期被拒实现，秘书 SHALL NOT 为此查询登录库。

#### Scenario: 已注销账户的令牌
- **WHEN** 秘书收到过该账号的注销通知后，它的未过期令牌发起请求
- **THEN** 系统 SHALL 返回 401

#### Scenario: 改密之后
- **WHEN** 用户在登录服务改了密码
- **THEN** 旧访问令牌到期后，客户端续期 SHALL 被拒绝并回到登录

#### Scenario: 测试账户
- **WHEN** 名单内用户带测试账户头访问
- **THEN** 系统 SHALL NOT 因测试账户没有邮箱而拒绝

### Requirement: 客户端续期向登录服务发起
秘书返回 401 时，客户端 SHALL 向登录服务发起**一次**续期；成功则重试原请求；续期返回 401 时 SHALL 进入未登录状态（App 清除本地令牌并到登录页，网页跳登录服务的登录页）。网络错误等非 401 的失败 SHALL NOT 导致退出。网页续期成功、重发后仍然 401 时 SHALL 显示错误，SHALL NOT 再跳登录页。续期不换刷新令牌，但 App SHALL 每次都保存返回的访问令牌和刷新令牌，SHALL NOT 假定刷新令牌不变。网页续期成功只得到新的访问 Cookie，响应里没有令牌。

#### Scenario: 续期成功
- **WHEN** 访问令牌过期，续期成功
- **THEN** 原请求 SHALL 被重试，用户无感知

#### Scenario: 续期被拒
- **WHEN** 续期返回 401
- **THEN** 客户端 SHALL 进入未登录状态

#### Scenario: 续期成功后仍是 401
- **WHEN** 网页续期成功，重发的请求仍返回 401
- **THEN** SHALL 显示错误，SHALL NOT 跳转

#### Scenario: 续期时断网
- **WHEN** 续期请求网络失败
- **THEN** 客户端 SHALL NOT 退出登录

#### Scenario: 长期活跃用户
- **WHEN** 每次续期都成功
- **THEN** 客户端 SHALL 保存返回的刷新令牌，不会因首次登录满 30 天被登出

## REMOVED Requirements

### Requirement: 公开路由白名单
**Reason**: 账号和协议接口都移到了登录服务。
**Migration**: 由本文件新增的「秘书的公开路由」取代。

### Requirement: 所有路由默认受保护
**Reason**: 账号移到独立登录服务后，本条里与本站注册、登录和令牌有关的场景不再成立。
**Migration**: 由本文件新增的「接口默认要求登录服务的令牌」取代。

### Requirement: JWT 令牌声明与有效期
**Reason**: 账号移到独立登录服务后，本条里与本站注册、登录和令牌有关的场景不再成立。
**Migration**: 由本文件新增的「只用公钥校验访问令牌」取代。

### Requirement: 会话即时撤销条件
**Reason**: 账号移到独立登录服务后，本条里与本站注册、登录和令牌有关的场景不再成立。
**Migration**: 由本文件新增的「秘书侧的撤销条件」取代。

### Requirement: 客户端 401 单次刷新机制
**Reason**: 账号移到独立登录服务后，本条里与本站注册、登录和令牌有关的场景不再成立。
**Migration**: 由本文件新增的「客户端续期向登录服务发起」取代。

