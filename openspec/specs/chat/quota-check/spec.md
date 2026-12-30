## Purpose

在每次 AI 消息发送前验证用户的点数余额是否充足，并确保余额检查失败时客户端收到类型化的流事件而非未处理的异常，从而可靠地触发点数不足的 UI 提示。

## Requirements

### Requirement: 发送前余额检查

系统 SHALL 在将消息转发给 AI 前检查用户点数余额是否大于零，此阶段 SHALL NOT 扣除任何点数。

#### Scenario: 余额充足允许发送

WHEN 用户发送消息且点数余额大于零
THEN 系统 SHALL 在不预扣点数的情况下允许消息转发给 AI。

#### Scenario: 余额为零阻止发送

WHEN 用户发送消息且点数余额为零
THEN 系统 SHALL 立即拒绝请求，返回 HTTP 402 和错误码 INSUFFICIENT_CREDITS，AI SHALL NOT 被调用。

### Requirement: 回复后点数扣减

系统 SHALL 在 AI 回复完成后，按照公式 ⌈output_tokens / 4500⌉（最少 1 点数）从用户余额中扣减与 output_tokens 成比例的点数。

#### Scenario: 正常回复后扣减

WHEN AI 回复完成时 output_tokens 为 3000，用户余额为 199 点数
THEN 系统 SHALL 扣减 1 点数，余额变为 198 点数。

#### Scenario: output_tokens 为零不扣减

WHEN output_tokens 为零或不可用，且字符长度兜底值也为零
THEN 系统 SHALL NOT 扣减任何点数。

### Requirement: 批量计算维护窗口限制

系统 SHALL 在用户配置时区的 02:00–05:00 批量计算维护窗口内阻止所有消息发送，不论点数余额是否充足。

#### Scenario: 维护窗口内消息被阻止

WHEN 用户在维护窗口内发送消息
THEN 系统 SHALL 以适当的维护提示拒绝请求，SHALL NOT 扣减任何点数。

### Requirement: 点数不足错误以流事件形式下发

当发送前余额检查因余额为零而拒绝消息时，客户端 SHALL 以流事件 `{type: 'error', code: 'INSUFFICIENT_CREDITS'}` 的形式收到该错误，而非未处理的 HTTP 异常，从而可靠地触发点数不足 UI（横幅、提示）。

#### Scenario: 402 响应转换为流错误事件

WHEN 服务端对消息发送请求返回 HTTP 402
THEN 客户端流 SHALL 产出恰好一个事件 `{type: 'error', code: 'INSUFFICIENT_CREDITS'}`，然后正常终止，不抛出异常。

#### Scenario: 发送尝试后出现点数不足横幅

WHEN 用户在余额为零时发送消息
THEN 流终止后点数不足横幅 SHALL 出现在聊天 UI 中。

### Requirement: 点数刚用完就停用输入框
每次回复结束以后（正常结束、出错都算），以及从后台切回来时，手机 App SHALL 重取一次点数余额。余额是零的，SHALL 马上显示点数不足的横幅并停用输入框，SHALL NOT 等用户再发一句失败了才显示。重取到余额大于零的，横幅 SHALL 消失，输入框 SHALL 恢复可用。余额取不到时 SHALL 保持原样。

#### Scenario: 答完这句正好用完
- **WHEN** 用户还剩 1 点，发了一句话，秘书回完以后余额是 0
- **THEN** 回复显示完整以后横幅 SHALL 马上出现，输入框 SHALL 停用并写「点数不足，请先充值」

#### Scenario: 别处加了点数
- **WHEN** 手机上横幅显示着，点数在别处加上了，用户把 App 从后台切回来
- **THEN** 横幅 SHALL 消失，SHALL 能直接输入
