# auth/local-profile Specification

## Purpose
规定账号在登录服务里建好之后，秘书这边什么时候、怎样给这个人建自己的资料和点数账户，以及第一次进入要做什么。

## Requirements

### Requirement: 第一次访问时建秘书资料
收到有效访问令牌、而秘书库里还没有令牌里那个用户编号的资料时，系统 SHALL 先建资料再处理请求：编号等于令牌里的用户编号；昵称取令牌里的昵称，没有则为空；语言取本次请求的语言；时区和作息用默认值。建资料 SHALL 与新用户赠点在同一个事务里完成，同一个人的并发首次请求 SHALL 只建一份资料、只赠一次点。已经存在的资料 SHALL NOT 被令牌里的值覆盖。

#### Scenario: 新账号第一次打开秘书
- **WHEN** 在 curryxu.com 刚注册的用户第一次请求 `GET /users/me`
- **THEN** 系统 SHALL 返回 200，`id` 等于令牌里的用户编号，点数余额为新用户赠送数

#### Scenario: 账号没有昵称
- **WHEN** 访问令牌里没有 `nickname` 的账号第一次访问
- **THEN** 系统 SHALL 照常建资料，昵称为空

#### Scenario: 首次打开时多个请求同时到达
- **WHEN** 一个新账号的多个请求同时到达
- **THEN** 库里 SHALL 只有一份资料和一次赠点

#### Scenario: 改过昵称后
- **WHEN** 用户在秘书里改了昵称，之后带着含旧昵称的令牌访问
- **THEN** 秘书里的昵称 SHALL 保持改过的值

#### Scenario: 从没进过秘书的账号
- **WHEN** 一个账号只用过博客
- **THEN** 秘书库 SHALL NOT 有它的资料，夜间排期 SHALL NOT 处理它

### Requirement: 第一次进入先做基础设置
资料里还没有记过基础设置完成时，`GET /users/me` SHALL 返回 `needsOnboarding` 为 true，网页和 App SHALL 先显示基础设置页；设置保存成功后 SHALL 记为完成，之后 SHALL NOT 再显示。本变更上线前已有的账号 SHALL 视为已完成。

#### Scenario: 新账号
- **WHEN** 新账号第一次在网页或 App 进入秘书
- **THEN** SHALL 先显示基础设置页，完成后进入主页

#### Scenario: 老账号
- **WHEN** 本变更上线前就有的账号重新登录
- **THEN** SHALL 直接进入主页

### Requirement: 秘书库不保存登录身份数据
秘书库 SHALL NOT 保存邮箱、密码摘要、登录失败计数和锁定时间、第三方登录编号、协议同意记录、验证码和协议文本。用户编号 SHALL 只来自访问令牌，数据库 SHALL NOT 自动分配。删除这些旧数据的迁移 SHALL 可以重复执行，且 SHALL NOT 改动秘书资料和用户的其他数据。

#### Scenario: 迁移后检查表结构
- **WHEN** 在切换过的秘书库上执行迁移
- **THEN** `users` 表 SHALL 没有上述字段和编号默认值，库里 SHALL 没有验证码表和协议表，已有资料的其余字段 SHALL 不变

#### Scenario: 重复执行迁移
- **WHEN** 同一个迁移再执行一次
- **THEN** SHALL 成功且不改变任何数据

#### Scenario: 不带编号插入资料
- **WHEN** 向 `users` 插入一行而不给编号
- **THEN** 数据库 SHALL 拒绝
