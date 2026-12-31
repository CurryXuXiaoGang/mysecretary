## Purpose

把生产环境后端的 ERROR 日志自动变成去重、脱敏、限流后的 GitHub Issue，写进配置的 Issue 仓库（默认是本仓库），让运维人员不用翻日志就能发现问题，也为后续的自动修复提供统一的输入。

## Requirements

### Requirement: 只有 ERROR 级别的日志会成为 Issue

后端日志中，只有 ERROR 级别的记录 SHALL 进入分诊并可能产生 Issue。WARN、INFO 及更低级别的记录 SHALL NOT 产生 Issue。

#### Scenario: ERROR 日志产生 Issue

- **WHEN** 后端写出一条此前未出现过的 ERROR 级别日志
- **THEN** 收件箱仓库 SHALL 出现一个对应的新 Issue。

#### Scenario: WARN 日志不产生 Issue

- **WHEN** 后端写出一条 WARN 级别日志，例如支付宝查单失败
- **THEN** 收件箱仓库 SHALL NOT 因此出现新 Issue。

### Requirement: 已知失败路径以 ERROR 级别记录，一段堆栈是一条日志

后端 SHALL 把下列失败以 ERROR 级别记入日志：聊天时大模型调用失败、聊天回复后扣点失败、聊天消息保存失败。带堆栈的错误，其堆栈 SHALL 与错误消息属于同一条日志记录，而不是被拆成互不相连的多条。

#### Scenario: 大模型调用失败

- **WHEN** 聊天时大模型调用抛出错误
- **THEN** 日志里 SHALL 出现一条 ERROR 级别的记录，包含错误消息，用户看到的提示和原来一致。

#### Scenario: 堆栈随错误一起进入 Issue

- **WHEN** 一条带多行堆栈的错误被开成 Issue
- **THEN** Issue 正文 SHALL 包含该错误的堆栈，而不是只有第一行消息。

### Requirement: 同一个错误只开一个 Issue

系统 SHALL 为每个错误计算一个稳定的标识：同一类错误、同一出错位置，不受消息里的数字、订单号、用户标识等可变内容影响，标识相同。标识相同的错误再次出现时 SHALL NOT 开新 Issue，SHALL 累加出现次数。标识不同的错误 SHALL 各自开 Issue。

#### Scenario: 同一错误再次出现

- **WHEN** 同一个错误第二次出现，消息里的订单号不同
- **THEN** 收件箱仓库 SHALL NOT 出现新 Issue，该错误的出现次数 SHALL 加一。

#### Scenario: 不同错误

- **WHEN** 两个出错位置或错误类型不同的错误先后出现
- **THEN** 收件箱仓库 SHALL 出现两个 Issue。

#### Scenario: 同一批日志里的重复

- **WHEN** 同一批送达的日志里含有同一个新错误的多条记录
- **THEN** SHALL 只开一个 Issue，出现次数 SHALL 如实累计。

### Requirement: 复发时按间隔追加评论

已有 Issue 的错误再次出现时，系统 SHALL 在该 Issue 下追加评论，说明这段时间内新增的出现次数。距上一次评论不足 6 小时时 SHALL NOT 追加评论，次数仍 SHALL 累加。Issue 已被关闭时 SHALL NOT 重新打开，仍只追加评论，节流规则不变。

#### Scenario: 间隔内复发

- **WHEN** 同一个错误在 Issue 刚被评论后的 1 小时内又出现 20 次
- **THEN** SHALL NOT 追加新评论，出现次数 SHALL 增加 20。

#### Scenario: 间隔后复发

- **WHEN** 距上一次评论超过 6 小时后该错误再次出现
- **THEN** Issue 下 SHALL 追加一条评论，写明自上次评论以来的新增次数。

#### Scenario: Issue 已关闭

- **WHEN** 一个已被关闭的 Issue 对应的错误再次出现
- **THEN** 该 Issue SHALL 保持关闭状态，且 SHALL NOT 为它新开 Issue。

### Requirement: Issue 的约定格式支持多个项目共用一个收件箱

