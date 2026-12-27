## Purpose

规定部署脚本的行为，以确保单一运维人员能够安全地创建、更新、检查和删除 AWS 部署：所有脚本均可重复执行，一次性步骤仅执行一次，危险操作受到保护。

## Requirements

### Requirement: 任何变更前先进行前置检查

在创建或修改任何资源之前，部署脚本 SHALL 验证：AWS CLI 版本为 2 或更高、Docker 守护进程正在运行、AWS 凭证对预期账户有效，以及目标区域为 `ap-southeast-1`。如果某项检查失败，SHALL 以非零状态退出并输出说明修复方式的信息，且 SHALL NOT 修改任何 AWS 资源。

#### Scenario: Docker 未运行

WHEN 运维人员在 Docker 守护进程已停止的情况下运行部署脚本
THEN 脚本 SHALL 以非零状态退出，告知运维人员启动 Docker，且不在 AWS 中做任何变更。

#### Scenario: AWS CLI 版本过旧

WHEN 机器上的 AWS CLI 版本为 1
THEN 脚本 SHALL 以非零状态退出，并告知运维人员安装版本 2。

### Requirement: 基础设施部署可重复执行

基础设施部署 SHALL 只部署秘书自己的栈并维护秘书的解析记录。重复执行 SHALL 收敛到相同的结果；当所有资源已一致时，SHALL 不做任何更改并以状态 0 退出。当之前的某次执行中途失败时，下次执行 SHALL 仅创建缺失的资源。处于创建失败状态的 stack SHALL 在重新创建前被检测到并清理。

#### Scenario: 第二次运行无变更

- **WHEN** 基础设施部署在未做任何编辑的情况下连续执行两次
- **THEN** 第二次执行 SHALL 报告没有需要更改的内容，并以状态 0 退出。

#### Scenario: 首次运行失败后恢复

- **WHEN** 第一次部署失败并将 stack 遗留在回滚创建状态
- **THEN** 下次执行 SHALL 删除该 stack，重新创建，并在问题已修复的情况下成功完成。

### Requirement: 发布新版本应用

发布步骤 SHALL 构建标记有当前 git commit 的 `linux/arm64` 镜像，除非该标签的镜像已存在，否则将其推送到镜像仓库，将其部署到服务，等待服务稳定，并在上线失败或发生回滚时以非零状态退出。当工作树有未提交变更时，标签 SHALL 体现这一状态，以确保此类镜像永远不会被误认为干净的 commit。

#### Scenario: 对同一 commit 重复发布

WHEN 对同一 commit 执行两次发布步骤
THEN 镜像 SHALL 仅被推送一次，且第二次执行 SHALL 在不替换任何任务的情况下完成。

#### Scenario: 上线失败

WHEN 新版本无法通过健康检查
THEN 脚本 SHALL 以非零状态退出，报告服务已回滚，且上一版本 SHALL 仍在提供服务。

#### Scenario: 工作树有未提交变更

WHEN 在有未提交变更的情况下执行发布步骤
THEN 镜像标签 SHALL 包含脏标记（dirty marker）。

### Requirement: 一次性步骤仅执行一次
申请生产邮件发送权限和初始化数据库的步骤 SHALL 各自可安全重复执行。处于待审、已批准或已拒绝状态的邮件申请 SHALL NOT 再次提交，且打印当前状态。数据库初始化 SHALL 仅在目标库是秘书的库且里面一张表都没有时才建表；只要有任何一张表，SHALL NOT 增删改任何东西。

#### Scenario: 邮件访问已申请
- **WHEN** 申请已在待审
- **THEN** SHALL NOT 重复提交，并打印状态

#### Scenario: 以正确信息提交申请
- **WHEN** 首次提交
- **THEN** SHALL 是事务性邮件申请，网站地址为 `https://github.com/CurryXuXiaoGang`

#### Scenario: 数据库已初始化
- **WHEN** 对已有表的库执行初始化
- **THEN** SHALL 不做变更并说明已跳过

#### Scenario: 有表但没有 users 表
- **WHEN** 库里有业务表、但 `users` 表被改名或删除
- **THEN** 初始化 SHALL 不做任何变更

#### Scenario: 连错了库
- **WHEN** 配置指向 `curryxu` 或 `blog` 库
- **THEN** 初始化 SHALL 失败退出且不建任何表

### Requirement: 密钥从仓库外部提供

运维人员的私有密钥（如模型提供商 API 密钥）SHALL 从一个被 git 排除的本地文件中读取。如果该文件已被 git 跟踪或缺少必要条目，脚本 SHALL 拒绝运行，且仅在密钥值与已存储的值不同时才上传。

#### Scenario: 密钥文件已被 git 跟踪

WHEN 密钥文件已被 git 跟踪
THEN 脚本 SHALL 以非零状态退出，且不上传任何内容。

#### Scenario: 缺少条目

WHEN 密钥文件缺少模型提供商 API 密钥
THEN 脚本 SHALL 以非零状态退出，并指出缺失的条目名称。

### Requirement: 清晰的结果摘要

在成功运行结束时，脚本 SHALL 打印公共 URL、每个 stack 的状态、邮件访问申请状态，以及如果仍有待完成的手动步骤，则打印下一步操作说明。

#### Scenario: 成功运行

WHEN 部署完成
THEN 输出 SHALL 包含 URL `https://mysecretary.curryxu.com` 和当前邮件访问申请状态。

### Requirement: 部署运维栈

