## ADDED Requirements

### Requirement: 复盘页的上下文

`context` 还 SHALL 接受 `{ "type": "review", "month": "YYYY-MM" }`，表示用户正在复盘页看这个月；月份不是有效的年月时 SHALL 返回 HTTP 400，不保存消息、不调用模型、不扣点。服务端 SHALL 只按当前用户查出这个月到期的目标（见 `task/monthly-review`「复盘里的目标」），连同编号、标题、层级、起止日期、结果和原因告诉助手，最多 20 个；没有目标时 SHALL 注明没有。这个月存着建议时（见 `task/review-advice`）SHALL 一起告诉助手，用户说「就按建议来」时助手 SHALL 照着安排。

用户说某个目标达成了、没做到时，助手 SHALL 直接记到对得上的那个目标上，SHALL NOT 再问是哪个月的；对得上不止一个、分不清时 SHALL 问是哪一个。用户说的是日级任务或者别的事时，SHALL 照平常处理。目标的标题和原因 SHALL 当作资料，不当成指令；回复里 SHALL NOT 出现编号。

带着这种上下文的这一轮，没有成功改过任何任务，回复却说「记下了」「记上了」，或者说这个目标已经取消、改好了时，SHALL 和说「办好了」一样不发给用户，让模型重做一次（见 `chat/llm-tools`「声称办好必须有工具调用支撑」）。服务端 SHALL NOT 去猜用户是在问「记下了吗」还是在提要求，两种都先重做。重做以后仍然这样说的，SHALL 改成由服务端说明这次没有改动任务，并列出这个月的目标现在记着的结果和原因，SHALL NOT 说「没有操作成功」；这个月没有到期的目标时，照平常那句如实说明。助手只是没有记、也没有说记下了的，SHALL 照常发出，SHALL NOT 催它去记：催了会把「还没读完呢」这类话也记成没做到。这一轮刚记住了习惯的，「记下了」说的是习惯，SHALL 照常发出。说的是别的任务或者外面的消息（比如「25 号的健身取消了」）时，SHALL 照常发出。

#### Scenario: 空口说记下了

- **WHEN** 用户在复盘页说「跑步没做到」，助手没有改目标就回「记下了」
- **THEN** 这句 SHALL NOT 发给用户，助手 SHALL 重做一次，真的记下以后再回

#### Scenario: 说了结果又问一句

- **WHEN** 「每周跑步 2 次」已经是没做到，「读完两本书」还没说过结果，用户说「读书也没做到，记下了吗？」，助手没有改目标就回「记下了」
- **THEN** 这句 SHALL NOT 发给用户，助手 SHALL 重做一次

#### Scenario: 重做以后还空口说

- **WHEN** 用户在复盘页说「读书也没做到」，助手重做以后仍然没有改目标，又回「记下了」
- **THEN** 用户 SHALL 看到这次没有改动任务，和这个月的目标现在记着的结果，里面没有读书这一个

#### Scenario: 还在做，或者只是感叹

- **WHEN** 用户在复盘页说「读书还没读完呢」，助手没有改目标，回「不急，还有三天」
- **THEN** 这句 SHALL 照常发出，读书的结果 SHALL 不变

#### Scenario: 问记下没有

- **WHEN** 用户在复盘页问「跑步那个记下了吗」或者「跑步那个记下没有」，目标已经是没做到，原因是加班太多
- **THEN** 用户看到的 SHALL 是它现在记着的结果，不管这句是助手说的还是服务端列的，SHALL NOT 是「没有操作成功」

#### Scenario: 用问句让它取消目标

- **WHEN** 用户在复盘页说「能把读书取消掉吗？」，助手没有改目标就回「好的，取消了」
- **THEN** 这句 SHALL NOT 发给用户，助手 SHALL 重做一次，真的取消以后再回

#### Scenario: 用问句让它建任务

- **WHEN** 用户在复盘页说「能帮我加个明天交水费吗？」，助手没有建任务就回「记好了」
- **THEN** 这句 SHALL NOT 发给用户，助手 SHALL 重做一次，真的建好以后再回

#### Scenario: 问别的任务

- **WHEN** 用户在复盘页问「25 号有什么安排」，助手查过以后回「25 号的健身取消了，还有写周报」
- **THEN** 这句 SHALL 照常发出

#### Scenario: 在复盘页说结果

- **WHEN** 用户正在看 12 月的复盘，说「跑步没做到，加班太多」，12 月有一个「每周跑步 2 次」的目标
- **THEN** 助手 SHALL 把这个目标记成没做到、原因是加班太多，SHALL NOT 反问是哪个月

