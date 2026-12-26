## MODIFIED Requirements

### Requirement: 受保护的销毁操作

销毁脚本 SHALL 要求运维人员输入项目名称以确认。其 SHALL 在删除数据库前对其进行最终快照，SHALL 仅删除由这些脚本创建的资源，且 SHALL 保留已注册的域名及其托管区域不受影响。账号里还存在名字以 `curryxu-com-` 或 `curryxu-blog-` 开头的栈时，或无法确认是否存在时，销毁脚本 SHALL 以非零状态退出、说明原因，且 SHALL NOT 删除或修改任何资源。销毁脚本 SHALL NOT 按名字删除 `curryxu/db`、`blog/db` 密钥。

#### Scenario: 未给出确认

WHEN 运维人员运行销毁脚本但未输入项目名称
THEN SHALL 不删除任何内容。

#### Scenario: 已确认销毁

WHEN 运维人员确认
THEN 在数据库被删除前，SHALL 存在一个最终数据库快照，且 `curryxu.com` 及其托管区域 SHALL 在之后仍然存在。

#### Scenario: 别站的栈还在

- **WHEN** 账号里有 `curryxu-com-base` 或 `curryxu-blog-app` 这样的栈时运行销毁脚本
- **THEN** 脚本 SHALL 以非零状态退出并列出这些栈，且 SHALL NOT 做任何删除或修改。

#### Scenario: 查不到栈列表

- **WHEN** 列出栈的查询失败
- **THEN** 脚本 SHALL 以非零状态退出，且 SHALL NOT 做任何删除或修改。

#### Scenario: 别站都已下线

- **WHEN** 别站的栈都不存在且运维人员确认销毁
- **THEN** 脚本 SHALL 按名字删除秘书自己的密钥，且 SHALL NOT 按名字删除 `curryxu/db`、`blog/db`。

## ADDED Requirements

### Requirement: 基础栈部署不毁掉别站的东西

基础栈部署 SHALL NOT 删除 `curryxu/db`、`blog/db` 密钥。需要新建基础栈而这两个密钥处于删除等待期时，SHALL 以非零状态退出并说明要由主人处理。需要清理创建失败的基础栈而别站的栈还在时，SHALL 以非零状态退出，且 SHALL NOT 删除栈或关闭数据库删除保护。

#### Scenario: 别站密钥在删除等待期

- **WHEN** 基础栈不存在、`curryxu/db` 处于删除等待期时运行基础设施部署
- **THEN** 脚本 SHALL 以非零状态退出并指出该密钥，且 SHALL NOT 删除它。

#### Scenario: 基础栈创建失败而别站还在

- **WHEN** 基础栈处于创建失败状态且账号里有别站的栈
- **THEN** 脚本 SHALL 以非零状态退出，且 SHALL NOT 删除栈或关闭删除保护。
