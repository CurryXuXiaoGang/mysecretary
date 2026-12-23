## Purpose

定义测试账户的数据怎样清空：清掉什么、留下什么、恢复成什么，以及三种触发方式（每天定时、聊天里说、「我的」页按钮）。「数据只保留一天」按整号清空实现，不做逐行过期，避免月、周计划比日任务先消失。

## ADDED Requirements

### Requirement: 清空把内容清掉，把资料和点数恢复成初始值

清空 SHALL 在同一个数据库事务里完成，要么全部生效要么都不生效，且 SHALL 只作用于测试账户。清空 SHALL 删除该账户的聊天消息、任务、任务撤销历史、日历同步回执、夜间排期日志、配额使用日志、用户反馈记录、插件安装记录、每日AI新闻缓存、插件授权的中间状态。清空 SHALL 保留：账户本身（编号、`is_test`、`status`）、已连接的第三方账号及飞书笔记表的位置、充值订单、点数流水。清空 SHALL 把资料恢复成初始值：昵称为「测试账户」；秘书名字、头像、习惯文本清空；问候时间、作息时段、语音朗读开关回到新账户的默认值；时区、语言和协议同意记录 SHALL NOT 改动。

#### Scenario: 内容被清空

- **WHEN** 测试账户里有聊天消息、任务、撤销历史、反馈记录和已安装的插件，触发清空
- **THEN** 这些数据 SHALL 全部不存在

#### Scenario: 资料恢复成初始值

- **WHEN** 测试账户改过昵称、秘书名字、习惯文本和作息时间，触发清空
- **THEN** 昵称 SHALL 为「测试账户」，秘书名字、头像、习惯文本 SHALL 为空，作息和问候时间 SHALL 是新账户的默认值，时区和语言 SHALL 保持不变

#### Scenario: 飞书连接和笔记表位置保留

- **WHEN** 测试账户已连接飞书并有笔记表位置，触发清空
- **THEN** 连接状态和笔记表位置 SHALL 原样保留，SHALL NOT 调用飞书删除任何内容，也 SHALL NOT 撤销授权

#### Scenario: 订单和点数流水保留

- **WHEN** 测试账户有充值订单和点数流水，触发清空
- **THEN** 这些订单和流水 SHALL 原样保留（清空新增的那一条流水除外，见下一条要求）

#### Scenario: 不影响其他账户

- **WHEN** 其他用户也有聊天消息、任务和订单，触发测试账户清空
- **THEN** 其他用户的所有数据 SHALL 保持不变

#### Scenario: 清除失败时整体回滚

- **WHEN** 清空过程中任何一步失败
- **THEN** 测试账户的所有数据和资料 SHALL 保持清空前的样子，系统 SHALL 返回错误

### Requirement: 清空把点数恢复到新用户的初始值

清空 SHALL 把测试账户的点数余额设为与新用户注册赠送相同的数值，并 SHALL 记一条 `reason` 为 `test_account_reset` 的点数流水，delta 为恢复前后的差额。余额本来就等于初始值时 SHALL NOT 新增流水。充值过、余额高于初始值的，清空后同样 SHALL 回到初始值。

#### Scenario: 余额被花掉后恢复

- **WHEN** 测试账户的余额低于初始值，触发清空
- **THEN** 余额 SHALL 变成初始值，SHALL 新增一条 `test_account_reset` 流水，delta 为正的差额，流水里的余额为初始值

#### Scenario: 余额已是初始值

- **WHEN** 测试账户的余额恰好等于初始值，触发清空
- **THEN** SHALL NOT 新增流水

#### Scenario: 充值过的余额也回到初始值

- **WHEN** 测试账户充值后余额高于初始值，触发清空
- **THEN** 余额 SHALL 变成初始值，流水里 SHALL 记一条 delta 为负的 `test_account_reset`，充值订单 SHALL 保留

### Requirement: 每天凌晨自动清空

系统 SHALL 每天在 `Asia/Shanghai` 04:00 自动清空测试账户（服务器容器时区为 `Asia/Shanghai`，与已注销账号的补扫同一个时间点）。测试账户还不存在时 SHALL 什么也不做。某次自动清空失败 SHALL 只记错误日志，不影响其他定时任务，下一天再试。

