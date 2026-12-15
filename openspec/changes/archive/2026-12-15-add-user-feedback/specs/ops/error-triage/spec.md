## MODIFIED Requirements

### Requirement: Issue 的约定格式支持多个项目共用一个收件箱

每个由错误日志自动开出的 Issue SHALL 带 `project:<项目名>` 标签和 `auto-triage` 标签，标题 SHALL 以 `[<项目名>]` 开头，正文第一行 SHALL 是一条不可见的机器标记，写明项目名和错误标识。缺少项目名时 SHALL NOT 开 Issue。不同项目产生的相同错误文本 SHALL 被当作不同的错误，各自开 Issue。`auto-triage` 只表示 Issue 由日志分诊自动开出；用户反馈开出的 Issue（见 `feedback/issue-sync`）SHALL NOT 带这个标签。

#### Scenario: 新 Issue 的格式

- **WHEN** mysecretary 产生一个新错误并开出 Issue
- **THEN** 该 Issue SHALL 带 `project:mysecretary` 和 `auto-triage` 标签，标题以 `[mysecretary]` 开头，正文第一行 SHALL 含项目名和错误标识。

#### Scenario: 不同项目的相同错误

- **WHEN** 两个不同项目各自产生了文本完全相同的错误
- **THEN** 收件箱仓库 SHALL 出现两个 Issue，分别带各自的项目标签。

#### Scenario: 反馈 Issue 不带 auto-triage

- **WHEN** 用户提交的反馈被开成 Issue
- **THEN** 该 Issue SHALL NOT 带 `auto-triage` 标签，错误分诊 SHALL NOT 把它当作自己开出的 Issue 处理。

### Requirement: 每日新 Issue 数量有上限

每个项目每天（按北京时间的日界）由错误日志新开的 Issue 数量 SHALL 有上限，默认 10 个，可由运维人员配置。达到上限后 SHALL NOT 再开新 Issue，已有 Issue 的次数累加和评论 SHALL 照常进行。首次达到上限时 SHALL 触发告警邮件。因配额被拒绝的错误 SHALL NOT 被记为已处理，它再次出现时仍可开 Issue。用户反馈开出的 Issue 另有自己的每日上限（见 `feedback/issue-sync`），两者分开计数，互不占用。

#### Scenario: 达到上限

- **WHEN** 一天之内出现 15 个互不相同的新错误，上限为 10
- **THEN** 当天 SHALL 只开出 10 个 Issue，其余 SHALL NOT 开出，告警邮箱 SHALL 收到一封配额用尽的告警。

#### Scenario: 次日恢复

- **WHEN** 北京时间进入下一天后，之前被拒绝的错误再次出现
- **THEN** 该错误 SHALL 能正常开出 Issue。

#### Scenario: 反馈不占用错误的上限

- **WHEN** 当天已开出 30 个反馈 Issue，此时出现一个新的错误
- **THEN** 这个错误 SHALL 能正常开出 Issue，错误的当日计数 SHALL NOT 因反馈而增加。
