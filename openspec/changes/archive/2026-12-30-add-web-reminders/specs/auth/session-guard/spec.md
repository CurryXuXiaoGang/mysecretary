## MODIFIED Requirements

### Requirement: 客户端续期向登录服务发起
秘书返回 401 时，客户端 SHALL 向登录服务发起**一次**续期；成功则重试原请求，发送聊天消息也一样，等续期时用户换了账户的除外（见 `user/test-account-mode`、`web/test-account`）；续期返回 401 时 SHALL 进入未登录状态（App 清除本地令牌并到登录页，网页跳登录服务的登录页；网页自己在后台取数据时被拒的，等用户回来再跳，见 `web/access`）。网络错误等非 401 的失败 SHALL NOT 导致退出。网页续期成功、重发后仍然 401 时 SHALL 显示错误，SHALL NOT 再跳登录页。续期不换刷新令牌，但 App SHALL 每次都保存返回的访问令牌和刷新令牌，SHALL NOT 假定刷新令牌不变。网页续期成功只得到新的访问 Cookie，响应里没有令牌。

#### Scenario: 续期成功
- **WHEN** 访问令牌过期，续期成功
- **THEN** 原请求 SHALL 被重试，用户无感知

#### Scenario: 续期被拒
- **WHEN** 续期返回 401
- **THEN** 客户端 SHALL 进入未登录状态；网页自己在后台取数据时被拒的，用户回来以后 SHALL 跳登录页

#### Scenario: 续期成功后仍是 401
- **WHEN** 网页续期成功，重发的请求仍返回 401
- **THEN** SHALL 显示错误，SHALL NOT 跳转

#### Scenario: 续期时断网
- **WHEN** 续期请求网络失败
- **THEN** 客户端 SHALL NOT 退出登录

#### Scenario: 长期活跃用户
- **WHEN** 每次续期都成功
- **THEN** 客户端 SHALL 保存返回的刷新令牌，不会因首次登录满 30 天被登出

#### Scenario: 放了一阵再发消息
- **WHEN** App 开着放到访问令牌过期，用户直接发一条聊天消息
- **THEN** App SHALL 续期后把这条消息发出去，秘书 SHALL 照常回复，消息 SHALL 只发一次
