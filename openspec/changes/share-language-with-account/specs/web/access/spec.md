## MODIFIED Requirements

### Requirement: 网页的语言与外观
网页 SHALL 支持简体中文和英文，规则与 `user/language` 一致：账号选过语言时用账号的；否则依次用浏览器里记着的语言、秘书记录的语言、浏览器语言；打开网页和标签页重新可见时取到的资料 SHALL 立即应用；每个接口请求 SHALL 带当前语言。网页 SHALL 跟随系统深浅色，不提供手动开关。

#### Scenario: 英文浏览器首次进入
- **WHEN** 浏览器为英文、新账号第一次进入
- **THEN** 页面 SHALL 为英文

#### Scenario: 系统切到深色
- **WHEN** 打开期间系统切为深色
- **THEN** 页面 SHALL 立即变深色，已输入内容不丢

#### Scenario: 标签页切回来时跟上账号
- **WHEN** 秘书网页开着中文，用户在另一个标签页的主页选了 English，再切回秘书
- **THEN** 网页 SHALL 变为英文
