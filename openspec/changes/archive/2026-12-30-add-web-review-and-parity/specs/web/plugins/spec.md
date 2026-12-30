## ADDED Requirements

### Requirement: 卸载和删除时说清楚手机什么时候停
自建插件设了到点提醒时，在网页上卸载或删除它，确认框 SHALL 说明手机下次打开 App 以后才不再响。

#### Scenario: 在网页上删掉
- **WHEN** 体重插件设了每天 21:00 提醒，用户在网页上删除它
- **THEN** 确认框 SHALL 说明手机下次打开 App 以后才不再响

#### Scenario: 没有提醒的插件
- **WHEN** 用户卸载没有设提醒的插件
- **THEN** 确认框 SHALL NOT 提到手机响不响
