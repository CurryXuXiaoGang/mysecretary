## ADDED Requirements

### Requirement: 超时放弃的插件模型调用不扣点

插件单独调用模型（试写、聊天里让模型写或建议任务、模型写的每日卡片）超过超时时间时，系统 SHALL 按没写出来处理，SHALL NOT 扣点，也 SHALL NOT 使用超时后拿到的回复。

#### Scenario: 超时后才拿到回复

- **WHEN** 模型回复在超时之后才返回给系统
- **THEN** 系统 SHALL 告诉调用方没写出来，余额 SHALL 不变

#### Scenario: 写到一半超时

- **WHEN** 超时发生时模型只回了一部分内容
- **THEN** 系统 SHALL NOT 把这部分内容当作结果，余额 SHALL 不变
