## ADDED Requirements

### Requirement: 复盘页的聊天框

手机和网页的复盘页底部 SHALL 各有一个常驻的聊天输入条，能力、展开和收起、同一段对话都和任务详情页的一样，占位文字说明是在说这个月。发出的消息 SHALL 带上正在看的月份（见 `chat/page-context`「复盘页的上下文」）。网页上，电脑宽度和手机宽度 SHALL 都有。每次进入 SHALL 默认收起，SHALL NOT 因为打开复盘页而出现问候和每日卡片。回复结束后 SHALL 重新取这个月的数据；重取失败时 SHALL 留着原来的内容。

#### Scenario: 翻到上个月再说

- **WHEN** 用户翻到 11 月，在底部说「读书那个达成了」
- **THEN** 消息 SHALL 带上 2026-11，记的 SHALL 是 11 月到期的那个目标

#### Scenario: 说完看到变化

- **WHEN** 秘书回复结束，把一个目标记成没做到
- **THEN** 页面 SHALL 还停在这个月，目标那一块 SHALL 变成没做到

#### Scenario: 加载失败时

- **WHEN** 复盘数据没取到，页面显示「重试」
- **THEN** 输入条 SHALL 仍在，SHALL 能发消息
