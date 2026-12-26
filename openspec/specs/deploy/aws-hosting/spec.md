## Purpose

定义后端在 AWS 上部署后必须满足的行为要求：在专属域名上提供可访问的安全 HTTPS 端点、隔离的数据库、不将密钥暴露于制品之外、真实的邮件投递，以及新版本的安全上线流程。

## Requirements

### Requirement: 项目域名上的 HTTPS 端点

部署后的后端 SHALL 在 `https://mysecretary.curryxu.com` 可访问，且证书须由公众信任的机构签发并仅对该域名有效。对同一域名的 HTTP 请求 SHALL 被重定向到 HTTPS。

#### Scenario: HTTPS 请求成功

WHEN 客户端请求 `https://mysecretary.curryxu.com/health`
THEN TLS 握手 SHALL 以该域名的受信证书成功完成，且响应 SHALL 为 HTTP 200。

#### Scenario: HTTP 被重定向

WHEN 客户端请求 `http://mysecretary.curryxu.com/health`
THEN 响应 SHALL 是跳转到同一路径的 HTTPS 链接，且 SHALL NOT 以明文 HTTP 返回应用的响应。

### Requirement: 流式聊天回复能穿越负载均衡器

流式聊天回复 SHALL 通过公共端点以增量方式下发，且在服务器仍在发送数据或心跳包期间 SHALL NOT 被截断。

#### Scenario: 长时流式回复

WHEN 聊天回复的流式传输持续超过两分钟，且期间有周期性心跳包
THEN 连接 SHALL 保持打开直至回复结束，且客户端 SHALL 接收到最终的 `done` 事件。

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

### Requirement: 配置在容器启动时组装

容器 SHALL 在启动时从密钥存储和非敏感配置中构建 `config.yaml`，且不改变应用加载配置的方式。如果缺少必要配置项，容器 SHALL 以报错信息退出并指出缺失的配置项，且 SHALL NOT 报告为健康状态。在生产计费模式下，支付配置项（应用 ID、应用私钥、Alipay 公钥、卖家 ID、通知 URL）均为必要配置项。

#### Scenario: 缺少必要配置项

WHEN 新任务在未配置模型提供商 API 密钥的情况下启动
THEN 该任务 SHALL 以包含该配置项名称的错误信息退出，且之前正在运行的版本 SHALL 继续提供服务。

#### Scenario: 缺少支付配置项

WHEN 新任务在生产计费模式下缺少某个支付配置项时启动
THEN 该任务 SHALL 以包含该配置项名称的错误信息退出，且不打印任何密钥值，之前正在运行的版本 SHALL 继续提供服务。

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

### Requirement: 安全上线与自动回滚

新版本 SHALL 仅在新任务通过健康检查后才替换正在运行的版本。如果新任务未能进入健康状态，部署 SHALL 自动回滚到上一版本，且上一版本 SHALL 在整个过程中持续提供服务。

#### Scenario: 有问题的发布

WHEN 部署了一个任务始终无法进入健康状态的版本
THEN 服务 SHALL 在不中断的情况下恢复到上一个任务定义，且部署 SHALL 被报告为失败。

### Requirement: 单一运行任务

在非部署期间，SHALL 有且仅有一个后端任务在运行，以确保定时任务（如夜间批处理）只执行一次。

#### Scenario: 稳定状态

WHEN 没有部署正在进行
THEN 服务 SHALL 有且仅有一个运行中的任务。

### Requirement: 运维安全措施

应用日志 SHALL 保留 14 天。数据库 SHALL 启用 7 天自动备份并开启删除保护。SHALL 配置月度费用预算告警，以邮件方式通知账户所有者。

#### Scenario: 日志保留期

WHEN 检查日志组的保留配置
THEN 其 SHALL 为 14 天。

#### Scenario: 数据库保护

WHEN 检查数据库实例的配置
THEN 备份 SHALL 保留 7 天，且删除保护 SHALL 已启用。

#### Scenario: 预算告警

WHEN 预测月度费用超过已配置的阈值
THEN 账户所有者 SHALL 收到邮件通知。

### Requirement: 联网搜索密钥是可选配置

联网搜索服务的密钥（配置项 `tavily.api_key`）SHALL 是云端配置里的可选项，与其他个人配置一起放在 Secrets Manager 的同一份配置 YAML 中。容器启动时，该密钥 SHALL 原样进入生成的 `config.yaml`，SHALL NOT 被强制覆盖；它缺失或还是占位符时，容器 SHALL 正常启动，SHALL NOT 把它报告为缺失的必要配置项，只是不提供联网搜索（见 `chat/web-search`）。

#### Scenario: 配置了联网搜索密钥

- **WHEN** 云端配置 YAML 里填写了 `tavily.api_key`，新任务启动
- **THEN** 生成的 `config.yaml` SHALL 包含该密钥，任务 SHALL 正常启动，聊天 SHALL 提供联网搜索工具

#### Scenario: 没有配置联网搜索密钥

- **WHEN** 云端配置 YAML 里没有 `tavily` 配置段，新任务启动
- **THEN** 任务 SHALL 正常启动并通过健康检查，SHALL NOT 报缺少配置项，聊天 SHALL 不提供联网搜索工具

### Requirement: 后端不早于负载均衡器关闭空闲连接

后端 HTTP 服务保持空闲 keep-alive 连接的时间 SHALL 长于负载均衡器的空闲超时，使空闲连接先由负载均衡器关闭。语音 WebSocket 连接和流式聊天回复 SHALL NOT 因这项超时被关闭。

#### Scenario: 空闲连接被复用

- **WHEN** 一条到后端的连接完成一次请求后空闲超过 5 秒、但不到负载均衡器的空闲超时，随后又发来请求
- **THEN** 后端 SHALL 在同一条连接上正常应答

#### Scenario: 长连接不受影响

- **WHEN** 一条语音 WebSocket 连接或一个进行中的流式回复持续时间超过 keep-alive 超时
- **THEN** 连接 SHALL 保持打开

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

### Requirement: 共用资源删不掉
别的站依赖的资源（数据库及其子网组、安全组和三个库账号密钥中别站用到的部分，负载均衡及其安全组、监听器、访问日志桶，集群，发信身份和它的 DNS 记录，告警主题）SHALL 在从模板移除、被替换或所在的栈被删除时保留；基础栈 SHALL 开启终止保护，负载均衡 SHALL 开启删除保护。

#### Scenario: 删除基础栈
- **WHEN** 有人对基础栈发起删除
- **THEN** 删除 SHALL 被拒绝，资源 SHALL 不变

#### Scenario: 删除负载均衡
- **WHEN** 有人直接删除负载均衡
- **THEN** 删除 SHALL 被拒绝
