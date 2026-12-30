## ADDED Requirements

### Requirement: 被拒绝进入测试账户时带专门的代码
带测试账户头请求 HTTP 接口，因为不在名单里或测试账户还没建过而得到 403 时，响应体 SHALL 带 `code: "test_account_forbidden"`，让客户端把它和别的 403 分开。其他原因的 403（例如插件没安装）SHALL NOT 带这个代码。

#### Scenario: 已经不在名单里
- **WHEN** 被移出名单的用户带测试账户头请求 `GET /users/me`
- **THEN** 系统 SHALL 返回 403，响应体带 `code: "test_account_forbidden"`

#### Scenario: 插件没安装
- **WHEN** 测试账户请求一个没安装的插件的页面
- **THEN** 系统 SHALL 返回 403，响应体 SHALL NOT 带这个代码
