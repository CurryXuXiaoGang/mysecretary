## ADDED Requirements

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

## MODIFIED Requirements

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
