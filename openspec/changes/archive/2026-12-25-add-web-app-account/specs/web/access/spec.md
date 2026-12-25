## ADDED Requirements

### Requirement: 网页注册后先做基础设置
在网页注册成功后 SHALL 先进入 `/onboarding`，依次设置问候时间、睡眠和工作时段，默认值与手机端相同；完成后 SHALL 保存并进入主页。保存失败 SHALL 提示并停留。时区沿用浏览器时区，SHALL NOT 在引导页询问。登录已有账号 SHALL NOT 进入引导页。

#### Scenario: 新用户
- **WHEN** 用户在网页注册成功
- **THEN** SHALL 显示引导页，完成后进入主页

#### Scenario: 老用户登录
- **WHEN** 已有账号在网页登录
- **THEN** SHALL 直接进入主页
