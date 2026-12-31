## Purpose

处理充值流程，让用户通过购买固定套餐向账户添加点数，支持 iOS（Apple IAP）、Android（支付宝）和网页（支付宝）。

## Requirements

### Requirement: 固定套餐购买

系统 SHALL 提供四种固定点数套餐：Starter（100 点数 / ¥1）、Standard（1200 点数 / ¥10）、Premium（3000 点数 / ¥25）、Professional（5000 点数 / ¥40）。套餐价格和点数赠送量 SHALL 在服务端定义，客户端 SHALL 显示服务端返回的内容。

#### Scenario: 套餐购买触发正确点数赠送

WHEN 用户完成 Standard 套餐（¥10）的支付且支付已确认
THEN 系统 SHALL 向用户账户准确充入 1200 点数，并记录一条购买交易。

#### Scenario: 入门包按新价格下单和入账

WHEN 用户选择 Starter 套餐并完成支付，且支付已确认
THEN 订单金额 SHALL 为 ¥1.00，系统 SHALL 向用户账户准确充入 100 点数，并记录一条购买交易。

#### Scenario: 改价前已下的订单按下单时的金额处理

WHEN 一笔在 Starter 改价之前创建的订单（金额 ¥5、500 点数）之后才被支付宝确认付款
THEN 系统 SHALL 按该订单创建时记下的金额和点数处理，充入 500 点数，SHALL NOT 按套餐现价重新计算。

#### Scenario: 计费页面展示套餐列表

WHEN 用户打开计费页面
THEN 系统 SHALL 展示全部四个套餐及其点数数量和价格；Standard 套餐 SHALL 被视觉上标注为推荐。

#### Scenario: 套餐目录来自服务端

WHEN 应用向服务端请求套餐列表
THEN 服务端 SHALL 返回四个有效套餐的 code、name、点数数量和价格，应用 SHALL NOT 依赖内置于应用中的价格或点数数量。

#### Scenario: 选择套餐不触发支付

WHEN 用户在计费页面点击某个套餐
THEN 应用 SHALL 仅选中该套餐并在支付按钮上显示待支付内容（例如"支付宝支付 ¥10（1200 点）"），SHALL 仅在用户点击该按钮时才发起支付；页面 SHALL 注明支付方式为支付宝。

### Requirement: 充值幂等性

系统 SHALL 确保同一订单的重复支付回调，以及同一订单的回调与主动查询同时到达时，不会导致点数重复赠送。

#### Scenario: 重复回调被忽略

WHEN 收到一个已处理订单的支付成功回调
THEN 系统 SHALL 返回成功但不再充入额外点数。

#### Scenario: 回调与查询同时到达

WHEN 同一订单的支付成功回调与主动查询结果同时被处理
THEN 系统 SHALL 仅充入一次点数。

### Requirement: 点数立即到账

系统 SHALL 在支付成功经验证后立即向用户账户充入点数，"已验证"指来自支付服务商的签名通知或系统自行向支付服务商查询的结果；一旦支付经验证，SHALL 不得延迟到账。系统 SHALL NOT 仅凭移动应用上报的支付结果，或支付服务商带回网页的结果充入点数。

#### Scenario: 点数同步到账

WHEN 支付后端回调被处理并验证通过
THEN 用户余额 SHALL 在 API 响应返回前反映新增点数。

#### Scenario: 应用上报成功不充点数

WHEN 应用报告支付成功但支付服务商尚未确认
THEN 系统 SHALL 保持订单为待处理状态，余额不变。

#### Scenario: 带回网页的成功不充点数

WHEN 用户从支付宝回到网页，地址里写着支付成功，但支付服务商尚未确认
THEN 系统 SHALL 保持订单为待处理状态，余额不变。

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
