## MODIFIED Requirements

### Requirement: 脱敏先于任何存储和发送

分诊 SHALL 在把任何内容写入 Issue、评论、通知邮件或分诊记录之前先做脱敏。下列内容 SHALL NOT 以原文出现在这些地方：邮箱地址、登录令牌（JWT、Bearer 令牌）、疑似密钥的长随机串、IP 地址、位数较长的数字串（订单号、商户号等）、以及 `password`、`secret`、`token`、`api_key`、`private_key` 这类键对应的值。除此之外还包括：

- AWS 访问密钥 ID、秘密访问密钥和会话令牌，不论前面有没有键名；
- 各类 API key 和访问密钥，包括 `x-api-key`、`access key` 这类键对应的值，以及 `sk-ant-`、`sk_live_`、`AIza`、`xox` 这类前缀的密钥；
- URL 里的账号和密码（`协议://用户:密码@主机`），不论主机名带不带点；
- `Cookie` 和 `Set-Cookie` 头的值；
- `pass`、`pwd`、`pin`、`otp`、`session`、`sid`、`signature`、`credential` 这类短键名对应的值；
- 支付宝的应用私钥、支付宝公钥、授权令牌、签名、业务内容，以及卖家、买家、买家登录账号、支付宝交易号和应用 ID 字段的值。

本项目自己的订单标识（`out_trade_no`、自增订单编号）和支付宝返回的状态码（`sub_code`、`trade_status`）SHALL 原样保留，排查问题要用。未脱敏的日志原文 SHALL NOT 出现在分诊自身的日志里。过长的消息和堆栈 SHALL 被截断，并在正文里注明已截断。

#### Scenario: 邮箱

- **WHEN** 错误消息里含 `to=alice@example.com`
- **THEN** Issue、评论、通知邮件和分诊记录里 SHALL NOT 出现 `alice@example.com`。

#### Scenario: 令牌

- **WHEN** 错误消息里含一个 JWT 或 `Bearer` 令牌
- **THEN** 它 SHALL 被替换为占位符，令牌内容 SHALL NOT 出现在任何输出里。

#### Scenario: 订单号

- **WHEN** 错误消息里含一个 16 位以上的订单号
- **THEN** 该数字串 SHALL 被替换为占位符。

#### Scenario: 超长堆栈

- **WHEN** 一个错误的堆栈超过保留上限
- **THEN** Issue 正文 SHALL 只含保留范围内的内容，并注明已截断。

#### Scenario: AWS 密钥

- **WHEN** 错误消息里含 AWS 访问密钥 ID、40 位秘密访问密钥或会话令牌，有键名（如 `AWS_SECRET_ACCESS_KEY=…`）或没有键名都算
- **THEN** 整个值 SHALL 被替换，其中任何一段 SHALL NOT 残留在 Issue、评论、通知邮件和分诊记录里。

#### Scenario: API key

- **WHEN** 错误消息里含 `x-api-key: …`、`access_key=…`，或以 `sk-ant-`、`sk_live_`、`AIza` 开头的密钥
- **THEN** 密钥内容 SHALL 被替换为占位符。

#### Scenario: 连接串里的账号密码

- **WHEN** 错误消息里含 `postgres://app:密码@db:5432/mysecretary` 或 `redis://:密码@cache.internal:6379`，主机名带不带点都算
- **THEN** 账号和密码 SHALL NOT 出现在任何输出里，协议、主机名、端口和库名 SHALL 保留，便于定位。

#### Scenario: Cookie

- **WHEN** 错误消息里含 `Cookie: session=…` 或 `Set-Cookie: sid=…; Path=/`
- **THEN** 头的值 SHALL 被替换为占位符。

#### Scenario: 短键名

- **WHEN** 错误消息里含 `pin=1234`、`otp=987654`、`pwd=…`、`pass=…`
- **THEN** 这些值 SHALL 被替换，而名字相近但不是密钥的 `bypass=1`、`sign_type=RSA2` SHALL 原样保留。

#### Scenario: 支付宝字段

- **WHEN** 错误消息里含 `sign=…`、`buyer_logon_id=…`、`trade_no=…`、`seller_id=…` 或 `app_auth_token=…`
- **THEN** 这些值 SHALL 被替换为占位符。

#### Scenario: 本项目自己的订单标识保留

- **WHEN** 错误消息里含 `out_trade_no=ap…`、`order=1` 或 `sub_code=ACQ.SELLER_BALANCE_NOT_ENOUGH`
- **THEN** 它们 SHALL 原样保留。

## ADDED Requirements

### Requirement: 脱敏后仍可疑的内容整段扣留

脱敏之后，分诊 SHALL 再检查一遍结果。结果里仍含下列任一种残留时，分诊 SHALL 把整段错误消息换成固定的占位"已扣留：疑似含敏感信息"，并去掉堆栈里不是代码帧的行（包括错误名首行和原因链）和日志上下文，SHALL NOT 尝试局部修补：URL 里的账号和密码、私钥头、24 位以上同时含大写字母、小写字母和数字的长串、仍带敏感键名但值没有被替换的键值对。堆栈里的代码帧（文件路径、函数名、行列号）SHALL 保留，普通的文件路径、类名和本项目自己的订单标识 SHALL NOT 触发扣留。被扣留的原文 SHALL NOT 出现在标题、正文、复发评论、通知邮件和分诊记录里。被扣留的错误 SHALL 仍按原来的指纹去重：再次出现时只累加次数，SHALL NOT 因为被扣留而多开 Issue。

#### Scenario: 无法识别的长串被整段扣留

- **WHEN** 错误消息里含一种脱敏规则没有认出来的 base64 长串（含 `+`、`/`、`=`，24 位以上，同时有大小写字母和数字）
- **THEN** 新开的 Issue 里错误消息 SHALL 是"已扣留：疑似含敏感信息"，标题和通知邮件 SHALL NOT 含这个长串，应用代码帧、指纹和次数 SHALL 仍在。

#### Scenario: 堆栈首行和原因链也被扣留

- **WHEN** 错误消息正常，但堆栈第一行（如 `Error: …`）或原因链里含可疑残留
- **THEN** 这些行 SHALL 被占位替换，堆栈里的代码帧 SHALL 保留。

#### Scenario: 普通错误不被误扣

- **WHEN** 错误消息里含 `out_trade_no=ap…`、用户 UUID、`/app/dist/billing/alipay/alipay-orders.service.js:210:15` 这样的路径和 `AlipayOrdersServiceHandlerFactory` 这样的类名
- **THEN** 消息和堆栈 SHALL 原样保留，SHALL NOT 被扣留。

#### Scenario: 被扣留的错误仍然去重

- **WHEN** 同一个被扣留的错误再次出现
- **THEN** 它的出现次数 SHALL 加一，SHALL NOT 出现新的 Issue。

#### Scenario: 被扣留的原文不进任何输出

- **WHEN** 一个被扣留的错误开出新 Issue
- **THEN** Issue 标题、正文、通知邮件和分诊记录里 SHALL NOT 出现被扣留的原文。
