## MODIFIED Requirements

### Requirement: 测试会话失效时退回自己的账户
测试模式下请求返回 403 且响应体带 `code: "test_account_forbidden"` 时，网页 SHALL 回到自己的账户，SHALL NOT 跳登录页；其他 403 SHALL NOT 改变当前账户。

#### Scenario: 自动退回
- **WHEN** 用户被移出名单后在测试模式操作
- **THEN** SHALL 显示自己账户的主页

#### Scenario: 打开没安装的插件
- **WHEN** 测试模式下打开一个没安装的插件自己的页面
- **THEN** SHALL 转到这个插件的详情页，顶部横条 SHALL 还在
