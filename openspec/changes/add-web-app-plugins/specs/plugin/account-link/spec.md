## ADDED Requirements

### Requirement: 连接还在但插件没安装
第三方账号的连接还有效、插件却没安装时（测试账户清空数据之后会这样），详情页 SHALL 显示「安装」，SHALL NOT 显示「打开」或要求重新授权；安装后 SHALL 直接可用。

#### Scenario: 测试账户清空后重新安装
- **WHEN** 测试账户连接过飞书，清空数据后打开飞书笔记的详情页
- **THEN** SHALL 看到「安装」；点了之后 SHALL 变成已连接的样子，不用再去飞书授权
