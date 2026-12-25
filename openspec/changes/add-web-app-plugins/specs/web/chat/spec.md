## MODIFIED Requirements

### Requirement: 消息呈现
秘书回复里以 `·` 开头的行 SHALL 显示为任务卡片，第二个 `·` 之后为时间。消息内容 SHALL 按纯文本显示，其中的 HTML SHALL NOT 被解释。带插件卡片的消息 SHALL 按 `web/plugins` 的「聊天里的插件卡片」显示。

#### Scenario: 任务卡片
- **WHEN** 回复含「· 部门周会 · 10:00」
- **THEN** SHALL 显示为一张卡片，标题「部门周会」，时间「10:00」

#### Scenario: 消息里有标签
- **WHEN** 消息内容是 `<img src=x onerror=alert(1)>`
- **THEN** SHALL 原样显示这串文字，SHALL NOT 执行