每个由错误日志自动开出的 Issue SHALL 恰好带两个标签：`project:<项目名>` 和 `source:cloudwatch`，SHALL NOT 带别的标签。标题 SHALL 以 `[<项目名>]` 开头，正文第一行 SHALL 是一条不可见的机器标记，写明项目名和错误标识。缺少项目名时 SHALL NOT 开 Issue。不同项目产生的相同错误文本 SHALL 被当作不同的错误，各自开 Issue。`source:cloudwatch` 只表示 Issue 由日志分诊自动开出；用户反馈开出的 Issue（见 `feedback/issue-sync`）SHALL NOT 带这个标签。

#### Scenario: 新 Issue 的格式

- **WHEN** mysecretary 产生一个新错误并开出 Issue
- **THEN** 该 Issue 的标签 SHALL 恰好是 `project:mysecretary` 和 `source:cloudwatch`，标题以 `[mysecretary]` 开头，正文第一行 SHALL 含项目名和错误标识。

#### Scenario: 不带旧标签

- **WHEN** 日志分诊开出任何一个新 Issue
- **THEN** 该 Issue SHALL NOT 带 `auto-triage` 或 `cat:*` 标签。

#### Scenario: 不同项目的相同错误

- **WHEN** 两个不同项目各自产生了文本完全相同的错误
- **THEN** 收件箱仓库 SHALL 出现两个 Issue，分别带各自的项目标签。

#### Scenario: 反馈 Issue 不带 auto-triage

- **WHEN** 用户提交的反馈被开成 Issue
- **THEN** 该 Issue SHALL NOT 带 `auto-triage` 标签，也 SHALL NOT 带 `source:cloudwatch` 标签，错误分诊 SHALL NOT 把它当作自己开出的 Issue 处理。

### Requirement: 脱敏先于任何存储和发送

分诊 SHALL 在把任何内容写入 Issue、评论、通知邮件或分诊记录之前先做脱敏。下列内容 SHALL NOT 以原文出现在这些地方：邮箱地址、登录令牌（JWT、Bearer 令牌）、疑似密钥的长随机串、IP 地址、位数较长的数字串（订单号、商户号等）、以及 `password`、`secret`、`token`、`api_key`、`private_key` 这类键对应的值。除此之外还包括：

- AWS 访问密钥 ID、秘密访问密钥和会话令牌，不论前面有没有键名；
- 各类 API key 和访问密钥，包括 `x-api-key`、`access key` 这类键对应的值，以及 `sk-ant-`、`sk_live_`、`AIza`、`xox` 这类前缀的密钥；
- URL 里的账号和密码（`协议://用户:密码@主机`），不论主机名带不带点；
- `Cookie` 和 `Set-Cookie` 头的值；
- `pass`、`pwd`、`pin`、`otp`、`session`、`sid`、`signature`、`credential` 这类短键名对应的值；
- 支付宝的应用私钥、支付宝公钥、授权令牌、签名、业务内容，以及卖家、买家、买家登录账号、支付宝交易号和应用 ID 字段的值；
- 凭证词（`api key`、`access key`、`secret key`、`token`、`password`、`credentials`、`cookie` 等，带空格、下划线、连字符或连写都算）后面，最多隔两个小写英文单词，紧跟着的"像凭证的串"，即 8 位以上、同时含字母和数字、不是 UUID、不以 ISO-8601 日期时间开头的串，不要求有 `:` 或 `=`。只有这个串被抹掉，周围的文字 SHALL 保留。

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

#### Scenario: 自然语言写法的凭证

- **WHEN** 错误消息里含 `Invalid API key: Zq8Xw3Er5Ty7Ui9`、`Invalid token Zq8Xw3Er5Ty7Ui9 expired`、`login failed password Zq8Xw3Er5Ty7Ui9 wrong` 或 `Bad credentials Zq8Xw3Er5Ty7Ui9`，有没有冒号和等号都算
- **THEN** `Zq8Xw3Er5Ty7Ui9` 这个串 SHALL 被替换为占位符，不出现在任何输出里，周围的文字 SHALL 保留。

#### Scenario: 普通措辞不被误抹

