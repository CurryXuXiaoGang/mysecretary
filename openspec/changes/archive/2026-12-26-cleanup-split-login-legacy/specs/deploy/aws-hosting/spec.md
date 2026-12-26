## MODIFIED Requirements

### Requirement: 一个实例三个库，账号互相隔离
同一数据库实例 SHALL 分 `curryxu`、`mysecretary`、`blog` 三个库，每个库有自己的应用账号。每个应用账号 SHALL 只能连接自己的库，应用 SHALL NOT 用数据库主账号运行。库与库之间 SHALL NOT 有外键或跨库查询。

建库分两步，第一步 SHALL NOT 改动秘书库。建库完成后，数据库主账号 SHALL NOT 继承或切换使用任何应用账号的权限；能读主账号密钥或多个库密钥的任务定义 SHALL 只在执行建库或收尾时存在，做完 SHALL 删除。

#### Scenario: 新库的账号能建表
- **WHEN** 建库第一步完成后，用 `curryxu_app` 连 `curryxu` 库、用 `blog_app` 连 `blog` 库建表
- **THEN** 两者 SHALL 都成功

#### Scenario: 早期建库不影响秘书
- **WHEN** 执行第一步建 `curryxu`、`blog` 库
- **THEN** 秘书库的表、属主和连接权限 SHALL 不变

#### Scenario: 切换后回退旧镜像
- **WHEN** 收尾清理之后回退到用主账号连接的旧版本
- **THEN** 旧版本 SHALL NOT 能读写秘书的表，回退只支持用应用账号连接的版本

#### Scenario: 收尾后的主账号
- **WHEN** 建库完成并执行过收尾命令后，检查主账号对三个应用账号的权限
- **THEN** 主账号 SHALL 既不继承、也不能切换到任何一个应用账号

#### Scenario: 收尾命令重复执行
- **WHEN** 收尾命令再执行一次
- **THEN** SHALL 成功，应用账号 SHALL 照常读写自己的库

#### Scenario: 收尾后检查高权限任务
- **WHEN** 收尾完成后检查账号里的任务定义
- **THEN** SHALL 没有能读数据库主账号密钥的秘书任务定义

#### Scenario: 秘书账号连别的库
- **WHEN** 用秘书的应用账号连接 `curryxu` 或 `blog` 库
- **THEN** 连接 SHALL 被拒绝

#### Scenario: 秘书照常改表
- **WHEN** 流水线用秘书的账号执行一份迁移
- **THEN** 迁移 SHALL 成功

## ADDED Requirements

### Requirement: 共用资源删不掉
别的站依赖的资源（数据库及其子网组、安全组和三个库账号密钥中别站用到的部分，负载均衡及其安全组、监听器、访问日志桶，集群，发信身份和它的 DNS 记录，告警主题）SHALL 在从模板移除、被替换或所在的栈被删除时保留；基础栈 SHALL 开启终止保护，负载均衡 SHALL 开启删除保护。

#### Scenario: 删除基础栈
- **WHEN** 有人对基础栈发起删除
- **THEN** 删除 SHALL 被拒绝，资源 SHALL 不变

#### Scenario: 删除负载均衡
- **WHEN** 有人直接删除负载均衡
- **THEN** 删除 SHALL 被拒绝
