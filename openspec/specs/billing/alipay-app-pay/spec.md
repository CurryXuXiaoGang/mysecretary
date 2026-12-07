## Purpose

允许 Android 用户使用支付宝为点数付款：服务端定价并创建订单，支付宝签名确认（或服务端自行向支付宝查询）是唯一授予点数的依据，每个订单仅充入一次点数。

## Requirements

### Requirement: 服务端定价创建订单

系统 SHALL 仅为已认证用户创建支付宝支付订单，SHALL 在服务端根据用户所选的固定套餐确定金额和待赠点数。客户端发送的任何金额或点数数量 SHALL 被忽略。响应 SHALL 包含订单标识符以及支付宝 App 发起支付所需的签名支付字符串。

#### Scenario: 套餐下单

WHEN 已认证用户请求创建 Standard 套餐的订单
THEN 系统 SHALL 创建一笔金额为 ¥10.00、赠送 1200 点数的待处理订单，并返回其标识符和签名支付字符串。

#### Scenario: 客户端提供的金额被忽略

WHEN 请求指定了 Standard 套餐但同时携带了不同的金额或点数数量
THEN 系统 SHALL 按服务端套餐定义为订单定价，忽略客户端的值。

#### Scenario: 无效套餐

WHEN 请求指定了不存在或未启用的套餐、未指定套餐，或仅携带金额
THEN 系统 SHALL 拒绝请求，SHALL NOT 创建订单。

#### Scenario: 未登录

WHEN 创建订单的请求不携带有效的登录令牌
THEN 系统 SHALL 将其以未认证身份拒绝。

### Requirement: 未支付订单过期

未在 30 分钟内完成支付的待处理订单 SHALL 停止接受支付。过期时间 SHALL 在创建订单时传递给支付宝，系统 SHALL 仅在向支付宝确认订单未支付后才将其标记为已关闭。

#### Scenario: 订单未支付过期

WHEN 30 分钟内未完成支付且支付宝报告交易已关闭或不存在
THEN 系统 SHALL 将订单标记为已关闭，不赠送点数。

#### Scenario: 最后时刻完成支付

WHEN 支付宝报告订单在过期前刚刚完成支付
THEN 系统 SHALL 为该订单充入点数，SHALL NOT 将其标记为已关闭。

### Requirement: 通过已验证通知确认支付

系统 SHALL 在一个无需用户登录的公开端点接受支付宝的异步支付通知。系统 SHALL 使用支付宝公钥验证通知签名，并检查应用 ID 和商家与已配置的支付账户匹配，订单存在，且已支付金额与订单金额一致。只有未涉及退款、关闭或分账事件的支付成功交易状态 SHALL 触发点数赠送。通知完全处理后系统 SHALL 以纯文本回复 `success`；签名或订单数据校验失败时回复 `fail`，以便支付宝重试。

#### Scenario: 有效成功通知

WHEN 一条已正确签名的成功通知到达，对应金额匹配的待处理订单
THEN 系统 SHALL 将订单标记为已支付，充入其点数，记录一条购买交易，并回复 `success`。

#### Scenario: 签名无效

WHEN 到达的通知签名验证失败
THEN 系统 SHALL NOT 修改任何订单或余额，SHALL 回复 `fail`。

#### Scenario: 金额或商家不匹配

WHEN 一条已正确签名的通知携带的金额与订单不符，或应用 ID 或商家不符
THEN 系统 SHALL NOT 充入点数，SHALL 记录差异日志（不含敏感信息），并回复 `fail`。

#### Scenario: 非支付成功事件

WHEN 一条已正确签名的通知报告退款、已关闭交易或尚未支付的交易
THEN 系统 SHALL NOT 充入点数，SHALL 回复 `success` 以停止支付宝重发。

#### Scenario: 未知订单

WHEN 一条已正确签名的通知引用了不存在的订单号
THEN 系统 SHALL NOT 充入任何点数，SHALL 记录日志，并回复 `success`。

#### Scenario: 无需登录

WHEN 支付宝发送不携带用户令牌的通知
THEN 系统 SHALL 正常处理，而非以未认证身份拒绝。

### Requirement: 精确一次充点数

