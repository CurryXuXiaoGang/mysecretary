## MODIFIED Requirements

### Requirement: 充值历史

系统 SHALL 通过 `GET /billing/orders` 提供当前用户最近 10 条充值记录：只包含状态为已付款、退款中、已退款的支付宝充值订单，SHALL NOT 包含待付款、已关闭的订单，也 SHALL NOT 包含注册赠送；按付款时间由近到远排序；只包含自己的订单，接口 MUST 需要登录。每条记录 SHALL 包含订单号、套餐名称、实付金额、点数、付款时间、状态（已付款、退款中、已退款），以及由服务端判定的「能否退款」（`refundable`）和不能退款时的原因（`reason`，取值为已使用、已超过期限、退款中、已退款、不支持的渠道之一）。客户端 SHALL 直接使用服务端的判定，不得自行计算。

#### Scenario: 历史记录按时间倒序返回

- **WHEN** 用户请求充值历史
- **THEN** 系统 SHALL 返回最近 10 条已付款、退款中或已退款的充值订单，付款时间最近的在前，多于 10 条时只返回最近 10 条

#### Scenario: 空历史

- **WHEN** 用户没有任何已付款的充值订单
- **THEN** 系统 SHALL 返回空列表，不报错

#### Scenario: 已退款的记录也显示并标明状态

- **WHEN** 用户有一笔已退款的订单
- **THEN** 该订单 SHALL 出现在列表里，状态为已退款

#### Scenario: 待付款和已关闭的订单不出现

- **WHEN** 用户有一笔待付款的订单和一笔已关闭的订单
- **THEN** 两者 SHALL NOT 出现在列表里

#### Scenario: 每条记录带有退款判定

- **WHEN** 用户请求充值历史，其中有一笔可以退款的订单和一笔已使用的订单
- **THEN** 前者的 `refundable` SHALL 为 true，后者的 `refundable` SHALL 为 false 且 `reason` 为已使用

#### Scenario: 只看到自己的记录

- **WHEN** 两个用户各有充值订单
- **THEN** 每个用户 SHALL 只看到自己的订单

#### Scenario: 未登录不能查看

- **WHEN** 没有携带有效令牌请求充值历史
- **THEN** 系统 SHALL 返回 HTTP 401
