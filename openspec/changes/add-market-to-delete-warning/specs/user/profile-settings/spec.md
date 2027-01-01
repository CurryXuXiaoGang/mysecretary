## MODIFIED Requirements

### Requirement: 注销在登录服务发起、秘书清除数据
注销 SHALL 由网页和 App 向登录服务发起，发起前 MUST 通过确认框二次确认（写明「此操作不可逆」、会清除的数据、订单匿名保留；其中 SHALL 写明博客上的点赞、收藏和评论也会删除，博客作者的文章和图片也会全部删除，想保留文章要先在博客退出写作；还 SHALL 写明上架到插件市场的插件也会停用，已经装了的人不能再使用），注销请求 SHALL 用刷新令牌认证，访问令牌 SHALL NOT 能注销账号。成功后 SHALL 清除本机登录信息并回到登录；秘书数据由随后的通知清除。秘书 SHALL NOT 再提供 `DELETE /users/me`。秘书收到注销通知后（见 `auth/account-events`）SHALL 在一个事务里：把资料状态置为已注销；清除聊天消息、任务、任务撤销历史、日历同步回执、批量排期日志、配额使用日志、反馈记录、插件安装记录与插件数据、第三方账号连接，以及资料上的昵称、秘书名字、头像和习惯文本；保留充值订单、点数流水和余额。测试账户 SHALL NOT 能被注销。

#### Scenario: 确认框写明插件市场
- **WHEN** 用户打开注销确认框
- **THEN** 博客作者那句之后、「此操作不可逆」之前 SHALL 是"您上架到插件市场的插件也会停用，已经装了的人不能再使用。"（英文界面为 "Plugins you listed in the plugin market will stop working too, and people who installed them can no longer use them."）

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

#### Scenario: 确认框提示博客内容
- **WHEN** 用户在 App 或网页打开注销确认框
- **THEN** SHALL 写明博客的点赞、收藏和评论会删除，作者的文章和图片也会删除，并说明想保留文章要先在博客退出写作

#### Scenario: 小屏大字号
- **WHEN** 用户在小屏手机上用放大的系统字号打开注销确认框
- **THEN** 提示 SHALL 能滚动看全，取消和确认按钮 SHALL 仍可点
