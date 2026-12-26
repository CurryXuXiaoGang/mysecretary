## ADDED Requirements

### Requirement: 注销在登录服务发起、秘书清除数据
注销 SHALL 由网页和 App 向登录服务发起，发起前 MUST 通过确认框二次确认（写明「此操作不可逆」、会清除的数据、订单匿名保留），注销请求 SHALL 用刷新令牌认证，访问令牌 SHALL NOT 能注销账号。成功后 SHALL 清除本机登录信息并回到登录；秘书数据由随后的通知清除。秘书 SHALL NOT 再提供 `DELETE /users/me`。秘书收到注销通知后（见 `auth/account-events`）SHALL 在一个事务里：把资料状态置为已注销；清除聊天消息、任务、任务撤销历史、日历同步回执、批量排期日志、配额使用日志、反馈记录、插件安装记录与插件数据、第三方账号连接，以及资料上的昵称、秘书名字、头像和习惯文本；保留充值订单、点数流水和余额。测试账户 SHALL NOT 能被注销。

#### Scenario: 用户确认注销
- **WHEN** 用户在确认框确认
- **THEN** 客户端 SHALL 调用登录服务的注销接口，成功后回到登录

#### Scenario: 用户取消
- **WHEN** 用户取消
- **THEN** SHALL NOT 发任何请求

#### Scenario: 数据被清除、交易保留
- **WHEN** 秘书处理完一个有任务、聊天和订单的用户的注销通知
- **THEN** 任务和聊天 SHALL 不存在，订单和点数流水 SHALL 保留

#### Scenario: 不影响别人
- **WHEN** 用户 A 注销
- **THEN** 用户 B 的数据 SHALL 不变

#### Scenario: 注销发起失败
- **WHEN** 登录服务返回错误
- **THEN** 客户端 SHALL 提示失败并保持登录

#### Scenario: 测试账户
- **WHEN** 测试模式下打开设置页
- **THEN** SHALL NOT 提供注销入口

#### Scenario: 反馈记录
- **WHEN** 注销用户提交过反馈
- **THEN** 反馈记录 SHALL 被清除，已开出的 Issue 保持原样

#### Scenario: 清除失败整体回滚
- **WHEN** 清除中任一步失败
- **THEN** 账号状态和数据 SHALL 保持原样

#### Scenario: 注销后旧令牌
- **WHEN** 注销通知处理完后旧令牌访问
- **THEN** 系统 SHALL 返回 401

## MODIFIED Requirements

### Requirement: 头像选择跨设备同步
账号 SHALL 记录选中的秘书头像和用户头像（预置头像的编号）。`GET /users/me` 和切换测试账户的响应 SHALL 带 `assistantAvatar` 和 `userAvatar`，没选过为 `null`；`PATCH /users/me/settings` SHALL 接受这两个字段，不是预置编号时返回 HTTP 400 且不修改任何字段。App 在登录、启动和回到前台时，网页在打开和标签页重新可见时，SHALL 取账号上的选择。上传失败时手机 SHALL 保留本机选择并在下次同步时重试。账号上没有记录而手机本机有升级前的选择时，App SHALL 把它上传一次；测试账户 SHALL NOT 接收这种上传。

#### Scenario: 手机改，电脑同步
- **WHEN** 用户在手机上换了秘书头像，之后打开网页
- **THEN** 网页 SHALL 显示新头像

#### Scenario: 电脑改，手机同步
- **WHEN** 用户在网页上换了自己的头像，之后手机 App 回到前台
- **THEN** App SHALL 显示新头像

#### Scenario: 升级前选过头像
- **WHEN** 手机上早已选过头像、账号上没有记录，用户升级 App 后打开
- **THEN** 账号 SHALL 记下手机上的选择，网页随后显示它

#### Scenario: 断网时更换
- **WHEN** 手机断网时换头像，之后恢复联网并回到前台
- **THEN** 账号 SHALL 记下这个选择，SHALL NOT 被账号上的旧值覆盖

#### Scenario: 测试账户不串头像
- **WHEN** 从自己的账户切到测试账户
- **THEN** SHALL 显示测试账户自己的头像（没选过为默认），测试账户 SHALL NOT 被写入我的选择

#### Scenario: 不认识的编号
- **WHEN** 请求把 `userAvatar` 设为 `abc`
- **THEN** 系统 SHALL 返回 HTTP 400

### Requirement: 获取当前用户信息
`GET /users/me` SHALL 返回已认证用户的以下字段：`id`、`nickname`、`avatarUrl`、`timezone`、`language`、`assistantName`、`voiceReplyEnabled`、`nightSummaryTime`、`morningGreetingTime`、`sleepStartTime`、`sleepEndTime`、`workStartTime`、`workEndTime`、`createdAt`、`needsOnboarding`。`assistantName` SHALL 始终是当前生效的秘书名字；`nickname` 没有时为 `null`；`createdAt` 是秘书资料的创建时间。响应 SHALL NOT 包含邮箱、密码摘要、`termsVersion`、`status` 等字段。

#### Scenario: 获取资料成功
- **WHEN** 已登录用户调用 `GET /users/me`
- **THEN** 系统 SHALL 返回 200 和上述字段

#### Scenario: 老账号的语言字段
- **WHEN** 语言功能上线前就存在的账号调用
- **THEN** `language` SHALL 为 `zh`

#### Scenario: 老账号的昵称为空
- **WHEN** 当年昵称被清空、之后没设过的账号调用
- **THEN** `nickname` SHALL 为 `null`

#### Scenario: 注册时填写的昵称
- **WHEN** 在 curryxu.com 注册时填了昵称「小明」的账号第一次调用
- **THEN** `nickname` SHALL 为「小明」

## REMOVED Requirements

### Requirement: 账户注销
**Reason**: 账号移到独立登录服务后，本条里与本站注册、登录和令牌有关的场景不再成立。
**Migration**: 由本文件新增的「注销在登录服务发起、秘书清除数据」取代。

