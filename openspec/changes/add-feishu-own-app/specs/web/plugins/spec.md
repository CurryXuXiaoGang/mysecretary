## ADDED Requirements

### Requirement: 网页上分两步连接飞书
网页详情页 SHALL 按服务端给的内容显示说明、步骤卡片和按钮，「打开飞书」SHALL 在新标签页打开。电脑宽度 SHALL 在卡片里显示链接的二维码和「用手机飞书扫一扫」，手机浏览器 SHALL NOT 显示二维码。页面不可见时 SHALL 停止查询，重新可见时 SHALL 立即查一次。断开和卸载的确认框 SHALL 带服务端给的说明。

#### Scenario: 电脑上扫码
- **WHEN** 用户在电脑上点「同意并连接飞书」
- **THEN** 卡片里 SHALL 有二维码，扫完确认后页面 SHALL 自己进到下一步

#### Scenario: 手机浏览器
- **WHEN** 用户在手机浏览器里点「打开飞书」，确认后切回这个标签页
- **THEN** 页面 SHALL 立即更新，SHALL NOT 需要刷新