- **WHEN** 错误消息里含 `password authentication failed for user "postgres"`、`token expired`、`invalid API key`、`session 12345678 expired`、`token expired at 2026-12-14T02:39:19Z`，或凭证词后面跟着用户 UUID
- **THEN** 这些消息 SHALL 原样保留，SHALL NOT 被抹掉或扣留。

### Requirement: 脱敏后仍可疑的内容整段扣留

脱敏之后，分诊 SHALL 再检查一遍结果。结果里仍含下列任一种残留时，分诊 SHALL 把整段错误消息换成固定的占位"已扣留：疑似含敏感信息"，并去掉堆栈里不是代码帧的行（包括错误名首行和原因链）和日志上下文，SHALL NOT 尝试局部修补：URL 里的账号和密码、私钥头、24 位以上同时含大写字母、小写字母和数字的长串、键名是凭证键名且值像凭证（至少 6 位且含数字，或 16 位以上）却没有被替换的键值对、凭证词后面（最多隔两个小写英文单词）仍有的"像凭证的串"（8 位以上、同时含字母和数字、不是 UUID、不以 ISO-8601 日期时间开头，不要求有 `:` 或 `=`）。这里的凭证键名 SHALL 和脱敏规则认识的凭证键名是同一份：规则认识的任何一个凭证键名，这道检查也都认识。堆栈里的代码帧（文件路径、函数名、行列号）SHALL 保留，普通的文件路径、类名和本项目自己的订单标识 SHALL NOT 触发扣留。被扣留的原文 SHALL NOT 出现在标题、正文、复发评论、通知邮件和分诊记录里。被扣留的错误 SHALL 仍按原来的指纹去重：再次出现时只累加次数，SHALL NOT 因为被扣留而多开 Issue。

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

#### Scenario: 凭证词附近仍有像凭证的串时被整段扣留

- **WHEN** 脱敏之后，错误消息里凭证词（如 `token`、`secret key`）后面仍有一个像凭证的串，脱敏规则没有把它抹掉
- **THEN** 新开的 Issue 里错误消息 SHALL 是"已扣留：疑似含敏感信息"，标题和通知邮件 SHALL NOT 含这个串，应用代码帧、指纹和次数 SHALL 仍在。

#### Scenario: 规则认识的凭证键名，这道检查也认识

- **WHEN** 错误消息里含脱敏规则认识的任何一种凭证键名，包括 `api_key`、`access_key`、`aws_access_key_id`、`alipay_public_key`、`seller_id`、`buyer_logon_id`、`trade_no`、`app_id`，后面跟着像凭证的值，而它没有被抹掉
- **THEN** 这条记录 SHALL 被整段扣留，而 `out_trade_no=ap…` 这样名字里只是带了 `trade_no` 字样的键 SHALL NOT 因此被扣留。

### Requirement: 公开仓库需显式确认才写 Issue

系统开 Issue 或追加评论之前 SHALL 确认目标仓库的可见性。目标仓库是私有仓库时，系统 SHALL 正常写入，不受确认开关影响。目标仓库是公开仓库时，只有部署时显式确认过"允许写入公开仓库"，系统才 SHALL 写入；没有确认时，SHALL NOT 开 Issue、SHALL NOT 追加评论，并 SHALL 触发告警邮件。这个确认 SHALL 默认为"未确认"。无法确认目标仓库的可见性时（包括仓库不存在、令牌无权访问），无论是否确认，系统都 SHALL NOT 开 Issue、SHALL NOT 追加评论，并 SHALL 触发告警邮件。

#### Scenario: 目标仓库被误配成公开仓库

- **WHEN** 分诊配置的目标仓库是公开仓库，且部署时没有显式确认允许写入公开仓库
- **THEN** 系统 SHALL NOT 在其中创建任何 Issue 或评论，且告警邮箱 SHALL 收到告警。

#### Scenario: 显式确认后写入公开仓库

- **WHEN** 分诊配置的目标仓库是公开仓库，且部署时已显式确认允许写入公开仓库
- **THEN** 系统 SHALL 像对私有仓库一样开 Issue 和追加评论。

#### Scenario: 无法确认可见性时一律拒绝

