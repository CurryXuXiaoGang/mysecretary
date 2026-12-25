## ADDED Requirements

### Requirement: 纠正日志不含回复内容

因「声称办好必须有工具调用支撑」而拦下回复时，系统 SHALL 记一条日志说明发生了什么（没有调用工具，或只查询过），SHALL NOT 记录回复或用户消息的任何内容。

#### Scenario: 拦下回复时记日志

- **WHEN** 模型没调用工具就回复「排好了」，系统拦下它
- **THEN** 日志 SHALL 说明模型没有调用工具就声称办好，SHALL NOT 含回复里的文字