#### Scenario: 04:00 自动清空

- **WHEN** 服务器北京时间到达 04:00:00，测试账户里有数据
- **THEN** 测试账户 SHALL 被清空

#### Scenario: 测试账户不存在

- **WHEN** 04:00 到了，库里还没有测试账户
- **THEN** 系统 SHALL NOT 报错，也 SHALL NOT 创建测试账户

### Requirement: 在聊天里说「清理数据」就立刻清空

测试账户的聊天 SHALL 额外提供一个工具 `reset_test_account`，其他账户 SHALL NOT 有这个工具。工具的说明 SHALL 写明：用户明确要求清理、清空或重置数据时才调用，用户只是要删个别任务或消息时 SHALL NOT 调用。调用后系统 SHALL 立刻清空测试账户，并向客户端推送 `tool_result` 事件。本轮的用户消息和之前所有聊天 SHALL 一并被清掉，随后保存的助手回复成为聊天里唯一的一条消息。

#### Scenario: 说清理数据后立刻清空

- **WHEN** 测试账户里的用户对助手说「清理数据」，模型调用 `reset_test_account`
- **THEN** 测试账户 SHALL 立刻被清空，助手 SHALL 回复一句话说明已经清空，聊天记录里 SHALL 只剩这句回复

#### Scenario: 普通账户没有这个工具

- **WHEN** 普通账户的用户对助手说「清理数据」
- **THEN** 模型的工具目录里 SHALL NOT 有 `reset_test_account`，不会有任何账户被清空

#### Scenario: 只是删个别任务

- **WHEN** 测试账户里的用户说「把明天的会删掉」
- **THEN** 模型 SHALL 按原有规则调用 `delete_task`，SHALL NOT 调用 `reset_test_account`

### Requirement: 「我的」页按钮和接口也能清空，不经过聊天

系统 SHALL 提供 `POST /test-account/reset`，只有测试账户自己的令牌才 SHALL 成功：返回 HTTP 200、`{ success: true }`，并清空测试账户。其他账户调用 SHALL 返回 HTTP 403，SHALL NOT 清空任何东西。该接口 SHALL 不经过点数检查：测试账户余额用完、聊天被拦住时，仍 SHALL 能清空。

#### Scenario: 测试账户用按钮清空

- **WHEN** 测试账户的令牌调用 `POST /test-account/reset`
- **THEN** 系统 SHALL 清空测试账户并返回 HTTP 200

#### Scenario: 普通账户调用被拒绝

- **WHEN** 普通账户（包括名单内的用户）的令牌调用该接口
- **THEN** 系统 SHALL 返回 HTTP 403，任何账户的数据 SHALL 保持不变

#### Scenario: 余额用完时仍能清空

- **WHEN** 测试账户的余额为 0，聊天因点数不足被拦住，用户在「我的」页点清空
- **THEN** 清空 SHALL 成功，余额恢复到初始值

### Requirement: 说「已清空」必须有真实的清空调用支撑

测试账户的助手这一轮没有成功调用过 `reset_test_account`，回复却声称已经清理、清空、清除或重置了数据（中文如「已清理」「清空好了」「清掉了」「重置好了」，英文如 "cleared"、"wiped"、"reset"）时，系统 SHALL 按 `chat/llm-tools`「声称办好必须有工具调用支撑」处理：不发出这条回复，给模型一次纠正提示，仍不调用就如实说明这次没有清空。成功调用过 `reset_test_account` 的回合 SHALL NOT 触发这项纠正。

#### Scenario: 没调用就说清空了

- **WHEN** 测试账户里用户说「清理数据」，模型没有调用任何工具，直接回复「已清理」
- **THEN** 系统 SHALL 不发出这条回复并给模型一次纠正提示，数据 SHALL NOT 被清空

#### Scenario: 纠正后仍然不调用

- **WHEN** 模型收到纠正提示后仍然没有调用工具，继续声称已清空
- **THEN** 系统 SHALL 回复如实的说明（这次没有真的清空），SHALL NOT 发出编造的成功回复

#### Scenario: 调用成功后说已清理

- **WHEN** 模型调用 `reset_test_account` 成功，随后回复「已清理」
- **THEN** 系统 SHALL 原样发出回复，SHALL NOT 触发纠正
