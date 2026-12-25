## ADDED Requirements

### Requirement: 秘书的数据库管理工具
脚本 SHALL 包含对秘书生产库执行指定 SQL 文件的工具，在运维机器无法直连数据库时也能用，结果打印在本地。秘书 SHALL NOT 再提供列出注册用户邮箱的工具（账号在登录服务）。

#### Scenario: 执行 SQL 文件
- **WHEN** 运维人员用 SQL 工具运行某文件
- **THEN** 语句 SHALL 在秘书库执行，输出或错误打印在本地

## MODIFIED Requirements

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

## REMOVED Requirements

### Requirement: 管理工具
**Reason**: 账号不在秘书库里，列出注册用户的工具没有数据可列。
**Migration**: 由本文件新增的「秘书的数据库管理工具」取代。

