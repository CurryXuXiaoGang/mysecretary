## ADDED Requirements

### Requirement: 秘书的栈保持终止保护

基础设施部署成功后 SHALL 保证秘书自己的栈开着终止保护；开不了时 SHALL 明确告警并说明要用有权限的身份开。销毁脚本发现该栈开着终止保护时，SHALL 在删除任何东西之前以非零状态退出、说明怎样关闭，SHALL NOT 自己关闭终止保护。

#### Scenario: 部署后还没开

- **WHEN** 基础设施部署完成而秘书的栈没开终止保护
- **THEN** 脚本 SHALL 开启它

#### Scenario: 开着终止保护时销毁

- **WHEN** 秘书的栈开着终止保护时运行销毁脚本
- **THEN** 脚本 SHALL 以非零状态退出，运维栈、应用栈、密钥和解析记录 SHALL 不变

## REMOVED Requirements

### Requirement: 基础栈保持终止保护

**Reason**: 基础栈归 curryxu 仓库管，本仓库的脚本不再部署或删除它。
**Migration**: 共用栈的保护在 curryxu 仓库。
