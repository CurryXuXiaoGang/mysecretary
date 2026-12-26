## ADDED Requirements

### Requirement: 改秘书的栈之前先看变更集

改动秘书自己的栈（含切换时段里的新建、更新和导入）SHALL 先列出变更清单，运维人员输入 `yes` 才执行这同一份变更。变更清单会删除资源、或替换（含有条件替换）任何资源时，脚本 SHALL 以非零状态退出且 SHALL NOT 执行。唯一例外是数据库入站规则：现有规则的所在安全组、来源安全组、协议、端口与要建的规则完全一致时，脚本 SHALL 列出核对结果并单独要求一次 `yes`，执行后 SHALL 核对规则编号未变。导入之前 SHALL 只读核对要导入资源的线上属性与模板一致，不一致 SHALL NOT 导入；导入之后 SHALL 做漂移检查，有漂移时 SHALL 以非零状态退出。

#### Scenario: 没有输入 yes

- **WHEN** 列出变更清单后运维人员输入的不是 `yes`
- **THEN** 什么资源都 SHALL NOT 被改动

#### Scenario: 数据库规则标成替换但现有规则一致

- **WHEN** 变更清单把数据库入站规则标成替换，且现有规则与要建的规则完全一致
- **THEN** 脚本 SHALL 先单独要求一次 `yes`；执行后规则编号变了 SHALL 以非零状态退出

#### Scenario: 其他资源标成替换

- **WHEN** 变更清单把主机名规则等任何其他资源标成替换，或数据库规则核对不一致
- **THEN** 脚本 SHALL 以非零状态退出，且 SHALL NOT 执行

#### Scenario: 导入前属性不一致

- **WHEN** 某个要导入的资源线上属性和模板不同
- **THEN** 脚本 SHALL 以非零状态退出并指出哪一项，且 SHALL NOT 导入

#### Scenario: 导入回滚之后重试

- **WHEN** 导入失败、栈回滚到导入前的状态后再次运行导入步骤
- **THEN** 脚本 SHALL 重新核对线上属性并允许重新导入

### Requirement: 秘书的解析记录由脚本维护

基础设施部署 SHALL 让秘书域名的别名记录指向共用负载均衡器：记录不存在或值不同时写入，一致时 SHALL NOT 改动。销毁脚本 SHALL 删除这条记录，记录不存在时 SHALL 跳过。脚本 SHALL NOT 改动托管区里的其他记录。

#### Scenario: 值已经一致

- **WHEN** 记录已指向当前负载均衡器时运行基础设施部署
- **THEN** 记录 SHALL NOT 被改动

#### Scenario: 记录指向别处

- **WHEN** 记录指向别的地址时运行基础设施部署
- **THEN** 记录 SHALL 改为指向当前负载均衡器

### Requirement: 切换没做完时拒绝改动

共用栈不存在，或共用栈里还有秘书的资源时，基础设施部署和销毁脚本 SHALL 以非零状态退出、说明原因，且 SHALL NOT 修改任何资源。

#### Scenario: 切换之前运行新脚本

- **WHEN** 共用栈还输出秘书的目标组时运行基础设施部署或销毁脚本
- **THEN** 脚本 SHALL 以非零状态退出，且 SHALL NOT 做任何改动

### Requirement: 销毁只删秘书自己的资源

销毁脚本 SHALL 要求运维人员输入项目名称以确认。确认后 SHALL 只删除秘书的运维栈、应用栈、拆库任务栈、秘书自己的栈、秘书域名的解析记录、应用配置密钥、GitHub 令牌密钥和沙盒收件人身份；SHALL NOT 删除或修改共用栈、数据库、别的站的密钥和托管区。别的站的栈存在与否 SHALL NOT 影响销毁。

#### Scenario: 未给出确认

- **WHEN** 运维人员运行销毁脚本但未输入项目名称
- **THEN** SHALL 不删除任何内容

#### Scenario: 别的站还在运行

- **WHEN** 账号里有别的站的栈且运维人员确认销毁
- **THEN** 秘书的资源 SHALL 被删除，共用栈 SHALL 保持原样

## MODIFIED Requirements

### Requirement: 基础设施部署可重复执行

基础设施部署 SHALL 只部署秘书自己的栈并维护秘书的解析记录。重复执行 SHALL 收敛到相同的结果；当所有资源已一致时，SHALL 不做任何更改并以状态 0 退出。当之前的某次执行中途失败时，下次执行 SHALL 仅创建缺失的资源。处于创建失败状态的 stack SHALL 在重新创建前被检测到并清理。

#### Scenario: 第二次运行无变更

- **WHEN** 基础设施部署在未做任何编辑的情况下连续执行两次
- **THEN** 第二次执行 SHALL 报告没有需要更改的内容，并以状态 0 退出。

#### Scenario: 首次运行失败后恢复

- **WHEN** 第一次部署失败并将 stack 遗留在回滚创建状态
- **THEN** 下次执行 SHALL 删除该 stack，重新创建，并在问题已修复的情况下成功完成。

### Requirement: 销毁时先清理运维栈和令牌密钥

销毁脚本 SHALL 在删除应用栈之前先删除运维栈。销毁脚本 SHALL 同时删除 GitHub 令牌所在的密钥。运维栈不存在时 SHALL 跳过这一步，SHALL NOT 报错。收件箱仓库中已有的 Issue SHALL NOT 被删除。

#### Scenario: 运维栈存在时销毁

- **WHEN** 运维人员确认销毁，且运维栈存在
- **THEN** 运维栈 SHALL 先于应用栈被删除，收件箱仓库里的 Issue SHALL 保持不变。

#### Scenario: 运维栈不存在时销毁

- **WHEN** 运维人员确认销毁，而运维栈从未创建
- **THEN** 销毁 SHALL 照常完成，且 SHALL NOT 因为找不到运维栈而失败。

## REMOVED Requirements

### Requirement: 受保护的销毁操作

**Reason**: 秘书的脚本不再管数据库和共用栈，也不需要「别的站还在就拒绝」。
**Migration**: 见「销毁只删秘书自己的资源」。数据库的快照和删除保护归 curryxu 仓库。

### Requirement: 基础栈部署不毁掉别站的东西

**Reason**: 秘书的仓库里不再有基础栈模板，脚本改不到共用资源。
**Migration**: 共用栈的防误改在 curryxu 仓库的 `shared-infrastructure`。

### Requirement: 新栈存在时不更新基础栈

**Reason**: 基础栈模板和部署它的脚本已删除。
**Migration**: 无。
