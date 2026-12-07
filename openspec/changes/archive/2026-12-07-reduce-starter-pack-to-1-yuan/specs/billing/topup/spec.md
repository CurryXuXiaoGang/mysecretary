## MODIFIED Requirements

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
