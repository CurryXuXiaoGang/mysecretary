## MODIFIED Requirements

### Requirement: 账户注销

`DELETE /users/me` SHALL 在同一个数据库事务内完成以下全部动作，要么全部成功，要么全部不生效：(1) 将当前用户的 `status` 置为 `2`（已注销）；(2) 清除该用户的个人数据：聊天消息、任务、任务撤销历史、日历同步回执、批量排期日志、配额使用日志、用户提交的反馈记录、该邮箱的验证码记录，以及账号上的邮箱、密码摘要、昵称、头像、习惯文本和旧的微信标识；(3) 保留充值订单、点数流水和点数余额，用于退款、开票和法律要求的交易记录保存。成功时 SHALL 返回 HTTP 200，响应体为 `{ success: true, message: '账户已注销，个人数据已清除' }`。注销后该账号已签发的令牌 SHALL 立即失效，且 SHALL NOT 能再登录；该邮箱 SHALL 被释放，可以重新注册为全新的账号。客户端在收到成功响应后 SHALL 清除本地所有 token 并跳转至登录页；注销前客户端 MUST 通过确认对话框（含文字"此操作不可逆"，并说明数据会被清除、订单记录会匿名保留）让用户二次确认。测试账户（见 `auth/test-account`）SHALL NOT 能被注销：它调用该接口时，系统 SHALL 返回 HTTP 403，账号状态和数据 SHALL 保持原样；它的数据只能按 `user/test-account-reset` 清空。

#### Scenario: 用户确认注销

- **WHEN** 用户在确认对话框中点击"确认注销"
- **THEN** 系统 SHALL 调用 `DELETE /users/me`，服务端将 `status` 置为 `2` 并清除个人数据，客户端清除 token 并跳转至登录页

#### Scenario: 用户取消注销

- **WHEN** 用户在确认对话框中点击"取消"
- **THEN** 系统 SHALL 不发送任何请求，账户保持正常状态

#### Scenario: 注销后个人数据被清除

- **WHEN** 一个有聊天消息、任务、任务撤销历史、日历回执、批量日志、配额日志、习惯文本和未使用验证码的用户注销
- **THEN** 这些数据 SHALL 全部不存在，该用户行上的邮箱、密码摘要、昵称、头像、习惯文本和微信标识 SHALL 为空，`status` SHALL 为 `2`

#### Scenario: 注销后反馈记录被清除

- **WHEN** 一个提交过反馈（含尚未同步成 GitHub Issue 的）的用户注销
- **THEN** 该用户的反馈记录 SHALL 全部不存在，已经开出的 GitHub Issue SHALL 保持原样

#### Scenario: 只清除当前用户自己的数据

- **WHEN** 用户 A 注销，而用户 B 也有聊天消息、任务、任务撤销历史和订单
- **THEN** 用户 B 的所有数据 SHALL 保持不变

#### Scenario: 交易记录保留

- **WHEN** 一个有充值订单、点数流水和点数余额的用户注销
- **THEN** 这些订单、流水和余额 SHALL 原样保留，且已无法通过邮箱等信息关联到具体的人

#### Scenario: 注销后邮箱可以重新注册

- **WHEN** 用户注销后，有人用同一个邮箱注册
- **THEN** 系统 SHALL 创建一个全新的账号，新账号 SHALL NOT 看到旧账号的任何数据

#### Scenario: 注销账户后尝试登录

- **WHEN** 已注销账户（`status=2`）的用户尝试用原邮箱和密码登录
- **THEN** 系统 SHALL 返回 HTTP 401（登录被拒绝），且该账号所有已有令牌立即失效

#### Scenario: 清除失败时整体回滚

- **WHEN** 清除过程中任何一步失败
- **THEN** 账号状态和所有数据 SHALL 保持注销前的样子，系统 SHALL 返回错误，用户可以重试

#### Scenario: 测试账户不能注销

- **WHEN** 测试账户的令牌调用 `DELETE /users/me`
- **THEN** 系统 SHALL 返回 HTTP 403，测试账户的 `status` SHALL 仍为 `1`，它的数据 SHALL 不被清除
