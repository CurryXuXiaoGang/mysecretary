## ADDED Requirements

### Requirement: 用户编号不出现在分诊输出里

分诊 SHALL 在写入 Issue、评论、通知邮件和分诊记录之前，把日志里的用户编号换成占位符 `<n>`，至少包括 `user=123`、`用户 123`、`userId: 123`、`"userId":"123"`、`user_id = 123` 和数据库报错里的 `Key (user_id)=(123)` 这几种写法。订单编号、反馈编号和任务编号 SHALL 原样保留。只有用户编号不同的同一种错误 SHALL 仍算同一个指纹。

#### Scenario: 错误日志带用户编号

- **WHEN** 错误消息是 `聊天回复失败 user=3：boom` 或 `用户 3 批量计算失败: boom`
- **THEN** Issue 的标题和正文里 SHALL 只出现 `user=<n>` 或 `用户 <n>`

#### Scenario: 其他编号保留

- **WHEN** 错误消息含 `order=12`
- **THEN** `order=12` SHALL 原样保留
