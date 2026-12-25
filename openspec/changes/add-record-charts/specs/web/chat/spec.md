## MODIFIED Requirements

### Requirement: 消息呈现
秘书回复里以 `·` 开头的行 SHALL 显示为任务卡片，第二个 `·` 之后为时间。消息内容 SHALL 按纯文本显示，其中的 HTML SHALL NOT 被解释。带插件卡片的消息 SHALL 显示卡片的标题和内容，本批 SHALL NOT 提供插件页入口和卡片按钮。卡片里有图时 SHALL 画出来，样子和 App 一致（见 `plugin/page`「图的画法」）；鼠标移到某一天、点某一天，或者用键盘左右键选到某一天时，SHALL 显示那天的数和日期；图上面的文字 SHALL 能复制。

#### Scenario: 任务卡片
- **WHEN** 回复含「· 部门周会 · 10:00」
- **THEN** SHALL 显示为一张卡片，标题「部门周会」，时间「10:00」

#### Scenario: 消息里有标签
- **WHEN** 消息内容是 `<img src=x onerror=alert(1)>`
- **THEN** SHALL 原样显示这串文字，SHALL NOT 执行

#### Scenario: 卡片里有图
- **WHEN** 用户在手机上问过"最近体重怎么样"，再用浏览器打开网页主页
- **THEN** 那条回复的卡片里 SHALL 有同一张折线，鼠标移到某一天 SHALL 显示那天的数
