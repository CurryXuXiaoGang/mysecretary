## ADDED Requirements

### Requirement: 秘书自己的值先读新栈再读基础栈

部署脚本取镜像仓库、目标组、任务安全组、应用库密钥时，SHALL 先读秘书自己的栈 `mysecretary-site` 的输出；该栈不存在、不处于就绪状态或没有这个输出时 SHALL 读基础栈。数据库地址、集群名、告警主题和其他库的密钥 SHALL 读基础栈。两处都取不到时脚本 SHALL 以非零状态退出并指出缺哪个值。查询栈失败（不是「栈不存在」）时 SHALL 以非零状态退出。应用栈、运维栈、拆库任务栈 SHALL NOT 引用别的栈的导出。

#### Scenario: 新栈还不存在

- **WHEN** `mysecretary-site` 不存在时发布应用
- **THEN** 发布 SHALL 使用基础栈里的值并成功

#### Scenario: 新栈刚建好还没有输出

- **WHEN** `mysecretary-site` 就绪但没有镜像仓库输出时发布应用
- **THEN** 发布 SHALL 使用基础栈里的值

#### Scenario: 值已搬到新栈

- **WHEN** `mysecretary-site` 输出了这 4 个值
- **THEN** 脚本 SHALL 使用新栈的值

#### Scenario: 没权限读新栈

- **WHEN** 查询 `mysecretary-site` 返回拒绝访问
- **THEN** 脚本 SHALL 以非零状态退出，且 SHALL NOT 改用基础栈的值继续

### Requirement: 新栈存在时不更新基础栈

`mysecretary-site` 存在时（不论状态），基础设施部署 SHALL 以非零状态退出并说明原因，且 SHALL NOT 修改任何资源。

#### Scenario: 切换之后有人跑了旧命令

- **WHEN** `mysecretary-site` 存在时运行基础设施部署
- **THEN** 脚本 SHALL 以非零状态退出，且基础栈 SHALL NOT 被更新或删除

## MODIFIED Requirements

### Requirement: 基础设施部署可重复执行

重复执行基础设施部署 SHALL 收敛到相同的结果。当所有资源已与模板一致时，SHALL 不做任何更改并以状态 0 退出。当之前的某次执行中途失败时，下次执行 SHALL 仅创建缺失的资源。应用栈、运维栈处于创建失败状态时 SHALL 在重新创建前被检测到并清理。基础栈处于创建失败状态时 SHALL 以非零状态退出交给主人处理，SHALL NOT 自动删除它。

#### Scenario: 第二次运行无变更

- **WHEN** 基础设施部署在未做任何编辑的情况下连续执行两次
- **THEN** 第二次执行 SHALL 报告没有需要更改的内容，并以状态 0 退出。

#### Scenario: 首次运行失败后恢复

- **WHEN** 应用栈第一次部署失败并遗留在回滚创建状态
- **THEN** 下次执行 SHALL 删除该 stack 并重新创建

### Requirement: 受保护的销毁操作

销毁脚本 SHALL 要求运维人员输入项目名称以确认。其 SHALL 仅删除秘书的应用层资源（运维栈、应用栈、拆库任务栈、秘书的应用配置密钥和 GitHub 令牌密钥、沙盒收件人身份），SHALL NOT 删除基础栈、数据库、数据库密钥、访问日志桶，SHALL NOT 关闭数据库删除保护，且 SHALL 保留已注册的域名及其托管区域。账号里还存在名字以 `curryxu-com-` 或 `curryxu-blog-` 开头的栈、或无法确认是否存在、或基础栈开着终止保护时，销毁脚本 SHALL 以非零状态退出、说明原因，且 SHALL NOT 删除或修改任何资源。

#### Scenario: 未给出确认

- **WHEN** 运维人员运行销毁脚本但未输入项目名称
- **THEN** SHALL 不删除任何内容。

#### Scenario: 已确认销毁

- **WHEN** 运维人员确认，且别站的栈都不存在、基础栈没开终止保护
- **THEN** 基础栈和数据库 SHALL 保持原样

#### Scenario: 别站的栈还在

- **WHEN** 账号里有 `curryxu-com-base` 或 `curryxu-blog-app` 这样的栈时运行销毁脚本
- **THEN** 脚本 SHALL 以非零状态退出并列出这些栈，且 SHALL NOT 做任何删除或修改。

#### Scenario: 查不到栈列表

- **WHEN** 列出栈的查询失败
- **THEN** 脚本 SHALL 以非零状态退出，且 SHALL NOT 做任何删除或修改。

#### Scenario: 别站都已下线

- **WHEN** 别站的栈都不存在且运维人员确认销毁
- **THEN** 脚本 SHALL 删除秘书的应用配置密钥和 GitHub 令牌密钥，且 SHALL NOT 按名字删除 `curryxu/db`、`blog/db`、`mysecretary/db`。

### Requirement: 销毁时先清理运维栈和令牌密钥

销毁脚本 SHALL 在删除应用栈之前先删除运维栈。销毁脚本 SHALL 同时删除 GitHub 令牌所在的密钥。运维栈不存在时 SHALL 跳过这一步，SHALL NOT 报错。收件箱仓库中已有的 Issue SHALL NOT 被删除。

#### Scenario: 运维栈存在时销毁

- **WHEN** 运维人员确认销毁，且运维栈存在
- **THEN** 运维栈 SHALL 先于应用栈被删除，收件箱仓库里的 Issue SHALL 保持不变。

#### Scenario: 运维栈不存在时销毁

- **WHEN** 运维人员确认销毁，而运维栈从未创建
- **THEN** 销毁 SHALL 照常完成，且 SHALL NOT 因为找不到运维栈而失败。

### Requirement: 基础栈部署不毁掉别站的东西

基础栈部署 SHALL NOT 删除 `curryxu/db`、`blog/db`、`mysecretary/db` 密钥，SHALL NOT 删除基础栈或关闭数据库删除保护。需要新建基础栈而这三个密钥处于删除等待期时，SHALL 以非零状态退出并说明要由主人处理。

#### Scenario: 别站密钥在删除等待期

- **WHEN** 基础栈不存在、`curryxu/db` 处于删除等待期时运行基础设施部署
- **THEN** 脚本 SHALL 以非零状态退出并指出该密钥，且 SHALL NOT 删除它。

#### Scenario: 基础栈创建失败而别站还在

- **WHEN** 基础栈处于创建失败状态时运行基础设施部署
- **THEN** 脚本 SHALL 以非零状态退出，且 SHALL NOT 删除栈或关闭删除保护。
