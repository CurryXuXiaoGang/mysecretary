## RENAMED Requirements

- FROM: `### Requirement: 只往私有仓库写 Issue`
- TO: `### Requirement: 公开仓库需显式确认才写 Issue`

## MODIFIED Requirements

### Requirement: 公开仓库需显式确认才写 Issue

系统开 Issue 或追加评论之前 SHALL 确认目标仓库的可见性。目标仓库是私有仓库时，系统 SHALL 正常写入，不受确认开关影响。目标仓库是公开仓库时，只有部署时显式确认过"允许写入公开仓库"，系统才 SHALL 写入；没有确认时，SHALL NOT 开 Issue、SHALL NOT 追加评论，并 SHALL 触发告警邮件。这个确认 SHALL 默认为"未确认"。无法确认目标仓库的可见性时（包括仓库不存在、令牌无权访问），无论是否确认，系统都 SHALL NOT 开 Issue、SHALL NOT 追加评论，并 SHALL 触发告警邮件。

#### Scenario: 目标仓库被误配成公开仓库

- **WHEN** 分诊配置的目标仓库是公开仓库，且部署时没有显式确认允许写入公开仓库
- **THEN** 系统 SHALL NOT 在其中创建任何 Issue 或评论，且告警邮箱 SHALL 收到告警。

#### Scenario: 显式确认后写入公开仓库

- **WHEN** 分诊配置的目标仓库是公开仓库，且部署时已显式确认允许写入公开仓库
- **THEN** 系统 SHALL 像对私有仓库一样开 Issue 和追加评论。

#### Scenario: 无法确认可见性时一律拒绝

- **WHEN** 系统查不到目标仓库的可见性，且部署时已显式确认允许写入公开仓库
- **THEN** 系统 SHALL NOT 创建任何 Issue 或评论，且告警邮箱 SHALL 收到告警。

#### Scenario: 私有仓库不受确认开关影响

- **WHEN** 分诊配置的目标仓库是私有仓库，无论部署时有没有确认允许写入公开仓库
- **THEN** 系统 SHALL 正常开 Issue 和追加评论。