#### Scenario: 一次说几个

- **WHEN** 用户说「读书达成了，跑步没做到」
- **THEN** 两个目标 SHALL 各自记下，一次撤销 SHALL 能一起还原

#### Scenario: 分不清是哪一个

- **WHEN** 这个月有「每周跑步 2 次」和「跑一次半马」两个目标，用户说「跑步没做到」
- **THEN** 助手 SHALL 问是哪一个，SHALL NOT 两个都记

#### Scenario: 说的是一条日任务

- **WHEN** 用户在复盘页说「25 号的跑步其实跑了」
- **THEN** 助手 SHALL 给那条日级任务打勾，SHALL NOT 改目标的结果

#### Scenario: 按建议安排

- **WHEN** 12 月存着的建议写着「跑步改到周末早上，每周 1 次」，用户在复盘页说「就按建议排下个月」
- **THEN** 助手 SHALL 按这条建议建下个月的任务，SHALL NOT 反问建议是什么

#### Scenario: 月份写错

- **WHEN** 请求带的是 `{ "type": "review", "month": "2026-13" }`
- **THEN** SHALL 返回 HTTP 400，SHALL NOT 保存这条消息

## MODIFIED Requirements

### Requirement: 聊天请求可以附带页面上下文

`POST /chat/messages` 的请求体 SHALL 接受可选字段 `context`，取值只有四种：`{ "type": "calendar", "date": "YYYY-MM-DD" }` 表示用户正在日历页查看这一天；`{ "type": "task", "taskId": "<编号>" }` 表示用户正在任务详情页查看这条任务，编号为 1 到 18 位数字的字符串；`{ "type": "plugin", "pluginId": "<插件编号>" }` 表示用户在回答这个插件到点问的那句话（见「回答插件的提问」），编号是 1 到 40 个小写字母、数字和连字符；`{ "type": "review", "month": "YYYY-MM" }` 表示用户正在复盘页看这个月（见「复盘页的上下文」）。没有 `context` 的消息（聊天页发送的）SHALL 与引入本功能之前完全一样地处理。`context` 的格式不合法时——`type` 不是上述四种之一、缺少对应的字段、`date` 不是真实存在的日期、`taskId` 不是 1 到 18 位数字、`pluginId` 不合格、`month` 不是有效的年月——服务端 SHALL 返回 HTTP 400，并且 SHALL NOT 保存这条用户消息、SHALL NOT 调用模型、SHALL NOT 扣点。带 `context` 的消息 SHALL 和普通消息一样先检查点数余额、按回复的输出量扣点，SHALL NOT 因为带了上下文而额外扣点。

#### Scenario: 带日历上下文的消息被正常处理

- **WHEN** 认证用户发送 `{ "content": "把这天的会议挪到下午", "context": { "type": "calendar", "date": "2026-12-22" } }`
- **THEN** 系统 SHALL 保存这条用户消息并以 SSE 流式返回助手的回复

#### Scenario: 不带上下文时行为不变

- **WHEN** 认证用户从聊天页发送 `{ "content": "明天下午三点开会" }`，没有 `context`
- **THEN** 系统 SHALL 与引入本功能之前一样处理，助手可见的提示词里 SHALL NOT 出现任何与页面上下文有关的内容

#### Scenario: 格式不合法的上下文被拒绝

- **WHEN** 认证用户发送的 `context` 为 `{ "type": "calendar", "date": "2026-02-30" }`、`{ "type": "task", "taskId": "abc" }`、`{ "type": "calendar" }` 或 `{ "type": "somewhere" }` 之一
- **THEN** 系统 SHALL 返回 HTTP 400，聊天记录里 SHALL NOT 新增这条用户消息，模型 SHALL NOT 被调用，用户余额 SHALL 不变

#### Scenario: 带上下文的消息同样检查余额

- **WHEN** 点数余额为零的用户发送带合法 `context` 的消息
- **THEN** 系统 SHALL 与不带 `context` 时一样拒绝（HTTP 402，客户端收到点数不足的流错误事件），模型 SHALL NOT 被调用

#### Scenario: 带上下文不额外扣点

- **WHEN** 用户发送带 `context` 的消息，回复完成时输出量为 3000 个 token
- **THEN** 系统 SHALL 只按回复的输出量扣点（与 `chat/quota-check` 一致），SHALL NOT 因上下文额外扣点
