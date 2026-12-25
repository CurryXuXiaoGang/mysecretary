## MODIFIED Requirements

### Requirement: 注销账号
设置页的注销 SHALL 先弹确认，写明不可逆、清除什么、订单匿名保留。确认后网页 SHALL 直接调登录服务的注销接口（凭登录服务自己的刷新 Cookie，不是访问令牌），成功后跳登录页；返回 401 时 SHALL 跳登录页让用户重新登录；其他失败 SHALL 提示并保持登录。

#### Scenario: 取消
- **WHEN** 在确认框点取消
- **THEN** SHALL NOT 发任何请求

#### Scenario: 登录已失效时注销
- **WHEN** 注销接口返回 401
- **THEN** SHALL 跳登录页，账号 SHALL 仍然存在

#### Scenario: 确认注销
- **WHEN** 用户确认
- **THEN** SHALL 到登录页，原邮箱和密码 SHALL 无法登录