无论支付确认以何种方式到达（通知、系统主动查询，或两者同时，在单个服务实例或两个服务实例上），系统 SHALL 对每笔订单仅充入一次点数，并 SHALL 仅记录一条购买交易。

#### Scenario: 重复通知

WHEN 支付宝发送同一条成功通知三次
THEN 该订单 SHALL 仅被充入一次点数，后续通知 SHALL 被回复 `success`，余额 SHALL 仅增加一次。

#### Scenario: 通知与查询竞争

WHEN 同一订单的成功通知与主动查询结果在同一时刻被处理
THEN 点数 SHALL 仅被赠送一次，且 SHALL 仅存在一条购买交易。

#### Scenario: 两个服务实例

WHEN 后端的两个运行实例（如滚动发布期间）同时确认同一笔已支付订单
THEN 点数 SHALL 仅被赠送一次。

### Requirement: 全额退款扣回点数

当一条已验证通知报告某个系统已标记为已支付的订单因全额退款而被关闭时，系统 SHALL 在同一数据库事务中：将订单标记为已退款、从用户余额中扣除该订单对应的点数（即使用户已消费部分点数，余额亦可变为负数），并记录一条退款交易——无论退款确认到达多少次、在多少个运行实例上，均只执行一次。部分退款，或关闭通知中退款金额与订单金额不符的情况，SHALL NOT 修改任何余额；系统 SHALL 转而写入一条包含固定关键字 `ALIPAY_PARTIAL_REFUND` 的日志行，以便运维人员决定后续处理方式。

#### Scenario: 已支付订单的全额退款

WHEN 一条已正确签名的关闭通知到达，对应的订单处于已支付状态且金额匹配
THEN 系统 SHALL 将订单标记为已退款，扣除订单点数，记录一条退款交易，并回复 `success`。

#### Scenario: 重复或并发退款通知

WHEN 同一关闭通知多次到达，或在两个实例上同时到达
THEN 点数 SHALL 仅被扣减一次，且 SHALL 仅存在一条退款交易。

#### Scenario: 点数已被消费

WHEN 用户在退款发生前已消费了部分该订单的点数
THEN 系统 SHALL 仍扣除订单全额点数，余额 MAY 变为负数，后续充值 SHALL 优先补足负余额。

#### Scenario: 部分退款

WHEN 一条已正确签名的通知报告退款金额小于订单金额，或关闭通知中的退款金额与订单金额不符
THEN 系统 SHALL NOT 扣除任何点数，SHALL 记录包含订单 ID 的 `ALIPAY_PARTIAL_REFUND` 日志，并回复 `success`。

#### Scenario: 关闭从未支付的订单

WHEN 一条已正确签名的关闭通知到达，对应的订单处于待处理、已关闭或已退款状态
THEN 系统 SHALL NOT 修改任何余额，SHALL 回复 `success`。

#### Scenario: 伪造或不匹配的关闭通知

WHEN 关闭通知签名无效、应用 ID 或商家不符，或金额与订单不符
THEN 系统 SHALL NOT 扣除任何点数，SHALL 回复 `fail`。

#### Scenario: 扣减失败

WHEN 点数扣减失败
THEN 订单 SHALL 保持已支付状态且余额不变，系统 SHALL 回复 `fail` 以便支付宝重试。

### Requirement: 主动确认待处理订单

系统 SHALL 通过向支付宝查询交易状态来主动确认仍处于待处理状态的订单，以防通知丢失或延迟导致已支付订单未被充入点数。查询结果 SHALL 适用与通知相同的检查规则和充点数规则。

#### Scenario: 通知丢失

WHEN 用户已完成支付但系统从未收到通知
THEN 该订单 SHALL 在支付后 5 分钟内通过主动查询被充入点数。

#### Scenario: 等待支付中

WHEN 支付宝报告买家尚未支付
THEN 订单 SHALL 保持待处理状态，不赠送点数。

#### Scenario: 支付宝不可达

WHEN 向支付宝的查询失败或超时
THEN 订单 SHALL 保持待处理状态并在稍后重新查询，该失败 SHALL NOT 被视为未支付。

### Requirement: 已登录用户的订单状态

系统 SHALL 允许已登录用户查询其自己订单的状态（待处理、已支付、已关闭、退款中或已退款），SHALL NOT 暴露其他用户的订单。当查询待处理订单时，系统 SHALL 在回复前先向支付宝确认，以便刚刚完成的支付无需等待通知即可反映。

