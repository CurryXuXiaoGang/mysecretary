## ADDED Requirements

### Requirement: 连接还在但插件没安装
第三方账号的连接还有效、插件却没安装时（测试账户清空数据之后会这样），详情页 SHALL 显示「安装」，SHALL NOT 显示「打开」或要求重新授权；安装后 SHALL 直接可用。

#### Scenario: 测试账户清空后重新安装
- **WHEN** 测试账户连接过飞书，清空数据后打开飞书笔记的详情页
- **THEN** SHALL 看到「安装」；点了之后 SHALL 变成已连接的样子，不用再去飞书授权

### Requirement: 从网页发起的授权回到网页
从网页发起的授权，「授权回调与跳回 App」里跳回 App 的各种情况（成功、拒绝、失败、链接失效）SHALL 改为跳回网页版，页面和提示见 `web/plugins` 的「在网页上连接第三方账号」；跳转地址 SHALL 只在本站之内，SHALL NOT 带授权码、授权标识或凭证。从手机 App 发起的 SHALL 保持原样。

#### Scenario: 网页发起、手机发起
- **WHEN** 同一个用户先后从网页和手机 App 发起授权并都同意
- **THEN** 前一次浏览器 SHALL 回到网页版的插件详情页，后一次 SHALL 显示可以回到 App 的页面
