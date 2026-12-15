## RENAMED Requirements

- FROM: `### Requirement: 反馈 Issue 的标签不带 auto-triage`
- TO: `### Requirement: 反馈 Issue 只带项目标签和来源标签`

## MODIFIED Requirements

### Requirement: 反馈 Issue 只带项目标签和来源标签

反馈 Issue SHALL 恰好带两个标签：`project:<项目名>` 和 `source:ui-user-feedback`，SHALL NOT 带别的标签，尤其 SHALL NOT 带 `source:cloudwatch`。反馈的分类（问题、建议、其他）SHALL 只出现在 Issue 正文的表格里，不用标签表达。`source:cloudwatch` 只表示 Issue 由日志分诊自动开出；反馈是用户写的自由文本，不属于这一类，自动修复 agent 靠来源标签区分可信输入。

#### Scenario: 标签

- **WHEN** 一条分类为「问题」的反馈被开成 Issue
- **THEN** 该 Issue 的标签 SHALL 恰好是 `project:mysecretary` 和 `source:ui-user-feedback`，正文表格的「分类」一行写「问题」。

#### Scenario: 不带 auto-triage

- **WHEN** 任何一条反馈被开成 Issue
- **THEN** 该 Issue SHALL NOT 带 `auto-triage` 标签，也 SHALL NOT 带 `source:cloudwatch` 标签

#### Scenario: 不带其他旧标签

- **WHEN** 任何一条反馈被开成 Issue
- **THEN** 该 Issue SHALL NOT 带 `user-feedback`、`feedback:*` 或 `cat:*` 标签
