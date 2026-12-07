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

申请生产邮件发送权限的步骤和初始化数据库的步骤 SHALL 各自包含使重复执行安全的检查。处于待审、已批准或已拒绝状态的邮件访问申请 SHALL NOT 被再次提交，且其当前状态 SHALL 被打印出来。数据库 SHALL 仅在应用的表不存在时才被初始化。

#### Scenario: 邮件访问已申请

WHEN 部署脚本执行时，生产访问申请已处于待审状态
THEN SHALL NOT 提交新的申请，且脚本 SHALL 打印该申请处于待审状态。

#### Scenario: 以正确信息提交申请

WHEN 生产访问申请首次提交
THEN 其 SHALL 是一个事务性邮件申请，将 `https://github.com/CurryXuXiaoGang` 列为网站地址，并将使用场景描述为仅在用户主动请求时发送的单一用途验证码邮件。

#### Scenario: 数据库已初始化

WHEN 数据库初始化步骤对已有应用表的数据库执行
THEN 其 SHALL 不做任何变更，且 SHALL 表明初始化已跳过。

### Requirement: 密钥从仓库外部提供

运维人员的私有密钥（如模型提供商 API 密钥）SHALL 从一个被 git 排除的本地文件中读取。如果该文件已被 git 跟踪或缺少必要条目，脚本 SHALL 拒绝运行，且仅在密钥值与已存储的值不同时才上传。

#### Scenario: 密钥文件已被 git 跟踪

WHEN 密钥文件已被 git 跟踪
THEN 脚本 SHALL 以非零状态退出，且不上传任何内容。

#### Scenario: 缺少条目

WHEN 密钥文件缺少模型提供商 API 密钥
THEN 脚本 SHALL 以非零状态退出，并指出缺失的条目名称。

### Requirement: 管理工具

脚本 SHALL 包含一个列出已注册用户的工具和一个对生产数据库执行指定 SQL 文件的工具。两者 SHALL 在运维人员的机器无法直接网络访问数据库的情况下正常工作，且 SHALL 在本地打印结果。用户列表 SHALL 显示每个账户的邮箱、状态和创建时间，且 SHALL NOT 显示密码哈希。

#### Scenario: 列出用户

WHEN 运维人员运行用户列表工具
THEN 其 SHALL 每行打印一个已注册用户，包含邮箱、状态和创建时间，且不含密码哈希。

#### Scenario: 执行 SQL 文件

WHEN 运维人员以某个文件运行 SQL 工具
THEN 语句 SHALL 对生产数据库执行，且输出或错误信息 SHALL 在本地打印。

### Requirement: 受保护的销毁操作

销毁脚本 SHALL 要求运维人员输入项目名称以确认。其 SHALL 在删除数据库前对其进行最终快照，SHALL 仅删除由这些脚本创建的资源，且 SHALL 保留已注册的域名及其托管区域不受影响。

#### Scenario: 未给出确认

WHEN 运维人员运行销毁脚本但未输入项目名称
THEN SHALL 不删除任何内容。

#### Scenario: 已确认销毁

WHEN 运维人员确认
THEN 在数据库被删除前，SHALL 存在一个最终数据库快照，且 `curryxu.com` 及其托管区域 SHALL 在之后仍然存在。

### Requirement: 清晰的结果摘要

在成功运行结束时，脚本 SHALL 打印公共 URL、每个 stack 的状态、邮件访问申请状态，以及如果仍有待完成的手动步骤，则打印下一步操作说明。

#### Scenario: 成功运行

WHEN 部署完成
THEN 输出 SHALL 包含 URL `https://mysecretary.curryxu.com` 和当前邮件访问申请状态。
