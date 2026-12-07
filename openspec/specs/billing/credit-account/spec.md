## Purpose

管理用户的点数余额账户，支持充值、扣减、赠送和余额查询，作为基于代币计费系统的基础。

## Requirements

### Requirement: 每位用户一个点数余额账户

系统 SHALL 为每位已注册用户维护唯一一个点数余额账户，以毫点精度存储（1 点数 = 1000 毫点），以便在无需变更数据结构的情况下支持将来更细粒度的计费。

#### Scenario: 新用户账户初始化

WHEN 新用户完成注册
THEN 系统 SHALL 自动向账户赠送 50 点数（50,000 毫点），且仅赠送一次，保证幂等性。

#### Scenario: 防止重复赠送

WHEN 同一用户的赠送初始化被触发超过一次
THEN 系统 SHALL 跳过后续调用，余额保持不变。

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

系统 SHALL 将每次余额变动（充值、扣减、赠送）记录为不可变的交易条目，包含：毫点变化量、原因、output_tokens（消费条目）、关联订单 ID（购买条目），以及操作后的余额快照。

#### Scenario: 扣减成功时记录交易

WHEN 点数扣减成功
THEN SHALL 创建一条 `credit_transactions` 行，包含负 delta、reason=consume、output_tokens 以及扣减后余额。

#### Scenario: 充值成功时记录交易

WHEN 充值成功
THEN SHALL 创建一条 `credit_transactions` 行，包含正 delta、reason=purchase 或 gift_new_user，以及充值后余额。

### Requirement: 余额查询

系统 SHALL 提供余额查询接口，返回当前点数余额（整数点数，向下取整）以及预估剩余 AI 回复次数。

#### Scenario: 现有账户的余额查询

WHEN 对余额为 199,000 毫点的用户调用余额查询
THEN 系统 SHALL 返回 balance=199 以及反映剩余回复次数近似值的 estimatedReplies。

#### Scenario: 无账户用户的余额查询

WHEN 对无账户记录的用户调用余额查询
THEN 系统 SHALL 返回 balance=0 且 estimatedReplies=0。