- **WHEN** 系统查不到目标仓库的可见性，且部署时已显式确认允许写入公开仓库
- **THEN** 系统 SHALL NOT 创建任何 Issue 或评论，且告警邮箱 SHALL 收到告警。

#### Scenario: 私有仓库不受确认开关影响

- **WHEN** 分诊配置的目标仓库是私有仓库，无论部署时有没有确认允许写入公开仓库
- **THEN** 系统 SHALL 正常开 Issue 和追加评论。

### Requirement: 每日新 Issue 数量有上限

每个项目每天（按北京时间的日界）由错误日志新开的 Issue 数量 SHALL 有上限，默认 10 个，可由运维人员配置。达到上限后 SHALL NOT 再开新 Issue，已有 Issue 的次数累加和评论 SHALL 照常进行。首次达到上限时 SHALL 触发告警邮件。因配额被拒绝的错误 SHALL NOT 被记为已处理，它再次出现时仍可开 Issue。用户反馈开出的 Issue 另有自己的每日上限（见 `feedback/issue-sync`），两者分开计数，互不占用。

#### Scenario: 达到上限

- **WHEN** 一天之内出现 15 个互不相同的新错误，上限为 10
- **THEN** 当天 SHALL 只开出 10 个 Issue，其余 SHALL NOT 开出，告警邮箱 SHALL 收到一封配额用尽的告警。

#### Scenario: 次日恢复

- **WHEN** 北京时间进入下一天后，之前被拒绝的错误再次出现
- **THEN** 该错误 SHALL 能正常开出 Issue。

#### Scenario: 反馈不占用错误的上限

- **WHEN** 当天已开出 30 个反馈 Issue，此时出现一个新的错误
- **THEN** 这个错误 SHALL 能正常开出 Issue，错误的当日计数 SHALL NOT 因反馈而增加。

### Requirement: 开出新 Issue 时发通知邮件

每开出一个新 Issue，系统 SHALL 向告警邮箱发一封邮件，内容只含脱敏后的标题和 Issue 链接，SHALL NOT 含正文。追加评论 SHALL NOT 发邮件。

#### Scenario: 新 Issue 通知

- **WHEN** 系统开出一个新 Issue
- **THEN** 告警邮箱 SHALL 收到一封邮件，含该 Issue 的标题和链接，不含堆栈和日志正文。

#### Scenario: 评论不发邮件

- **WHEN** 系统在已有 Issue 下追加评论
- **THEN** 告警邮箱 SHALL NOT 因此收到邮件。

### Requirement: 分诊自身出问题时可被发现，且不重复不丢失

分诊处理失败时，包括 GitHub 令牌失效、GitHub 不可用、记录写入失败，系统 SHALL 触发告警邮件。开 Issue 失败的错误 SHALL NOT 被记为已开，它再次出现时 SHALL 重试。同一个新错误被并发处理或同一批日志被重复送达时，SHALL 最多开出一个 Issue。

#### Scenario: GitHub 令牌失效

- **WHEN** 分诊调用 GitHub 时被拒绝为未授权
- **THEN** 告警邮箱 SHALL 收到告警，之后令牌修好并且该错误再次出现时 SHALL 能开出 Issue。

#### Scenario: 开 Issue 失败后重试

- **WHEN** 某个新错误开 Issue 失败，之后同一个错误再次出现
- **THEN** SHALL 再次尝试开 Issue，且最终只有一个 Issue。

#### Scenario: 重复送达

- **WHEN** 同一批日志被重复送达给分诊两次
- **THEN** 同一个新错误 SHALL 只对应一个 Issue。

### Requirement: 分诊故障不影响线上服务

分诊管道的任何环节出故障或被停止，SHALL NOT 影响后端处理请求。

#### Scenario: 分诊不可用

- **WHEN** 分诊的处理程序、记录存储或 GitHub 全部不可用
- **THEN** 后端 SHALL 仍能正常处理聊天等请求，`/health` SHALL 仍返回 200。

### Requirement: 分诊记录有保留期

