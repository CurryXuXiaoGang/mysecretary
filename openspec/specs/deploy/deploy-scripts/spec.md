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

重复执行基础设施部署 SHALL 收敛到相同的结果。当所有资源已与模板一致时，SHALL 不做任何更改并以状态 0 退出。当之前的某次执行中途失败时，下次执行 SHALL 仅创建缺失的资源。处于创建失败状态的 stack SHALL 在重新创建前被检测到并清理。

#### Scenario: 第二次运行无变更

WHEN 基础设施部署在未做任何编辑的情况下连续执行两次
THEN 第二次执行 SHALL 报告没有需要更改的内容，并以状态 0 退出。

#### Scenario: 首次运行失败后恢复

WHEN 第一次部署失败并将 stack 遗留在回滚创建状态
THEN 下次执行 SHALL 删除该 stack，重新创建，并在问题已修复的情况下成功完成。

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

销毁脚本 SHALL 在删除基础栈之前先删除运维栈，因为运维栈使用了基础栈提供的告警主题，不先删会让基础栈的删除失败。销毁脚本 SHALL 同时删除 GitHub 令牌所在的密钥。运维栈不存在时 SHALL 跳过这一步，SHALL NOT 报错。收件箱仓库中已有的 Issue SHALL NOT 被删除。

#### Scenario: 运维栈存在时销毁

- **WHEN** 运维人员确认销毁，且运维栈存在
- **THEN** 运维栈 SHALL 先于基础栈被删除，基础栈 SHALL 删除成功，收件箱仓库里的 Issue SHALL 保持不变。

#### Scenario: 运维栈不存在时销毁

- **WHEN** 运维人员确认销毁，而运维栈从未创建
- **THEN** 销毁 SHALL 照常完成，且 SHALL NOT 因为找不到运维栈而失败。

### Requirement: 秘书的数据库管理工具
脚本 SHALL 包含对秘书生产库执行指定 SQL 文件的工具，在运维机器无法直连数据库时也能用，结果打印在本地。秘书 SHALL NOT 再提供列出注册用户邮箱的工具（账号在登录服务）。

#### Scenario: 执行 SQL 文件
- **WHEN** 运维人员用 SQL 工具运行某文件
- **THEN** 语句 SHALL 在秘书库执行，输出或错误打印在本地

### Requirement: 基础栈部署不毁掉别站的东西

基础栈部署 SHALL NOT 删除 `curryxu/db`、`blog/db` 密钥。需要新建基础栈而这两个密钥处于删除等待期时，SHALL 以非零状态退出并说明要由主人处理。需要清理创建失败的基础栈而别站的栈还在时，SHALL 以非零状态退出，且 SHALL NOT 删除栈或关闭数据库删除保护。

#### Scenario: 别站密钥在删除等待期

- **WHEN** 基础栈不存在、`curryxu/db` 处于删除等待期时运行基础设施部署
- **THEN** 脚本 SHALL 以非零状态退出并指出该密钥，且 SHALL NOT 删除它。

#### Scenario: 基础栈创建失败而别站还在

- **WHEN** 基础栈处于创建失败状态且账号里有别站的栈
- **THEN** 脚本 SHALL 以非零状态退出，且 SHALL NOT 删除栈或关闭删除保护。

### Requirement: 基础栈保持终止保护
基础设施部署成功后 SHALL 保证基础栈开着终止保护；开不了时 SHALL 明确告警并说明要用有权限的身份开。销毁脚本发现基础栈开着终止保护时，SHALL 以非零状态退出、说明原因，且 SHALL NOT 删除或修改任何资源，SHALL NOT 自己关闭终止保护。

#### Scenario: 部署基础栈
- **WHEN** 基础设施部署完成而基础栈还没开终止保护
- **THEN** 脚本 SHALL 开启它

#### Scenario: 开着终止保护时销毁
- **WHEN** 基础栈开着终止保护时运行销毁脚本
- **THEN** 脚本 SHALL 以非零状态退出，应用栈、数据库删除保护、日志桶和密钥 SHALL 不变
