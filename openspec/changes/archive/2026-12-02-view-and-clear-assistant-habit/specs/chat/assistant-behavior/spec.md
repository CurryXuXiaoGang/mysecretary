## MODIFIED Requirements

### Requirement: 习惯记忆

当用户在对话中透露个人习惯、偏好或特殊情况（如作息偏好、饮食习惯、工作安排）时，模型 SHALL 调用 `update_user_habit` 工具将该习惯以一句话形式追加到用户档案。系统 MUST 以换行符分隔追加，历史习惯 SHALL 保留，不覆盖。从下一次对话起，该习惯文本 SHALL 出现在系统提示中，模型 SHALL 据此调整建议。用户可以随时在设置页查看和清除这段习惯文字（见 `user/profile-settings`）；清除后，从下一次对话起系统提示中 SHALL NOT 再出现任何习惯文字，直到模型再次记下新的习惯。

#### Scenario: 习惯追加不覆盖历史

- **WHEN** 用户档案已有习惯文本，模型再次调用 `update_user_habit`
- **THEN** 新内容 SHALL 追加到现有文本后（换行分隔），原有习惯 SHALL 不被删除

#### Scenario: 普通操作不触发习惯记录

- **WHEN** 用户请求安排一个普通任务或查询日程
- **THEN** 模型 SHALL NOT 调用 `update_user_habit`

#### Scenario: 清除后系统提示不再包含习惯

- **WHEN** 用户清除了习惯文字，随后发起新的一次对话
- **THEN** 系统提示 SHALL NOT 包含「用户个人信息」小节和原来的习惯文字

#### Scenario: 清除后可以重新记住

- **WHEN** 用户清除了习惯文字之后，在对话中又透露了新的偏好
- **THEN** 模型 SHALL 可以再次调用 `update_user_habit`，新的习惯文字 SHALL 只包含清除之后记下的内容
