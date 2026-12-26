## ADDED Requirements

### Requirement: 基础栈保持终止保护
基础设施部署成功后 SHALL 保证基础栈开着终止保护；开不了时 SHALL 明确告警并说明要用有权限的身份开。销毁脚本发现基础栈开着终止保护时，SHALL 以非零状态退出、说明原因，且 SHALL NOT 删除或修改任何资源，SHALL NOT 自己关闭终止保护。

#### Scenario: 部署基础栈
- **WHEN** 基础设施部署完成而基础栈还没开终止保护
- **THEN** 脚本 SHALL 开启它

#### Scenario: 开着终止保护时销毁
- **WHEN** 基础栈开着终止保护时运行销毁脚本
- **THEN** 脚本 SHALL 以非零状态退出，应用栈、数据库删除保护、日志桶和密钥 SHALL 不变
