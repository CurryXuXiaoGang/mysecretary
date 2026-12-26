## MODIFIED Requirements

### Requirement: 切换和切回
资料里 `canUseTestAccount` 为真时设置页 SHALL 显示「切换到测试账户」。切换成功后 SHALL 记下测试模式并回主页，此后发给秘书的请求带测试账户头；失败 SHALL 保持原账户并提示。切回 SHALL 不需要联网换令牌。关闭浏览器再打开 SHALL 仍在测试模式。

#### Scenario: 切换
- **WHEN** 名单内用户点切换
- **THEN** 主页 SHALL 显示测试账户的聊天和日历

#### Scenario: 切回
- **WHEN** 点「切回我的账户」
- **THEN** SHALL 看到自己的数据，不需要输入密码

#### Scenario: 切换失败
- **WHEN** 切换请求失败
- **THEN** 仍是原账户并提示

### Requirement: 测试模式的界面
测试模式下每个登录后的页面顶部 SHALL 有横条，写明是测试账户、每天 04:00 清空，并带「切回我的账户」。设置页 SHALL 显示「切回我的账户」和「清空测试数据」，SHALL NOT 显示退出和注销。

#### Scenario: 任务详情页
- **WHEN** 测试模式下打开任务详情
- **THEN** 顶部 SHALL 有横条

### Requirement: 测试会话失效时退回自己的账户
测试模式下请求返回 403 时网页 SHALL 回到自己的账户，SHALL NOT 跳登录页。

#### Scenario: 自动退回
- **WHEN** 用户被移出名单后在测试模式操作
- **THEN** SHALL 显示自己账户的主页
