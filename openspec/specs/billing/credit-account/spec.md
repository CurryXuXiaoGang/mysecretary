## Purpose

管理用户的点数余额账户，支持充值、扣减、赠送和余额查询，作为基于代币计费系统的基础。包括发送消息前的余额预检、交易流水账本，以及联网搜索和插件模型调用的扣点规则。

## Requirements

### Requirement: 每位用户一个点数余额账户
系统 SHALL 为每个在秘书里有资料的用户维护唯一一个点数余额账户，以毫点精度存储（1 点数 = 1000 毫点）。赠送的 50 点 SHALL 在秘书第一次为该用户建资料时发放，且只发一次。

#### Scenario: 新用户账户初始化
- **WHEN** 新账号第一次访问秘书
- **THEN** 账户 SHALL 获赠 50 点（50,000 毫点）

#### Scenario: 防止重复赠送
- **WHEN** 同一新账号的首次请求并发到达
- **THEN** SHALL 只赠一次

#### Scenario: 老账号不重复赠
- **WHEN** 本变更上线前已有账户的用户访问
- **THEN** 余额 SHALL 不变

### Requirement: 原子点数扣减

系统 SHALL 在每次 AI 回复完成后原子地扣减点数，计算公式为：扣减量 = ⌈output_tokens / 4500⌉ 点数（向上取整，最少 1 点数）。

#### Scenario: 正常扣减

WHEN AI 回复完成时 output_tokens 为 3000，用户余额为 200 点数
THEN 系统 SHALL 扣减 1 点数（⌈3000/4500⌉ = 1），余额变为 199 点数。

#### Scenario: 跨边界扣减

WHEN AI 回复完成时 output_tokens 为 4501，用户余额为 200 点数
THEN 系统 SHALL 扣减 2 点数（⌈4501/4500⌉ = 2），余额变为 198 点数。

#### Scenario: 扣减时余额不足

WHEN 计算所得扣减量超过当前余额
THEN 系统 SHALL 拒绝扣减并返回 INSUFFICIENT_CREDITS 错误；余额 SHALL 保持不变。

#### Scenario: 并发扣减不超扣

WHEN 同一账户收到多个并发扣减请求
THEN 系统 SHALL 保证余额不低于零；会导致余额变为负数的请求 SHALL 被原子地拒绝。

### Requirement: 发送前余额预检

系统 SHALL 在允许向 AI 发送消息前检查用户余额是否大于零。

#### Scenario: 余额充足

WHEN 用户尝试发送消息且余额大于零
THEN 系统 SHALL 允许消息继续发送。

#### Scenario: 余额耗尽

WHEN 用户尝试发送消息且余额为零
THEN 系统 SHALL 拒绝请求，返回 HTTP 402 和错误码 INSUFFICIENT_CREDITS。

### Requirement: 交易流水账本

系统 SHALL 将每次余额变动（充值、扣减、赠送、联网搜索扣点及其退回）记录为不可变的交易条目，包含：毫点变化量、原因、output_tokens（消费条目）、关联订单 ID（购买条目），以及操作后的余额快照。联网搜索的扣点 SHALL 记为原因 `search`（负的变化量），搜索失败退回 SHALL 记为原因 `search_refund`（正的变化量）；这两种条目 SHALL NOT 带 output_tokens。退回 SHALL 新增一条流水，SHALL NOT 修改或删除原来的扣点流水。

#### Scenario: 扣减成功时记录交易

- **WHEN** 点数扣减成功
- **THEN** SHALL 创建一条 `credit_transactions` 行，包含负 delta、reason=consume、output_tokens 以及扣减后余额

#### Scenario: 充值成功时记录交易

- **WHEN** 充值成功
- **THEN** SHALL 创建一条 `credit_transactions` 行，包含正 delta、reason=purchase 或 gift_new_user，以及充值后余额

#### Scenario: 搜索扣点时记录交易

- **WHEN** 一次快档搜索扣点成功
- **THEN** SHALL 创建一条 `credit_transactions` 行，包含 −15000 毫点的 delta、reason=search、没有 output_tokens，以及扣点后余额

#### Scenario: 搜索退回时记录交易

- **WHEN** 一次搜索失败，之前扣的点数被加回
- **THEN** SHALL 新增一条 reason=search_refund、正 delta 的流水和加回后的余额，原来的 `search` 流水 SHALL 保持不变

### Requirement: 余额查询

系统 SHALL 提供余额查询接口，返回当前点数余额（整数点数，向下取整）以及预估剩余 AI 回复次数。

#### Scenario: 现有账户的余额查询

WHEN 对余额为 199,000 毫点的用户调用余额查询
THEN 系统 SHALL 返回 balance=199 以及反映剩余回复次数近似值的 estimatedReplies。

#### Scenario: 无账户用户的余额查询

WHEN 对无账户记录的用户调用余额查询
THEN 系统 SHALL 返回 balance=0 且 estimatedReplies=0。

### Requirement: 联网搜索扣点与退回

系统 SHALL 在每次联网搜索向搜索服务发出请求之前，原子地从该用户余额扣除本次搜索费（快档、深档的点数见 `chat/web-search`）。扣点 SHALL 使用带条件的数据库更新，条件是扣除之后余额仍不少于 1 点，这 1 点留给本条消息回复本身的扣点；条件不满足时 SHALL NOT 扣点、SHALL NOT 调用搜索服务。搜索失败时，系统 SHALL 把这次扣掉的点数原样加回。并发的搜索扣点 SHALL 不会让余额低于上述下限，也 SHALL NOT 让同一次搜索被扣两次。搜索扣点 SHALL 与回复完成后按输出量的扣点分开，各自独立成账。

#### Scenario: 余额充足时扣点

- **WHEN** 用户余额 100 点，一次快档搜索（15 点）开始
- **THEN** 系统 SHALL 在调用搜索服务之前扣 15 点，余额变为 85 点

#### Scenario: 余额只够搜索费不够留回复费

- **WHEN** 用户余额 15 点，一次快档搜索（15 点）开始
- **THEN** 系统 SHALL 拒绝扣点，余额 SHALL 保持 15 点，SHALL NOT 调用搜索服务

#### Scenario: 余额刚好够

- **WHEN** 用户余额 16 点，一次快档搜索（15 点）开始
- **THEN** 系统 SHALL 扣 15 点，余额变为 1 点，留给这条回复的扣点

#### Scenario: 搜索失败退回点数

- **WHEN** 一次快档搜索已经扣了 15 点，随后搜索服务返回错误
- **THEN** 系统 SHALL 把 15 点加回，余额 SHALL 恢复到搜索前的数值

#### Scenario: 并发搜索不超扣

- **WHEN** 用户余额 20 点，同一时刻有两个快档搜索（各 15 点）对同一账户扣点
- **THEN** 系统 SHALL 只让其中一次扣点成功，余额变为 5 点，另一次 SHALL 被拒绝且 SHALL NOT 调用搜索服务

### Requirement: 超时放弃的插件模型调用不扣点

插件单独调用模型（试写、聊天里让模型写或建议任务、模型写的每日卡片）超过超时时间时，系统 SHALL 按没写出来处理，SHALL NOT 扣点，也 SHALL NOT 使用超时后拿到的回复。

#### Scenario: 超时后才拿到回复

- **WHEN** 模型回复在超时之后才返回给系统
- **THEN** 系统 SHALL 告诉调用方没写出来，余额 SHALL 不变

#### Scenario: 写到一半超时

- **WHEN** 超时发生时模型只回了一部分内容
- **THEN** 系统 SHALL NOT 把这部分内容当作结果，余额 SHALL 不变
