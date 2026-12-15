## MODIFIED Requirements

### Requirement: Issue 的约定格式支持多个项目共用一个收件箱

每个由错误日志自动开出的 Issue SHALL 恰好带两个标签：`project:<项目名>` 和 `source:cloudwatch`，SHALL NOT 带别的标签。标题 SHALL 以 `[<项目名>]` 开头，正文第一行 SHALL 是一条不可见的机器标记，写明项目名和错误标识。缺少项目名时 SHALL NOT 开 Issue。不同项目产生的相同错误文本 SHALL 被当作不同的错误，各自开 Issue。`source:cloudwatch` 只表示 Issue 由日志分诊自动开出；用户反馈开出的 Issue（见 `feedback/issue-sync`）SHALL NOT 带这个标签。

#### Scenario: 新 Issue 的格式

- **WHEN** mysecretary 产生一个新错误并开出 Issue
- **THEN** 该 Issue 的标签 SHALL 恰好是 `project:mysecretary` 和 `source:cloudwatch`，标题以 `[mysecretary]` 开头，正文第一行 SHALL 含项目名和错误标识。

#### Scenario: 不带旧标签

- **WHEN** 日志分诊开出任何一个新 Issue
- **THEN** 该 Issue SHALL NOT 带 `auto-triage` 或 `cat:*` 标签。

#### Scenario: 不同项目的相同错误

- **WHEN** 两个不同项目各自产生了文本完全相同的错误
- **THEN** 收件箱仓库 SHALL 出现两个 Issue，分别带各自的项目标签。

#### Scenario: 反馈 Issue 不带 auto-triage

- **WHEN** 用户提交的反馈被开成 Issue
- **THEN** 该 Issue SHALL NOT 带 `auto-triage` 标签，也 SHALL NOT 带 `source:cloudwatch` 标签，错误分诊 SHALL NOT 把它当作自己开出的 Issue 处理。