#### Scenario: 查询自己的订单

- **WHEN** 用户查询自己订单的状态
- **THEN** 系统 SHALL 返回其当前状态

#### Scenario: 查询他人订单

- **WHEN** 用户查询属于另一用户的订单状态
- **THEN** 系统 SHALL 如同该订单不存在一样回复

#### Scenario: 已支付但尚未收到通知

- **WHEN** 用户查询一个待处理订单的状态，而该订单实际上已在支付宝完成支付
- **THEN** 系统 SHALL 向支付宝确认，仅充入一次点数，并返回已支付状态

#### Scenario: 查询退款中和已退款的订单

- **WHEN** 用户查询一笔正在退款或已经退款的订单
- **THEN** 系统 SHALL 分别返回退款中和已退款状态

### Requirement: 计费模式

在生产计费模式下，系统 SHALL 仅对支付宝确认已支付的订单赠送点数。在开发计费模式下（用于本地开发），创建订单 SHALL 立即赠送点数，无需联系支付宝。

#### Scenario: 生产模式

WHEN 在生产计费模式下创建订单且尚未支付
THEN 其状态 SHALL 为待处理，用户余额 SHALL 不变。

#### Scenario: 开发模式

WHEN 在开发计费模式下创建订单
THEN 订单 SHALL 被标记为已支付，点数立即赠送一次，SHALL NOT 联系支付宝。

### Requirement: 支付配置与密钥

支付宝应用 ID、应用私钥、支付宝公钥、商家 ID、网关（支付宝沙箱或生产环境）以及通知 URL SHALL 来自配置。在生产计费模式下，当上述任一配置缺失时后端 SHALL 拒绝启动。应用私钥 SHALL NOT 出现在日志、API 响应、容器镜像或代码仓库中。

#### Scenario: 生产模式缺少配置项

WHEN 后端在生产计费模式下启动时缺少上述某项配置
THEN 其 SHALL 以错误退出，并指明缺少的配置项名称。

#### Scenario: 沙箱与生产网关

WHEN 网关被配置为支付宝沙箱
THEN 订单和查询 SHALL 发送至沙箱，切换至生产网关 SHALL 仅需更改配置。

#### Scenario: 密钥不写入日志

WHEN 创建订单、处理通知或查询失败时
THEN 任何日志行 SHALL NOT 包含应用私钥或签名支付字符串的签名。

### Requirement: Android 支付流程

在 Android 上，应用 SHALL 通过向服务端请求订单来发起支付，将返回的支付字符串传递给支付宝 App，并仅在服务端报告订单已支付后才告知用户支付成功。支付宝 App 返回的结果 SHALL 仅作为向服务端查询的提示。

#### Scenario: 支付成功

WHEN 用户在支付宝 App 中完成支付且服务端报告订单已支付
THEN 应用 SHALL 显示成功提示，展示已添加的点数，并刷新余额。

#### Scenario: 用户取消

WHEN 用户在未完成支付的情况下退出支付宝 App
THEN 应用 SHALL 告知用户支付已取消，SHALL NOT 显示成功提示。

#### Scenario: 结果未知

WHEN 支付宝 App 返回时没有明确结果，或报告结果仍在处理中
THEN 应用 SHALL 显示支付确认中状态，在有限时间内向服务端轮询订单状态，若订单仍为待处理则告知用户点数将在支付确认后自动到账。

#### Scenario: 确认窗口后点数到账

WHEN 确认窗口结束时订单仍为待处理，支付随后（例如通过支付宝通知）被确认
THEN 应用在计费页面打开期间 SHALL 在约 10 秒内感知到余额增加并告知用户到账点数数量；用户回到应用时 SHALL 刷新余额，并 SHALL 在 10 分钟后停止检查。

#### Scenario: 未安装支付宝

WHEN 手机上未安装支付宝 App
THEN 应用 SHALL 告知用户，不赠送任何点数。

### Requirement: 微信支付端点已停用

后端 SHALL NOT 暴露微信支付占位端点，应用 SHALL NOT 调用这些端点。

#### Scenario: 已停用端点

WHEN 客户端调用原微信支付下单或通知端点
THEN 后端 SHALL 回复这些端点不存在。
