## ADDED Requirements

### Requirement: 标签页的标题和图标
浏览器标签页的标题 SHALL 是界面语言对应的产品名（中文「我的秘书」，英文 mysecretary），切换语言后 SHALL 跟着变；SHALL 有自己的图标，和手机 App 的一样。

#### Scenario: 换成英文
- **WHEN** 用户在设置页把语言换成 English
- **THEN** 标签页标题 SHALL 变成 mysecretary

### Requirement: 手机浏览器里点输入框不放大页面
在只有触屏的设备上点输入框、下拉框，页面 SHALL NOT 自己放大；键盘收起以后，页面 SHALL 和点之前一样宽。

#### Scenario: 在 iPhone 上聊天
- **WHEN** 用户用 iPhone 的 Safari 打开主页，点聊天输入框，发一句，再收起键盘
- **THEN** 「发送」SHALL 一直整个在屏幕里，页面 SHALL 和点之前一样宽
