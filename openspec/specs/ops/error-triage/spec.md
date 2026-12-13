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

每个自动开出的 Issue SHALL 带 `project:<项目名>` 标签和 `auto-triage` 标签，标题 SHALL 以 `[<项目名>]` 开头，正文第一行 SHALL 是一条不可见的机器标记，写明项目名和错误标识。缺少项目名时 SHALL NOT 开 Issue。不同项目产生的相同错误文本 SHALL 被当作不同的错误，各自开 Issue。

#### Scenario: 新 Issue 的格式

- **WHEN** mysecretary 产生一个新错误并开出 Issue
- **THEN** 该 Issue SHALL 带 `project:mysecretary` 和 `auto-triage` 标签，标题以 `[mysecretary]` 开头，正文第一行 SHALL 含项目名和错误标识。

#### Scenario: 不同项目的相同错误

- **WHEN** 两个不同项目各自产生了文本完全相同的错误
- **THEN** 收件箱仓库 SHALL 出现两个 Issue，分别带各自的项目标签。

### Requirement: 脱敏先于任何存储和发送

分诊 SHALL 在把任何内容写入 Issue、评论、通知邮件或分诊记录之前先做脱敏。下列内容 SHALL NOT 以原文出现在这些地方：邮箱地址、登录令牌（JWT、Bearer 令牌）、疑似密钥的长随机串、IP 地址、位数较长的数字串（订单号、商户号等）、以及 `password`、`secret`、`token`、`api_key`、`private_key` 这类键对应的值。未脱敏的日志原文 SHALL NOT 出现在分诊自身的日志里。过长的消息和堆栈 SHALL 被截断，并在正文里注明已截断。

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

### Requirement: 只往私有仓库写 Issue

系统开 Issue 之前 SHALL 确认目标仓库是私有的。目标仓库是公开仓库，或无法确认其可见性时，SHALL NOT 开 Issue、SHALL NOT 追加评论，并 SHALL 触发告警邮件。

#### Scenario: 目标仓库被误配成公开仓库

- **WHEN** 分诊配置的目标仓库是公开仓库
- **THEN** 系统 SHALL NOT 在其中创建任何 Issue，且告警邮箱 SHALL 收到告警。

### Requirement: 每日新 Issue 数量有上限

每个项目每天（按北京时间的日界）新开的 Issue 数量 SHALL 有上限，默认 10 个，可由运维人员配置。达到上限后 SHALL NOT 再开新 Issue，已有 Issue 的次数累加和评论 SHALL 照常进行。首次达到上限时 SHALL 触发告警邮件。因配额被拒绝的错误 SHALL NOT 被记为已处理，它再次出现时仍可开 Issue。

#### Scenario: 达到上限

- **WHEN** 一天之内出现 15 个互不相同的新错误，上限为 10
- **THEN** 当天 SHALL 只开出 10 个 Issue，其余 SHALL NOT 开出，告警邮箱 SHALL 收到一封配额用尽的告警。

#### Scenario: 次日恢复

- **WHEN** 北京时间进入下一天后，之前被拒绝的错误再次出现
- **THEN** 该错误 SHALL 能正常开出 Issue。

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