某个错误的分诊记录 SHALL 在该错误最后一次出现之后保留 90 天，之后过期。过期后同一个错误再次出现时 SHALL 被当作新错误，开新 Issue。

#### Scenario: 记录过期后复发

- **WHEN** 一个错误最后一次出现已超过 90 天，之后又出现
- **THEN** SHALL 开出一个新 Issue，而不是评论旧 Issue。

### Requirement: 运维人员能停止和恢复分诊

运维人员 SHALL 能在不删除分诊栈、不丢失已有分诊记录的情况下停止分诊，并能随后恢复。停止期间出现的错误 SHALL NOT 补开 Issue。恢复后新出现的错误 SHALL 正常处理。

#### Scenario: 停止分诊

- **WHEN** 运维人员停止分诊，之后后端写出一条新的 ERROR 日志
- **THEN** 收件箱仓库 SHALL NOT 出现新 Issue，已有的分诊记录 SHALL 保持不变。

#### Scenario: 恢复分诊

- **WHEN** 运维人员恢复分诊，之后后端写出一条新的 ERROR 日志
- **THEN** 该错误 SHALL 正常开出 Issue。

### Requirement: 用户编号不出现在分诊输出里

分诊 SHALL 在写入 Issue、评论、通知邮件和分诊记录之前，把日志里的用户编号换成占位符 `<n>`，至少包括 `user=123`、`用户 123`、`userId: 123`、`"userId":"123"`、`user_id = 123` 和数据库报错里的 `Key (user_id)=(123)` 这几种写法。订单编号、反馈编号和任务编号 SHALL 原样保留。只有用户编号不同的同一种错误 SHALL 仍算同一个指纹。

#### Scenario: 错误日志带用户编号

- **WHEN** 错误消息是 `聊天回复失败 user=3：boom` 或 `用户 3 批量计算失败: boom`
- **THEN** Issue 的标题和正文里 SHALL 只出现 `user=<n>` 或 `用户 <n>`

#### Scenario: 其他编号保留

- **WHEN** 错误消息含 `order=12`
- **THEN** `order=12` SHALL 原样保留

### Requirement: 后端日志里的数据库报错不带写入内容

数据库语句执行出错时，后端日志 SHALL NOT 含写入或查询用的值，包括绑定参数、拼进语句的引号内字面值、数据库给出的详情和出错位置、以及报错原话里引用的值。日志 SHALL 保留错误类型、错误代码、约束名、语句和调用堆栈。这条 SHALL 对所有表和所有打印方式生效（未接住的异常、手工记录的消息和堆栈、被包在别的错误里的原因）。

#### Scenario: 半个表情写不进去

- **WHEN** 一次写入因内容里有半个表情被数据库拒绝，且没有被接住
- **THEN** 日志里 SHALL 有错误类型、错误代码和语句，SHALL NOT 有写入内容的任何部分

#### Scenario: 语句里拼了引号字面值

- **WHEN** 出错的语句里直接带着单引号括起来的值
- **THEN** 日志里的语句 SHALL 把引号内的内容换成占位

#### Scenario: 报错原话引用了值

- **WHEN** 数据库的报错原话里带着写入的值（例如类型转换失败）
- **THEN** 日志里 SHALL NOT 出现这个值

#### Scenario: 唯一约束冲突仍能识别

- **WHEN** 写入违反唯一约束
- **THEN** 原有的按错误代码识别冲突的处理 SHALL 照常工作

### Requirement: 参数转储不进分诊输出

分诊 SHALL 把多行或单行、大小写任意的数据库参数列表从开头一直删到该段内容末尾。脱敏之后仍像带着参数或数据库驱动错误对象的内容，SHALL 按「脱敏后仍可疑的内容整段扣留」处理。

#### Scenario: 小写多行的参数列表

- **WHEN** 错误日志里有分成几行的 `parameters: [` 列表
- **THEN** Issue 标题和正文里 SHALL NOT 出现列表里的任何值

#### Scenario: 认不出的参数写法

- **WHEN** 错误内容里有脱敏规则处理不了、但像带了参数的写法
- **THEN** 整段错误消息 SHALL 换成「已扣留：疑似含敏感信息」
