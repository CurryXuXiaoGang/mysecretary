## MODIFIED Requirements

### Requirement: 网络隔离
数据库 SHALL NOT 可从公共互联网访问，且 SHALL 仅接受来自本项目三个服务（登录、秘书、博客）任务的连接。后端任务 SHALL 仅接受来自负载均衡器的入站流量。

#### Scenario: 从互联网访问数据库
- **WHEN** 公网客户端尝试连接数据库
- **THEN** 连接 SHALL 失败

#### Scenario: 任务绕过负载均衡器
- **WHEN** 公网客户端直接连任务的应用端口
- **THEN** 连接 SHALL 失败

### Requirement: 密钥不出现在镜像、模板和代码仓库中
API 密钥、数据库密码和支付应用私钥 SHALL 仅存储在 Secrets Manager，SHALL NOT 出现在镜像、模板、模板参数、命令行参数或任何被 git 跟踪的文件中。秘书 SHALL NOT 持有令牌签名私钥。

#### Scenario: 镜像内容
- **WHEN** 检查已构建的镜像
- **THEN** SHALL NOT 包含含密钥的文件

#### Scenario: 代码仓库内容
- **WHEN** 在仓库和模板里搜索上述密钥
- **THEN** SHALL 找不到匹配

#### Scenario: 秘书任务的权限
- **WHEN** 检查秘书常驻服务任务能读的密钥
- **THEN** SHALL 只有自己的数据库账号和应用配置，SHALL NOT 有数据库主账号、别的库账号或签名私钥

### Requirement: 云端运行时配置
部署后的后端 SHALL 以禁用表结构自动同步、生产计费模式、DeepSeek 作为模型提供商、进程时区 `Asia/Shanghai` 运行。

#### Scenario: schema 永不自动修改
- **WHEN** 实体变更后对生产库启动
- **THEN** SHALL NOT 自动增删改任何表或列

#### Scenario: 立即充值点数
- **WHEN** 支付提供商确认一笔 10 元订单
- **THEN** 余额 SHALL 在应答前增加 1000 点

#### Scenario: 未付款订单不授予点数
- **WHEN** 订单未付款
- **THEN** 余额 SHALL 不变

#### Scenario: 数据库时间戳与北京时间一致
- **WHEN** 插入一行且时间列默认取数据库当前时间
- **THEN** 存储值 SHALL 为北京时间

#### Scenario: 定时任务使用北京时间
- **WHEN** 夜间任务定在 02:00
- **THEN** SHALL 在 Asia/Shanghai 的 02:00 运行

## ADDED Requirements

### Requirement: 一个实例三个库，账号互相隔离
同一数据库实例 SHALL 分 `curryxu`、`mysecretary`、`blog` 三个库，每个库有自己的应用账号。每个应用账号 SHALL 只能连接自己的库，应用 SHALL NOT 用数据库主账号运行。库与库之间 SHALL NOT 有外键或跨库查询。

每个应用账号只能连接自己库的限制在切换完成后生效；切换前分两步建库，第一步 SHALL NOT 改动秘书库。

#### Scenario: 新库的账号能建表
- **WHEN** 建库第一步完成后，用 `curryxu_app` 连 `curryxu` 库、用 `blog_app` 连 `blog` 库建表
- **THEN** 两者 SHALL 都成功

#### Scenario: 早期建库不影响秘书
- **WHEN** 执行第一步建 `curryxu`、`blog` 库
- **THEN** 秘书库的表、属主和连接权限 SHALL 不变

#### Scenario: 切换后回退旧镜像
- **WHEN** 改完表属主后，在收尾清理之前回退到用主账号连接的旧版本
- **THEN** 旧版本 SHALL 仍能读写秘书的表

#### Scenario: 秘书账号连别的库
- **WHEN** 用秘书的应用账号连接 `curryxu` 或 `blog` 库
- **THEN** 连接 SHALL 被拒绝

#### Scenario: 秘书照常改表
- **WHEN** 流水线用秘书的账号执行一份迁移
- **THEN** 迁移 SHALL 成功

## REMOVED Requirements

### Requirement: 通过 SES 实现真实邮件投递
**Reason**: 秘书不再发验证码邮件。
**Migration**: 由登录服务发送；发信域名的 DKIM、DMARC 记录和发信身份仍由秘书的基础栈维护。