部署脚本 SHALL 提供一个只部署运维栈（错误分诊）的命令。该命令 SHALL 可重复执行：运维栈和分诊程序都已与仓库一致时，SHALL 不做任何更改并以状态 0 退出。分诊程序的代码只有在内容变化时才 SHALL 被更新。应用栈或其日志组还不存在时，该命令 SHALL 在修改任何资源之前以非零状态退出，并说明要先发布应用。运维人员把分诊开关设为关闭时，该命令 SHALL 停止分诊，但 SHALL NOT 删除分诊程序和已有的分诊记录；设为开启时 SHALL 恢复分诊。该命令 SHALL NOT 被 CI 自动运行。

#### Scenario: 第二次运行无变更

- **WHEN** 运维栈部署命令在未做任何编辑的情况下连续执行两次
- **THEN** 第二次执行 SHALL 报告没有需要更改的内容，并以状态 0 退出。

#### Scenario: 应用栈还不存在

- **WHEN** 应用栈尚未创建就运行运维栈部署命令
- **THEN** 命令 SHALL 以非零状态退出，说明要先发布应用，且 SHALL NOT 在 AWS 中创建或修改任何资源。

#### Scenario: 只改了分诊代码

- **WHEN** 分诊程序的代码有改动，而运维栈模板没有改动
- **THEN** 命令 SHALL 只更新分诊程序的代码，运维栈 SHALL 不发生变更。

#### Scenario: 关闭分诊开关

- **WHEN** 运维人员把分诊开关设为关闭后运行部署命令
- **THEN** 分诊 SHALL 停止，分诊程序和已有的分诊记录 SHALL 仍然存在；开关改回开启并再次运行后，分诊 SHALL 恢复。

#### Scenario: 合并到 main 不触发

- **WHEN** 一个只修改了运维栈模板或分诊代码的 PR 被合并到 main
- **THEN** 后端 SHALL NOT 被自动部署，运维栈 SHALL NOT 被修改。

### Requirement: GitHub 令牌从仓库外部提供

收件箱仓库的 GitHub 令牌 SHALL 从一个被 git 排除的本地文件读取。该文件已被 git 跟踪、不存在或内容仍是占位符时，部署脚本 SHALL 拒绝运行并以非零状态退出，SHALL NOT 上传任何内容。令牌 SHALL 只在与云端已存的值不同时才被上传。令牌 SHALL 存放在独立的密钥里，SHALL NOT 写入应用容器能读取的应用配置密钥。

#### Scenario: 令牌文件已被 git 跟踪

- **WHEN** 令牌文件已被 git 跟踪
- **THEN** 脚本 SHALL 以非零状态退出，且不上传任何内容。

#### Scenario: 令牌文件缺失或仍是占位符

- **WHEN** 令牌文件不存在，或内容以 `YOUR_` 开头
- **THEN** 脚本 SHALL 以非零状态退出，并指出需要填写的文件。

#### Scenario: 令牌没有变化

- **WHEN** 本地令牌与云端已存的值相同
- **THEN** 脚本 SHALL NOT 产生新的密钥版本。

#### Scenario: 应用容器读不到令牌

- **WHEN** 检查应用容器被授权读取的密钥
- **THEN** 其中 SHALL NOT 包含 GitHub 令牌所在的密钥。

### Requirement: 状态命令显示分诊是否在运行

状态命令 SHALL 显示运维栈的状态，并 SHALL 显示分诊当前是否在运行，即日志订阅是否存在。运维栈不存在时 SHALL 明确写出"未部署"，SHALL NOT 报错退出。

#### Scenario: 分诊在运行

- **WHEN** 运维栈已部署且分诊开关为开启时运行状态命令
- **THEN** 输出 SHALL 显示运维栈状态正常且分诊在运行。

#### Scenario: 运维栈未部署

- **WHEN** 运维栈从未创建时运行状态命令
- **THEN** 输出 SHALL 写明运维栈未部署，命令 SHALL 仍以状态 0 退出。

### Requirement: 销毁时先清理运维栈和令牌密钥

销毁脚本 SHALL 在删除应用栈之前先删除运维栈。销毁脚本 SHALL 同时删除 GitHub 令牌所在的密钥。运维栈不存在时 SHALL 跳过这一步，SHALL NOT 报错。收件箱仓库中已有的 Issue SHALL NOT 被删除。

#### Scenario: 运维栈存在时销毁

- **WHEN** 运维人员确认销毁，且运维栈存在
- **THEN** 运维栈 SHALL 先于应用栈被删除，收件箱仓库里的 Issue SHALL 保持不变。

#### Scenario: 运维栈不存在时销毁

- **WHEN** 运维人员确认销毁，而运维栈从未创建
- **THEN** 销毁 SHALL 照常完成，且 SHALL NOT 因为找不到运维栈而失败。

### Requirement: 秘书的数据库管理工具
脚本 SHALL 包含对秘书生产库执行指定 SQL 文件的工具，在运维机器无法直连数据库时也能用，结果打印在本地。秘书 SHALL NOT 再提供列出注册用户邮箱的工具（账号在登录服务）。

#### Scenario: 执行 SQL 文件
- **WHEN** 运维人员用 SQL 工具运行某文件
- **THEN** 语句 SHALL 在秘书库执行，输出或错误打印在本地

### Requirement: 基础栈保持终止保护
基础设施部署成功后 SHALL 保证基础栈开着终止保护；开不了时 SHALL 明确告警并说明要用有权限的身份开。销毁脚本发现基础栈开着终止保护时，SHALL 以非零状态退出、说明原因，且 SHALL NOT 删除或修改任何资源，SHALL NOT 自己关闭终止保护。

#### Scenario: 部署基础栈
- **WHEN** 基础设施部署完成而基础栈还没开终止保护
- **THEN** 脚本 SHALL 开启它

#### Scenario: 开着终止保护时销毁
- **WHEN** 基础栈开着终止保护时运行销毁脚本
- **THEN** 脚本 SHALL 以非零状态退出，应用栈、数据库删除保护、日志桶和密钥 SHALL 不变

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
